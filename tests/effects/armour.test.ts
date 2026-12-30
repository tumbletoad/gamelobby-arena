import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cuts, forge } from '../../src/render/effects/armour.ts'
import { face, tumble, tumbler, type Tumbler } from '../../src/render/effects/tumble.ts'
import { createRandom } from '../../src/sim/random.ts'
import { start } from '../sim/yard.ts'

const { space } = start()
/** Which way the front of a body looks, as height from -1 to 1. */
const up = (b: Tumbler) => 2 * (b.qy * b.qz - b.qx * b.qw)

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

test('A body can be turned to look anywhere', () => {
  const b = tumbler(forge(cuts.strip).mould)
  for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 0, -1], [0.6, 0.64, 0.48], [0.1, -0.9, 0.42]] as const) for (const way of [1, -1]) {
    face(b, x, y, z, way)
    const s = Math.hypot(x, y, z), { qx, qy, qz, qw } = b, front = [2 * (qx * qz + qy * qw), 2 * (qy * qz - qx * qw), 1 - 2 * (qx * qx + qy * qy)]
    for (const [i, want] of [x, y, z].entries()) assert.ok(Math.abs(front[i]! - want / s) < 1e-6, `${front} instead of ${[x, y, z]}`)
    assert.ok((1 - 2 * (qx * qx + qz * qz)) * way > 0, 'the top points the right way')
  }
})
