import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMotion, type Motion, type Sense } from '../../src/client/firstperson/motion.ts'
import { follow, spring, swing } from '../../src/client/firstperson/springs.ts'
import { feel, tools } from '../../src/client/firstperson/tuning.ts'
import { tools as rules, TICK } from '../../src/sim/tuning.ts'

const still = (more: Partial<Sense> = {}): Sense => ({ dt: 1 / 120, yaw: 0, pitch: 0, side: 0, up: 0, ahead: 0, grounded: true, sliding: false, tool: 0, left: 0, zoom: 1, lively: true, ...more })
/** Runs for a time at a frame rate. `change` may set the senses for the time of each frame. */
function run(motion: Motion, seconds: number, rate: number, sense: Sense, change?: (time: number, sense: Sense) => void) {
  sense.dt = 1 / rate
  for (let i = 1; i <= Math.round(seconds * rate); i++) { change?.(i / rate, sense); motion.update(sense) }
}
function ready(tool = 0, sense = still({ tool })) {
  const motion = createMotion()
  motion.spawn(tool)
  run(motion, 1, 120, sense)
  return motion
}
const near = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} and ${b}`)

test('Springs give the same at 30 and at 480 pictures per second', () => {
  const end = (rate: number) => {
    const a = spring(), b = spring()
    b.v = 4
    for (let i = 0; i < rate / 2; i++) { follow(a, i / rate, (i + 1) / rate, 17, 1 / rate); swing(b, 0.3, 11, 0.2, 1 / rate) }
    return [a.x, a.v, b.x, b.v]
  }
  const slow = end(30), fast = end(480)
  slow.forEach((v, i) => near(v, fast[i]!, 1e-9, 'spring ' + i))
})

test('A run with a turn, a landing and shots looks the same at every frame rate', () => {
  const end = (rate: number) => {
    const motion = ready(1), sense = still({ tool: 1, ahead: 8, side: 2 })
    run(motion, 0.5, rate, sense, (time, s) => { s.yaw = time * 3; s.pitch = time * 0.4 })
    motion.land(9); motion.fire(false); motion.kick(1)
    run(motion, 0.1, rate, sense, (time, s) => { s.yaw = 1.5 + time * 3 })
    return motion.pose
  }
  const fast = end(480)
  for (const rate of [30, 60, 144]) {
    const pose = end(rate)
    for (const key of ['x', 'y', 'z'] as const) near(pose[key], fast[key], 0.0012, `${key} at ${rate}`)
    for (const key of ['pitch', 'yaw', 'roll'] as const) near(pose[key], fast[key], 0.006, `${key} at ${rate}`)
  }
})

test('A shot moves the tool most within 50 ms and never moves the aim', () => {
  tools.forEach((tool, slot) => {
    const motion = ready(slot), sense = still({ tool: slot, yaw: 0.7, pitch: -0.2 }), rest = motion.pose.z
    run(motion, 0.5, 240, sense)
    motion.fire(false)
    let most = 0, when = 0
    for (let i = 1; i <= 96; i++) { sense.dt = 1 / 240; motion.update(sense); if (motion.pose.z - rest > most) { most = motion.pose.z - rest; when = i / 240 } }
    assert.ok(when <= 0.05, `${slot} is furthest back after ${when} s`)
    assert.ok(most >= tool.fire.back * 0.9, `${slot} moves ${most}`)
    assert.equal(sense.yaw, 0.7)
    assert.equal(sense.pitch, -0.2)
  })
})

test('A burst pushes the tool back and lets it come home afterwards, without a jump', () => {
  const motion = ready(0), sense = still({ dt: 1 / 240 }), wait = Math.round(rules.riveter.wait / TICK * 240)
  let last = motion.pose.z, step = 0
  for (let i = 0; i < 240; i++) { if (i % wait === 0) motion.fire(false); motion.update(sense); if (i % wait) step = Math.max(step, Math.abs(motion.pose.z - last)); last = motion.pose.z }
  run(motion, 0.05, 240, sense)
  assert.ok(motion.pose.z > 0.002, `${motion.pose.z} m back after a burst`)
  run(motion, 0.6, 240, sense)
  assert.ok(Math.abs(motion.pose.z) < 0.0006, `${motion.pose.z} m away from its rest`)
  assert.ok(step < 0.008, `moves ${step} m in one picture`)
})

test('The hands feel the parts that arrive inside a tool', () => {
  for (const [slot, beat] of [[1, 0], [3, -1], [4, -1]] as const) {
    const { beats, lock, wait } = tools[slot]!.fire
    const motion = ready(slot), sense = still({ tool: slot }), from = beats!.at(beat)!.at * wait! / lock! - 0.03
    motion.fire(false)
    run(motion, from, 120, sense)
    const before = { ...motion.pose }
    let most = 0
    run(motion, 0.12, 120, sense, () => { most = Math.max(most, Math.abs(motion.pose.z - before.z)) })
    assert.ok(most > 0.003, `${slot} moves only ${most} m`)
  }
})

test('A new shot cuts off the work of the last one', () => {
  const motion = ready(3), sense = still({ tool: 3 })
  motion.fire(false)
  run(motion, 0.9, 120, sense)
  sense.tool = 0
  run(motion, 0.6, 120, sense)
  assert.ok(Math.abs(motion.pose.z) < 0.001, 'the weight of the Piledriver is not felt with the Riveter in the hands')
})

test('The tool trails behind a fast turn, comes back when it ends, and lies still while somebody aims', () => {
  const motion = ready(), sense = still(), deg = Math.PI / 180
  run(motion, 0.3, 120, sense, (time, s) => { s.yaw = time * 600 * deg })
  const far = Math.abs(motion.pose.yaw)
  assert.ok(far > 2 * deg, `${far / deg} degrees behind`)
  run(motion, 0.15, 120, sense)
  assert.ok(Math.abs(motion.pose.yaw) < far * 0.35, 'it is on its way back after 0.15 s')
  run(motion, 1, 120, sense)
  const from = sense.yaw
  run(motion, 0.5, 120, sense, (time, s) => { s.yaw = from + time * 6 * deg })
  assert.ok(Math.abs(motion.pose.yaw) < 0.15 * deg, `${motion.pose.yaw / deg} degrees during careful aim`)
})

test('The next tool comes to rest when the simulation lets it fire, not before and not after', () => {
  const swap = rules.swap / TICK
  for (const rate of [60, 144, 240]) for (let slot = 0; slot < tools.length; slot++) {
    const from = slot ? 0 : 3, motion = ready(from), sense = still({ tool: slot })
    let rests = 0, last = 1
    run(motion, 0.4, rate, sense, time => {
      if (time <= feel.change.down * 0.6 + 1 / rate) assert.equal(motion.shown, from, 'the old one goes down first')
      // More than 2 mm from its place.
      if (motion.away * Math.abs(feel.change.y) > 0.002) rests = time
      if (motion.shown === slot) { assert.ok(motion.away <= last); last = motion.away }
    })
    assert.equal(motion.shown, slot)
    assert.equal(motion.away, 0)
    assert.ok(Math.abs(rests - swap) <= 0.03, `${slot} rests after ${rests} s at ${rate}`)
  }
})

test('A slow tool that comes back early goes on with its work and is done when it can fire', () => {
  const swap = rules.swap / TICK
  for (const [slot, alt] of [[1, false], [1, true], [3, false], [4, false]] as const) for (const rate of [60, 240]) {
    const shot = alt ? tools[slot]!.alt : tools[slot]!.fire, { lock, wait } = shot, motion = ready(slot), sense = still({ tool: slot, left: wait! })
    let raised = motion.raised, begun = 0
    motion.fire(alt)
    // Away as soon as the rules allow it, back after one shot of the Riveter.
    run(motion, wait!, rate, sense, time => {
      sense.tool = time > 0.35 && time <= 0.35 + swap + 0.01 ? 0 : slot
      sense.left = sense.tool === slot ? wait! - time : 0
      if (motion.raised !== raised) { raised = motion.raised; if (motion.shown === slot) begun = time - 1 / rate }
    })
    assert.equal(motion.shown, slot)
    const { clip, at, rate: pace } = motion.work, draw = 0.35 + 2 * swap
    if (wait! - (0.35 + swap + 0.01 + feel.change.down) <= feel.change.up) assert.equal(clip, 'raise')
    else {
      assert.equal(clip, alt ? 'alt' : 'fire')
      assert.ok(Math.abs(begun + (lock! - at) / pace - wait!) < 0.01 + 1 / rate, `${slot} catches after ${begun + (lock! - at) / pace} of ${wait} s`)
    }
    assert.ok(draw < wait!)
  }
})

test('A slow tool that comes back rested is drawn like any other', () => {
  const motion = ready(3), sense = still({ tool: 3, left: 1.15 })
  motion.fire(false)
  run(motion, 0.4, 240, sense)
  sense.tool = 0; sense.left = 0
  run(motion, 1, 240, sense)
  sense.tool = 3
  run(motion, 0.3, 240, sense)
  assert.equal(motion.work.clip, 'raise')
})

test('Going back to the first tool half way does not jump', () => {
  const motion = ready(0), sense = still({ tool: 3 })
  run(motion, 0.05, 240, sense)
  const before = motion.away
  sense.tool = 0
  let last = before
  for (let i = 0; i < 60; i++) { motion.update(sense); assert.ok(motion.away <= last + 1e-9); assert.ok(last - motion.away < 0.12); last = motion.away }
  assert.equal(motion.shown, 0)
  assert.equal(motion.away, 0)
})

test('The fist is out within 50 ms and the hand is back long before the next Ram', () => {
  const motion = ready(), sense = still()
  motion.startRam()
  run(motion, 0.05, 240, sense)
  assert.equal(motion.ram, 1)
  run(motion, 0.45, 240, sense)
  assert.equal(motion.ram, 0)
})

test('A calm picture keeps the tool still through turns, steps and landings', () => {
  const motion = ready(0, still({ lively: false })), sense = still({ lively: false, ahead: 9 })
  motion.land(14); motion.kick(1)
  run(motion, 0.4, 120, sense, (time, s) => { s.yaw = time * 5; s.sliding = time > 0.2 })
  for (const value of Object.values(motion.pose)) near(value, 0, 1e-9, 'pose')
})

test('The wildest moves stay small', () => {
  const motion = ready(3), sense = still({ tool: 3 })
  let shift = 0, tilt = 0
  run(motion, 6, 120, sense, (time, s) => {
    s.yaw += Math.sin(time * 9) * 0.25; s.pitch = Math.sin(time * 7) * 1.4
    s.ahead = Math.cos(time * 3) * 18; s.side = Math.sin(time * 3) * 18; s.up = Math.sin(time * 5) * 20
    s.grounded = Math.sin(time * 5) > 0; s.sliding = time % 2 > 1.5
    if (Math.abs(time % 0.8) < 1 / 240) motion.fire(false)
    if (Math.abs(time % 1.3) < 1 / 240) motion.land(20)
    shift = Math.max(shift, Math.hypot(motion.pose.x, motion.pose.y)); tilt = Math.max(tilt, Math.abs(motion.pose.yaw))
  })
  assert.ok(shift < 0.075, `moves ${shift} m across the picture`)
  assert.ok(tilt < 0.08, `turns ${tilt} rad aside`)
})
