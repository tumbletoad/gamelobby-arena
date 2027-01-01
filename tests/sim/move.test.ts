import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Button } from '../../src/sim/types.ts'
import { fits } from '../../src/sim/move.ts'
import { Space } from '../../src/sim/space.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { createRandom } from '../../src/sim/random.ts'
import { body } from '../../src/sim/tuning.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { Point } from '../../src/map/contract.ts'
import { course, degrees, flat, pitchDegrees, plainRules, press, put, start } from './yard.ts'

const near = (actual: number, expected: number, slack: number, what: string) =>
  assert.ok(Math.abs(actual - expected) <= slack, `${what}: ${actual.toFixed(3)}, expected ${expected} ± ${slack}`)

test('running reaches full speed within a quarter second and stops quickly', () => {
  const world = start()
  const r = put(world, 0, 0, 0, 0)
  for (let i = 0; i < 30; i++) world.step([press({ forward: 1 })])
  assert.ok(flat(r) > 7.2, 'speed after 0.25 s: ' + flat(r))
  for (let i = 0; i < 60; i++) world.step([press({ forward: 1 })])
  near(flat(r), 8.1, 0.1, 'top speed')
  const z = r.z
  for (let i = 0; i < 60; i++) world.step([press()])
  assert.equal(flat(r), 0)
  assert.ok(z - r.z < 1.4, 'stopping distance ' + (z - r.z))
})

test('a jump clears a crate of 1.1 m and a held button jumps on every landing without losing speed', () => {
  const world = start()
  const r = put(world, 0, 0, 0, 10)
  let top = 0, jumps = 0
  for (let i = 0; i < 240; i++) {
    world.step([press({ forward: 1, buttons: Button.jump })])
    top = Math.max(top, r.y)
    jumps += world.events.filter(e => e.type === 'jump').length
  }
  near(top, 1.16, 0.03, 'jump height')
  assert.ok(jumps >= 3)
  assert.ok(flat(r) >= 7.5, 'speed after hops ' + flat(r))
})

test('a tap in the last tenth of a second before a landing jumps at the landing', () => {
  /** Falls onto the floor and taps `early` steps before the first one that finds it. Returns whether that step jumps. */
  const fall = (early: number, landing = Infinity): number | boolean => {
    const world = start(), r = put(world, 0, 0, 3, 0, { airborne: 60 })
    for (let i = 1; i < 400; i++) {
      world.step([press({ buttons: i === landing - early ? Button.jump : 0 })])
      if (landing === Infinity ? r.grounded : i === landing) return landing === Infinity ? i : world.events.some(e => e.type === 'jump')
    }
    throw new Error('No landing')
  }
  const landing = fall(0) as number
  assert.deepEqual([13, 12, 11, 1].map(early => fall(early, landing)), [false, true, true, true])
})

test('turning with a strafe key gains speed, standing still in the air does not', () => {
  const world = start()
  const r = put(world, 0, 0, 0, 40)
  for (let i = 0; i < 60; i++) world.step([press({ forward: 1 })])
  let yaw = 0
  for (let i = 0; i < 360; i++) {
    yaw += (Math.floor(i / 60) % 2 ? 1 : -1) * 0.7
    world.step([press({ yaw: degrees(yaw), right: Math.floor(i / 60) % 2 ? -1 : 1, buttons: Button.jump })])
  }
  assert.ok(flat(r) > 10.5 && flat(r) <= 18.5, 'strafed speed ' + flat(r))
})

test('holding forward bends an air path towards the view without losing speed', () => {
  const world = start()
  const r = put(world, 0, 0, 3, 0, { vz: -12, vy: 6 })
  for (let i = 0; i < 60; i++) world.step([press({ yaw: degrees(i * 0.75), forward: 1 })])
  assert.ok(r.vx < -5, 'turned left, vx ' + r.vx)
  assert.ok(flat(r) > 11.5, 'speed kept ' + flat(r))
})

test('a slide carries further than running into a stop and fits under a low roof', () => {
  const world = start()
  const r = put(world, 0, -35, 0, 16)
  for (let i = 0; i < 36; i++) world.step([press({ forward: 1 })])
  for (let i = 0; i < 280; i++) world.step([press({ forward: 1, buttons: Button.slide })])
  assert.ok(r.z < 0, 'passed under the roof, z ' + r.z)
  assert.ok(flat(r) > 3.4, 'still quick ' + flat(r))
})

test('standing up waits for room', () => {
  const world = start()
  const r = put(world, 0, -35, 0, 5, { low: true })
  world.step([press()])
  assert.equal(r.low, true)
  r.z = 20
  world.step([press()])
  assert.equal(r.low, false)
})

test('a wall kick turns around and rises, and never works twice on the same wall', () => {
  const world = start()
  const r = put(world, 0, 19.5, 2, 0, { vx: 6, vz: -5, airborne: 60 })
  world.step([press({ buttons: Button.jump })])
  assert.ok(r.vx < -4, 'away from the wall ' + r.vx)
  assert.ok(r.vy > 5)
  assert.ok(r.vz < -4.8, 'speed along the wall stays')
  world.step([press()])
  Object.assign(r, { x: 19.5, vx: 3 })
  world.step([press({ buttons: Button.jump })])
  assert.ok(r.vx > 0 || Math.abs(r.vx) < 1, 'second kick on the same wall is refused')
})

test('two facing walls can be climbed three kicks high', () => {
  const world = start()
  const r = put(world, 0, 18.5, 0, -37)
  let kicks = 0, held = 0, top = 0
  for (let i = 0; i < 300; i++) {
    const toggle = i % 12 < 6 ? Button.jump : 0
    held = toggle
    // Drift towards whichever wall is next.
    world.step([press({ buttons: held, right: kicks % 2 ? -1 : 1 })])
    kicks += world.events.filter(e => e.type === 'kick').length
    top = Math.max(top, r.y)
    if (kicks && world.events.some(e => e.type === 'land' && e.slot === 0)) break
  }
  assert.equal(kicks, 3)
  assert.ok(top > 2.2, 'height ' + top)
})

test('kerbs and stairs are walked, a crate needs a jump, a ledge just missed is taken', () => {
  const world = start()
  const r = put(world, 0, -8, 0, -10)
  for (let i = 0; i < 100; i++) world.step([press({ forward: 1 })])
  assert.ok(r.z < -15.9, 'over the kerb ' + r.z)
  put(world, 0, 42, 0, 8, { yaw: 0 })
  let slowest = 99
  for (let i = 0; i < 120; i++) { world.step([press({ forward: 1, yaw: degrees(180) })]); if (i > 30) slowest = Math.min(slowest, flat(r)) }
  near(r.y, 1.08, 0.02, 'top of the stairs')
  assert.ok(slowest > 6.5, 'stairs do not stop a runner ' + slowest)
  put(world, 0, -18, 0, -10)
  for (let i = 0; i < 90; i++) world.step([press({ forward: 1 })])
  assert.ok(r.z > -15.7, 'crate stops a walk')
  put(world, 0, -28, 0, -12)
  for (let i = 0; i < 120; i++) world.step([press({ forward: 1, buttons: i > 10 && i < 40 ? Button.jump : 0 })])
  assert.ok(r.y > 1.55 || r.z < -20, `ledge of 1.6 m taken with a jump, y ${r.y} z ${r.z}`)
})

test('a ramp is climbed at full speed and a jump on it goes higher', () => {
  const world = start()
  const r = put(world, 0, 0, 0, 14)
  let top = 0
  for (let i = 0; i < 260; i++) { world.step([press({ forward: 1, yaw: degrees(180) })]); top = Math.max(top, r.y) }
  near(r.y, 4, 0.3, 'on the deck')
  assert.ok(top < 4.4, 'running does not launch from the crest ' + top)
  put(world, 0, 0, 0, 14)
  top = 0
  for (let i = 0; i < 260; i++) { world.step([press({ forward: 1, yaw: degrees(180), buttons: r.z > 26 && r.z < 27.5 ? Button.jump : 0 })]); top = Math.max(top, r.y) }
  assert.ok(top > 5, 'jump near the crest ' + top)
})

test('ramming the floor gives a high jump, ramming a wall turns speed around', () => {
  const world = start()
  const r = put(world, 0, 5, 0, 5)
  let top = 0
  for (let i = 0; i < 200; i++) {
    world.step([press({ pitch: pitchDegrees(-85), buttons: i === 0 ? Button.jump : i === 3 ? Button.ram : 0 })])
    top = Math.max(top, r.y)
  }
  assert.ok(top > 3.8 && top < 5.6, 'ram jump height ' + top)
  const w = start()
  const q = put(w, 0, 18.5, 0, 0, { vx: 8 })
  w.step([press({ yaw: degrees(-90), buttons: Button.ram })])
  assert.ok(q.vx < 2, 'pushed off the wall ' + q.vx)
})

test('a lift carries whoever stands on it', () => {
  const world = start()
  const r = put(world, 0, 0.5, 0.01, 50.5)
  for (let i = 0; i < 120; i++) { world.rules.state.lift = i / 60; world.step([press()]) }
  near(r.y, world.rules.state.lift, 0.03, 'height on the lift')
  assert.equal(r.grounded, true)
})

// Found by a bot that hung on Sluice for 48 seconds.
test('nobody hangs in the air beside a sill that shares its front with a pier', () => {
  const b = new LevelBuilder()
  b.box([-60, 4.1, 0], [0, 4.5, 40], { name: 'floor' })
  b.box([-32, 3.4, 12.5], [-31, 9.1, 13.2], { name: 'pier' })
  b.box([-34.5, 3.4, 12.5], [-32, 5.3, 13.2], { name: 'sill' })
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([-10, 4.5, 30], 0)
  b.spawn([-20, 4.5, 30], 0)
  const map = { id: 'sill', teams: 0, level: b.finish(-20), rules: plainRules }
  for (let x = -32.45; x < -31.95; x += 0.05) for (const turn of [0, 7, -7, 17]) for (const y of [5.6, 6.1]) {
    const world = start([-1, -1], map), r = put(world, 0, x, y, 14.3, { grounded: false, jumped: true, airborne: 70 })
    for (let i = 0; i < 200 && !r.grounded; i++) world.step([press({ forward: 1, yaw: degrees(turn) }), press()])
    assert.ok(r.grounded, `hangs at ${r.x}, ${r.y}, ${r.z} with view ${turn}`)
  }
})

test('a jump takes a ledge of up to 1.7 m, also by somebody who already leans on the wall', () => {
  for (const high of [1.3, 1.5, 1.7]) {
    const b = new LevelBuilder()
    b.box([-20, -1, -20], [20, 0, 20])
    b.box([-3, 0, -6], [3, high, 0])
    b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
    b.spawn([0, 0, 9], 0)
    const w = start([-1], { id: 'crate', teams: 0, level: b.finish(-30), rules: plainRules })
    for (const far of [0.41, 0.6, 1]) {
      const r = put(w, 0, 0, 0, far)
      for (let i = 0; i < 120; i++) w.step([press({ forward: 1, buttons: i >= 20 && i < 26 ? Button.jump : 0 })])
      near(r.y, high, 0.05, `the feet after a jump at ${high} m from ${far} m away`)
    }
  }
})

test('a runner keeps their speed on the way down across the seams between the slopes of a bowl', () => {
  const b = new LevelBuilder()
  const ring = (i: number, r: number, y: number): Point => [Math.cos(i * Math.PI / 8) * r, y, Math.sin(i * Math.PI / 8) * r]
  b.box([-20, -3, -20], [20, -2, 20])
  for (let i = 0; i < 16; i++) b.hull([i, i + 1].flatMap(n => [ring(n, 5, -2), ring(n, 9, 0), ring(n, 9, -2.5), ring(n, 5, -2.5)]))
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([0, -2, 0], 0)
  const w = start([-1], { id: 'bowl', teams: 0, level: b.finish(-20), rules: plainRules })
  for (let place = 0; place < 360; place += 7) for (const across of [-50, -30, 30, 50]) {
    // From the rim down, not straight to the middle.
    const at = place * Math.PI / 180, yaw = 90 - place + across, h = yaw * Math.PI / 180
    const r = put(w, 0, Math.cos(at) * 8.4, -0.2, Math.sin(at) * 8.4, { vx: -Math.sin(h) * 8, vz: -Math.cos(h) * 8 })
    let before = 0, feet = 0
    for (let i = 0; i < 60; i++) {
      w.step([press({ forward: 1, yaw: degrees(yaw) })])
      feet = r.grounded ? feet + 1 : 0
      const now = flat(r), out = Math.hypot(r.x, r.z)
      if (feet > 6 && out < 8.5 && out > 5.6) assert.ok(now > before * 0.75, `from ${before.toFixed(1)} to ${now.toFixed(1)} m/s in one step at ${r.x}, ${r.y}, ${r.z}`)
      before = now
    }
  }
})

test('water slows, floats and lets a runner out at the edge', () => {
  const world = start()
  const r = put(world, 0, 35, 1, -25)
  for (let i = 0; i < 240; i++) world.step([press({ buttons: Button.jump })])
  assert.ok(r.y > 1.2 && r.y < 3.2, 'swims near the surface ' + r.y)
  assert.ok(r.water >= 1)
})

test('feet that drop off a kerb tell it, so the picture can follow gently', () => {
  const world = start(), r = put(world, 0, -8, 0.4, -18), drops: number[] = []
  for (let i = 0; i < 60; i++) {
    world.step([press({ forward: 1, yaw: degrees(180) })])
    for (const e of world.events) if (e.type === 'step') drops.push(e.rise)
  }
  assert.ok(r.y < 0.02)
  assert.equal(drops.length, 1)
  near(drops[0], -0.4, 0.02, 'height of the drop')
})

test('under a ceiling that comes down a runner ducks, stands up again as soon as there is room, and is crushed only when a duck is not enough', () => {
  const world = start(), { state } = world.rules, r = put(world, 0, 0, 0, 50), other = put(world, 1, 10, 0, 50), eyes: number[] = [], key: number[] = []
  let changes = 0
  /** The second runner stands in the open and ducks with the key in the same steps. */
  const under = (height: number) => {
    const before = r.low
    state.lift = height + 0.25
    world.step([press(), press({ buttons: height < 1.8 ? Button.slide : 0 })])
    if (r.low !== before) changes++
    eyes.push(r.eye); key.push(other.eye)
  }
  for (let height = 1.99; height > 1.1; height -= 0.02) under(height)
  assert.ok(r.alive && r.low, 'ducks')
  near(Math.hypot(r.x, r.z - 50), 0, 0.01, 'stays where it is')
  for (let height = 1.11; height < 2; height += 0.02) under(height)
  for (let i = 0; i < 40; i++) under(2)
  assert.ok(!r.low, 'stands without a key')
  assert.equal(changes, 2)
  assert.equal(r.eye, body.eye)
  assert.deepEqual(eyes, key, 'the eye goes down and up as with the key')
  for (let height = 1.99; height > 0.8; height -= 0.02) under(height)
  assert.ok(!r.alive)
})

test('standing still and stepping agree on whether a turned part holds a runner, also at its far corner', () => {
  // When they do not, the way out sees a free runner, the step sees a stuck one, and nobody moves until the part turns again.
  const b = new LevelBuilder(), random = createRandom(5), t = createTrace(), h = body.tall / 2
  b.mover('door', () => b.box([-2.5, 0, -0.1], [2.5, 3, 0.1]))
  b.spawn([0, 0, 9], 0)
  const space = new Space(b.finish(-20)), [pose] = space.machine.poses
  let inside = 0
  for (let i = 0; i < 20000; i++) {
    pose.yaw = random() * Math.PI * 2
    // Around the end of the door.
    const x = Math.cos(pose.yaw) * 2.5 + random() * 1.4 - 0.7, z = -Math.sin(pose.yaw) * 2.5 + random() * 1.4 - 0.7
    const held = (dx: number, dz: number) => space.sweep(t, x, h, z, x + dx, h, z + dz, body.half, h, body.half, Blocks.runners).inside
    const still = held(0, 0)
    if (still) inside++
    for (const [dx, dz] of [[0.07, 0], [-0.07, 0], [0, 0.07], [0, -0.07]]) assert.equal(held(dx, dz), still, `at ${x}, ${z}, turned ${pose.yaw}`)
  }
  assert.ok(inside > 2000)
})

test('ten thousand random steps never leave a runner inside the level', () => {
  const random = createRandom(99)
  const world = start([-1, -1, -1, -1])
  const commands = world.runners.map(() => press())
  let worst = 0
  for (let i = 0; i < 10000; i++) {
    for (const [slot, c] of commands.entries()) {
      if (random() < 0.05) Object.assign(c, { forward: Math.floor(random() * 3) - 1, right: Math.floor(random() * 3) - 1, buttons: Math.floor(random() * 64) & ~Button.fire, tool: Math.floor(random() * 6) - 1 })
      c.yaw = degrees(c.yaw / 2912.7 + (random() - 0.5) * 20); c.pitch = pitchDegrees((random() - 0.5) * 170); c.seq = i; c.view = world.tick
      if (i % 2000 === 0) put(world, slot, random() * 60 - 30, 9, random() * 60 - 30)
    }
    world.step(commands)
    for (const r of world.runners) {
      if (!r.alive) continue
      if (!fits(world.space, r, r.x, r.y, r.z, false))  worst++
      assert.ok(Number.isFinite(r.x + r.y + r.z + r.vx + r.vy + r.vz))
      assert.ok(flat(r) < 45, 'speed ' + flat(r))
    }
  }
  assert.equal(worst, 0)
  assert.equal(course.level.solids.length > 10, true)
})
