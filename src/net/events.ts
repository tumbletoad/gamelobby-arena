import type { ItemKind } from '../map/contract.ts'
import { feats, type GameEvent, type ProjectileKind, type Cause } from '../sim/types.ts'
import type { Surface } from '../sim/solids.ts'
import { GRID } from '../sim/math.ts'
import type { Bits } from './bits.ts'

export const kinds: ProjectileKind[] = ['rivet', 'fragment', 'puck', 'slug', 'charge']
export const surfaces: (Surface | null)[] = [null, 'concrete', 'tile', 'iron', 'grate', 'stone', 'sand', 'wood', 'glass', 'rubber']
const items: ItemKind[] = ['breaker', 'arc', 'piledriver', 'plumbline', 'health', 'health-large', 'plate', 'charges']
const causes: Cause[] = ['riveter', 'breaker', 'arc', 'piledriver', 'plumbline', 'charge', 'ram', 'fall', 'machine']
const contacts = ['air', 'surface', 'runner', 'projectile', 'target'] as const
const types: GameEvent['type'][] = [
  'fire', 'dry', 'swap', 'shot', 'impact', 'bounce', 'explode', 'hit', 'shield-break', 'shield-return',
  'spawn', 'throw', 'slide', 'death', 'jump', 'splash', 'kick', 'land', 'step', 'ram', 'tether', 'pickup', 'return', 'map',
]
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

export interface Notice { id: number; event: GameEvent; retry: number }

/** Spatial events carry their own coordinates even when the owner has gone out of sight. */
export function writeEvent(b: Bits, e: GameEvent, tick: number, self: number) {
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
      b.uint(4, e.attacker + 1); b.delta(e.amount, 0, GRID); b.flag(e.shield); b.flag(e.head)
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
    case 'pickup': case 'return': b.uint(8, e.item); b.uint(3, items.indexOf(e.kind)); break
    case 'map': {
      const bytes = encoder.encode(e.name)
      b.uint(8, bytes.length)
      for (const byte of bytes) b.uint(8, byte)
      b.delta(e.value, 0, GRID)
    }
  }
}

export function readEvent(b: Bits, tick: number): GameEvent {
  const type = types[b.uint(5)]
  const base = { tick: b.delta(0, tick), slot: b.uint(4) - 1, ...(b.flag() && { seq: b.uint(24) }) }
  const grid = () => b.delta(0, 0, GRID)
  const position = () => ({ x: grid(), y: grid(), z: grid() })
  const contact = () => ({ surface: surfaces[b.uint(4)], nx: grid(), ny: grid(), nz: grid() })
  switch (type) {
    case 'fire': return { ...base, type, tool: b.uint(3), alt: b.flag() }
    case 'dry': case 'swap': return { ...base, type, tool: b.uint(3) }
    case 'shot': return { ...base, type, tool: b.uint(3), ...position(), ...contact(), tx: grid(), ty: grid(), tz: grid(), victim: b.uint(4) - 1 }
    case 'impact': case 'bounce': return { ...base, type, kind: kinds[b.uint(3)], ...position(), ...contact() }
    case 'explode': return { ...base, type, kind: kinds[b.uint(3)], ...position(), radius: b.delta(0, 0, 100) }
    case 'hit': return { ...base, type, ...position(), attacker: b.uint(4) - 1, amount: grid(), shield: b.flag(), head: b.flag() }
    case 'shield-break': case 'shield-return': case 'spawn': case 'throw': case 'slide': case 'jump': case 'splash':
      return { ...base, type }
    case 'death': return { ...base, type, attacker: b.uint(4) - 1, cause: causes[b.uint(4)], vx: grid(), vy: grid(), vz: grid(), feat: feats[b.uint(3) - 1] ?? null, run: b.uint(3) }
    case 'kick': return { ...base, type, nx: grid(), nz: grid() }
    case 'land': return { ...base, type, surface: surfaces[b.uint(4)], speed: grid() }
    case 'step': return { ...base, type, rise: grid() }
    case 'ram': return { ...base, type, ...position(), on: contacts[b.uint(3)] }
    case 'tether': return { ...base, type, ...position(), on: b.flag() }
    case 'pickup': case 'return': return { ...base, type, item: b.uint(8), kind: items[b.uint(3)] }
    case 'map': {
      const at = position()
      const bytes = new Uint8Array(b.uint(8))
      for (let i = 0; i < bytes.length; i++) bytes[i] = b.uint(8)
      return { ...base, type, ...at, name: decoder.decode(bytes), value: grid() }
    }
    default: throw new RangeError('Unknown event')
  }
}
