import { TICK } from './tuning.ts'
import type { GameEvent } from './types.ts'

type Hit = Extract<GameEvent, { type: 'hit' }>
/** Steps between two parts of one blow. The pieces of a blast do not all land in the same one. */
const APART = 0.1 * TICK

/** Tells whether a hit is only the rest of the blow that broke the same shield. The break has that moment to itself, in whatever order the word of both comes. */
export function volley() {
  const broke: (Hit | undefined)[] = []
  return (e: Hit): boolean => {
    if (e.broke) { broke[e.slot] = e; return false }
    const one = broke[e.slot]
    return !!one && Math.abs(e.tick - one.tick) < APART && e.attacker === one.attacker && e.cause === one.cause
  }
}
