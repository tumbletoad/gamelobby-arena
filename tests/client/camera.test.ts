import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCamera } from '../../src/client/camera.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { createClient, type Frame } from '../../src/net/client.ts'
import type { View } from '../../src/render/engine.ts'
import { Space } from '../../src/sim/space.ts'
import { createRunner, equip, idle } from '../../src/sim/runner.ts'
import { Tool } from '../../src/sim/types.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { body, stance } from '../../src/sim/tuning.ts'
import { ANGLE, ANGLE_STEPS } from '../../src/sim/math.ts'
import type { Cause, EventBody, GameEvent } from '../../src/sim/types.ts'
import { Interest } from '../../src/net/interest.ts'
import { capture, packSnapshot } from '../../src/net/snapshot.ts'
import { match } from '../net/match.ts'
import { course, put, start, yard } from '../sim/yard.ts'

const preferences = (motion = true) => readPreferences({ sensitivity: 1, zoomSensitivity: 1, fov: 100, volume: 50, motion })
function setup() {
  const self = createRunner(0, -1)
  equip(self)
  const frame = { self, runners: [self], dt: 1 / 120, time: 0, phase: 'live', zoom: 1, space: new Space(yard()) } as unknown as Frame
  return { self, frame, camera: createCamera(0) }
}
const ahead = { yaw: ANGLE_STEPS / 4, pitch: 0 }

test('The picture sits exactly in the eye, and a stair is spread out', () => {
  const { self, frame, camera } = setup()
  assert.equal(camera.update(frame, ahead, preferences()).y, self.eye)
  let low = self.eye
  while (self.eye > 1.1) {
    self.eye -= stance.down * frame.dt
    low = camera.update(frame, ahead, preferences()).y
    assert.equal(low, self.eye, 'shots leave from the middle of the picture during a crouch')
  }
  self.y += 0.3
  camera.event({ tick: 1, slot: 0, type: 'step', rise: 0.3 }, true)
  assert.ok(Math.abs(camera.update(frame, ahead, preferences()).y - low) < 0.06, 'the stair is spread out')
})

test('A low ceiling takes the eye down at once, and the picture follows within a few hundredths of a second', () => {
  for (const rate of [60, 144, 240]) {
    const { self, frame, camera } = setup(), over: number[] = []
    Object.assign(frame, { dt: 1 / rate })
    camera.update(frame, ahead, preferences())
    self.eye -= 0.5
    for (let t = 0; t < 0.08; t += frame.dt) over.push(camera.update(frame, ahead, preferences()).y - self.eye)
    assert.ok(over[0] > 0.25 && over[0] < 0.5, `${over[0]} m at first`)
    assert.ok(over.every((y, i) => !i || y < over[i - 1]), 'it only comes down')
    // At ten metres a second the eye is under the ceiling 0.04 s after the body. Then the picture has to be under it as well.
    assert.ok(over[Math.round(0.04 * rate)] < body.crown, `${over[Math.round(0.04 * rate)]} m after 0.04 s`)
    assert.ok(over.at(-1)! < 0.02)
  }
})

test('Over a kerb the eye rises and falls gently in the pictures of the real client, whatever part of a step they show', () => {
  for (const rate of [60, 75, 144, 240]) for (const [z, from, to] of [[-15.2, 0, 0.4], [-19.2, 0.4, 0]]) {
    const w = start([-1]), eyes: number[] = [], input = { take: () => ({ ...idle(1), forward: 1 }) }
    put(w, 0, -8, from, z)
    w.tick = 600
    const client = createClient({ map: course, match: match(1), selfId: 'p0', send() {} }), camera = createCamera(0)
    client.receive(packSnapshot({ ...capture(w), epoch: 1, visible: 1 }, 0, w.rules.fields), 0)
    for (let i = 1; i < rate / 2; i++) {
      const frame = client.frame(i * 1000 / rate + 0.3, input)!
      for (const e of frame.events) camera.event(e, false)
      eyes.push(camera.update(frame, ahead, preferences(false)).y - frame.self.eye)
    }
    client.dispose()
    const moves = eyes.slice(1).map((y, i) => (y - eyes[i]) * Math.sign(to - from)), most = Math.max(...moves), name = `${from ? 'down' : 'up'} at ${rate} pictures a second`
    assert.ok(Math.abs(eyes[0] - from) < 0.01 && Math.abs(eyes.at(-1)! - to) < 0.03, name)
    assert.ok(most < 0.4 * (1 - Math.exp(-1 / rate / 0.055)) + 0.005, `${name}: ${most.toFixed(3)} m in one`)
    assert.ok(Math.min(...moves) > -0.005, `${name}: ${Math.min(...moves).toFixed(3)} m back`)
  }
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

test('When the own shield breaks the picture drops and leans away from the hit, the aim stays, and a calm picture does nothing', () => {
  const moved = (side: number, motion: boolean, fields: object = {}) => {
    const { frame, camera } = setup(), from = { ...camera.update(frame, { yaw: 0, pitch: 300 }, preferences(motion)) }
    camera.event({ tick: 1, slot: 0, type: 'hit', attacker: 1, cause: 'riveter', amount: 15, shield: false, broke: true, through: 3, head: false, x: from.x + side, y: 1, z: from.z, ...fields }, motion)
    let dip = 0, roll = 0
    for (let i = 0; i < 120; i++) {
      const view = camera.update(frame, { yaw: 0, pitch: 300 }, preferences(motion))
      assert.deepEqual([view.yaw, view.pitch, view.x, view.z], [from.yaw, from.pitch, from.x, from.z])
      dip = Math.max(dip, from.y - view.y)
      if (Math.abs(view.roll) > Math.abs(roll)) roll = view.roll
    }
    assert.ok(Math.abs(from.y - camera.update(frame, { yaw: 0, pitch: 300 }, preferences(motion)).y) < 1e-4, 'and it is back after a second')
    return { dip, roll }
  }
  const right = moved(1, true), left = moved(-1, true)
  assert.ok(right.dip > 0.03 && right.dip < 0.05, String(right.dip))
  assert.ok(right.roll * left.roll < 0 && Math.abs(right.roll) > 0.02, `${right.roll} ${left.roll}`)
  for (const still of [moved(1, false), moved(1, true, { broke: false }), moved(1, true, { slot: 1 })]) assert.deepEqual(still, { dip: 0, roll: 0 })
})

test('A shield that broke right before a death or a new round moves nothing in the next life, and one that breaks in its first picture does', () => {
  const broke = { tick: 1, slot: 0, type: 'hit', attacker: 1, cause: 'riveter', amount: 15, shield: false, broke: true, through: 3, head: false, x: 1, y: 1, z: 0 } as const
  /** `late` is how many pictures after the death the word of the break comes. `told`: the picture knows of the new life by more than the body. */
  const next = (way: 'death' | 'round', late: number, anew: boolean, told: boolean) => {
    const { self, frame, camera } = setup(), show = (more: object = {}) => { Object.assign(frame, { spawn: null, ...more }); return camera.update(frame, { yaw: 0, pitch: 0 }, preferences()) }
    Object.assign(frame, { tally: [{ deaths: 0 }], liveFrom: 0 })
    show()
    if (!late) camera.event(broke, true)
    if (way === 'death') {
      show(); Object.assign(self, { alive: false, respawnLeft: 200 })
      for (let i = 0; i < 240; i++) { if (i && i === late) camera.event(broke, true); show({ authorityAlive: false }) }
      self.alive = true
    } else for (let i = 0; i < 4; i++) show()
    let roll = 0, dip = 0
    for (let i = 0; i < 60; i++) {
      if (!i && anew) camera.event(broke, true)
      const view = show({ authorityAlive: true, spawn: !i && told ? { yaw: 0, pitch: 0 } : null })
      roll = Math.max(roll, Math.abs(view.roll)); dip = Math.max(dip, self.y + self.eye - view.y)
    }
    return roll > 0.02 && dip > 0.03 ? 'moves' : roll || dip ? `${roll} ${dip}` : 'still'
  }
  for (const late of [0, 1, 120, 239]) for (const told of [true, false]) {
    assert.equal(next('death', late, false, told), 'still', `a death, ${late} pictures later`)
    assert.equal(next('death', late, true, told), 'moves', 'and a break of the new life')
  }
  assert.deepEqual([next('round', 0, false, true), next('round', 0, true, true)], ['still', 'moves'])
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

/** Lets somebody die, and calls `each` after every picture. */
function die({ self, frame, camera }: ReturnType<typeof setup>, cause: Cause, attacker: number, each: (view: View, i: number) => void, pictures = 240) {
  self.alive = false; self.respawnLeft = 200
  camera.event({ tick: 1, slot: 0, type: 'death', attacker, cause, vx: 0, vy: 0, vz: 0, feat: null, run: 0 }, true)
  for (let i = 0; i < pictures; i++) each(camera.update(frame, ahead, preferences()), i)
}

test('Whoever is shot on the way down sees it from the edge too, and not out of the rock below', () => {
  const all = setup(), { self, frame, camera } = all, other = Object.assign(createRunner(1, -1), { alive: true, x: 40, y: 0, z: 0 })
  frame.runners.push(other)
  Object.assign(self, { x: 59, grounded: true })
  camera.update(frame, ahead, preferences())
  Object.assign(self, { x: 62, y: -9, grounded: false })
  camera.update(frame, ahead, preferences())
  die(all, 'piledriver', 1, view => assert.ok(view.x < 59.5 && view.y > 1, `${view.x} ${view.y}`))
  assert.ok(camera.view.pitch < -0.4 && Math.cos(camera.view.yaw + Math.PI / 2) > 0.8, 'towards the fall')
  // One who jumps over the edge and is hit up there did not fall yet.
  const jump = setup()
  Object.assign(jump.self, { x: 59, grounded: true })
  jump.camera.update(jump.frame, ahead, preferences())
  Object.assign(jump.self, { x: 61, y: 0.8, grounded: false })
  jump.camera.update(jump.frame, ahead, preferences())
  die(jump, 'piledriver', -1, (view, i) => { if (!i) assert.ok(Math.abs(view.x - 61) < 0.1) })
})

test('After a death the picture goes softly along a straight line to a place with room around it', () => {
  const hit = createTrace()
  for (const [x, z] of [[0, -8], [19.5, 0], [-35, 5], [-59, -59], [0, 32]]) for (let turn = 0; turn < 12; turn++) {
    const all = setup(), { self, frame, camera } = all, { space } = frame
    Object.assign(self, { x, z, eye: x === -35 ? 1.1 : self.eye })
    frame.runners.push(Object.assign(createRunner(1, -1), { alive: true, x: x + Math.sin(turn / 1.9) * 6, y: 0, z: z + Math.cos(turn / 1.9) * 6 }))
    const last = { ...camera.update(frame, ahead, preferences()) }, first = { ...last }
    let fast = 0
    die(all, 'riveter', 1, view => {
      fast = Math.max(fast, Math.hypot(view.x - last.x, view.y - last.y, view.z - last.z) * 120)
      Object.assign(last, view)
      assert.ok(!space.sweep(hit, view.x, view.y, view.z, view.x, view.y + 0.001, view.z, 0.15, 0.15, 0.15, Blocks.shots).inside, `${x} ${z} ${turn}: in a wall`)
    })
    assert.ok(fast < 8, `${x} ${z} ${turn}: ${fast} metres a second`)
    assert.equal(space.sweep(hit, first.x, first.y, first.z, last.x, last.y, last.z, 0.15, 0.15, 0.15, Blocks.shots).t, 1, 'nothing in between')
    if (x === 0 && z === -8) assert.ok(!space.sweep(hit, last.x, last.y, last.z, last.x, last.y + 0.001, last.z, 0.5, 0.5, 0.5, Blocks.shots).inside, 'room for what hangs on walls')
  }
})

test('A part of the machine takes the picture along, and never takes it in', () => {
  const hit = createTrace(), inside = (space: Space, view: View) => space.sweep(hit, view.x, view.y, view.z, view.x, view.y + 0.001, view.z, 0.05, 0.05, 0.05, Blocks.shots).inside
  // Dead on a lift that goes up.
  const up = setup(), [lift] = up.frame.space.machine.poses
  Object.assign(lift, { x: 0, y: 3, z: -40 }); Object.assign(up.self, { x: 0, y: 3, z: -40, grounded: true })
  up.camera.update(up.frame, ahead, preferences())
  die(up, 'riveter', -1, () => { lift.y += 2 / 120 })
  assert.ok(up.camera.view.y > lift.y + 0.5, 'above the floor that came along')
  // Dead under one that comes down, and beside one that comes through.
  for (const [dx, dy, x, y] of [[0, -3, 0, 6], [4, 0, -8, 1.2], [-4, 0, 8, 1.6]]) {
    const all = setup(), [part] = all.frame.space.machine.poses
    Object.assign(part, { x, y, z: -40 }); Object.assign(all.self, { x: 0, y: 0, z: -40, grounded: true })
    all.camera.update(all.frame, ahead, preferences())
    die(all, 'riveter', -1, (view, i) => { assert.ok(!inside(all.frame.space, view), `${dx} ${dy}: picture ${i}`); part.x += dx / 120; part.y = Math.max(0.1, part.y + dy / 120) })
  }
})

/** The own computer guesses the death of somebody who runs at 8 m/s and turns, for so many pictures. Then the host says what is true. */
function guess(all: ReturnType<typeof setup>, pictures: number, each: (view: View, eye: { x: number; y: number; z: number }, aim: typeof ahead) => void) {
  const { self, frame, camera } = all, place = { x: 0, y: 0, z: 26 }, aim = { yaw: ahead.yaw, pitch: 0 }, eye = { x: 0, y: 0, z: 0 }
  let run = 0
  const step = (alive: boolean, authorityAlive: boolean) => {
    run += 8 / 120; aim.yaw += ANGLE_STEPS / 360 * 150 / 120
    // A dead runner stays where the guess took them. A living one ran on.
    if (alive || !authorityAlive) place.x = run
    Object.assign(self, { alive, grounded: true, vx: 8, ...place }); Object.assign(frame, { authorityAlive })
    Object.assign(eye, { x: self.x, y: self.y + self.eye, z: self.z })
    each(camera.update(frame, aim, preferences()), eye, aim)
  }
  for (let i = 0; i < 20; i++) step(true, true)
  for (let i = 0; i < pictures; i++) step(false, true)
  return step
}
const far = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

test('Until the host confirms a death the picture waits in the eye, sinks a little and turns with the hand alone', () => {
  for (const ms of [30, 60, 90]) for (const word of [true, false]) {
    const all = setup(), { self, frame, camera } = all, friend = Object.assign(createRunner(2, 0), { alive: true, x: -20, y: 0, z: 26 }), n = Math.round(ms * 0.12)
    self.team = 0; self.respawnLeft = 1200; frame.runners.push(friend)
    let i = 0, last = { ...camera.view }
    guess(all, n, (view, eye, aim) => {
      if (i >= 20) {
        assert.ok(far(view, eye) < 0.2 && view.y <= eye.y + 1e-9 && view.y > eye.y - 0.13, `${ms} ms: ${far(view, eye)} m from the eye`)
        assert.ok(far(view, last) < 0.07, 'no jump')
      }
      assert.ok(Math.abs(view.yaw - aim.yaw * ANGLE) < 1e-9 && view.pitch === 0, 'only the hand turns it')
      last = { ...view }; i++
    })
    assert.ok(camera.view.y < self.y + self.eye - (ms > 50 ? 0.04 : 0.02), 'sinks')
    // Confirmed, with the word of it or without.
    Object.assign(frame, { authorityAlive: false })
    if (word) camera.event({ tick: 1, slot: 0, type: 'death', attacker: -1, cause: 'machine', vx: 0, vy: 0, vz: 0, feat: null, run: 0 }, true)
    let fast = 0, away = 0, watching = 0
    for (let k = 0; k < 400; k++) {
      const view = camera.update(frame, ahead, preferences())
      if (camera.watching >= 0) { watching = k / 120; break }
      if (!k) assert.ok(far(view, last) < 0.05, `${ms} ms: starts with a jump of ${far(view, last)}`)
      fast = Math.max(fast, far(view, last) * 120); last = { ...view }; away = far(view, { x: self.x, y: self.eye, z: self.z })
    }
    assert.ok(fast < 8.5, `${ms} ms: ${fast} metres a second`)
    assert.ok(away > 2, 'steps back')
    assert.ok(Math.abs(watching - 2.4) < 0.03, `${ms} ms: a friend after ${watching} s, counted from the confirmation`)
  }
})

test('A death taken back leads to the living eye without a jump', () => {
  for (const pictures of [2, 6, 10, 12, 14, 20]) {
    const all = setup()
    let i = 0, last = { ...all.camera.view }, off = 0
    const step = guess(all, pictures, view => { last = { ...view }; i++ })
    const see = all.camera.view
    let jump = -1, most = 0, before = { ...last }
    for (let k = 0; k < 30; k++) {
      before = { ...see }
      step(true, true)
      if (!k) jump = far(see, before)
      most = Math.max(most, far(see, before)); off = far(see, { x: all.self.x, y: all.self.eye, z: all.self.z })
    }
    assert.ok(jump < 0.05, `${pictures} pictures: a jump of ${jump} m`)
    assert.ok(most < 0.2, `${pictures} pictures: ${most} m in one picture`)
    assert.equal(off, 0, 'back in the eye')
  }
})

test('A death without any word of it is not told as the one before', () => {
  const all = setup(), { self, frame, camera } = all, other = Object.assign(createRunner(1, -1), { alive: true, x: 12, y: 0, z: 26 })
  frame.runners.push(other)
  Object.assign(self, { x: 0, z: 26, grounded: true }); Object.assign(frame, { authorityAlive: true })
  camera.update(frame, ahead, preferences())
  Object.assign(frame, { authorityAlive: false })
  die(all, 'fall', 1, () => {})
  Object.assign(self, { alive: true }); Object.assign(frame, { authorityAlive: true })
  for (let i = 0; i < 30; i++) camera.update(frame, { yaw: 0, pitch: 0 }, preferences())
  Object.assign(self, { alive: false }); Object.assign(frame, { authorityAlive: false })
  for (let i = 0; i < 240; i++) camera.update(frame, { yaw: 0, pitch: 0 }, preferences())
  assert.equal(camera.view.yaw, 0, 'does not turn to the killer of an earlier life')
  assert.ok(Math.hypot(camera.view.x, camera.view.z - 26) > 2, 'and steps back as from any other death')
})

test('A new life knows nothing of the death before it, also when its spawn event is lost or the connection starts again', () => {
  const all = setup(), { self, frame, camera } = all, tell = (alive: boolean, authorityAlive: boolean) => { self.alive = alive; Object.assign(frame, { authorityAlive }); return camera.update(frame, ahead, preferences()) }
  /** Falls off the edge in the east, which the picture then looks at. */
  const fall = () => {
    Object.assign(self, { x: 59, y: 0, z: 0, grounded: true }); tell(true, true)
    Object.assign(self, { x: 62, y: -30, grounded: false }); tell(true, true); tell(false, true)
    camera.event({ tick: 1, slot: 0, type: 'death', attacker: 1, cause: 'fall', vx: 0, vy: 0, vz: 0, feat: null, run: 0 }, true)
    for (let i = 0; i < 300; i++) tell(false, false)
    assert.ok(camera.view.x < 59.5 && camera.view.y > 1)
  }
  const stays = (what: string) => {
    for (let i = 0; i < 12; i++) {
      const view = tell(false, true)
      assert.ok(Math.hypot(view.x - self.x, view.y - self.y - self.eye, view.z - self.z) < 0.15, `${what}: ${view.x} ${view.y} ${view.z}`)
      assert.ok(Math.abs(view.yaw - ahead.yaw * ANGLE) < 1e-9, what)
    }
  }
  fall()
  Object.assign(self, { x: -20, y: 0, z: 20, grounded: true })
  const first = { ...tell(true, true) }
  assert.deepEqual([first.x, first.y, first.z], [-20, self.eye, 20], 'the new life starts in its own eye')
  stays('the own blast')
  // Confirmed. The picture steps back from here, and not from the edge of the life before.
  for (let i = 0; i < 200; i++) tell(false, false)
  assert.ok(Math.hypot(camera.view.x + 20, camera.view.z - 20) < 4)
  // The host starts again in the middle of a guess, with everybody somewhere else.
  tell(true, true); fall(); Object.assign(self, { x: 0, y: 0, z: 26, grounded: true }); tell(true, true); stays('before a new start')
  Object.assign(self, { x: -40, z: -20 }); Object.assign(frame, { tick: 1 })
  const again = tell(true, true)
  assert.deepEqual([again.x, again.y, again.z], [-40, self.eye, -20])
  stays('after a new start')
})

test('A fall waits for the host too, then the picture cuts to the edge', () => {
  const all = setup(), { self, frame, camera } = all
  Object.assign(self, { x: 59, grounded: true }); Object.assign(frame, { authorityAlive: true })
  camera.update(frame, ahead, preferences())
  Object.assign(self, { x: 62, y: -30, grounded: false })
  camera.update(frame, ahead, preferences())
  self.alive = false
  for (let i = 0; i < 8; i++) assert.ok(camera.update(frame, ahead, preferences()).y < -28)
  Object.assign(frame, { authorityAlive: false })
  // Not even without the word of it.
  const view = camera.update(frame, ahead, preferences())
  assert.ok(view.x < 59.5 && view.y > 1, `${view.x} ${view.y}`)
})

test('The look back does not follow an opponent whom the fallen one no longer sees', () => {
  const all = setup(), { self, frame, camera } = all, other = Object.assign(createRunner(1, -1), { alive: true, x: 12, y: 0, z: 0 })
  frame.runners.push(other)
  Object.assign(self, { x: 5, z: 0 })
  camera.update(frame, ahead, preferences())
  // Over the wall in the east, and then along it.
  die(all, 'riveter', 1, (_, i) => { if (i === 60) Object.assign(other, { x: 26, z: 0 }); if (i > 60) other.z -= 0.2 })
  assert.ok(Math.abs(Math.atan2(-7, 0) - camera.view.yaw) % (Math.PI * 2) < 0.7, String(camera.view.yaw))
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
  const frame = { self, runners, dt: 1 / 60, time: 0, phase: 'live', zoom: 1, space: new Space(yard()) } as unknown as Frame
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

/** Friends 1, 2 and 3 and an opponent, 4. A wall in the east stands between the opponent and the friends 1 and 3. */
function wait(places = [[-50, 0], [50, 0], [0, 0], [23, 0], [18, 0]]) {
  const east = Math.round(ANGLE_STEPS * 0.75)
  const runners = places.map(([x, z], slot) => Object.assign(createRunner(slot, slot === 4 ? 1 : 0), { alive: true, x, y: 0, z, yaw: slot === 3 ? ANGLE_STEPS / 4 : east }))
  const frame = { self: runners[0], runners, dt: 1 / 60, time: 0, phase: 'live', zoom: 1, space: new Space(yard()) } as unknown as Frame
  const camera = createCamera(0), run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) camera.update(frame, ahead, preferences()) }
  run(0.1)
  Object.assign(runners[0], { alive: false, respawnLeft: 60000 })
  return { runners, frame, camera, run, turn(slot: number, away = true) { runners[slot].yaw = away ? ANGLE_STEPS / 4 : east } }
}

test('Watching starts with the friend who has an opponent in view, and after a fall again', () => {
  const { runners, camera, run } = wait()
  run(3)
  assert.equal(camera.watching, 2, 'the third friend is nearer, but behind a wall')
  assert.ok(Math.abs(camera.view.x) < 0.1 && Math.abs(camera.view.y - runners[2].eye) < 0.1, 'through their eyes, so nothing that they do not see')
  runners[2].alive = false
  run(2)
  assert.equal(camera.watching, 3, 'nobody has an opponent in view: nearest to where the last one fell')
  const other = wait()
  other.turn(2)
  other.runners[2].x = 40
  other.run(3)
  assert.equal(other.camera.watching, 3, 'an opponent behind the back is not in view')
})

test('The picture moves on from a friend who has met nobody for three seconds to one who has, but never away from a friend the player chose', () => {
  const { runners, frame, camera, run, turn } = wait(), [, first] = runners
  // Now the first friend can meet the opponent as well.
  first.x = 5; first.z = 6; turn(1)
  run(3)
  assert.equal(camera.watching, 2)
  turn(2)
  run(5)
  assert.equal(camera.watching, 2, 'nobody else has met one either')
  turn(1, false)
  run(0.2)
  assert.equal(camera.watching, 1)
  turn(1); turn(2, false)
  run(2.8)
  assert.equal(camera.watching, 1, 'a short pause is part of a fight')
  turn(1, false); run(0.2); turn(1)
  run(2.8)
  assert.equal(camera.watching, 1, 'and is counted anew')
  run(0.5)
  assert.equal(camera.watching, 2)
  camera.next(frame)
  assert.equal(camera.watching, 3, 'by hand it goes around')
  run(8)
  assert.equal(camera.watching, 3, 'chosen, so it stays')
  runners[3].alive = false
  run(2)
  assert.equal(camera.watching, 2, 'until that friend falls')
})

test('The look back leaves out whom the fallen one does not see, with everything on them', () => {
  const all = setup(), { self, frame, camera } = all, [seen, unseen, friend] = [1, 2, 3].map(slot => Object.assign(createRunner(slot, 0), { alive: true, y: 0 }))
  const slots = () => camera.seen(frame).runners.map(r => r.slot), picture = () => { camera.update(frame, ahead, preferences()); return slots() }
  self.team = friend.team = 1
  // Close to the south end of the wall in the east, which hides what stands behind it.
  Object.assign(self, { x: 19.4, z: 26 })
  Object.assign(seen, { x: 10, z: 26 }); Object.assign(unseen, { x: 24, z: 25 }); Object.assign(friend, { x: 25, z: 24 })
  frame.runners.push(seen, unseen, friend)
  Object.assign(frame, { authorityAlive: true, projectiles: [-1, 1, 2].map(stuck => ({ owner: 0, stuck })) })
  camera.update(frame, ahead, preferences())
  assert.equal(camera.seen(frame), frame, 'a living one gets the frame itself')
  self.alive = false
  camera.update(frame, ahead, preferences())
  assert.equal(camera.seen(frame), frame, 'and so does a guess')
  Object.assign(frame, { authorityAlive: false })
  die(all, 'riveter', 1, () => assert.deepEqual(slots(), [0, 1, 3], 'neither the killer in the open nor a friend goes'), 200)
  assert.deepEqual(camera.seen(frame).projectiles.map(p => p.stuck), [-1, 1], 'a rivet goes with its runner')
  assert.deepEqual([frame.runners.length, frame.projectiles.length], [4, 3], 'the frame of the game stays whole')
  // The one who did it walks behind the wall and is gone with the first picture.
  Object.assign(seen, { x: 24, z: 24 })
  assert.deepEqual(picture(), [0, 3])
  // The new life sees everything again, with its first picture.
  self.alive = true
  camera.update(frame, ahead, preferences())
  assert.equal(camera.seen(frame), frame)
})

test('The eyes of the picture tell whom they see: the own ones, those of the look back, and those of a friend', () => {
  const { frame, self, camera, other, friend } = corner(), shows = (o = other) => { camera.update(frame, ahead, preferences()); return camera.shows(frame, o) }
  assert.equal(shows(), false, 'behind the wall, although the host sent them')
  assert.equal(shows(friend), false)
  const { x, z } = other
  Object.assign(other, { x: 10, z: 26 })
  assert.equal(shows(), true, 'also behind the back')
  Object.assign(other, { x, z })
  assert.equal(shows(), false, 'and gone with the same picture')
  // The look back.
  self.alive = false
  die({ frame, self, camera } as ReturnType<typeof setup>, 'riveter', -1, () => assert.equal(camera.shows(frame, other), false), 200)
  Object.assign(other, { x: camera.view.x - 6, z: camera.view.z })
  assert.equal(shows(), true)
  // The eyes of a friend see behind the wall, and never themselves.
  Object.assign(other, { x, z }); Object.assign(self, { respawnLeft: 60000 })
  for (let i = 0; i < 400; i++) camera.update(frame, ahead, preferences())
  assert.equal(camera.watching, friend.slot)
  assert.equal(shows(), true)
  assert.equal(shows(friend), false)
})

test('Nobody steps out of the air in front of the look back', () => {
  const all = setup(), { self, frame, camera } = all, other = Object.assign(createRunner(1, -1), { alive: true, x: 24, y: 0, z: 25 })
  const shows = () => { camera.update(frame, ahead, preferences()); return camera.seen(frame).runners.includes(other) }
  Object.assign(self, { x: 19.4, z: 26 }); Object.assign(frame, { projectiles: [] })
  frame.runners.push(other)
  die(all, 'riveter', -1, () => {}, 200)
  assert.ok(!shows())
  const { x, z, yaw } = camera.view, spot = (far: number) => ({ x: x - Math.sin(yaw) * far, z: z - Math.cos(yaw) * far })
  // In the middle of the picture, where the place of the death sees them too.
  Object.assign(other, spot(8))
  assert.ok(!shows(), 'not all at once')
  // Out of the picture, then back into it.
  Object.assign(other, spot(-6))
  assert.ok(shows())
  Object.assign(other, spot(8))
  assert.ok(shows(), 'walked in')
  // Whom the host leaves out for a moment has to come in the same way.
  frame.runners.pop(); shows(); frame.runners.push(other)
  assert.ok(!shows())
})

/** Beside the south end of the wall in the east. An opponent stands behind it, where only a friend sees them. */
function corner() {
  const all = setup(), { self, frame } = all, [other, friend] = [1, 2].map(slot => Object.assign(createRunner(slot, slot % 2), { alive: true }))
  self.team = 0
  Object.assign(self, { x: 19.4, z: 26 }); Object.assign(other, { x: 24, z: 25 }); Object.assign(friend, { x: 25, z: 24 })
  frame.runners.push(other, friend)
  Object.assign(frame, { projectiles: [] })
  assert.ok(!frame.space.shows(self, other) && frame.space.shows(friend, other), 'the place is what the test takes it for')
  return { ...all, other, friend }
}
const spot = ({ x, y, z, yaw, pitch }: View) => [x, y, z, yaw, pitch]

test('A killer whom only a friend sees leaves no trace in the look back', () => {
  for (const cause of ['charge', 'fall'] as const) for (let turn = 0; turn < 12; turn++) {
    const looks = [1, -1].map(attacker => {
      const all = corner(), { self, other, frame, camera } = all, aim = { yaw: Math.floor(ANGLE_STEPS * turn / 12), pitch: 0 }, views: number[][] = []
      camera.update(frame, aim, preferences()); camera.seen(frame)
      if (cause === 'fall') Object.assign(self, { x: 62, y: -9 })
      die(all, cause, attacker, view => {
        other.z -= 0.02
        assert.ok(!camera.seen(frame).runners.includes(other))
        views.push(spot(view))
      }, 180)
      return views
    })
    assert.deepEqual(looks[0], looks[1], `${cause} ${turn}: the same as when nobody knows who did it`)
  }
})

test('A killer who leaves sight takes the look back along no further, also when they are back before the picture shows them', () => {
  const views = [0, 4].map(aside => {
    const all = corner(), { other, frame, camera } = all
    Object.assign(other, { x: 12, z: 14 })
    camera.update(frame, ahead, preferences())
    die(all, 'riveter', 1, (_, i) => {
      if (i === 60) Object.assign(other, { x: 26, z: 14 })
      if (i > 60 && i < 90) other.z -= 0.1 * aside
      // Back in the middle of the picture, where the place of the death sees them, and to one side.
      if (i === 90) Object.assign(other, { x: 12, z: 14 })
      if (i > 90) other.x -= 0.02 * aside
      assert.equal(camera.seen(frame).runners.includes(other), i < 60)
    })
    return spot(camera.view)
  })
  assert.deepEqual(views[0], views[1])
})

const event = (slot: number, body: EventBody) => ({ tick: 1, slot, ...body }) as GameEvent
const shot = (slot: number, x: number, z: number, more: object = {}) => event(slot, { type: 'shot', tool: Tool.plumbline, x, y: 1.6, z, tx: 10, ty: 1, tz: 30, nx: 0, ny: 1, nz: 0, surface: 'concrete', victim: -1, ...more })

test('What somebody out of sight does makes no picture after a death, and a mark of their shot does not tell from where it came', () => {
  const all = corner(), { self, other, friend, frame, camera } = all, picture = (e: GameEvent) => camera.drawn(e, camera.seen(frame))
  const at = { x: 24, y: 3, z: 25 }, up = { nx: 0, ny: 1, nz: 0 }
  const made: EventBody[] = [{ type: 'fire', tool: Tool.riveter, alt: false }, { type: 'tether', on: true, ...at }, { type: 'ram', on: 'air', ...at }, { type: 'land', speed: 9, surface: null }, { type: 'shield-return' }, { type: 'pickup', item: 0, kind: 'piledriver' }]
  camera.update(frame, ahead, preferences())
  for (const body of made) assert.ok(picture(event(1, body)), 'a living one gets what the host tells')
  die(all, 'riveter', 1, () => camera.seen(frame))
  for (const body of made) {
    assert.equal(picture(event(1, body)), undefined, body.type)
    for (const slot of [self.slot, friend.slot]) { const e = event(slot, body); assert.equal(picture(e), e, body.type) }
  }
  const marks = [[24, 25], [40, -9]].map(([x, z]) => picture(shot(1, x, z)))
  assert.deepEqual(marks[0], marks[1], 'the same mark from everywhere')
  assert.deepEqual(marks[0], event(1, { type: 'impact', kind: 'rivet', x: 10, y: 1.1, z: 30, ...up, surface: 'concrete' }))
  for (const more of [{ surface: null }, { surface: null, victim: 2 }, { tool: Tool.arc }]) assert.equal(picture(shot(1, 24, 25, more)), undefined, 'nothing stays of it')
  // What has a place of its own stays, whoever sent it.
  for (const body of [{ type: 'explode', kind: 'charge', radius: 3, ...at }, { type: 'bounce', kind: 'puck', ...at, ...up, surface: null }] as EventBody[]) { const e = event(1, body); assert.equal(picture(e), e) }
  // A slug comes into the picture where the place of the death sees it.
  Object.assign(frame, { projectiles: [{ owner: 1, stuck: -1, x: 24, y: 2, z: 20 }, { owner: 1, stuck: -1, x: 12, y: 2, z: 20 }, { owner: 2, stuck: -1, x: 24, y: 2, z: 20 }] })
  const left = () => camera.seen(frame).projectiles.map(p => [p.owner, p.x])
  assert.deepEqual(left(), [[1, 12], [2, 24]])
  frame.runners.splice(frame.runners.indexOf(other), 1)
  assert.deepEqual(left(), [[1, 12], [2, 24]], 'the host may tell of a slug and not of who fired it')
  frame.runners.push(other)
  // With the opponent in the open, beside the picture, everything is back.
  Object.assign(other, { x: 19, z: camera.view.z + (Math.cos(camera.view.yaw) > 0 ? 14 : -14) })
  for (const e of [event(1, made[0]), shot(1, other.x, other.z)]) assert.equal(picture(e), e)
})

test('The host tells a waiting player what every friend sees, and the picture through the eyes of one draws only what that one sees', () => {
  const w = start([0, 0, 0, 1]), [a, watched, , enemy] = [put(w, 0, 27, 0.004, 0), put(w, 1, 27, 0.004, 4), put(w, 2, 13, 0.004, 6), put(w, 3, 13, 0.004, 0)]
  const told: GameEvent[] = [], host = new Interest(e => { if (e.type !== 'cue') told.push(e) }), camera = createCamera(0), e = shot(3, enemy.x, enemy.z)
  const frame = { self: a, runners: w.runners, dt: 1 / 120, time: 0, phase: 'live', zoom: 1, space: w.space, projectiles: [] } as unknown as Frame
  camera.update(frame, ahead, preferences())
  Object.assign(a, { alive: false, respawnLeft: 600 * 120 })
  for (let i = 0; i < 240; i++) camera.update(frame, ahead, preferences())
  while (camera.watching !== watched.slot) camera.next(frame)
  const picture = () => { told.length = 0; host.filter(w, a, capture(w), [e]); camera.update(frame, ahead, preferences()); return camera.drawn(told[0], camera.seen(frame)) }
  assert.ok(!w.space.shows(watched, enemy))
  assert.equal(picture()?.type, 'impact', 'only the mark')
  assert.deepEqual(told, [e], 'the other friend sees who fired')
  // The line of their grapple and a slug behind the wall would lead there too. The slug comes into the picture where the watched one sees it.
  Object.assign(enemy, { tether: true }); Object.assign(watched, { tether: true })
  const slug = (x: number, owner: number) => ({ owner, stuck: -1, x, y: 1.5, z: 3 }), seen = () => { const s = camera.seen(frame); return [s.runners.filter(r => r.tether).map(r => r.slot), s.projectiles.map(p => [p.owner, p.x])] }
  Object.assign(frame, { projectiles: [slug(14, 3), slug(24, 3), slug(14, 1), slug(14, 0)] })
  assert.deepEqual(seen(), [[1], [[3, 24], [1, 14], [0, 14]]])
  assert.deepEqual([frame.runners.length, enemy.tether, camera.seen(frame).runners.length], [4, true, 4], 'everybody stays, and the frame of the game stays whole')
  camera.next(frame)
  assert.equal(picture(), e)
  assert.deepEqual(seen()[0], [1, 3], 'the other friend sees the line')
  camera.next(frame)
  Object.assign(enemy, { x: 24, z: 2 })
  assert.equal(picture(), e, 'in view of the watched one')
  assert.deepEqual(seen(), [[1, 3], [[3, 14], [3, 24], [1, 14], [0, 14]]])
  assert.equal(camera.seen(frame), frame)
})
