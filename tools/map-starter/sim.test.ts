// What must stay true about this map. node --test maps/<id>/sim.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBots, type NavData } from '../../src/bots/index.ts'
import { createRandom } from '../../src/sim/random.ts'
import { World } from '../../src/sim/world.ts'
import nav from './generated/nav.json' with { type: 'json' }
import { height, sim, top, whole } from './sim.ts'

const begin = (runners: number, seed = 1) => {
  const world = new World(sim, { teams: Array(runners).fill(-1), settings: {}, random: createRandom(seed), countdown: 0 })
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

test('bots ram the wheels, ride the column and finish a round', () => {
  const world = begin(4, 3), bots = createBots(world, { slots: [0, 1, 2, 3], skill: 'hard', random: createRandom(5), nav: nav as unknown as NavData })
  while (!world.overAt) world.step(world.runners.map((_, slot) => bots.command(slot)))
  assert.ok(Math.max(...world.rules.points) >= 5, `points ${world.rules.points}`)
  assert.ok(world.tick < 8 * 60 * 120)
})
