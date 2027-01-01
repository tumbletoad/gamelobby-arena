// A body that falls stays out of walls, blocks, stairs and edges, and sinks slowly in water.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LevelBuilder } from '../../src/map/build.ts'
import type { Point } from '../../src/map/contract.ts'
import { RunnerRig, type World } from '../../src/render/runner/index.ts'
import { spin } from '../../src/render/runner/pose.ts'
import { Blocks, clearTrace, createTrace, SolidSet, type Solid } from '../../src/sim/solids.ts'
import { anatomyOf, load } from './load.ts'
import { input } from './play.ts'

const anatomy = anatomyOf((await load('runner')).source), { bones } = anatomy
/** How deep a joint may be inside something solid, in metres. */
const DEEP = 0.05, at3 = new Float64Array(3)

const deepest = (solids: Solid[], x: number, y: number, z: number) => Math.max(...solids.map(({ planes, faces }) => { let least = Infinity; for (let i = 0; i < faces * 4; i += 4) least = Math.min(least, planes[i + 3] - planes[i] * x - planes[i + 1] * y - planes[i + 2] * z); return least }))
function worldOf(solids: Solid[], water = -Infinity): World {
  const set = new SolidSet(solids), trace = createTrace()
  return {
    walls(x0, y0, z0, x1, y1, z1, half, out) { set.sweep(clearTrace(trace), x0, y0, z0, x1, y1, z1, half, half, half, Blocks.runners); Object.assign(out, { t: trace.t, nx: trace.nx, ny: trace.ny, nz: trace.nz, inside: trace.inside }); return trace.t < 1 || trace.inside },
    surface: () => water,
  }
}
/** A wall or block whose face stands `far` from the middle in the direction of `angle`. */
function slab(level: LevelBuilder, angle: number, far: number, wide: number, thick: number, top: number) {
  const s = Math.sin(angle), c = Math.cos(angle), points: Point[] = []
  for (const d of [far, far + thick]) for (const w of [-wide / 2, wide / 2]) for (const y of [0, top]) points.push([s * d + c * w, y, -c * d + s * w])
  level.hull(points)
}

interface Fall { yaw: number; way: number; speed: number; up?: number; tool?: number; low?: boolean; drowned?: boolean; water?: number; y?: number }
/** Lets somebody fall and returns the deepest that a joint got into something, and where the body came to rest. */
function fall(solids: Solid[], f: Fall, seconds = 3.2) {
  const rig = new RunnerRig(anatomy), world = worldOf(solids, f.water), vx = Math.sin(f.way) * f.speed, vz = -Math.cos(f.way) * f.speed, r = input({ yaw: -f.yaw, tool: f.tool ?? 0, eye: f.low ? 0.82 : 1.62, y: f.y ?? 0, water: f.water === undefined ? 0 : 3, grounded: f.water === undefined })
  for (let i = 0; i < 40; i++) rig.update(r, 1 / 60)
  r.alive = false
  rig.world = world
  rig.die(vx, f.up ?? 1, vz, f.drowned)
  let worst = 0, at = '', stretch = 0
  const track: number[] = [], sin = Math.sin(r.yaw), cos = Math.cos(r.yaw), low: number[] = []
  for (let i = 0; i < seconds * 60; i++) {
    rig.update(r, 1 / 60)
    let least = Infinity
    for (let b = 0; b < bones.count; b++) {
      // The bone of a hip plate turns around the drum that carries it, so the drum is what counts.
      const drum = bones.names[b] === 'skirtL' ? -0.145 : bones.names[b] === 'skirtR' ? 0.145 : 0
      spin(at3, 0, rig.turn, b * 4, drum, 0, 0, rig.at[b * 3], rig.at[b * 3 + 1], rig.at[b * 3 + 2])
      const x = at3[0] * cos + at3[2] * sin, y = at3[1] + r.y, z = -at3[0] * sin + at3[2] * cos
      if (bones.names[b] !== 'root') least = Math.min(least, y)
      // What reached into the wall while the runner lived has a moment to come out.
      const deep = i < 12 || bones.names[b] === 'root' ? 0 : deepest(solids, x, y, z)
      if (deep > worst) { worst = deep; at = `${bones.names[b]} ${(deep * 1000).toFixed(0)} mm deep at ${(i / 60).toFixed(2)} s` }
    }
    const p = bones.id('pelvis') * 3
    track.push(rig.at[p + 1] + r.y); low.push(least)
    stretch = Math.max(stretch, Math.hypot(rig.at[p], rig.at[p + 2]))
  }
  return { worst, at, track, low, stretch, still: rig.ragdoll!.still }
}
const turns = Array.from({ length: 12 }, (_, i) => i * Math.PI / 6)

const places: [string, (level: LevelBuilder, angle: number) => void][] = [
  ['a wall', (level, a) => slab(level, a, 0.35, 8, 0.4, 5)],
  ['a block', (level, a) => slab(level, a, 0.35, 1.2, 1.2, 1.2)],
  ['a corner', (level, a) => { slab(level, a, 0.35, 8, 0.4, 5); slab(level, a + Math.PI / 2, 0.4, 8, 0.4, 5) }],
]
for (const [name, build] of places) test(`nobody falls into ${name}, in twelve directions`, () => {
  const bad: string[] = []
  let worst = 0
  for (const [i, angle] of turns.entries()) {
    const level = new LevelBuilder()
    level.box([-20, -1, -20], [20, 0, 20])
    build(level, angle)
    for (const [yaw, speed] of [[0, 8], [Math.PI, 5], [Math.PI / 2, 2]]) {
      const { worst: deep, at, still } = fall(level.solids, { yaw: angle + yaw, way: angle + (speed === 2 ? 0.8 : 0), speed, tool: i % 5, low: i % 4 === 3 })
      worst = Math.max(worst, deep)
      if (deep > DEEP || !still) bad.push(`${i * 30} degrees at ${speed} m/s: ${at}${still ? '' : ', and it never lies still'}`)
    }
  }
  console.log(`${name}: at most ${(worst * 1000).toFixed(0)} mm`)
  assert.equal(bad.length, 0, bad.join('\n'))
})

test('a body follows a stair and drops over an edge', () => {
  const stair = new LevelBuilder(), edge = new LevelBuilder(), bad: string[] = []
  stair.box([-20, -4, -20], [20, -3.6, 20])
  stair.box([-1.2, -3.6, 0], [1.2, 0, 3])
  for (let i = 0; i < 17; i++) stair.box([-1.2, -3.6, -0.3 * i - 0.3], [1.2, -0.2 * i - 0.2, -0.3 * i])
  edge.box([-20, -4, -20], [20, -3, 20]); edge.box([-3, -3, 0.25 - 0.4], [3, 0, 6])
  for (const [name, { solids }, floor] of [['stair', stair, -3.6], ['edge', edge, -3]] as const) for (const [i, way] of turns.entries()) {
    const { worst, at, track, still } = fall(solids, { yaw: way + (i % 3) * 2, way, speed: 2 + i % 4 * 2, tool: i % 5 }, 4.5)
    if (worst > DEEP || !still || track.at(-1)! < floor) bad.push(`${name}, ${i * 30} degrees: ${at}${still ? '' : ', and it never lies still'}, pelvis at ${track.at(-1)!.toFixed(2)}`)
  }
  assert.equal(bad.length, 0, bad.join('\n'))
})

test('who drowns sinks slowly to the bottom and is not thrown', () => {
  const level = new LevelBuilder()
  level.box([-20, -3, -20], [20, -2, 20])
  for (const drowned of [true, false]) for (const way of turns.slice(0, 4)) {
    const { track, stretch, worst } = fall(level.solids, { yaw: 0, way, speed: 9, up: 4, y: -0.6, water: 3, drowned }, 9), fastest = Math.max(...track.slice(1).map((y, i) => Math.abs(y - track[i]) * 60).slice(3))
    if (process.env.TRACK) console.log(track.filter((_, i) => i % 60 === 0).map(y => y.toFixed(2)).join(' '))
    console.log(`way ${way.toFixed(1)}: sinks at ${fastest.toFixed(2)} m/s at most, drifts ${stretch.toFixed(2)} m, ends at ${track.at(-1)!.toFixed(2)} m`)
    assert.ok(fastest < 1.1 && stretch < 0.9, `${fastest.toFixed(2)} m/s, ${stretch.toFixed(2)} m aside`)
    // Lying down, or on the knees and bent over.
    assert.ok(track.at(-1)! < -1.45 && worst < DEEP, `the pelvis ends at ${track.at(-1)!.toFixed(2)} m`)
  }
})
