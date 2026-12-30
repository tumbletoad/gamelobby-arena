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

test('The picture sits exactly in the eye, and a stair is spread out', () => {
  const { self, frame, camera } = setup()
  assert.equal(camera.update(frame, ahead, preferences()).y, self.eye)
  self.eye = 1.1
  const low = camera.update(frame, ahead, preferences()).y
  assert.equal(low, 1.1, 'shots leave from the middle of the picture during a crouch')
  self.y += 0.3
  camera.event({ tick: 1, slot: 0, type: 'step', rise: 0.3 }, true)
  assert.ok(Math.abs(camera.update(frame, ahead, preferences()).y - low) < 0.06, 'the stair is spread out')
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
  camera.event({ tick: 1, slot: 0, type: 'death', attacker: -1, cause: 'fall', vx: 0, vy: 0, vz: 0, feat: null, run: 0 }, true)
  for (let i = 0; i < 240; i++) {
    const view = camera.update(frame, ahead, preferences())
    assert.ok(Math.hypot(view.x - self.x, view.y - self.y, view.z - self.z) < 5)
    assert.ok(view.y > self.y)
  }
})

test('A second after a death the body lies in the picture, also in a corner under a killer on a roof', () => {
  let near = 0
  for (const [x, z] of [[0, -8], [19.5, 0], [19.5, -33], [-15.5, -18], [-59, -59]]) for (let turn = 0; turn < 12; turn++) for (const motion of [true, false]) {
    const { self, frame, camera } = setup(), other = Object.assign(createRunner(1, -1), { alive: true, x: x + Math.sin(turn / 1.9) * 9, y: 6, z: z + Math.cos(turn / 1.9) * 9 })
    Object.assign(self, { x, z }); frame.runners.push(other)
    const aim = { yaw: Math.floor(ANGLE_STEPS * turn / 12), pitch: Math.floor(ANGLE_STEPS / 5) }
    camera.update(frame, aim, preferences(motion))
    self.alive = false; self.respawnLeft = 200
    camera.event({ tick: 1, slot: 0, type: 'death', attacker: 1, cause: 'riveter', vx: 0, vy: 0, vz: 0, feat: null, run: 0 }, motion)
    for (let i = 0; i < 120; i++) camera.update(frame, aim, preferences(motion))
    const { view } = camera, dx = x - view.x, dy = 0.4 - view.y, dz = z - view.z, flat = Math.hypot(dx, dz)
    if (Math.hypot(dx, dy, dz) < 1.4) near++
    if (!motion) continue
    const off = Math.atan2(-dx, -dz) - view.yaw
    assert.ok(Math.cos(off) > 0.72, `${x} ${z} ${turn}: beside the picture`)
    assert.ok(view.y > 1.2, 'above the floor')
    assert.ok(Math.atan2(dy, flat) - view.pitch > -0.85, 'below the picture')
  }
  assert.equal(near, 0, 'never inside the body')
})

test('A fall off the map is watched from the edge', () => {
  const { self, frame, camera } = setup()
  Object.assign(self, { x: 59, grounded: true })
  camera.update(frame, ahead, preferences())
  Object.assign(self, { x: 66, y: -21, grounded: false })
  camera.update(frame, ahead, preferences())
  self.alive = false; self.respawnLeft = 200
  camera.event({ tick: 1, slot: 0, type: 'death', attacker: -1, cause: 'fall', vx: 0, vy: 0, vz: 0, feat: null, run: 0 }, true)
  for (let i = 0; i < 200; i++) camera.update(frame, ahead, preferences())
  const { view } = camera
  assert.ok(view.x < 59 && view.y > 1, 'behind the edge')
  assert.ok(view.pitch < -0.4 && Math.cos(view.yaw + Math.PI / 2) > 0.8, 'towards the fall')
})

test('The picture through the eyes of a friend is calm on stairs and in fast turns', () => {
  const { self, frame, camera } = setup(), friend = Object.assign(createRunner(1, -1), { alive: true, x: 0, y: 0, z: -8 })
  frame.runners.push(friend)
  camera.update(frame, ahead, preferences())
  Object.assign(self, { alive: false, respawnLeft: 60000 })
  for (let i = 0; i < 400; i++) camera.update(frame, ahead, preferences())
  const { view } = camera, eye = () => friend.y + friend.eye
  assert.ok(Math.abs(view.y - eye()) < 0.001 && view.x === friend.x && view.z === friend.z)
  let up = 0, turn = 0
  for (let i = 0; i < 260; i++) {
    if (i === 10) friend.y += 0.4
    if (i === 60) friend.yaw = ANGLE_STEPS / 2
    const { y, yaw } = view
    camera.update(frame, ahead, preferences())
    up = Math.max(up, view.y - y); turn = Math.max(turn, Math.abs(view.yaw - yaw))
    if (i === 50) assert.ok(Math.abs(view.y - eye()) < 0.002, 'up the step')
  }
  assert.ok(up < 0.12, String(up))
  assert.ok(turn <= 5.2 / 120 + 1e-9, String(turn))
  assert.ok(Math.cos(view.yaw - Math.PI) > 0.999)
})

test('Whoever waits for the next round watches friends, and can change to another', () => {
  const runners = [1, 1, 0, 1].map((team, slot) => Object.assign(createRunner(slot, team), { alive: true, x: slot * 6, y: 0, z: 8 }))
  const [self] = runners
  const frame = { self, runners, dt: 1 / 60, time: 0, phase: 'live', space: new Space(yard()) } as unknown as Frame
  const camera = createCamera(0)
  camera.update(frame, ahead, preferences())
  Object.assign(self, { alive: false, respawnLeft: 60000 })
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) camera.update(frame, ahead, preferences()) }
  run(1)
  assert.equal(camera.watching, -1, 'the own fall comes first')
  run(2)
  assert.equal(camera.watching, 1)
  assert.ok(Math.abs(camera.view.x - 6) < 0.1 && Math.abs(camera.view.z - 8) < 0.1, 'through their eyes')
  assert.deepEqual(camera.choices(frame), [1, 3], 'never an opponent')
  camera.next(frame)
  assert.equal(camera.watching, 3)
  runners[1].alive = false
  run(0.1)
  assert.deepEqual([camera.watching, camera.choices(frame)], [3, [3]], 'who dies elsewhere does not change the picture')
  camera.next(frame)
  assert.equal(camera.watching, 3, 'nobody else')
  Object.assign(runners[1], { alive: true }); runners[3].alive = false
  camera.event({ tick: 1, slot: 3, type: 'death', attacker: 2, cause: 'riveter', vx: 0, vy: 0, vz: 0, feat: null, run: 0 }, true)
  run(1)
  const { view } = camera
  assert.equal(camera.watching, 3, 'a look back at the fallen friend')
  assert.ok(Math.hypot(view.x - 18, view.z - 8) > 1.4 && Math.cos(view.yaw - Math.PI / 2) > 0.5, 'and at who did it')
  run(0.5)
  assert.equal(camera.watching, 1, 'then on to the next')
  runners[1].alive = false
  run(5)
  assert.equal(camera.watching, 1, 'nobody is left, so the picture stays there')
  assert.ok(Math.hypot(view.x - 6, view.z - 8) < 4)
  self.alive = true
  camera.update(frame, ahead, preferences())
  assert.equal(camera.watching, -1)
  assert.deepEqual([view.x, view.z, view.yaw], [self.x, self.z, Math.PI / 2], 'the own eyes in the very first picture')
})
