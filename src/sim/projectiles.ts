import type { Space } from './space.ts'
import { Blocks, createTrace, type Trace } from './solids.ts'
import { snap } from './math.ts'
import { DT, move, tools } from './tuning.ts'
import type { Projectile, ProjectileKind } from './types.ts'

interface Flight { radius: number; life: number; bounces: number; keep: number; gravity: number }

export const flight: Record<ProjectileKind, Flight> = {
  rivet: { radius: 0.05, life: tools.riveter.alt.life, bounces: 0, keep: 0, gravity: 0 },
  fragment: { radius: 0.04, life: tools.breaker.life, bounces: tools.breaker.bounces, keep: 0.8, gravity: 0 },
  puck: { radius: 0.14, life: tools.breaker.alt.life, bounces: tools.breaker.alt.bounces, keep: 1, gravity: 0.35 },
  slug: { radius: 0.1, life: tools.piledriver.life, bounces: 0, keep: 0, gravity: 0 },
  charge: { radius: 0.12, life: tools.charge.life, bounces: 99, keep: tools.charge.bounce, gravity: 1 },
}

/** Same path in the authority and on every screen. Returns the wall it met, or null. */
const trace = createTrace()
export function fly(p: Projectile, space: Space): Trace | null {
  p.age++
  if (p.stuck !== -1) return null
  const spec = flight[p.kind]
  p.vy -= move.gravity * spec.gravity * DT
  const dx = p.vx * DT, dy = p.vy * DT, dz = p.vz * DT
  const f = spec.radius
  const hit = space.sweep(trace, p.x, p.y, p.z, p.x + dx, p.y + dy, p.z + dz, f, f, f, Blocks.shots)
  p.x = snap(p.x + dx * hit.t); p.y = snap(p.y + dy * hit.t); p.z = snap(p.z + dz * hit.t)
  return hit.t < 1 ? hit : null
}

/** Turns a projectile around after a wall. Returns false when it cannot bounce any more. */
export function bounce(p: Projectile, nx: number, ny: number, nz: number): boolean {
  const spec = flight[p.kind]
  if (p.bounces >= spec.bounces) return false
  const into = p.vx * nx + p.vy * ny + p.vz * nz
  // A charge that lies still meets the floor in every step. Those are no bounces, or it would be gone before it bursts.
  if (p.kind !== 'charge' || into < -1.1) p.bounces++
  p.vx = (p.vx - 2 * into * nx) * spec.keep
  p.vy = (p.vy - 2 * into * ny) * spec.keep
  p.vz = (p.vz - 2 * into * nz) * spec.keep
  if (p.kind === 'charge' && Math.abs(p.vy) < 1.1 && ny > 0.7) p.vy = 0
  return true
}
