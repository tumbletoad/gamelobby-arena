/** Sweeps boxes and rays through convex solids. A ray is a box without a size. */

export type Surface = 'concrete' | 'tile' | 'iron' | 'grate' | 'stone' | 'sand' | 'wood' | 'glass' | 'rubber'

export const Blocks = { runners: 1, shots: 2, sight: 4, all: 7 } as const

export interface Solid {
  /** Outward planes, four numbers each: nx, ny, nz, d with n·p <= d inside. */
  planes: number[]
  /** The first `faces` planes are visible faces. The rest only make box sweeps exact at edges. */
  faces: number
  min: [number, number, number]
  max: [number, number, number]
  surface: Surface
  blocks: number
  /** Free label for the art recipe and for tests. */
  name?: string
}

export interface Trace {
  /** Fraction of the path that is free. 1 means nothing was hit. */
  t: number
  nx: number; ny: number; nz: number
  /** The path begins inside a solid. */
  inside: boolean
  /** The box begins beside the surface that was hit and not in front of it, so it meets an edge. */
  edge: boolean
  solid: Solid | null
  /** Index of the moving part that was hit, or -1. */
  mover: number
}

export function createTrace(): Trace {
  return { t: 1, nx: 0, ny: 0, nz: 0, inside: false, edge: false, solid: null, mover: -1 }
}

export function clearTrace(out: Trace): Trace {
  out.t = 1; out.nx = out.ny = out.nz = 0; out.inside = out.edge = false; out.solid = null; out.mover = -1
  return out
}

/** A sweep stops this far from a surface. Larger than the rounding of positions. */
export const SKIN = 1 / 256

interface Node { min: number[]; max: number[]; left: Node | null; right: Node | null; solids: Solid[] }

function build(solids: Solid[]): Node {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (const s of solids) for (let i = 0; i < 3; i++) {
    min[i] = Math.min(min[i], s.min[i]); max[i] = Math.max(max[i], s.max[i])
  }
  if (solids.length <= 4) return { min, max, left: null, right: null, solids }
  let axis = 0
  for (let i = 1; i < 3; i++) if (max[i] - min[i] > max[axis] - min[axis]) axis = i
  const sorted = [...solids].sort((a, b) => a.min[axis] + a.max[axis] - b.min[axis] - b.max[axis])
  const half = sorted.length >> 1
  return { min, max, left: build(sorted.slice(0, half)), right: build(sorted.slice(half)), solids: [] }
}

export class SolidSet {
  readonly solids: Solid[]
  private readonly root: Node | null
  private readonly stack: Node[] = []
  /** The upright cylinder around the origin that holds everything, however it is turned. */
  private radius = 0
  private low = Infinity
  private high = -Infinity

  constructor(solids: Solid[]) {
    this.solids = solids
    this.root = solids.length ? build(solids) : null
    for (const { min, max } of solids) {
      const x = Math.max(Math.abs(min[0]), Math.abs(max[0])), z = Math.max(Math.abs(min[2]), Math.abs(max[2]))
      this.radius = Math.max(this.radius, Math.sqrt(x * x + z * z))
      this.low = Math.min(this.low, min[1]); this.high = Math.max(this.high, max[1])
    }
  }

  /** A quick test that never turns anything. True when a path cannot meet any solid. The sweep turns the box with the part, so its corner may point at the part. */
  misses(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, hx: number, hy: number, hz: number): boolean {
    const r = this.radius + Math.sqrt(hx * hx + hz * hz) + SKIN * 2
    return Math.min(x0, x1) > r || Math.max(x0, x1) < -r || Math.min(z0, z1) > r || Math.max(z0, z1) < -r ||
      Math.min(y0, y1) - hy - SKIN * 2 > this.high || Math.max(y0, y1) + hy + SKIN * 2 < this.low
  }

  /** Improves `out` when something is nearer than what it already holds. Points are box centres. */
  sweep(out: Trace, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    hx: number, hy: number, hz: number, blocks: number, mover = -1): void {
    if (!this.root) return
    const lx = Math.min(x0, x1) - hx - SKIN, ly = Math.min(y0, y1) - hy - SKIN, lz = Math.min(z0, z1) - hz - SKIN
    const ux = Math.max(x0, x1) + hx + SKIN, uy = Math.max(y0, y1) + hy + SKIN, uz = Math.max(z0, z1) + hz + SKIN
    const stack = this.stack
    let length = 1
    stack[0] = this.root
    while (length) {
      const node = stack[--length]
      if (node.min[0] > ux || node.max[0] < lx || node.min[1] > uy || node.max[1] < ly ||
          node.min[2] > uz || node.max[2] < lz) continue
      if (!rayMeets(node, x0, y0, z0, x1, y1, z1, hx, hy, hz, out.t)) continue
      if (node.left) { stack[length++] = node.left; stack[length++] = node.right!; continue }
      for (const solid of node.solids) {
        if (!(solid.blocks & blocks)) continue
        if (solid.min[0] > ux || solid.max[0] < lx || solid.min[1] > uy || solid.max[1] < ly ||
            solid.min[2] > uz || solid.max[2] < lz) continue
        clip(out, solid, x0, y0, z0, x1, y1, z1, hx, hy, hz, mover)
        if (out.inside && out.t === 0) return
      }
    }
  }
}

function rayMeets(node: Node, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
  hx: number, hy: number, hz: number, limit: number): boolean {
  let near = 0, far = limit
  for (let i = 0; i < 3; i++) {
    const p = i === 0 ? x0 : i === 1 ? y0 : z0
    const d = (i === 0 ? x1 : i === 1 ? y1 : z1) - p
    const h = (i === 0 ? hx : i === 1 ? hy : hz) + SKIN * 2
    const low = node.min[i] - h, high = node.max[i] + h
    if (Math.abs(d) < 1e-12) { if (p < low || p > high) return false; continue }
    const a = (low - p) / d, b = (high - p) / d
    near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b))
    if (near > far) return false
  }
  return true
}

/** True when this solid alone stands between two points. Finds what `clip` does for a ray, and leaves out where. */
export function stops({ planes }: Solid, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  let enter = -Infinity, leave = 1, outside = false
  for (let i = 0; i < planes.length; i += 4) {
    const px = planes[i], py = planes[i + 1], pz = planes[i + 2], d = planes[i + 3]
    const a = px * x0 + py * y0 + pz * z0 - d, b = px * x1 + py * y1 + pz * z1 - d
    if (a > 0) {
      if (b >= SKIN / 2 || b >= a - 1e-6) return false
      outside = true
      const f = (a - SKIN) / (a - b)
      if (f > enter) enter = f
    } else if (b > 0) {
      const f = (a + SKIN) / (a - b)
      if (f < leave) leave = f
    }
  }
  return !outside || enter < leave
}

/** True when this solid hides one point from another by more than its skin. So whatever lies between points that it covers stands behind it for `stops` as well. */
export function covers({ planes }: Solid, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  let enter = -Infinity, leave = 1
  for (let i = 0; i < planes.length; i += 4) {
    const px = planes[i], py = planes[i + 1], pz = planes[i + 2], d = planes[i + 3] - SKIN
    const a = px * x0 + py * y0 + pz * z0 - d, b = px * x1 + py * y1 + pz * z1 - d
    if (a > 0) {
      if (b >= 0) return false
      const f = a / (a - b)
      if (f > enter) enter = f
    } else if (b > 0) {
      const f = a / (a - b)
      if (f < leave) leave = f
    }
  }
  return enter < leave
}

function clip(out: Trace, solid: Solid, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
  hx: number, hy: number, hz: number, mover: number): void {
  const planes = solid.planes
  let enter = -Infinity, leave = 1, nx = 0, ny = 0, nz = 0
  let outside = 0, getsOut = false
  for (let i = 0; i < planes.length; i += 4) {
    const px = planes[i], py = planes[i + 1], pz = planes[i + 2]
    const d = planes[i + 3] + Math.abs(px) * hx + Math.abs(py) * hy + Math.abs(pz) * hz
    const a = px * x0 + py * y0 + pz * z0 - d
    const b = px * x1 + py * y1 + pz * z1 - d
    if (b > 0) getsOut = true
    if (a > 0) outside++
    // Stops at the full skin, but only when half of it would be lost. Gliding along a surface stays free.
    // The small margin is for a velocity laid along a slope, which float rounding can tilt into it.
    if (a > 0 && (b >= SKIN / 2 || b >= a - 1e-6)) return
    if (a <= 0 && b <= 0) continue
    if (a > b) {
      // Not cut off at zero here: at the foot of a ramp the box may already be within the skin of
      // two planes, and the one it reached last is the one it stands against.
      const f = (a - SKIN) / (a - b)
      if (f > enter) { enter = f; nx = px; ny = py; nz = pz }
    } else {
      const f = Math.min(1, (a + SKIN) / (a - b))
      if (f < leave) leave = f
    }
  }
  if (!outside) {
    out.inside = true
    if (!getsOut) { out.t = 0; out.solid = solid; out.mover = mover }
    return
  }
  if (enter < leave && enter < out.t) {
    // Of two solids within the skin the one in front counts. The top of a sill may not hold somebody whom the pier beside it keeps off it.
    const edge = outside > 1
    if (edge && !out.t && !out.edge) return
    out.t = Math.max(0, enter); out.nx = nx; out.ny = ny; out.nz = nz; out.edge = edge; out.solid = solid; out.mover = mover
  }
}
