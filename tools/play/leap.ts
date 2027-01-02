import { LevelBuilder } from '../../src/map/build.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { plainRules } from '../../tests/sim/yard.ts'
import { Button, Tool, type Runner } from '../../src/sim/types.ts'
import { move as pace } from '../../src/sim/tuning.ts'
import { Course, Player, headingOf, speedOf, turnTo, type Hand, type Start } from './hand.ts'

// Single moves on plain ground: how far and how high each one goes.

/** A floor that ends at z = 0. Everything beyond is air, with walls beside it for kicks and a block above to hold on to. */
function edge(more?: (b: LevelBuilder) => void): MapSim {
  const b = new LevelBuilder()
  b.box([-30, -1, 0], [30, 0, 60], { name: 'floor' })
  more?.(b)
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([0, 0, 50], 0); b.spawn([10, 0, 50], 0)
  return { id: 'edge', teams: 0, level: b.finish(-60), rules: plainRules }
}
const courses = {
  open: () => new Course(edge()),
  wall: () => new Course(edge(b => b.box([2, -20, -60], [3, 20, 60], { name: 'wall' }))),
  anchor: () => new Course(edge(b => b.box([-1, 9, -17], [1, 10, -15], { name: 'block' }))),
}

/** What a move is made of. Times in seconds. */
interface Moves {
  speed?: number
  slide?: number
  /** Metres before the edge where the turn begins, the lead of the view in radians, and the turn in radians per second. */
  circle?: [number, number, number]
  /** Metres before the edge where the jump begins. Without it as late as possible. */
  before?: number
  /** Seconds after the jump, and the view for it: degrees down, and whether the back is turned to the way. */
  ram?: number; slug?: number; down?: number; back?: boolean
  kick?: boolean
  tether?: number
}

class Leap extends Player {
  private readonly moves: Moves
  private jumpedAt = -1
  private edge = 0
  private delay = 0
  private off = 0
  private aimed = 0
  private spin = 0
  private kicked = false
  private slideAt = 0
  constructor(moves: Moves) { super(); this.moves = moves }
  protected override start(): void {
    this.jumpedAt = -1; this.kicked = false
    // The feet hold 0.4 m past the edge, and a jump still counts for 0.07 s after it.
    this.edge = 0.3 - (this.moves.before ?? 0) - this.normal() * this.hand.slip * pace.run
    this.delay = this.late(); this.off = this.miss(); this.aimed = this.miss(); this.spin = (this.moves.circle?.[2] ?? 0) * this.rough(); this.slideAt = Math.max(0, this.late())
  }

  think(r: Runner, t: number): void {
    const { want, moves } = this
    want.forward = 1; want.right = 0; want.buttons = 0
    const shot = moves.ram ?? moves.slug, down = -(moves.down ?? 89) * Math.PI / 180 + this.off
    if (this.jumpedAt < 0) {
      // Everything ends in a jump at the edge.
      const left = r.z + this.edge
      // Eyes go to the floor a moment before.
      if (shot !== undefined && !moves.back && left < 1) want.pitch += (down - want.pitch) * 0.25
      if (moves.slide && left < 1.4 + speedOf(r) * 0.05 + this.slideAt * 0.08) want.buttons |= Button.slide
      if (moves.circle) {
        if (left < moves.circle[0]) { want.right = 1; want.yaw -= this.spin / 120 } else want.yaw += (moves.circle[1] - want.yaw) * 0.1
      }
      if (r.z <= -this.edge || (!r.grounded && r.z < 0)) { want.buttons = Button.jump; this.jumpedAt = t }
      return
    }
    const since = t - this.jumpedAt
    if (moves.circle) want.yaw = headingOf(r.vx, r.vz)
    if (shot !== undefined) {
      const at = Math.max(1, Math.round(shot * 120) + this.delay)
      if (since <= at) {
        // The view is there after a flick of a tenth of a second.
        const yaw = moves.back ? Math.PI : 0
        want.yaw += turnTo(want.yaw, yaw) * 0.35
        want.pitch += (down - want.pitch) * 0.35
        want.forward = moves.back ? -1 : 1
        if (since === at) want.buttons |= moves.ram !== undefined ? Button.ram : Button.fire
        if (since === at && moves.ram !== undefined && moves.slug !== undefined) want.buttons |= Button.fire
        return
      }
      want.yaw += turnTo(want.yaw, 0) * 0.35; want.pitch *= 0.75
    }
    if (moves.kick) {
      if (!this.kicked) {
        want.yaw += (-0.42 - want.yaw) * 0.2
        const late = r.vy < -3.5 - this.off * 10
        if (r.x > 1.25 && late) { want.buttons |= Button.jump; this.kicked = true }
      } else want.yaw += turnTo(want.yaw, headingOf(r.vx, r.vz)) * 0.2
    }
    if (moves.tether !== undefined) {
      const dy = 9.5 - r.y - 1.62, dz = -15 - r.z
      if (r.z > -13.5 + moves.tether) {
        want.pitch += (Math.atan2(dy, Math.hypot(dz)) + this.off * 0.4 - want.pitch) * 0.5
        want.yaw = this.aimed * 0.4
        if (since > 12 + this.delay && (r.tether || !(r.held & Button.alt))) want.buttons |= Button.alt
      }
    }
  }
}

export interface Move { name: string; course: keyof typeof courses; moves: Moves; note: string }
export const leaps: Move[] = [
  { name: 'jump', course: 'open', moves: {}, note: 'from a run' },
  { name: 'circle jump', course: 'open', moves: { circle: [1.75, 1.15, 4.75] }, note: 'a turn with a strafe key on the last metres' },
  { name: 'slide jump', course: 'open', moves: { slide: 1 }, note: 'a slide on the last metre' },
  { name: 'fast jump', course: 'open', moves: { speed: 13 }, note: 'arrives with 13 m/s, after some 25 m of hops' },
  { name: 'wall kick', course: 'wall', moves: { kick: true }, note: 'a wall runs beside the gap' },
  { name: 'Ram jump', course: 'open', moves: { before: 1.4, ram: 0.035, down: 88 }, note: 'jump, then the Ram on the floor' },
  { name: 'Ram jump, far', course: 'open', moves: { before: 0.7, ram: 0.07, down: 65, back: true }, note: 'the same with the back to the gap' },
  { name: 'slug jump', course: 'open', moves: { before: 2.4, slug: 0.035, down: 84 }, note: 'jump, then a slug on the floor' },
  { name: 'slug jump, far', course: 'open', moves: { before: 0.95, slug: 0.06, down: 83, back: true }, note: 'the same with the back to the gap' },
  { name: 'Ram and slug', course: 'open', moves: { before: 1.6, ram: 0.035, slug: 0.035, down: 84 }, note: 'both at once' },
  { name: 'both, far', course: 'open', moves: { before: 0.9, ram: 0.065, slug: 0.065, down: 79, back: true }, note: 'both with the back to the gap' },
  { name: 'tether', course: 'anchor', moves: { tether: 0 }, note: 'holds on to a block 9 m up and 15 m out' },
]

export interface Reach { /** Widest gap to a floor of the same height, metres. */ gap: number; high: number; /** Speed over the ground at the landing. */ speed: number; hurt: number; time: number }

const made = new Map<string, Course>()
export function leap(move: Move, hand: Hand, seed: number): Reach {
  const course = made.get(move.course) ?? courses[move.course]()
  made.set(move.course, course)
  const player = new Leap(move.moves), begin: Start = { x: 0, y: 0, z: move.moves.speed ? -0.25 : 14, yaw: 0, speed: move.moves.speed ?? pace.run }
  if (move.moves.slug !== undefined) begin.more = { owned: 31, ammo: [0, 0, 0, 8, 0], tool: Tool.piledriver, toolNext: Tool.piledriver }
  if (move.moves.tether !== undefined) begin.more = { owned: 31, ammo: [0, 0, 140, 0, 0], tool: Tool.arc, toolNext: Tool.arc }
  let z = 0, speed = 0, left = -1, time = 0
  const result = course.run(player, hand, seed, begin, r => r.z < 0.4 && r.y < -0.02 && r.vy < 0, 8, (r, events, t) => {
    if (left < 0 && events.some(e => e.type === 'jump')) left = t
    if (r.y >= 0) { z = r.z; speed = speedOf(r); time = left < 0 ? 0 : (t - left) / 120 }
  })
  // The front of the body lands first.
  return { gap: Math.max(0, -z + 0.4), high: result.high, speed, hurt: result.hurt, time }
}
