import { strict as assert } from 'node:assert'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { test } from 'node:test'
import { createAudio, createHearing, type Load, type Settings } from '../../src/audio/index.ts'
import { start } from '../../src/audio/rooms.ts'
import type { MapSim } from '../../src/map/contract.ts'
import type { Vec } from '../../src/sim/math.ts'
import { Tool, type GameEvent } from '../../src/sim/types.ts'
// @ts-expect-error The build scripts are plain JavaScript.
import { packMap } from '../../tools/maps.mjs'
// @ts-expect-error So is the server.
import { startMatch } from '../../tools/match/server.mjs'
import { hide } from './hidden.ts'
import { impulse, strength } from '../../src/audio/echo.ts'
import { bands, edgeOf, type Rooms } from '../../src/audio/rooms.ts'

// The engine on a device of paper, which writes down what it is told. Its values take their time, as on a real one.
class Param {
  private base = 0
  private turns: { v: number; t: number; tau: number }[] = []
  private readonly ctx: { currentTime: number }
  constructor(ctx: { currentTime: number }) { this.ctx = ctx }
  get value() {
    const now = this.ctx.currentTime, due = this.turns.filter(e => e.t <= now)
    return due.reduce((from, { v, t, tau }, i) => v + (from - v) * Math.exp((t - (due[i + 1]?.t ?? now)) / tau), this.base)
  }
  set value(v) { this.base = v; this.turns = [] }
  setTargetAtTime(v: number, t: number, tau: number) {
    // What came before is in the value already.
    if (t === this.ctx.currentTime && this.turns.every(e => e.t <= t)) this.value = this.value
    this.turns.push({ v, t, tau }); this.turns.sort((a, b) => a.t - b.t)
  }
  cancelScheduledValues(t: number) { this.turns = this.turns.filter(e => e.t < t) }
}
class Paper {
  currentTime = 0; sampleRate = 8000; destination = {}
  panners: { panningModel: string; positionX: Param; positionY: Param; positionZ: Param }[] = []
  sources: { onended?(): void; start(): void }[] = []
  /** Every connection as it stands. */
  wires = new Map<object, Set<object>>()
  startRendering() {}
  node(more: object = {}) {
    const { wires } = this, node = {
      connect(to: object) { wires.set(node, (wires.get(node) ?? new Set()).add(to)); return to }, disconnect(to?: object) {
        if (!to) wires.delete(node)
        else if (!wires.get(node)?.delete(to)) throw Error('InvalidAccessError')
      }, start() {}, stop() {}, ...more,
      ...Object.fromEntries(['gain', 'frequency', 'Q', 'delayTime', 'playbackRate', 'positionX', 'positionY', 'positionZ', 'pan'].map(k => [k, new Param(this)])),
    }
    return node
  }
  createGain() { return this.node() }
  createBiquadFilter() { return this.node() }
  createWaveShaper() { return this.node() }
  createDelay() { return this.node() }
  createBufferSource() { const source = this.node(); this.sources.push(source); return source }
  createConvolver() { return this.node({ echo: true }) }
  createPanner() { const pan = this.node(); this.panners.push(pan as never); return pan }
  createBuffer(channels: number, length: number, rate: number) { return { length, duration: length / rate, numberOfChannels: channels, copyToChannel() {} } }
  async decodeAudioData() { return { numberOfChannels: 1, duration: 1e9 } }
  get edges() { let n = 0; for (const to of this.wires.values()) n += to.size; return n }
  /** Strength of everything that now goes into the echo of each space. */
  sends() {
    const inputs = new Map<object, number>(), wires = [...this.wires].flatMap(([from, to]) => [...to].map(n => [from as { gain: Param }, n] as const))
    for (const [from, to] of wires) if ('echo' in to) inputs.set(from, 0)
    for (const [from, to] of wires) if (inputs.has(to)) inputs.set(to, inputs.get(to)! + from.gain.value)
    return [...inputs.values()]
  }
  /** How much louder two speakers give the right ear a sound that goes on, in dB, with what it rings in every space. `first` is its panner. */
  balance(first: Paper['panners'][number], { spaces }: Rooms) {
    const before = (a: object) => [...this.wires].find(([, to]) => to.has(a))![0] as { gain: Param; frequency: Param }, after = (a: object) => [...this.wires.get(a) ?? []] as { gain: Param }[]
    const filter = before(first), direct = (before(filter).gain.value * after(first)[0].gain.value) ** 2, echoes = [...this.wires.keys()].filter(n => 'echo' in n), into = this.sends()
    const low = (hz: number, edge: number) => 1 / (1 + (hz / edge) ** 4), right = ({ positionX: { value: x }, positionZ: { value: z } }: typeof first) => x / (Math.hypot(x, z) || 1)
    let all = 0, more = 0
    // Most of a beam is deep, as with most machines.
    for (const [b, part] of [.65, .25, .1].entries()) {
      const own = part * direct * low(bands[b], filter.frequency.value)
      all += own; more += own * right(first)
      spaces.forEach((space, s) => {
        const [inside, outside] = after(echoes[s]).map(n => n.gain.value ** 2), level = loudness.get(space) ?? strength(impulse(48000, space, 31 * s + 7)) ** -.6
        loudness.set(space, level)
        const ring = part * into[s] ** 2 * level * space.echo[b].reduce((sum, v, k) => sum + 10 ** (v / 10) * (edgeOf[k + 1] - edgeOf[k]), 0), door = ring * outside * low(bands[b], 3800)
        all += ring * inside + door; more += door * right(this.panners[14 + s])
      })
    }
    return 10 * Math.log10((all + more) / (all - more))
  }
}
const loudness = new Map<object, number>()

async function open(folder: string, settings: Settings & { mapLoad?: Load } = {}, rooms = existsSync(folder + '/generated/rooms.json') ? readFileSync(folder + '/generated/rooms.json', 'utf8') : '') {
  const { sim } = await import(`../../${folder}/sim.ts`) as { sim: MapSim }, ctx = new Paper(), machine = start(sim)
  const load = (root: string) => async (path: string) => path === 'sound/rooms.json' ? new TextEncoder().encode(rooms).buffer as ArrayBuffer :
    path.endsWith('.json') ? new Uint8Array(readFileSync(root + '/' + path)).buffer : new ArrayBuffer(8)
  const audio = createAudio(load('assets'), { context: ctx as unknown as OfflineAudioContext, mapLoad: load(folder), map: sim, machine: () => machine, ...settings })
  assert.equal(await audio.ready, undefined)
  return { audio, ctx, sim }
}

test('speakers get an echo for speakers from the start, and headphones get theirs when somebody puts them on', async () => {
  for (const headphones of [false, true]) {
    const { audio, ctx } = await open('maps/sluice', { headphones }), all = (model: string) => ctx.panners.every(p => p.panningModel === model)
    audio.listener({ x: 9, y: 1.6, z: 3 }, 0, 0)
    audio.play('breaker.fire', { position: { x: 3, y: 1.1, z: 8 } })
    assert.ok(ctx.panners.length > 20 && all(headphones ? 'HRTF' : 'equalpower'))
    audio.settings({ headphones: !headphones })
    assert.ok(all(headphones ? 'equalpower' : 'HRTF'))
  }
})

test('a rival never sounds on the other side, hidden or with the feet behind cover', async () => {
  for (const folder of readdirSync('maps', { withFileTypes: true }).filter(f => f.isDirectory()).map(f => 'maps/' + f.name).filter(f => existsSync(f + '/sim.ts'))) {
    const { audio, ctx, sim } = await open(folder), { pair, pairs } = hide(sim, folder), known = ({ 'maps/sluice': [22.5, 11, 15], 'maps/heliostat': [-18, -7, -11] } as Record<string, number[]>)[folder]
    const hidden = [...known ? [pair({ x: known[0], y: 0, z: known[1] }, { x: known[0], y: 0, z: known[2] }, 90)!] : [], ...pairs(400)]
    const shown = [...folder === 'maps/sluice' ? [pair({ x: -8.75, y: 0, z: 5.25 }, { x: -7.75, y: 0, z: -10.75 }, 10, true)!] : [], ...pairs(400, true)]
    for (const [obscured, list] of [[true, hidden], [false, shown]] as const) for (const { ear, yaw, told } of list) {
      const a = yaw * Math.PI / 180, side = (told.x - ear.x) * Math.cos(a) - (told.z - ear.z) * Math.sin(a)
      ctx.currentTime += 5
      audio.listener(ear, a, 0)
      const before = ctx.panners.length
      audio.play('step.concrete', { position: told, obscured })
      if (ctx.panners.length === before) continue
      // An opening may pull it towards the middle, but it keeps a side, or the echo decides which one it gets.
      const heard = ctx.panners[before].positionX.value, far = Math.hypot(told.x - ear.x, told.y - ear.y, told.z - ear.z)
      assert.ok(heard * Math.sign(side) >= Math.min(Math.abs(side) / far, .3) - 1e-9, `${folder}: ${JSON.stringify({ ear, yaw, told })}`)
    }
  }
})

test('what a rival does comes around the corner from where the picture shows them', async () => {
  const { sim } = await import('../../maps/sluice/sim.ts'), { pair } = hide(sim, 'maps/sluice')
  const { ear, told } = pair({ x: 22.5, y: 0, z: 11 }, { x: 22.5, y: 0, z: 15 }, 90)!, rival = { slot: 1, alive: true, x: told.x, y: 0, z: told.z, vx: 0, vy: 0, vz: 0, grounded: true, sliding: false, water: 0, tether: null }, yaw = .9
  const places = async (sound: (audio: ReturnType<typeof createAudio>) => void) => {
    const { audio, ctx } = await open('maps/sluice')
    audio.listener(ear, yaw, 0)
    const before = ctx.panners.length
    sound(audio)
    return { heard: ctx.panners.slice(before).map(p => [p.positionX.value, p.positionZ.value]), sends: ctx.sends() }
  }
  const at = (y: number, gain = 1) => ({ position: { x: told.x, y, z: told.z }, owner: 1, gain })
  for (const [event, id, y, gain] of [
    [{ type: 'fire', tool: Tool.breaker, alt: false }, 'breaker.fire', 1.12], [{ type: 'throw' }, 'throw', 1.12], [{ type: 'slide' }, 'slide.concrete', .14],
    // The host tells a hit with the place of the attacker, here the listener.
    [{ type: 'hit', attacker: 0, amount: 30, shield: true, x: ear.x, y: ear.y, z: ear.z }, 'shield.hit', 1.12, .62],
  ] as const) {
    const told = await places(audio => createHearing(audio).hear({ tick: 9, slot: 1, ...event } as unknown as GameEvent, { self: 0, ear, runners: [rival as never] }))
    assert.equal(told.heard.length, 1, id)
    assert.deepEqual(told, await places(audio => audio.play(id, at(y, gain))), id)
    const [x, z] = told.heard[0], wx = rival.x - ear.x, wz = rival.z - ear.z, dx = wx * Math.cos(yaw) - wz * Math.sin(yaw), dz = wx * Math.sin(yaw) + wz * Math.cos(yaw)
    assert.ok(Math.abs(Math.atan2(x * dz - z * dx, x * dx + z * dz)) > .1, id + ' comes through the opening, not through the wall')
  }
})

test('a turn of the head turns every step with it, also one around the corner', async () => {
  const { sim } = await import('../../maps/sluice/sim.ts'), { pair } = hide(sim, 'maps/sluice'), rad = Math.PI / 180
  const { ear, told } = pair({ x: 22.5, y: 0, z: 11 }, { x: 22.5, y: 0, z: 15 }, 90)!, to = Math.atan2(ear.x - told.x, ear.z - told.z)
  // First the rival is 60 degrees to the left, then as far to the right.
  const left = to - 60 * rad, right = to + 60 * rad
  for (const headphones of [true, false]) for (const early of [true, false]) {
    const { audio, ctx } = await open('maps/sluice', { headphones })
    const step = () => { const n = ctx.panners.length; audio.play('step.concrete', { position: told, obscured: true }); return ctx.panners[n].positionX }
    for (let i = 0; i < 30; i++) { ctx.currentTime += 1 / 60; audio.listener(ear, left, 0) }
    let x = early ? step() : undefined
    if (x) assert.ok(x.value < 0)
    ctx.currentTime += 1 / 60
    audio.listener(ear, right, 0)
    x ??= step()
    // Headphones fade by themselves, so they get the new side at once. Speakers would click.
    ctx.currentTime += early && !headphones ? .02 : 0
    assert.ok(x.value > 0, `${early ? 'a step that already sounds' : 'a step that starts with the turn'}, ${headphones ? 'headphones' : 'speakers'}`)
  }
})

test('a lasting sound never turns much faster than the head, around a corner and in the open', async () => {
  const deg = Math.PI / 180, clear = { x: 5.25, y: 1.62793, z: 9.25 }
  for (const [id, ears] of [['heliostat', [clear]], ['sluice', []], ['counterweight', []]] as const) {
    const folder = 'maps/' + id, { audio, ctx, sim } = await open(folder), { pairs, shape } = hide(sim, folder), found = [...pairs(20), ...pairs(40, true)], kinds = { bent: 0, open: 0 }
    const list = [...ears.map(ear => ({ ear, at: { x: 10.25, y: .00781, z: 9.25 }, obscured: false })), ...found.map(({ ear, shot, told }, i) => ({ ear, at: shot, obscured: i < 20 && told === shot })),
      // Nothing between them, from every height.
      ...found.slice(0, 20).map(({ ear }, i) => ({ ear, at: { x: ear.x + .3, y: ear.y + (i - 10) / 8, z: ear.z - .4 }, obscured: false }))]
    for (const { ear, at, obscured } of list) {
      const turn = (degrees: number, pitch = 0) => { ctx.currentTime += 1 / 144; audio.listener(ear, degrees * deg, pitch) }
      ctx.currentTime += 5
      turn(0)
      const before = ctx.panners.length, beam = audio.loop('beam', { position: at, obscured })
      if (ctx.panners.length === before) { beam.stop(); continue }
      const pan = ctx.panners[before], place = () => { const v = [pan.positionX.value, pan.positionY.value, pan.positionZ.value], m = Math.hypot(...v); return v.map(c => c / m) }
      for (let i = 0; i < 100; i++) turn(0)
      const side = (degrees: number) => ((at.x - ear.x) * Math.cos(degrees * deg) - (at.z - ear.z) * Math.sin(degrees * deg)) / Math.hypot(at.x - ear.x, at.y - ear.y, at.z - ear.z)
      kinds[shape.open(ear.x, ear.y, ear.z, at.x, at.y, at.z) && !obscured ? 'open' : 'bent']++
      // All the way round, and a little at a time through straight ahead and straight behind.
      const ahead = Math.atan2(ear.x - at.x, ear.z - at.z) / deg
      for (const [from, to, step] of [[0, 360, 1], [ahead - 2, ahead + 2, .1], [ahead + 178, ahead + 182, .1]]) {
        turn(from)
        for (let a = from, was = place(); a < to;) {
          turn(a += step)
          const now = place(), moved = 2 * Math.asin(Math.min(1, Math.hypot(...now.map((v, i) => v - was[i])) / 2)) / deg
          assert.ok(moved < 3.1 * step, `${id}: ${moved.toFixed(1)} degrees for ${step} at ${a.toFixed(1)} of ${JSON.stringify({ ear, at, obscured })}`)
          assert.ok(now[0] * side(a) > -1e-9, id + ' changes sides')
          was = now
        }
      }
      beam.stop()
    }
    assert.ok(kinds.bent > 25 && kinds.open > 10, JSON.stringify(kinds))
  }
})

test('a rival who steps out of cover takes a lasting sound along, and it never leaps', async () => {
  let out = 0
  for (const folder of ['maps/sluice', 'maps/heliostat', 'maps/counterweight']) {
    const { audio, ctx, sim } = await open(folder), { pairs, shape } = hide(sim, folder)
    for (const { ear, shot, yaw } of pairs(200, true)) {
      const sees = (p: Vec) => shape.open(ear.x, ear.y, ear.z, p.x, p.y, p.z), look = () => { ctx.currentTime += 1 / 144; audio.listener(ear, yaw * Math.PI / 180, 0) }
      // The nearest place in view around there, a few steps away at most.
      const free = [.5, 1, 1.5, 2, 2.5].flatMap(r => Array.from({ length: 8 }, (_, k) => ({ x: shot.x + r * Math.cos(k * Math.PI / 4), y: shot.y, z: shot.z + r * Math.sin(k * Math.PI / 4) }))).find(sees)
      if (sees(shot) || !free) continue
      ctx.currentTime += 5
      look()
      const before = ctx.panners.length, beam = audio.loop('beam', { position: shot })
      if (ctx.panners.length === before) { beam.stop(); continue }
      const pan = ctx.panners[before], place = () => { const v = [pan.positionX.value, pan.positionY.value, pan.positionZ.value], m = Math.hypot(...v); return v.map(c => c / m) }
      for (let i = 0; i < 60; i++) look()
      const first = place()
      beam.update({ position: free })
      let most = 0
      for (let i = 0, was = first; i < 80; i++) {
        look()
        const now = place()
        most = Math.max(most, Math.hypot(...now.map((v, k) => v - was[k])))
        was = now
      }
      const all = Math.hypot(...place().map((v, k) => v - first[k]))
      if (all > .35) { out++; assert.ok(most < .3 * all, `${most.toFixed(2)} of ${all.toFixed(2)} in one picture at ${JSON.stringify({ ear, shot })}`) }
      beam.stop()
    }
  }
  assert.ok(out > 4, out + ' came from aside')
})

test('a door on the other side says less than a shot whose depth the height took', async () => {
  const { audio, ctx } = await open('maps/sluice', { headphones: false }), through = async (degrees: number) => {
    ctx.currentTime += 9
    audio.listener({ x: 36.75, y: 1.62402, z: 1.75 }, degrees * Math.PI / 180, 0)
    const before = ctx.sends()
    audio.play('riveter.fire', { owner: 1, position: { x: 32.75, y: 5.62391, z: -14.25 } })
    return Math.max(...ctx.sends().map((v, s) => v - before[s]))
  }
  // With the shot to the left and the door to the right, and with both on one side. Chrome heard the door louder at six tenths.
  assert.ok(await through(5) < .35 * await through(30))
})

test('what lasts stays on its side on speakers with all of its echo, wherever the head turns and whoever runs', async () => {
  // Places from reviews, where a door was louder than a hidden beam.
  const known: Record<string, { ear: Vec; yaw: number; shot: Vec }[]> = {
    heliostat: [{ ear: { x: -7.75, y: 1.6278125, z: 6.25 }, yaw: 266, shot: { x: 18.11862691, y: .4078125, z: 16.96513611 } }],
    sluice: [{ ear: { x: 36.75, y: 1.62402, z: 1.75 }, yaw: 5, shot: { x: 32.75, y: 5.62391, z: -14.25 } }],
  }
  for (const [id, call] of [['heliostat', 'travel'], ['sluice', 'gate.hit'], ['counterweight', 'cw.creak']]) {
    const folder = 'maps/' + id, rooms = JSON.parse(readFileSync(folder + '/generated/rooms.json', 'utf8')) as Rooms, { audio, ctx, sim } = await open(folder, { headphones: false }), { pairs } = hide(sim, folder)
    const list = [...known[id] ?? [], ...pairs(30, false, 125), ...pairs(10, true, 125)], deg = Math.PI / 180
    let played = 0
    for (const [n, { ear, yaw, shot }] of list.entries()) for (const sound of ['beam', call]) {
      const at = { x: shot.x, y: shot.y, z: shot.z }, look = (degrees: number) => { ctx.currentTime += 1 / 60; audio.listener(ear, degrees * deg, 0) }
      // To the right is positive in both.
      const lean = (degrees: number) => ctx.balance(pan, rooms) * Math.sign((at.x - ear.x) * Math.cos(degrees * deg) - (at.z - ear.z) * Math.sin(degrees * deg)), where = `${id}, ${sound}: ${JSON.stringify({ ear, yaw, shot })}`
      ctx.currentTime += 9
      look(yaw)
      const first = ctx.panners.length, loop = sound === 'beam' ? audio.loop(sound, { position: at }) : void audio.play(sound, { position: at }), pan = ctx.panners[first]
      if (pan) {
        played++
        for (let i = 0; i < 90; i++) { look(yaw); assert.ok(lean(yaw) > -1, `${lean(yaw)} dB after ${i} pictures, ${where}`) }
        const still = ctx.sends()
        for (let d = 0; d < 360; d += 6) { look(yaw + d); if (d % 30 === 0) { look(yaw + d); look(yaw + d); assert.ok(lean(yaw + d) > -1, `${lean(yaw + d)} dB at ${yaw + d} degrees, ${where}`) } }
        assert.deepEqual(ctx.sends().map(v => v.toFixed(4)), still.map(v => v.toFixed(4)), 'a turn of the head changes the echo')
        // Somebody runs past the doors with the beam. Rooms come and go without a jump in any of them.
        for (let i = 0, was = still, wrong = 0; loop && i < 90; i++, was = ctx.sends()) {
          at.x += 8 / 60 * Math.cos(n * 2.4); at.z += 8 / 60 * Math.sin(n * 2.4)
          loop.update({ position: at })
          look(yaw)
          if (ctx.panners.length > first + 1) break
          wrong = lean(yaw) < -1 ? wrong + 1 : 0
          assert.ok(wrong < 3, 'on the wrong side for three pictures, ' + where)
          ctx.sends().forEach((v, s) => assert.ok(v > .6 * was[s] - .001, `space ${s} falls from ${was[s]} to ${v}, ${where}`))
        }
      }
      loop?.stop()
      for (const source of ctx.sources.splice(0)) source.onended?.()
    }
    assert.ok(played > 50, played + ' played')
  }
})

test('the echo of another room comes from its door from the first picture on', async () => {
  const { audio, ctx } = await open('maps/heliostat'), ear = { x: 28.25, y: 1.6, z: 6.75 }, doors = ctx.panners.slice(14)
  const where = () => doors.map(p => [p.positionX.value, p.positionZ.value])
  audio.listener(ear, 0, 0)
  for (const at of [{ x: 2.4, y: 1.1, z: 17.5 }, { x: 18, y: 1.1, z: 3 }]) audio.play('breaker.fire', { position: at })
  const first = where()
  for (let i = 0; i < 120; i++) { ctx.currentTime += 1 / 60; audio.listener(ear, 0, 0) }
  assert.ok(first.some(([x, z]) => Math.hypot(x, z) > .5), 'one of them sounds')
  first.forEach(([x, z], i) => { if (x || z) assert.ok(Math.hypot(x - where()[i][0], z - where()[i][1]) < .05, `door ${i}: ${[x, z]} at first, then ${where()[i]}`) })
})

test('a loop that goes back and forth between two rooms leaves nothing behind', async () => {
  const { audio, ctx } = await open('maps/heliostat'), places = [{ x: 18, y: 1.1, z: 3 }, { x: 1, y: 1.1, z: -3 }], loop = audio.loop('light', { position: places[0] })
  let most = 0
  for (let i = 0; i < 400; i++) {
    ctx.currentTime += .1
    loop.update({ position: places[Math.floor(i / 10) % 2] })
    audio.listener({ x: 9, y: 1.6, z: 4 }, 0, 0)
    if (i === 79) most = ctx.edges + 1
    if (i > 79) assert.ok(ctx.edges <= most, `${ctx.edges} instead of ${most} connections after ${i / 10} s`)
  }
  loop.stop()
  for (const source of ctx.sources) source.onended?.()
  assert.ok(ctx.sends().every(v => v === 0))
})

test('a map that nobody listened to is packed, served and played without an echo', async t => {
  mkdirSync('.audit', { recursive: true })
  const folder = mkdtempSync('.audit/unheard-').replaceAll('\\', '/'), id = '../' + folder, warn = t.mock.method(console, 'warn', () => {})
  try {
    cpSync('tools/map-starter', folder, { recursive: true })
    await assert.doesNotReject(packMap(id, folder + '/dist/whole'))
    assert.ok(existsSync(folder + '/dist/whole/sound/rooms.json'))
    rmSync(folder + '/generated/rooms.json')
    await packMap(id, folder + '/dist/bare')
    assert.ok(existsSync(folder + '/dist/bare/sound/bank.json') && !existsSync(folder + '/dist/bare/sound/rooms.json'))
    const match = await startMatch({ map: id }), get = (path: string) => fetch(new URL(path, match.url))
    try {
      const list = await (await get('/assets.json')).json() as Record<'core' | 'map', string[]>
      assert.ok(!list.map.includes('sound/rooms.json'))
      for (const path of list.map) assert.equal((await get('/map/' + path)).status, 200, path)
      const { audio, ctx } = await open(folder, { mapLoad: async path => { const answer = await get('/map/' + path); if (!answer.ok) throw Error('No ' + path); return answer.arrayBuffer() } })
      audio.listener({ x: 0, y: 1.6, z: 0 }, 0, 0)
      audio.play('breaker.fire', { position: { x: 3, y: 1.1, z: 2 } })
      assert.ok(ctx.panners.length > 0 && ctx.sends().length === 0 && warn.mock.callCount() === 1)
      const before = ctx.sources.length
      audio.loop('shield.low', { position: { x: 3, y: 1.1, z: 2 } })
      assert.equal(ctx.sources.length, before + 1)
    } finally { await match.close() }
  } finally { rmSync(folder, { recursive: true, force: true }) }
})

test('a loop takes the echo of the place it moves to', async () => {
  const lip = { x: 18, y: 1.1, z: 3 }, throat = { x: 1, y: 1.1, z: -3 }, ear = { x: 1, y: 1.6, z: 4 }
  async function light(from: Vec) {
    const { audio, ctx } = await open('maps/heliostat')
    // It starts before anybody knows where the ears are, as at the beginning of a match.
    const loop = audio.loop('light', { position: from })
    for (let i = 0; i < 40; i++) { ctx.currentTime += .1; if (i === 9) loop.update({ position: throat }); audio.listener(ear, 0, 0) }
    return ctx.sends()
  }
  const moved = await light(lip), always = await light(throat)
  assert.ok(Math.max(...always) > .05)
  moved.forEach((v, i) => assert.ok(Math.abs(v - always[i]) < .01 + .05 * always[i], `space ${i}: ${v} instead of ${always[i]}`))
})

test('a loop with a place waits for the first picture, one without does not', async () => {
  const { audio, ctx } = await open('maps/sluice'), ear = { x: 9, y: 1.6, z: 3 }, echoes = ctx.panners.length
  audio.loop('pump.0.idle', { position: { x: 13, y: 1.9, z: 3 } })
  assert.equal(ctx.sources.length, 0)
  audio.loop('shield.low')
  assert.equal(ctx.sources.length, 1)
  audio.listener(ear, Math.PI, 0)
  assert.equal(ctx.sources.length, 2)
  // With the back to the north the east is on the left, from the first moment.
  assert.ok(ctx.panners[echoes].positionX.value < 0)
})

test('broken or old rooms leave the match without an echo and nothing worse', async t => {
  const warn = t.mock.method(console, 'warn', () => {}), good = readFileSync('maps/sluice/generated/rooms.json', 'utf8')
  for (const [i, text] of ['{', 'null', '{"spaces":[],"probes":[],"links":[]}', good.replace(/"print":"\w/, '"print":"x'), JSON.stringify({ ...JSON.parse(good), spaces: [], probes: [], links: [] })].entries()) {
    const { audio, ctx } = await open('maps/sluice', {}, text)
    for (let n = 0; n < 3; n++) { ctx.currentTime += .1; audio.listener({ x: 9 + n, y: 1.6, z: 3 }, 0, 0); audio.play('breaker.fire', { position: { x: 3, y: 1.1, z: 8 } }) }
    assert.ok(ctx.panners.length > 0)
    assert.deepEqual(ctx.sends(), [], text.slice(0, 40))
    assert.equal(warn.mock.callCount(), i + 1)
  }
})
