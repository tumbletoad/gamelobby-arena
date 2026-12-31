// What happens to a runner goes on by the clock, also while nobody draws them: behind a wall, or after the word of a new life got lost.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Group, type Color } from 'three/webgpu'
import { createCrew } from '../../src/client/crew.ts'
import type { Frame } from '../../src/net/client.ts'
import type { Engine, View } from '../../src/render/engine.ts'
import { runnerState } from '../../src/render/material/runner.ts'
import { RunnerRig, Runners, type RunnerInput } from '../../src/render/runner/index.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { anatomyOf, load } from '../runner/load.ts'
import { start } from '../sim/yard.ts'

const anatomy = anatomyOf((await load('runner')).source), pelvis = anatomy.bones.id('pelvis') * 3 + 1, DT = 1 / 60
const view = { x: 0, y: 1.6, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 } as View

/** Two runners, of whom the second is looked at. The body moves as it does in the game and only has no meshes. */
async function scene(t: TestContext) {
  const bodies: ReturnType<typeof create>[] = []
  const create = (color: Color, seed: number) => {
    const rig = new RunnerRig(anatomy, seed)
    return { state: runnerState(color), root: new Group(), rig, carry() {}, update(input: RunnerInput, dt: number) { rig.update(input, dt) } }
  }
  t.mock.method(Runners, 'load', async () => ({ create(color: Color, seed: number) { const body = create(color, seed); bodies.push(body); return body } }))
  const engine = { assets: {}, materials: {}, scene: { add() {} }, contacts: { add() {} } } as unknown as Engine
  const crew = await createCrew(engine, { slots: [{}, {}] as never, self: 0, colors: ['#aaa', '#aaa'] }, Promise.resolve({ tool: () => null } as never))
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
  const hit = (amount = 16, side = 0.3) => tell({ type: 'hit', attacker: 0, x: other.x + side, y: other.y + 1.2, z: other.z, shield: true, amount })
  go(0.2)
  return { frame, bodies, state, rig, root, world, other, go, tell, hit, /** Height of the hips. */ hips: () => rig.at[pelvis]!, ages: () => [state.hitAge, ...state.earlier.map(e => e.age)] }
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a}, not ${b}`)

test('A hit goes on while its runner is out of the picture, and starts anew only for a new hit', async t => {
  const { go, hit, ages } = await scene(t)
  go(DT); hit()
  // The first picture shows it one step old.
  go(DT); near(ages()[0]!, DT)
  go(0.05); near(ages()[0]!, 0.05 + DT)
  go(2, false); go(DT)
  assert.ok(ages().every(age => age > 1), `${ages()}`)
  hit(); go(DT)
  near(ages()[0]!, DT)
  assert.ok(ages().slice(1).every(age => age > 1), `${ages()}`)
})

test('Of two hits each keeps its own age, seen or not', async t => {
  const { go, hit, ages, state } = await scene(t)
  hit(16, 0.3); go(0.05); hit(16, -0.3); go(DT)
  near(ages()[0]!, DT); near(ages()[1]!, 0.05 + DT)
  go(0.05, false); go(DT)
  near(ages()[0]!, 0.05 + 2 * DT); near(ages()[1]!, 0.1 + 2 * DT)
  // One of them lands while nobody sees it.
  go(0.05, false); hit(100, 0.3); go(0.1, false); go(DT)
  near(ages()[0]!, 0.1 + DT); near(ages()[1]!, 0.2 + 3 * DT); near(ages()[2]!, 0.25 + 3 * DT)
  assert.equal(state.hitPower, 1)
})

test('Shots of one moment are one hit, seen or not, and whoever is not hit keeps still', async t => {
  const { go, hit, ages, state } = await scene(t)
  assert.deepEqual(ages(), [10, 10, 10, 10])
  hit(9, 0.3); hit(9, 0.35); go(0.05, false); go(DT)
  near(ages()[0]!, 0.05 + DT)
  assert.ok(ages().slice(1).every(age => age > 1), `${ages()}`)
  // Out of sight as well, two moments are two hits.
  hit(9, 0.3); go(0.05, false); hit(9, 0.3); go(DT)
  near(ages()[0]!, DT); near(ages()[1]!, 0.05 + DT)
  assert.ok(state.hitPower < 1)
})

test('The first hit of a new life shows, also when nobody saw that life begin', async t => {
  const { go, hit, tell, ages, state } = await scene(t)
  tell({ type: 'shield-break' }); tell({ type: 'death', attacker: 0, cause: 'rivet', vx: 0, vy: 0, vz: 0 })
  go(3, false); hit(); go(DT)
  near(ages()[0]!, DT)
  assert.equal(state.shield, 1)
  tell({ type: 'death', attacker: 0, cause: 'rivet', vx: 0, vy: 0, vz: 0 })
  go(3, false); tell({ type: 'shield-break' }); go(DT)
  assert.equal(state.shield, 0, 'broken in the first picture')
})

for (const told of [true, false]) test(`Nothing of a hit is left on the dead or in the next life, ${told ? 'told' : 'and nobody told of either'}`, async t => {
  const { go, hit, tell, ages, other, state } = await scene(t), gone = () => assert.ok(ages().every(age => age > 1), `${ages()}`)
  hit(16, 0.3); go(0.05); hit(16, -0.3)
  tell({ type: 'shield-break' })
  if (told) tell({ type: 'death', attacker: 0, cause: 'rivet', vx: 0, vy: 0, vz: 0 })
  other.alive = false; go(DT); gone()
  other.alive = true
  if (told) tell({ type: 'spawn', yaw: 0 })
  go(DT); gone()
  assert.equal(state.shield, 1)
})

test('A death out of sight ends a hit, and the shield is whole when the next life comes into view', async t => {
  const { go, hit, tell, ages, state } = await scene(t)
  hit(); tell({ type: 'shield-break' }); go(DT)
  tell({ type: 'death', attacker: 0, cause: 'rivet', vx: 0, vy: 0, vz: 0 })
  go(2.1, false); go(DT)
  assert.ok(ages().every(age => age > 1))
  assert.equal(state.shield, 1)
})

test('The shield follows only what is told, however long its runner was away', async t => {
  const { go, tell, state } = await scene(t)
  tell({ type: 'shield-break' }); go(3.9); go(0.2, false); go(1)
  assert.equal(state.shield, 0)
  go(10, false); go(DT)
  assert.equal(state.shield, 0)
  tell({ type: 'shield-return' }); go(DT)
  assert.equal(state.shield, 1)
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
