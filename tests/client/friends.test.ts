import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arrowhead, createFriends, over, type Scene } from '../../src/hud/friends.ts'
import { clear, project } from '../../src/hud/signs.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { Space } from '../../src/sim/space.ts'

/** Looks along -z from the middle. To the left stands a wall, half left a parapet to the chest, half right a plate hangs before the head. */
function hall() {
  const b = new LevelBuilder()
  b.box([-60, -1, -60], [60, 0, 60])
  b.box([-14, 0, -6], [-6, 4, -5], { name: 'wall' })
  b.box([-5, 0, -11], [-3, 1.45, -10], { name: 'parapet' })
  b.box([3, 1.4, -11], [5, 4, -10], { name: 'plate' })
  return new Space(b.finish(-20))
}
const places = { open: [0, -12], wall: [-20, -12], parapet: [-4.4, -12], plate: [4.4, -12] } as const
const space = hall()

/** Everybody in the open, slots in the order of their teams. The own runner is slot 0. */
function scene(teams: number[], at: Partial<Record<number, keyof typeof places>> = {}) {
  const runners = teams.map((team, slot) => {
    const r = createRunner(slot, team), [x, z] = slot ? places[at[slot] ?? 'open'] : [0, 0]
    return Object.assign(r, { x, z, alive: true })
  })
  return { self: runners[0], runners, time: 1, space } satisfies Scene
}
const eyes = (r: { x: number; y: number; z: number; eye: number }) => ({ x: r.x, y: r.y + r.eye, z: r.z })
const slots = (found: readonly { slot: number }[]) => found.map(r => r.slot)

test('friends in sight have an arrowhead, and enemies and oneself never do', () => {
  for (const own of [0, 1]) {
    const now = scene([own, 1 - own, own, 1 - own, own])
    assert.deepEqual(slots(createFriends()(now, eyes(now.self))), [2, 4])
  }
})

test('nobody has one where there are no teams, also in the picture of somebody else', () => {
  const now = scene([-1, -1, -1, -1]), friends = createFriends()
  assert.deepEqual(slots(friends(now, eyes(now.self))), [])
  now.self.alive = false
  assert.deepEqual(slots(friends(now, eyes(now.runners[1]), 1)), [])
})

test('in the picture of another runner their friends have one, also when they are of the other team', () => {
  const now = scene([0, 1, 0, 1, 0, 1]), friends = createFriends()
  now.self.alive = false
  assert.deepEqual(slots(friends(now, eyes(now.runners[2]), 2)), [4])
  assert.deepEqual(slots(friends(now, eyes(now.runners[1]), 1)), [3, 5])
})

test('a friend behind a wall has none, and a free helmet or a free chest is enough', () => {
  const now = scene([0, 0, 0, 0, 0], { 1: 'wall', 2: 'parapet', 3: 'plate' }), eye = eyes(now.self), at = (slot: number, height: number) => { const r = now.runners[slot]; return space.sees(eye.x, eye.y, eye.z, r.x, r.y + height, r.z) }
  assert.deepEqual([at(1, 1.62), at(1, 1.2), at(2, 1.62), at(2, 1.2), at(3, 1.62), at(3, 1.1)], [false, false, true, false, false, true], 'the hall is what the test takes it for')
  assert.deepEqual(slots(createFriends()(now, eye)), [2, 3, 4])
})

test('after the line breaks it stays 0.15 s at most, at every frame rate, and other eyes begin afresh', () => {
  for (const fps of [30, 60, 144]) {
    const now = scene([0, 0, 0]), friends = createFriends(), [x, z] = places.wall
    assert.deepEqual(slots(friends(now, eyes(now.self))), [1, 2])
    Object.assign(now.runners[1], { x, z })
    let stayed = 0
    for (let i = 1; i < fps; i++) {
      now.time = 1 + i / fps
      if (slots(friends(now, eyes(now.self))).includes(1)) { assert.equal(stayed, (i - 1) / fps, 'never comes back'); stayed = i / fps }
    }
    assert.ok(stayed <= 0.15 && stayed > 0.15 - 1 / fps, `${stayed} s at ${fps}`)
  }
  const now = scene([0, 0, 0]), friends = createFriends(), [x, z] = places.wall
  friends(now, eyes(now.self))
  Object.assign(now.runners[1], { x, z })
  now.self.alive = false
  // The second runner stands in the open, from where the wall hides the first one too.
  now.time += 0.05
  assert.deepEqual(slots(friends(now, { x: 0, y: 1.62, z: 0 }, 2)), [])
})

test('behind cover it waits where the friend was last seen, and follows again with a free line', () => {
  // Along the front of the hall, past both corners of the wall, there and back.
  for (const way of [1, -1]) {
    const now = scene([0, 0]), friends = createFriends(), r = now.runners[1], eye = eyes(now.self)
    let last = NaN, hidden = 0, waited = 0
    for (let i = 0; i <= 300; i++) {
      now.time += 1 / 60
      Object.assign(r, { x: way * (i / 10 - 15) - 9, y: i / 100, z: -8 })
      const free = space.sees(eye.x, eye.y, eye.z, r.x, r.y + r.eye, r.z) || space.sees(eye.x, eye.y, eye.z, r.x, r.y + r.eye * 0.72, r.z), [mark] = friends(now, eye)
      if (free) { last = r.x; assert.deepEqual([mark.x, mark.y, mark.z, mark.eye], [r.x, r.y, r.z, r.eye], 'in sight it goes along') }
      else { hidden++; if (mark) { waited++; assert.equal(mark.x, last, 'it does not follow behind the wall') } }
    }
    assert.ok(hidden > 60 && waited > 5 && waited < 11, `${hidden} pictures behind the wall, ${waited} with a mark`)
  }
})

test('the dead have none from their last moment on, and the picture beside the own body shows none', () => {
  const now = scene([0, 0, 0]), friends = createFriends()
  assert.deepEqual(slots(friends(now, eyes(now.self))), [1, 2])
  now.runners[1].alive = false
  assert.deepEqual(slots(friends(now, eyes(now.self))), [2])
  now.self.alive = false
  assert.deepEqual(slots(friends(now, eyes(now.self))), [])
  now.self.alive = true; now.runners[1].alive = true
  Object.assign(now.runners[1], { x: places.wall[0], z: places.wall[1] })
  assert.deepEqual(slots(friends(now, eyes(now.self))), [2], 'a new life does not begin with what was seen of the last one')
})

test('it stands close over the helmet and never touches it, at every distance, standing and in a slide', () => {
  // Its lowest point over the place it hangs on, read from the drawing, in pixels at 1080p, where the font has 16.7.
  const low = Number(/bottom:([\d.]+)em/.exec(arrowhead)![1]) * 16.7
  const spot = () => ({ x: 0, y: 0, far: 0, out: false, side: 0 }), view = { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 }
  for (const eye of [1.62, 0.82]) for (const far of [2, 3, 10, 30, 60]) {
    const tip = project({ x: 0, y: eye + over, z: -far }, view, 2, 1, spot()), top = project({ x: 0, y: eye + 0.18, z: -far }, view, 2, 1, spot())
    const room = (tip.y - top.y) * 540 + low
    assert.ok(room > 2 && room < 24, `${far} m, ${room} pixels`)
  }
})

test('the sign of a goal wins over an arrowhead that it touches, and its name gives way to one', () => {
  const em = 0.031, sign = (name: number) => ({ x: 0.3, y: 0.1, name: name * em, covers: false })
  /** Whether an arrowhead that far from a sign shows, and whether it takes the name away. */
  const at = (dx: number, dy: number, name = 0) => { const one = sign(name); return [clear([one], one.x + dx * em, one.y + dy * em, em), one.covers] }
  for (const [dx, dy] of [[0, 0], [1, -0.4], [-1, -0.4], [0, 1], [0, -1.6]]) for (const name of [0, 3]) assert.deepEqual(at(dx, dy, name), [false, false], `${dx} ${dy}`)
  for (const [dx, dy] of [[2.2, -0.4], [0, 1.6], [0, -2.4], [1.5, 0.9]]) assert.deepEqual(at(dx, dy), [true, false], `${dx} ${dy}`)
  for (const [dx, dy] of [[0, -2.4], [3, -2]]) assert.deepEqual(at(dx, dy, 3), [true, true], `name ${dx} ${dy}`)
  for (const [dx, dy] of [[3.6, -2], [0, -3.4], [0, 1.6]]) assert.deepEqual(at(dx, dy, 3), [true, false], `beside the name ${dx} ${dy}`)
  // The name on top of a sign gives way in the same manner, and an arrowhead below that sign takes nothing away.
  for (const [dy, gone] of [[1.9, true], [-2.4, false]] as const) { const one = { ...sign(3), above: true }; assert.ok(clear([one], one.x, one.y + dy * em, em)); assert.equal(one.covers, gone, `on top ${dy}`) }
  // One that another sign hides takes no name away.
  const two = [sign(3), { ...sign(0), y: 0.1 - 2.4 * em }]
  assert.ok(!clear(two, 0.3, 0.1 - 2.4 * em, em) && !two[0].covers)
  assert.ok(clear([], 0, 0, em))
})
