import type { Sign, ViewFrame } from '../../src/map/view.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { TICK } from '../../src/sim/tuning.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { stationNames, stations } from './plan.ts'
import { answers } from './sim.ts'

// Tells newcomers what the yellow wheels do, at the first one of a life that they walk up to while it would really
// bring the light. Whoever has called the light once knows it, and never sees the mark again in this match. Nor does
// whoever saw it three times and wanted something else.

/** Metres to the wheel at which the mark appears, and at which one has clearly walked on. */
const near = 8, past = 14
/** Seconds that it stays, and how often it comes in a match. */
const stay = 8, often = 3

/** Each wheel with the direction it looks to. Nobody behind its wall gets a mark. */
const wheels = stationNames.map(name => { const { at, face } = stations[name].wheel, a = face * Math.PI / 180; return { x: at[0], y: at[1], z: at[2], toX: -Math.sin(a), toZ: -Math.cos(a) } })
const sun = 'M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10ZM11 1h2v4h-2ZM11 19h2v4h-2ZM1 11h4v2h-4ZM19 11h4v2h-4ZM4.9 3.5 7.7 6.3 6.3 7.7 3.5 4.9ZM19.1 3.5 20.5 4.9 17.7 7.7 16.3 6.3ZM4.9 20.5 3.5 19.1 6.3 16.3 7.7 17.7ZM19.1 20.5 16.3 17.7 17.7 16.3 20.5 19.1Z'

export function createMark(slot: number) {
  // Yellow as the wheel and as the key of the Ram.
  const sign: Sign = { x: 0, y: 0, z: 0, color: '#ffd02e', full: false, text: 'Call light', icon: sun, close: true, hidden: true }
  /** The wheel that wears the mark, or -1. */
  let at = -1, since = 0, given = false, known = false, times = 0

  return {
    sign,
    event(e: GameEvent) { if (e.type === 'map' && e.name === 'call' && e.slot === slot) known = true },
    update({ state, tick, time, phase, self }: ViewFrame) {
      if (!self.alive) given = false
      // The holder wants the light to stay, and the next station gets it anyway.
      const useful = (id: number) => !known && self.alive && phase === 'live' && state.who !== slot && id !== state.next && answers(state, tick, id)
      const away = (id: number) => Math.hypot(wheels[id].x - self.x, wheels[id].z - self.z)
      if (at >= 0 && (!useful(at) || away(at) > past || time - since > stay)) at = -1
      if (!given && times < often && self.ramWait < TICK) {
        const lookX = -Math.sin(self.yaw * ANGLE), lookZ = -Math.cos(self.yaw * ANGLE)
        at = wheels.findIndex(({ x, y, z, toX, toZ }, id) => {
          const dx = x - self.x, dz = z - self.z, far = away(id)
          return far < near && Math.abs(y - self.y - self.eye) < 2 && dx * lookX + dz * lookZ > 0.7 * far && -dx * toX - dz * toZ > 0.3 * far && useful(id)
        })
        if (at >= 0) {
          given = true; since = time; times++
          sign.x = wheels[at].x; sign.y = wheels[at].y + 1.3; sign.z = wheels[at].z
        }
      }
      sign.hidden = at < 0
    },
  }
}
