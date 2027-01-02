import type { Point } from '../../src/map/contract.ts'
import type { Nav } from '../../src/bots/nav.ts'
import { slide } from '../../src/sim/tuning.ts'
import { Button, type Runner } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import type { Space } from '../../src/sim/space.ts'
import { Player, headingOf, speedOf, turnTo } from './hand.ts'

// Follows a line of points over the ground in one of the ways people do.

export interface Style {
  name: string
  /** Jumps again on every landing. */
  hop?: boolean
  /** Slides for a moment whenever the push of a slide is ready. */
  slide?: boolean
  /** Turns with a strafe key in the air. */
  strafe?: boolean
  /** Degrees per second of a sweep, and how far the course swings to each side of the way. */
  sweep?: number; swing?: number
  /** Seconds of running before the first jump, and of those the last ones with a turn into the jump. */
  runUp?: number; circle?: number
  /** Degrees per second of that turn, and how far to the other side it starts. */
  spin?: number; lead?: number
  /** Hops only where the way ahead bends less than this, in radians, and goes on for this many metres. */
  bend?: number; least?: number
}

const RAD = Math.PI / 180
const ahead = createTrace()
/** How much of a straight line a body can go at the height of the chest. */
export function seen(space: Space, x: number, y: number, z: number, tx: number, tz: number, ty = y) {
  return space.sweep(ahead, x, y + 1.2, z, tx, ty + 1.2, tz, 0.4, 0.3, 0.4, Blocks.runners)
}

export class Follower extends Player {
  readonly path: Point[]
  readonly style: Style
  /** A jump or another move begins at the end of the path, so the feet have to be on the floor there. */
  readonly stops: boolean
  private readonly far: number[]
  private readonly nav: Nav | null
  /** Metres done along the path. */
  gone = 0
  private side = 1
  private rate = 0
  private swing = 0
  /** The key follows the mouse, or the other way round. */
  private key = 1
  private keyAt = 0
  private jumpAt = 0
  private slideUntil = -1
  private airborne = false
  private spin = 0
  /** Since when there is no progress. */
  stuckAt = 0
  private stuckFar = 0

  constructor(path: Point[], style: Style, nav: Nav | null = null, stops = false) {
    super()
    this.path = path; this.style = style; this.nav = nav; this.stops = stops
    this.far = [0]
    for (let i = 1; i < path.length; i++) this.far.push(this.far[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][2] - path[i - 1][2]))
  }

  get length(): number { return this.far[this.far.length - 1] }

  protected override start(): void {
    this.gone = 0; this.side = this.random() < 0.5 ? 1 : -1; this.key = this.side; this.keyAt = 0
    this.jumpAt = Math.round((this.style.runUp ?? 0) * 120) + Math.max(0, this.late())
    this.slideUntil = -1; this.airborne = false; this.stuckAt = 0; this.stuckFar = 0
    this.spin = (this.style.spin ?? 0) * RAD * this.rough()
    this.sweeps()
  }

  private sweeps() {
    const { style } = this
    this.rate = (style.sweep ?? 0) * RAD * this.rough()
    this.swing = (style.swing ?? 0) * RAD * this.rough() + this.miss()
  }

  /** Moves the progress to the nearest place on the path, not back and not far ahead. */
  private follow(r: Runner) {
    const { path, far } = this
    let best = Infinity, at = this.gone
    for (let i = 1; i < path.length; i++) {
      if (far[i] < this.gone - 0.5 || far[i - 1] > this.gone + 4) continue
      const [ax, , az] = path[i - 1], [bx, , bz] = path[i], size = far[i] - far[i - 1] || 1
      const t = Math.max(0, Math.min(1, ((r.x - ax) * (bx - ax) + (r.z - az) * (bz - az)) / size / size))
      const d = Math.hypot(ax + (bx - ax) * t - r.x, az + (bz - az) * t - r.z) + Math.abs(far[i - 1] + size * t - this.gone) * 0.05
      if (d < best) { best = d; at = far[i - 1] + size * t }
    }
    this.gone = Math.max(this.gone, at)
  }

  private readonly spot: Point = [0, 0, 0]
  /** The place on the path this far from its start. */
  place(distance: number): Point {
    const { path, far, spot } = this
    let i = 1
    while (i < path.length - 1 && far[i] < distance) i++
    const t = Math.max(0, Math.min(1, (distance - far[i - 1]) / (far[i] - far[i - 1] || 1)))
    for (let k = 0; k < 3; k++) spot[k] = path[i - 1][k] + (path[i][k] - path[i - 1][k]) * t
    return spot
  }

  think(r: Runner, t: number, world: World): void {
    const { want, style, nav } = this
    this.follow(r)
    const speed = speedOf(r), { hop = false, strafe = false } = style
    const [px, , pz] = this.place(this.gone + 1.3 + speed * (hop ? 0.22 : 0.12))
    const way = headingOf(px - r.x, pz - r.z), course = speed > 1 ? headingOf(r.vx, r.vz) : way
    want.pitch = 0; want.tool = -1; want.buttons = 0
    want.forward = 1; want.right = 0

    if (this.gone > this.stuckFar + 0.3) { this.stuckFar = this.gone; this.stuckAt = t }
    const held = t - this.stuckAt > 50

    // Room for a flight: the way ahead is nearly straight, and there is no wall and no drop that the path does not take.
    const floor = nav ? Math.min(r.y, this.place(this.gone)[1] + 0.3) : r.y
    const [qx, qy, qz] = this.place(this.gone + Math.max(5, speed * 0.75))
    const bend = Math.abs(turnTo(way, headingOf(qx - r.x, qz - r.z)))
    let room = this.length - this.gone > (this.stops && r.grounded ? speed * 0.68 + 1.6 : style.least ?? 3.5) && bend < (style.bend ?? 0.75) && !held && r.water < 2
    if (room && nav && hop) {
      const reach = nav.walk(r.x, floor, r.z, qx, qz)
      room = (reach.far > Math.max(3.5, speed * 0.4) || (reach.end === 'drop' && qy < floor - 0.8)) && seen(world.space, r.x, floor, r.z, qx, qz).t > 0.6
    }

    // Every jump needs a press of its own.
    const fresh = !(r.held & Button.jump)
    if (r.grounded) {
      if (!this.airborne) {
        // Before the first jump, and after every pause.
        const circle = Math.round((style.circle ?? 0) * 120)
        if (circle && hop && room && t < this.jumpAt) {
          if (t < this.jumpAt - circle) { this.look(way - this.side * (style.lead ?? 0) * RAD, 0.25); return }
          want.right = -this.side
          want.yaw += this.side * this.spin / 120
          return
        }
      }
      const wantsSlide = style.slide && room && r.slideRest === 0 && speed > slide.enter + 0.6 && speed < slide.pushLimit - 0.4 && t >= this.jumpAt
      if (wantsSlide && this.slideUntil < t) this.slideUntil = t + 5 + Math.abs(this.late())
      if (this.slideUntil >= t && r.water < 2) {
        want.buttons |= Button.slide
        if (!hop || t < this.slideUntil) { this.look(way, 0.25); return }
      }
      this.airborne = hop && room && t >= this.jumpAt && speed > 5
      if (this.airborne && fresh) want.buttons |= Button.jump
      if (!this.airborne) { this.look(way, 0.25); return }
    } else if (r.water >= 2) { this.look(way, 0.2); want.buttons |= Button.jump; return }

    // In the air the next press comes shortly before the landing, unless a slide comes first.
    if (fresh && r.vy < 0 && r.y - floor < 0.05 - r.vy * 0.08 && hop && room && t >= this.jumpAt && !(style.slide && r.slideRest < 50 && speed < slide.pushLimit - 0.4)) want.buttons |= Button.jump
    if (!strafe || (!room && Math.abs(turnTo(course, way)) < 0.2) || speed < 4) { this.look(way, 0.25); return }

    // One sweep after the other. The strafe key and the mouse go to the same side, and the path follows.
    let away = turnTo(way, course) * this.side
    if (nav && away > -0.1) {
      // Sees the wall come and turns back before it.
      const reach = 0.3 + 0.35 * speed, tx = r.x + r.vx / speed * reach, tz = r.z + r.vz / speed * reach
      if (nav.walk(r.x, floor, r.z, tx, tz).far < reach - 0.8 || seen(world.space, r.x, floor, r.z, tx, tz).t < 1) away = Infinity
    }
    if (away > this.swing) {
      this.side = -this.side
      this.sweeps()
      this.keyAt = t + Math.max(0, this.late() + (this.hand.slip ? 2 : 0))
    }
    if (t >= this.keyAt) this.key = this.side
    want.forward = 0
    want.right = -this.key
    want.yaw += this.side * this.rate / 120
    // The eyes keep the view with the course.
    const off = turnTo(want.yaw, course)
    if (Math.abs(off) > 0.12) want.yaw += off * 0.12
  }

  private look(way: number, part: number) { this.want.yaw += turnTo(this.want.yaw, way) * part }
}
