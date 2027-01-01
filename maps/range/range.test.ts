// What must stay true about the yard. node --test maps/range/range.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { World } from '../../src/sim/world.ts'
import { createRandom } from '../../src/sim/random.ts'
import { idle } from '../../src/sim/runner.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { TICK, items, vitals } from '../../src/sim/tuning.ts'
import type { Runner } from '../../src/sim/types.ts'
import { posts, sample, samples, yard } from './plan.ts'
import { back, sim } from './sim.ts'
import { place } from './targets.ts'

const players = 1
function begin(settings = {}, count = players) {
  const world = new World(sim, { teams: Array(8).fill(-1), players: count, settings, random: createRandom(1), countdown: 0 }), { runners, rules } = world
  /** As the host does it: a target gets its command from the rules. */
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * TICK; i++) { world.step(runners.map(r => r.slot < count ? idle(world.tick, r.yaw) : rules.steer!(r, world))); each?.() }
  }
  run(0.1)
  return { world, rules, runners, targets: runners.slice(count), me: runners[0], run }
}
const off = (r: Runner, [x, y, z]: readonly number[]) => Math.hypot(r.x - x, r.y - y, r.z - z)

test('the targets stand where they belong, can be hit at once, and nobody has to win', () => {
  const { world, targets, run } = begin()
  for (const [i, r] of targets.entries()) {
    assert.ok(off(r, place(posts[i]).at) < 0.1, `target ${i} is at ${r.x}, ${r.y}, ${r.z}`)
    assert.equal(r.safeLeft, 0)
    assert.equal(r.low, !!posts[i].low)
  }
  run(30)
  for (const [i, r] of targets.entries()) assert.ok(off(r, place(posts[i]).at) < 0.1)
  assert.equal(world.outcome, null)
})

test('a Ram on the wheel makes them walk their whole path, and another one brings them back', () => {
  const { world, rules, targets, me, run } = begin()
  const seen = targets.map(r => ({ west: r.x, east: r.x, north: r.z, south: r.z, top: 0 }))
  rules.rammed!(0, me, world)
  run(20, () => targets.forEach((r, i) => {
    const s = seen[i]
    s.west = Math.min(s.west, r.x); s.east = Math.max(s.east, r.x); s.north = Math.min(s.north, r.z); s.south = Math.max(s.south, r.z)
    s.top = Math.max(s.top, Math.hypot(r.vx, r.vz))
  }))
  for (const [i, { from, to, pace }] of posts.entries()) {
    const s = seen[i], far = Math.hypot(s.east - s.west, s.south - s.north), way = Math.hypot(to[0] - from[0], to[2] - from[2])
    assert.ok(far > way - 1 && far < way + 2, `target ${i} covers ${far.toFixed(1)} of ${way.toFixed(1)} m`)
    if (pace) assert.ok(s.top < pace + 1, `target ${i} walks at ${s.top.toFixed(1)} m/s`)
  }
  rules.rammed!(0, me, world)
  run(8)
  for (const [i, r] of targets.entries()) assert.ok(off(r, place(posts[i]).at) < 0.5, `target ${i} is back at its post`)
})

test('the setting of the lobby decides how they begin', () => {
  assert.equal(begin({ targets: 'walk' }).rules.state.walk, 1)
  assert.equal(begin({ targets: 'stand' }).rules.state.walk, 0)
})

test('a target has the shield and the health of a runner, falls like one and is back in less than a second', () => {
  const { world, me, targets: [r], run } = begin()
  world.hurt(r, 150, me, 'riveter', 0, 0, 0)
  assert.deepEqual([r.shield, r.health], [0, 50])
  world.hurt(r, 60, me, 'riveter', 0, 0, 0)
  assert.equal(r.alive, false)
  assert.equal(world.tally[me.slot].kills, 1)
  run(back / TICK + 0.05)
  assert.ok(r.alive && r.health === 100 && r.shield === 100 && r.safeLeft === 0)
  assert.ok(off(r, posts[0].at) < 0.1)
})

test('a target that is left alone is whole again once its shield is back', () => {
  const { world, me, targets: [r], run } = begin()
  world.hurt(r, 150, me, 'riveter', 0, 0, 0)
  run(vitals.wait / TICK + 1)
  assert.equal(r.health, 50)
  run(1)
  assert.deepEqual([r.shield, r.health], [100, 100])
})

test('a target that was pushed walks back, also one that fell off the deck', () => {
  const { world, me, targets, run } = begin()
  for (const r of targets) world.hurt(r, 1, me, 'ram', -13, 4, 3)
  let far = 0, low = Infinity
  run(1, () => { far = Math.max(far, off(targets[0], posts[0].at)); low = Math.min(low, targets[6].y) })
  assert.ok(far > 1 && low < 1, `the first one flew ${far.toFixed(1)} m, and the one on the deck got as low as ${low.toFixed(1)} m`)
  run(8)
  for (const [i, r] of targets.entries()) assert.ok(off(r, place(posts[i]).at) < 0.5, `target ${i} is at ${r.x}, ${r.y}, ${r.z}`)
})

test('whatever lies here is back within half a second', () => {
  const { world, me, run } = begin(), spot = world.items.findIndex(item => item.kind === 'breaker'), item = world.items[spot]
  Object.assign(me, { x: item.x, y: item.y + 0.02, z: item.z })
  run(0.05)
  assert.ok(me.owned & 2)
  me.ammo[1] = 0
  run(0.6)
  assert.ok(me.ammo[1] > 0, 'it fills up while one stands there')
  assert.ok(item.wait <= 60 && item.wait < items.breaker.wait)
})

test('friends take the places of the last targets, and everybody has a start of their own', () => {
  for (let count = 1; count <= 4; count++) {
    const { runners, targets } = begin({}, count)
    assert.equal(targets.length, 8 - count)
    for (const r of runners) assert.ok(r.alive && Math.abs(r.x) < yard.east)
    for (const a of runners) for (const b of runners) if (a !== b) assert.ok(off(a, [b.x, b.y, b.z]) > 1.3)
  }
})

test('steps and shots on every sample belong to its material, and the core has their sounds', () => {
  const t = createTrace(), space = begin().world.space, x = yard.west + 1.5
  const sounds = JSON.parse(readFileSync(new URL('../../assets/sound/bank.json', import.meta.url), 'utf8')) as Record<string, unknown>
  for (const [i, surface] of samples.entries()) {
    const z = sample.first - i * sample.wide
    // The same look down as for the sound of a step.
    assert.equal(space.ray(t, x, 0.1, z, x, -0.3, z, Blocks.runners).solid?.surface, surface, `the floor of ${surface}`)
    assert.equal(space.ray(t, 0, 1.5, z, yard.west - 0.5, 1.5, z, Blocks.shots).solid?.surface, surface, `the wall of ${surface}`)
    for (const kind of ['step', 'land', 'slide', 'kick', 'impact']) assert.ok(`${kind}.${surface}` in sounds, `no sound ${kind}.${surface}`)
  }
})
