// On the way into deep water and out of it, with a floor under the feet: the boots pass over without a jump, and stay out of the floor.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Vector3 } from 'three'
import { sim as sluice } from '../../maps/sluice/sim.ts'
import { RunnerRig, type Ground } from '../../src/render/runner/index.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { Button, type Command, type Runner } from '../../src/sim/types.ts'
import { World } from '../../src/sim/world.ts'
import { degrees, press, put, start } from '../sim/yard.ts'
import { anatomyOf, bend, load, type Shape } from './load.ts'
import { feel } from './watch.ts'

const { source, shapes } = await load('runner'), anatomy = anatomyOf(source), { names } = anatomy.bones, toe = names.indexOf('toeR') * 4
/** The boots alone, at every level of detail. */
const boots = [0, 1, 2, 3].map((level): Shape => {
  const { name, at, uv, joints, weights } = shapes.find(s => s.name === 'body_' + level)!, some = Array.from({ length: at.length / 3 }, (_, i) => i).filter(i => /^(foot|toe)/.test(names[joints[i * 4]!]!))
  const take = (from: ArrayLike<number>, n: number) => some.flatMap(i => Array.from({ length: n }, (_, k) => from[i * n + k]!))
  return { name, at: Float32Array.from(take(at, 3)), uv: Float32Array.from(take(uv, 2)), joints: Uint16Array.from(take(joints, 4)), weights: Float32Array.from(take(weights, 4)), index: new Uint32Array() }
})

interface Way { from: [number, number, number]; /** How fast they already are. */ push?: { vx: number; vz: number }; steps: number; keys: (i: number) => Partial<Command>; /** The water of a chamber of Sluice: up, or down. */ water?: 1 | -1; /** Never has a floor underfoot. */ floats?: true; /** On Sluice as it is. */ plain?: true }
const low = Button.slide, out = degrees(180), east = degrees(-90), west = degrees(90)
const ways: Record<string, Way> = {
  'walks in': { from: [35, 0, -17], steps: 110, keys: () => ({ forward: 1 }) },
  'walks in backwards': { from: [35, 0, -18], steps: 180, keys: () => ({ forward: -1, yaw: out }) },
  'walks in askew': { from: [32, 0, -18], steps: 150, keys: () => ({ forward: 1, right: 1 }) },
  'goes in low': { from: [35, 0, -18], steps: 200, keys: () => ({ forward: 1, buttons: low }) },
  'slides in': { from: [35, 0, -13], steps: 160, keys: i => ({ forward: 1, buttons: i > 20 ? low : 0 }) },
  'swims out': { from: [35, 0.3, -23], steps: 200, keys: () => ({ forward: 1, yaw: out }) },
  'swims out low': { from: [35, 0, -22], steps: 240, keys: () => ({ forward: 1, buttons: low, yaw: out }) },
  'swims out and jumps on land': { from: [35, 0.15, -23], steps: 345, keys: i => ({ forward: 1, yaw: out, buttons: i >= 296 ? Button.jump : 0 }) },
  'comes into view well above the bottom': { from: [32, 1.3, -25], steps: 120, floats: true, keys: () => ({}) },
  'swims low over the bottom': { from: [35, 0.05, -25], steps: 200, keys: i => ({ buttons: low, forward: i % 100 < 50 ? 1 : 0 }) },
  'runs while the chamber fills': { from: [-33, -4.098, -4], steps: 400, water: 1, keys: i => ({ forward: 1, yaw: Math.floor(i / 130) % 2 ? west : east }) },
  'stops and goes while the chamber fills': { from: [-33, -4.098, -4], steps: 300, water: 1, keys: i => ({ forward: i % 60 < 35 ? 1 : 0, yaw: east }) },
  'stands while the chamber fills': { from: [-25, -4.098, -3], steps: 400, water: 1, keys: () => ({}) },
  'runs while the chamber empties': { from: [-33, -4.098, -4], steps: 450, water: -1, keys: i => ({ forward: 1, yaw: Math.floor(i / 130) % 2 ? west : east }) },
}

/** Plays a way and gives every step of it, with the floor under each place. */
function travel({ from, push, steps, keys, water, floats, plain }: Way) {
  const world = water || plain ? new World(sluice, { teams: [0, 1], settings: {}, random: createRandom(3), countdown: 0 }) : start(), trace = createTrace(), track: Runner[] = []
  if (water) {
    const { rules } = world, plain = rules.machine.bind(rules), pool = sluice.level.water.findIndex(w => w.id === 'ember/chamber')
    let n = 0
    rules.machine = (tick, machine) => { plain(tick, machine); machine.water[pool] = water > 0 ? -3.6 + 0.0048 * n++ : -1.2 - 0.0048 * n++ }
  }
  world.step([])
  const r = put(world, 0, ...from, push)
  for (let i = 0; i < steps; i++) { world.step([press(keys(i))]); track.push({ ...r }) }
  assert.ok(track.every(r => r.alive) && track.some(r => r.water >= 2 && !r.grounded) && track.some(r => r.grounded) === !floats, 'stands and swims')
  const ground: Ground = (x, y, z, floor) => {
    world.space.ray(trace, x, y + 0.5, z, x, y - 1.5, z, Blocks.runners)
    if (trace.t >= 1 || trace.ny < 0.3) return false
    floor.y = y + 0.5 - 2 * trace.t; floor.nx = trace.nx; floor.ny = trace.ny; floor.nz = trace.nz
    return true
  }
  return { track, ground, space: world.space }
}

/** The most that a boot may move between two pictures, in metres against the body. On land a run with a jump and a slide reaches 0.85, 0.43 and 0.26. */
const LIMITS = [[20, 0.85], [60, 0.43], [144, 0.22]] as const
for (const [name, way] of Object.entries(ways)) test(`the boots of somebody who ${name} neither jump nor go into the floor`, () => {
  const { track, ground } = travel(way), skinned = new Float32Array(names.length * 16), floor = { y: 0, nx: 0, ny: 1, nz: 0 }
  for (const [fps, limit] of LIMITS) {
    const rig = new RunnerRig(anatomy)
    rig.ground = ground
    let old: Float32Array | undefined, yaw = 0, far = 0, turn = 0, deep = 0, was = [0, 0, 0, 0]
    for (let k = 0; ; k++) {
      const time = k * 120 / fps, i = Math.floor(time), f = time - i, a = track[i], b = track[i + 1]
      if (!a || !b) break
      const near = f < 0.5 ? a : b, mix = (key: 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'eye') => a[key] + (b[key] - a[key]) * f
      const at = { x: mix('x'), y: mix('y'), z: mix('z'), vx: mix('vx'), vy: mix('vy'), vz: mix('vz'), eye: mix('eye') }
      rig.update({ ...near, ...at, yaw: near.yaw * ANGLE, pitch: 0 }, 1 / fps)
      rig.skin(skinned)
      const all = boots.map(shape => bend(shape, skinned)), now = all[0]!, t = Array.from(rig.turn.subarray(toe, toe + 4))
      // The first pictures take up the pose, and a turn of the whole body is none of the boots.
      if (k > 6 && old && near.yaw === yaw) {
        for (let v = 0; v < now.length; v += 3) far = Math.max(far, Math.hypot(now[v]! - old[v]!, now[v + 1]! - old[v + 1]!, now[v + 2]! - old[v + 2]!))
        turn = Math.max(turn, 2 * Math.acos(Math.min(1, Math.abs(t.reduce((sum, x, j) => sum + x * was[j]!, 0)))) / Math.PI * 180)
      }
      if (k > 6 && ground(at.x, at.y, at.z, floor) && floor.ny > 0.999) for (const points of all) for (let v = 1; v < points.length; v += 3) deep = Math.max(deep, floor.y - at.y - points[v]!)
      old = now; yaw = near.yaw; was = t
    }
    const says = `${(far * 100).toFixed(1)} cm and ${turn.toFixed(0)} degrees from one picture to the next, ${(deep * 1000).toFixed(0)} mm in the floor`
    console.log(`${name}, ${fps} pictures:`, says)
    assert.ok(far < limit, says)
    // As deep as anybody on land.
    assert.ok(deep < 0.03, says)
  }
})

/** The sole in the frame of the foot: to the side, up and back from the ankle. */
const SOLE = [[0.064, -0.104, 0.105], [-0.064, -0.104, 0.105], [0.07, -0.104, -0.105], [-0.07, -0.104, -0.105], [0, -0.1, -0.15]] as const
interface View { /** The step from which somebody sees them. */ start?: number; /** Between these steps nobody does, and afterwards they start from a fresh pose as in the game. */ hide?: readonly [number, number] }
/** Somebody in Sluice, with the floor felt as in the game: how far the ankles move in each picture, and how deep the lowest point of a sole is in what lies right there. */
function ankles(way: Way, fps: number, { start = 0, hide }: View = {}) {
  const { track, space } = travel({ ...way, plain: true }), feet = ['footL', 'footR'].map(name => names.indexOf(name)), under = createTrace(), rig = new RunnerRig(anatomy)
  rig.ground = feel(space)
  const pictures: { step: number; far: number; deep: number }[] = [], foot = new Quaternion()
  let was: Vector3[] | undefined
  for (let k = 0; ; k++) {
    const time = k * 120 / fps, step = Math.floor(time), f = time - step, a = track[step], b = track[step + 1]
    if (!a || !b) return { track, pictures }
    if (step < start) continue
    if (hide && step >= hide[0] && step <= hide[1]) { rig.reset(); was = undefined; continue }
    const near = f < 0.5 ? a : b, mix = (key: 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'eye') => a[key] + (b[key] - a[key]) * f
    const at = { x: mix('x'), y: mix('y'), z: mix('z'), vx: mix('vx'), vy: mix('vy'), vz: mix('vz'), eye: mix('eye') }, yaw = near.yaw * ANGLE, body = new Vector3(at.x, at.y, at.z), way = new Vector3(0, 1, 0)
    rig.update({ ...near, ...at, yaw, pitch: 0 }, 1 / fps)
    const now = feet.map(i => new Vector3().fromArray(rig.at, i * 3)), deep = feet.flatMap((i, j) => SOLE.map(point => {
      const p = new Vector3(...point).applyQuaternion(foot.fromArray(rig.turn, i * 4)).add(now[j]!).applyAxisAngle(way, yaw).add(body)
      space.ray(under, p.x, at.y + 0.6, p.z, p.x, at.y - 1.4, p.z, Blocks.runners)
      return under.t < 1 && !under.inside ? at.y + 0.6 - 2 * under.t - p.y : -1
    }))
    pictures.push({ step, far: was ? Math.max(...now.map((foot, j) => foot.distanceTo(was![j]!))) : 0, deep: Math.max(...deep) })
    was = now
  }
}
const down: Way = { from: [-25, -3.3, -23.25], steps: 420, keys: i => ({ forward: i < 230 || i >= 254 ? 1 : 0, yaw: i < 238 ? west : east, buttons: i >= 296 ? low : 0 }) }
/** Out of the water and up a ramp. Nobody swims fast enough to slide there, so something pushed them. */
const up = (yaw: number): Way => ({ from: [-22, -4.098, -6.7], push: { vx: -12 * Math.sin(degrees(yaw) * ANGLE), vz: -12 * Math.cos(degrees(yaw) * ANGLE) }, steps: 175, keys: () => ({ forward: 1, yaw: degrees(yaw), buttons: low }) })
/** The steps of the slide that is out of the water, but for its very end. */
function dry(way: Way, least: number): [number, number] {
  const { track } = travel({ ...way, plain: true }), from = track.findIndex(r => r.sliding && !r.water), to = track.findIndex((r, i) => i > from && !r.sliding)
  assert.ok(from > 0 && to - from > least, `slides up from step ${from} to ${to}`)
  return [from, to - 2]
}

/** One stretch of a slide. `limit` is for 60 pictures and more, in metres from one to the next. */
function stretch(what: string, way: Way, from: number, to: number, limit: number, view?: View) {
  for (const fps of [20, 60, 144]) {
    const { track, pictures } = ankles(way, fps, view), part = pictures.filter(p => p.step >= from && p.step <= to)
    const far = Math.max(...part.map(p => p.far)), deep = Math.max(...part.map(p => p.deep)), says = `${what}, ${fps} pictures: ${(far * 100).toFixed(1)} cm from one picture to the next, ${(deep * 100).toFixed(1)} cm in the floor`
    console.log(says)
    assert.ok(track.slice(from, to).every(r => r.sliding), what)
    assert.ok(far < limit * Math.max(1, 60 / fps), says)
    assert.ok(deep < 0.02, says)
  }
}

test('a slide on a ramp after a swim moves the boots no more than the slide itself, also where it meets the water or the last of the swim ends', () => {
  const { track } = travel({ ...down, plain: true }), wet = track.findIndex((r, i) => i > 313 && r.water > 0), deep = track.findIndex((r, i) => i > 313 && r.water >= 2)
  assert.ok(wet > 360 && wet < 375 && deep > 380 && deep < 400, `the slide meets the water at ${wet} and deep water at ${deep}`)
  stretch('down a dry ramp', down, 313, wet - 1, 0.13)
  // The second half of the last picture before a step already shows that step.
  stretch('on into the shallows', down, wet, deep - 2, 0.02)
  stretch('up out of the water', up(90), ...dry(up(90), 45), 0.048)
})

test('a slide up a ramp moves the boots as little along its wall and over its edge, where a foot has no floor of its own', () => {
  // At 80 the left foot is in the wall, at 100 and 105 the right edge of the ramp comes nearer until nothing but a corner of the body is on it.
  for (const [yaw, least] of [[80, 45], [100, 45], [105, 6]] as const) stretch(`up at ${yaw} degrees`, up(yaw), ...dry(up(yaw), least), 0.06)
  // Out of the water, up the ramp and off it, also where no slide begins.
  for (const yaw of [80, 85, 90, 95, 100, 105, 110]) for (const [fps, limit] of [[60, 0.5], [144, 0.3]] as const) {
    const pictures = ankles(up(yaw), fps).pictures.filter(p => p.step > 12), far = Math.max(...pictures.map(p => p.far)), deep = Math.max(...pictures.map(p => p.deep))
    const says = `all the way at ${yaw} degrees, ${fps} pictures: ${(far * 100).toFixed(1)} cm from one picture to the next, ${(deep * 100).toFixed(1)} cm in the floor`
    console.log(says)
    // As it leaves the ramp at 105 degrees a boot grazes the edge by 2.1 cm, in one picture.
    assert.ok(far < limit && deep < 0.025, says)
  }
})

test('whoever comes into view in a slide has their true pose at once, also just before deep water', () => {
  const into = travel({ ...down, plain: true }).track.findIndex((r, i) => i > 313 && r.water >= 2)
  for (const view of [{ start: 330 }, { start: 345 }, { start: 354 }, { start: 362 }, { start: 370 }, { hide: [294, 339] }, { hide: [300, 350] }] as View[]) {
    const from = view.start ?? view.hide![1] + 1
    stretch(`into view at ${from}`, down, from, into - 2, 0.03, view)
    // And on into deep water, where the legs pass over from the slide to the swim.
    for (const [fps, limit] of [[60, 0.3], [144, 0.15]] as const) {
      const far = Math.max(...ankles(down, fps, view).pictures.filter(p => p.step >= into - 1 && p.step < into + 20).map(p => p.far))
      assert.ok(far < limit, `into view at ${from} and into deep water, ${fps} pictures: ${(far * 100).toFixed(1)} cm`)
    }
  }
})
