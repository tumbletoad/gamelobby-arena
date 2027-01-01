// Which way leads up to a high pump, for somebody who has not stood at it yet in this match, and out of the sea for everybody. panel.ts puts a sign there.
import { aim } from '../../src/sim/math.ts'
import type { Level } from '../../src/map/contract.ts'
import type { Runner } from '../../src/sim/types.ts'
import { high, stair, wheel } from './plan.ts'

/** Where a way up begins and ends, and where its sign hangs. x and z in metres. */
export interface Way {
  name: 'stair' | 'sea stair' | 'base stair' | 'raft' | 'slip'
  /** 0 is Ember's half. */
  side: number
  foot: readonly [number, number]
  top: readonly [number, number]
  sign: { x: number; y: number; z: number }
}

/** Tide's half, x and z. Ember's is the same after half a turn. */
const half: [Way['name'], [number, number], [number, number], [number, number, number]][] = [
  ['stair', [12.4, -10.5], [4, -10.5], [11.2, 2.5, -10.5]],
  ['sea stair', [16, 21], [7.5, 21], [14.8, 2.5, 21]],
  ['base stair', [44.7, 3.9], [44.7, -5], [44.7, 2.5, 2.4]],
  ['raft', [31.5, -4.5], [19.5, -4.5], [21.25, 0, -4.5]],
]
export const ways: readonly Way[] = [0, 1].flatMap(side => {
  const k = side ? 1 : -1
  return half.map(([name, foot, top, at]) => ({
    name, side, foot: [foot[0] * k, foot[1] * k] as const, top: [top[0] * k, top[1] * k] as const, sign: { x: at[0] * k, y: at[1], z: at[2] * k },
  }))
})
/** The ramp out of the sea, one for each side. It lies behind the stage, so from half of the sea nobody sees it. In the chambers and the culverts a way out is always in sight. */
export const slips: readonly Way[] = [-1, 1].map((k, side) => ({ name: 'slip', side, foot: [28 * k, 23.25 * k], top: [36 * k, 23.25 * k], sign: { x: 29.6 * k, y: 0, z: 23.25 * k } }))
/** The pumps on the upper floor. */
const upper = [1, 2]
/** Closer than this to the middle of a pump one stands at it. */
const near = wheel.radius + 1.4

const far = (x: number, z: number, to: readonly [number, number]) => Math.hypot(to[0] - x, to[1] - z)

export interface Guide {
  /** The way to show right now, or null. For somebody in the sea it is the way out, and `pump` is -1. `reaches` tells whether the raft of a side stands high enough for a jump to the balcony. */
  next(self: Pick<Runner, 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'alive'>, reaches: (side: number) => boolean): { pump: number; way: Way } | null
}

export function createGuide({ marks }: Pick<Level, 'marks'>): Guide {
  const at = upper.map(i => marks['pump/' + i].at), known = new Set<number>(), look = { x: 0, y: 0, z: 0 }
  let pump = -1, way: Way | null = null

  return {
    next(self, reaches) {
      if (!self.alive) return null
      if (self.y < -1 && Math.abs(self.z) > 21.5) return { pump: -1, way: slips[self.z > 0 ? 1 : 0] }
      upper.forEach((i, k) => { if (Math.abs(self.y - high) < 1.5 && far(self.x, self.z, [at[k][0], at[k][2]]) < near) known.add(i) })
      const open = upper.filter(i => !known.has(i))
      // Upstairs the sign of the pump itself says enough.
      if (!open.length || self.y > 2) return null

      aim(self.yaw, self.pitch, look)
      const seen = open.map(i => {
        const [x, y, z] = at[upper.indexOf(i)], dx = x - self.x, dy = y + 1 - self.y - 1.6, dz = z - self.z, long = Math.hypot(dx, dy, dz)
        return { i, long, facing: (dx * look.x + dy * look.y + dz * look.z) / long }
      })
      const faced = seen.filter(s => s.facing > 0.96).sort((a, b) => b.facing - a.facing)[0], closest = [...seen].sort((a, b) => a.long - b.long)[0]
      const kept = seen.find(s => s.i === pump)
      // It changes only for a reason, so it does not jump while one runs between two pumps.
      const chosen = faced ?? (kept && kept.long < closest.long + 6 ? kept : closest)
      if (chosen.i !== pump) { pump = chosen.i; way = null }

      const [x, , z] = at[upper.indexOf(pump)]
      // What lies before the feet counts more than what comes later: it is a sign for the next few seconds.
      const length = (w: Way) => 1.5 * far(self.x, self.z, w.foot) + far(w.foot[0], w.foot[1], w.top) + far(w.top[0], w.top[1], [x, z])
      const usable = ways.filter(w => w.name !== 'raft' || reaches(w.side))
      const best = usable.reduce((a, b) => length(b) < length(a) ? b : a)
      if (!way || !usable.includes(way) || length(best) < length(way) - 5) way = best
      return { pump, way }
    },
  }
}

/** Height of the sign over a floating stair whose raft stands at `raft`. */
export const overRaft = (raft: number) => raft + stair.deck + 1.6
