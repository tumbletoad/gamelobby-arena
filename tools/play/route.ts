import type { Point } from '../../src/map/contract.ts'
import { STATIC, Way, type Nav } from '../../src/bots/nav.ts'
import type { Routes } from '../../src/bots/routes.ts'
import { Pilot, createDrive, keysFor } from '../../src/bots/pilot.ts'
import { Button, Tool, type Runner } from '../../src/sim/types.ts'
import { move } from '../../src/sim/tuning.ts'
import type { World } from '../../src/sim/world.ts'
import { Player, turnTo } from './hand.ts'
import { Follower, seen, type Style } from './runner.ts'

// Runs from one place of a map to another: along the floor in one of the ways people do, and over links with the pilot of the bots.

/** What a runner uses on the way besides its legs. */
export type Kit = 'plain' | 'body' | 'slug' | 'tether'
/** Seconds a person needs for the use itself, on top of the time that the link takes. */
const extra = [0, 0, 0.05, 0.15, 0.25, 0.35, 0.35]

function allows(routes: Routes, link: number, kit: Kit): boolean {
  const { nav } = routes, way = nav.way[link], risk = nav.risk[link]
  if (!routes.holds(link)) return false
  if (way === Way.walk || way === Way.fall) return true
  if (way === Way.jump) return kit === 'plain' ? risk === 0 && nav.need[link] < 2 : risk < 2
  if (way === Way.kick || way === Way.ram) return kit !== 'plain' && risk < 2
  return way === Way.slug ? kit === 'slug' && risk < 2 : kit === 'tether' && risk < 2
}

/** The quickest links between two nodes. The Ram works once, because it needs 3.5 s to come back. */
export function plan(routes: Routes, from: number, to: number, kit: Kit, ram = true, barred: ReadonlySet<number> | null = null): { links: number[]; time: number } | null {
  const { nav } = routes, size = nav.size, dist = new Float64Array(size * 2).fill(Infinity), by = new Int32Array(size * 2).fill(-1), from2 = new Int32Array(size * 2), open = new Set<number>()
  // The second half of the states has used the Ram.
  const begin = from + (ram ? 0 : size)
  dist[begin] = 0; open.add(begin)
  let end = -1
  while (open.size) {
    let at = -1
    for (const s of open) if (at < 0 || dist[s] < dist[at]) at = s
    open.delete(at)
    const node = at % size, used = at >= size ? size : 0
    if (node === to) { end = at; break }
    for (let k = nav.first[node]; k < nav.first[node + 1]; k++) {
      if (!allows(routes, k, kit) || barred?.has(k) || (nav.way[k] === Way.ram && used)) continue
      const next = nav.to[k] + (used || nav.way[k] === Way.ram ? size : 0), cost = dist[at] + nav.time[k] + extra[nav.way[k]] + nav.risk[k] * 0.2
      if (cost < dist[next]) { dist[next] = cost; by[next] = k; from2[next] = at; open.add(next) }
    }
  }
  if (end < 0) return null
  const links: number[] = []
  for (let s = end; s !== begin; s = from2[s]) links.unshift(by[s])
  return { links, time: dist[end] }
}

type Part = { follower: Follower; links: number[] } | { link: number }

export class Traveller extends Player {
  private readonly nav: Nav
  private readonly routes: Routes
  private readonly goal: number
  private readonly kit: Kit
  private readonly style: Style
  private readonly plans = new Map<number, Part[] | null>()
  private readonly pilot = new Pilot()
  private readonly drive = createDrive()
  private readonly keys = { forward: 0, right: 0 }
  private parts: Part[] = []
  private index = -1
  private offX = 0
  private offY = 0
  private hold = 0
  private pressed = 0
  private since = 0
  /** Links that went wrong in this try. Nobody tries them a second time. */
  private readonly barred = new Set<number>()
  private missedAt = -1000
  /** How often something went wrong. */
  misses = 0

  constructor(routes: Routes, goal: number, kit: Kit, style: Style) { super(); this.routes = routes; this.nav = routes.nav; this.goal = goal; this.kit = kit; this.style = style }

  protected override start(): void { this.index = -1; this.parts = []; this.misses = 0; this.barred.clear(); this.missedAt = -1000; this.hold = 0; this.pressed = 0 }

  /** The way as pieces: walks and falls in a row are one path. */
  private partsFrom(node: number, ram: boolean, world: World): Part[] | null {
    const key = node * 2 + (ram ? 1 : 0)
    let parts = this.barred.size ? undefined : this.plans.get(key)
    if (parts !== undefined) return parts
    const { nav } = this, found = plan(this.routes, node, this.goal, this.kit, ram, this.barred)
    parts = null
    if (found) {
      parts = []
      let row: Point[] = [], links: number[] = []
      const at = (n: number): Point => [nav.x[n], nav.y[n], nav.z[n]]
      const close = (stops: boolean) => { if (row.length > 1) parts!.push({ follower: new Follower(this.straighten(row, world), this.style, nav, stops), links }); row = []; links = [] }
      for (const k of found.links) {
        // What throws one up is for the pilot too.
        const lifts = nav.way[k] === Way.fall && nav.y[nav.to[k]] > nav.y[nav.from[k]]
        if (nav.way[k] > Way.fall || lifts || nav.base[nav.from[k]] !== STATIC || nav.base[nav.to[k]] !== STATIC) { close(true); parts.push({ link: k }); continue }
        if (!row.length) row.push(at(nav.from[k]))
        row.push(at(nav.to[k])); links.push(k)
      }
      close(false)
    }
    if (!this.barred.size) this.plans.set(key, parts)
    return parts
  }

  /** Leaves out corners that one can walk past. */
  private straighten(row: Point[], world: World): Point[] {
    const { nav } = this, out = [row[0]]
    for (let i = 0; i < row.length - 1;) {
      let far = i + 1
      for (let k = Math.min(row.length - 1, i + 14); k > i + 1; k--) if (nav.direct(...row[i], ...row[k]) && seen(world.space, ...row[i], row[k][0], row[k][2], row[k][1]).mover < 0) { far = k; break }
      out.push(row[far]); i = far
    }
    return out
  }

  private replan(r: Runner, world: World): boolean {
    const node = this.nav.nodeAt(r.x, r.y, r.z, world.space, r.ride)
    this.parts = (node >= 0 && this.partsFrom(node, r.ramWait === 0, world)) || []
    this.index = -1
    this.next()
    return this.parts.length > 0
  }

  private next() {
    this.index++
    const part = this.parts[this.index]
    this.since = 0
    if (!part) return
    if ('follower' in part) { const yaw = this.want.yaw; part.follower.begin(this.hand, Math.floor(this.random() * 1e9)); part.follower.want.yaw = yaw; return }
    const { nav, pilot } = this, k = part.link, a = nav.from[k], b = nav.to[k], p = nav.point[k]
    // Early or late at the edge, and a view that is a little off.
    this.offX = this.miss(); this.offY = this.miss()
    Object.assign(pilot.leg, {
      way: nav.way[k], ax: nav.x[a], ay: nav.y[a], az: nav.z[a], bx: nav.x[b], by: nav.y[b], bz: nav.z[b], at: nav.at[k] + this.normal() * this.hand.slip * move.run,
      px: p >= 0 ? nav.points[p] : 0, py: p >= 0 ? nav.points[p + 1] : 0, pz: p >= 0 ? nav.points[p + 2] : 0, energy: nav.energyOf(k),
    })
    pilot.begin()
  }

  think(r: Runner, t: number, world: World): void {
    const { want, nav } = this
    if (t === 0) { this.replan(r, world) }
    const part = this.parts[this.index]
    this.since++
    if (!part) { want.forward = 0; want.right = 0; want.buttons = 0; if (t % 30 === 0 && (r.grounded || r.water)) this.replan(r, world); return }
    if ('follower' in part) {
      const f = part.follower
      f.think(r, this.since - 1, world)
      Object.assign(want, f.want)
      const [x, y, z] = f.place(f.gone), off = Math.hypot(x - r.x, z - r.z)
      const last = f.path[f.path.length - 1]
      const near = Math.hypot(last[0] - r.x, last[2] - r.z), following = this.parts[this.index + 1]
      // A vent takes one up before its middle.
      const thrown = r.vy > 5 && near < 3 && following && 'link' in following && nav.way[following.link] === Way.fall
      if (following && (thrown || (near < 0.7 && Math.abs(r.y - last[1]) < 0.6))) { this.next(); return }
      const held = this.since - f.stuckAt > 60
      if ((r.grounded || r.water >= 2) && (off > 3 || r.y < y - 1.6 || f.length - f.gone < 0.05 || held)) {
        this.misses++
        if (held && t - this.missedAt < 180) for (const k of part.links.slice(0, 3)) this.barred.add(k)
        this.missedAt = t
        this.replan(r, world)
      }
      return
    }
    this.fly(r, world, part.link)
  }

  private fly(r: Runner, world: World, link: number) {
    const { want, pilot, drive, nav } = this, { leg } = pilot, b = nav.to[link]
    if (nav.base[b] !== STATIC) { leg.bx = nav.x[b]; leg.by = nav.y[b]; leg.bz = nav.z[b] }
    const result = pilot.step(r, world.space, drive, want.pitch)
    if (result === 1) { want.buttons = 0; want.pitch *= 0.8; this.next(); return }
    if (result === -1) { want.buttons = 0; this.misses++; this.barred.add(link); if (r.grounded || r.water) this.replan(r, world); else this.index = this.parts.length; return }
    // The view. A flick takes about a tenth of a second.
    const moving = drive.x !== 0 || drive.z !== 0
    let yaw = moving ? Math.atan2(-drive.x, -drive.z) : want.yaw, forward = moving ? 1 : 0, right = 0
    if (pilot.phase > 0 && !r.grounded && moving && drive.x * (leg.bx - r.x) + drive.z * (leg.bz - r.z) < 0) { yaw += Math.PI; forward = -1 }
    if (!Number.isNaN(drive.yaw)) { yaw = drive.yaw + this.offX; if (moving) { keysFor(drive.x, drive.z, yaw, !r.grounded, this.keys); forward = this.keys.forward; right = this.keys.right } }
    else if (!Number.isNaN(drive.turn)) { yaw = drive.turn; if (moving) { keysFor(drive.x, drive.z, yaw, false, this.keys); forward = this.keys.forward; right = this.keys.right } }
    const pitch = Number.isNaN(drive.pitch) ? 0 : drive.pitch + (Number.isNaN(drive.yaw) ? Math.abs(this.offY) : this.offY)
    // The eyes stay until the finger has pressed.
    if (this.hold === 0) { want.yaw += turnTo(want.yaw, yaw) * 0.3; want.pitch += (pitch - want.pitch) * 0.3 }
    want.forward = forward; want.right = right
    want.tool = leg.way === Way.slug ? Tool.piledriver : leg.way === Way.tether ? Tool.arc : -1
    // Single presses come a little late. A held button does not.
    const single = drive.buttons & (Button.ram | Button.fire)
    if (single) { this.pressed = single; this.hold = Math.abs(this.late()) + 1 }
    want.buttons = drive.buttons & ~single
    if (this.hold > 0 && --this.hold === 0) want.buttons |= this.pressed
  }
}
