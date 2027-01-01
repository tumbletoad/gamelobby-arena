// What the game tells the bodies right before the eye: whom shots pass, who stops one that leaves now, and how bright it is behind them. As long as nobody is there, nobody asks for anything.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Color, Group } from 'three/webgpu'
import { createCrew } from '../../src/client/crew.ts'
import type { Frame } from '../../src/net/client.ts'
import type { Engine, View } from '../../src/render/engine.ts'
import { runnerState, type RunnerState } from '../../src/render/material/runner.ts'
import { RunnerRig, Runners, type RunnerInput } from '../../src/render/runner/index.ts'
import { brightness, shines, type Point } from '../../src/render/runner/near.ts'
import { start } from '../sim/yard.ts'
import { anatomyOf, load } from './load.ts'

const anatomy = anatomyOf((await load('runner')).source), DT = 1 / 60, colors = ['#a678ff', '#ff5a36', '#2f9bff']

/** The eye and two others. The bodies have no meshes here. Those in `near` stand right before the eye, open or still solid, whenever the game asks how near they are. */
async function scene(t: TestContext) {
  const states: RunnerState[] = [], told: { eye: Point | null; fresh: boolean }[] = [], asked: number[][] = [], near = new Set<number>(), light = { volume: { level: (...at: number[]) => { asked.push(at); return place.level } }, towardsSun: { x: 0, y: 1, z: 0 }, color: { value: { r: 1, g: 1, b: 1 } } }
  const place = { level: 0.2, solid: false, ended: 0, left: 0 }
  t.mock.method(Runners, 'load', async () => ({
    create(color: Color, seed: number) {
      const rig = new RunnerRig(anatomy, seed), state = states[seed] = runnerState(color)
      return { state, root: new Group(), rig, carry() {}, dispose() { assert.equal(place.ended, 0); place.left++ }, update(input: RunnerInput, dt: number, _: number, eye: Point | null) {
        rig.update(input, dt)
        told[seed] = { eye, fresh: state.fresh }
        state.fresh = false
        state.veil.cover = eye && near.has(seed) ? 1 : 0
        state.veil.open = place.solid ? 0 : state.veil.cover
      } }
    },
    dispose() { place.ended++ },
  }))
  const engine = { assets: {}, materials: {}, scene: { add() {} }, contacts: { add() {} }, light } as unknown as Engine
  const crew = await createCrew(engine, { slots: [{}, {}, {}] as never, self: 0, colors }, Promise.resolve({ tool: () => null } as never))
  const world = start([-1, -1, -1]), [self, one, two] = world.runners
  world.restart(5)
  const frame = { self, runners: [self, one, two], projectiles: [], dt: DT, time: 1, space: world.space, phase: 'live' } as unknown as Frame
  const stand = (r: typeof self, z: number, more = {}) => Object.assign(r, { x: 0, y: 0, z, yaw: 0, pitch: 0, low: false, eye: 1.62, team: -1, alive: true, safeLeft: 0, tool: 0 }, more)
  stand(self, 0); stand(one, -0.1); stand(two, -20)
  const view = { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 } as View
  /** Goes on for some pictures, and tells what the first of the others got. */
  const go = (pictures = 1, eyes = -1) => { for (; pictures > 0; pictures--) { frame.time += frame.dt; crew.update(frame, view, eyes) } return states[1]!.veil }
  return { crew, world, frame, view, states, told, asked, near, light, place, self, one, two, stand, go }
}
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a}, not ${b}`)

test('a friend is whoever shots of the borrowed eyes pass', async t => {
  const { go, stand, self, one, two, states } = await scene(t)
  const friend = (own: number, theirs: number, eyes = -1) => { self.team = own; one.team = theirs; go(1, eyes); return states[1]!.friend }
  assert.deepEqual([friend(0, 0), friend(0, 1), friend(1, 1), friend(1, 0)], [true, false, true, false])
  // Without teams everybody is a rival.
  assert.equal(friend(-1, -1), false)
  // Through the eyes of the second one, that side counts.
  stand(two, -20, { team: 1 })
  assert.deepEqual([friend(0, 1, 2), friend(0, 0, 2)], [true, false])
  // Shots pass a rival who is still protected, just as well.
  one.safeLeft = 1; assert.equal(friend(-1, -1), true)
  one.safeLeft = 0; assert.equal(friend(-1, -1), false)
})

test('nobody asks for the light or for a distance as long as nobody is right before the eye', async t => {
  const { go, near, told, asked, view, two, stand } = await scene(t)
  go(3)
  assert.equal(asked.length, 0)
  // The own body is in no picture, and neither is that of whoever lends the eyes, although both are as near as can be.
  near.add(0); near.add(2)
  assert.equal(told[0]!.eye, null); assert.equal(told[1]!.eye, view); assert.equal(told[2]!.eye, view)
  stand(two, 0)
  go(3, 2)
  assert.deepEqual([told[0]!.eye, told[2]!.eye, told[1]!.eye], [null, null, view])
  assert.equal(asked.length, 0)
  // One at a touch costs one look at the place, and two of them no more than that.
  stand(two, -0.2); near.add(1); near.delete(2); go()
  const { length } = asked
  assert.ok(length > 0 && length < 10)
  near.add(2); go()
  assert.equal(asked.length, 2 * length)
  // It ends with the touch.
  near.clear(); go(5)
  assert.equal(asked.length, 2 * length)
})

test('all who are at a touch have the light of what lies behind them, from the first picture on', async t => {
  const { go, near, states, light, view, world, place } = await scene(t), there = () => shines(brightness(view, world.space, light))
  go(2); near.add(1); near.add(2)
  close(go().light, there()); close(states[2]!.veil.light, there())
  // The place gets brighter. The light goes there, and does not jump.
  const before = there()
  place.level = 1
  const soon = go().light
  assert.ok(soon > before && soon < before + 0.1 && soon < there(), `${soon}`)
  // After a picture without a touch it is right at once again.
  near.clear(); go(); near.add(1)
  close(go().light, there())
})

test('the ring shows from the second picture on while a rival at a touch stops the shot, and goes in the very picture in which it passes', async t => {
  const { go, near, states, one, two, self, stand, frame, place, view, crew } = await scene(t), is = (hex: string) => assert.equal(states[1]!.veil.by.getHexString(), new Color(hex).getHexString())
  /** Begins with a whole ring for the first rival. Then something changes, and the very next picture has nothing of it. When it is as before, the ring begins anew. */
  const ends = (what: string, change: () => void, back: () => void) => {
    go(2); assert.equal(states[1]!.veil.ring, 1, what); is(colors[1]!)
    change(); assert.equal(go(1).ring, 0, what)
    back(); assert.equal(go(1).ring, 0.5, what); assert.equal(go(1).ring, 1, what)
  }
  near.add(1); near.add(2); stand(two, 0, { x: 0.25 })
  assert.equal(go(1).ring, 0.5); assert.equal(go(1).ring, 1); is(colors[1]!)
  // The second one stands beside the aim. So there is always somebody at a touch, whatever becomes of the first.
  ends('turned away', () => { self.yaw = view.yaw = Math.PI }, () => { self.yaw = view.yaw = 0 })
  ends('protected', () => { one.safeLeft = 1 }, () => { one.safeLeft = 0 })
  ends('dead', () => { one.alive = false }, () => { one.alive = true })
  ends('a tool that goes through', () => { self.tool = 4 }, () => { self.tool = 0 })
  ends('a charge before them', () => { stand(one, -0.29); frame.projectiles.push({ kind: 'charge', age: 0, x: 0, y: 1.62, z: -0.1 } as never) }, () => { stand(one, -0.1); frame.projectiles.length = 0 })
  ends('the body itself is still there', () => { place.solid = true }, () => { place.solid = false })
  ends('the countdown', () => { frame.phase = 'countdown' }, () => { frame.phase = 'live' })
  ends('the end', () => { frame.phase = 'over' }, () => { frame.phase = 'live' })
  // Another rival begins anew, in their own colour.
  stand(one, 0, { x: 0.25 }); stand(two, -0.1); assert.equal(go(1).ring, 0.5); is(colors[2]!)
  assert.equal(go(1).ring, 1)
  // So does the same one in their next life.
  crew.event({ type: 'spawn', slot: 2, tick: 0, x: two.x, y: 0, z: two.z, yaw: 0 } as never, frame)
  assert.equal(go(1).ring, 0.5)
  // A friend stands before a rival. The shot meets the second, so the veil of the first shows the ring as well, in the colour of the second.
  self.team = 0; stand(one, -0.1, { team: 0 }); stand(two, -0.25, { team: 1 }); go(2)
  assert.deepEqual([states[1]!.veil.ring, states[2]!.veil.ring], [1, 1]); is(colors[2]!)
})

test('other eyes, another place, a pause and a new life begin anew, and nothing else does', async t => {
  const { go, near, told, view, frame, crew, one, self, place, world, light } = await scene(t), fresh = () => told.map(one => one.fresh)
  near.add(1); go(1)
  assert.deepEqual(fresh(), [true, true, true])
  go(1); assert.deepEqual(fresh(), [false, false, false])
  go(1, 2); assert.deepEqual(fresh(), [true, true, true])
  go(1, 2); assert.deepEqual(fresh(), [false, false, false])
  go(2); view.x += 3; go(1); assert.deepEqual(fresh(), [true, true, true])
  // As fast as anybody can be.
  view.x -= 0.4; go(1); assert.deepEqual(fresh(), [false, false, false])
  frame.dt = 0.5; go(1); assert.deepEqual(fresh(), [true, true, true])
  frame.dt = DT; go(1)
  crew.event({ type: 'spawn', slot: 1, tick: 0, x: one.x, y: 0, z: one.z, yaw: 0 } as never, frame); go(1)
  assert.deepEqual(fresh(), [false, true, false])
  // Out of sight for half a second.
  const all = frame.runners
  frame.runners = all.filter(r => r.slot !== 2); go(30); frame.runners = all; go(1)
  assert.deepEqual(fresh(), [false, false, true])
  view.x = 0
  // A new life of whoever looks, told or not: nothing of the last one counts, although nobody moved. The light is right at once.
  for (const told of [true, false]) {
    near.add(1); place.level = 0.2; go(5)
    place.level = 1
    if (told) crew.event({ type: 'spawn', slot: 0, tick: 0, x: 0, y: 0, z: 0, yaw: 0 } as never, frame)
    else { self.alive = false; go(1); self.alive = true }
    const { light: now, ring } = go(1)
    assert.deepEqual(fresh(), [true, true, true], `told ${told}`)
    close(now, shines(brightness(view, world.space, light))); assert.equal(ring, 0.5)
  }
})

test('the crew ends all bodies and then once what they share', async t => {
  const { crew, place } = await scene(t)
  crew.dispose(); crew.dispose()
  assert.deepEqual([place.left, place.ended], [3, 1])
})
