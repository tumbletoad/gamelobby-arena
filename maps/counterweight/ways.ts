// Which way leads up, for somebody who stands a floor or more below what they need. panel.ts puts a sign there.
import type { Runner } from '../../src/sim/types.ts'
import { move } from '../../src/sim/tuning.ts'
import { crown, head, rake, shaft, sump, winch } from './plan.ts'

/** A slope from one floor to the next one: along s at one u, or along u at one s. */
export interface Way {
  name: 'ramp' | 'stair' | 'back ramp'
  /** 0 is Ember's half. */
  side: 0 | 1
  foot: readonly [number, number, number]
  top: readonly [number, number, number]
}
/** What is needed: the winch, or the bridge while everybody climbs. */
export type Need = 'winch' | 'bridge'

const { wall, edge, rear, end } = shaft, front = (wall + edge) / 2, back = (rear + end) / 2
/** One half, as u, y and s. The ramps of layout.ts in two parts, each with a landing at its end. */
const half: [Way['name'], [number, number, number], [number, number, number]][] = [
  ['ramp', [front, sump, rake.foot], [front, winch, rake.landing]],
  ['ramp', [front, winch, -rake.landing], [front, head, -rake.foot]],
  ['stair', [9.4, sump, 12.4], [0.4, winch, 12.4]],
  ['back ramp', [back, sump, rake.foot], [back, winch, rake.landing]],
  ['back ramp', [back, winch, -rake.landing], [back, head, -rake.foot]],
]
export const ways: readonly Way[] = ([0, 1] as const).flatMap(side => {
  const at = ([u, y, s]: [number, number, number]) => side ? [u, y, -s] as const : [-u, y, s] as const
  return half.map(([name, foot, top]) => ({ name, side, foot: at(foot), top: at(top) }))
})

const far = (x: number, z: number, x2: number, z2: number) => Math.hypot(x2 - x, z2 - z)
/** Over the ground, and high enough to be seen past somebody who stands there. */
const hang = 2.1

export interface Guide {
  /** Where to go up from here, or null when the need is on this floor or below it. The same object every time. */
  next(self: Pick<Runner, 'x' | 'y' | 'z' | 'alive' | 'grounded'> & { water?: number; airborne?: number }, need: Need): { way: Way; x: number; y: number; z: number } | null
}

export function createGuide(): Guide {
  const out = { way: ways[0]!, x: 0, y: 0, z: 0 }
  let way: Way | null = null, stood = 0

  return {
    next(self, need) {
      const goal = need === 'winch' ? winch : head
      // A jump must not make the sign hop, and a step on a ramp must not move it back. Whoever swims has the ramp at their own height before them.
      // Whoever holds Space never stands, so a new floor right before the jump counts as well.
      if (self.grounded || (self.airborne ?? 99) < move.coyote + 4 && self.y > stood + 0.4 || self.y < stood || (self.water ?? 0) >= 2) stood = self.y
      if (!self.alive || stood > goal - 1.3) { way = null; return null }

      // A ramp can also be entered from the side, from a deck that stands beside it.
      const enter = (w: Way) => {
        const part = Math.max(0, Math.min(1, (stood - w.foot[1]) / (w.top[1] - w.foot[1])))
        return [0, 1, 2].map(i => w.foot[i]! + (w.top[i]! - w.foot[i]!) * part)
      }
      const length = (w: Way) => {
        const [x, , z] = enter(w), [tx, ty, tz] = w.top
        // What lies before the feet counts more than what comes later: it is a sign for the next few seconds.
        const rest = ty > goal - 1 ? far(tx, tz, 0, 0) : rake.landing + rake.foot + far(tx, rake.foot, 0, 0)
        // From under the landing the lowest ramp shows its wall, and one has to walk around it.
        const turn = Math.sign(tz), behind = w.name === 'ramp' && ty < 1 && Math.abs(self.x - tx) < (edge - wall) / 2 + 0.5 && self.z * turn < rake.landing && stood < sump + 1
        return 1.5 * (far(self.x, self.z, x!, z!) + (behind ? 6 : 0)) + far(x!, z!, tx, tz) + rest
      }
      // The ramp behind a deck leads to the head only. The stair ends inside, away from the next ramp.
      const usable = ways.filter(w => w.foot[1] < stood + 1.8 && w.top[1] > stood + 1 && (need === 'winch' ? w.name !== 'back ramp' : w.name !== 'stair'))
      if (!usable.length) return null
      const best = usable.reduce((a, b) => length(b) < length(a) ? b : a)
      if (!way || !usable.includes(way) || length(best) < length(way) - 8) way = best
      // On the ramp itself the sign waits at its upper end.
      const [x, y, z] = enter(way), on = far(self.x, self.z, x!, z!) < 2.4 && Math.abs(self.y - y!) < 0.8, to = on ? way.top : [x!, y!, z!]
      out.way = way; out.x = to[0]!; out.y = Math.min(crown + 1, to[1]! + hang); out.z = to[2]!
      return out
    },
  }
}
