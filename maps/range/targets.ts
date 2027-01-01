// The targets: runners like any other, who walk their path or stand at their post and never raise a hand.
import type { World } from '../../src/sim/world.ts'
import type { Command, Runner } from '../../src/sim/types.ts'
import { ANGLE, ANGLE_STEPS, cos, sin } from '../../src/sim/math.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { posts, rise, type Post } from './plan.ts'

/** Metres from the post at which one who stands sets off for it, and at which one who comes back stops. */
const away = 0.4, home = 0.12
/** Somebody who was pushed to where no straight way leads back gets this long. */
const patience = 6 * TICK
/** How far a head turns in one step. Half a turn takes a third of a second. */
const turn = ANGLE_STEPS / 2 / (TICK / 3)
/** The button that makes them low. */
const LOW = 2

const steps = (degrees: number) => Math.round((degrees % 360 + 360) % 360 / 360 * ANGLE_STEPS) % ANGLE_STEPS
/** The floor at a post on the slope follows from the slope. */
const floor = ({ at: [x, y, z] }: Post) => x > 4 && y === 0 ? rise(z) : y
export const place = (post: Post): { at: [number, number, number]; yaw: number } => ({ at: [post.at[0], floor(post), post.at[2]], yaw: post.yaw })

export function createTargets(players: number) {
  /** What each one is doing. Only the host knows. */
  const doing = posts.map(() => ({ out: true, moving: false, lost: 0 }))
  const postOf = (r: Runner) => posts[r.slot - players]

  return {
    postOf,
    begin(r: Runner) { Object.assign(doing[r.slot - players], { out: true, moving: false, lost: 0 }) },

    steer(r: Runner, world: World, walk: boolean): Command {
      const post = postOf(r), mine = doing[r.slot - players]
      const to = walk ? mine.out ? post.to : post.from : post.at
      let x = to[0] - r.x, z = to[2] - r.z, far = Math.sqrt(x * x + z * z)
      if (walk && far < 0.35) { mine.out = !mine.out; mine.lost = 0 }
      mine.moving = walk || far > (mine.moving ? home : away)
      mine.lost = walk || mine.moving ? mine.lost + 1 : 0
      // Off the edge of the deck or behind a wall. A fresh one takes the place.
      if (mine.lost > patience && r.alive) { r.alive = false; r.respawnLeft = 0 }

      const wish = !mine.moving ? steps(post.yaw) : post.faces !== undefined ? steps(post.faces) : far > 0.5 ? heading(x, z) : r.yaw
      // The short way round.
      let left = (wish - r.yaw + ANGLE_STEPS * 1.5) % ANGLE_STEPS - ANGLE_STEPS / 2
      left = Math.max(-turn, Math.min(turn, left))
      const yaw = Math.round(r.yaw + left + ANGLE_STEPS) % ANGLE_STEPS

      const command: Command = { seq: world.tick, yaw, pitch: 0, forward: 0, right: 0, buttons: post.low ? LOW : 0, tool: -1, view: world.tick }
      if (!mine.moving || far < 1e-3) return command
      x /= far; z /= far
      // The feet only know on and off, so a slower pace is a key that is let go in between.
      if (r.vx * x + r.vz * z > (post.pace ?? Infinity)) return command
      const s = sin(yaw * ANGLE), c = cos(yaw * ANGLE), ahead = -s * x - c * z, aside = c * x - s * z
      if (Math.abs(ahead) > 0.38) command.forward = Math.sign(ahead)
      if (Math.abs(aside) > 0.38) command.right = Math.sign(aside)
      return command
    },
  }
}

/** The yaw that looks along a direction on the floor. By halves, because browsers disagree on the built-in arc tangent and the host may be one. */
function heading(x: number, z: number): number {
  let low = 0, high = ANGLE_STEPS / 2
  const size = Math.sqrt(x * x + z * z), want = -z / size
  for (let i = 0; i < 16; i++) { const middle = (low + high) / 2; if (cos(middle * ANGLE) > want) low = middle; else high = middle }
  const yaw = Math.round(low)
  return x > 0 ? (ANGLE_STEPS - yaw) % ANGLE_STEPS : yaw
}
