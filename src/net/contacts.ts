import type { VisibleRunner } from './client.ts'
import type { Snapshot } from './snapshot.ts'
import type { Projectile, Runner } from '../sim/types.ts'
import type { Space } from '../sim/space.ts'
import { meetRunner } from '../sim/shapes.ts'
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
  private prior: Projectile[] = []
  private readonly held = new Map<number, Projectile>()
  private readonly meeting = { t: 0, head: false }

  clear() {
    this.prior = []
    this.held.clear()
  }

  draw(s: Snapshot, self: Runner, shots: Projectile[], runners: VisibleRunner[], space: Space) {
    for (const [id, stop] of this.held) if (confirmed(s, stop)) this.held.delete(id)
    const paths: Projectile[] = []
    for (const p of shots) {
      if (p.owner !== self.slot || p.seq < 0 || p.stuck !== -1 || p.kind === 'charge') continue
      paths.push(p)
      if (this.held.has(p.id)) continue
      const old = this.prior.find(q => q.id === p.id)
      // A low frame rate can put the first picture several steps past launch.
      const dt = p.age * DT
      const x = old?.x ?? p.x - p.vx * dt, y = old?.y ?? p.y - p.vy * dt, z = old?.z ?? p.z - p.vz * dt
      const dx = p.x - x, dy = p.y - y, dz = p.z - z
      let nearest = 2
      for (const r of runners) {
        if (!r.alive || r.slot === self.slot || s.runners[r.slot].safeLeft || (self.team >= 0 && r.team === self.team)) continue
        if (!meetRunner(x, y, z, dx, dy, dz, r.x, r.y, r.z, r.low, flight[p.kind].radius, this.meeting)) continue
        if (old && this.meeting.t === 0) continue
        if (!space.sees(self.x, self.y + self.eye, self.z, r.x, r.y + r.eye * .7, r.z)) continue
        nearest = Math.min(nearest, this.meeting.t)
      }
      if (nearest > 1) continue
      const age = Math.ceil((old?.age ?? 0) * (1 - nearest) + p.age * nearest)
      const stop = { ...p, age, x: x + dx * nearest, y: y + dy * nearest, z: z + dz * nearest, vx: 0, vy: 0, vz: 0 }
      if (!confirmed(s, stop)) this.held.set(p.id, stop)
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
