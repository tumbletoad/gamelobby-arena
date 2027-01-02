import type { Level, Pose } from '../map/contract.ts'
import type { Space } from '../sim/space.ts'
import { cos, sin } from '../sim/math.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import { body, energy } from '../sim/tuning.ts'

// What bots know about the ground. Built from the level by build.ts, read here.
//
// Two layers. A fine grid of standable samples answers "can I walk straight from here to there".
// A coarse graph of nodes and links answers "how do I get there", as a field that points
// the way from everywhere at once, so a bot that is thrown off its route simply continues.

/** How a link is crossed. */
export const Way = { walk: 0, fall: 1, jump: 2, kick: 3, ram: 4, slug: 5, tether: 6 } as const
export const wayNames = ['walk', 'fall', 'jump', 'kick', 'ram', 'slug', 'tether'] as const

export interface NavData {
  version: number
  /** Fingerprint of the level and the movement numbers it was made from. */
  print: string
  cell: number
  /** Position of the first column, and the number of columns. */
  x: number; y: number; z: number
  nx: number; nz: number
  /** Samples per column. */
  counts: string
  /** Height above `y` in 1/128 m. */
  heights: string
  /** Bit per direction: walkable, and a drop. */
  open: string
  drop: string
  /** Node that owns the sample. The top bit marks places where one must stay low. */
  owner: string
  /** Samples where the machine throws one up, such as the foot of a vent. */
  gusts?: number[]
  /** Settings of the machine for which links were tried. */
  scenes: { poses: Pose[]; water: number[] }[]
  /** x, y, z in 1/64 m, base, scenes. */
  nodes: string
  /** Links per node, then to, way, need, risk, full, scenes, time, at. */
  degree: string
  links: string
  /** Points for kicks and tethers, in link order. */
  points: number[]
}

export const VERSION = 3
/** The energy with which a jump counts as one that does not need all of it: a little less than what a full one leaves. */
export const SOME = Math.floor(energy.full * 0.45)
export const NODE_BYTES = 8
export const LINK_BYTES = 8
/** Node positions rest on a mover or on the surface of a water box. */
export const STATIC = 0, MOVER = 1, WATER = 64

/**
 * How the half of one team becomes the half of the other. The sides in x always change. This is the factor for z:
 * -1 for half a turn, 1 for a mirror image. Spawns alone can fit both, so all solids count.
 */
export function halves({ solids, spawns }: Level): 1 | -1 {
  if (!spawns.some(s => s.team === 1)) return -1
  const same = (a: number, b: number) => Math.abs(a - b) < 0.02
  const [turned, mirrored] = [true, false].map(turn => solids.filter(a => solids.some(b => same(a.min[0], -b.max[0]) && same(a.max[0], -b.min[0]) && same(a.min[1], b.min[1]) && same(a.max[1], b.max[1]) &&
    (turn ? same(a.min[2], -b.max[2]) && same(a.max[2], -b.min[2]) : same(a.min[2], b.min[2]) && same(a.max[2], b.max[2])))).length)
  return mirrored > turned ? 1 : -1
}

export const around: [number, number][] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]
const directionOf = (dx: number, dz: number) => dz === 0 ? (dx > 0 ? 0 : 4) : dz > 0 ? 2 - dx : 6 + dx

export const pack = (bytes: Uint8Array): string => {
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}
const unpack = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0))

export interface Reach { x: number; y: number; z: number; /** Distance walked. */ far: number; /** Everything was walkable. */ whole: boolean; /** What ended it. */ end: 'none' | 'wall' | 'drop' }

const probe = createTrace()

export class Nav {
  readonly data: NavData
  readonly cell: number
  readonly start: Uint32Array
  readonly height: Float32Array
  readonly open: Uint8Array
  readonly drop: Uint8Array
  readonly owner: Uint16Array
  readonly low: Uint8Array
  private readonly gust: Uint8Array

  readonly size: number
  private readonly bx: Float32Array
  private readonly by: Float32Array
  private readonly bz: Float32Array
  readonly base: Uint8Array
  readonly nodeScenes: Uint8Array
  /** Where nodes are now. Those on moving parts follow them. */
  readonly x: Float32Array
  readonly y: Float32Array
  readonly z: Float32Array

  readonly count: number
  /** Links of node n are first[n] up to first[n + 1]. */
  readonly first: Uint32Array
  readonly from: Uint16Array
  readonly to: Uint16Array
  readonly way: Uint8Array
  /** 0 works from standing, 1 needs a run, 2 needs more than running speed. */
  readonly need: Uint8Array
  /** Tries out of four that failed at build time. */
  readonly risk: Uint8Array
  /** 1 for a jump that needs all the energy. The others work with `SOME`. */
  readonly full: Uint8Array
  readonly scenes: Uint8Array
  readonly time: Float32Array
  /** Distance from the start at which to leave the ground. */
  readonly at: Float32Array
  /** Index into points, or -1. */
  readonly point: Int32Array
  readonly points: number[]
  /** Links into node n are into[enter[n]] up to into[enter[n + 1]]. */
  readonly enter: Uint32Array
  readonly into: Uint32Array
  private readonly dynamic: number[] = []
  /** 1 where something throws one up, 2 beside such a place, 0 elsewhere. */
  readonly windy: Uint8Array

  /** The energy a link asks for when it leaves the ground. */
  energyOf(link: number): number { return this.way[link] < Way.jump || this.way[link] === Way.tether ? 0 : this.full[link] ? energy.full : SOME }

  constructor(data: NavData) {
    if (data.version !== VERSION) throw new Error('Navigation data has version ' + data.version)
    this.data = data
    this.cell = data.cell
    const counts = unpack(data.counts)
    this.start = new Uint32Array(counts.length + 1)
    for (let i = 0; i < counts.length; i++) this.start[i + 1] = this.start[i] + counts[i]
    const heights = new Uint16Array(unpack(data.heights).buffer)
    this.height = Float32Array.from(heights, h => data.y + h / 128)
    this.open = unpack(data.open)
    this.drop = unpack(data.drop)
    const owner = new Uint16Array(unpack(data.owner).buffer)
    this.owner = owner.map(o => o & 0x7fff)
    this.low = Uint8Array.from(owner, o => o >> 15)
    this.gust = new Uint8Array(owner.length)
    for (const s of data.gusts ?? []) this.gust[s] = 1

    const nodes = new DataView(unpack(data.nodes).buffer)
    const size = this.size = nodes.byteLength / NODE_BYTES
    const floats = () => new Float32Array(size)
    this.bx = floats(); this.by = floats(); this.bz = floats()
    this.base = new Uint8Array(size)
    this.nodeScenes = new Uint8Array(size)
    for (let i = 0; i < size; i++) {
      const o = i * NODE_BYTES
      this.bx[i] = nodes.getInt16(o, true) / 64
      this.by[i] = nodes.getInt16(o + 2, true) / 64
      this.bz[i] = nodes.getInt16(o + 4, true) / 64
      this.base[i] = nodes.getUint8(o + 6)
      this.nodeScenes[i] = nodes.getUint8(o + 7)
      if (this.base[i] !== STATIC) this.dynamic.push(i)
    }
    this.x = this.bx.slice(); this.y = this.by.slice(); this.z = this.bz.slice()

    const degree = unpack(data.degree)
    const links = new DataView(unpack(data.links).buffer)
    const count = this.count = links.byteLength / LINK_BYTES
    this.first = new Uint32Array(size + 1)
    for (let i = 0; i < size; i++) this.first[i + 1] = this.first[i] + degree[i]
    this.from = new Uint16Array(count); this.to = new Uint16Array(count)
    this.way = new Uint8Array(count); this.need = new Uint8Array(count); this.risk = new Uint8Array(count); this.full = new Uint8Array(count)
    this.scenes = new Uint8Array(count)
    this.time = new Float32Array(count); this.at = new Float32Array(count)
    this.point = new Int32Array(count).fill(-1)
    this.points = data.points
    let points = 0
    for (let n = 0; n < size; n++) for (let i = this.first[n]; i < this.first[n + 1]; i++) {
      const o = i * LINK_BYTES, kind = links.getUint8(o + 2)
      this.from[i] = n
      this.to[i] = links.getUint16(o, true)
      this.way[i] = kind & 7
      this.need[i] = kind >> 3 & 3
      this.risk[i] = kind >> 5 & 3
      this.full[i] = kind >> 7
      this.scenes[i] = links.getUint8(o + 3)
      this.time[i] = links.getUint16(o + 4, true) / 1000
      this.at[i] = links.getUint16(o + 6, true) / 1000
      if (this.way[i] === Way.kick || this.way[i] === Way.tether) { this.point[i] = points; points += 3 }
    }
    this.enter = new Uint32Array(size + 1)
    for (let i = 0; i < count; i++) this.enter[this.to[i] + 1]++
    for (let i = 0; i < size; i++) this.enter[i + 1] += this.enter[i]
    const fill = this.enter.slice()
    this.into = new Uint32Array(count)
    for (let i = 0; i < count; i++) this.into[fill[this.to[i]]++] = i
    this.windy = new Uint8Array(size)
    if (data.gusts) for (let i = 0; i < size; i++) {
      if (this.base[i] !== STATIC) continue
      if (this.blows(this.x[i], this.y[i], this.z[i])) this.windy[i] = 1
      else if ([[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]].some(([dx, dz]) => this.blows(this.x[i] + dx, this.y[i], this.z[i] + dz))) this.windy[i] = 2
    }
  }

  /** Whether something throws one up from the floor below this place. */
  blows(x: number, y: number, z: number): boolean {
    const s = this.near(x, y, z, 0.5, 14)
    return s >= 0 && this.gust[s] === 1
  }

  // The fine grid.

  column(x: number, z: number): number {
    const { data } = this
    const ix = Math.round((x - data.x) / data.cell), iz = Math.round((z - data.z) / data.cell)
    return ix < 0 || iz < 0 || ix >= data.nx || iz >= data.nz ? -1 : iz * data.nx + ix
  }

  /** The sample a runner at this place stands on or would fall onto, or -1. */
  sample(x: number, y: number, z: number, up = 0.55, down = 60): number {
    const column = this.column(x, z)
    if (column < 0) return -1
    let best = -1, high = -Infinity
    for (let i = this.start[column]; i < this.start[column + 1]; i++) {
      const h = this.height[i]
      if (h <= y + up && h > high && h >= y - down) { high = h; best = i }
    }
    return best
  }

  /** Like `sample`, but also looks one cell around when the place itself is no sample. */
  near(x: number, y: number, z: number, up = 0.55, down = 1.2): number {
    const own = this.sample(x, y, z, up, down)
    if (own >= 0) return own
    const c = this.cell
    let best = -1, least = Infinity
    for (let ring = 1; ring <= 2; ring++) {
      for (const [dx, dz] of around) {
        const s = this.sample(x + dx * c * ring, y, z + dz * c * ring, up, down)
        if (s < 0) continue
        const cost = Math.abs(this.height[s] - y) + ring * (dx && dz ? 0.7 : 0.5)
        if (cost < least) { least = cost; best = s }
      }
      if (best >= 0) return best
    }
    return -1
  }

  /** The sample next to another one in a direction, whether or not one can walk there. */
  beside(sample: number, column: number, dx: number, dz: number): number {
    const next = column + dz * this.data.nx + dx
    const h = this.height[sample]
    let best = -1, least = 0.75
    for (let i = this.start[next]; i < this.start[next + 1]; i++) {
      const d = Math.abs(this.height[i] - h)
      if (d < least) { least = d; best = i }
    }
    return best
  }

  private readonly reach: Reach = { x: 0, y: 0, z: 0, far: 0, whole: false, end: 'none' }

  /** Walks in a straight line over the grid until something is in the way. The result is reused. */
  walk(x0: number, y0: number, z0: number, x1: number, z1: number, calm = true): Reach {
    const { data, reach } = this
    reach.x = x0; reach.y = y0; reach.z = z0; reach.far = 0; reach.whole = false; reach.end = 'wall'
    let s = this.near(x0, y0, z0)
    if (s < 0) return reach
    const c = data.cell
    let ix = Math.round((x0 - data.x) / c), iz = Math.round((z0 - data.z) / c)
    const jx = Math.round((x1 - data.x) / c), jz = Math.round((z1 - data.z) / c)
    // The start may rest on a neighbouring column.
    if (this.sample(x0, y0, z0, 0.55, 1.2) !== s) {
      const col = this.columnOf(s)
      ix = col % data.nx; iz = (col - ix) / data.nx
    }
    const ddx = jx - ix, ddz = jz - iz
    const n = Math.max(Math.abs(ddx), Math.abs(ddz))
    let column = iz * data.nx + ix
    const sx = ix, sz = iz
    for (let i = 1; i <= n; i++) {
      const tx = sx + Math.round(ddx * i / n), tz = sz + Math.round(ddz * i / n)
      const dx = tx - ix, dz = tz - iz
      const d = directionOf(dx, dz)
      if (!(this.open[s] & 1 << d)) {
        reach.end = this.drop[s] & 1 << d ? 'drop' : 'wall'
        this.stop(reach, s, ix, iz, sx, sz)
        return reach
      }
      const next = this.beside(s, column, dx, dz)
      // Nobody walks into a vent by accident. Out of one is fine.
      if (next < 0 || (calm && this.gust[next] && !this.gust[s])) { this.stop(reach, s, ix, iz, sx, sz); return reach }
      s = next; ix = tx; iz = tz; column = iz * data.nx + ix
    }
    reach.x = x1; reach.z = z1; reach.y = this.height[s]
    reach.far = Math.sqrt((x1 - x0) * (x1 - x0) + (z1 - z0) * (z1 - z0))
    reach.whole = true; reach.end = 'none'
    return reach
  }

  private stop(reach: Reach, s: number, ix: number, iz: number, sx: number, sz: number) {
    const { data } = this
    reach.x = data.x + ix * data.cell; reach.z = data.z + iz * data.cell; reach.y = this.height[s]
    reach.far = Math.sqrt((ix - sx) * (ix - sx) + (iz - sz) * (iz - sz)) * data.cell
  }

  /** Metres from here in a direction until nothing throws one up any more. */
  outOfGust(x: number, y: number, z: number, ux: number, uz: number): number {
    for (let d = 0; d < 5; d += this.cell) {
      const s = this.near(x + ux * d, y, z + uz * d, 0.5, 14)
      if (s < 0 || !this.gust[s]) return d
    }
    return 5
  }

  /** Whether one can walk straight to a place at about this height. */
  direct(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    const end = this.near(x1, y1, z1), reach = this.walk(x0, y0, z0, x1, z1, end < 0 || !this.gust[end])
    return reach.whole && Math.abs(reach.y - y1) < 0.6
  }

  columnOf(sample: number): number {
    let low = 0, high = this.start.length - 1
    while (high - low > 1) { const mid = low + high >> 1; if (this.start[mid] <= sample) low = mid; else high = mid }
    return low
  }

  /** The node that stands for a place, or -1 in the air over nothing. */
  nodeAt(x: number, y: number, z: number, space?: Space, ride = -1): number {
    let best = -1, least = Infinity
    if (this.dynamic.length) {
      const surface = space ? space.water(x, y, z) : -Infinity
      // At the surface as well, unless the feet are on something.
      const swims = surface > y + 1 || (surface > y + 0.05 && this.near(x, y, z, 0.55, 0.9) < 0)
      if (ride >= 0 || swims) for (const n of this.dynamic) {
        if (!(this.nodeScenes[n] & this.bit)) continue
        if (ride >= 0 ? this.base[n] !== MOVER + ride : this.base[n] < WATER) continue
        const dx = this.x[n] - x, dy = (this.y[n] - y) * 1.5, dz = this.z[n] - z
        const d = dx * dx + dy * dy + dz * dz
        if (d < least) { least = d; best = n }
      }
      if (best >= 0 && least < 16) return best
    }
    let s = this.sample(x, y, z)
    // A place on a moving part. The fixed floor far below it is another place, and so is a part overhead.
    if (this.dynamic.length && (s < 0 || this.height[s] < y - 1)) {
      const on = this.nearest(x, y, z, 2.5, this.dynamic, y + 0.6)
      if (on >= 0) return on
    }
    if (s < 0) s = this.near(x, y, z, 0.9, 60)
    if (s >= 0 && this.owner[s] < this.size) return this.owner[s]
    return best >= 0 ? best : this.nearest(x, y, z, 4)
  }

  /** The nearest node that holds now, whatever is between. For places that belong to none, such as a gap beside a raft. */
  private nearest(x: number, y: number, z: number, within: number, among?: readonly number[], highest = Infinity): number {
    let best = -1, least = within * within
    for (let i = 0, all = among?.length ?? this.size; i < all; i++) {
      const n = among ? among[i] : i
      if (!(this.nodeScenes[n] & this.bit) || this.y[n] > highest) continue
      const dx = this.x[n] - x, dy = (this.y[n] - y) * 1.5, dz = this.z[n] - z, d = dx * dx + dy * dy + dz * dz
      if (d < least) { least = d; best = n }
    }
    return best
  }

  /**
   * Ears are off by up to `blur` metres to each side, so what was heard may lie inside a wall. Then the nearest place counts from which it can have come: ground at about this height
   * on which one can stand right now, no further off than the ears are. By true distance, whatever is between. Where one must stay low counts only when there is no other.
   * Null when the place itself will do: such ground is right here, or a floor further down with nothing between, or it is in the open beside a moving part. Null as well when there is no other place.
   */
  standing(x: number, y: number, z: number, blur: number, space: Space): { x: number; y: number; z: number } | null {
    const { data, start, height, low } = this, { cell, nx, nz } = data, own = this.sample(x, y, z), here = this.column(x, z)
    if (own >= 0 && height[own] > y - 1.6) {
      // The grid knows the middle of a column. Beside an edge or a wall this very point may have no room, and then that middle counts.
      if (this.holds(own, here, space)) return this.lands(x, height[own], z, low[own], space) ? null : this.middle(own, here)
    } else if (own >= 0 && this.owner[own] < this.size && space.sees(x, y + 0.3, z, x, height[own] + 0.3, z)) return null
    if (this.dynamic.length && this.nearest(x, y, z, 2.5, this.dynamic, y + 0.6) >= 0 && space.sees(x, y + 0.3, z, x, y + 1.5, z)) return null
    const most = blur + cell, ix = Math.round((x - data.x) / cell), iz = Math.round((z - data.z) / cell)
    // The best places and their distances squared, upright and low.
    const best = [-1, -1], least = [Infinity, Infinity]
    // No column of a ring is nearer than half a cell less than the ring.
    for (let ring = 1; (ring - 0.5) * cell < Math.min(most, Math.sqrt(least[0])); ring++) {
      for (let kz = -ring; kz <= ring; kz++) for (let kx = -ring; kx <= ring; kx += Math.abs(kz) === ring ? 1 : 2 * ring) {
        const jx = ix + kx, jz = iz + kz, dx = data.x + jx * cell - x, dz = data.z + jz * cell - z
        if (jx < 0 || jz < 0 || jx >= nx || jz >= nz || Math.abs(dx) > most || Math.abs(dz) > most) continue
        const column = jz * nx + jx
        for (let i = start[column]; i < start[column + 1]; i++) {
          const dy = height[i] - y, far = dx * dx + dy * dy + dz * dz, kind = low[i]
          if (dy < 0.55 && dy > -1.6 && far < least[kind] && this.holds(i, column, space)) { least[kind] = far; best[kind] = i }
        }
      }
    }
    const s = best[0] >= 0 ? best[0] : best[1]
    return s < 0 ? null : this.middle(s, this.columnOf(s))
  }
  /** A sample as a place. */
  private middle(sample: number, column: number): { x: number; y: number; z: number } {
    const { data } = this
    return { x: data.x + column % data.nx * data.cell, y: this.height[sample], z: data.z + Math.floor(column / data.nx) * data.cell }
  }
  /** Whether one can stand in the middle of a sample as things are right now: a way leads there, it is not deep under water, and there is room for a body, also between moving parts. */
  private holds(sample: number, column: number, space: Space): boolean {
    const node = this.owner[sample]
    if (node >= this.size || !(this.nodeScenes[node] & this.bit)) return false
    const { x, y, z } = this.middle(sample, column), half = (this.low[sample] ? body.low : body.tall) / 2
    return space.water(x, y, z) <= y + 1.25 && !space.sweep(probe, x, y + 0.02 + half, z, x, y + 0.02 + half, z, body.half, half, body.half, Blocks.runners).inside
  }
  /** Whether a body that comes down at this very point stands there, about as high as the ground around it. On a ramp that is not the height of the middle. */
  private lands(x: number, y: number, z: number, low: number, space: Space): boolean {
    const half = (low ? body.low : body.tall) / 2, t = space.sweep(probe, x, y + 0.3 + half, z, x, y - 0.3 + half, z, body.half, half, body.half, Blocks.runners)
    return t.t < 1 && !t.inside
  }

  // The machine.

  /** Bit of the scene that is nearest to the state of the machine. */
  bit = 1
  scene = 0

  /** Moves nodes with the machine. Returns true when another set of links holds. */
  follow(space: Space): boolean {
    const { poses, water } = space.machine
    for (const n of this.dynamic) {
      const base = this.base[n]
      if (base >= WATER) { this.y[n] = water[base - WATER] + this.by[n]; continue }
      const pose = poses[base - MOVER]
      const c = cos(pose.yaw), s = sin(pose.yaw)
      this.x[n] = pose.x + c * this.bx[n] + s * this.bz[n]
      this.y[n] = pose.y + this.by[n]
      this.z[n] = pose.z + c * this.bz[n] - s * this.bx[n]
    }
    const { scenes } = this.data
    if (scenes.length < 2) return false
    let best = this.scene, least = Infinity
    scenes.forEach((scene, i) => {
      let sum = i === this.scene ? -0.05 : 0
      scene.poses.forEach((pose, k) => {
        const now = poses[k]
        const turn = Math.abs(sin((now.yaw - pose.yaw) / 2))
        sum += Math.abs(now.x - pose.x) + Math.abs(now.y - pose.y) + Math.abs(now.z - pose.z) + turn * 3
      })
      scene.water.forEach((height, k) => { if (Number.isFinite(height) || Number.isFinite(water[k])) sum += Math.min(20, Math.abs(water[k] - height)) })
      if (sum < least) { least = sum; best = i }
    })
    if (best === this.scene) return false
    this.scene = best
    this.bit = 1 << best
    return true
  }
}
