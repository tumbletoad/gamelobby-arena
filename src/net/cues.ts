import type { Vec } from '../sim/math.ts'
import { rolls } from '../sim/projectiles.ts'
import { toolNames, type GameEvent } from '../sim/types.ts'
import type { Bits } from './bits.ts'

/** Sound only. No entity ID, velocity, precise position or item index. */
export interface Cue {
  type: 'cue'
  tick: number
  id: string
  bearing: number
  distance: number
  level: number
  /** Slot of the friend from whose ears it is measured, or -1 for the own ones. */
  ears: number
}

export interface SoundCue extends Vec { id: string }

const sounds = [
  'step.concrete', 'swim', 'wade', 'jump', 'splash', 'slide.concrete', 'kick.concrete', 'land.concrete',
  'throw', 'spawn', 'tether', 'release', 'shield.break', 'shield.return', 'impact.concrete',
  'ram.surface', 'ram.air', 'ram.runner', 'ram.target', 'ram.projectile',
  ...toolNames.flatMap(id => ['.fire', '.alt', '.raise', '.dry'].map(suffix => id + suffix)),
  ...['rivet', 'fragment', 'charge', 'slug', 'puck'].flatMap(id => ['explode.', 'fly.', 'bounce.'].map(prefix => prefix + id)),
  ...['breaker', 'arc', 'piledriver', 'plumbline', 'health', 'health-large', 'plate', 'charges']
    .flatMap(id => ['pickup.' + id, 'return.' + id]),
]

export function sound(e: GameEvent): string | undefined {
  switch (e.type) {
    case 'jump': case 'splash': case 'throw': case 'spawn': return e.type
    case 'slide': case 'kick': case 'land': return e.type + '.concrete'
    case 'fire': return toolNames[e.tool] + (e.alt ? '.alt' : '.fire')
    case 'swap': case 'dry': return toolNames[e.tool] + (e.type === 'dry' ? '.dry' : '.raise')
    case 'shield-break': case 'shield-return': return e.type === 'shield-break' ? 'shield.break' : 'shield.return'
    case 'ram': return 'ram.' + e.on
    case 'tether': return e.on ? 'arc.alt' : 'release'
    case 'bounce': return e.kind === 'fragment' || e.kind === 'charge' && e.speed! < rolls ? undefined : 'bounce.' + e.kind
    case 'pickup': case 'return': case 'explode': return e.type + '.' + e.kind
    // The pellets of somebody unseen stay silent, or each shot would tell of its thrower twice more.
    case 'impact': return e.kind === 'fragment' ? undefined : 'impact.concrete'
  }
}

export function cue(tick: number, id: string, a: Vec, b: Vec, ears = -1): Cue {
  const x = b.x - a.x, z = b.z - a.z
  return {
    type: 'cue', tick, id, ears,
    bearing: Math.round(Math.atan2(z, x) * 8 / Math.PI) & 15,
    distance: Math.min(15, Math.floor(Math.hypot(x, z) / 8)),
    level: Math.abs(b.y - a.y) < 3 ? 0 : b.y > a.y ? 1 : 2,
  }
}

export function locate(c: Cue, listener: Vec): SoundCue {
  const angle = c.bearing * Math.PI / 8, range = 4 + c.distance * 8
  return { id: c.id, x: listener.x + Math.cos(angle) * range,
    y: listener.y + (c.level === 0 ? .4 : c.level === 1 ? 6 : -6), z: listener.z + Math.sin(angle) * range }
}

export function writeCue(b: Bits, e: Cue) {
  b.uint(7, sounds.indexOf(e.id))
  b.uint(4, e.bearing)
  b.uint(4, e.distance)
  b.uint(2, e.level)
  b.flag(e.ears >= 0)
  if (e.ears >= 0) b.uint(3, e.ears)
}

export function readCue(b: Bits, tick: number): Cue {
  const id = sounds[b.uint(7)]
  if (!id) throw new RangeError('Unknown sound')
  return { type: 'cue', tick, id, bearing: b.uint(4), distance: b.uint(4), level: b.uint(2), ears: b.flag() ? b.uint(3) : -1 }
}
