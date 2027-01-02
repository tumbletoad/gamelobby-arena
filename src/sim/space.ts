import type { Level, Machine } from '../map/contract.ts'
import { Blocks, SolidSet, clearTrace, covers, createTrace, type Solid, type Trace } from './solids.ts'
import { cos, sin } from './math.ts'
import { body } from './tuning.ts'

type Wanted = (x: number, y: number, z: number) => boolean
interface Place { x: number; y: number; z: number; /** Height of the eye above the soles. Left out it is that of whoever stands. */ eye?: number }
const outline = [[0, 0], [body.half, body.half], [-body.half, body.half], [body.half, -body.half], [-body.half, -body.half]]

/** The level and its machine at one step. Answers every question about where things are. */
export class Space {
  readonly level: Level
  readonly machine: Machine
  /** The machine one step earlier, to carry and push runners. */
  readonly before: Machine
  private readonly fixed: SolidSet
  private readonly movers: SolidSet[]

  constructor(level: Level) {
    this.level = level
    this.fixed = new SolidSet(level.solids)
    this.movers = level.movers.map(m => new SolidSet(m.solids))
    const machine = (): Machine => ({
      poses: level.movers.map(() => ({ x: 0, y: 0, z: 0, yaw: 0 })),
      water: level.water.map(() => -Infinity),
    })
    this.machine = machine()
    this.before = machine()
  }

  /** Keep the current machine as the earlier one. Call before the rules set the next. */
  turn(): void {
    this.machine.poses.forEach((pose, i) => Object.assign(this.before.poses[i], pose))
    this.machine.water.forEach((height, i) => { this.before.water[i] = height })
  }

  /** Sweep a box with its centre from one point to another. One moving part can be left out. */
  sweep(out: Trace, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    hx: number, hy: number, hz: number, blocks: number, without = -1): Trace {
    return this.trace(out, x0, y0, z0, x1, y1, z1, hx, hy, hz, blocks, without)
  }

  private trace(out: Trace, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    hx: number, hy: number, hz: number, blocks: number | 'cover', without: number): Trace {
    clearTrace(out)
    this.fixed.sweep(out, x0, y0, z0, x1, y1, z1, hx, hy, hz, blocks)
    for (let i = 0; i < this.movers.length; i++) {
      if (blocks === 'cover' ? out.solid : out.inside && out.t === 0) break
      if (i === without) continue
      const pose = this.machine.poses[i], part = this.movers[i]
      const ax = x0 - pose.x, ay = y0 - pose.y, az = z0 - pose.z, bx = x1 - pose.x, by = y1 - pose.y, bz = z1 - pose.z
      if (part.misses(ax, ay, az, bx, by, bz, hx, hy, hz)) continue
      if (!pose.yaw) { part.sweep(out, ax, ay, az, bx, by, bz, hx, hy, hz, blocks, i); continue }
      // Turned parts see the box unturned. It is nearly round, so the difference stays small.
      const c = cos(pose.yaw), s = sin(pose.yaw)
      const t = out.t
      part.sweep(out, c * ax - s * az, ay, s * ax + c * az, c * bx - s * bz, by, s * bx + c * bz, hx, hy, hz, blocks, i)
      if (out.t < t) {
        const nx = out.nx, nz = out.nz
        out.nx = c * nx + s * nz; out.nz = c * nz - s * nx
      }
    }
    return out
  }

  ray(out: Trace, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, blocks: number = Blocks.shots): Trace {
    return this.sweep(out, x0, y0, z0, x1, y1, z1, 0, 0, 0, blocks)
  }

  private readonly probe = createTrace()

  /** True when nothing opaque lies between two points. */
  sees(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    const hit = this.ray(this.probe, x0, y0, z0, x1, y1, z1, Blocks.sight)
    return hit.t === 1 && !hit.inside
  }

  /** A look at a vertex in the picture. The simulation's `sees` leaves room for movement along a surface. */
  exposed(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    return !this.trace(this.probe, x0, y0, z0, x1, y1, z1, 0, 0, 0, 'cover', -1).solid
  }

  /** What stood in the way of the last looks of `glimpse`, the newest first. Places close together are mostly behind the same things, and those are quick to ask. */
  private readonly walls: { solid: Solid; mover: number }[] = []
  /** The places that may still show, each as its first number, and the box around some of them. */
  private readonly left: number[] = []
  private readonly low = [0, 0, 0]
  private readonly high = [0, 0, 0]

  /** A place on a figure that is `wanted` and that nothing opaque hides from (x, y, z), or -1. `places` has three numbers for each, and the first one is the most likely. */
  glimpse(x: number, y: number, z: number, places: ArrayLike<number>, wanted: Wanted): number {
    const { left, low, high } = this
    if (wanted(places[0], places[1], places[2]) && !this.hides(x, y, z, places[0], places[1], places[2])) return 0
    if (places.length <= 3) return -1
    left.length = 0
    for (let i = 3; i < places.length; i += 3) left.push(i)
    this.bound(places, 0, left.length)
    // Gets to know the walls that matter here.
    for (let i = 0; i < 8; i++) if (!this.hides(x, y, z, (i & 1 ? high : low)[0], (i & 2 ? high : low)[1], (i & 4 ? high : low)[2])) break
    return this.search(x, y, z, places, wanted, 0, left.length) / 3
  }

  /** Looks for a place in sight among those that are left, half by half. Answers its first number, or -3. */
  private search(x: number, y: number, z: number, places: ArrayLike<number>, wanted: Wanted, from: number, to: number): number {
    const { left, low, high } = this
    if (to - from > 12) {
      this.bound(places, from, to)
      if (this.behind(x, y, z)) return -3
      let k = 0, n = from
      for (let i = 1; i < 3; i++) if (high[i] - low[i] > high[k] - low[k]) k = i
      const middle = (low[k] + high[k]) / 2
      // Places that are all the same have no halves.
      if (middle > low[k]) {
        for (let i = from; i < to; i++) { const place = left[i]; if (places[place + k] < middle) { left[i] = left[n]; left[n++] = place } }
        const found = this.search(x, y, z, places, wanted, from, n)
        return found < 0 ? this.search(x, y, z, places, wanted, n, to) : found
      }
    }
    for (let n = from; n < to; n++) { const i = left[n]; if (wanted(places[i], places[i + 1], places[i + 2]) && !this.hides(x, y, z, places[i], places[i + 1], places[i + 2])) return i }
    return -3
  }

  private bound(places: ArrayLike<number>, from: number, to: number): void {
    const { left, low, high } = this
    low.fill(Infinity); high.fill(-Infinity)
    for (let n = from; n < to; n++) for (let k = 0; k < 3; k++) { const v = places[left[n] + k]; if (v < low[k]) low[k] = v; if (v > high[k]) high[k] = v }
  }
  /** True when one of the walls hides the whole box. What lies behind a convex solid is convex too, so the corners say it for all that is between them. */
  private behind(x: number, y: number, z: number): boolean {
    const { walls, low, high } = this
    for (const wall of walls) {
      let i = 0
      while (i < 8 && this.stops(wall, x, y, z, (i & 1 ? high : low)[0], (i & 2 ? high : low)[1], (i & 4 ? high : low)[2])) i++
      if (i === 8) return true
    }
    return false
  }
  private stops({ solid, mover }: { solid: Solid; mover: number }, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    if (mover < 0) return covers(solid, x0, y0, z0, x1, y1, z1)
    const { x, y, z, yaw } = this.machine.poses[mover], c = cos(yaw), s = sin(yaw), ax = x0 - x, az = z0 - z, bx = x1 - x, bz = z1 - z
    return covers(solid, c * ax - s * az, y0 - y, s * ax + c * az, c * bx - s * bz, y1 - y, s * bx + c * bz)
  }
  private hides(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    const { walls, probe } = this
    for (let i = 0; i < walls.length; i++) {
      const wall = walls[i]
      if (!this.stops(wall, x0, y0, z0, x1, y1, z1)) continue
      for (; i > 0; i--) walls[i] = walls[i - 1]
      walls[0] = wall
      return true
    }
    if (this.exposed(x0, y0, z0, x1, y1, z1)) return false
    if (probe.solid) { walls.unshift({ solid: probe.solid, mover: probe.mover }); if (walls.length > 4) walls.pop() }
    return true
  }

  /** True when a shot from the first point comes within `short` metres of the second. */
  open(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, short: number): boolean {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, far = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (far <= short) return true
    const k = (far - short) / far
    return this.ray(this.probe, x0, y0, z0, x0 + dx * k, y0 + dy * k, z0 + dz * k, Blocks.shots).t === 1
  }

  /** True when somebody at one place sees any part of a body at the other. */
  shows(a: Place, b: Place): boolean {
    const eye = a.y + (a.eye ?? body.eye), head = b.eye ?? body.eye
    for (const [x, z] of outline) for (const up of [0.1, head * 0.56, head, head + body.crown]) if (this.sees(a.x, eye, a.z, b.x + x, b.y + up, b.z + z)) return true
    return false
  }

  /** Height of the water above a point, or -Infinity outside any water box. */
  water(x: number, y: number, z: number): number {
    const boxes = this.level.water
    for (let i = 0; i < boxes.length; i++) {
      const { min, max } = boxes[i]
      if (x >= min[0] && x <= max[0] && z >= min[2] && z <= max[2] && y >= min[1] - 0.01 && y <= max[1]) return this.machine.water[i]
    }
    return -Infinity
  }

  /** Moves a point the way a part moved during the last step. */
  carry(mover: number, p: { x: number; y: number; z: number }): number {
    const from = this.before.poses[mover], to = this.machine.poses[mover]
    const turned = to.yaw - from.yaw
    const dx = p.x - from.x, dz = p.z - from.z
    const c = cos(turned), s = sin(turned)
    p.x = to.x + c * dx + s * dz
    p.y += to.y - from.y
    p.z = to.z + c * dz - s * dx
    return turned
  }
}
