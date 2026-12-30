import type { MapSim } from '../../src/map/contract.ts'
import { ANGLE_STEPS, clampPitch, wrapYaw } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { TICK } from '../../src/sim/tuning.ts'
import type { Command, GameEvent, Runner } from '../../src/sim/types.ts'
import { World } from '../../src/sim/world.ts'

// A scripted player with a hand. The script says what the player wants in every step. The hand is
// late, turns the mouse a little too far or too short, and sees the view only once per frame.

export interface Hand {
  name: string
  /** Frames per second of the display. The view changes only with a frame. */
  rate: number
  /** How far a sweep of the mouse is off, as a part of it. */
  sweep: number
  /** Seconds that a key comes early or late. */
  slip: number
  /** Degrees that a look at a place is off. */
  aim: number
}

// How people are is an assumption. The numbers of the exact hand are the limit of the rules themselves.
export const hands = {
  exact: { name: 'exact', rate: 240, sweep: 0, slip: 0, aim: 0 },
  practised: { name: 'practised', rate: 240, sweep: 0.12, slip: 0.018, aim: 1.5 },
  learning: { name: 'learning', rate: 240, sweep: 0.35, slip: 0.055, aim: 5 },
} satisfies Record<string, Hand>
export type HandName = keyof typeof hands

/** What a player wants now. Angles in radians. */
export interface Want {
  yaw: number; pitch: number
  forward: number; right: number; buttons: number
  tool: number
}

/** One player in one try. */
export abstract class Player {
  readonly want: Want = { yaw: 0, pitch: 0, forward: 0, right: 0, buttons: 0, tool: -1 }
  hand: Hand = hands.exact
  protected random: () => number = () => 0.5
  begin(hand: Hand, seed: number): void { this.hand = hand; this.random = createRandom(seed); this.start() }
  protected start(): void {}
  /** Sets `want` for step t. */
  abstract think(r: Runner, t: number, world: World): void

  /** Around 0, mostly within 1. */
  protected normal(): number {
    let sum = -6
    for (let i = 0; i < 12; i++) sum += this.random()
    return sum
  }
  /** A moment that a hand meets only roughly, in steps. */
  protected late(): number { return Math.round(this.normal() * this.hand.slip * TICK) }
  /** The length of a sweep that a hand meets only roughly. */
  protected rough(): number { return Math.max(0.3, 1 + this.normal() * this.hand.sweep) }
  protected miss(): number { return this.normal() * this.hand.aim * Math.PI / 180 }
}

export interface Start { x: number; y: number; z: number; /** Degrees. */ yaw: number; /** Speed ahead. */ speed?: number; more?: Partial<Runner> }
export interface Try {
  done: boolean
  /** Seconds. */
  time: number
  /** Highest speed over the ground, and the speed at the end. */
  top: number; last: number
  /** Highest place. */
  high: number
  /** Shield and health it cost. */
  hurt: number
  dead: boolean
  x: number; y: number; z: number
}

export const speedOf = (r: { vx: number; vz: number }) => Math.sqrt(r.vx * r.vx + r.vz * r.vz)
export const headingOf = (vx: number, vz: number) => Math.atan2(-vx, -vz)
/** The short way from one angle to another. */
export const turnTo = (from: number, to: number) => { let d = (to - from) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d }

/** A world in which one runner tries things again and again. The machine of the map stands still. */
export class Course {
  readonly world: World
  readonly r: Runner
  private readonly state: Record<string, number>
  private readonly commands: Command[]

  constructor(map: MapSim, state: Record<string, number> = {}) {
    const slots = Math.max(1, map.teams)
    this.world = new World(map, { teams: Array.from({ length: slots }, (_, i) => map.teams ? i : -1), settings: {}, random: createRandom(1), countdown: 0, active: Array.from({ length: slots }, (_, i) => i === 0) })
    this.r = this.world.runners[0]
    Object.assign(this.world.rules.state, state)
    this.state = { ...this.world.rules.state }
    this.world.rules.step = () => {}
    this.world.rules.outcome = () => null
    this.commands = [{ seq: 0, yaw: 0, pitch: 0, forward: 0, right: 0, buttons: 0, tool: -1, view: 0 }]
  }

  /** `every` sees each step after it happened. */
  run(player: Player, hand: Hand, seed: number, from: Start, finish: (r: Runner) => boolean, limit: number, every?: (r: Runner, events: GameEvent[], t: number) => void): Try {
    const { world, r } = this, c = this.commands[0], turn = from.yaw / 180 * Math.PI
    world.tick = 1; world.projectiles = []
    Object.assign(world.rules.state, this.state)
    r.alive = false; r.held = 0
    world.spawn(r)
    const speed = from.speed ?? 0
    Object.assign(r, { x: from.x, y: from.y, z: from.z, vx: -Math.sin(turn) * speed, vy: 0, vz: -Math.cos(turn) * speed, safeLeft: 0, grounded: true, yaw: wrapYaw(turn / Math.PI / 2 * ANGLE_STEPS) }, from.more)
    player.begin(hand, seed)
    Object.assign(player.want, { yaw: turn, pitch: 0, forward: 0, right: 0, buttons: 0, tool: -1 })
    const frame = Math.max(1, Math.round(TICK / hand.rate)), full = r.health + r.shield
    const result: Try = { done: false, time: limit, top: speed, last: 0, high: r.y, hurt: 0, dead: false, x: 0, y: 0, z: 0 }
    for (let t = 0; t < limit * TICK; t++) {
      player.think(r, t, world)
      const { want } = player
      c.seq = t
      if (t % frame === 0) { c.yaw = wrapYaw(Math.round(want.yaw / Math.PI / 2 * ANGLE_STEPS)); c.pitch = clampPitch(Math.round(want.pitch / Math.PI / 2 * ANGLE_STEPS)) }
      c.forward = want.forward; c.right = want.right; c.buttons = want.buttons; c.tool = want.tool; c.view = world.tick
      world.step(this.commands)
      result.hurt = Math.max(result.hurt, full - r.health - r.shield)
      if (!r.alive) { result.dead = true; result.time = (t + 1) / TICK; break }
      result.top = Math.max(result.top, speedOf(r)); result.high = Math.max(result.high, r.y)
      every?.(r, world.events, t)
      if (finish(r)) { result.done = true; result.time = (t + 1) / TICK; break }
    }
    result.last = speedOf(r); result.x = r.x; result.y = r.y; result.z = r.z
    return result
  }
}

export const quantile = (list: number[], part: number) => list.length ? [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))] : NaN
export const mean = (list: number[]) => list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN
