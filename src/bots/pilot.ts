import { ANGLE_STEPS } from '../sim/math.ts'
import type { Space } from '../sim/space.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import { energy, move } from '../sim/tuning.ts'
import { Button, type Runner } from '../sim/types.ts'
import { Way } from './nav.ts'

// Crosses one link. The level builder tries links with this code and bots follow them with it,
// so a link that was found is a link that can be done.

export interface Leg {
  way: number
  ax: number; ay: number; az: number
  bx: number; by: number; bz: number
  /** Distance from A at which to leave the ground. */
  at: number
  /** Where to kick a wall, or what the tether holds. */
  px: number; py: number; pz: number
  /** The energy it needs to leave the ground with. */
  energy: number
}

/** Steps until a runner can jump again with so much energy. */
export const restOf = (r: Runner, wanted: number): number => Math.max(0, r.spent - (energy.wait - energy.again), r.energy < wanted ? r.spent + wanted - r.energy : 0)

/** What the body and the view should do now. */
export interface Drive {
  /** Direction to move in, at most 1 long. */
  x: number; z: number
  buttons: number
  /** A demanded view in radians, or NaN when the bot may look anywhere. */
  yaw: number; pitch: number
  /** Where to look before a jump, or NaN. In the air one steers with the view, so it has to be there first. */
  turn: number
  /** The view has to follow the direction of movement, to steer in the air. */
  face: boolean
}
export const createDrive = (): Drive => ({ x: 0, z: 0, buttons: 0, yaw: NaN, pitch: NaN, turn: NaN, face: false })

/** Keys for a direction, seen from a view. `pure` is for flight, where a second key turns the course. */
export function keysFor(x: number, z: number, yaw: number, pure: boolean, out: { forward: number; right: number }): void {
  const s = Math.sin(yaw), c = Math.cos(yaw), ahead = -s * x - c * z, right = c * x - s * z
  const k = Math.max(0.2, Math.sqrt(ahead * ahead + right * right)), side = pure && Math.abs(ahead) > 0.6 * k ? 0.75 : 0.383, front = side * 0.51 + 0.19
  out.forward = ahead / k > front ? 1 : ahead / k < -front ? -1 : 0
  out.right = right / k > side ? 1 : right / k < -side ? -1 : 0
}

/** Metres to go back for a run-up, the best first. */
export const RUN_UP = [1.6, 1, 0.6]
const wall = createTrace()
export const DOWN = -86 / 180 * Math.PI

export class Pilot {
  readonly leg: Leg = { way: 0, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, at: 0, px: 0, py: 0, pz: 0, energy: 0 }
  /** 0 on the way to the edge, 1 left the ground, 2 used the wall, the Ram or the tool. */
  phase = 0
  ticks = 0
  /** Beside the landing there is nothing. The view has to be there before the feet leave the edge. */
  deep = false
  private since = 0
  /** The nearest it came to B, and when. Without progress a leg is given up. */
  private closest = Infinity
  private better = 0
  /** Steps left for going back a little, after an arrival from the wrong side. */
  private back = 0
  /** In flight: 1 pushes on, -1 brakes, 0 drifts. And since when. */
  private thrust = 0
  private thrustAt = 0

  begin(): void { this.back = 0; this.thrust = 1; this.thrustAt = -100; this.phase = 0; this.ticks = 0; this.since = 0; this.closest = Infinity; this.better = 0 }

  /** Before the edge, a bot can still change its mind. */
  get committed(): boolean { return this.phase > 0 }

  /** Returns 1 when B is reached, -1 when it cannot work any more, else 0. */
  step(r: Runner, space: Space, out: Drive, pitch: number): number {
    const { leg } = this
    this.ticks++; this.since++
    out.x = out.z = 0; out.buttons = 0; out.yaw = NaN; out.pitch = NaN; out.turn = NaN; out.face = false
    const dx = leg.bx - leg.ax, dz = leg.bz - leg.az
    const size = Math.sqrt(dx * dx + dz * dz) || 1
    const ux = dx / size, uz = dz / size
    const gone = (r.x - leg.ax) * ux + (r.z - leg.az) * uz
    const tx = leg.bx - r.x, tz = leg.bz - r.z
    const left = Math.sqrt(tx * tx + tz * tz)
    if (left < this.closest - 0.02) { this.closest = left; this.better = this.ticks }

    if (left < 0.75 && Math.abs(r.y - leg.by) < 0.5 && (r.grounded || r.water >= 1)) return 1

    if (this.ticks - this.better > (r.grounded ? 45 : r.water >= 2 ? 120 : 200)) return -1

    if (r.water >= 2) {
      // Swim there. Holding jump keeps the head up and lifts the chest over an edge.
      out.face = true
      out.x = tx / (left || 1); out.z = tz / (left || 1)
      if (leg.by > r.y - 0.3) out.buttons = Button.jump
      return this.ticks > 1200 ? -1 : 0
    }

    if (this.phase === 0) {
      const wantsUp = leg.way !== Way.walk && leg.way !== Way.fall
      if (wantsUp && (leg.way === Way.ram || leg.way === Way.slug) && gone > leg.at - 2.2) { out.pitch = DOWN; out.face = true }
      if (leg.way === Way.tether && gone > leg.at - 2.5) this.lookAt(r, out)
      let fx = ux, fz = uz
      if (leg.way === Way.kick) { fx = leg.px - leg.ax; fz = leg.pz - leg.az; const k = Math.sqrt(fx * fx + fz * fz) || 1; fx /= k; fz /= k }
      if (wantsUp && gone > leg.at - 1.4 && leg.way !== Way.tether) out.turn = Math.atan2(-fx, -fz)
      if (this.deep && leg.way === Way.fall) {
        const yaw = Math.atan2(-tx, -tz), off = Math.abs(Math.sin((yaw - r.yaw / ANGLE_STEPS * Math.PI * 2) / 2)) * 2
        out.turn = yaw
        if (r.grounded && this.ticks < 120 && off > 0.3) {
          // Waits for the eyes at the edge.
          const speed = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
          if (speed > 1.5) { out.x = -r.vx / speed; out.z = -r.vz / speed }
          return 0
        }
      }
      if (this.back > 0) {
        // Takes the speed out, goes back half a step and runs again, instead of a jump to the wrong place.
        const x = leg.ax + fx * (leg.at - 0.55) - r.x, z = leg.az + fz * (leg.at - 0.55) - r.z
        this.better = this.ticks
        if (--this.back > 0 && x * x + z * z > 0.03) {
          const wx = x * 4 - r.vx * 0.3, wz = z * 4 - r.vz * 0.3, k = Math.max(1, Math.sqrt(wx * wx + wz * wz))
          out.x = wx / k; out.z = wz / k
          if (r.grounded) return 0
        } else this.back = 0
      }
      if (r.grounded && wantsUp && gone >= leg.at - 0.07) {
        const aimed = (leg.way === Way.tether ? this.onAnchor(r, pitch) : (leg.way !== Way.ram && leg.way !== Way.slug) || pitch < DOWN + 0.16)
        if (this.ticks < 150 && !this.lined(r, fx, fz)) { this.back = 40; return 0 }
        // Too soon after the last jump. Goes back as well, and comes again with more height.
        if (restOf(r, leg.energy)) { this.back = 20; return 0 }
        if (aimed) { out.buttons |= Button.jump; this.phase = 1; this.since = 0 }
        else { out.x = -ux * 0.4; out.z = -uz * 0.4; return this.ticks > 480 ? -1 : 0 }
      } else if (!r.grounded && r.airborne > 1) {
        if (wantsUp && !r.jumped && r.airborne <= move.coyote) out.buttons |= Button.jump
        this.phase = 1; this.since = 0
      }
      if (leg.way === Way.kick && this.phase === 0) {
        const kx = leg.px - r.x, kz = leg.pz - r.z, k = Math.sqrt(kx * kx + kz * kz) || 1
        // Runs at the wall from the start, not at the end point.
        out.x = kx / k; out.z = kz / k
        out.face = true
        if (this.ticks > 300) return -1
        return 0
      }
      // Along the line, back to it when pushed aside.
      const along = Math.min(size, Math.max(-1, gone) + 1.4)
      const px = leg.ax + ux * along - r.x, pz = leg.az + uz * along - r.z
      const far = Math.sqrt(px * px + pz * pz) || 1
      if (out.x === 0 && out.z === 0) {
        out.x = px / far; out.z = pz / far
        // Takes out the speed to the side before the edge.
        const aside = r.vx * uz - r.vz * ux
        if (wantsUp && gone > leg.at - 1 && Math.abs(aside) > 1.5) {
          const k = Math.max(-1.2, Math.min(1.2, aside * 0.3)), wx = ux - uz * k, wz = uz + ux * k, w = Math.sqrt(1 + k * k)
          out.x = wx / w; out.z = wz / w
        }
      }
      if (this.ticks > 360 + size * 30) return -1
      return 0
    }

    // In the air, or landed.
    out.face = true
    if (r.grounded && this.since > 5) {
      if (Math.abs(r.y - leg.by) > 0.7 && leg.way !== Way.walk && leg.way !== Way.fall && this.since > 12) return -1
      if (leg.way === Way.fall && r.y < leg.by - 0.7) return -1
      out.x = tx / (left || 1); out.z = tz / (left || 1)
      return this.since > 240 ? -1 : 0
    }
    if (leg.way === Way.ram || leg.way === Way.slug) {
      if (this.phase === 1) {
        out.pitch = DOWN
        out.x = ux; out.z = uz
        if (this.since >= 3 && pitch < DOWN + 0.16) {
          out.buttons |= leg.way === Way.ram ? Button.ram : Button.fire
          this.phase = 2
        } else if (this.since > 30) return -1
        return 0
      }
    } else if (leg.way === Way.kick && this.phase === 1) {
      const kx = leg.px - r.x, kz = leg.pz - r.z, k = Math.sqrt(kx * kx + kz * kz) || 1
      out.x = kx / k; out.z = kz / k
      if (this.since > 4 && !restOf(r, 0) && r.vy < 2.2 && this.atWall(r, space)) { out.buttons |= Button.jump; this.phase = 2 }
      else if (r.vy < -7) return -1
      return 0
    } else if (leg.way === Way.tether && this.phase === 1) {
      this.lookAt(r, out)
      out.x = ux; out.z = uz
      if (r.tether) {
        out.buttons |= Button.alt
        if (this.lands(r, 0.6) || this.since > 260) { out.buttons = 0; this.phase = 2 }
      } else if (this.since >= 3 && this.onAnchor(r, pitch)) {
        // A press, so let go for a step when it failed.
        if (!(r.held & Button.alt)) out.buttons |= Button.alt
        if (this.since > 40) return -1
      }
      return 0
    }
    this.glide(r, tx, tz, left, out)
    // Too low to take the ledge any more.
    if (r.vy < 0 && r.y < leg.by - move.ledge - 0.05 && leg.way !== Way.walk) return -1
    return this.since > 480 ? -1 : 0
  }

  /** On the line from A to B, not moving off it, and looking along it. */
  private lined(r: Runner, ux: number, uz: number): boolean {
    const x = r.x - this.leg.ax, z = r.z - this.leg.az, yaw = r.yaw / ANGLE_STEPS * Math.PI * 2
    if (this.leg.way !== Way.tether && -Math.sin(yaw) * ux - Math.cos(yaw) * uz < 0.8) return false
    return r.vx * ux + r.vz * uz > -0.6 && Math.abs(r.vx * uz - r.vz * ux) < 3 && Math.abs(x * uz - z * ux) < 0.7
  }

  /** Steers a flight so that it ends at B. */
  private glide(r: Runner, tx: number, tz: number, left: number, out: Drive) {
    const over = r.vy * r.vy + 2 * move.gravity * (r.y - this.leg.by)
    const time = over > 0 ? (r.vy + Math.sqrt(over)) / move.gravity : 0.1
    if (left < 0.05) { out.x = out.z = 0; return }
    const x = tx / left, z = tz / left
    const speed = r.vx * x + r.vz * z
    const early = speed * time - left, aside = Math.abs(r.vx * z - r.vz * x) * time
    // A finger needs a moment on each key, and drifts when the flight is good.
    if (this.ticks - this.thrustAt >= 8) {
      const next = speed > 1 && early > (this.thrust < 0 ? 0 : 0.35) ? -1 : early < (this.thrust > 0 ? 0.1 : -0.15) || aside > (this.thrust > 0 ? 0.12 : 0.25) ? 1 : 0
      if (next !== this.thrust) { this.thrust = next; this.thrustAt = this.ticks }
    }
    out.x = x * this.thrust; out.z = z * this.thrust
  }

  private lands(r: Runner, slack: number): boolean {
    const over = r.vy * r.vy + 2 * move.gravity * (r.y - this.leg.by - 0.1)
    if (over <= 0) return false
    const time = (r.vy + Math.sqrt(over)) / move.gravity
    const x = r.x + r.vx * time - this.leg.bx, z = r.z + r.vz * time - this.leg.bz
    return x * x + z * z < slack * slack
  }

  private atWall(r: Runner, space: Space): boolean {
    const dx = this.leg.px - r.x, dz = this.leg.pz - r.z
    const k = Math.sqrt(dx * dx + dz * dz) || 1
    space.sweep(wall, r.x, r.y + 0.9, r.z, r.x + dx / k * 0.32, r.y + 0.9, r.z + dz / k * 0.32, 0.4, 0.9, 0.4, Blocks.runners)
    return wall.t < 1 && Math.abs(wall.ny) < 0.3
  }

  private lookAt(r: Runner, out: Drive) {
    const dx = this.leg.px - r.x, dy = this.leg.py - r.y - 1.62, dz = this.leg.pz - r.z
    out.yaw = Math.atan2(-dx, -dz)
    out.pitch = Math.atan2(dy, Math.sqrt(dx * dx + dz * dz))
  }

  private onAnchor(r: Runner, pitch: number): boolean {
    const dx = this.leg.px - r.x, dy = this.leg.py - r.y - 1.62, dz = this.leg.pz - r.z
    const yaw = r.yaw / ANGLE_STEPS * Math.PI * 2
    const flat = Math.sqrt(dx * dx + dz * dz)
    const off = Math.abs(Math.sin((Math.atan2(-dx, -dz) - yaw) / 2)) * 2 * Math.min(1, flat)
    return off < 0.1 && Math.abs(Math.atan2(dy, flat) - pitch) < 0.1
  }
}
