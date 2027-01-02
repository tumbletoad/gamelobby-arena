import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LevelBuilder } from '../../src/map/build.ts'
import type { MapSim, Point } from '../../src/map/contract.ts'
import { createRandom } from '../../src/sim/random.ts'
import { World } from '../../src/sim/world.ts'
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

test('without cover, the opening gives up after eight retries and announces only the final places', t => {
  const map = field(0, [], undefined, [[-10, 0, 0], [10, 0, 0]])
  const world = new World(map, { teams: [-1, -1], countdown: 1, settings: {}, random: createRandom(1) })
  const spawn = t.mock.method(world, 'spawn')
  const announced = () => world.events.filter(e => e.type === 'spawn').map(e => e.slot).sort()
  world.step([])
  assert.equal(spawn.mock.callCount(), 2 * (1 + 8))
  assert.deepEqual(announced(), [0, 1])

  // A return during play cannot keep dealing because an enemy is watching.
  spawn.mock.resetCalls()
  world.runners[0].alive = false
  world.step([])
  assert.equal(spawn.mock.callCount(), 1)
  assert.deepEqual(announced(), [0])
})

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

test('a marked place serves only the opening, and a side that has one opens nowhere else', () => {
  const b = new LevelBuilder(), plain: Point[] = [[-40, 0, 0], [-40, 0, 9], [40, 0, 0], [40, 0, 9]]
  b.box([-80, -1, -80], [80, 0, 80])
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.water('pool', [70, -1, 70], [71, 1, 71])
  for (const at of plain) b.spawn(at, 0, at[0] < 0 ? 0 : 1)
  b.spawn([-20, 0, 0], 0, 0, true); b.spawn([-20, 0, 9], 0, 0, true)
  const world = start([0, 0, 1], { id: 'field', teams: 2, level: b.finish(-30), rules: plainRules }), all = () => world.runners.map(r => Math.round(r.x))
  for (let i = 0; i < 20; i++) {
    world.restart(5)
    // The second side has no marked place, so all of its places serve both.
    assert.deepEqual(all(), [-20, -20, 40])
    assert.notEqual(world.runners[0].z, world.runners[1].z)
    for (let k = 0; k < 10; k++) world.step([])
    for (const r of world.runners) { r.alive = false; world.spawn(r) }
    assert.deepEqual(all(), [-40, -40, 40])
  }
})

test('whoever comes back waits until the machine has left their place', () => {
  const b = new LevelBuilder()
  b.box([-80, -1, -80], [80, 0, 80])
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.water('pool', [70, -1, 70], [71, 1, 71])
  b.spawn([0, 0, 50], 0)
  const world = start([-1], { id: 'field', teams: 0, level: b.finish(-30), rules: plainRules }), [r] = world.runners, seen: string[] = []
  const go = (steps: number) => { for (let i = 0; i < steps; i++) { world.step([press()]); seen.push(...world.events.map(e => e.type)) } }
  go(2); world.rules.state.lift = 1; world.kill(r!, null, 'fall'); r!.respawnLeft = 5; world.step([]); go(300)
  assert.ok(!r!.alive)
  assert.deepEqual(seen.filter(type => type === 'spawn' || type === 'death'), ['spawn'], 'neither a life nor a death while it stands there')
  world.rules.state.lift = 5; go(1)
  assert.ok(r!.alive && r!.health === 100)
})

test('a side with more runners than places never starts among the enemy', () => {
  const b = new LevelBuilder()
  b.box([-80, -1, -80], [80, 0, 80])
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.water('pool', [70, -1, 70], [71, 1, 71])
  // The place of the other side is the first of all.
  b.spawn([-40, 0, 0], 0, 0); b.spawn([40, 0, 0], 0, 1); b.spawn([20, 0, 0], 0, 1, true)
  const world = start([1, 1, 1], { id: 'field', teams: 2, level: b.finish(-30), rules: plainRules }), all = () => world.runners.map(r => Math.round(r.x))
  world.restart(5)
  assert.deepEqual(all(), [20, 40, 40])
  for (let k = 0; k < 10; k++) world.step([])
  for (const r of world.runners) { r.alive = false; world.spawn(r) }
  assert.deepEqual(all().filter(x => x < 0), [])
})

test('a map without a marked place deals its starts exactly as before there were marks', () => {
  // Written down with the core of 30 December 2026. The number at the end shows that chance was asked equally often.
  const places: Point[] = [[-40, 0, 0], [-40, 0, 9], [-30, 0, -20], [40, 0, 0], [40, 0, 9], [30, 0, -20]], before = {
    alone: '425 145 045 123 405 421 032 145 405 412 035 142 0.417255',
    teams: '4251 3041 3042 5142 5132 4031 2405 1305 4150 3251 1523 0425 0.135668',
  }
  for (const [name, teams] of [['alone', 0], ['teams', 2]] as const) {
    const random = createRandom(11), world = new World(field(teams, places), { teams: teams ? [0, 1, 0, 1] : [-1, -1, -1], settings: {}, random, countdown: 0 }), found: string[] = []
    // On this field rivals often stand in view of each other. Each deal is looked at alone here, without the one that would follow.
    Object.assign(world, { part() {} })
    const look = () => found.push(world.runners.map(r => places.findIndex(p => Math.hypot(p[0] - r.x, p[2] - r.z) < 0.1)).join(''))
    for (let i = 0; i < 6; i++) {
      world.restart(5); look()
      for (let k = 0; k < 10; k++) world.step([])
      for (const r of world.runners) { r.alive = false; world.spawn(r) }
      look()
    }
    assert.equal(found.join(' ') + ' ' + random().toFixed(6), before[name])
  }
})
