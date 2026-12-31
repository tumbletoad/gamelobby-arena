// What must stay true about this map. node --test maps/<id>/sim.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBots, type NavData } from '../../src/bots/index.ts'
import { createRandom } from '../../src/sim/random.ts'
import { World } from '../../src/sim/world.ts'
import nav from './generated/nav.json' with { type: 'json' }
import { height, sim, top, whole } from './sim.ts'

const begin = (runners: number, seed = 1, settings = {}) => {
  const world = new World(sim, { teams: Array(runners).fill(-1), settings, random: createRandom(seed), countdown: 0 })
  world.step([]); world.step([])
  return world
}

test('the column carries whoever stands on it, and they alone get a point at the top', () => {
  const world = begin(2), [rider, other] = world.runners
  Object.assign(rider, { x: 1, y: height(0) + 0.02, z: 0 })
  Object.assign(other, { x: 8, y: 0.02, z: 0 })
  world.rules.rammed!(0, other, world)
  for (let i = 0; i < top; i++) world.step([])
  assert.deepEqual(world.rules.points, [1, 0])
  assert.ok(Math.abs(rider.y - height(top)) < 0.05, `the rider is at ${rider.y}`)
})

test('a wheel does not answer before the column is down again', () => {
  const world = begin(2), { state } = world.rules, called = () => { world.rules.rammed!(1, world.runners[0], world); return state.called }
  const first = called()
  for (let i = 0; i < whole - 1; i++) world.step([])
  assert.equal(called(), first)
  world.step([])
  assert.equal(called(), world.tick)
})

// One round says little about bots: it takes them from two minutes to more than eight. So these are several short matches, and only the sum counts.
test('bots ram the wheels and ride the column', () => {
  let points = 0
  for (let seed = 1; seed <= 6; seed++) {
    const world = begin(4, seed, { goal: 99 }), bots = createBots(world, { slots: [0, 1, 2, 3], skill: 'hard', random: createRandom(seed + 2), nav: nav as unknown as NavData })
    while (world.tick < 2 * 60 * 120) world.step(world.runners.map((_, slot) => bots.command(slot)))
    points += world.rules.points.reduce((sum, value) => sum + value, 0)
  }
  // A match gives 4.2 points, 1.6 more or less, so 25 are usual here and 12 mean that something is wrong.
  assert.ok(points >= 12, `${points} points in six matches of two minutes`)
})

test('a round ends when somebody has enough points', () => {
  const world = begin(2, 1, { goal: 1 }), [rider] = world.runners
  Object.assign(rider, { x: 1, y: height(0) + 0.02, z: 0 })
  world.rules.rammed!(0, rider, world)
  for (let i = 0; i <= top + 1 && !world.overAt; i++) world.step([])
  assert.deepEqual(world.rules.points, [1, 0])
  assert.ok(world.overAt)
})
