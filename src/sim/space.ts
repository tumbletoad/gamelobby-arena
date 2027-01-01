import type { Level, Machine } from '../map/contract.ts'
import { Blocks, SolidSet, clearTrace, createTrace, type Trace } from './solids.ts'
import { cos, sin } from './math.ts'
import { body } from './tuning.ts'

interface Place { x: number; y: number; z: number; low?: boolean }
const outline = [[0, 0], [body.half, body.half], [-body.half, body.half], [body.half, -body.half], [-body.half, -body.half]]
const standing = [0.1, 0.9, body.eye, body.tall], crouching = [0.1, 0.5, body.eyeLow, body.low]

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
    clearTrace(out)
    this.fixed.sweep(out, x0, y0, z0, x1, y1, z1, hx, hy, hz, blocks)
    for (let i = 0; i < this.movers.length; i++) {
      if (out.inside && out.t === 0) break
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

  /** True when a shot from the first point comes within `short` metres of the second. */
  open(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, short: number): boolean {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, far = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (far <= short) return true
    const k = (far - short) / far
    return this.ray(this.probe, x0, y0, z0, x0 + dx * k, y0 + dy * k, z0 + dz * k, Blocks.shots).t === 1
  }

  /** True when somebody at one place sees any part of a body at the other. Both may be `low`. */
  shows(a: Place, b: Place): boolean {
    const eye = a.y + (a.low ? body.eyeLow : body.eye)
    for (const [x, z] of outline) for (const up of b.low ? crouching : standing) if (this.sees(a.x, eye, a.z, b.x + x, b.y + up, b.z + z)) return true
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
