import { Blocks, createTrace } from '../sim/solids.ts'
import type { Space } from '../sim/space.ts'
import { TICK, energy } from '../sim/tuning.ts'
import { Nav, STATIC, Way, halves } from './nav.ts'

// Ways to a goal, as a field over all nodes. Fields are shared by all bots, made a little per
// step and kept, because items and goals of the map are asked for again and again.

export interface Field {
  key: number
  goal: number
  /** Seconds to the goal, or Infinity. */
  dist: Float32Array
  /** Link to take from each node, or -1. */
  next: Int32Array
  ready: boolean
  used: number
  epoch: number
}

/** What a runner can use on the way. */
export const Can = { ram: 1, slug: 2, hard: 4 } as const
const KINDS = 8
/** What a jump and a ledge take, in metres. */
const HIGHEST = 1.7
/** Bots prefer slightly different ways, so they do not walk in a row. */
export const TASTES = 3

const extra = [0, 0.02, 0.06, 0.3, 0.7, 2.6, 0.6]

export class Routes {
  readonly nav: Nav
  private readonly space: Space
  private readonly fields = new Map<number, Field>()
  private readonly queue: Field[] = []
  private readonly costs = new Map<number, Float32Array>()
  private epoch = 0
  private clock = 0
  /** Walks that a moving part can shut, and which are shut now. Parts turn one by one, so whole states of the machine do not tell. */
  private readonly gates: number[] = []
  private readonly gated: Uint8Array
  /** Jumps to or from a part that moves up and down. Between two known states of the machine the step may be too high. */
  private readonly steps: Uint8Array
  private readonly shut: Uint8Array
  private readonly probe = createTrace()
  private gateAt = 0
  private changed = false
  private rest = 0
  private readonly limit: number

  // The search that is under way.
  private active: Field | null = null
  private heap: Int32Array
  private heapCost: Float32Array
  private heapSize = 0

  /** What the half of the other team does to z. */
  private readonly across: 1 | -1

  constructor(nav: Nav, space: Space, limit = 220) {
    this.nav = nav
    this.space = space
    this.limit = limit
    this.across = halves(space.level)
    this.heap = new Int32Array(nav.count + 16)
    this.heapCost = new Float32Array(nav.count + 16)
    this.lack = new Float32Array(nav.size)
    this.nav.follow(space)
    this.gated = new Uint8Array(nav.count); this.shut = new Uint8Array(nav.count); this.steps = new Uint8Array(nav.count)
    this.findGates()
    for (const link of this.gates) this.shut[link] = this.blocked(link) ? 1 : 0
  }

  private findGates() {
    const { nav, space } = this, { movers } = space.level
    const parts = movers.flatMap((m, i) => {
      let radius = 0
      for (const { min, max } of m.solids) radius = Math.max(radius, Math.hypot(Math.max(Math.abs(min[0]), Math.abs(max[0])), Math.max(Math.abs(min[2]), Math.abs(max[2]))))
      return [space.machine.poses[i], ...nav.data.scenes.map(s => s.poses[i])].filter(Boolean).map(p => ({ x: p.x, z: p.z, radius: radius + 0.6 }))
    })
    for (let k = 0; k < nav.count; k++) {
      const a = nav.from[k], b = nav.to[k]
      if (nav.way[k] === Way.jump && (nav.base[a] !== STATIC || nav.base[b] !== STATIC)) { this.gates.push(k); this.steps[k] = 1; continue }
      if (nav.way[k] !== Way.walk || nav.base[a] !== STATIC || nav.base[b] !== STATIC) continue
      const dx = nav.x[b] - nav.x[a], dz = nav.z[b] - nav.z[a], size = dx * dx + dz * dz || 1
      if (!parts.some(p => {
        const t = Math.min(1, Math.max(0, ((p.x - nav.x[a]) * dx + (p.z - nav.z[a]) * dz) / size))
        return Math.hypot(nav.x[a] + dx * t - p.x, nav.z[a] + dz * t - p.z) < p.radius
      })) continue
      this.gates.push(k); this.gated[k] = 1
    }
  }

  private blocked(link: number): boolean {
    const { nav, probe } = this, a = nav.from[link], b = nav.to[link]
    if (this.steps[link]) return nav.y[b] - nav.y[a] > HIGHEST
    this.space.sweep(probe, nav.x[a], nav.y[a] + 1.2, nav.z[a], nav.x[b], nav.y[b] + 1.2, nav.z[b], 0.4, 0.3, 0.4, Blocks.runners)
    return (probe.t < 1 || probe.inside) && probe.mover >= 0
  }

  /** Follows the machine. Fields made for another state of it are made again when asked for. */
  update(): void {
    // All gates within half a second.
    for (let i = Math.ceil(this.gates.length / 10); i > 0; i--) {
      const link = this.gates[this.gateAt = (this.gateAt + 1) % this.gates.length], shut = this.blocked(link) ? 1 : 0
      if (shut !== this.shut[link]) { this.shut[link] = shut; this.changed = true }
    }
    if (this.rest > 0) this.rest--
    if (this.nav.follow(this.space) || (this.changed && this.rest === 0)) { this.epoch++; this.costs.clear(); this.changed = false; this.rest = 8 }
  }

  /** Whether a link holds with the machine as it is. */
  holds(link: number): boolean { return this.steps[link] && this.shut[link] ? false : this.gated[link] ? this.shut[link] === 0 : (this.nav.scenes[link] & this.nav.bit) !== 0 }

  /** The field towards a node, or null while it is being made. An outdated one serves meanwhile. */
  to(goal: number, can: number, taste: number): Field | null {
    const key = goal * KINDS * TASTES + can * TASTES + taste
    let field = this.fields.get(key)
    this.clock++
    if (!field) {
      if (this.fields.size >= this.limit) this.forget()
      field = { key, goal, dist: new Float32Array(this.nav.size), next: new Int32Array(this.nav.size), ready: false, used: 0, epoch: -1 }
      this.fields.set(key, field)
    }
    field.used = this.clock
    if (field.epoch !== this.epoch && !this.queue.includes(field) && this.active !== field) this.queue.push(field)
    return field.ready ? field : null
  }

  /** A field towards a node that is there already, whatever its taste. */
  some(goal: number, can: number): Field | null {
    for (let taste = 0; taste < TASTES; taste++) { const field = this.fields.get(goal * KINDS * TASTES + can * TASTES + taste); if (field?.ready) return field }
    return null
  }

  private forget() {
    let oldest: Field | null = null
    for (const f of this.fields.values()) if (f !== this.active && !this.queue.includes(f) && (!oldest || f.used < oldest.used)) oldest = f
    if (oldest) this.fields.delete(oldest.key)
  }

  /** Cost of every link for a kind of runner. */
  private costOf(kind: number): Float32Array {
    let cost = this.costs.get(kind)
    if (cost) return cost
    const { nav } = this, can = Math.floor(kind / TASTES), taste = kind % TASTES
    cost = new Float32Array(nav.count)
    for (let i = 0; i < nav.count; i++) {
      const way = nav.way[i]
      const barred = (this.steps[i] && this.shut[i] === 1) || (this.gated[i] ? this.shut[i] === 1 : !(nav.scenes[i] & nav.bit)) || (way === Way.ram && !(can & Can.ram)) || (way === Way.slug && !(can & Can.slug)) ||
        way === Way.tether || (!(can & Can.hard) && (nav.risk[i] > 1 || nav.need[i] > 1 || way === Way.kick))
      if (barred) { cost[i] = Infinity; continue }
      const to = nav.to[i]
      // Whole regions are liked more or less, not single links. Both halves of the map alike, so no team gets the better taste.
      const side = nav.x[to] < 0 ? -1 : 1, deep = side < 0 ? this.across : 1
      const region = Math.imul(Math.floor(nav.x[to] * side / 7) * 73856093 ^ Math.floor(nav.z[to] * deep / 7) * 19349663 ^ Math.floor(nav.y[to] / 3.5) * 83492791, taste * 2 + 1)
      const like = 1 + ((region >>> 8 & 255) / 255) * 0.28
      cost[i] = nav.time[i] * like + extra[way] + nav.risk[i] * 0.9
    }
    this.costs.set(kind, cost)
    return cost
  }

  /** Spends some work on fields that were asked for. */
  work(budget: number): void {
    while (budget > 0) {
      if (!this.active) {
        const next = this.nextInLine()
        if (!next) return
        this.active = next
        this.epochOfActive = this.epoch
        this.fresh = this.spare ?? { dist: new Float32Array(this.nav.size), next: new Int32Array(this.nav.size) }
        this.spare = null
        this.fresh.dist.fill(Infinity); this.fresh.next.fill(-1)
        this.fresh.dist[next.goal] = 0; this.lack[next.goal] = 0
        this.heapSize = 0
        this.push(next.goal, 0)
        budget -= 50
      }
      budget = this.relax(budget)
    }
  }

  /** Somebody stands and waits for a field that was never made, so the last one asked for comes first. The others have an outdated one meanwhile. */
  private nextInLine(): Field | undefined {
    const { queue } = this
    let at = 0
    for (let i = 0; i < queue.length; i++) if (!queue[i].ready && (queue[at].ready || queue[i].used > queue[at].used)) at = i
    return queue.splice(at, 1)[0]
  }

  private fresh: { dist: Float32Array; next: Int32Array } = { dist: new Float32Array(0), next: new Int32Array(0) }
  private spare: { dist: Float32Array; next: Int32Array } | null = null
  private epochOfActive = 0

  /** Seconds that a jump with all the energy has to come after the takeoff before it. */
  private static readonly again = (energy.wait + energy.full / 2) / TICK
  /** For each node how long after an arrival there the way on from it can jump as it needs to, when a jump ended there. */
  private readonly lack: Float32Array

  private relax(budget: number): number {
    const { nav } = this, field = this.active!
    const cost = this.costOf(field.key % (KINDS * TASTES))
    const { dist, next } = this.fresh
    while (this.heapSize > 0 && budget > 0) {
      const node = this.heap[0], far = this.heapCost[0]
      this.pop()
      if (far > dist[node]) continue
      for (let k = nav.enter[node]; k < nav.enter[node + 1]; k++) {
        const link = nav.into[k], from = nav.from[link], jumps = nav.energyOf(link) > 0, lack = Math.max(0, this.lack[node] - nav.time[link])
        const c = far + cost[link] + (jumps ? lack : 0)
        if (c < dist[from]) { dist[from] = c; next[from] = link; this.lack[from] = jumps ? nav.full[link] ? Routes.again : 0 : lack; this.push(from, c) }
      }
      budget -= nav.enter[node + 1] - nav.enter[node]
    }
    if (this.heapSize === 0) {
      this.spare = { dist: field.dist, next: field.next }
      field.dist = dist; field.next = next
      field.ready = true
      field.epoch = this.epochOfActive
      this.active = null
    }
    return budget
  }

  private push(node: number, cost: number) {
    const { heap, heapCost } = this
    if (this.heapSize >= heap.length) return
    let i = this.heapSize++
    while (i > 0) {
      const up = i - 1 >> 1
      if (heapCost[up] <= cost) break
      heap[i] = heap[up]; heapCost[i] = heapCost[up]; i = up
    }
    heap[i] = node; heapCost[i] = cost
  }

  private pop() {
    const { heap, heapCost } = this
    const n = --this.heapSize
    if (!n) return
    const node = heap[n], cost = heapCost[n]
    let i = 0
    for (;;) {
      let down = i * 2 + 1
      if (down >= n) break
      if (down + 1 < n && heapCost[down + 1] < heapCost[down]) down++
      if (heapCost[down] >= cost) break
      heap[i] = heap[down]; heapCost[i] = heapCost[down]; i = down
    }
    heap[i] = node; heapCost[i] = cost
  }
}
