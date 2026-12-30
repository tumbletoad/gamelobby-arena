import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { project } from '../../src/hud/signs.ts'

const spot = () => ({ x: 0, y: 0, far: 0, out: false })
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
      assert.ok(!ahead || Math.hypot(drawn.x / 1.5, drawn.y / 0.64) > 1)
      assert.ok(Math.abs(Math.hypot(found.x / 1.5, found.y / 0.64) - 1) < 1e-6, 'on the edge')
    } else assert.ok(Math.hypot(found.x - drawn.x, found.y - drawn.y) < 1e-6)
  }
})

test('a place behind the back stands at the edge on its own side', () => {
  const left = project({ x: -7, y: 1.6, z: 6 }, view(), 1.5, 0.64, spot()), right = project({ x: 13, y: 1.6, z: 6 }, view(), 1.5, 0.64, spot())
  assert.ok(left.out && left.x < -1.4 && right.out && right.x > 1.4)
})
