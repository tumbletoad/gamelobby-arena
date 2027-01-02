// Random pairs of a listener and a rival whose steps come around a corner, for the checks of where they are heard.
import { existsSync, readFileSync } from 'node:fs'
import { Ways, type Rooms } from '../../src/audio/rooms.ts'
import { Shape } from '../../src/audio/shape.ts'
import { around, Nav } from '../../src/bots/nav.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { cue, locate } from '../../src/net/cues.ts'
import { visibleSlots } from '../../src/net/interest.ts'
import type { Vec } from '../../src/sim/math.ts'
import { World } from '../../src/sim/world.ts'

export interface Pair {
  ear: Vec
  /** Degrees. */
  yaw: number
  /** Where the guest hears the step: roughly of a hidden rival, exactly of one in view. */
  told: Vec
  /** The same for a shot, which starts at the hands. */
  shot: Vec
}

export function hide(map: MapSim, folder: string) {
  const world = new World(map, { settings: {}, teams: [0, 1], countdown: 0, random: () => .5 }), [a, b] = world.runners
  world.step([])
  const nav = new Nav(JSON.parse(readFileSync(folder + '/generated/nav.json', 'utf8'))), shape = new Shape(map.level)
  shape.follow(world.space.machine)
  const columns = nav.start.length - 1, column = new Int32Array(nav.height.length)
  for (let c = 0; c < columns; c++) for (let s = nav.start[c]; s < nav.start[c + 1]; s++) column[s] = c
  const at = (s: number): Vec => ({ x: nav.data.x + column[s] % nav.data.nx * nav.cell, y: nav.height[s], z: nav.data.z + Math.floor(column[s] / nav.data.nx) * nav.cell })

  /** Everywhere somebody can walk or drop to from the starts. */
  const ground = [...map.level.spawns, ...map.level.free ?? []].map(({ at: [x, y, z] }) => nav.near(x, y, z)).filter(s => s >= 0), seen = new Set(ground)
  for (const s of ground) {
    const p = at(s)
    for (const [d, [dx, dz]] of around.entries()) {
      if (!((nav.open[s] | nav.drop[s]) & 1 << d)) continue
      const next = nav.drop[s] & 1 << d ? nav.sample(p.x + dx * nav.cell, p.y, p.z + dz * nav.cell) : nav.beside(s, column[s], dx, dz)
      if (next >= 0 && !seen.has(next)) { seen.add(next); ground.push(next) }
    }
  }

  /** The pair of two places on the ground, or nothing when one sees the other. With `shown` only when one sees the other, but not the feet. */
  function pair(listener: Vec, rival: Vec, yaw: number, shown = false): Pair | undefined {
    for (const [r, p] of [[a, listener], [b, rival]] as const) Object.assign(r, p, { vx: 0, vy: 0, vz: 0, alive: true, low: false })
    const ear = { x: listener.x, y: listener.y + a.eye, z: listener.z }, feet = { x: rival.x, y: rival.y + .14, z: rival.z }
    if (!!(visibleSlots(world, a, 0) & 2) !== shown || (shown && shape.open(ear.x, ear.y, ear.z, feet.x, feet.y, feet.z))) return
    const told = shown ? feet : locate(cue(0, 'step.concrete', listener, rival), listener)
    return { ear, yaw, told, shot: shown ? { ...feet, y: rival.y + 1.12 } : told }
  }
  /** Up to `count` pairs within the reach of a step, the same ones for the same seed. An open arena has few or none, so the search ends. */
  function* pairs(count: number, shown = false, seed = 77): Generator<Pair> {
    if (!ground.length) return
    const random = () => { seed = Math.imul(seed, 1664525) + 1013904223 | 0; return (seed >>> 0) / 4294967296 }
    const pick = () => at(ground[Math.floor(random() * ground.length)])
    for (let n = 0, tries = 0; n < count && tries < 400 * count; tries++) {
      const p = pick(), q = pick(), yaw = Math.floor(random() * 360), d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)
      // As many near ones as far ones.
      if (d > 28 || d < 1.5 || random() > 6 / d) continue
      const found = pair(p, q, yaw, shown)
      if (found) { n++; yield found }
    }
  }
  const rooms = folder + '/generated/rooms.json', ways = existsSync(rooms) ? new Ways(JSON.parse(readFileSync(rooms, 'utf8')) as Rooms, shape) : undefined
  // What stands in a link is found a few links at a time.
  for (let i = 0; i < 520; i++) ways?.watch()
  /** Where a sound comes in at the ear, as a unit vector of the map: at the opening of its way, and straight from its place when it is in view or has no way. */
  function comes(ear: Vec, at: Vec, obscured: boolean, seen = !obscured): Vec {
    ways?.listen(ear)
    const x = at.x - ear.x, y = at.y - ear.y, z = at.z - ear.z, d = Math.hypot(x, y, z)
    return !seen && ways?.way(at, obscured) || { x: x / d, y: y / d, z: z / d }
  }
  return { pair, pairs, comes, shape, machine: world.space.machine }
}
