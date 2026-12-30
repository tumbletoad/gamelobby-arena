import type { GameEvent, Projectile, Runner } from '../sim/types.ts'
import type { World } from '../sim/world.ts'
import type { Vec } from '../sim/math.ts'
import { eyeHeight } from '../sim/move.ts'
import { Blocks, createTrace, type Solid } from '../sim/solids.ts'

export function distance2(a: Vec, b: Vec) {
  const x = a.x - b.x, y = a.y - b.y, z = a.z - b.z
  return x * x + y * y + z * z
}

const trace = createTrace()

/** Cap the leading point at a wall. Looking through it could expose the whole room. */
function lead(w: World, r: Runner, dt: number) {
  const y = r.y + eyeHeight(r)
  const t = dt * w.space.ray(trace, r.x, y, r.z, r.x + r.vx * dt, y + r.vy * dt, r.z + r.vz * dt, Blocks.sight).t
  return { x: r.x + r.vx * t, y: y + r.vy * t, z: r.z + r.vz * t }
}

/** Test the previous fixed obstruction first. A hint is never sufficient on
 * its own. Prove that today's line still passes through all its half-spaces. */
function blocked(wall: Solid, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  let near = 0, far = 1
  const planes = wall.planes
  for (let i = 0; i < wall.faces * 4; i += 4) {
    const x = planes[i], h = planes[i + 1], z = planes[i + 2], d = planes[i + 3]
    const start = x * x0 + h * y0 + z * z0 - d
    const end = x * x1 + h * y1 + z * z1 - d
    if (start > 0) {
      if (end > 0) return false
      near = Math.max(near, start / (start - end))
    } else if (end > 0) far = Math.min(far, start / (start - end))
    if (near >= far) return false
  }
  return true
}

/** Full circle because look direction can change between any two steps. */
function sight(w: World, a: Runner, b: Runner, seconds: number, walls: (Solid | null)[]) {
  const space = w.space, y = a.y + eyeHeight(a), top = b.y + (b.low ? 1.04 : 1.81)
  const sees = (index: number, x: number, h: number, z: number, fromX = a.x, fromY = y, fromZ = a.z) => {
    const key = b.slot * 7 + index, wall = walls[key]
    if (wall && blocked(wall, fromX, fromY, fromZ, x, h, z)) return false
    const hit = space.ray(trace, fromX, fromY, fromZ, x, h, z, Blocks.sight)
    if (hit.mover === -1) walls[key] = hit.solid
    return hit.t === 1 && !hit.inside
  }
  const chest = top - .53
  if (sees(0, b.x, chest, b.z) || sees(1, b.x, top, b.z) || sees(2, b.x, b.y + .15, b.z)) return true
  const dx = b.x - a.x, dz = b.z - a.z, span = .42 / (Math.sqrt(dx * dx + dz * dz) || 1)
  const sx = dz * span, sz = -dx * span
  if (sees(3, b.x + sx, chest, b.z + sz) || sees(4, b.x - sx, chest, b.z - sz)) return true
  if (a.vx === 0 && a.vy === 0 && a.vz === 0 && b.vx === 0 && b.vy === 0 && b.vz === 0) return false
  const p = lead(w, a, seconds), q = lead(w, b, seconds)
  return sees(5, q.x + sx, q.y, q.z + sz, p.x, p.y, p.z) || sees(6, q.x - sx, q.y, q.z - sz, p.x, p.y, p.z)
}

// Muffled sounds still travel through walls. Match the audible ranges in audio/mix.
function sound(e: GameEvent) {
  switch (e.type) {
    case 'fire': case 'ram': case 'tether': case 'throw': return 62
    case 'slide': case 'land': case 'jump': case 'kick': case 'splash': return 28
    case 'pickup': case 'spawn': case 'swap': case 'dry': return 34
    case 'shield-break': case 'shield-return': return 36
    default: return 0
  }
}

export function visibleSlots(w: World, a: Runner, rttMs: number, events: GameEvent[], walls: (Solid | null)[] = []): number {
  let mask = 1 << a.slot
  const horizon = Math.min(.25, .05 + rttMs / 1000)
  for (const r of w.runners) {
    if (r === a) continue
    const d = distance2(a, r)
    const feet = r.alive && (r.grounded || r.water >= 2) && r.vx * r.vx + r.vz * r.vz > .36
    if (!w.enemies(a, r) || (feet && d < 28 ** 2) || (r.tether && d < 62 ** 2) || sight(w, a, r, horizon, walls)) {
      mask |= 1 << r.slot
    }
  }
  for (const e of events) {
    const radius = sound(e)
    if (radius && e.slot >= 0 && distance2(a, w.runners[e.slot]) < radius * radius) mask |= 1 << e.slot
  }
  return mask
}

export function noticeable(w: World, a: Runner, mask: number, e: GameEvent): boolean {
  if (e.slot === a.slot || e.type === 'map' || e.type === 'death') return true
  if (e.type === 'hit') return e.attacker === a.slot
  // Keep the muzzle sound but don't identify an unseen victim at the ray endpoint.
  if (e.type === 'shot' && e.victim >= 0 && !(mask & (1 << e.victim))) return false
  if (e.type === 'return') {
    const item = w.items[e.item]
    return distance2(a, item) < 34 ** 2 || w.space.sees(a.x, a.y + eyeHeight(a), a.z, item.x, item.y + .4, item.z)
  }
  if (e.type === 'explode' || e.type === 'bounce' || e.type === 'impact') {
    return distance2(a, e) < (e.type === 'explode' ? 75 : 28) ** 2 ||
      w.space.sees(a.x, a.y + eyeHeight(a), a.z, e.x, e.y, e.z)
  }
  return !!(mask & (1 << e.slot))
}

export function flights(a: Runner, mask: number, all: Projectile[]): Projectile[] {
  // A rivet attached to a hidden opponent would be a tracking beacon.
  const list = all.filter(p => p.stuck < 0 || (mask & (1 << p.stuck)))
  if (list.length > 32) list.sort((p, q) =>
    Number(q.owner === a.slot) - Number(p.owner === a.slot) || distance2(p, a) - distance2(q, a))
  return list
}
