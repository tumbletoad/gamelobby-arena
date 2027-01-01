import type { Ability } from './skill.ts'

// Moves the view like a hand moves a mouse. A far target gets one quick turn that lands a little
// wrong, then smaller corrections. A near target is followed, late and with a wobble that grows
// with its speed. A look around is one even motion instead.

const DEG = Math.PI / 180
const TAU = Math.PI * 2
export const turnTo = (from: number, to: number) => { const d = (to - from) % TAU; return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d }

export class Hand {
  yaw = 0
  pitch = 0
  /** Radians per step during the last step. */
  speed = 0
  private readonly skill: Ability
  private readonly random: () => number

  private left = 0
  private long = 0
  private stepYaw = 0
  private stepPitch = 0
  private rest = 0
  private offYaw = 0
  private offPitch = 0
  private rateYaw = 0
  private ratePitch = 0
  /** What the last step added. A look around goes on from there. */
  private lastYaw = 0
  private lastPitch = 0

  constructor(skill: Ability, random: () => number) { this.skill = skill; this.random = random }

  set(yaw: number, pitch: number): void { this.yaw = yaw; this.pitch = pitch; this.left = 0; this.rest = 0; this.rateYaw = this.ratePitch = this.lastYaw = this.lastPitch = 0 }

  private bell(): number { return (this.random() + this.random() + this.random() - 1.5) * 1.63 }

  /**
   * One step towards a target that itself moves by `rateYaw` and `ratePitch` radians per step.
   * `size` is the angle within which it counts as aimed. `calm` slows turns that nothing presses for.
   * `ownYaw` and `ownPitch` are what the own steps add. One knows them, so they need no watching.
   */
  aim(yaw: number, pitch: number, rateYaw: number, ratePitch: number, size: number, calm = 1, ownYaw = 0, ownPitch = 0): void {
    const { skill } = this
    // Wobble around the target, renewed about five times a second.
    const flat = Math.max(0.2, Math.cos(this.pitch))
    const quick = Math.sqrt(rateYaw * rateYaw * flat * flat + ratePitch * ratePitch) * 120
    const wide = (skill.wobble * DEG + quick * skill.sway) / calm
    const keep = 0.965, fresh = Math.sqrt(1 - keep * keep)
    this.offYaw = this.offYaw * keep + this.bell() * wide * fresh
    this.offPitch = this.offPitch * keep + this.bell() * wide * 0.7 * fresh
    // The motion of a target is picked up gradually.
    this.rateYaw += (rateYaw - this.rateYaw) * 0.16
    this.ratePitch += (ratePitch - this.ratePitch) * 0.16

    const dy = turnTo(this.yaw, yaw) + this.offYaw / flat, dp = pitch + this.offPitch - this.pitch
    const far = Math.sqrt(dy * dy * flat * flat + dp * dp)
    let my = this.rateYaw + ownYaw * 0.94, mp = this.ratePitch + ownPitch * 0.94
    if (this.left > 0) {
      const s = 1 - (this.left - 0.5) / this.long
      const pace = 30 * s * s * (1 - s) * (1 - s) / this.long
      my += this.stepYaw * pace; mp += this.stepPitch * pace
      if (--this.left === 0) this.rest = Math.max(1, Math.round(skill.correct * 120 * (0.7 + this.random() * 0.6)))
    } else if (far > Math.max(size * 1.4, 1.1 * DEG)) {
      // Follow gently until the next quick turn starts.
      if (this.rest > 0) { this.rest--; my += dy * 0.03; mp += dp * 0.03 }
      else {
        const time = (skill.turnBase + skill.turnRate * Math.log2(far / Math.max(size, 0.6 * DEG) + 1)) * calm
        this.long = this.left = Math.max(5, Math.round(time * 120 * (0.9 + this.random() * 0.2)))
        const reach = 1 - skill.turnError * 0.45 + this.bell() * skill.turnError, aside = this.bell() * skill.turnError * 0.5
        this.stepYaw = dy * reach - dp * aside
        this.stepPitch = dp * reach + dy * aside
      }
    } else {
      const pull = 0.075
      my += dy * pull; mp += dp * pull
      if (this.rest > 0) this.rest--
    }
    this.turn(my, mp, flat)
  }

  /** One step of a look around, when nothing presses: one motion without a jump that ends softly, and never turns faster than `most` radians a second. */
  drift(yaw: number, pitch: number, most = 5): void {
    this.left = this.rest = 0
    this.rateYaw = this.ratePitch = 0
    const flat = Math.max(0.2, Math.cos(this.pitch)), dy = turnTo(this.yaw, yaw), dp = pitch - this.pitch
    // A damped spring that forgets most of the way in 0.4 s, or sooner in a hurry.
    const pull = (most > 5 ? 14 : 10) / 120
    let my = this.lastYaw + pull * (pull * dy - 2 * this.lastYaw), mp = this.lastPitch + pull * (pull * dp - 2 * this.lastPitch)
    const fast = Math.sqrt(my * my * flat * flat + mp * mp) * 120 / most
    if (fast > 1) { my /= fast; mp /= fast }
    this.turn(my, mp, flat)
  }

  private turn(my: number, mp: number, flat: number): void {
    this.lastYaw = my; this.lastPitch = mp
    this.yaw += my
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch + mp))
    this.speed = Math.sqrt(my * my * flat * flat + mp * mp)
  }

  /** How far the view is from a direction, in radians. */
  off(yaw: number, pitch: number): number {
    const dy = turnTo(this.yaw, yaw) * Math.cos(pitch), dp = pitch - this.pitch
    return Math.sqrt(dy * dy + dp * dp)
  }
}
