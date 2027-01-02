// Hips, back and head have their place from the body that shots hit. Nothing that is done for the feet moves them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sim as counterweight } from '../../maps/counterweight/sim.ts'
import { sim as heliostat } from '../../maps/heliostat/sim.ts'
import { scenes, sim as sluice } from '../../maps/sluice/sim.ts'
import { spin } from '../../src/render/runner/pose.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { helmetAt, meetRunner } from '../../src/sim/shapes.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { Button, type Command, type Runner } from '../../src/sim/types.ts'
import { World } from '../../src/sim/world.ts'
import { course, degrees, pitchDegrees, press, put } from '../sim/yard.ts'
import { anatomyOf, load } from './load.ts'
import { feel, watch, type Step } from './watch.ts'

const anatomy = anatomyOf((await load('runner')).source), { head, foot } = anatomy
const maps = [course, sluice, heliostat, counterweight]
const open = (map: typeof course, seed = 3) => new World(map, { teams: map.teams ? [0, 1] : [-1, -1], settings: {}, random: createRandom(seed), countdown: 0 })

/** The middle of the drawn helmet, 77 mm over the joint of the head, as if the runner stood at the middle and looked along -z. */
function drawn(rig: { at: Float64Array; turn: Float64Array }) {
  const out = new Float64Array(3)
  spin(out, 0, rig.turn, head * 4, 0, 0.077, 0, rig.at[head * 3]!, rig.at[head * 3 + 1]!, rig.at[head * 3 + 2]!)
  return out
}
const met = { t: 2, head: false }
/** Whether a shot along (dx, dy, dz) at a place of `who` counts as the head. */
const isHead = (who: Runner, x: number, y: number, z: number, dx: number, dy: number, dz: number) => meetRunner(x - dx * 6, y - dy * 6, z - dz * 6, dx * 12, dy * 12, dz * 12, who, 0, met) && met.head

/** Runs, jumps, slides, goes low, dives and turns by chance. Every four seconds it goes on somewhere else, often in or over water. */
function wander(map: typeof course, seed: number, steps: number) {
  const random = createRandom(seed), world = open(map, seed), trace = createTrace(), track: Step[] = [], { water } = map.level
  world.step([])
  const r = world.runners[0]!
  const place = () => {
    world.spawn(r)
    if (water.length && random() < 0.5) for (let n = 0; n < 30; n++) {
      const { min, max } = water[Math.floor(random() * water.length)]!, [x, y, z] = [0, 1, 2].map(i => min[i]! + random() * (max[i]! - min[i]! + (i === 1 ? 2 : 0))) as [number, number, number]
      if (!world.space.sweep(trace, x, y + 0.9, z, x, y + 0.9, z, 0.4, 0.9, 0.4, Blocks.runners).inside) { put(world, 0, x, y, z); return }
    }
  }
  place()
  let left = 0, keys: Partial<Command> = {}, every = 0, yaw = random() * 360, turn = 0, spin = 0, spins = 0, pitch = 0, look = 0
  for (let i = 0; i < steps; i++) {
    if (left-- <= 0) {
      left = 10 + random() * 70; every = random() < 0.35 ? 8 + Math.floor(random() * 50) : 0
      turn = random() < 0.4 ? (random() - 0.5) * 3 : 0
      if (random() < 0.3) { spins = random() * 24; spin = (random() - 0.5) * 12 }
      look = (random() + random() - 1) * 70
      keys = { forward: random() < 0.75 ? 1 : random() < 0.5 ? -1 : 0, right: random() < 0.3 ? random() < 0.5 ? 1 : -1 : 0, buttons: random() < 0.4 ? Button.slide : 0 }
    }
    yaw += spins-- > 0 ? spin : turn; pitch += Math.max(-3, Math.min(3, look - pitch))
    world.step([press({ ...keys, yaw: degrees(yaw), pitch: pitchDegrees(pitch), buttons: keys.buttons! | (every && i % every < 4 ? Button.jump : 0) })])
    track.push(r.alive ? { ...r, events: world.events.filter(e => e.slot === 0) } : null)
    if (!r.alive || i % 480 === 479) { place(); track.push(null) }
  }
  return { track, space: world.space }
}

/** The drawn helmet is never further from the one that is hit, in cm, and at least so many of a hundred shots at it count as the head. Shots that meet the body before the helmet do not count. */
const OFF = 17, HEADS = 98
/** The most that an ankle may move from one picture to the next at 144 a second, in cm. So far it went when the body was still raised and lowered for the feet. */
const STEP: Record<string, number> = {
  'coming into view': 14.8, 'in the air': 87, 'low in the air': 74.1, 'low on a slope': 97.7, low: 104.4, 'on the way on a slope': 30.2, 'on the way': 42.6,
  'sliding on a slope': 42.7, sliding: 100.9, 'standing on a slope': 17.5, standing: 47.3, 'swimming low': 18.6, swimming: 82,
}

test('whatever the floor does to the feet, the helmet is drawn where shots look for it', () => {
  const all = new Map<string, { off: number; heads: number; shots: number; steps: number[] }>()
  for (const [n, map] of maps.entries()) for (let life = 0; life < 8; life++) {
    const { track, space } = wander(map, 100 * n + life + 1, 1900), ground = feel(space), floor = { y: 0, nx: 0, ny: 1, nz: 0 }
    for (const fps of [20, 60, 144]) {
      const random = createRandom(life + fps), gone = Array.from({ length: 64 }, () => random() < 0.12)
      let was: number[] | undefined
      watch(anatomy, track, space, fps, ({ rig, who, time, shown }) => {
        const low = who.eye < 1.2, speed = Math.hypot(who.vx, who.vz), slope = who.grounded && ground(who.x, who.y, who.z, floor) && floor.ny < 0.99 ? ' on a slope' : ''
        const kind = shown < 4 ? 'coming into view' : who.water >= 2 && !who.grounded ? low ? 'swimming low' : 'swimming' : who.sliding ? 'sliding' + slope : !who.grounded ? low ? 'low in the air' : 'in the air' : (low ? 'low' : speed > 0.5 ? 'on the way' : 'standing') + slope
        const one = all.get(kind) ?? { off: 0, heads: 0, shots: 0, steps: [] }
        all.set(kind, one)
        const body = { ...who, x: 0, y: 0, z: 0, yaw: 0 }, [x, y, z] = drawn(rig) as unknown as [number, number, number], place = helmetAt(body, { x: 0, y: 0, z: 0 })
        one.off = Math.max(one.off, Math.hypot(x - place.x, y - place.y, z - place.z) * 100)
        for (let d = 0; d < 8; d++) {
          const way = d * Math.PI / 4 + 0.2, down = [0, 0.25, -0.2, 0.1][d % 4]!, dx = Math.cos(way) * Math.cos(down), dy = Math.sin(down), dz = Math.sin(way) * Math.cos(down)
          if (!isHead(body, place.x, place.y, place.z, dx, dy, dz)) continue
          one.shots++
          if (isHead(body, x, y, z, dx, dy, dz)) one.heads++
        }
        const c = Math.cos(who.yaw * ANGLE), s = Math.sin(who.yaw * ANGLE), now = foot.flatMap(b => [rig.at[b * 3]! * c + rig.at[b * 3 + 2]! * s, rig.at[b * 3 + 1]!, rig.at[b * 3 + 2]! * c - rig.at[b * 3]! * s])
        if (was && shown > 2 && fps === 144) one.steps.push(Math.max(...[0, 3].map(i => Math.hypot(now[i]! - was![i]!, now[i + 1]! - was![i + 1]!, now[i + 2]! - was![i + 2]!))) * 100)
        was = now
        // The steps go by the clock, so that every rig is compared in the same moment of a step.
        Object.assign(rig, { phase: time * 0.0137 % 1 })
      }, step => gone[Math.floor(step / 45) % 64]!)
    }
  }
  assert.deepEqual([...all.keys()].sort(), Object.keys(STEP).sort())
  for (const [kind, { off, heads, shots, steps }] of [...all].sort()) {
    const share = 100 * heads / shots, step = Math.max(...steps)
    console.log(kind.padEnd(24), `${shots} shots, ${share.toFixed(1)} of 100 are heads, the helmet at most ${off.toFixed(1)} cm off, an ankle moves ${step.toFixed(1)} cm at most`)
    assert.ok(off < OFF && share > HEADS && step <= STEP[kind]!, kind)
  }
})

/** Plays keys on Sluice and gives every picture at 60 a second with a shot from a fixed place at the drawn helmet. */
function shots(from: [number, number, number], start: [number, number, number], steps: number, keys: (i: number) => Partial<Command>, balance = 0) {
  const world = open(sluice)
  Object.assign(world.rules.state, { balance })
  world.step([])
  const r = put(world, 0, ...start), track: Step[] = [], out: { step: number; off: number; head: boolean }[] = []
  for (let i = 0; i < steps; i++) { world.step([press(keys(i))]); track.push({ ...r, events: world.events.filter(e => e.slot === 0) }) }
  watch(anatomy, track, world.space, 60, ({ rig, who, time }) => {
    const [x, y, z] = drawn(rig) as unknown as [number, number, number], s = Math.sin(who.yaw * ANGLE), c = Math.cos(who.yaw * ANGLE), place = helmetAt(who, { x: 0, y: 0, z: 0 })
    const X = who.x + x * c + z * s, Y = who.y + y, Z = who.z + z * c - x * s, far = Math.hypot(X - from[0], Y - from[1], Z - from[2]) / 6
    out.push({ step: time, off: Math.hypot(X - place.x, Y - place.y, Z - place.z), head: isHead(who, X, Y, Z, (X - from[0]) / far / 6, (Y - from[1]) / far / 6, (Z - from[2]) / far / 6) })
  })
  return out
}

test('whoever slides down a dry ramp after a swim is hit in the head where others see it', () => {
  const some = shots([-36, 1.62, -23.25], [-25, -3.3, -23.25], 420, i => ({ forward: i < 230 || i >= 254 ? 1 : 0, yaw: degrees(i < 238 ? 90 : -90), buttons: i >= 296 ? Button.slide : 0 })).filter(p => p.step >= 320 && p.step <= 384)
  assert.equal(some.length, 33)
  for (const { step, off, head } of some) assert.ok(head && off < 0.02, `step ${step}: ${(off * 100).toFixed(1)} cm, ${head}`)
})

test('whoever ends a slide at the steps of a chamber keeps the helmet in its place', () => {
  const some = shots([-22, -2.48, -5], [-26.7, -4.098, 1], 110, i => ({ forward: 1, buttons: i >= 25 ? Button.slide : 0 }), scenes[2]!.state.balance).filter(p => p.step >= 80)
  for (const { step, off, head } of some) assert.ok(head && off < 0.09, `step ${step}: ${(off * 100).toFixed(1)} cm, ${head}`)
})
