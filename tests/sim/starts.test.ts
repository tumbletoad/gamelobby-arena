import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LevelBuilder } from '../../src/map/build.ts'
import type { MapSim, Point } from '../../src/map/contract.ts'
import { plainRules, press, put, start } from './yard.ts'

/** A floor with starts that a screen hides from the middle, each `x` metres to the side. */
function field(teams: number, starts: Point[], goal?: Point, open: Point[] = []): MapSim {
  const b = new LevelBuilder()
  b.box([-80, -1, -80], [80, 0, 80])
  for (const [x, , z] of starts) b.box([x - 2 * Math.sign(x), 0, z - 3], [x - 2.4 * Math.sign(x), 4, z + 3])
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.water('pool', [70, -1, 70], [71, 1, 71])
  for (const at of [...starts, ...open]) for (let team = teams ? 0 : -1; team < teams; team++) b.spawn(at, 0, team)
  return { id: 'field', teams, level: b.finish(-30), rules: o => ({ ...plainRules(o), goals: () => goal ? [{ x: goal[0], y: goal[1], z: goal[2], radius: 2, value: 5, act: 'hold' }] : [] }) }
}

/** Where slot 0 returns, `count` times with a pause in between, while an enemy stands in the middle. */
function deal(map: MapSim, count = 30) {
  const world = start(map.teams ? [0, 1] : [-1, -1], map), found: number[] = []
  for (let i = 0; i < 8; i++) world.step([press(), press()])
  put(world, 1, 0, 0, 0)
  for (let i = 0; i < count; i++) {
    const r = world.runners[0]
    r.alive = false
    world.spawn(r)
    found.push(Math.round(r.x))
    for (let k = 0; k < 700; k++) world.step([press(), press()])
  }
  return found
}
const share = (found: number[], x: number) => found.filter(at => at === x).length / found.length

test('whoever returns does not come back in sight of an enemy, nor close to one', () => {
  const found = deal(field(0, [[-28, 0, 0], [10, 0, 0]], undefined, [[0, 0, -30]]))
  assert.equal(share(found, -28), 1, found.join(' '))
})

test('the farthest start is no better than one at a good distance', () => {
  const found = deal(field(0, [[-34, 0, 0], [60, 0, 0]]))
  assert.ok(share(found, -34) > 0.25 && share(found, 60) > 0.25, found.join(' '))
})

test('in a free for all one returns nearer to what the round is about, with teams at any start of the own side', () => {
  const starts: Point[] = [[-34, 0, 0], [60, 0, 0]]
  assert.ok(share(deal(field(0, starts, [-10, 0, 0])), -34) > 0.9)
  const team = deal(field(2, starts, [-10, 0, 0]))
  assert.ok(share(team, 60) > 0.25, team.join(' '))
})
