// The Storm Gate over a side falls when its chamber floods, and the winches draw it up while everybody waits for the next flood.
// It is only something to see and hear: nobody comes near it. Picture and sound each follow it with `followGate`, so they never drift apart.
import { TICK } from '../../src/sim/tuning.ts'
import type { ViewFrame } from '../../src/map/view.ts'
import { sea } from './plan.ts'
import { clock } from './sim.ts'

export const gate = {
  /** From the middle of the hall to the leaf. Tide's hangs at +far, Ember's at -far. */
  far: 96,
  /** Half its width, its height, and its lower edge while it hangs and when it stands on the sill. */
  half: 16.7, height: 25, rest: 15, sill: sea - 1.5,
  /** The wheels that carry it, between the heads of the towers. */
  winch: 52.4,
  /** Seconds after the horn: the brakes let go, the leaf stands on the sill, the winches start, it hangs in its place again. */
  fall: 0.3, hit: 1.45, rise: clock.look / TICK, home: (clock.look + clock.wait) / TICK - 0.25,
}

export type GateCue = 'gate.fall' | 'gate.hit' | 'gate.rise'
const cues: [GateCue, number][] = [['gate.fall', gate.fall], ['gate.hit', gate.hit], ['gate.rise', gate.rise]]

/** The side that a horn drowns. The value of the event is the winner. */
export const drowned = (winner: number) => 1 - winner
/** Where a cue sounds: the brakes and winches are up between the towers, the blow is on the water. */
export const gatePlace = (side: number, cue: GateCue) => ({ x: side ? gate.far : -gate.far, y: cue === 'gate.hit' ? sea : gate.winch, z: 0 })

/** How far the leaf is below its place, in metres, this many seconds after the horn. */
export function dropAt(seconds: number): number {
  const way = gate.rest - gate.sill
  if (seconds <= gate.fall) return 0
  if (seconds < gate.hit) return way * ((seconds - gate.fall) / (gate.hit - gate.fall)) ** 2
  // It jumps back from the sill once and settles.
  const after = seconds - gate.hit, leap = after / 0.42
  if (leap < 1) return way - 0.7 * 4 * leap * (1 - leap)
  if (seconds <= gate.rise) return way
  const part = Math.min(1, (seconds - gate.rise) / (gate.home - gate.rise))
  return way * (1 - part * part * (3 - 2 * part))
}

export interface GateView {
  /** The side whose gate moves, or -1. */
  readonly side: number
  /** Seconds since the horn. */
  readonly seconds: number
  /** Metres below its place. */
  readonly drop: number
  /** Call it with the value of the horn. */
  horn(winner: number): void
  /** Call it once per frame. Returns what happened since the last one. After the last flood of a match the gate stays down. */
  update(frame: Pick<ViewFrame, 'dt' | 'tick' | 'phase' | 'state'>): GateCue[]
}

export function followGate(): GateView {
  let side = -1, seconds = 0
  return {
    get side() { return side },
    get seconds() { return seconds },
    get drop() { return side < 0 ? 0 : dropAt(seconds) },
    horn(winner) { side = drowned(winner); seconds = 0 },
    update({ dt, tick, phase, state }) {
      if (side < 0) {
        // Somebody who joins during the pause sees the gate where it is, without the noise of its fall.
        const since = state.over ? Math.max(0, (tick - state.over) / TICK) : gate.home
        if (since < gate.home) { side = drowned(state.balance > 0 ? 0 : 1); seconds = since }
        return []
      }
      const before = seconds
      seconds += dt
      if (phase === 'over') seconds = Math.min(seconds, gate.rise)
      const heard = cues.filter(([, at]) => before < at && seconds >= at && !(at === gate.rise && phase === 'over')).map(([name]) => name)
      if (seconds >= gate.home) side = -1
      return heard
    },
  }
}
