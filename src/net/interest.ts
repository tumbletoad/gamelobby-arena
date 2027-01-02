import type { GameEvent, Projectile, Runner } from '../sim/types.ts'
import type { World } from '../sim/world.ts'
import type { Vec } from '../sim/math.ts'
import { eyeHeight } from '../sim/move.ts'
import { pointsOf } from '../sim/shapes.ts'
import { Blocks, createTrace, type Solid } from '../sim/solids.ts'
import { body, steps, TICK } from '../sim/tuning.ts'
import { cue, sound, type Cue } from './cues.ts'
import type { Snapshot } from './snapshot.ts'

export function distance2(a: Vec, b: Vec) {
  const x = a.x - b.x, y = a.y - b.y, z = a.z - b.z
  return x * x + y * y + z * z
}

const trace = createTrace()
const observer = { x: 0, y: 0, z: 0 }, target = { x: 0, y: 0, z: 0 }

/** Leave room for both shoulders. Clipping only the centre could put the
 * projected shoulder through a thin wall and expose the whole runner. */
function lead(w: World, r: Runner, dt: number, out: Vec) {
  const y = r.y + eyeHeight(r)
  const t = dt * w.space.sweep(trace, r.x, y, r.z, r.x + r.vx * dt, y + r.vy * dt, r.z + r.vz * dt,
    body.half, 0, body.half, Blocks.sight).t
  out.x = r.x + r.vx * t; out.y = y + r.vy * t; out.z = r.z + r.vz * t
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

function clear(w: World, walls: (Solid | null)[], key: number,
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  const wall = walls[key]
  if (wall && blocked(wall, x0, y0, z0, x1, y1, z1)) return false
  const hit = w.space.ray(trace, x0, y0, z0, x1, y1, z1, Blocks.sight)
  if (hit.mover === -1) walls[key] = hit.solid
  return hit.t === 1 && !hit.inside
}

/** Full circle because look direction can change between any two steps. */
function sight(w: World, a: Runner, b: Runner, seconds: number, walls: (Solid | null)[], base: number) {
  const key = base + b.slot * 9, y = a.y + eyeHeight(a), at = pointsOf(a, b)
  for (let i = 0; i < 7; i++) if (clear(w, walls, key + i, a.x, y, a.z, at[i * 3], at[i * 3 + 1], at[i * 3 + 2])) return true
  if (a.vx === 0 && a.vy === 0 && a.vz === 0 && b.vx === 0 && b.vy === 0 && b.vz === 0) return false
  const p = observer, q = target, sx = at[9] - b.x, sz = at[11] - b.z
  if (Number.isNaN(p.y)) lead(w, a, seconds, p)
  lead(w, b, seconds, q)
  return clear(w, walls, key + 7, p.x, p.y, p.z, q.x + sx, q.y, q.z + sz) ||
    clear(w, walls, key + 8, p.x, p.y, p.z, q.x - sx, q.y, q.z - sz)
}

// Match the audible ranges in audio/mix. A heard sound never sets a visibility bit.
function reach(e: GameEvent) {
  switch (e.type) {
    case 'fire': case 'ram': case 'tether': case 'throw': return 62
    case 'slide': case 'land': case 'jump': case 'kick': case 'splash':
    case 'bounce': case 'impact': return 28
    case 'pickup': case 'return': case 'spawn': case 'swap': case 'dry': return 34
    case 'shield-break': case 'shield-return': return 36
    case 'explode': return 75
    default: return 0
  }
}

/** Whether pellets that meet a wall there are heard by one who looks from here. Only who sees the place hears them, on the host as in a prediction. */
export const carries = (w: World, r: Runner, e: Extract<GameEvent, { type: 'impact' | 'bounce' }>) =>
  distance2(r, e) < reach(e) ** 2 && w.space.sees(r.x, r.y + eyeHeight(r), r.z, e.x, e.y, e.z)

/** Whoever has to wait longer than this watches friends meanwhile. An ordinary return is sooner. */
const WATCH = steps(3)
/** A friend who just fell is looked at for a moment longer. */
const LINGER = steps(1.5)
/** Every pair of eyes keeps its own hints. */
const hints = (a: Runner, e: Runner) => e === a ? 0 : (e.slot + 1) * 256

/** Whom a player sees through any of these eyes. */
export function visibleSlots(w: World, a: Runner, rttMs: number, walls: (Solid | null)[] = [], eyes: readonly Runner[] = [a]): number {
  let mask = 1 << a.slot
  const horizon = Math.min(.25, .05 + rttMs / 1000)
  for (const e of eyes) {
    observer.y = NaN
    for (const r of w.runners) {
      if (!(mask & (1 << r.slot)) && (!w.enemies(a, r) || sight(w, e, r, horizon, walls, hints(a, e)))) mask |= 1 << r.slot
    }
  }
  return mask
}


/** In a full packet the nearest come first. The pellets of one shot stay together and in their order, because the first that meets a wall speaks for the others, on the host as in a prediction. */
export function prioritise(a: Runner, list: Projectile[], eyes: readonly Runner[] = [a]) {
  if (list.length <= 32) return list
  const far = new Map<unknown, number>(), shot = (p: Projectile) => p.kind === 'fragment' ? p.owner * 256 + p.age : p
  for (const p of list) far.set(shot(p), eyes.reduce((least, e) => Math.min(least, distance2(p, e)), far.get(shot(p)) ?? Infinity))
  return list.sort((p, q) => Number(q.owner === a.slot) - Number(p.owner === a.slot) || far.get(shot(p))! - far.get(shot(q))! || p.index - q.index)
}

/** Per listener. Keep only static blocker hints and sound cadence between sends. */
export class Interest {
  private runnerWalls: (Solid | null)[] = []
  private itemWalls: (Solid | null)[] = []
  private shotWalls: (Solid | null)[] = []
  private stride = new Float32Array(8)
  private flightAt = new Uint32Array(128)
  private lastFlight = new Uint32Array(128)
  /** The last tick at which each runner lived. */
  private lived = new Float64Array(8).fill(-Infinity)
  /** Through whose eyes the listener sees: the own ones, and those of friends during a long wait. Never more than the team knows already. */
  private eyes: Runner[] = []
  private nextId = 1
  private readonly flightIds = new Map<number, { id: number; tick: number }>()
  private readonly tell: (e: GameEvent | Cue) => void

  constructor(tell: (e: GameEvent | Cue) => void) { this.tell = tell }

  filter(w: World, a: Runner, s: Snapshot, events: GameEvent[], shots?: readonly Projectile[]) {
    for (const r of w.runners) if (r.alive) this.lived[r.slot] = w.tick
    this.eyes = a.alive || a.team === -1 || a.respawnLeft <= WATCH ? [a]
      : [a, ...w.runners.filter(r => r !== a && r.team === a.team && w.tick - this.lived[r.slot] < LINGER)]
    const mask = s.visible = visibleSlots(w, a, s.rtt, this.runnerWalls, this.eyes)
    for (const r of w.runners) {
      const i = r.slot, swim = r.water >= 2
      const ears = (mask & (1 << i)) || !r.alive || r.sliding || !(swim || r.grounded) ? undefined : this.near(r, 28)
      if (!ears) {
        this.stride[i] = 0
        continue
      }
      const speed = Math.hypot(r.vx, r.vz), step = swim ? 2.67 : 1.87
      this.stride[i] = speed > .6 ? this.stride[i] + speed * 2 / TICK : 0
      if (this.stride[i] >= step) {
        this.stride[i] %= step
        this.hear(w, a, swim ? 'swim' : r.water ? 'wade' : 'step.concrete', ears, r)
      }
    }
    for (let i = 0; i < w.items.length; i++) {
      const item = w.items[i]
      s.waits[i] = this.sees(w, a, item, .4, this.itemWalls, i) ? item.wait : -1
    }
    for (const e of events) this.event(w, a, s, e)
    for (const p of shots ?? w.projectiles) {
      const key = p.id & 127
      if (p.stuck >= 0 && !(mask & (1 << p.stuck))) continue
      if (this.sees(w, a, p, 0, this.shotWalls, key)) {
        // Gaps in the world's IDs would reveal launches in other rooms.
        let local = this.flightIds.get(p.id)
        if (!local) {
          local = { id: this.nextId++, tick: w.tick }
          this.flightIds.set(p.id, local)
        }
        local.tick = w.tick
        s.projectiles.push({ ...p, id: local.id })
        continue
      }
      const ears = p.stuck === -1 && p.index === 0 && (this.lastFlight[key] !== p.id || w.tick >= this.flightAt[key]) ? this.near(p, 18) : undefined
      if (ears) {
        this.lastFlight[key] = p.id
        this.flightAt[key] = w.tick + 36
        this.hear(w, a, 'fly.' + p.kind, ears, p)
      }
    }
    for (const [id, local] of this.flightIds) if (local.tick !== w.tick) this.flightIds.delete(id)
    prioritise(a, s.projectiles, this.eyes)
  }

  private sees(w: World, a: Runner, p: Vec, h: number, walls: (Solid | null)[], key: number) {
    return this.eyes.some(e => clear(w, walls, hints(a, e) + key, e.x, e.y + eyeHeight(e), e.z, p.x, p.y + h, p.z))
  }
  /** Who of them is nearest to a place, if anybody is within reach. A hidden sound is told from there. */
  private near(p: Vec, metres: number): Runner | undefined {
    let best: Runner | undefined, least = metres * metres
    for (const e of this.eyes) { const d = distance2(e, p); if (d < least) { least = d; best = e } }
    return best
  }
  private hear(w: World, a: Runner, id: string, from: Runner, at: Vec, tick = w.tick) { this.tell(cue(tick, id, from, at, from === a ? -1 : from.slot)) }

  private event(w: World, a: Runner, s: Snapshot, e: GameEvent) {
    const visible = (s.visible & (1 << e.slot)) !== 0
    if (e.type === 'step' && e.slot !== a.slot) return // Only moves the own picture.
    if (e.type === 'map') {
      if (s.announcements?.includes(e.name)) this.tell(e)
      return
    }
    if (e.type === 'death') return this.tell(visible ? e : { ...e, vx: 0, vy: 0, vz: 0 })
    if (e.type === 'hit') {
      if (e.slot === a.slot) this.tell(e)
      else if (e.attacker === a.slot) this.tell(visible ? e : { ...e, x: a.x, y: a.y, z: a.z, left: undefined, through: undefined })
      return
    }
    if (e.type === 'shot' && e.victim >= 0 && !(s.visible & (1 << e.victim))) return
    if ('pellets' in e) {
      // The place is in sight, but that does not say who shot.
      if (this.eyes.some(r => carries(w, r, e))) this.tell(visible ? e : { ...e, slot: -1 })
      return
    }
    let at: Vec
    if (e.type === 'explode' || e.type === 'bounce' || e.type === 'impact') {
      at = e
      if (this.eyes.some(r => w.space.sees(r.x, r.y + eyeHeight(r), r.z, e.x, e.y, e.z))) return this.tell(e)
    } else if (e.type === 'return' || e.type === 'pickup') {
      at = w.items[e.item]
      if (e.slot === a.slot || (s.waits[e.item] >= 0 && (e.type === 'return' || visible))) return this.tell(e)
    } else {
      if (visible) return this.tell(e)
      at = w.runners[e.slot]
    }
    const radius = reach(e)
    const ears = radius && at ? this.near(at, radius) : undefined, id = ears && sound(e)
    if (id) this.hear(w, a, id, ears, at, e.tick)
  }
}
