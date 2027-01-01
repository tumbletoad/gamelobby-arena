import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cuts, forge } from '../../src/render/effects/armour.ts'
import { face, place, tumble, tumbler, type Tumbler } from '../../src/render/effects/tumble.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Space } from '../../src/sim/space.ts'
import { start } from '../sim/yard.ts'

const { space } = start()
/** Which way the front of a body looks, as height from -1 to 1. */
const up = (b: Tumbler) => 2 * (b.qy * b.qz - b.qx * b.qw)
/** How far the points of a body reach along X, Y or Z: the lowest and the highest. */
const reach = (b: Tumbler, axis: 0 | 1 | 2) => {
  const { points } = b.mould, { qx, qy, qz, qw } = b, at = [b.x, b.y, b.z][axis]!
  const row = [[1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)], [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)], [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)]][axis]!
  let low = Infinity, high = -Infinity
  for (let i = 0; i < points.length; i += 3) { const v = at + (points[i]! * row[0]! + points[i + 1]! * row[1]! + points[i + 2]! * row[2]!) * b.size; low = Math.min(low, v); high = Math.max(high, v) }
  return [low, high] as const
}

for (const [name, cut] of Object.entries(cuts)) {
  const { geometry, mould } = forge(cut)

  test(`The ${name} is a closed plate of the right size with its faces outwards`, () => {
    const p = geometry.getAttribute('position').array, n = geometry.getAttribute('normal').array
    let volume = 0, wrong = 0
    for (let i = 0; i < p.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.slice(i, i + 9) as unknown as number[]
      const x = (by! - ay!) * (cz! - az!) - (bz! - az!) * (cy! - ay!), y = (bz! - az!) * (cx! - ax!) - (bx! - ax!) * (cz! - az!), z = (bx! - ax!) * (cy! - ay!) - (by! - ay!) * (cx! - ax!)
      volume += (ax! * x + ay! * y + az! * z) / 6
      if (x * n[i]! + y * n[i + 1]! + z * n[i + 2]! <= 0) wrong++
    }
    assert.equal(wrong, 0, 'triangles against their normals')
    assert.ok(volume > 2e-5 && volume < 3e-4, `${volume} cubic metres`)
    const long = 2 * Math.max(...mould.half)
    assert.ok(long > 0.1 && long < 0.17, `${long} m long`)
    assert.ok(p.length / 9 < 170, `${p.length / 9} triangles`)
  })

  test(`A falling ${name} bounces like metal, never passes the floor and then lies still`, () => {
    const random = createRandom(3)
    let flat = 0, shown = 0, latest = 0, bounced = 0
    for (let i = 0; i < 40; i++) {
      const b = tumbler(mould)
      face(b, random() - 0.5, random() - 0.5, random() - 0.5)
      Object.assign(b, { x: 5, y: 1.4, z: 0, vx: random() * 3, vy: 2, vz: random() * 3, wx: random() * 14 - 7, wy: random() * 8 - 4, wz: random() * 14 - 7 })
      let time = 0, hit = false, risen = 0
      while (!b.asleep && time < 6) {
        tumble(b, space, 1 / 60); time += 1 / 60
        assert.ok(b.y > 0 && Number.isFinite(b.x + b.wx), `at ${b.y} m after ${time} s`)
        if (b.y < 0.1) hit = true
        if (hit) risen = Math.max(risen, b.y)
      }
      latest = Math.max(latest, time)
      if (risen > 0.13) bounced++
      if (Math.abs(up(b)) > 0.75) flat++
      if (up(b) > 0.5) shown++
    }
    assert.ok(latest < 3.5, `still after ${latest} s`)
    assert.ok(flat >= 36, `${flat} of 40 lie flat`)
    assert.ok(shown >= 26, `${shown} of 40 show their front`)
    assert.ok(bounced >= 20, `${bounced} of 40 came up again`)
  })
}

test('A plate stops at a wall, rests on a lift and falls when the lift is gone', () => {
  const { mould } = forge(cuts.shin), b = tumbler(mould)
  Object.assign(b, { x: 19, y: 1.5, z: 0, vx: 9 })
  for (let i = 0; i < 240; i++) tumble(b, space, 1 / 120)
  assert.ok(b.x < 20 && b.asleep, `at ${b.x} m`)
  b.asleep = true; b.y = 2.2
  tumble(b, space, 1 / 60)
  assert.equal(b.asleep, false)
})

test('No plate stands in a wall, however slowly it gets there, in the air and under water', () => {
  const random = createRandom(11), kinds = Object.values(cuts).map(cut => forge(cut).mould)
  // The water of the yard stands three metres high beside its open ground. A block in it is all this needs.
  const course = new LevelBuilder()
  course.box([-10, -1, -10], [10, 0, 10], { name: 'floor' })
  course.box([1, 0, -10], [2, 2, 10], { name: 'block' })
  course.water('pool', [-10, 0, -10], [10, 6, 10])
  const pool = new Space(course.finish(-20))
  for (const height of [-Infinity, 5]) {
    pool.machine.water[0] = height
    for (let i = 0; i < 120; i++) {
      const b = tumbler(kinds[i % 3]!)
      face(b, random() - 0.5, random() - 0.5, random() - 0.5)
      // Somebody stands with a shoulder at the block, so half of the plates belong inside it.
      place(b, pool, { x: 0.62, y: 1.4, z: 0 }, 0.62 + random() * 0.6, 1.4, 0)
      assert.ok(reach(b, 0)[1] < 1.002, `begins at ${reach(b, 0)[1]} m`)
      Object.assign(b, { vx: random() * (i % 2 ? 0.5 : 6), vy: random() * 2, vz: random() * 2 - 1, wx: random() * 14 - 7, wy: random() * 8 - 4, wz: random() * 14 - 7 })
      for (let k = 0; k < 240; k++) {
        tumble(b, pool, 1 / 60)
        if (b.y > 1.9) continue
        const [, far] = reach(b, 0), [low] = reach(b, 1)
        assert.ok(far < 1.012, `${far - 1} m inside the block after ${k / 60} s, water at ${height}`)
        assert.ok(low > -0.012, `${-low} m below the floor`)
      }
    }
  }
})

test('A plate leaves a block of the machine that moved over it', () => {
  const course = new LevelBuilder()
  course.box([-10, -1, -10], [10, 0, 10], { name: 'floor' })
  course.mover('door', () => course.box([-1, 0, -0.2], [1, 2, 0.2]))
  const space = new Space(course.finish(-20)), b = tumbler(forge(cuts.shin).mould)
  Object.assign(space.machine.poses[0]!, { x: 3, y: 0, z: 1, yaw: Math.PI / 2 })
  Object.assign(b, { x: 2.9, y: 0.5, z: 1.3 })
  for (let i = 0; i < 120; i++) tumble(b, space, 1 / 60)
  assert.ok(reach(b, 0)[1] < 2.81 && b.asleep, `at ${b.x} m`)
})

test('Plates sink slowly under water, and slower flat than on their edge', () => {
  const course = new LevelBuilder()
  course.box([-10, -1, -10], [10, 0, 10], { name: 'floor' })
  course.water('pool', [-10, 0, -10], [10, 20, 10])
  const space = new Space(course.finish(-20))
  space.machine.water[0] = 20
  const sink = (x: number, y: number, z: number) => {
    const b = tumbler(forge(cuts.shoulder).mould)
    face(b, x, y, z)
    b.y = 15
    for (let i = 0; i < 180; i++) tumble(b, space, 1 / 60)
    return (15 - b.y) / 3
  }
  const lying = sink(0, 1, 0), upright = sink(1, 0, 0)
  assert.ok(lying > 0.25 && lying < 0.6 && upright > lying * 1.8 && upright < 1.5, `${lying} and ${upright} m/s`)
})

test('A body can be turned to look anywhere', () => {
  const b = tumbler(forge(cuts.strip).mould)
  for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 0, -1], [0.6, 0.64, 0.48], [0.1, -0.9, 0.42]] as const) for (const way of [1, -1]) {
    face(b, x, y, z, way)
    const s = Math.hypot(x, y, z), { qx, qy, qz, qw } = b, front = [2 * (qx * qz + qy * qw), 2 * (qy * qz - qx * qw), 1 - 2 * (qx * qx + qy * qy)]
    for (const [i, want] of [x, y, z].entries()) assert.ok(Math.abs(front[i]! - want / s) < 1e-6, `${front} instead of ${[x, y, z]}`)
    assert.ok((1 - 2 * (qx * qx + qz * qz)) * way > 0, 'the top points the right way')
  }
})
