// Looking for one place in sight among many gives the same answer as a look at every one of them, on real maps and behind parts that move and turn.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sim as counterweight } from '../../maps/counterweight/sim.ts'
import { sim as heliostat } from '../../maps/heliostat/sim.ts'
import { sim as sluice } from '../../maps/sluice/sim.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { Space } from '../../src/sim/space.ts'

/** One wall in an empty place. */
function wall() {
  const b = new LevelBuilder()
  b.box([-1, -1, -1], [0, 1, 0])
  return new Space(b.finish(-20))
}

test('A grazing look uses the actual wall edge on the first look and with a remembered wall', () => {
  // Halfway to the point, the ray enters the slab at x = -1. The top is y = 1.
  for (const warm of [false, true]) for (const y of [1.998, 2.002]) {
    const space = wall()
    if (warm) assert.equal(space.glimpse(-3, 0, -0.5, [1, 0, -0.5], () => true), -1)
    assert.equal(space.glimpse(-3, 0, -0.5, [1, y, -0.5], () => true), y / 2 < 1 ? -1 : 0, `y = ${y}, warm = ${warm}`)
    assert.ok(space.sees(-3, 0, -0.5, 1, y, -0.5), 'the simulation keeps its usual collision tolerance')
  }
})

test('Close beside the corner of a wall it finds the place in sight that single looks find', () => {
  const space = wall(), x = 0.001, z = -0.001, places = [-0.5, 0, -0.5, ...Array.from({ length: 81 }, (_, i) => [-0.3, 0, -0.2 + i / 100]).flat()]
  const all = Array.from({ length: 82 }, (_, i) => i).filter(i => space.exposed(x, 0, z, places[i * 3]!, 0, places[i * 3 + 2]!))
  assert.ok(all.length > 10 && all.length < 82)
  assert.ok(all.includes(space.glimpse(x, 0, z, places, () => true)))
})

test('One hidden place, and many at the same spot, are simply out of sight', () => {
  const space = wall(), looks: number[][] = [], exposed = space.exposed.bind(space)
  space.exposed = (...ray) => { looks.push(ray); return exposed(...ray) }
  // Behind the wall, and in the open but beside the picture.
  for (const many of [1, 14, 40]) for (const [x, shown] of [[3, true], [-2, false]] as const) assert.equal(space.glimpse(-3, 0, -0.5, Array(many).fill([x, 0, -0.5]).flat(), () => shown), -1)
  assert.ok(looks.length > 0 && looks.flat().every(Number.isFinite), 'and no look goes to infinity')
})

for (const { id, level } of [heliostat, sluice, counterweight]) test(`One look at a whole figure on ${id} finds a place in sight exactly when there is one`, () => {
  const space = new Space(level), random = createRandom(23), trace = createTrace(), count = { sight: 0, first: 0, hidden: 0, moved: 0, edge: 0 }
  const within = (k: number) => level.min[k]! + random() * (level.max[k]! - level.min[k]!), free = (x: number, y: number, z: number) => !space.ray(trace, x, y, z, x, y + 0.01, z, Blocks.all).inside
  for (let n = 0; n < 8000; n++) {
    if (n % 20 === 0) for (const pose of space.machine.poses) Object.assign(pose, { x: within(0), y: within(1), z: within(2), yaw: n % 40 ? random() * 6 : 0 })
    const mover = level.movers.length && n % 2 ? Math.floor(random() * level.movers.length) : -1, pose = space.machine.poses[mover]
    // Half of them around a part that moves.
    const solid = mover < 0 ? null : level.movers[mover]!.solids[0]!, [mx, my, mz] = solid ? [pose!.x + (solid.min[0] + solid.max[0]) / 2, pose!.y + (solid.min[1] + solid.max[1]) / 2, pose!.z + (solid.min[2] + solid.max[2]) / 2] : [within(0), within(1), within(2)]
    const turn = random() * 7, far = 2 + random() * 6, x = mx + Math.sin(turn) * far, y = my + random() * 3 - 1, z = mz + Math.cos(turn) * far
    const fx = mx - Math.sin(turn) * far * random(), fy = my + random() * 2 - 1, fz = mz - Math.cos(turn) * far * random()
    if (!free(x, y, z)) continue
    const places = Array.from({ length: 165 }, (_, i) => i < 3 ? [fx, fy + i * 0.3, fz] : [fx + random() - 0.5, fy + random() * 1.8 - 0.9, fz + random() - 0.5]).flat()
    const edge = n % 3 ? Infinity : fx + random() - 0.5, wanted = (x: number) => x < edge
    const good = (i: number) => wanted(places[i * 3]!) && space.exposed(x, y, z, places[i * 3]!, places[i * 3 + 1]!, places[i * 3 + 2]!)
    const all = Array.from({ length: 165 }, (_, i) => i).filter(good), found = space.glimpse(x, y, z, places, wanted)
    if (!all.length) {
      assert.equal(found, -1, `${n}: nothing is in sight`)
      count.hidden++
      space.ray(trace, x, y, z, fx, fy, fz, Blocks.sight)
      if (trace.mover >= 0) count.moved++
    } else {
      assert.ok(all.includes(found), `${n}: ${found} of ${all.length} in sight`)
      if (all.includes(0)) { assert.equal(found, 0, 'the first one comes first'); count.first++ } else count.sight++
      if (edge < Infinity) count.edge++
    }
  }
  assert.ok(Math.min(count.sight, count.first, count.hidden, count.edge) > 200 && (!level.movers.length || count.moved > 50), JSON.stringify(count))
})
