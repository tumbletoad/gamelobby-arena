import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCamera } from '../../src/client/camera.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import type { Frame } from '../../src/net/client.ts'
import { Space } from '../../src/sim/space.ts'
import { createRunner, equip } from '../../src/sim/runner.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { yard } from '../sim/yard.ts'

const preferences = (motion = true) => readPreferences({ sensitivity: 1, zoomSensitivity: 100, fov: 100, volume: 50, motion })
function setup() {
  const self = createRunner(0, -1)
  equip(self)
  const frame = { self, runners: [self], dt: 1 / 120, time: 0, phase: 'live', space: new Space(yard()) } as unknown as Frame
  return { self, frame, camera: createCamera(0) }
}
const ahead = { yaw: ANGLE_STEPS / 4, pitch: 0 }

test('A crouch and a stair move the picture smoothly to where the eye really is', () => {
  const { self, frame, camera } = setup()
  const standing = camera.update(frame, ahead, preferences()).y
  self.low = true
  const heights = Array.from({ length: 40 }, () => camera.update(frame, ahead, preferences()).y)
  assert.ok(standing - heights[0] < 0.2, 'no jump in the first picture')
  assert.ok(Math.abs(heights.at(-1)! - 0.82) < 0.01, 'settled within a third of a second')
  assert.ok(heights.every((y, i) => i === 0 || y <= heights[i - 1] + 1e-9), 'one direction only')
  self.y += 0.3
  camera.event({ tick: 1, slot: 0, type: 'step', rise: 0.3 }, true)
  assert.ok(Math.abs(camera.update(frame, ahead, preferences()).y - heights.at(-1)!) < 0.06, 'the stair is spread out')
})

test('Aim passes through untouched, whatever the picture does', () => {
  const { frame, camera } = setup()
  camera.event({ tick: 1, slot: 0, type: 'land', speed: 14, surface: null }, true)
  camera.event({ tick: 1, slot: 0, type: 'kick', nx: 1, nz: 0 }, true)
  const view = camera.update(frame, ahead, preferences())
  assert.equal(view.yaw, Math.PI / 2)
  assert.equal(view.pitch, 0)
})

test('A landing dips less than five centimetres, equally at every frame rate, and not at all for a calm picture', () => {
  const lowest = (fps: number, motion: boolean) => {
    const { frame, camera } = setup()
    const from = camera.update(frame, ahead, preferences(motion)).y
    camera.event({ tick: 1, slot: 0, type: 'land', speed: 14, surface: null }, motion)
    frame.dt = 1 / fps
    return from - Math.min(...Array.from({ length: fps }, () => camera.update(frame, ahead, preferences(motion)).y))
  }
  assert.ok(lowest(240, true) > 0.02 && lowest(240, true) < 0.05, String(lowest(240, true)))
  assert.ok(Math.abs(lowest(240, true) - lowest(60, true)) < 0.002)
  assert.equal(lowest(120, false), 0)
})

test('After a death the picture stays inside the room', () => {
  const { self, frame, camera } = setup()
  camera.update(frame, ahead, preferences())
  self.alive = false
  camera.event({ tick: 1, slot: 0, type: 'death', attacker: -1, cause: 'fall', vx: 0, vy: 0, vz: 0 }, true)
  for (let i = 0; i < 240; i++) {
    const view = camera.update(frame, ahead, preferences())
    assert.ok(Math.hypot(view.x - self.x, view.y - self.y, view.z - self.z) < 5)
    assert.ok(view.y > self.y)
  }
})
