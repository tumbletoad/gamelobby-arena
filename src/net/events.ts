import type { ItemKind } from '../map/contract.ts'
import { feats, type GameEvent, type ProjectileKind, type Cause } from '../sim/types.ts'
import type { Surface } from '../sim/solids.ts'
import { clamp, GRID } from '../sim/math.ts'
import { rolls } from '../sim/projectiles.ts'
import { tools } from '../sim/tuning.ts'
import type { Bits } from './bits.ts'
import { readCue, writeCue, type Cue } from './cues.ts'

export const kinds: ProjectileKind[] = ['rivet', 'fragment', 'puck', 'slug', 'charge']
export const surfaces: (Surface | null)[] = [null, 'concrete', 'tile', 'iron', 'grate', 'stone', 'sand', 'wood', 'glass', 'rubber']
const items: ItemKind[] = ['breaker', 'arc', 'piledriver', 'plumbline', 'health', 'health-large', 'plate', 'charges']
const causes: Cause[] = ['riveter', 'breaker', 'arc', 'piledriver', 'plumbline', 'charge', 'ram', 'fall', 'machine', 'water']
const contacts = ['air', 'surface', 'runner', 'projectile', 'target'] as const
const types: GameEvent['type'][] = [
  'fire', 'dry', 'swap', 'shot', 'impact', 'bounce', 'explode', 'hit', 'shield-break', 'shield-return',
  'spawn', 'throw', 'slide', 'death', 'jump', 'splash', 'kick', 'land', 'step', 'ram', 'tether', 'pickup', 'return', 'map',
]

export interface Notice { id: number; event: GameEvent | Cue; retry: number }

/** Spatial events carry their own coordinates even when the owner has gone out of sight. */
export function writeEvent(b: Bits, e: GameEvent | Cue, tick: number, self: number, names?: readonly string[]) {
  if (e.type === 'cue') {
    b.uint(5, 31)
    b.delta(e.tick, tick)
    return writeCue(b, e)
  }
  b.uint(5, types.indexOf(e.type))
  b.delta(e.tick, tick)
  b.uint(4, e.slot + 1)
  if (b.flag(e.slot === self && e.seq !== undefined)) b.uint(24, e.seq)
  if ('tool' in e) b.uint(3, e.tool)
  if ('kind' in e && !('item' in e)) b.uint(3, kinds.indexOf(e.kind))
  if ('x' in e) { b.delta(e.x, 0, GRID); b.delta(e.y, 0, GRID); b.delta(e.z, 0, GRID) }
  if ('surface' in e) b.uint(4, surfaces.indexOf(e.surface))
  if ('nx' in e) {
    b.delta(e.nx, 0, GRID)
    if ('ny' in e) b.delta(e.ny, 0, GRID)
    b.delta(e.nz, 0, GRID)
  }
  switch (e.type) {
    case 'fire': b.flag(e.alt); break
    case 'shot':
      b.delta(e.tx, 0, GRID); b.delta(e.ty, 0, GRID); b.delta(e.tz, 0, GRID); b.uint(4, e.victim + 1)
      break
    case 'hit':
      b.uint(4, e.attacker + 1); b.uint(4, causes.indexOf(e.cause)); b.delta(e.amount, 0, GRID); b.flag(e.shield); b.flag(e.broke); b.flag(e.head)
      if (e.shield) b.uint(3, e.left)
      if (e.broke && b.flag(e.through !== undefined)) b.delta(e.through, 0, GRID)
      if (b.flag(!!e.spare)) b.delta(e.spare!, 0, GRID)
      b.flag(!!e.rest)
      break
    case 'impact': case 'bounce':
      if (e.kind === 'fragment') {
        b.uint(9, e.pellets!)
        if (e.slot === self && e.seq !== undefined) b.uint(6, e.tick - e.shot!)
      }
      // By the root, so soft contacts stay apart. All from 19 m/s are one. What is heard is never told as something that only rolls.
      else if (e.kind !== 'rivet') b.uint(4, clamp(Math.round(Math.sqrt(12 * Math.max(0, e.speed!))), e.speed! < rolls ? 0 : 3, 15))
      if (e.kind === 'puck' && e.type === 'bounce') {
        b.uint(7, Math.round(Math.atan2(e.vz!, e.vx!) * 64 / Math.PI) & 127)
        b.uint(6, Math.round((Math.atan2(e.vy!, Math.hypot(e.vx!, e.vz!)) / Math.PI + .5) * 63))
      }
      break
    case 'explode': b.delta(e.radius, 0, 100); break
    case 'death':
      b.uint(4, e.attacker + 1); b.uint(4, causes.indexOf(e.cause))
      b.delta(e.vx, 0, GRID); b.delta(e.vy, 0, GRID); b.delta(e.vz, 0, GRID)
      b.uint(3, e.feat ? feats.indexOf(e.feat) + 1 : 0); b.uint(3, e.run)
      break
    case 'land': b.delta(e.speed, 0, GRID); break
    case 'step': b.delta(e.rise, 0, GRID); break
    case 'ram': b.uint(3, contacts.indexOf(e.on)); break
    case 'tether': b.flag(e.on); break
    case 'spawn': b.uint(20, e.yaw); break
    case 'pickup': case 'return': b.uint(8, e.item); b.uint(3, items.indexOf(e.kind)); break
    case 'map': {
      b.uint(8, names?.indexOf(e.name))
      b.delta(e.value, 0, GRID)
    }
  }
}

export function readEvent(b: Bits, tick: number, names?: readonly string[]): GameEvent | Cue {
  const index = b.uint(5)
  if (index === 31) return readCue(b, b.delta(0, tick))
  const type = types[index]
  const base = { tick: b.delta(0, tick), slot: b.uint(4) - 1, ...(b.flag() && { seq: b.uint(24) }) }
  const grid = () => b.delta(0, 0, GRID)
  const position = () => ({ x: grid(), y: grid(), z: grid() })
  const contact = () => ({ surface: surfaces[b.uint(4)], nx: grid(), ny: grid(), nz: grid() })
  switch (type) {
    case 'fire': return { ...base, type, tool: b.uint(3), alt: b.flag() }
    case 'dry': case 'swap': return { ...base, type, tool: b.uint(3) }
    case 'shot': return { ...base, type, tool: b.uint(3), ...position(), ...contact(), tx: grid(), ty: grid(), tz: grid(), victim: b.uint(4) - 1 }
    case 'impact': case 'bounce': {
      const kind = kinds[b.uint(3)], e = { ...base, type, kind, ...position(), ...contact() }
      if (kind === 'rivet') return e
      if (kind === 'fragment') {
        const pellets = b.uint(9)
        if (!pellets) throw new RangeError('No pellet')
        return { ...e, pellets, ...(e.seq !== undefined && { shot: e.tick - b.uint(6) }) }
      }
      const speed = b.uint(4) ** 2 / 12
      if (kind !== 'puck' || type !== 'bounce') return { ...e, speed }
      const yaw = b.uint(7) * Math.PI / 64, pitch = (b.uint(6) / 63 - .5) * Math.PI, on = tools.breaker.alt.speed
      return { ...e, speed, vx: Math.cos(yaw) * Math.cos(pitch) * on, vy: Math.sin(pitch) * on, vz: Math.sin(yaw) * Math.cos(pitch) * on }
    }
    case 'explode': return { ...base, type, kind: kinds[b.uint(3)], ...position(), radius: b.delta(0, 0, 100) }
    case 'hit': {
      const hit = { ...base, type, ...position(), attacker: b.uint(4) - 1, cause: causes[b.uint(4)], amount: grid(), shield: b.flag(), broke: b.flag(), head: b.flag() }
      // A shield that holds is never at level 0. That stands for one nobody tells of.
      const left = hit.shield && b.uint(3)
      return { ...hit, ...(left && { left }), ...(hit.broke && b.flag() && { through: grid() }), ...(b.flag() && { spare: grid() }), ...(b.flag() && { rest: true as const }) }
    }
    case 'shield-break': case 'shield-return': case 'throw': case 'slide': case 'jump': case 'splash':
      return { ...base, type }
    case 'spawn': return { ...base, type, yaw: b.uint(20) }
    case 'death': return { ...base, type, attacker: b.uint(4) - 1, cause: causes[b.uint(4)], vx: grid(), vy: grid(), vz: grid(), feat: feats[b.uint(3) - 1] ?? null, run: b.uint(3) }
    case 'kick': return { ...base, type, nx: grid(), nz: grid() }
    case 'land': return { ...base, type, surface: surfaces[b.uint(4)], speed: grid() }
    case 'step': return { ...base, type, rise: grid() }
    case 'ram': return { ...base, type, ...position(), on: contacts[b.uint(3)] }
    case 'tether': return { ...base, type, ...position(), on: b.flag() }
    case 'pickup': case 'return': return { ...base, type, item: b.uint(8), kind: items[b.uint(3)] }
    case 'map': {
      const at = position(), name = names?.[b.uint(8)]
      if (!name) throw new RangeError('Unknown announcement')
      return { ...base, type, ...at, name, value: grid() }
    }
    default: throw new RangeError('Unknown event')
  }
}
