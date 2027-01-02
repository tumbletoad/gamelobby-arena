import type { VisibleRunner } from './client.ts'
import type { Snapshot } from './snapshot.ts'
import type { Projectile, Runner } from '../sim/types.ts'
import type { Space } from '../sim/space.ts'
import { behind, meetRunner } from '../sim/shapes.ts'
import { flight } from '../sim/projectiles.ts'
import { DT } from '../sim/tuning.ts'

function confirmed(s: Snapshot, p: Projectile) {
  if (s.ack < p.seq) return false
  const shot = s.projectiles.find(q => q.owner === p.owner && q.seq === p.seq && q.kind === p.kind && q.index === p.index)
  // An interpolated picture can touch the capsule just past an integer age.
  // A sample at that age can still be on the near side of the contact.
  return !shot || shot.stuck !== -1 || shot.age > p.age
}

/** Presentation only. Keep the unimpeded path for a denial and hold the
 * picture at first contact until the host reaches that projectile age. */
export class Contacts {
  private prior = new Map<number, Projectile>()
  private readonly steps: { p: Projectile; x: number; y: number; z: number }[] = []
  private readonly held = new Map<number, Projectile>()
  private readonly meeting = { t: 0, head: false }

  clear() {
    this.prior.clear()
    this.steps.length = 0
    this.held.clear()
  }

  step(p: Projectile, id: number, x: number, y: number, z: number) {
    if (!this.held.has(id)) this.steps.push({ p: { ...p, id }, x, y, z })
  }

  /** Whether the picture holds this one at somebody, until the host has its say. */
  holds(id: number) { return this.held.has(id) }

  draw(s: Snapshot, self: Runner, shots: Projectile[], runners: VisibleRunner[], space: Space) {
    for (const [id, stop] of this.held) if (confirmed(s, stop)) this.held.delete(id)
    const trace = (p: Projectile, x: number, y: number, z: number, startAge: number) => {
      if (this.held.has(p.id)) return
      const dx = p.x - x, dy = p.y - y, dz = p.z - z
      if (!dx && !dy && !dz) return
      let nearest = 2
      for (const r of runners) {
        if (!r.alive || r.slot === self.slot || s.runners[r.slot].safeLeft || (self.team >= 0 && r.team === self.team)) continue
        if (!meetRunner(x, y, z, dx, dy, dz, r, flight[p.kind].radius, this.meeting)) continue
        if (this.meeting.t === 0 && (startAge || behind(x, z, dx, dz, r.x, r.z))) continue
        if (!space.sees(self.x, self.y + self.eye, self.z, r.x, r.y + r.eye * .7, r.z)) continue
        nearest = Math.min(nearest, this.meeting.t)
      }
      if (nearest > 1) return
      const age = Math.ceil(startAge + (p.age - startAge) * nearest)
      const stop = { ...p, age, x: x + dx * nearest, y: y + dy * nearest, z: z + dz * nearest, vx: 0, vy: 0, vz: 0 }
      if (!confirmed(s, stop)) this.held.set(p.id, stop)
    }

    // Only new whole steps were recorded. Replaying a command must not
    // test its old path against today's bodies. Finish with the partial step.
    for (const { p, x, y, z } of this.steps) {
      trace(p, x, y, z, p.age - 1)
      this.prior.set(p.id, p)
    }
    this.steps.length = 0
    const paths = new Map<number, Projectile>()
    for (const p of shots) {
      if (p.owner !== self.slot || p.seq < 0 || p.stuck !== -1 || p.kind === 'charge') continue
      paths.set(p.id, p)
      const old = this.prior.get(p.id)
      const dt = p.age * DT
      trace(p, old?.x ?? p.x - p.vx * dt, old?.y ?? p.y - p.vy * dt, old?.z ?? p.z - p.vz * dt, old?.age ?? 0)
    }
    this.prior = paths
    for (const stop of this.held.values()) {
      const i = shots.findIndex(p => p.id === stop.id)
      // The unimpeded prediction may already have reached the wall behind them.
      if (i < 0) shots.push(stop)
      else shots[i] = stop
    }
  }
}
