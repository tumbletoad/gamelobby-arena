// What flies and meets a wall. These run the real simulation and look at it through pictures, as the client does.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHearing, type HearingView, type Params } from '../../src/audio/index.ts'
import { attenuation, levels, type Bus } from '../../src/audio/mix.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import { sound } from '../../src/net/cues.ts'
import { Button, Tool } from '../../src/sim/types.ts'
import { steps, TICK, tools } from '../../src/sim/tuning.ts'
// @ts-expect-error The recipes are plain JavaScript.
import { impacts } from '../../tools/sound/impacts.mjs'
// @ts-expect-error The recipes are plain JavaScript.
import { runner } from '../../tools/sound/runner.mjs'
import { course, degrees, pitchDegrees, press, put, start } from '../sim/yard.ts'

/** A wall of iron 12 m in front of a floor of wood, with another behind the thrower. */
function hall() {
  const b = new LevelBuilder()
  b.box([-60, -1, -60], [60, 0, 60], { surface: 'wood' })
  b.box([-60, 0, -13], [60, 20, -12], { surface: 'iron' })
  b.box([-60, 0, 20], [60, 20, 21], { surface: 'tile' })
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([0, 0, 0], 0)
  b.spawn([40, 0, 12], 180)
  return { ...course, level: b.finish(-20) }
}
type Sound = { id: string; at: number; params: Params }

/** Runner 0 does something once, and `self` hears it at so many pictures a second. What the host tells comes `lag` steps after the picture that has it. */
function listen({ self = 0, pitch = 0, yaw = 0, tool = -1, button = 0, fps = 60, ear = { x: 0, y: 1.6, z: 0 }, victim = false, seconds = 1.35, teams = [-1, -1], lag = 0 }) {
  const world = start(teams, hall()), sounds: Sound[] = [], add = (id: string, params: Params = {}) => { sounds.push({ id, at: world.tick / TICK, params: { ...params, position: params.position && { ...params.position } } }) }
  const hearing = createHearing({ play: add, loop: () => ({ update() {}, stop() {} }) })
  const thrower = put(world, 0, 0, 0, 0, { charges: 2, owned: 31, tool: Math.max(0, tool), toolNext: Math.max(0, tool) })
  thrower.ammo[Tool.breaker] = 12
  put(world, 1, victim ? 0 : 40, 0, victim ? -1 : 12)
  const view: HearingView = { self, ear, runners: world.runners, body: world.runners[self] }
  let events: typeof world.events = []
  for (let n = 1; n < steps(seconds); n++) {
    const buttons = n === 2 ? button : 0
    world.step([press({ yaw: degrees(yaw), pitch: pitchDegrees(pitch), buttons }), press()])
    events.push(...world.events)
    if (n % Math.round(TICK / fps)) continue
    view.projectiles = world.projectiles
    for (const event of events) if (event.tick + lag <= world.tick) hearing.hear(event, view)
    events = events.filter(event => event.tick + lag > world.tick)
    hearing.frame(view, 1 / fps)
  }
  return sounds.filter(s => /^(bounce|knock|impact)/.test(s.id))
}
const gap = (list: Sound[]) => list.slice(1).map((s, i) => s.at - list[i].at)

test('a charge comes to rest: every rebound quieter and sooner than the one before, on the floor that it meets', () => {
  for (const fps of [20, 60, 120]) for (const lag of [0, 18]) {
    const all = listen({ button: Button.charge, pitch: -12, fps, lag, self: 1, ear: { x: 30, y: 1.6, z: 0 } })
    const body = all.filter(s => s.id.startsWith('bounce.')), floor = all.filter(s => s.id.startsWith('knock.'))
    assert.ok(body.length > 2 && body.length < 7, `${body.length} rebounds`)
    assert.deepEqual(floor.map(s => s.params.gain), body.map(s => s.params.gain))
    const wood = floor.filter(s => s.id === 'knock.wood')
    assert.ok(wood.length > 1)
    assert.ok(wood.every((s, i) => !i || s.params.gain! < wood[i - 1].params.gain! * .8), wood.map(s => s.params.gain).join())
    const gaps = gap(wood)
    assert.ok(gaps.every((g, i) => !i || g < gaps[i - 1]), gaps.join())
    assert.equal(body[0].id, 'bounce.charge')
    assert.equal(body.at(-1)!.id, 'bounce.charge.soft')
  }
})

test('two charges side by side are each heard by their own speed, and in the middle when nobody tells it', () => {
  const calls: Sound[] = [], hearing = createHearing({ play: (id, params = {}) => { calls.push({ id, at: 0, params }) }, loop: () => ({ update() {}, stop() {} }) })
  const view: HearingView = { self: 0, runners: [], ear: { x: 0, y: 1.6, z: 0 } }
  for (const speed of [3, 12, undefined, .3]) hearing.hear({ type: 'bounce', slot: 1, tick: 9, kind: 'charge', surface: 'tile', x: 20.2, y: .12, z: 0, nx: 0, ny: 1, nz: 0, speed }, view)
  assert.deepEqual(calls.map(c => c.id), ['bounce.charge.soft', 'knock.tile', 'bounce.charge', 'knock.tile', 'bounce.charge', 'knock.tile'])
  assert.ok(calls[0].params.gain! < .4 && calls[2].params.gain === 1)
  assert.ok(calls[4].params.gain! > .5 && calls[4].params.gain! < .7)
})

test('a disc rings by the wall it meets and harder straight on than along it', () => {
  for (const lag of [0, 12, 18]) {
    const shot = (yaw: number) => listen({ button: Button.alt, tool: Tool.breaker, yaw, lag, seconds: 1.25, self: 1, ear: { x: 30, y: 1.6, z: 0 } }).filter(s => s.id === 'knock.iron')[0]
    const straight = shot(0), along = shot(65)
    assert.equal(straight.params.gain, 1)
    assert.ok(along.params.gain! < .9 && along.params.gain! >= .35, `${along.params.gain}`)
  }
})

test('the pellets of one shot are one sound at a wall, with a body by their number, and one where they end', () => {
  for (const fps of [30, 60, 120]) for (const self of [0, 1]) {
    const all = listen({ button: Button.fire, tool: Tool.breaker, fps, self }), turn = all.filter(s => s.id.startsWith('bounce.'))
    assert.deepEqual(turn.map(s => s.id), ['bounce.fragment.3'], `${fps} pictures`)
    assert.ok(Math.abs(turn[0].params.position!.z + 12) < .2, 'at the wall')
    assert.ok(all.some(s => s.id === 'impact.iron' && s.at === turn[0].at))
    // They fly back 20 m and more, past the shooter, and not all of them get there.
    const ends = all.filter(s => s.id.startsWith('impact.fragment.'))
    assert.ok(ends.length && ends.length < 5 && ends.every(s => s.at > turn[0].at), `${ends.length} ends`)
  }
})

test('a shot along a wall is a few sounds, although its pellets arrive one after the other', () => {
  for (const fps of [60, 120]) {
    const turn = listen({ button: Button.fire, tool: Tool.breaker, yaw: 50, fps }).filter(s => s.id.startsWith('bounce.'))
    assert.ok(turn.length < 4, turn.map(s => s.id + ' ' + s.at.toFixed(3)).join())
  }
})

test('a pellet that hits somebody or flies out its time touches no wall', () => {
  assert.deepEqual(listen({ button: Button.fire, tool: Tool.breaker, victim: true }), [])
  assert.deepEqual(listen({ button: Button.fire, tool: Tool.breaker, pitch: 30, yaw: 90 }), [])
})

test('somebody unseen leaves rebounds that get softer', () => {
  const calls: Sound[] = [], hearing = createHearing({ play: (id, params = {}) => { calls.push({ id, at: 0, params }) }, loop: () => ({ update() {}, stop() {} }) })
  const view: HearingView = { self: 0, runners: [], ear: { x: 0, y: 1.6, z: 0 } }
  for (const wait of [1, .4, .2, 3]) { hearing.frame(view, wait); hearing.cue({ id: 'bounce.charge', x: 12, y: 0, z: 4 }, view) }
  assert.deepEqual(calls.map(c => c.id), ['bounce.charge', 'bounce.charge.soft', 'bounce.charge.soft', 'bounce.charge'])
  assert.ok(calls[2].params.gain! < calls[1].params.gain! && calls[1].params.gain! < calls[0].params.gain!)
})

test('two people unseen on two sides of the listener each leave their own rebounds', () => {
  const calls: Sound[] = [], hearing = createHearing({ play: (id, params = {}) => { calls.push({ id, at: 0, params }) }, loop: () => ({ update() {}, stop() {} }) })
  const view: HearingView = { self: 0, runners: [], ear: { x: 0, y: 1.6, z: 0 } }
  for (const wait of [1, .3]) for (const x of [4, -4]) { hearing.frame(view, x > 0 ? wait : .05); hearing.cue({ id: 'bounce.charge', x, y: 2, z: 0 }, view) }
  assert.deepEqual(calls.map(c => c.id), ['bounce.charge', 'bounce.charge', 'bounce.charge.soft', 'bounce.charge.soft'])
})

test('a charge that lands elsewhere on the same side, or in the next round, is another one', () => {
  for (const [x, round, second] of [[13, 0, '.soft'], [30, 0, ''], [13, 900, '']] as const) {
    const calls: string[] = [], hearing = createHearing({ play: id => { calls.push(id) }, loop: () => ({ update() {}, stop() {} }) })
    const view: HearingView = { self: 0, runners: [], ear: { x: 0, y: 1.6, z: 0 }, round: 0 }
    hearing.frame(view, 1); hearing.cue({ id: 'bounce.charge', x: 12, y: 0, z: 0 }, view)
    view.round = round
    hearing.frame(view, .3); hearing.cue({ id: 'bounce.charge', x, y: 0, z: 0 }, view)
    assert.deepEqual(calls, ['bounce.charge', 'bounce.charge' + second])
  }
  const event = { type: 'bounce', slot: 1, tick: 9, kind: 'charge', surface: 'tile', x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 } as const
  assert.deepEqual([.3, 3].map(speed => sound({ ...event, speed })), [undefined, 'bounce.charge'], 'one that rolls is silent for everybody')
  assert.deepEqual((['bounce', 'impact'] as const).map(type => sound({ ...event, type, kind: 'fragment', pellets: 7 })), [undefined, undefined], 'pellets out of sight tell of nobody')
})

/** What each recipe gives in LUFS and the mixer's trim, in dB. */
const made = new Map<string, { bus: Bus; db: number }>()
for (const book of [impacts, runner]) book((id: string, bus: Bus, _count: number, _seconds: number, db: number) => { made.set(id, { bus, db: db + 20 * Math.log10(levels[bus][4]) }) })
function heard(list: Sound[], metres: number) {
  return 10 * Math.log10(list.reduce((n, { id, params }) => n + 10 ** (made.get(id)!.db / 10) * ((params.gain ?? 1) * attenuation(made.get(id)!.bus, metres)) ** 2, 0))
}

test('all of it stays below the step of a rival at the same distance, unless it is about to hurt the listener', () => {
  const far = { x: 30, y: 1.6, z: 0 }, quietest = (metres: number) => Math.min(...[...made.keys()].filter(id => /^step\.[a-z]+(\.soft)?$/.test(id)).map(id => heard([{ id, at: 0, params: { gain: 1.15 } }], metres)))
  const loudest = (all: Sound[], metres: number) => Math.max(...all.map(s => heard(all.filter(o => o.at === s.at && o.params.owner === s.params.owner), metres)))
  const charge = { button: Button.charge, pitch: -25 }, disc = { button: Button.alt, tool: Tool.breaker, seconds: 1 }
  for (const metres of [1, 4, 8, 16, 24]) for (const what of [charge, disc, { button: Button.fire, tool: Tool.breaker }]) {
    const all = listen({ ...what, self: 1, ear: far }), gap = quietest(metres) - loudest(all, metres)
    assert.ok(all.length > 1)
    assert.ok(gap > 3, `${metres} m: ${gap.toFixed(1)} dB below`)
  }
  // It falls in front of the listener, or the disc comes back to where it was fired from.
  const at = listen({ ...charge, self: 1, ear: far }).at(-1)!.params.position!
  for (const [what, ear] of [[charge, { ...at, y: 1.6 }], [disc, { x: 0, y: 1.6, z: 3 }]] as const) {
    const near = listen({ ...what, self: 1, ear }), calm = listen({ ...what, self: 1, ear: far }), ally = listen({ ...what, self: 1, ear, teams: [0, 0] })
    const top = (list: Sound[]) => Math.max(...list.map(s => s.params.gain!))
    assert.ok(top(near) > 1.3 && top(near) <= 1.6 && top(calm) <= 1 && top(ally) <= 1, `${top(near)} ${top(calm)} ${top(ally)}`)
    const over = loudest(near, 3) - quietest(3)
    assert.ok(over <= 0 && over > -4.5, `as loud as a step, not more: ${over.toFixed(2)} dB`)
  }
  assert.ok(tools.charge.radius < 4)
})
