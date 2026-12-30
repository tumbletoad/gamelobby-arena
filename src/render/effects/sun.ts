// How much of the sun reaches smoke and dust. The processor asks the walls of the simulation once per burst, so the card has nothing to look up and nothing that could differ between drivers.
import type { Trace } from '../../sim/solids.ts'
import { Blocks, createTrace } from '../../sim/solids.ts'
import type { Space } from '../../sim/space.ts'

/** Light around a place, laid as one slope through the answers of a few points. */
interface Patch { x: number; y: number; z: number; reach: number; until: number; mean: number; gx: number; gy: number; gz: number }

/** Metres to the sky. */
const FAR = 90
/** Seconds that the answers hold. A runner who fires all the time asks four times a second. */
const HOLD = 0.25
/** Metres around a small puff that share one answer. */
const SMALL = 0.45
/** Bursts closer together than this many metres share one as well. */
const SAME = 1
/** Points at a distance of 1, turned a little, so that the edge of a building never runs through several of them at once. */
const points = (corners: number[][]) => corners.map(([x, y, z]) => {
  const far = Math.hypot(x!, y!, z!), a = 0.31, b = 0.47, u = x! * Math.cos(a) - z! * Math.sin(a), w = x! * Math.sin(a) + z! * Math.cos(a)
  return [(u * Math.cos(b) - y! * Math.sin(b)) / far, (u * Math.sin(b) + y! * Math.cos(b)) / far, w / far] as const
})
/** Corners of an icosahedron. They lie the same in all directions, so nothing leans to a side. */
const twelve = points([-1, 1].flatMap(a => [-1.618034, 1.618034].flatMap(b => [[0, a, b], [a, b, 0], [b, 0, a]])))
/** Four of the corners of a cube, for what is small and for every burst but the first in one picture. */
const four = points([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]])

export class Sun {
  /** Both are set before every event and update. */
  space: Space | null = null
  time = 0
  /** Rays asked so far. For tests and for measuring. */
  asked = 0
  private readonly towards: { x: number; y: number; z: number }
  private readonly patches: Patch[] = Array.from({ length: 32 }, () => ({ x: 0, y: 0, z: 0, reach: 0, until: -1e9, mean: 1, gx: 0, gy: 0, gz: 0 }))
  private last = 0
  /** When the last burst got all its points. */
  private full = -Infinity
  private readonly trace: Trace = createTrace()
  private readonly answers = new Float64Array(12)

  /** `towards` points at the sun and may change. */
  constructor(towards: { x: number; y: number; z: number }) { this.towards = towards }

  /** 0 in the shade, 1 in the sun. Close to an earlier question it costs nothing. */
  at(x: number, y: number, z: number): number {
    if (!this.space) return 1
    // The latest first, because a blast lays its light before it throws its smoke.
    for (let i = 0; i < this.patches.length; i++) {
      const p = this.patches[(this.last - i + this.patches.length) % this.patches.length]!
      if (!this.holds(p)) continue
      const dx = x - p.x, dy = y - p.y, dz = z - p.z, reach = p.reach * 1.6
      if (dx * dx + dy * dy + dz * dz < reach * reach) return shade(p, dx, dy, dz)
    }
    this.lay(x, y, z, SMALL, four)
    return this.patches[this.last]!.mean
  }

  /** Asks for a whole burst, `reach` metres around its middle. */
  burst(x: number, y: number, z: number, reach: number): void {
    if (this.patches.some(p => p.reach > SMALL && this.holds(p) && Math.hypot(x - p.x, y - p.y, z - p.z) < SAME)) return
    // Several bursts in one picture would cost too much at once. Four points find the shade as well, only its edge lies less exactly.
    this.lay(x, y, z, reach, this.full === this.time ? four : twelve)
    this.full = this.time
  }

  /** The sun at one point, for something as thin as a trail. Below zero inside a wall, where there is no answer. */
  point(x: number, y: number, z: number): number { return this.space ? this.free(x, y, z) : 1 }

  private holds(p: Patch): boolean { return p.until >= this.time && p.until <= this.time + HOLD }

  private lay(x: number, y: number, z: number, reach: number, asks: typeof four): void {
    const { answers } = this
    const p = this.patches[this.last = (this.last + 1) % this.patches.length]!
    p.x = x; p.y = y; p.z = z; p.reach = reach; p.until = this.time + HOLD; p.mean = 1; p.gx = p.gy = p.gz = 0
    let count = 0, sum = 0, mx = 0, my = 0, mz = 0
    asks.forEach(([a, b, c], i) => {
      const free = answers[i] = this.reaches(x, y, z, x + a * reach, y + b * reach, z + c * reach) ? this.free(x + a * reach, y + b * reach, z + c * reach) : -1
      if (free >= 0) { count++; sum += free; mx += a; my += b; mz += c }
    })
    // Walls all around. The middle itself is the only one left to ask.
    if (!count) { p.mean = Math.max(0, this.free(x, y, z)); return }
    const mean = sum / count
    mx /= count; my /= count; mz /= count
    let xx = 0, yy = 0, zz = 0, sx = 0, sy = 0, sz = 0
    asks.forEach(([a, b, c], i) => {
      if (answers[i]! < 0) return
      const s = answers[i]! - mean, dx = a - mx, dy = b - my, dz = c - mz
      xx += dx * dx; yy += dy * dy; zz += dz * dz; sx += s * dx; sy += s * dy; sz += s * dz
    })
    // Light spreads in smoke, so the slope is less steep than the edge of the shadow.
    const soft = 0.75 / reach
    p.gx = xx > 0.3 ? sx / xx * soft : 0; p.gy = yy > 0.3 ? sy / yy * soft : 0; p.gz = zz > 0.3 ? sz / zz * soft : 0
    // From the middle of the points that count back to the middle of the burst.
    p.mean = mean - (p.gx * mx + p.gy * my + p.gz * mz) * reach
  }

  /** Whether smoke gets from the middle to a point. What lies behind a wall or under the floor says nothing about it. */
  private reaches(x: number, y: number, z: number, tx: number, ty: number, tz: number): boolean {
    this.asked++
    this.space!.ray(this.trace, x, y, z, tx, ty, tz, Blocks.shots)
    return this.trace.t === 1
  }

  /**
   * A grating lets half of the light through and a window or a glass roof all of it. A pane that stands upright and blocks sight is a mirror.
   * Below zero inside a wall, where there is no answer. At most two rays.
   */
  private free(x: number, y: number, z: number): number {
    const { trace, towards } = this, tx = x + towards.x * FAR, ty = y + towards.y * FAR, tz = z + towards.z * FAR
    this.asked++
    this.space!.ray(trace, x, y, z, tx, ty, tz, Blocks.shots)
    if (trace.inside) return -1
    if (trace.t === 1) return 1
    const grate = trace.solid?.surface === 'grate'
    if (!grate && trace.solid?.surface !== 'glass') return 0
    // Something that lets light through. What stands behind it?
    this.asked++
    this.space!.ray(trace, x, y, z, tx, ty, tz, Blocks.sight)
    const { surface } = trace.solid ?? {}
    if (trace.t < 1 && surface !== 'grate' && !(surface === 'glass' && trace.ny < -0.3)) return 0
    return grate || surface === 'grate' ? 0.5 : 1
  }
}

const shade = (p: Patch, dx: number, dy: number, dz: number): number => Math.min(1, Math.max(0, p.mean + p.gx * dx + p.gy * dy + p.gz * dz))
