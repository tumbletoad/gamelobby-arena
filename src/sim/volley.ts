import { TICK } from './tuning.ts'
import type { GameEvent } from './types.ts'

type Hit = Extract<GameEvent, { type: 'hit' }>
type Death = Extract<GameEvent, { type: 'death' }>
/** Steps between two parts of one blow. The pieces of a blast do not all land in the same one. */
export const APART = 0.1 * TICK

/** At the same moment a later one in this list is newer. So a hit right at the end of a break or a kill counts as the next one. */
const order = ['broke', 'kill', 'water', 'shield', 'body', 'head'] as const
/** Where a piece of news stands among those that share one look. `tick` is when it happened. */
export interface Rank { tick: number; at: number; kind: number; amount: number }

/**
 * News arrives in any order and is repeated when it was lost. So what shows never goes by what came last, but by these ranks alone, and the same news end in the same picture.
 * The break of a shield and a kill have a tenth of a second to themselves: hits of anybody inside it are older than they are.
 */
export function rank(e: Hit | Death): Rank {
  const kind = e.type === 'death' ? 'kill' : e.cause === 'water' ? 'water' : e.broke ? 'broke' : e.shield ? 'shield' : e.head ? 'head' : 'body'
  return { tick: e.tick, at: e.tick + (kind === 'broke' || kind === 'kill' ? APART : 0), kind: order.indexOf(kind), amount: e.type === 'hit' ? e.amount : 0 }
}
/** From old to new. */
export const byAge = (a: Rank, b: Rank) => a.at - b.at || a.kind - b.kind || a.amount - b.amount
/** Two that are equal in everything look the same, and the second changes nothing. */
export const newer = (a: Rank, b: Rank | undefined) => !b || byAge(a, b) > 0
