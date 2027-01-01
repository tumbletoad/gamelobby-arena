import type { Frame } from '../net/client.ts'
import { Tool, type GameEvent } from '../sim/types.ts'

// Every tool from the ground has a second use that nobody guesses. One line tells of it, the first time in a match that
// somebody holds the tool in a quiet moment. Never again to somebody who read it, and never to somebody who used it already.

/** What the key of the second fire does. */
export const lessons: Readonly<Record<number, string>> = {
  [Tool.breaker]: 'Fire a bouncing shot',
  [Tool.arc]: 'Hold to grapple',
  [Tool.piledriver]: 'Burst your shot midair',
}

/** Seconds that a line stays, and that must have been quiet before it comes. */
export const stay = 3, quiet = 2
/** Whoever had it for so many seconds before something cut it off has read it. After less it comes again. */
const read = 1
/** Metres. Whatever flies or bursts nearer than this was meant for the player. An opponent in the open within `foe` is about to shoot. */
const close = { shot: 2.5, impact: 4, burst: 8, foe: 35 }

/** Metres from a point to the way of a shot. */
function beside(e: { x: number; y: number; z: number; tx: number; ty: number; tz: number }, x: number, y: number, z: number): number {
  const dx = e.tx - e.x, dy = e.ty - e.y, dz = e.tz - e.z, long = dx * dx + dy * dy + dz * dz
  const t = long ? Math.max(0, Math.min(1, ((x - e.x) * dx + (y - e.y) * dy + (z - e.z) * dz) / long)) : 0
  return Math.hypot(e.x + dx * t - x, e.y + dy * t - y, e.z + dz * t - z)
}

export function createLessons(slot: number) {
  /** Tools that need no word any more. */
  const done = new Set<number>()
  let shown = -1, until = 0, attacked = -Infinity, fought = -Infinity

  return {
    event(e: GameEvent, { self, time }: Pick<Frame, 'self' | 'time'>) {
      if (e.slot === slot && e.type === 'fire' && e.alt) done.add(e.tool)
      // The line can let go again before the next picture, so the runner in it does not tell.
      if (e.slot === slot && e.type === 'tether' && e.on) done.add(Tool.arc)
      if (e.type === 'hit' && e.attacker >= 0 && e.attacker !== e.slot) {
        if (e.slot === slot) attacked = time
        else if (e.attacker === slot) fought = time
      } else if (e.slot !== slot) {
        const x = self.x, y = self.y + 1, z = self.z
        if (e.type === 'shot' && beside(e, x, y, z) < close.shot
          || (e.type === 'impact' || e.type === 'bounce') && Math.hypot(e.x - x, e.y - y, e.z - z) < close.impact
          || e.type === 'explode' && Math.hypot(e.x - x, e.y - y, e.z - z) < close.burst) attacked = time
      }
    },
    /** The tool to tell of in this picture, or -1. A new line waits until its place is `free`. */
    update({ self: r, time, phase, runners, space }: Pick<Frame, 'self' | 'time' | 'phase' | 'runners' | 'space'>, free: boolean): number {
      if (r.setOff) done.add(Tool.piledriver)
      const calm = r.alive && phase === 'live' && time - attacked > quiet
      if (shown >= 0) {
        if (!calm || !free || r.tool !== shown || time >= until || done.has(shown)) {
          if (time >= until - stay + read) done.add(shown)
          shown = -1
        }
      } else if (calm && free && time - fought > quiet && r.tool in lessons && r.toolWait === 0 && r.ammo[r.tool] > 0 && !done.has(r.tool)
        && !runners.some(o => o.alive && o.slot !== slot && (r.team < 0 || o.team !== r.team) && Math.hypot(o.x - r.x, o.y - r.y, o.z - r.z) < close.foe && space.sees(r.x, r.y + r.eye, r.z, o.x, o.y + 1.2, o.z))) {
        shown = r.tool; until = time + stay
      }
      return shown
    },
  }
}
