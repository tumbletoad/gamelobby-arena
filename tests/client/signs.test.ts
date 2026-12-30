import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { beside, lowest, part, place, project, under } from '../../src/hud/signs.ts'

const spot = () => ({ x: 0, y: 0, far: 0, out: false, side: 0 })
const view = (more = {}) => ({ x: 3, y: 1.6, z: -4, yaw: 0, pitch: 0, fov: 1.75, zoom: 1, ...more })

test('a sign lies where the camera draws its place', () => {
  const camera = new PerspectiveCamera()
  camera.rotation.order = 'YXZ'
  for (let i = 0; i < 400; i++) {
    const v = view({ yaw: i * 0.37, pitch: Math.sin(i) * 1.2, zoom: i % 3 ? 1 : 2.6 })
    camera.fov = Math.atan(Math.tan(v.fov / 2) * 9 / 16 / v.zoom) * 360 / Math.PI
    camera.aspect = 1
    camera.position.set(v.x, v.y, v.z)
    camera.rotation.set(v.pitch, v.yaw, 0)
    camera.updateProjectionMatrix(); camera.updateMatrixWorld()
    const at = new Vector3(Math.sin(i * 1.7) * 30, Math.cos(i * 0.9) * 8, Math.cos(i * 2.3) * 30)
    const drawn = at.clone().project(camera), ahead = camera.worldToLocal(at.clone()).z < -0.1
    const found = project(at, v, 1.5, 0.64, spot())
    if (found.out) {
      assert.ok(!ahead || Math.abs(drawn.x) > 1.5 || Math.abs(drawn.y) > 0.64)
      assert.ok(Math.abs(found.y) <= 0.64 && (found.side ? found.x === 1.5 * found.side : Math.abs(found.y) === 0.64), 'on the edge')
    } else assert.ok(Math.hypot(found.x - drawn.x, found.y - drawn.y) < 1e-6)
  }
})

test('a place out of view stands at the edge to which one turns, at the height where it comes into view', () => {
  for (let i = 0; i < 200; i++) {
    const turn = 0.9 + (i % 20) * 0.11, side = i % 2 ? 1 : -1, v = view({ pitch: Math.sin(i) * 0.3 })
    const at = { x: v.x + side * Math.sin(turn) * 20, y: Math.sin(i * 0.7) * 5, z: v.z - Math.cos(turn) * 20 }
    const found = project(at, v, 1.4, 0.64, spot())
    assert.ok(found.out && found.side === side && found.x === side * 1.4)
    const turned = project(at, { ...v, yaw: -side * turn }, 1.4, 0.64, spot())
    if (!turned.out) assert.ok(Math.abs(turned.y - found.y) < 1e-6)
  }
})

test('a place straight behind does not jump from one edge to the other while one looks around', () => {
  const to = spot()
  for (let i = 0; i < 300; i++) assert.equal(project({ x: 3 + Math.sin(i) * 1.5, y: 1, z: 6 }, view({ yaw: 0.05 * Math.sin(i * 0.3) }), 1.5, 0.64, to).side, project({ x: 3, y: 1, z: 6 }, view(), 1.5, 0.64, { ...to }).side)
  assert.equal(project({ x: -20, y: 1, z: 6 }, view(), 1.5, 0.64, to).side, -1)
  assert.equal(project({ x: 3.4, y: 1, z: 6 }, view(), 1.5, 0.64, to).side, -1)
})

test('signs in one direction stand beside each other, and only the first keeps its name', () => {
  for (const [dx, dy] of [[0, 0], [0.03, 0.02], [-0.04, 0.05], [0.01, -0.08]]) {
    const taken: { x: number; y: number }[] = [], first = { x: 0.3, y: 0.1 }, second = { x: 0.3 + dx, y: 0.1 + dy }
    assert.ok(part(taken, first))
    assert.ok(!part(taken, second))
    assert.deepEqual(first, { x: 0.3, y: 0.1 })
    assert.ok(Math.hypot(second.x - first.x, second.y - first.y) > 0.0849 && second.y === 0.1 + dy)
  }
  assert.ok(part([{ x: 0, y: 0 }], { x: 0.4, y: 0 }))
})

test('tags at one edge stand apart and above the gauges in the corners', () => {
  const floor = lowest([-0.55, -0.5]), taken: number[] = []
  assert.ok(floor > -0.45 && floor < -0.4)
  for (const y of [-0.64, -0.6, -0.3, -0.64]) assert.ok(place(taken, y, floor) >= floor)
  taken.sort((a, b) => a - b)
  for (let i = 1; i < taken.length; i++) assert.ok(taken[i] - taken[i - 1] > 0.06)
  assert.equal(lowest([-0.9, -0.85]), -0.64)
})

test('a place behind the panel stands right below it, and any other stays', () => {
  const low = 0.42, side = 0.4
  for (const [x, y, to] of [[0, 0.6, low - 0.062], [0.44, 0.5, low - 0.062], [0.5, 0.6, 0.6], [0, 0.1, 0.1], [-0.3, 0.41, low - 0.062]] as const) {
    const at = { x, y }
    under(at, side, low)
    assert.deepEqual([at.x, +at.y.toFixed(3)], [x, +to.toFixed(3)])
  }
  // On a phone in landscape the panel ends just above the crosshair.
  for (const x of [-0.3, -0.05, 0, 0.1, 0.3]) {
    const at = { x, y: 0.5 }
    under(at, side, 0.039)
    assert.ok(Math.hypot(at.x, at.y) >= 0.12)
  }
})

test('near by a sign is gone, further off it is there, and at the border it does not blink', () => {
  let now = false
  const walk = (...way: number[]) => way.map(far => now = beside(far, now))
  assert.deepEqual(walk(12, 8.1, 7.6, 7, 6.9), [false, false, false, false, true])
  assert.deepEqual(walk(7.1, 7.9, 7.2, 7.9), [true, true, true, true], 'gone until 8 m')
  assert.deepEqual(walk(8, 7.1, 7.9, 7.1), [false, false, false, false], 'there until 7 m')
})
