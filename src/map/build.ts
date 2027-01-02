import { Blocks, type Solid, type Surface } from '../sim/solids.ts'
import type { ItemKind, Level, Point } from './contract.ts'

// Used at build time by the layout of each map. Turns simple shapes into exact convex solids.

export interface Look { surface?: Surface; blocks?: number; name?: string }

const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: Point): Point | null => {
  const size = Math.sqrt(dot(a, a))
  return size < 1e-9 ? null : [a[0] / size, a[1] / size, a[2] / size]
}
const tidy = (v: number) => Math.abs(v) < 1e-12 ? 0 : Math.abs(v - Math.round(v)) < 1e-12 ? Math.round(v) : v

/** The convex hull of a few points, with the extra planes that make box sweeps exact at edges. */
export function hull(points: Point[], look: Look = {}): Solid {
  const planes: { n: Point; d: number }[] = []
  const known = (n: Point, d: number) => planes.some(p => dot(p.n, n) > 0.999999 && Math.abs(p.d - d) < 1e-4)
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) for (let k = j + 1; k < points.length; k++) {
    const n = unit(cross(sub(points[j], points[i]), sub(points[k], points[i])))
    if (!n) continue
    for (const sign of [1, -1]) {
      const m: Point = [tidy(n[0] * sign), tidy(n[1] * sign), tidy(n[2] * sign)]
      const d = dot(m, points[i])
      if (points.every(p => dot(m, p) <= d + 1e-6) && !known(m, d)) planes.push({ n: m, d })
    }
  }
  if (planes.length < 4) throw new Error('A solid needs volume: ' + (look.name ?? JSON.stringify(points)))
  const faces = planes.length
  const min: Point = [Infinity, Infinity, Infinity], max: Point = [-Infinity, -Infinity, -Infinity]
  for (const p of points) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], p[i]); max[i] = Math.max(max[i], p[i]) }
  const bevel = (n: Point | null) => {
    if (!n) return
    const m: Point = [tidy(n[0]), tidy(n[1]), tidy(n[2])]
    const d = Math.max(...points.map(p => dot(m, p)))
    if (!planes.some(p => dot(p.n, m) > 0.99999)) planes.push({ n: m, d })
  }
  const axes: Point[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (const axis of axes) { bevel(axis); bevel([-axis[0], -axis[1], -axis[2]]) }
  const edges: Point[] = []
  for (let i = 0; i < faces; i++) for (let j = i + 1; j < faces; j++) {
    const shared = points.filter(p => Math.abs(dot(planes[i].n, p) - planes[i].d) < 1e-5 && Math.abs(dot(planes[j].n, p) - planes[j].d) < 1e-5)
    if (shared.length >= 2) edges.push(sub(shared[1], shared[0]))
  }
  // A separating plane of a box and a hull may hold one edge of each. Keep those that touch the hull in an edge.
  for (const edge of edges) for (const axis of axes) for (const sign of [1, -1]) {
    const n = unit(cross(edge, axis))
    if (!n) continue
    const m: Point = [n[0] * sign, n[1] * sign, n[2] * sign]
    const d = Math.max(...points.map(p => dot(m, p)))
    if (points.filter(p => dot(m, p) > d - 1e-5).length >= 2) bevel(m)
  }
  return {
    planes: planes.flatMap(p => [...p.n, p.d]), faces, min, max,
    surface: look.surface ?? 'concrete', blocks: look.blocks ?? Blocks.all, ...(look.name && { name: look.name }),
  }
}

export class LevelBuilder {
  readonly solids: Solid[] = []
  private readonly limitList: Solid[] = []
  private readonly movers: Level['movers'] = []
  private readonly pools: Level['water'] = []
  private readonly spawnList: Level['spawns'] = []
  private readonly freeList: Level['spawns'] = []
  private readonly itemList: Level['items'] = []
  private readonly markList: Level['marks'] = {}
  private target = this.solids

  add(solid: Solid): Solid { this.target.push(solid); return solid }

  /** A box between two corners. */
  box(a: Point, b: Point, look: Look = {}): Solid {
    const lo = a.map((v, i) => Math.min(v, b[i])), hi = a.map((v, i) => Math.max(v, b[i]))
    const points: Point[] = []
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) points.push([x, y, z])
    return this.add(hull(points, look))
  }

  hull(points: Point[], look: Look = {}): Solid { return this.add(hull(points, look)) }

  /** An upright column over a convex outline of [x, z] pairs. */
  prism(outline: [number, number][], bottom: number, top: number, look: Look = {}): Solid {
    return this.add(hull(outline.flatMap(([x, z]): Point[] => [[x, bottom, z], [x, top, z]]), look))
  }

  /** A floor strip from one height to another. `from` and `to` are the centres of its ends on the surface. */
  ramp(from: Point, to: Point, width: number, thickness: number, look: Look = {}): Solid {
    const dx = to[0] - from[0], dz = to[2] - from[2]
    const size = Math.sqrt(dx * dx + dz * dz)
    const sx = -dz / size * width / 2, sz = dx / size * width / 2
    const points: Point[] = []
    for (const p of [from, to]) for (const side of [1, -1]) for (const depth of [0, thickness])
      points.push([p[0] + sx * side, p[1] - depth, p[2] + sz * side])
    return this.add(hull(points, look))
  }

  /** A round column or tank as a prism with many sides. */
  cylinder(x: number, z: number, radius: number, bottom: number, top: number, sides = 12, look: Look = {}): Solid {
    const outline = Array.from({ length: sides }, (_, i): [number, number] => {
      const a = (i + 0.5) / sides * Math.PI * 2, r = radius / Math.cos(Math.PI / sides)
      return [x + Math.cos(a) * r, z + Math.sin(a) * r]
    })
    return this.prism(outline, bottom, top, look)
  }

  /** Solids added inside `make` belong to a moving part and are placed around its pivot. */
  mover(id: string, make: () => void): void {
    const solids: Solid[] = []
    this.into(solids, make)
    this.movers.push({ id, solids })
  }

  /** Solids added inside `make` hold back nothing but the camera of a viewer. */
  limits(make: () => void): void { this.into(this.limitList, make) }

  private into(solids: Solid[], make: () => void): void {
    this.target = solids
    try { make() } finally { this.target = this.solids }
  }

  water(id: string, min: Point, max: Point): void { this.pools.push({ id, min, max }) }
  spawn(at: Point, yaw: number, team = -1, opening = false): void { this.spawnList.push({ at, yaw, team, ...(opening && { opening }) }) }
  /** A place to return to when only kills count. The team of the map plays no part. */
  free(at: Point, yaw: number): void { this.freeList.push({ at, yaw, team: -1 }) }
  /** `wait` in steps, where it should return at another time than elsewhere. */
  item(kind: ItemKind, at: Point, wait?: number): void { this.itemList.push({ kind, at, ...(wait !== undefined && { wait }) }) }
  mark(name: string, at: Point, more: { size?: Point; yaw?: number } = {}): void { this.markList[name] = { at, ...more } }

  finish(floor: number): Level {
    const min: Point = [Infinity, Infinity, Infinity], max: Point = [-Infinity, -Infinity, -Infinity]
    for (const s of this.solids) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], s.min[i]); max[i] = Math.max(max[i], s.max[i]) }
    return {
      solids: this.solids, ...(this.limitList.length && { limits: this.limitList }), movers: this.movers, water: this.pools, spawns: this.spawnList, ...(this.freeList.length && { free: this.freeList }),
      items: this.itemList, marks: this.markList, min, max, floor,
    }
  }
}
