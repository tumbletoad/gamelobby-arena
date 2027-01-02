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
  /** Every connection as it stands, from both ends. */
  wires = new Map<object, Set<object>>()
  private feeds = new Map<object, Set<object>>()
  private cut(from: object, to: object) { this.feeds.get(to)?.delete(from); return this.wires.get(from)?.delete(to) }
  private into(node: object) { return [...this.feeds.get(node) ?? []] as { gain: Param; frequency: Param; delayTime: Param }[] }
  startRendering() {}
  node(more: object = {}) {
    const { wires, feeds } = this, cut = this.cut.bind(this), node = {
      connect(to: object) { wires.set(node, (wires.get(node) ?? new Set()).add(to)); feeds.set(to, (feeds.get(to) ?? new Set()).add(node)); return to }, disconnect(to?: object) {
        if (!to) { for (const next of wires.get(node) ?? []) cut(node, next); wires.delete(node) }
        else if (!cut(node, to)) throw Error('InvalidAccessError')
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
  echoes: object[] = []
  createConvolver() { const echo = this.node(); this.echoes.push(echo); return echo }
  createPanner() { const pan = this.node(); this.panners.push(pan as never); return pan }
  createBuffer(channels: number, length: number, rate: number) { return { length, duration: length / rate, numberOfChannels: channels, copyToChannel() {} } }
  async decodeAudioData() { return { numberOfChannels: 1, duration: 1e9 } }
  get edges() { let n = 0; for (const to of this.wires.values()) n += to.size; return n }
  /** Strength of everything that now goes into the echo of each space. */
  sends() {
    return this.echoes.map(echo => this.into(this.into(echo)[0]).reduce((sum, send) => sum + send.gain.value, 0))
  }
  /** How much louder two speakers give the right ear a sound, in dB, with what it rings in every space and what the walls throw back. `first` is its panner. Of a short sound only what comes within `seconds` counts. */
  balance(first: Paper['panners'][number], { spaces }: Rooms, seconds = Infinity) {
    const before = (a: object) => this.into(a)[0], after = (a: object) => [...this.wires.get(a) ?? []] as { gain: Param }[]
    const filter = before(first), volume = before(filter), direct = (volume.gain.value * after(first)[0].gain.value) ** 2, sends = this.sends()
    const low = (hz: number, edge: number) => 1 / (1 + (hz / edge) ** 4), right = ({ positionX: { value: x }, positionZ: { value: z } }: typeof first) => x / (Math.hypot(x, z) || 1)
    let all = 0, more = 0
    // Most of a beam is deep, as with most machines.
    for (const [b, part] of [.65, .25, .1].entries()) {
      const add = (power: number, pan?: typeof first) => { all += power; if (pan) more += power * right(pan) }
      add(part * direct * low(bands[b], filter.frequency.value), first)
      for (const wall of this.panners.slice(0, 14)) for (const gain of this.into(wall)) { const dull = before(gain); if (before(dull).delayTime.value < seconds) add(part * gain.gain.value ** 2 * low(bands[b], dull.frequency.value), wall) }
      spaces.forEach((space, s) => {
        if (!sends[s]) return
        const [inside, outside] = after(this.echoes[s]).map(n => n.gain.value ** 2), ring = part * sends[s] ** 2 * loudness(space, 31 * s + 7, seconds)[b]
        add(ring * inside); add(ring * outside * low(bands[b], 3800), this.panners[14 + s])
      })
    }
    return 10 * Math.log10((all + more) / (all - more))
  }
}
const known = new Map<object, Map<number, number[]>>()
/** What a space gives back of a sound within `seconds`, per band. */
function loudness(space: Rooms['spaces'][number], seed: number, seconds: number) {
  const times = known.get(space) ?? new Map<number, number[]>(), level = () => strength(impulse(48000, space, seed)) ** -.6
  known.set(space, times)
  if (!times.has(seconds)) { const all = level(); times.set(seconds, space.echo.map(row => all * row.reduce((sum, v, k) => edgeOf[k] < seconds ? sum + 10 ** (v / 10) * (edgeOf[k + 1] - edgeOf[k]) : sum, 0))) }
  return times.get(seconds)!
}
/** The maps of the game. They have to hold every check in full, and a new map as much as it offers. */
const shipped = ['maps/sluice', 'maps/heliostat', 'maps/counterweight']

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

test('a hidden rival is heard from the opening their sound comes through, and one in view from where the eye is', async t => {
  for (const folder of readdirSync('maps', { withFileTypes: true }).filter(f => f.isDirectory()).map(f => 'maps/' + f.name).filter(f => existsSync(f + '/sim.ts'))) {
    const { audio, ctx, sim } = await open(folder), { pair, pairs, comes } = hide(sim, folder), known = ({ 'maps/sluice': [22.5, 11, 15], 'maps/heliostat': [-18, -7, -11] } as Record<string, number[]>)[folder]
    const hidden = [...known ? [pair({ x: known[0], y: 0, z: known[1] }, { x: known[0], y: 0, z: known[2] }, 90)!] : [], ...pairs(400)]
    const shown = [...folder === 'maps/sluice' ? [pair({ x: -8.75, y: 0, z: 5.25 }, { x: -7.75, y: 0, z: -10.75 }, 10, true)!] : [], ...pairs(400, true)]
    for (const [obscured, list] of [[true, hidden], [false, shown]] as const) {
      // The maps of the game have plenty of corners. A new map may be an open field.
      if (shipped.includes(folder)) assert.ok(list.length >= 400, `${folder} has only ${list.length}`)
      else if (list.length < 400) t.diagnostic(`${folder} has only ${list.length} places for ${obscured ? 'a hidden rival' : 'a rival with the feet behind cover'} instead of 400, so less is checked`)
      // A blast on the floor comes over a low edge just as a step does.
      for (const id of ['step.concrete', 'explode.slug']) for (const { ear, yaw, told } of list) {
        const a = yaw * Math.PI / 180, from = comes(ear, told, obscured)
        ctx.currentTime += 5
        audio.listener(ear, a, 0)
        const before = ctx.panners.length
        audio.play(id, { position: told, obscured })
        if (ctx.panners.length === before) continue
        const { positionX: { value: x }, positionZ: { value: z } } = ctx.panners[before]
        assert.ok(Math.hypot(x - (from.x * Math.cos(a) - from.z * Math.sin(a)), z - (from.x * Math.sin(a) + from.z * Math.cos(a))) < 1e-6, `${folder}: ${JSON.stringify({ id, ear, yaw, told, x, z, from })}`)
      }
    }
  }
})

test('the search for hidden rivals ends in an open arena', async () => {
  const { sim } = await import('../../maps/sluice/sim.ts'), { pairs } = hide({ ...sim, level: { ...sim.level, solids: sim.level.solids.map(s => ({ ...s, blocks: 1 })), movers: sim.level.movers.map(m => ({ ...m, solids: m.solids.map(s => ({ ...s, blocks: 1 })) })) } }, 'maps/sluice')
  assert.deepEqual([...pairs(20)], [])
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

test('a sound stays at its place in the map however the head turns and nods, and speakers never mind the nod', async () => {
  const deg = Math.PI / 180
  for (const id of ['heliostat', 'sluice', 'counterweight']) {
    const folder = 'maps/' + id, { audio, ctx, sim } = await open(folder), speakers = await open(folder, { headphones: false }), { pairs, comes, shape } = hide(sim, folder), hidden = [...pairs(20)], kinds = { bent: 0, open: 0 }
    const list = [...hidden.map(({ ear, shot }) => ({ ear, at: shot, obscured: true })), ...[...pairs(40, true)].map(({ ear, shot }) => ({ ear, at: shot, obscured: false })),
      // Nothing between them, from every height.
      ...hidden.map(({ ear }, i) => ({ ear, at: { x: ear.x + .3, y: ear.y + (i - 10) / 8, z: ear.z - .4 }, obscured: false }))]
    for (const { ear, at, obscured } of list) {
      const both = [audio, speakers.audio], from = comes(ear, at, obscured)
      const turn = (degrees: number, pitch: number) => { for (const c of [ctx, speakers.ctx]) c.currentTime += 1 / 60; for (const a of both) a.listener(ear, degrees * deg, pitch * deg) }
      for (const c of [ctx, speakers.ctx]) c.currentTime += 5
      turn(0, 0)
      const before = [ctx.panners.length, speakers.ctx.panners.length], beams = both.map(a => a.loop('beam', { position: at, obscured }))
      if (ctx.panners.length === before[0]) { for (const beam of beams) beam.stop(); continue }
      const [pan, flat] = [ctx.panners[before[0]], speakers.ctx.panners[before[1]]]
      kinds[shape.open(ear.x, ear.y, ear.z, at.x, at.y, at.z) && !obscured ? 'open' : 'bent']++
      for (const pitch of [-88, -48, 0, 60]) for (let yaw = 0; yaw < 360; yaw += 15) {
        turn(yaw, pitch); turn(yaw, pitch); turn(yaw, pitch)
        const [x, y, z] = [pan.positionX.value, pan.positionY.value, pan.positionZ.value], depth = z * Math.cos(pitch * deg) + y * Math.sin(pitch * deg), up = y * Math.cos(pitch * deg) - z * Math.sin(pitch * deg)
        const map = [x * Math.cos(yaw * deg) + depth * Math.sin(yaw * deg), up, depth * Math.cos(yaw * deg) - x * Math.sin(yaw * deg)], where = `${id}: ${JSON.stringify({ ear, at, obscured, yaw, pitch })}`
        assert.ok(Math.hypot(map[0] - from.x, map[1] - from.y, map[2] - from.z) < 1e-6, where)
        // Two speakers share a sound by its angle across the front, so nothing but left and right may reach them.
        const [fx, fz] = [flat.positionX.value, flat.positionZ.value]
        assert.ok(Math.abs(fx / Math.hypot(fx, fz) - x) < 2e-2, `${fx / Math.hypot(fx, fz)} instead of ${x}, ${where}`)
      }
      for (const beam of beams) beam.stop()
    }
    assert.ok(kinds.bent > 25 && kinds.open > 10, JSON.stringify(kinds))
  }
})

test('a rival who steps out of cover takes a lasting sound along, and it never leaps', async () => {
  let out = 0
  for (const folder of ['maps/sluice', 'maps/heliostat', 'maps/counterweight']) {
    const { audio, ctx, sim } = await open(folder), { pairs, shape } = hide(sim, folder)
    // A friend, whose place is known behind a wall as well.
    for (const { ear, shot, yaw } of pairs(200)) {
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

// Places from reviews, where a door or a wall was louder than the sound itself. The feet of the ear and of the rival, and the degrees of the head.
const reviewed: Record<string, { ear: [number, number, number]; rival: [number, number, number]; yaw: number; pitch?: number }[]> = {
  'maps/heliostat': [{ ear: [-7.75, 0, 6.25], rival: [18.25, 0, 17.25], yaw: 266 }],
  'maps/sluice': [{ ear: [36.75, 0, 1.75], rival: [32.75, 4.5, -14.25], yaw: 5 }, { ear: [-22.25, -4.0957, 1.5], rival: [-.25, .0039, 15.75], yaw: -111, pitch: -48 }],
}
for (const folder of shipped) test(`around a corner every sound keeps its side on speakers with all that comes back from the walls, in ${folder}`, async () => {
  const rooms = JSON.parse(readFileSync(folder + '/generated/rooms.json', 'utf8')) as Rooms, { sim } = await open(folder), { pair, pairs } = hide(sim, folder), deg = Math.PI / 180
  const call = { 'maps/heliostat': 'travel', 'maps/sluice': 'gate.hit', 'maps/counterweight': 'cw.creak' }[folder]!
  const flat = ([x, y, z]: number[]) => ({ x, y, z }), known = (reviewed[folder] ?? []).flatMap(({ ear, rival, yaw, pitch = 0 }) => [false, true].map(shown => ({ found: pair(flat(ear), flat(rival), yaw, shown), pitch, shown })).filter(p => p.found))
  const list = [...known.map(({ found, pitch, shown }) => ({ ...found!, pitch, shown })), ...[...pairs(24, false, 125)].map((p, i) => ({ ...p, pitch: [0, -48, 70][i % 3], shown: false })), ...[...pairs(8, true, 125)].map((p, i) => ({ ...p, pitch: [0, -48][i % 2], shown: true }))]
  assert.equal(known.length, reviewed[folder]?.length ?? 0)
  let clearly = 0
  for (const [n, { ear: from, yaw, pitch, shot, told, shown }] of list.entries()) {
    // Every place with a device of its own, which has looked at all moving parts.
    const { audio, ctx } = await open(folder, { headphones: false })
    for (let i = 0; i < 520; i++) audio.listener(from, yaw * deg, 0)
    for (const sound of ['beam', call, 'riveter.fire', 'step.concrete']) {
      const at = { ...(sound.startsWith('step') ? told : shot) }, ear = { ...from }, obscured = !shown && sound !== call, look = (degrees: number, nod = pitch) => { ctx.currentTime += 1 / 60; audio.listener(ear, degrees * deg, nod * deg) }
      ctx.currentTime += 9
      look(yaw)
      const first = ctx.panners.length, loop = sound === 'beam' ? audio.loop(sound, { position: at, obscured }) : void audio.play(sound, { position: at, obscured }), pan = ctx.panners[first], short = sound === 'riveter.fire' || sound === 'step.concrete'
      if (!pan) continue
      // The panner itself is checked above. Here nothing that comes back may say anything else.
      const side = () => pan.positionX.value, lean = () => ctx.balance(pan, rooms, short ? .1 : Infinity) * Math.sign(side()), where = (what: string) => `${what}, ${sound}: ${JSON.stringify({ ear, yaw, pitch, at, obscured })}`
      const over = (least: number, what: () => string) => { const dB = lean(); if (!(dB > least)) assert.fail(`${dB.toFixed(2)} dB ${where(what())}`); return dB }
      const clear = () => { if (obscured && Math.abs(side()) >= .5) { clearly++; over(2, () => 'though it is clearly to one side') } }
      over(-1, () => 'at once')
      clear()
      if (!short) {
        for (let i = 0; i < 30; i++) { look(yaw); over(-1, () => `after ${i} pictures`) }
        const still = ctx.sends()
        for (let d = 0; d < 360; d += 6) { const nod = [pitch, 0, -88, 45][d / 6 % 4]; look(yaw + d, nod); if (d % 30 === 0) { look(yaw + d, nod); look(yaw + d, nod); over(-1, () => `at ${yaw + d} and ${nod} degrees`); clear() } }
        assert.deepEqual(ctx.sends().map(v => v.toFixed(4)), still.map(v => v.toFixed(4)), 'a turn of the head changes the echo')
        // Somebody runs past the doors with the beam, and then the ear does. Rooms come and go without a jump in any of them.
        for (let i = 0, was = still, wrong = 0; loop && i < 120; i++, was = ctx.sends()) {
          const who = i < 60 ? at : ear
          who.x += 8 / 60 * Math.cos(n * 2.4); who.z += 8 / 60 * Math.sin(n * 2.4)
          loop.update({ position: at })
          look(yaw)
          if (ctx.panners.length > first + 1) break
          wrong = lean() < -1 ? wrong + 1 : 0
          if (wrong === 3) over(-1, () => 'for three pictures')
          ctx.sends().forEach((v, s) => { if (!(v > .6 * was[s] - .004)) assert.fail(where(`space ${s} falls from ${was[s]} to ${v}`)) })
        }
      }
      loop?.stop()
      for (const source of ctx.sources.splice(0)) source.onended?.()
    }
  }
  assert.ok(clearly > 60, clearly + ' clearly to one side')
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
