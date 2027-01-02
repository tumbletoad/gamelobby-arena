import { strict as assert } from 'node:assert'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { test } from 'node:test'
import { createAudio, createHearing, type HearingView, type Load, type Params, type Settings } from '../../src/audio/index.ts'
import { levels, mixer, type Bus } from '../../src/audio/mix.ts'
import { start } from '../../src/audio/rooms.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { DroneInput } from '../../src/client/drone.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { createWatching } from '../../src/client/watch.ts'
import type { Frame } from '../../src/net/client.ts'
import { ANGLE, ANGLE_STEPS, type Vec } from '../../src/sim/math.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { Tool, type GameEvent, type Runner } from '../../src/sim/types.ts'
// @ts-expect-error The build scripts are plain JavaScript.
import { packMap } from '../../tools/maps.mjs'
// @ts-expect-error So is the server.
import { startMatch } from '../../tools/match/server.mjs'
import { cue, locate, type Cue } from '../../src/net/cues.ts'
import { Interest, visibleSlots } from '../../src/net/interest.ts'
import { capture } from '../../src/net/snapshot.ts'
import { pointsOf } from '../../src/sim/shapes.ts'
import { createRunner } from '../../src/sim/runner.ts'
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
  setValueCurveAtTime(curve: Float32Array, t: number, seconds: number) { for (const [i, v] of curve.entries()) this.turns.push({ v, t: t - 1e-4 + seconds * i / (curve.length - 1), tau: 1e-6 }) }
  cancelScheduledValues(t: number) {
    const late = this.turns.filter(e => e.t >= t)
    // A device that is past that moment by now stays where that took it.
    if (late.some(e => e.t <= this.ctx.currentTime)) this.value = this.value
    else this.turns = this.turns.filter(e => e.t < t)
  }
}
class Paper {
  currentTime = 0; sampleRate = 8000; destination = {}
  panners: { panningModel: string; positionX: Param; positionY: Param; positionZ: Param }[] = []
  sources: { onended?(): void; start(t: number): void; begins: number }[] = []
  /** Every connection as it stands, from both ends. */
  wires = new Map<object, Set<object>>()
  private feeds = new Map<object, Set<object>>()
  private cut(from: object, to: object) { this.feeds.get(to)?.delete(from); return this.wires.get(from)?.delete(to) }
  private into(node: object) { return [...this.feeds.get(node) ?? []] as { type?: string; gain: Param; frequency: Param; Q: Param; delayTime: Param }[] }
  startRendering() {}
  node(more: object = {}) {
    const { wires, feeds } = this, cut = this.cut.bind(this), node = {
      connect(to: object) { wires.set(node, (wires.get(node) ?? new Set()).add(to)); feeds.set(to, (feeds.get(to) ?? new Set()).add(node)); return to }, disconnect(to?: object) {
        if (!to) { for (const next of wires.get(node) ?? []) cut(node, next); wires.delete(node) }
        else if (!cut(node, to)) throw Error('InvalidAccessError')
      }, begins: NaN, start(t: number) { node.begins = t }, stop() {}, ...more,
      ...Object.fromEntries(['gain', 'frequency', 'Q', 'delayTime', 'playbackRate', 'positionX', 'positionY', 'positionZ', 'pan'].map(k => [k, new Param(this)])),
    }
    return node
  }
  createGain() { const node = this.node() as unknown as { gain: Param }; node.gain.value = 1; return node as object }
  createBiquadFilter() { return this.node({ type: 'lowpass' }) }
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
    // Between the volume and the panner lie the low-pass and, for a sound from another floor, a shelf and a peak.
    const way = [before(first)] as ReturnType<Paper['into']>
    while (way[0].type) way.unshift(before(way[0]))
    const volume = way.shift()!, direct = (volume.gain.value * after(first)[0].gain.value) ** 2, sends = this.sends()
    const low = (hz: number, edge: number) => 1 / (1 + (hz / edge) ** 4), right = ({ positionX: { value: x }, positionZ: { value: z } }: typeof first) => x / (Math.hypot(x, z) || 1)
    let all = 0, more = 0
    // Most of a beam is deep, as with most machines.
    for (const [b, part] of [.65, .25, .1].entries()) {
      const add = (power: number, pan?: typeof first) => { all += power; if (pan) more += power * right(pan) }
      add(part * direct * way.reduce((all, { type, frequency: { value: hz }, gain: { value: dB }, Q }) => {
        const f = bands[b], share = type === 'lowshelf' ? 1 / (1 + (f / hz) ** 2) : 1 / (1 + (Q.value * (f / hz - hz / f)) ** 2)
        return all * (type === 'lowpass' ? low(f, hz) : 10 ** (dB * share / 10))
      }, 1), first)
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
  return { audio, ctx, sim, machine }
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

test('guns give way to a signal longer and further than to a step, and a signal to nothing', () => {
  const ctx = new Paper(), mix = mixer(ctx as unknown as OfflineAudioContext, {} as AudioNode)
  const at = (t: number, bus: 'tool' | 'objective' | 'machine') => { ctx.currentTime = t; return mix.buses[bus].gain.value / levels[bus][4] }
  mix.duck('step')
  const step = at(.1, 'tool')
  assert.ok(Math.abs(step - levels.tool[5]) < .02 && at(.1, 'objective') === 1 && at(.1, 'machine') < .3)
  ctx.currentTime = 2
  mix.duck('signal')
  const signal = at(2.1, 'tool')
  assert.ok(signal < step - .1)
  // A step in between neither ends it early nor leaves anything down.
  mix.duck('step')
  assert.ok(Math.abs(at(2.19, 'tool') - signal) < .02 && at(2.19, 'objective') === 1)
  for (const bus of ['tool', 'objective', 'machine'] as const) assert.ok(at(4, bus) > .99)
})

test('every signal and every step gets its whole gap, whichever was asked for first', () => {
  /** Asks at times, each for something heard `late` seconds later, and reads what the groups, the echo and the contact band do then. */
  const played = (asks: [at: number, foot: boolean, late?: number][], times: number[]) => {
    const ctx = new Paper(), mix = mixer(ctx as unknown as OfflineAudioContext, {} as AudioNode), [band] = ctx.wires.get(mix.back)! as Set<{ gain: Param }>, [own] = ctx.wires.get(mix.buses.confirm)! as Set<{ gain: Param }>
    const all = [...asks.map(([at, foot, late]) => ({ at, run: () => { mix.duck(foot ? 'step' : 'signal', late); if (foot) mix.duck('rival', late) } })), ...times.map(at => ({ at, run: undefined }))].sort((a, b) => a.at - b.at), heard: Record<'tool' | 'machine' | 'back' | 'band' | 'own' | 'kin' | 'confirm' | 'alarm', number>[] = []
    for (const { at, run } of all) {
      ctx.currentTime = at
      if (run) run()
      else heard.push({ tool: mix.buses.tool.gain.value / levels.tool[4], machine: mix.buses.machine.gain.value / levels.machine[4], back: mix.back.gain.value, band: band.gain.value, own: own.gain.value, kin: mix.kin.gain.value,
        confirm: mix.buses.confirm.gain.value / levels.confirm[4], alarm: mix.buses.alarm.gain.value / levels.alarm[4] })
    }
    return heard
  }
  const near = (a: number, b: number, by = .02) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`)
  // One signal holds for 200 ms and one step for 136, and no longer.
  const [held, free] = played([[0, false]], [.199, .5]), [stood, gone] = played([[0, true]], [.135, .4])
  near(held.tool, .3); near(held.back, .2); assert.equal(held.kin, 1); assert.ok(free.tool > .9 && free.back > .9)
  near(stood.tool, levels.tool[5]); near(stood.machine, .28); assert.ok(gone.tool > .9 && gone.machine > .9)
  // The second signal while the first still sounds.
  const [second, after] = played([[0, false], [.12, false]], [.319, .7])
  near(second.tool, .3); near(second.back, .2); assert.ok(after.tool > .95)
  // A signal from far away is asked for first and heard last, and so is a step.
  const [first, last] = played([[0, false, .1], [.016, false]], [.06, .299])
  for (const { tool, back } of [first, last]) { near(tool, .3); near(back, .2) }
  const [here, there] = played([[0, true, .1], [.016, true]], [.06, .16])
  for (const { tool, band } of [here, there]) { near(tool, levels.tool[5]); near(band, -9, .1) }
  // Steps of two runners 40 ms apart, in both orders. The later one keeps its end.
  for (const asks of [[[0, true, .005], [0, true, .045]], [[0, true, .045], [0, true, .005]], [[.005, true], [.045, true]]]) {
    const [end, over] = played(asks as [number, boolean, number?][], [.18, .5])
    near(end.tool, levels.tool[5]); near(end.machine, .28); near(end.back, .2); assert.ok(over.tool > .9)
    const [long, free] = played(asks as [number, boolean, number?][], [.118, .5])
    near(long.kin, .4); near(long.band, -9, .1); assert.ok(free.kin > .97 && free.kin <= 1)
  }
  // A step and a signal together, in both orders, at once and one after the other.
  for (const late of [0, .05]) {
    const times = [.03, .1, .13, .19, .22, .3, .5]
    const [a, b] = [[[0, true, late], [0, false]], [[0, false], [0, true, late]]].map(asks => played(asks as [number, boolean, number?][], times))
    a.forEach((v, i) => { for (const k of ['tool', 'machine', 'back', 'band'] as const) near(v[k], b[i][k], 1e-9) })
    near(a[3].tool, .3); near(a[3].back, .2)
    // Feet never give way to a signal.
    for (const { kin } of [a[4], b[4]]) assert.ok(kin > .9)
  }
  // The contact band opens for 74 ms and comes back, for the confirmation as well. Nothing ever turns down the confirmation or an alarm.
  const [open, shut, still] = played([[0, true], [.02, false]], [.07, .3, .5])
  near(open.band, -9, .1); near(open.own, -4, .1); near(shut.band, 0, .1); near(shut.own, 0, .1)
  for (const v of [open, shut, still]) { near(v.confirm, 1, 1e-9); near(v.alarm, 1, 1e-9) }
  // Somebody steps while everything comes back from the step before: it goes down again from where it was, and the new gap is a whole one.
  const [back, again, whole, done] = played([[0, true], [.2, true]], [.2, .203, .33, .8])
  assert.ok(back.tool > levels.tool[5] + .1 && back.tool < .8 && back.machine > .4 && back.machine < .8)
  assert.ok(again.tool < back.tool && again.tool > levels.tool[5] + .05, 'no leap')
  near(whole.tool, levels.tool[5]); near(whole.machine, .28); near(whole.back, .2); assert.ok(done.tool > .97 && done.machine > .97)
})

test('a gap that is taken back before it begins leaves those of others as they were', () => {
  for (const foot of ['step', 'signal'] as const) {
    const ctx = new Paper(), mix = mixer(ctx as unknown as OfflineAudioContext, {} as AudioNode), tool = () => mix.buses.tool.gain.value / levels.tool[4], low = foot === 'step' ? levels.tool[5] : .3
    mix.duck(foot, .1)()
    const one = mix.duck(foot, .1)
    mix.duck(foot, .1); mix.duck(foot, .15)
    one()
    ctx.currentTime = .099
    assert.equal(tool(), 1)
    ctx.currentTime = .12
    assert.ok(Math.abs(tool() - low) < .02, 'the other one that begins then')
    ctx.currentTime = .28
    assert.ok(Math.abs(tool() - low) < .02)
    ctx.currentTime = 2
    mix.duck(foot, .1)()
    ctx.currentTime = 2.15
    assert.ok(tool() > .99)
  }
})

test('nothing stays back for a gap that is taken back in the very moment it begins', () => {
  // The device does not wait for the page: from one look at its clock to the next a millisecond goes by.
  for (const what of ['step', 'signal', 'rival'] as const) for (let begins = .1; begins < .106; begins += .0005) {
    const ctx = new Paper(), mix = mixer(ctx as unknown as OfflineAudioContext, {} as AudioNode), back = mix.duck(what, begins)
    let clock = .1, runs = true
    Object.defineProperty(ctx, 'currentTime', { get: () => runs ? clock += .001 : clock })
    back()
    runs = false; clock = 2
    for (const [bus, { gain }] of Object.entries(mix.buses)) assert.ok(gain.value > levels[bus as Bus][4] * .99, `${bus} after a ${what}`)
    assert.ok(mix.kin.gain.value > .99 && mix.back.gain.value > .99)
  }
})

test('your own feet and those of friends give way while a rival moves near you, whatever either of them does', async () => {
  const { audio, ctx } = await open('maps/sluice'), ear = { x: 9, y: 1.6, z: 3 }, hearing = createHearing(audio)
  const self = { slot: 0, team: 0, alive: true, x: 9, y: 0, z: 3, vx: 0, vy: 0, vz: 0, grounded: true, sliding: false, water: 0, tether: null, surface: 'concrete' }
  audio.listener(ear, 0, 0)
  /** What the first sound since then goes through on its way out. Its echo leaves later. */
  const way = () => {
    const nodes: { gain: Param }[] = [ctx.sources[0] as never]
    for (let next; next = ctx.wires.get(nodes.at(-1)!);) nodes.push([...next][0] as { gain: Param })
    return nodes
  }
  const moves = { stride: null, jump: {}, land: { speed: 9, surface: 'concrete' }, slide: {}, kick: {}, splash: {}, hop: { type: 'land', speed: .5, surface: 'concrete' } }
  /** Lets somebody move `away` metres from the ear. Returns their way out, and how loud the own feet are from then on and the guns in between. */
  function moved(move: keyof typeof moves, who: 'own' | 'friend' | 'rival' | 'nobody', away = 4) {
    ctx.currentTime += 9
    hearing.rest()
    for (const old of ctx.sources.splice(0)) old.onended!()
    const other = { ...self, slot: who === 'own' ? 0 : 1, team: who === 'rival' ? 1 : 0, z: who === 'own' ? 3 : 3 + away }
    const view = () => ({ self: 0, ear, body: { team: 0, alive: true, tool: -1, ready: [], ammo: [], toolWait: 0 }, runners: who === 'own' ? [{ ...other }] : [self, { ...other }] }) as never
    if (who === 'nobody') hearing.cue({ id: 'step.concrete', x: other.x, y: .1, z: other.z } as never, view())
    else if (moves[move]) hearing.hear({ tick: 1, slot: other.slot, type: move, ...moves[move] } as never, view())
    else for (other.vx = 8; !ctx.sources.length && other.x < 20; other.x += .8) hearing.frame(view(), .1)
    const { begins } = ctx.sources[0], now = ctx.currentTime, at = (t: number, node: { gain: Param }) => { ctx.currentTime = begins + t; return node.gain.value }
    return { out: way(), levels: [now - begins, .01, .072, .106, .45].map(t => at(t, kin)), guns: at(.072, tool) / levels.tool[4] }
  }
  audio.play('riveter.fire'); const tool = way()[3]; ctx.sources.length = 0
  audio.play('step.concrete'); const kin = way()[3]
  const still = [1, 1, 1, 1, 1]
  for (const move of Object.keys(moves) as (keyof typeof moves)[]) {
    for (const who of ['own', 'friend'] as const) {
      const { out, levels, guns } = moved(move, who)
      assert.ok(out.includes(kin), `${move} of ${who}`); assert.deepEqual(levels, still)
      // The guns make room for the heavy ones of a friend.
      assert.equal(guns < 1, who === 'friend' && move !== 'stride' && move !== 'hop')
    }
    const { out, levels: [before, soon, held, open, after], guns } = moved(move, 'rival')
    assert.ok(!out.includes(kin) && out.length > 4, `${move} of a rival`)
    assert.equal(guns < 1, move !== 'hop')
    assert.ok(before === 1 && soon < .42 && held < .401 && held > .399 && open > .65 && open < .75 && after > .999 && after <= 1, `${move}: ${[before, soon, held, open, after]}`)
  }
  // Somebody unseen may be a rival. Steps from afar are heard, but ask for nothing.
  assert.ok(moved('stride', 'nobody').levels[2] < .41 && moved('stride', 'rival', 16).levels[2] < .41)
  const { levels: far, guns } = moved('stride', 'rival', 18)
  assert.deepEqual([...far, guns], [...still, 1])
})

test('nothing steps back for a sound that had to go before it began', async () => {
  const { audio, ctx } = await open('maps/sluice'), ear = { x: 9, y: 1.6, z: 3 }, friend = { ...createRunner(1, 0), side: 'friend' } as const
  audio.listener(ear, 0, 0)
  const ways = (since: number) => { const nodes = [ctx.sources[since] as object]; for (let next; next = ctx.wires.get(nodes.at(-1)!);) nodes.push([...next][0]); return nodes as { gain: Param }[] }
  audio.play('step.concrete'); audio.play('riveter.fire')
  const kin = ways(0)[3], tool = ways(1)[3], full = tool.gain.value
  assert.equal(full, levels.tool[4])
  // Every place for feet is taken, and then somebody jumps before the step of somebody unseen has come all the way.
  for (let owner = 2; owner < 12; owner++) audio.play('step.iron', { owner, runner: friend, position: { x: 9, y: 0, z: 5 } })
  const lasts = (after: number) => {
    ctx.currentTime += 5
    audio.play('step.tile', { obscured: true, position: { x: 9, y: 0, z: 15 } })
    ctx.currentTime += after
    audio.play('jump', { owner: 0 })
    ctx.sources.at(-1)!.onended!()
    ctx.currentTime += .08 - after
    return [kin.gain.value, tool.gain.value]
  }
  const before = ctx.sources.length, gone = lasts(.02)
  assert.equal(ctx.sources.length, before + 2)
  assert.deepEqual(gone, [1, full])
  // What was heard already keeps its whole gap, and everything comes back after it.
  const heard = lasts(.04)
  assert.ok(heard[0] < .41 && heard[1] < full * .7)
  ctx.currentTime += .6
  assert.ok(kin.gain.value > .99 && tool.gain.value > full * .98)
  // So with a signal from afar. The one that takes its place keeps its own gap of 200 ms, and no more.
  for (let owner = 2; owner < 5; owner++) audio.play('shield.return', { owner, position: { x: 9, y: 1, z: 4 } })
  for (const stolen of [false, true]) {
    ctx.currentTime += 5
    audio.play('shield.break', { owner: 1, position: { x: 9, y: 1, z: 48 } })
    if (stolen) audio.play('shield.break')
    ctx.currentTime += .3
    assert.equal(tool.gain.value > full * .6, stolen)
  }
})

test('a hidden rival is heard from the opening their sound comes through, and one in view from where the eye is', async t => {
  for (const folder of readdirSync('maps', { withFileTypes: true }).filter(f => f.isDirectory()).map(f => 'maps/' + f.name).filter(f => existsSync(f + '/sim.ts'))) {
    const { audio, ctx, sim } = await open(folder), { pair, pairs, comes, sees } = hide(sim, folder), known = ({ 'maps/sluice': [22.5, 11, 15], 'maps/heliostat': [-18, -7, -11] } as Record<string, number[]>)[folder]
    const hidden = [...known ? [pair({ x: known[0], y: 0, z: known[1] }, { x: known[0], y: 0, z: known[2] }, 90)!] : [], ...pairs(400)]
    const shown = [...folder === 'maps/sluice' ? [pair({ x: -8.75, y: 0, z: 5.25 }, { x: -7.75, y: 0, z: -10.75 }, 10, true)!] : [], ...pairs(400, true)]
    for (const [obscured, list] of [[true, hidden], [false, shown]] as const) {
      // The maps of the game have plenty of corners. A new map may be an open field.
      if (shipped.includes(folder)) assert.ok(list.length >= 400, `${folder} has only ${list.length}`)
      else if (list.length < 400) t.diagnostic(`${folder} has only ${list.length} places for ${obscured ? 'a hidden rival' : 'a rival with the feet behind cover'} instead of 400, so less is checked`)
      // A blast belongs to nobody. It comes over an edge when the eye sees a little above it.
      for (const id of ['step.concrete', 'explode.slug']) for (const { ear, yaw, told, runner } of list) {
        const blast = id === 'explode.slug', a = yaw * Math.PI / 180, from = comes(ear, told, obscured, blast ? !obscured && sees(ear, told) : !obscured)
        ctx.currentTime += 5
        audio.listener(ear, a, 0)
        const before = ctx.panners.length
        audio.play(id, { position: told, obscured, runner: blast ? undefined : runner })
        if (ctx.panners.length === before) continue
        const { positionX: { value: x }, positionZ: { value: z } } = ctx.panners[before]
        assert.ok(Math.hypot(x - (from.x * Math.cos(a) - from.z * Math.sin(a)), z - (from.x * Math.sin(a) + from.z * Math.cos(a))) < 1e-6, `${folder}: ${JSON.stringify({ id, ear, yaw, told, x, z, from })}`)
      }
    }
  }
})

// Places from reviews where shot and shield, or shield and step, of one rival in view came from two sides. Feet, and the degrees of the head.
const looked: Record<string, { name: string; ear: number[]; rival: number[]; low: boolean; yaw: number }[]> = {
  'maps/counterweight': [{ name: 'the shield over a low edge', ear: [4.25, 4.50390625, -6.25], rival: [.25, .00390625, 8.75], low: false, yaw: 135 },
    { name: 'one shoulder of a rival who crouches', ear: [7.25, 4.50390625, 4.75], rival: [11.25, .00390625, -.25], low: true, yaw: 0 }],
}
/** Everything a runner does that others hear, as the rules tell it, and what the picture makes of somebody who moves. */
const deeds: Record<string, object> = {
  shot: { type: 'fire', tool: Tool.breaker, alt: false }, beam: { type: 'fire', tool: Tool.arc, alt: false }, raise: { type: 'swap', tool: Tool.riveter }, click: { type: 'dry', tool: Tool.arc },
  'shield hit': { type: 'hit', amount: 30, shield: true }, blow: { type: 'hit', amount: 30, shield: false }, 'shield breaks': { type: 'shield-break' }, 'shield returns': { type: 'shield-return' }, fall: { type: 'death', run: 1 },
  splash: { type: 'splash' }, jump: { type: 'jump' }, spawn: { type: 'spawn' }, throw: { type: 'throw' }, landing: { type: 'land', speed: 14 }, slide: { type: 'slide' }, kick: { type: 'kick' },
  ram: { type: 'ram', on: 'air' }, tether: { type: 'tether', on: true }, pickup: { type: 'pickup', kind: 'health', item: 0 },
}
/** Notes every sound that starts from here on with the way it has to come from, and checks where the device put it. */
function ledger(ctx: Paper, audio: Awaited<ReturnType<typeof open>>['audio'], heard: Record<string, number>) {
  const first = ctx.panners.length, of: { name: string; want: Vec }[] = []
  const book = {
    kind: '', want: { x: 0, y: 0, z: 1 },
    get count() { return of.length },
    audio: { ...audio, play(id: string, params?: Params) { audio.play(id, params); note(id) }, loop(id: string, params?: Params) { const loop = audio.loop(id, params); note(id); return loop } },
    /** `a` is where the head points. */
    verify(a: number, from: number, where: (name: string) => string) {
      of.slice(from).forEach(({ name, want }, i) => {
        const { positionX: { value: x }, positionZ: { value: z } } = ctx.panners[first + from + i], flat = Math.hypot(x, z), to = Math.hypot(want.x, want.z)
        if (flat < 1e-3 || to < 1e-3) return
        const turned = [want.x * Math.cos(a) - want.z * Math.sin(a), want.x * Math.sin(a) + want.z * Math.cos(a)]
        const off = Math.abs(Math.atan2(x * turned[1] - z * turned[0], x * turned[0] + z * turned[1])) * 180 / Math.PI
        assert.ok(off < .01, `${name} ${off.toFixed(2)} degrees aside, ${where(name)}`)
      })
    },
  }
  function note(id: string) { while (first + of.length < ctx.panners.length) { const name = book.kind + id; of.push({ name, want: book.want }); heard[name] = (heard[name] ?? 0) + 1 } }
  return book
}
/** What has to be heard of it on every map: of somebody in the picture, then what the picture itself makes of them, and of somebody hidden. */
const told = ['breaker.fire', 'beam', 'arc.fire', 'riveter.raise', 'arc.dry', 'shield.break', 'shield.return', 'splash', 'jump', 'spawn', 'throw', 'land.concrete', 'slide.concrete', 'kick.concrete', 'ram.air', 'arc.alt', 'pickup.health', 'step.concrete']
const kinds = [...told, 'shield.hit', 'armour', 'death', 'gear.heavy', ...['step.concrete', 'gear', 'grind.concrete', 'tether', 'emerge'].map(id => 'picture ' + id), ...told.map(id => 'hidden ' + id)]
for (const folder of shipped) test(`everything that a runner does is heard from one side, where the host sees them or else from the opening, in ${folder}`, async t => {
  const { audio, ctx, sim } = await open(folder), { world, scenes, comes, shape } = hide(sim, folder), heard: Record<string, number> = {}, stances = new Set<string>()
  let places = 0, straight = 0, leans = 0
  const check = (me: Runner, other: Runner, yaw: number, stance: string) => {
    const ear = { x: me.x, y: me.y + me.eye, z: me.z }, a = yaw * Math.PI / 180, events: GameEvent[] = [], cues: Cue[] = [], s = capture(world)
    // Small noises of the hands have few voices. With an empty tool as well the plates of the armour would find none, so that one sounds at every second place.
    const all = Object.entries(deeds).filter(([name]) => name !== 'click' || places % 2).map(([, deed]) => ({ tick: world.tick, slot: 1, attacker: 0, x: me.x, y: me.y, z: me.z, ...deed }) as unknown as GameEvent)
    // What they pick up lies where they are. When the guest does not see the thing itself, the host tells it like a sound of somebody hidden.
    Object.assign(world.items[0], { x: other.x, y: other.y, z: other.z })
    new Interest(e => { if (e.type === 'cue') cues.push(e); else events.push(e) }).filter(world, me, s, all)
    const shown = !!(s.visible & 2), runners = shown ? [me, { ...other, surface: 'concrete' as const }] : [me], chest = { x: other.x, y: pointsOf(ear, other)[1], z: other.z }
    if (cues.length) cues.push(cue(world.tick, 'step.concrete', me, other))
    // A friend is always shown, also behind a wall. What the host sees of a rival there counts. Bars stop the eye but no sound.
    const team = other.team
    other.team = 1
    const clear = shape.open(ear.x, ear.y, ear.z, chest.x, chest.y, chest.z), seen = !!(visibleSlots(world, me, 0) & 2)
    other.team = team
    const view: HearingView = { self: 0, ear, body: me, runners, tick: world.tick, news: world.tick }, book = ledger(ctx, audio, heard), hearing = createHearing(book.audio)
    const verify = (moment: string, from = 0) => book.verify(a, from, () => `${folder} ${moment} ${JSON.stringify({ stance, shown, seen, ear, yaw, other: [other.x, other.y, other.z] })}`)
    const picture = () => { ctx.currentTime += 1 / 60; view.tick! += 2; view.news! += 2; audio.listener(ear, a, 0) }
    ctx.currentTime += 5
    picture()
    const theirs = book.want = shown ? comes(ear, chest, false, seen || clear) : chest
    for (const e of events) hearing.hear({ ...e, ...e.type === 'hit' ? { x: me.x, y: me.y, z: me.z } : {} }, view)
    for (const c of cues) { const at = locate(c, me); book.kind = 'hidden '; book.want = comes(ear, at, true); hearing.cue(at, view) }
    verify('at once')
    if (shown) {
      // To and fro on the line between the two until a step is full: the feet, the plates, a slide, and out of the water.
      const r = runners[1], { x, z } = r, dx = (x - ear.x) / Math.hypot(x - ear.x, z - ear.z) * .05, dz = (z - ear.z) / Math.hypot(x - ear.x, z - ear.z) * .05
      book.kind = 'picture '; book.want = theirs
      r.vx = 9; r.tether = {} as never
      // Whoever runs leans, and the host saw them stand. Hardly ever does that bring a helmet into view or out of it.
      const p = pointsOf(ear, r), same = clear || [0, 3, 6, 9, 12, 15, 18].some(i => world.space.sees(ear.x, ear.y, ear.z, p[i], p[i + 1], p[i + 2])) === seen
      if (!same) leans++
      for (let k = 0; same && k < 56; k++) { const n = book.count; r.x = x + k % 2 * dx; r.z = z + k % 2 * dz; picture(); hearing.frame(view, 1 / 60); verify('at once', n) }
      r.x = x; r.z = z; r.vx = 0
      for (r.water of [2, 0]) { const n = book.count; picture(); hearing.frame(view, 1 / 60); verify('at once', n) }
    }
    // They stand still again. The way to them is asked for once more, and then it has to settle.
    for (let i = 0; i < 2; i++) { ctx.currentTime += .4; picture() }
    verify('later')
    places++; straight += +(seen || clear); stances.add(stance)
    hearing.dispose()
    for (const source of ctx.sources.splice(0)) source.onended?.()
  }
  for (const { name, ear: [x, y, z], rival: [rx, ry, rz], low, yaw } of looked[folder] ?? []) {
    const [me, other] = world.runners, still = { vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, alive: true, sliding: false, grounded: true, water: 0 }
    Object.assign(me, still, { x, y, z, low: false, eye: 1.62 }); Object.assign(other, still, { x: rx, y: ry, z: rz, low, eye: low ? .82 : 1.62, team: 1 })
    check(me, other, yaw, name)
  }
  assert.equal(places, straight, 'the places from reviews have the rival in view')
  for (const { me, other, yaw, stance } of scenes(1200)) check(me, other, yaw, stance)
  const sounds = Object.values(heard).reduce((a, b) => a + b, 0)
  t.diagnostic(`${places} places, ${straight} in view, ${leans} only while they lean, ${stances.size} pairs of stances, ${sounds} sounds: ${JSON.stringify(heard)}`)
  assert.ok(places >= 1200 && stances.size >= 12 && leans < places / 100)
  assert.deepEqual(kinds.filter(kind => !(heard[kind] >= 40)), [], 'heard too seldom')
})

for (const folder of shipped) test(`whoever watches hears by the same rule, flying and through the eyes of a runner, in ${folder}`, async t => {
  const { audio, ctx, sim } = await open(folder), { world, scenes, comes, shape } = hide(sim, folder), heard: Record<string, number> = {}, preferences = readPreferences({}), nothing: any = new Proxy(() => {}, { get: () => nothing, set: () => true })
  const start = { ...sim.level.spawns[0] }, seenBy = { flying: 0, along: 0 }, liftUp = createTrace()
  let n = 0, now = 0
  for (const { me, other, yaw, stance } of scenes(600, 57)) {
    const flying = n++ % 2 === 0, input = new DroneInput(preferences)
    // Over the head of somebody there, as far up as there is room.
    if (flying) me.y += Math.max(0, 7 * world.space.ray(liftUp, me.x, me.y + me.eye, me.z, me.x, me.y + me.eye + 7, me.z, Blocks.all).t - .3) * (n % 7) / 6
    me.yaw = Math.round(yaw / 360 * ANGLE_STEPS) % ANGLE_STEPS; me.pitch = 0
    other.team = 1
    const book = ledger(ctx, audio, heard), watching = createWatching({ level: sim.level, start, input, hud: nothing, place: nothing, audio: book.audio, engine: nothing, cast: nothing, hearing: createHearing(book.audio) })
    const them = { ...other, surface: 'concrete' as const }, frame = { dt: 1 / 60, tick: world.tick, runners: [me, them], events: [] as GameEvent[], items: world.items, projectiles: [], space: world.space, self: createRunner(2, -1), net: { serverTick: world.tick } }
    const picture = (events: GameEvent[] = []) => { frame.events = events; ctx.currentTime += 1 / 60; frame.tick += 2; frame.net.serverTick += 2; now += 1000 / 60; return watching.update(frame as unknown as Frame, now, preferences, 60) }
    ctx.currentTime += 5
    Object.assign(watching.view, { x: me.x, y: me.y + me.eye, z: me.z })
    input.face(me.yaw, 0, true)
    if (!flying) { input.press(now, 'Digit1', true); input.press(now, 'Digit1', false); picture() }
    const ear = { x: me.x, y: me.y + me.eye, z: me.z }, chest = { x: other.x, y: pointsOf(ear, other)[1], z: other.z }, seen = !!(visibleSlots(world, me, 0) & 2) || shape.open(ear.x, ear.y, ear.z, chest.x, chest.y, chest.z)
    seenBy[flying ? 'flying' : 'along'] += +seen
    const where = () => `${folder} ${JSON.stringify({ flying, stance, seen, ear, yaw, other: [other.x, other.y, other.z] })}`
    book.want = comes(ear, chest, false, seen)
    picture([...Object.values(deeds), { type: 'step', rise: 1.2 }].map(deed => ({ tick: world.tick, slot: 1, attacker: 0, x: me.x, y: me.y, z: me.z, ...deed }) as unknown as GameEvent))
    const { view } = watching
    assert.ok(Math.hypot(view.x - ear.x, view.y - ear.y, view.z - ear.z) < 1e-9 && Math.abs(Math.sin((view.yaw - me.yaw * ANGLE) / 2)) < 1e-9, where())
    book.verify(view.yaw, 0, where)
    for (let i = 0; i < 2; i++) { ctx.currentTime += .4; picture() }
    book.verify(view.yaw, 0, where)
    for (const source of ctx.sources.splice(0)) source.onended?.()
  }
  t.diagnostic(`${n} places, in view ${JSON.stringify(seenBy)}: ${JSON.stringify(heard)}`)
  assert.ok(n === 600 && Object.values(seenBy).every(seen => seen > 30 && seen < 270))
  assert.deepEqual([...told.filter(id => id !== 'step.concrete'), 'shield.hit', 'armour', 'death', 'climb'].filter(id => !(heard[id] >= 40)), [], 'heard too seldom')
})

test('a sound that starts while its runner stands up comes from where this picture has them', async () => {
  // A friend fires low behind an edge and stands up as the shield breaks, ten pictures later. The ear looked just before the picture moved them.
  const ear = { x: -4.25, y: 9.828125, z: 10.75 }, yaw = 99 * Math.PI / 180, places: number[][] = []
  for (const stood of [false, true]) {
    const { audio, ctx } = await open('maps/heliostat'), friend = Object.assign(createRunner(1, 0), { x: -13.75, y: .0078125, z: 8.25, alive: true, grounded: true }), low = friend.eye - .8
    const view: HearingView = { self: 0, ear, runners: [friend] }, hearing = createHearing(audio), tell = (event: object) => hearing.hear({ tick: 9, slot: 1, ...event } as unknown as GameEvent, view)
    const picture = (eye: number) => { ctx.currentTime += 1 / 60; audio.listener(ear, yaw, 0); friend.eye = eye }
    const { eye } = friend
    for (let i = 0; i < 520; i++) audio.listener(ear, yaw, 0)
    picture(stood ? eye : low)
    tell({ type: 'fire', tool: Tool.riveter, alt: false })
    for (let i = 1; i < 10; i++) { picture(stood ? eye : low); hearing.frame(view, 1 / 60) }
    picture(eye)
    const first = ctx.panners.length
    tell({ type: 'shield-break' })
    places.push([ctx.panners[first].positionX.value, ctx.panners[first].positionZ.value])
  }
  assert.ok(Math.hypot(places[0][0] - places[1][0], places[0][1] - places[1][1]) < 1e-6, `${places[0]} instead of ${places[1]}`)
})

test('the beam of somebody unseen goes where the last report has it', async () => {
  const { audio, ctx } = await open('maps/heliostat'), me = { x: -21.25, y: 4.5078125, z: 24.75 }, ear = { ...me, y: me.y + 1.62 }, view: HearingView = { self: 0, ear, runners: [] }, hearing = createHearing(audio)
  const report = (x: number) => locate(cue(0, 'arc.fire', me, { x, y: .0078125, z: 16.25 }), me), last = report(-19.75)
  audio.listener(ear, 0, 0)
  const first = ctx.panners.length
  for (let i = 0; i <= 60; i++) {
    ctx.currentTime += 1 / 60
    audio.listener(ear, 0, 0)
    if (i % 3 === 0) hearing.cue(report(-19.25 - .5 * i / 60), view)
    hearing.frame(view, 1 / 60)
  }
  const beam = ctx.panners[first], after = ctx.panners.length
  assert.notDeepEqual(report(-19.25), last)
  for (let i = 0; i < 30; i++) { ctx.currentTime += 1 / 60; audio.listener(ear, 0, 0) }
  audio.play('breaker.fire', { position: last, obscured: true })
  assert.ok(Math.hypot(beam.positionX.value - ctx.panners[after].positionX.value, beam.positionZ.value - ctx.panners[after].positionZ.value) < .02, `${beam.positionX.value} instead of ${ctx.panners[after].positionX.value}`)
})

test('a map sets no sound going inside a wall or under the water of this moment', async () => {
  for (const [at, water, sounds] of [[{ x: -13, y: -3, z: -4 }, -4, true], [{ x: -13, y: -3, z: -4 }, -2.9, false], [{ x: -9, y: -3, z: -4 }, -4, false]] as const) {
    const { audio, ctx, machine } = await open('maps/sluice')
    machine.water.fill(water)
    const before = ctx.panners.length
    audio.scene([{ id: 'drip', at, every: [1, 2] }])
    for (; ctx.currentTime < 20; ctx.currentTime += .05) audio.listener({ x: -12, y: -2.5, z: -4 }, 0, 0)
    assert.equal(ctx.panners.length > before, sounds, JSON.stringify({ at, water }))
  }
})

test('the search for hidden rivals ends in an open arena', async () => {
  const { sim } = await import('../../maps/sluice/sim.ts'), { pairs } = hide({ ...sim, level: { ...sim.level, solids: sim.level.solids.map(s => ({ ...s, blocks: 1 })), movers: sim.level.movers.map(m => ({ ...m, solids: m.solids.map(s => ({ ...s, blocks: 1 })) })) } }, 'maps/sluice')
  assert.deepEqual([...pairs(20)], [])
})

test('what a rival does comes around the corner from where the picture shows them', async () => {
  const { sim } = await import('../../maps/sluice/sim.ts'), { pair } = hide(sim, 'maps/sluice')
  const { ear, told } = pair({ x: 22.5, y: 0, z: 11 }, { x: 22.5, y: 0, z: 15 }, 90)!, rival = Object.assign(createRunner(1, 1), { side: 'rival' as const, x: told.x, y: 0, z: told.z }), yaw = .9
  const places = async (sound: (audio: ReturnType<typeof createAudio>) => void) => {
    const { audio, ctx } = await open('maps/sluice')
    audio.listener(ear, yaw, 0)
    const before = ctx.panners.length
    sound(audio)
    return { heard: ctx.panners.slice(before).map(p => [p.positionX.value, p.positionZ.value]), sends: ctx.sends() }
  }
  const at = (y: number, gain = 1) => ({ position: { x: told.x, y, z: told.z }, owner: 1, gain, runner: rival })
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
    const list = [...hidden.map(({ ear, shot }) => ({ ear, at: shot, obscured: true, runner: undefined })), ...[...pairs(40, true)].map(({ ear, shot, runner }) => ({ ear, at: shot, obscured: false, runner })),
      // Nothing between them, from every height.
      ...hidden.map(({ ear }, i) => ({ ear, at: { x: ear.x + .3, y: ear.y + (i - 10) / 8, z: ear.z - .4 }, obscured: false, runner: undefined }))]
    for (const { ear, at, obscured, runner } of list) {
      const both = [audio, speakers.audio], from = comes(ear, at, obscured)
      const turn = (degrees: number, pitch: number) => { for (const c of [ctx, speakers.ctx]) c.currentTime += 1 / 60; for (const a of both) a.listener(ear, degrees * deg, pitch * deg) }
      for (const c of [ctx, speakers.ctx]) c.currentTime += 5
      turn(0, 0)
      const before = [ctx.panners.length, speakers.ctx.panners.length], beams = both.map(a => a.loop('beam', { position: at, obscured, runner }))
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
  let out = 0, anew = 0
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
      const before = ctx.panners.length, runner = Object.assign(createRunner(1, 0), { side: 'friend' as const, x: shot.x, y: shot.y - 1.12, z: shot.z }), beam = audio.loop('beam', { position: shot, runner })
      if (ctx.panners.length === before) { beam.stop(); continue }
      const pan = ctx.panners[before], place = () => { const v = [pan.positionX.value, pan.positionY.value, pan.positionZ.value], m = Math.hypot(...v); return v.map(c => c / m) }
      for (let i = 0; i < 60; i++) look()
      const first = place()
      runner.x = free.x; runner.z = free.z
      beam.update({ position: free })
      look()
      // What starts now comes from where they are now, not from where the last look had them.
      const next = ctx.panners.length
      audio.play('shield.hit', { position: free, runner })
      if (ctx.panners.length > next) {
        const { positionX: { value: x }, positionZ: { value: z } } = ctx.panners[next], a = yaw * Math.PI / 180, dx = free.x - ear.x, dz = free.z - ear.z, d = Math.hypot(dx, free.y - ear.y, dz)
        assert.ok(Math.hypot(x - (dx * Math.cos(a) - dz * Math.sin(a)) / d, z - (dx * Math.sin(a) + dz * Math.cos(a)) / d) < 1e-6, JSON.stringify({ ear, free }))
        anew++
      }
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
  assert.ok(out > 4 && anew > 20, `${out} came from aside, ${anew} started anew`)
})

test('whoever comes into view takes a lasting sound to their side within two pictures', async () => {
  // Two ways at 7.3 m/s, each from a point into a direction, or somebody who stands: the eye, and the feet of a friend, whose place is known behind a wall as well. Then by how many degrees the friend comes into view to the right, with the opening on the left, or the other way round.
  for (const [folder, [x, y, z, way], [a, b, c, theirs], aside = 15, state = {}] of [
    ['maps/heliostat', [4.747, 6.124, 17.25, 0], [23.25, .008, 6.25], -32, { from: 4, to: 4, shut3: 0, shut4: 1 }], ['maps/heliostat', [-21, 3, 9, 1.122], [-9, -.12, 1.5, 6.152]], ['maps/heliostat', [4.5, 6, -30, 1.904], [-12, 7.38, -25.5]],
    ['maps/sluice', [-7.5, 7.5, 15], [0, -.12, 6, 3.58]], ['maps/sluice', [-39, 7.5, 13.5, .137], [-43.5, 4.38, 1.5]],
    ['maps/counterweight', [0, 9, 6, 5.394], [-3, 13.38, -9]], ['maps/counterweight', [10.5, 3, -7.5, 5.436], [24, 5.88, 0]],
  ] as [string, number[], number[], number?, object?][]) {
    const { audio, ctx, sim, machine } = await open(folder), { shape } = hide(sim, folder), rules = sim.rules({ settings: {}, slots: 8, level: sim.level, random: () => .5 }), along = (v: number, way: number | undefined, f: (n: number) => number, i: number) => way === undefined ? v : v + f(way) * 7.3 * i / 60
    const ear = (i: number) => ({ x: along(x, way, Math.cos, i), y, z: along(z, way, Math.sin, i) }), runner = Object.assign(createRunner(1, 0), { side: 'friend' as const })
    const go = (i: number) => { Object.assign(runner, { x: along(a, theirs, Math.cos, i), y: b, z: along(c, theirs, Math.sin, i) }); return { x: runner.x, y: b + 1.12, z: runner.z } }
    const seen = (i: number) => { const chest = go(i), e = ear(i), p = pointsOf(e, runner); return Array.from({ length: 7 }, (_, k) => shape.sees(e.x, e.y, e.z, p[3 * k], p[3 * k + 1], p[3 * k + 2])).some(Boolean) || shape.open(e.x, e.y, e.z, chest.x, p[1], chest.z) }
    Object.assign(rules.state, state)
    rules.machine(17 * TICK, machine)
    shape.follow(machine)
    let first = 0
    while (!seen(first)) first++
    assert.ok(first > 4 && first < 50, `${folder} ${x}: in view from picture ${first}`)
    const e = ear(first), chest = go(first), yaw = Math.atan2(e.x - chest.x, e.z - chest.z) + aside * Math.PI / 180
    audio.listener(ear(0), yaw, 0)
    const n = ctx.panners.length, beam = audio.loop('beam', { position: go(0), runner }), right: number[] = []
    for (let i = 1; i <= first + 2; i++) { ctx.currentTime += 1 / 60; beam.update({ position: go(i) }); audio.listener(ear(i), yaw, 0); right.push(ctx.panners[n].positionX.value * Math.sign(aside)) }
    assert.ok(right.at(-4)! < -.1 && right.at(-1)! > 0, `${folder} ${x}: ${right.slice(-4).map(v => v.toFixed(2))} to their side`)
  }
})

test('with too many lasting sounds for one picture nobody waits long, and who moves waits least', async () => {
  const { audio, ctx, sim } = await open('maps/heliostat'), { pairs } = hide(sim, 'maps/heliostat'), { ear } = [...pairs(1)][0]
  let now = 0
  const crew = Array.from({ length: 20 }, (_, i) => {
    const way = i * Math.PI / 10, moves = i % 2 === 0, looks: number[] = [], runner = Object.assign(createRunner(i + 1, 0), { side: 'friend' as const, x: ear.x + 9 * Math.cos(way), y: ear.y - 1.62, z: ear.z + 9 * Math.sin(way) })
    // Only a look at somebody asks where their head turns.
    Object.defineProperty(runner, 'yaw', { get() { looks.push(now); return 0 } })
    return { runner, looks, moves, loop: audio.loop(i < 9 ? 'beam' : 'grind.concrete', { position: runner, runner }) }
  })
  for (; now < 240; now++) {
    ctx.currentTime += 1 / 60
    for (const { runner, moves, loop } of crew) { if (moves) runner.x += (now % 60 < 30 ? 1 : -1) * 9 / 60; loop.update({ position: runner }) }
    audio.listener(ear, 0, 0)
  }
  const longest = (moving: boolean) => Math.max(...crew.filter(c => c.moves === moving).flatMap(({ looks }) => [...looks, 240].map((t, i) => t - (looks[i - 1] ?? 0))))
  assert.ok(longest(true) <= 4 && longest(false) <= 10, `${longest(true)} pictures for those who move, ${longest(false)} for the others`)
  for (let n = 1; n < 240; n++) assert.ok(crew.filter(({ looks }) => looks.includes(n)).length <= 12, `too many looks in picture ${n}`)
})

test('a camera that is suddenly somebody else hears everything from there at once', async () => {
  for (const folder of shipped) {
    const { audio, ctx, sim } = await open(folder), { pairs } = hide(sim, folder), list = [...pairs(60)]
    let turned = 0
    for (const [i, { ear, shot }] of list.entries()) {
      const before = list[(i + 1) % list.length].ear, runner = Object.assign(createRunner(1, 1), { side: 'rival' as const, x: shot.x, y: shot.y - 1.12, z: shot.z }), look = (at: Vec) => { ctx.currentTime += 1 / 60; audio.listener(at, 1, 0) }
      if (Math.hypot(before.x - ear.x, before.y - ear.y, before.z - ear.z) < 4) continue
      ctx.currentTime += 5
      look(before)
      const n = ctx.panners.length, line = audio.loop('tether', { position: shot, runner })
      if (ctx.panners.length === n) { line.stop(); continue }
      for (let k = 0; k < 9; k++) look(before)
      // One that is too quiet over there begins anew each time, so the newest is the one that lasts.
      const mine = ctx.panners.length - 1, place = (k: number) => { const { positionX: { value: x }, positionY: { value: y }, positionZ: { value: z } } = ctx.panners[k], m = Math.hypot(x, y, z); return [x / m, y / m, z / m] }, was = place(mine)
      look(ear)
      const next = ctx.panners.length
      audio.play('shield.return', { position: shot, runner })
      if (ctx.panners.length > next && next === mine + 1) {
        assert.ok(Math.hypot(...place(mine).map((v, k) => v - place(next)[k])) < 1e-6, `${folder} ${JSON.stringify({ before, ear, shot })}: ${place(mine)} instead of ${place(next)}`)
        turned += +(was[0] * place(mine)[0] < 0)
      }
      line.stop()
      for (const source of ctx.sources.splice(0)) source.onended?.()
    }
    assert.ok(turned >= 8, `${folder}: only ${turned} changed their side`)
  }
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
  for (const [n, { ear: from, yaw, pitch, shot, told, shown, runner }] of list.entries()) {
    // Every place with a device of its own, which has looked at all moving parts.
    const { audio, ctx } = await open(folder, { headphones: false })
    for (let i = 0; i < 520; i++) audio.listener(from, yaw * deg, 0)
    for (const sound of ['beam', call, 'riveter.fire', 'step.concrete']) {
      const at = { ...(sound.startsWith('step') ? told : shot) }, ear = { ...from }, obscured = !shown && sound !== call, look = (degrees: number, nod = pitch) => { ctx.currentTime += 1 / 60; audio.listener(ear, degrees * deg, nod * deg) }
      ctx.currentTime += 9
      look(yaw)
      // The call belongs to the map. The others move on with their runner.
      const who = sound === call || !runner ? undefined : { ...runner }
      const first = ctx.panners.length, loop = sound === 'beam' ? audio.loop(sound, { position: at, obscured, runner: who }) : void audio.play(sound, { position: at, obscured, runner: who }), pan = ctx.panners[first], short = sound === 'riveter.fire' || sound === 'step.concrete'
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
          const moves = i < 60 ? at : ear
          moves.x += 8 / 60 * Math.cos(n * 2.4); moves.z += 8 / 60 * Math.sin(n * 2.4)
          if (who) { who.x = at.x; who.z = at.z }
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

test('water, wind, a beam, a line and a slide go on elsewhere before a round is over, without a hole and without leaving anything behind, and what beats goes round', async () => {
  const index = (folder: string) => JSON.parse(readFileSync(folder + '/sound/bank.json', 'utf8')) as Record<string, { loop: boolean; loose?: boolean }>
  const flagged = ['assets', ...readdirSync('maps').map(id => 'maps/' + id).filter(folder => existsSync(folder + '/sound/bank.json'))].flatMap(folder => Object.entries(index(folder)).filter(([, { loose }]) => loose).map(([id]) => folder + ' ' + id)).sort()
  assert.deepEqual(flagged, ['assets beam', ...['concrete', 'glass', 'grate', 'iron', 'rubber', 'sand', 'stone', 'tile', 'water', 'wood'].map(floor => 'assets grind.' + floor), 'assets tether', 'maps/counterweight cw.sump', 'maps/heliostat thermal', 'maps/sluice drain', 'maps/sluice rise'])
  for (const [folder, id] of [['maps/sluice', 'drain'], ['maps/heliostat', 'thermal'], ['maps/counterweight', 'cw.sump'], ['maps/heliostat', 'light'], ['assets', 'beam'], ['assets', 'tether'], ['assets', 'grind.concrete']]) {
    const { audio, ctx } = await open(folder === 'assets' ? 'maps/sluice' : folder), { length, starts } = JSON.parse(readFileSync(folder + '/sound/bank.json', 'utf8'))[id], make = ctx.createBufferSource.bind(ctx)
    // A slide gets deeper as it slows down, and the next one starts high again.
    let pitch = 1.16, played = 0
    const parts: { source: { onended?(): void }; gain: { gain: Param }; t: number; place: number; played: number; end: number }[] = []
    ctx.createBufferSource = () => {
      const source = make(), part = { source, t: 0, place: 0, played: 0, end: Infinity } as unknown as typeof parts[number]
      return Object.assign(source, {
        start(t: number, offset: number) { part.gain = [...ctx.wires.get(source)!][0] as { gain: Param }; part.t = t; part.place = offset - starts[0]; part.played = played; parts.push(part) },
        stop(t: number) { part.end = t },
      })
    }
    const loop = audio.loop(id, { pitch })
    audio.listener({ x: 0, y: 1.6, z: 0 }, 0, 0)
    let edges = 0
    for (let i = 0; i < 60 * 60; i++) {
      ctx.currentTime += 1 / 60
      played += pitch / 60
      loop.update({ pitch: pitch = 1.16 - .3 * (i % 50) / 50 })
      audio.listener({ x: 0, y: 1.6, z: 0 }, 0, 0)
      if (i < 60) { edges = ctx.edges; continue }
      const power = parts.reduce((sum, { gain, end }) => sum + (end > ctx.currentTime ? gain.gain.value ** 2 : 0), 0)
      if (id !== 'light') assert.ok(Math.abs(power - 1) < .12, `${id}: power ${power}`)
      for (const part of parts) if (part.end <= ctx.currentTime) { part.source.onended?.(); part.source.onended = undefined }
    }
    if (id === 'light') { assert.equal(parts.length, 1); continue }
    assert.ok(parts.length > 10 && ctx.edges <= edges + 2, `${id}: ${parts.length} parts, ${ctx.edges - edges} connections more`)
    for (const [i, { place, played }] of parts.entries()) {
      if (!i) continue
      const before = parts[i - 1], lasted = played - before.played, leap = ((place - before.place - lasted) % length + length) % length
      assert.ok(lasted < .9 * length, `${id}: ${lasted} s of a round of ${length}`)
      assert.ok(leap > .24 * length && leap < .76 * length, `${id}: leaps ${leap} s`)
    }
    loop.stop()
  }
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
