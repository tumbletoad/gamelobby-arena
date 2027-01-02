// Nothing done for the feet moves the helmet. Hips and chest follow the floor only in a slide. And no knee goes into it.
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
import { anatomyOf, bend, load, type Shape } from './load.ts'
import { feel, watch, type Step } from './watch.ts'

const { source, shapes } = await load('runner'), anatomy = anatomyOf(source), { head, foot, pelvis, spine1, spine2, chest, neck } = anatomy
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
/** The most that an ankle moved from one picture to the next at 144 a second, in cm, in the same plays when the body was still raised and lowered for the feet. A centimetre more is no difference. */
const STEP: Record<string, number> = {
  'coming into view': 22.7, 'in the air': 54.3, 'low in the air': 53, 'low on a slope': 94.5, low: 109.7, 'on the way on a slope': 37.1, 'on the way': 70.4,
  'sliding on a slope': 53.2, sliding: 101.7, 'standing on a slope': 25.8, standing: 49.8, 'swimming low': 46.5, swimming: 88.4,
}

test('whatever the floor does to the feet, the helmet is drawn where shots look for it', () => {
  const all = new Map<string, { off: number; heads: number; shots: number; steps: number[] }>()
  for (const [n, map] of maps.entries()) for (let life = 0; life < 16; life++) {
    const { track, space } = wander(map, 100 * n + life + 1, 1900), ground = feel(space), floor = { y: 0, nx: 0, ny: 1, nz: 0 }
    for (const fps of [20, 60, 144]) {
      const random = createRandom(life + fps), gone = Array.from({ length: 64 }, () => random() < 0.12)
      let was: number[] | undefined
      watch(anatomy, track, space, fps, ({ rig, who, shown }) => {
        const low = who.eye < 1.2, speed = Math.hypot(who.vx, who.vz), slope = who.grounded && ground(who.x, who.y, who.z, floor) && floor.ny < 0.99 ? ' on a slope' : ''
        // A jump, a kick or a landing in the first pictures is one like any other.
        const kind = shown < 4 && !(who as NonNullable<Step>).events?.some(e => e.type === 'jump' || e.type === 'kick' || e.type === 'land') ? 'coming into view' : who.water >= 2 && !who.grounded ? low ? 'swimming low' : 'swimming' : who.sliding ? 'sliding' + slope : !who.grounded ? low ? 'low in the air' : 'in the air' : (low ? 'low' : speed > 0.5 ? 'on the way' : 'standing') + slope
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
        if (was && shown > 1 && fps === 144) one.steps.push(Math.max(...[0, 3].map(i => Math.hypot(now[i]! - was![i]!, now[i + 1]! - was![i + 1]!, now[i + 2]! - was![i + 2]!))) * 100)
        was = now
      }, (time, rig) => {
        // The steps go by the clock, so that every rig is compared in the same moment of a step.
        Object.assign(rig, { phase: time * 0.0137 % 1 })
        return gone[Math.floor(time / 45) % 64]!
      })
    }
  }
  assert.deepEqual([...all.keys()].sort(), Object.keys(STEP).sort())
  for (const [kind, { off, heads, shots, steps }] of [...all].sort()) {
    const share = 100 * heads / shots, step = Math.max(...steps)
    console.log(kind.padEnd(24), `${shots} shots, ${share.toFixed(1)} of 100 are heads, the helmet at most ${off.toFixed(1)} cm off, an ankle moves ${step.toFixed(1)} cm at most`)
    assert.ok(off < OFF && share > HEADS && step < STEP[kind]! + 1, kind)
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

test('whoever lands into a slide and looks up is hit in the head from the side in every picture', () => {
  for (const look of [60, 30, 0]) for (const high of [0.7, 1.2, 3]) for (const speed of [7.3, 12]) for (let wait = 0; wait < 4; wait++) {
    const world = open(course), track: Step[] = []
    world.step([])
    const r = put(world, 0, 0, high, 20, { vz: -speed, grounded: false })
    for (let i = 0; i < wait; i++) track.push({ ...r })
    for (let i = 0; i < 130; i++) { world.step([press({ forward: 1, pitch: pitchDegrees(look), buttons: Button.slide })]); track.push({ ...r, events: world.events.filter(e => e.slot === 0) }) }
    const from = track.findIndex(s => s!.sliding)
    assert.ok(from > 0)
    for (const fps of [60, 144, 240]) watch(anatomy, track, world.space, fps, ({ rig, who, time }) => {
      if (time < from - 1 || time > from + 30) return
      const body = { ...who, x: 0, y: 0, z: 0, yaw: 0 }, [x, y, z] = drawn(rig) as unknown as [number, number, number]
      for (const side of [-1, 1]) assert.ok(isHead(body, x, y, z, side, 0, 0), `looks ${look} degrees up, from ${high} m, ${fps} pictures, step ${(time - from).toFixed(1)}`)
    })
  }
})

test('whoever slides down a dry ramp after a swim is hit in the head where others see it', () => {
  const some = shots([-36, 1.62, -23.25], [-25, -3.3, -23.25], 420, i => ({ forward: i < 230 || i >= 254 ? 1 : 0, yaw: degrees(i < 238 ? 90 : -90), buttons: i >= 296 ? Button.slide : 0 })).filter(p => p.step >= 320 && p.step <= 384)
  assert.equal(some.length, 33)
  for (const { step, off, head } of some) assert.ok(head && off < 0.02, `step ${step}: ${(off * 100).toFixed(1)} cm, ${head}`)
})

test('whoever ends a slide at the steps of a chamber keeps the helmet in its place', () => {
  const some = shots([-22, -2.48, -5], [-26.7, -4.098, 1], 110, i => ({ forward: 1, buttons: i >= 25 ? Button.slide : 0 }), scenes[2]!.state.balance).filter(p => p.step >= 80)
  for (const { step, off, head } of some) assert.ok(head && off < 0.09, `step ${step}: ${(off * 100).toFixed(1)} cm, ${head}`)
})

test('whoever comes into view on a ramp has their feet in place at once', () => {
  const world = open(heliostat, 6031), track: Step[] = []
  world.step([])
  const r = put(world, 0, -16.4, 0.004, -17.6)
  for (let i = 0; i < 110; i++) { world.step([press({ forward: 1, yaw: degrees(90) })]); track.push({ ...r }) }
  for (let back = 40; back < 90; back++) {
    let was: number[] | undefined, far = 0
    watch(anatomy, track, world.space, 144, ({ rig, shown }) => {
      const now = foot.flatMap(b => [...rig.at.subarray(b * 3, b * 3 + 3)])
      if (was && shown === 2) far = Math.max(...[0, 3].map(i => Math.hypot(now[i]! - was![i]!, now[i + 1]! - was![i + 1]!, now[i + 2]! - was![i + 2]!)))
      was = now
    }, time => time >= 31 && time < back)
    assert.ok(far < 0.05, `back at step ${back}: a foot moves ${(far * 100).toFixed(1)} cm`)
  }
})

test('the floor never moves the helmet, and hips and chest only in a slide', () => {
  const back = [pelvis, spine1, spine2, chest, neck], most = { helmet: 0, back: 0, slide: 0 }
  for (const [n, map] of maps.entries()) for (let life = 0; life < 4; life++) {
    const { track, space } = wander(map, 100 * n + life + 1, 1900)
    for (const fps of [20, 60, 144]) {
      // The same moments twice: with the floor under the feet, and with nothing to feel.
      const [felt, blind] = [feel(space), () => false].map(ground => {
        const all: { helmet: Float64Array; back: number[]; still: boolean }[] = []
        let slid = -Infinity
        watch(anatomy, track, space, fps, ({ rig, who, time }) => {
          if (who.sliding) slid = time
          // The pose of a slide takes up to 0.3 s to go.
          all.push({ helmet: drawn(rig), back: back.flatMap(b => [...rig.at.subarray(b * 3, b * 3 + 3), ...rig.turn.subarray(b * 4, b * 4 + 4)]), still: time - slid > 36 })
        }, () => false, ground)
        return all
      })
      assert.equal(felt!.length, blind!.length)
      for (const [i, a] of felt!.entries()) {
        const b = blind![i]!, moved = Math.max(...a.back.map((x, k) => Math.abs(x - b.back[k]!)))
        most.helmet = Math.max(most.helmet, Math.hypot(...a.helmet.map((x, k) => x - b.helmet[k]!)))
        if (a.still) most.back = Math.max(most.back, moved); else most.slide = Math.max(most.slide, moved)
      }
    }
  }
  console.log(`the floor moves the helmet by ${(most.helmet * 1000).toFixed(3)} mm, hips and chest by ${(most.back * 1000).toFixed(3)}, and in a slide by ${(most.slide * 1000).toFixed(0)} thousandths of a metre or of a turn`)
  assert.ok(most.helmet < 0.001 && most.back < 0.001)
  assert.ok(most.slide > 0.05, 'a slide lies along the slope')
})

test('no knee goes into a ramp, up, down and across, upright and low', () => {
  const { at, uv, joints, weights } = shapes.find(s => s.name === 'body_0')!, { names } = anatomy.bones, trace = createTrace(), skinned = new Float32Array(names.length * 16)
  const some = Array.from({ length: at.length / 3 }, (_, i) => i).filter(i => [0, 1, 2, 3].some(k => weights[i * 4 + k]! > 0.5 && /^knee/.test(names[joints[i * 4 + k]!]!)))
  const take = (from: ArrayLike<number>, n: number) => some.flatMap(i => Array.from({ length: n }, (_, k) => from[i * n + k]!))
  const knees: Shape = { name: 'knees', at: Float32Array.from(take(at, 3)), uv: Float32Array.from(take(uv, 2)), joints: Uint16Array.from(take(joints, 4)), weights: Float32Array.from(take(weights, 4)), index: new Uint32Array() }
  assert.ok(some.length > 500)
  for (const buttons of [0, Button.slide]) for (const yaw of [-90, 0, 90, 180]) for (const keys of [{ forward: 1 }, { forward: -1 }, { right: 1 }] as const) {
    const world = open(sluice, 813), track: Step[] = []
    world.step([])
    const r = put(world, 0, -30, -1.61, -23.25)
    for (let i = 0; i < 118; i++) { world.step([press({ ...keys, buttons, yaw: degrees(yaw) })]); track.push({ ...r }) }
    for (const fps of [20, 60, 144]) {
      let deep = -Infinity
      watch(anatomy, track, world.space, fps, ({ rig, who }) => {
        rig.skin(skinned)
        const points = bend(knees, skinned), c = Math.cos(who.yaw * ANGLE), s = Math.sin(who.yaw * ANGLE)
        for (let i = 0; i < points.length; i += 3) {
          const x = who.x + points[i]! * c + points[i + 2]! * s, z = who.z - points[i]! * s + points[i + 2]! * c
          world.space.ray(trace, x, who.y + 1.2, z, x, who.y - 1.8, z, Blocks.runners)
          if (trace.t < 1 && !trace.inside) deep = Math.max(deep, (1.2 - 3 * trace.t - points[i + 1]!) * trace.ny)
        }
      })
      assert.ok(deep < 0.01, `${buttons ? 'low' : 'upright'}, facing ${yaw}, ${JSON.stringify(keys)}, ${fps} pictures: a knee is ${(deep * 100).toFixed(1)} cm in the ramp`)
    }
  }
})
