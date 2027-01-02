// On the way into deep water and out of it, with a floor under the feet: the boots pass over without a jump, and stay out of the floor.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sim as sluice } from '../../maps/sluice/sim.ts'
import { RunnerRig, type Ground } from '../../src/render/runner/index.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { Button, type Command, type Runner } from '../../src/sim/types.ts'
import { World } from '../../src/sim/world.ts'
import { degrees, press, put, start } from '../sim/yard.ts'
import { anatomyOf, bend, load, type Shape } from './load.ts'

const { source, shapes } = await load('runner'), anatomy = anatomyOf(source), { names } = anatomy.bones, toe = names.indexOf('toeR') * 4
/** The boots alone, at every level of detail. */
const boots = [0, 1, 2, 3].map((level): Shape => {
  const { name, at, uv, joints, weights } = shapes.find(s => s.name === 'body_' + level)!, some = Array.from({ length: at.length / 3 }, (_, i) => i).filter(i => /^(foot|toe)/.test(names[joints[i * 4]!]!))
  const take = (from: ArrayLike<number>, n: number) => some.flatMap(i => Array.from({ length: n }, (_, k) => from[i * n + k]!))
  return { name, at: Float32Array.from(take(at, 3)), uv: Float32Array.from(take(uv, 2)), joints: Uint16Array.from(take(joints, 4)), weights: Float32Array.from(take(weights, 4)), index: new Uint32Array() }
})

interface Way { from: [number, number, number]; steps: number; keys: (i: number) => Partial<Command>; /** The water of a chamber of Sluice: up, or down. */ water?: 1 | -1; /** Never has a floor underfoot. */ floats?: true; /** On Sluice as it is. */ plain?: true }
const low = Button.slide, out = degrees(180), east = degrees(-90), west = degrees(90)
const ways: Record<string, Way> = {
  'walks in': { from: [35, 0, -17], steps: 110, keys: () => ({ forward: 1 }) },
  'walks in backwards': { from: [35, 0, -18], steps: 180, keys: () => ({ forward: -1, yaw: out }) },
  'walks in askew': { from: [32, 0, -18], steps: 150, keys: () => ({ forward: 1, right: 1 }) },
  'goes in low': { from: [35, 0, -18], steps: 200, keys: () => ({ forward: 1, buttons: low }) },
  'slides in': { from: [35, 0, -13], steps: 160, keys: i => ({ forward: 1, buttons: i > 20 ? low : 0 }) },
  'swims out': { from: [35, 0.3, -23], steps: 200, keys: () => ({ forward: 1, yaw: out }) },
  'swims out low': { from: [35, 0, -22], steps: 240, keys: () => ({ forward: 1, buttons: low, yaw: out }) },
  'swims out and jumps on land': { from: [35, 0.15, -23], steps: 330, keys: i => ({ forward: 1, yaw: out, buttons: i >= 281 ? Button.jump : 0 }) },
  'comes into view well above the bottom': { from: [32, 1.3, -25], steps: 120, floats: true, keys: () => ({}) },
  'swims low over the bottom': { from: [35, 0.05, -25], steps: 200, keys: i => ({ buttons: low, forward: i % 100 < 50 ? 1 : 0 }) },
  'runs while the chamber fills': { from: [-33, -4.098, -4], steps: 400, water: 1, keys: i => ({ forward: 1, yaw: Math.floor(i / 130) % 2 ? west : east }) },
  'stops and goes while the chamber fills': { from: [-33, -4.098, -4], steps: 300, water: 1, keys: i => ({ forward: i % 60 < 35 ? 1 : 0, yaw: east }) },
  'stands while the chamber fills': { from: [-25, -4.098, -3], steps: 400, water: 1, keys: () => ({}) },
  'runs while the chamber empties': { from: [-33, -4.098, -4], steps: 450, water: -1, keys: i => ({ forward: 1, yaw: Math.floor(i / 130) % 2 ? west : east }) },
}

/** Plays a way and gives every step of it, with the floor under each place. */
function travel({ from, steps, keys, water, floats, plain }: Way) {
  const world = water || plain ? new World(sluice, { teams: [0, 1], settings: {}, random: createRandom(3), countdown: 0 }) : start(), trace = createTrace(), track: Runner[] = []
  if (water) {
    const { rules } = world, plain = rules.machine.bind(rules), pool = sluice.level.water.findIndex(w => w.id === 'ember/chamber')
    let n = 0
    rules.machine = (tick, machine) => { plain(tick, machine); machine.water[pool] = water > 0 ? -3.6 + 0.0048 * n++ : -1.2 - 0.0048 * n++ }
  }
  world.step([])
  const r = put(world, 0, ...from)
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

/** Somebody in Sluice, with the floor felt by a little box as in the game: how far the ankles move in each picture, and how deep they are in the floor. */
function ankles(way: Way, fps: number) {
  const { track, space } = travel({ ...way, plain: true }), feet = ['footL', 'footR'].map(name => names.indexOf(name) * 3), under = createTrace(), rig = new RunnerRig(anatomy), floor = { y: 0, nx: 0, ny: 1, nz: 0 }
  const ground: Ground = (x, y, z, floor) => {
    space.sweep(under, x, y + 0.55, z, x, y - 0.6, z, 0.05, 0.05, 0.05, Blocks.runners)
    if (under.t >= 1 || under.inside) return false
    floor.y = y + 0.5 - 1.15 * under.t; floor.nx = under.nx; floor.ny = under.ny; floor.nz = under.nz
    return true
  }
  rig.ground = ground
  const pictures: { step: number; far: number; deep: number }[] = []
  let was: number[][] | undefined
  for (let k = 0; ; k++) {
    const time = k * 120 / fps, step = Math.floor(time), f = time - step, a = track[step], b = track[step + 1]
    if (!a || !b) return { track, pictures }
    const near = f < 0.5 ? a : b, mix = (key: 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'eye') => a[key] + (b[key] - a[key]) * f
    const at = { x: mix('x'), y: mix('y'), z: mix('z'), vx: mix('vx'), vy: mix('vy'), vz: mix('vz'), eye: mix('eye') }, s = Math.sin(near.yaw * ANGLE), c = Math.cos(near.yaw * ANGLE)
    rig.update({ ...near, ...at, yaw: near.yaw * ANGLE, pitch: 0 }, 1 / fps)
    const now = feet.map(i => Array.from(rig.at.subarray(i, i + 3)))
    // The sole is a tenth of a metre under the ankle.
    const deep = Math.max(...now.map(([x, y, z]) => ground(at.x + x! * c + z! * s, at.y, at.z - x! * s + z! * c, floor) ? floor.y + 0.1 * floor.ny - at.y - y! : 0))
    pictures.push({ step, far: was ? Math.max(...now.map((foot, j) => Math.hypot(...foot.map((v, k) => v - was![j]![k]!)))) : 0, deep })
    was = now
  }
}
const down: Way = { from: [-25, -3.3, -23.25], steps: 420, keys: i => ({ forward: i < 230 || i >= 254 ? 1 : 0, yaw: i < 238 ? west : east, buttons: i >= 296 ? low : 0 }) }
const up: Way = { from: [-22, -4.098, -6.7], steps: 175, keys: () => ({ forward: 1, yaw: west, buttons: low }) }

test('a slide on a ramp after a swim moves the boots no more than the slide itself, also where it meets the water or the last of the swim ends', () => {
  for (const fps of [20, 60, 144]) for (const [what, way, from, to, limit] of [
    ['down a dry ramp', down, 313, 365, 0.33], ['on into the shallows', down, 366, 380, 0.04], ['up out of the water', up, 118, 166, 0.06],
  ] as const) {
    const { track, pictures } = ankles(way, fps), part = pictures.filter(p => p.step >= from && p.step <= to)
    assert.ok(track.slice(from, to).every(r => r.sliding) && track[from]!.water === 0 && (way === up) === track[to]!.y > track[from]!.y, what)
    const far = Math.max(...part.map(p => p.far)), deep = Math.max(...part.map(p => p.deep)), says = `${what}, ${fps} pictures: ${(far * 100).toFixed(1)} cm from one picture to the next, ${(deep * 100).toFixed(1)} cm in the floor`
    console.log(says)
    assert.ok(far < limit * Math.max(1, 60 / fps), says)
    assert.ok(deep < 0.02, says)
  }
})
