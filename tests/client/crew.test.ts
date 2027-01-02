// What happens to a runner goes on by the clock, also while nobody draws them: behind a wall, or after the word of a new life got lost.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Group, type Color } from 'three/webgpu'
import { createCrew } from '../../src/client/crew.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { createWatch } from '../../src/hud/watch.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createViewer } from '../../src/net/viewer.ts'
import type { Frame } from '../../src/net/client.ts'
import type { Engine, View } from '../../src/render/engine.ts'
import { runnerState } from '../../src/render/material/runner.ts'
import { RunnerRig, Runners, type RunnerInput } from '../../src/render/runner/index.ts'
import type { GameEvent, Runner } from '../../src/sim/types.ts'
import { TICK, vitals } from '../../src/sim/tuning.ts'
import { anatomyOf, load } from '../runner/load.ts'
import { match } from '../net/match.ts'
import { course, start } from '../sim/yard.ts'
import { Page } from './page.ts'

const model = await load('runner'), anatomy = anatomyOf(model.source), pelvis = anatomy.bones.id('pelvis') * 3 + 1, DT = 1 / 60
const view = { x: 0, y: 1.6, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 } as View

/** Places on the armour at rest. */
const armour = model.shapes.filter(one => /^(body|arms)_1$/.test(one.name)).flatMap(({ at }) => Array.from({ length: Math.floor(at.length / 9) }, (_, i) => [at[i * 9]!, at[i * 9 + 1]!, at[i * 9 + 2]!] as const))

/** Two runners seen by `self`. The body moves as it does in the game and only has no meshes. */
async function cast(t: TestContext, self: number) {
  const bodies: ReturnType<typeof create>[] = []
  const create = (color: Color, seed: number) => {
    const rig = new RunnerRig(anatomy, seed)
    return { state: runnerState(color), root: new Group(), rig, carry() {}, update(input: RunnerInput, dt: number) { rig.update(input, dt); this.state.fresh = false } }
  }
  t.mock.method(Runners, 'load', async () => ({ create(color: Color, seed: number) { const body = create(color, seed); bodies.push(body); return body } }))
  const engine = { assets: {}, materials: {}, scene: { add() {} }, contacts: { add() {} } } as unknown as Engine
  const crew = await createCrew(engine, { slots: [{}, {}] as never, self, colors: ['#aaa', '#aaa'] }, Promise.resolve({ tool: () => null } as never))
  return { crew, bodies }
}

/** The second of them is looked at. */
async function scene(t: TestContext) {
  const { crew, bodies } = await cast(t, 0)
  const world = start(), [self, other] = world.runners
  world.restart(5)
  Object.assign(other, { x: 3, y: 0, z: -5 })
  const frame = { self, runners: [self, other], dt: DT, time: 1, space: world.space, phase: 'live' } as unknown as Frame
  const { state, rig, root } = bodies[1]!
  let told: GameEvent[] = []
  /** Goes on for some time, with the other in the picture or out of it. As in the game, a picture first hears what happened. */
  const go = (seconds: number, seen = true) => {
    frame.runners = seen ? [self, other] : [self]
    for (let i = Math.round(seconds / DT); i > 0; i--) {
      frame.time += DT
      for (const e of told) crew.event(e, frame)
      told = []
      crew.update(frame, view)
    }
  }
  const tell = (e: object) => told.push({ tick: 0, slot: 1, ...e } as GameEvent)
  const hit = (amount = 16, side = 0.3, tick = 0, high = 1.2) => tell({ type: 'hit', tick, attacker: 0, x: other.x + side, y: other.y + high, z: other.z, shield: true, amount })
  go(0.2)
  return { frame, bodies, state, rig, root, world, other, go, tell, hit, /** Height of the hips. */ hips: () => rig.at[pelvis]!, /** Ages of the places where the shell is hurt. */ ages: () => state.strains.filter(one => one.power).map(one => one.age) }
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a}, not ${b}`)
const whole = vitals.shield

test('Lines start where a hit was, go on by the clock while their runner is out of the picture, and end when the shield is whole', async t => {
  const { go, hit, other, state, ages } = await scene(t)
  assert.deepEqual(ages(), [])
  other.shield = whole - 15; hit(15, 0.3)
  // The first picture shows it one step old.
  go(DT); near(ages()[0]!, DT)
  assert.ok(state.strains.find(one => one.power)!.at.x > 0.05, 'on the side of the hit')
  go(0.5, false); go(DT); near(ages()[0]!, 0.5 + 2 * DT)
  assert.equal(ages().length, 1)
  other.shield = whole; go(1)
  assert.deepEqual([state.shield, ages()], [1, []])
})

test('Hits that land together are one place, others add up, and each keeps its age', async t => {
  const { go, hit, other, ages } = await scene(t)
  other.shield = whole - 18; hit(9, 0.3); hit(9, 0.32); go(DT)
  assert.equal(ages().length, 1)
  other.shield = whole - 33; hit(15, 0.3, 0, 0.5); go(0.05)
  assert.equal(ages().length, 2)
  near(Math.max(...ages()), 0.05 + DT)
})

test('Whoever hears of no hit still sees the shell give way, once for every step down and never for one up', async t => {
  const { go, other, ages, state } = await scene(t)
  other.shield = 90; go(DT)
  near(Math.min(...ages()), 0)
  go(0.3); assert.ok(Math.min(...ages()) > 0.29)
  other.shield = 110; go(0.1); assert.ok(Math.min(...ages()) > 0.39)
  assert.ok(state.shield > 0.7 && state.shield < 1)
})

test('The shield of somebody who comes into view is at once as the host has it, and nothing of it looks new', async t => {
  const { go, other, ages, state } = await scene(t)
  go(1, false); other.shield = 30; go(DT)
  assert.equal(state.shield, 30 / whole)
  assert.ok(ages().length > 0 && Math.min(...ages()) >= 1)
  assert.ok(state.burst >= 1)
  go(1, false); other.shield = 0; go(DT)
  assert.deepEqual([state.shield, ages()], [0, []])
  assert.ok(state.burst >= 1, 'it broke out of sight')
})

test('A shield that comes back shows all that it lacks, also at once after a plate, and no dent', async t => {
  for (const shield of [10, 60, 110]) {
    const { go, tell, other, ages, state } = await scene(t)
    other.shield = 0; tell({ type: 'shield-break' }); go(0.5)
    other.shield = shield; go(DT)
    const [line] = state.strains.filter(one => one.power)
    assert.ok(line!.power > 0.4 && ages()[0]! > 1, `${shield}: ${line!.power}`)
    go(1.5)
    assert.ok(Math.abs(state.shield - shield / whole) < 1e-9 && line!.power > 0.4)
  }
})

test('The lines of every hit begin on the armour, and those of a blast where whoever did it sees them', async t => {
  const { go, tell, other, state } = await scene(t)
  // Who shoots stands far ahead of them or behind them, and the blast is on every side, on the floor, above and below.
  for (const ahead of [true, false]) for (let i = 0; i < 12; i++) for (const [far, high] of [[0.3, 1], [0.54, 1], [0.54, 0.3], [1, 0.05], [2.7, 0.05], [3.3, 2.4], [0, -2]] as const) {
    other.shield = 0; go(DT); other.yaw = ahead ? 0 : 1 << 19; go(DT)
    Object.assign(other, { x: 0, z: -12, shield: whole - 28 })
    const way = i / 6 * Math.PI, blast = far >= 1 || high < 0
    go(DT); for (const one of state.strains) one.power = 0
    tell({ type: 'hit', attacker: 0, cause: 'piledriver', x: far * Math.cos(way), y: high, z: -12 + far * Math.sin(way), shield: true, amount: 28 }); go(DT)
    const [line, ...more] = state.strains.filter(one => one.power), { x, y, z } = line!.at, off = Math.min(...armour.map(p => Math.hypot(p[0] - x, p[1] - y, p[2] - z)))
    assert.ok(!more.length && off < 0.12, `${far} m beside and ${high} m high: ${off.toFixed(2)} m from the armour`)
    if (blast) assert.ok(Math.sign(z) === (ahead ? 1 : -1) && y > 0.8, `${far} m beside: the far side of the body, ${z.toFixed(2)} m`)
  }
})

test('A break shows at once, leaves no line, and is over before the next life', async t => {
  const { go, hit, tell, other, ages, state } = await scene(t)
  other.shield = 10; hit(50); go(0.2); assert.equal(ages().length, 1)
  other.shield = 0; tell({ type: 'shield-break' }); go(DT)
  assert.deepEqual([state.shield, ages()], [0, []])
  assert.equal(state.burst, 0, 'the first picture has all of it, however long it took')
  other.shield = 20; go(DT)
  assert.ok(state.shield > 0)
  other.alive = false; go(DT)
  assert.deepEqual([state.shield, ages()], [0, []])
  Object.assign(other, { alive: true, shield: whole }); tell({ type: 'spawn', yaw: 0 }); go(DT)
  assert.deepEqual([state.shield, ages()], [1, []])
  assert.ok(state.burst > 1)
})

test('A fall that was seen to begin goes on out of sight, and nobody stands up to fall again', async t => {
  const { go, tell, hips, other, rig } = await scene(t), standing = hips()
  tell({ type: 'death', attacker: 0, cause: 'rivet', vx: 0, vy: 0, vz: 0 })
  other.alive = false; go(0.2)
  const body = rig.ragdoll
  assert.ok(hips() > 0.4 * standing)
  go(2.5, false); go(DT)
  assert.equal(rig.ragdoll, body)
  assert.ok(hips() < 0.35 * standing, `hips at ${hips().toFixed(2)} m of ${standing.toFixed(2)}`)
  other.alive = true; go(0.5)
  assert.ok(hips() > 0.9 * standing, 'the next life stands')
})

for (const told of [true, false]) test(`Whoever died out of sight falls from the first picture on, ${told ? 'told' : 'and nobody told of it'}`, async t => {
  const { go, tell, hips, other, rig } = await scene(t), standing = hips()
  if (told) tell({ type: 'death', attacker: 0, cause: 'rivet', vx: 0, vy: 0, vz: 0 })
  other.alive = false
  // The body lies where they died, not where they were seen last.
  go(1, false); other.x += 6; go(DT)
  assert.ok(rig.ragdoll, 'no picture has them standing')
  assert.ok(Math.abs(rig.at[pelvis - 1]!) < 0.4)
  go(1.5)
  assert.ok(hips() < 0.35 * standing, `hips at ${hips().toFixed(2)} m of ${standing.toFixed(2)}`)
  // Another life and another death, both out of sight.
  other.x -= 6; go(3, false)
  if (told) tell({ type: 'death', attacker: 0, cause: 'rivet', vx: 0, vy: 0, vz: 0 })
  const body = rig.ragdoll
  go(1, false); go(DT)
  assert.notEqual(rig.ragdoll, body)
  assert.ok(Math.abs(rig.at[pelvis - 1]!) < 0.4)
})

test('A fall out of the map ends out of sight, and nobody finds that body hanging there', async t => {
  const { go, tell, hips, other, rig, root } = await scene(t)
  other.y = -21; go(DT)
  tell({ type: 'death', attacker: -1, cause: 'fall', vx: 0, vy: -15, vz: 0 })
  other.alive = false; go(0.2)
  assert.ok(root.visible && !rig.ragdoll!.still, 'who looks sees them fall')
  const low = hips()
  go(DT, false)
  assert.ok(rig.ragdoll!.still)
  go(6, false); go(DT)
  assert.ok(Math.abs(hips() - low) < 0.5, `${low} and ${hips()}`)
  assert.ok(!root.visible)
  other.alive = true; other.y = 0; go(DT)
  assert.ok(root.visible, 'the next life is there')
})

test('Out of sight a body falls for three seconds at most, and goes on when somebody looks', async t => {
  const { go, tell, hips, other, rig, world } = await scene(t)
  const { level } = world.space, { floor } = level
  t.after(() => { level.floor = floor })
  level.floor = -1000
  other.x = 100; go(DT)
  tell({ type: 'death', attacker: 0, cause: 'rivet', vx: 0, vy: 0, vz: 0 })
  other.alive = false; go(DT)
  go(3.1, false)
  const low = hips()
  go(5, false)
  assert.equal(hips(), low)
  assert.ok(!rig.ragdoll!.still)
  go(0.2)
  assert.ok(hips() < low - 1)
})

for (const notice of [false, true]) test(`a whole life between pictures puts one new body at the second death, ${notice ? 'with a notice' : 'without a notice'}`, async t => {
  const { frame, bodies, go, tell } = await scene(t)
  const me = frame.self, mine = bodies[0]!, other = bodies[1]!
  me.alive = false
  Object.assign(me, { x: -7, y: 0, z: -4 })
  tell({ type: 'death', slot: 0, attacker: 1, cause: 'water', vx: 0, vy: 0, vz: 0 })
  go(1.5)
  const old = mine.rig.ragdoll
  assert.ok(old && old.time > 0.3)
  // Drawing continued while the game packets were missing.
  me.x = 7
  frame.missedLife = true
  if (notice) tell({ type: 'death', slot: 0, attacker: 1, cause: 'rivet', vx: 0, vy: 0, vz: 0 })
  go(DT)
  const now = mine.rig.ragdoll
  assert.ok(now && now !== old)
  near(now.time, DT)
  assert.ok(Math.hypot(mine.rig.at[pelvis - 1]!, mine.rig.at[pelvis + 1]!) < 0.5)
  assert.ok(mine.root.visible)
  assert.equal(other.rig.ragdoll, null)
  assert.equal(bodies.filter(b => b.rig.ragdoll).length, 1)
  frame.missedLife = false
  go(DT)
  assert.equal(mine.rig.ragdoll, now)
  near(now.time, 2 * DT)
})

/** The last moment of a round in which both of them live, and the first picture of the next one. That stands there at once, while the word of it waits for the moment that the picture shows. */
async function rounds(t: TestContext) {
  const all = await scene(t), { frame, rig, other, go, tell } = all
  frame.liveFrom = 480
  tell({ type: 'spawn', tick: 0, yaw: 0 }); go(0.5)
  const { mock } = t.mock.method(rig, 'reset'), inside = rig as unknown as { arm: { clip: object | null }; flinch: { time: number } }
  return {
    ...all, /** How often the body of the other began anew. */ begun: () => mock.callCount(),
    /** Whether a blow and a flinch move them now. */ moves: () => [!!inside.arm.clip, inside.flinch.time < 0.34], blow: (tick: number) => tell({ type: 'ram', on: 'air', tick }),
    /** At step 2400 everybody returns, and play begins `wait` steps later. */
    restart(wait: number) { frame.liveFrom = 2400 + wait; Object.assign(other, { x: -6, z: 4 }) },
  }
}

for (const wait of [480, 0]) test(`Whoever lives through a round begins the next one anew, and only once, ${wait ? 'before a countdown' : 'also where play goes on at once'}`, async t => {
  const { state, other, go, tell, hit, blow, ages, moves, begun, restart } = await rounds(t), born = () => tell({ type: 'spawn', tick: 2400, yaw: 0 })
  const old = () => { hit(16, 0.3, 2399); blow(2400); tell({ type: 'shield-break', tick: 2400 }) }
  const anew = (what: string) => { go(DT); assert.deepEqual([begun(), ...moves(), state.shield, ages().every(age => age > 1)], [1, false, false, 1, true], what) }
  hit(16, 0.3, 2390); blow(2390); go(3 * DT)
  assert.deepEqual([begun(), ...moves()], [0, true, true])
  old(); restart(wait); anew('the last steps of the old round come with the first picture of the new one')
  old(); anew('they come before the word of the new round')
  born(); anew('the word itself')
  old(); anew('they come after it, because they got lost at first')
  born(); anew('the word comes twice')
  other.shield = whole - 16; hit(16, 0.3, 2900); blow(2900); go(DT)
  assert.deepEqual([begun(), ...moves()], [1, true, true]); near(ages()[0]!, DT)
})

test('A return within the round begins anew as well, however little the pictures show of it', async t => {
  const { rig, other, go, tell, begun, restart } = await rounds(t), death = (tick: number) => tell({ type: 'death', tick, attacker: 0, cause: 'rivet', vx: 0, vy: 0, vz: 0 })
  restart(480); go(DT); tell({ type: 'spawn', tick: 2400, yaw: 0 }); go(DT)
  assert.equal(begun(), 1)
  death(3000); other.alive = false; go(0.5)
  assert.ok(rig.ragdoll)
  tell({ type: 'spawn', tick: 3360, yaw: 0 }); other.alive = true; go(DT)
  assert.equal(begun(), 2); assert.equal(rig.ragdoll, null)
  // Here only the words tell of it.
  death(4000); tell({ type: 'spawn', tick: 4360, yaw: 0 }); go(DT)
  assert.equal(begun(), 3); assert.equal(rig.ragdoll, null)
})

test('Whoever comes in between the restart and the start begins once', async t => {
  const { rig, other, go, tell, begun, restart } = await rounds(t)
  restart(480); other.alive = false; go(0.2)
  assert.equal(begun(), 0)
  tell({ type: 'spawn', tick: 2500, yaw: 0 }); other.alive = true; go(DT)
  assert.equal(begun(), 1); assert.equal(rig.ragdoll, null)
})

test('The first hit and the first blow move whoever is in the picture again, after a gap, after a return and in a new round', async t => {
  const { state, other, go, tell, hit, blow, moves, begun, restart } = await rounds(t)
  /** They come back into the picture with all of it at once. */
  const back = (gap: number, tick: number, times: number, first?: () => void) => {
    go(gap, false); first?.(); hit(16, 0.3, tick); blow(tick); tell({ type: 'shield-break', tick }); other.shield = 0; go(DT)
    assert.deepEqual([begun(), ...moves(), state.shield], [times, true, true, 0], `at ${tick}`)
    other.shield = whole; go(1); assert.deepEqual(moves(), [false, false])
  }
  back(0.5, 600, 1)
  back(0.5, 1200, 2, () => tell({ type: 'spawn', tick: 1200, yaw: 0 }))
  // No word has told of the new round, and the gap alone would be too short.
  restart(480); back(0.1, 3000, 3)
})

test('A shield that breaks out of sight in a new round is still broken when its runner comes into view', async t => {
  const { state, other, go, tell, restart } = await rounds(t)
  other.shield = 0; restart(0); go(0.1, false); tell({ type: 'shield-break', tick: 2450 }); go(DT, false); go(DT)
  assert.equal(state.shield, 0)
})

for (const pictures of [60, 120]) for (const lost of [false, true]) test(`Somebody who only watches sees the shield of the runner they follow strain, break and fill, on the body and in both bars, at ${pictures} pictures${lost ? ' with two messages lost' : ''}`, async t => {
  const m = match(2), viewer = createViewer({ map: course, match: m }), { crew, bodies } = await cast(t, viewer.slot), { state } = bodies[0]!
  let now = 0
  const [hit, break_, end] = [669, 729, 729 + vitals.off + vitals.shield / vitals.refill + 120], told: [string, number, number][] = [], seen: { at: number; shell: number; lines: number; bars: number[]; hurt: boolean }[] = []
  let last: { shield: number; health: number } | undefined
  const host = new ArenaAuthority(course, m, { send() {}, update() {}, finish() {}, spectators: true, sendSpectators(bytes) { if (!lost || ![hit, break_].some(at => now > at * 1000 / TICK && now < (at + 12) * 1000 / TICK)) viewer.receive(bytes, now) } })
  // One goes along with the runner, and one flies and reads what stands over them.
  const sheets = [0, -1].map(watching => {
    const root = new Page(), sheet = createWatch(root as never, { slots: viewer.slots, self: viewer.slot, colors: ['#888', '#888'], teamNames: [], preferences: readPreferences({}), sound: true })
    return { watching, sheet, bar: () => Number((watching < 0 ? root.all('tag')[0]! : root.all('with')[0]!).all('armour')[0]!.children[0]!.style.transform.match(/\((.*)\)/)![1]), hurt: () => root.all('tag')[0]!.is('hurt') }
  })
  // So little leaves room for a second mark beside the first. More would melt two into one.
  host.world.rules.step = world => {
    const [one, other] = world.runners, amount = world.tick === hit ? 15 : world.tick === break_ ? whole - 15 + 10 : 0
    if (amount) world.hurt(one!, amount, other!, 'riveter', 0, 0, 0, 1, one!.x, one!.y + 1.2, one!.z + 0.3)
  }
  for (let tick = 1; tick <= end; tick++) {
    now = tick * 1000 / TICK
    host.tick(tick)
    const frame = tick % (TICK / pictures) ? null : viewer.frame(now, undefined as never)
    if (!frame) continue
    const r = frame.runners[0] as Runner, eye = { ...view, x: r.x, y: r.y + 2, z: r.z + 4 }
    // Shield and health go down in the picture that tells of the hit, in none before it and in none after it.
    assert.equal(!!last && (r.shield < last.shield || r.health < last.health), frame.events.some(e => e.type === 'hit' && e.slot === 0), `at ${frame.view}`)
    last = { shield: r.shield, health: r.health }
    for (const e of frame.events) { if (e.slot === 0 && /^(hit|shield)/.test(e.type)) told.push([e.type, e.tick, r.shield]); crew.event(e, frame) }
    crew.update(frame, eye)
    for (const { sheet, watching } of sheets) sheet.update(frame, eye, { watching, speed: 9 }, false, { fps: 60, backend: '', picture: true }, false)
    seen.push({ at: frame.view, shell: state.shield, lines: state.strains.filter(s => s.power).length, bars: sheets.map(s => s.bar()), hurt: sheets[1]!.hurt() })
  }
  // The word of each comes with the first picture that has the shield so.
  assert.deepEqual(told.map(([type]) => type), ['hit', 'hit', 'shield-break', 'shield-return'])
  assert.deepEqual(told.slice(0, 3).map(([, , shield]) => shield), [whole - 15, 0, 0])
  // After a loss the picture stays what it was until the next one that came.
  const back = told[3]![1], late = lost ? 14 : 3, between = (from: number, to: number) => { const all = seen.filter(s => s.at > from && s.at < to); assert.ok(all.length > 10); return all }
  for (const s of between(560, hit - 1)) assert.deepEqual([s.shell, s.lines, s.bars, s.hurt], [1, 0, [1, 1], false])
  for (const s of between(hit + late, break_ - 1)) assert.equal(s.lines, 1, `one hit, one mark, at ${s.at}`)
  for (const s of between(hit + 20, break_ - 1)) { assert.ok(Math.abs(s.shell - 7 / 8) < 0.01, `${s.at}: ${s.shell}`); for (const bar of s.bars) assert.ok(Math.abs(bar - 7 / 8) < 0.01) }
  for (const s of between(break_ + late, back - 1)) assert.deepEqual([s.shell, s.lines, s.bars, s.hurt], [0, 0, [0, 0], true])
  const fills = between(back + 8, back + vitals.shield / vitals.refill - 8)
  fills.forEach((s, i) => { const last = fills[i - 1]; assert.ok(s.lines > 0 && !s.hurt && (!last || s.shell > last.shell && s.bars.every((bar, k) => bar >= last.bars[k]!)), `filling at ${s.at}`) })
  for (const s of between(back + vitals.shield / vitals.refill + 60, end)) assert.deepEqual([s.shell, s.lines, s.bars], [1, 0, [1, 1]])
})
