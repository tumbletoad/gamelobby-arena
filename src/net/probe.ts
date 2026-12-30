import type { ClientOptions } from './client.ts'
import { Prediction } from './predict.ts'
import { slotsFor } from './slots.ts'
import { unpackSnapshot, type Snapshot } from './snapshot.ts'

export interface Motion { tick: number; live: boolean; ack: number; alive: boolean; x: number; z: number }

/** For test drivers: what the packets for a seat say about its own runner. It only reads them, and keeps as many as a client does. */
export function motionProbe({ map, match, selfId }: Pick<ClientOptions, 'map' | 'match' | 'selfId'>) {
  const slots = slotsFor(match, map.teams), slot = slots.findIndex(s => s.id === selfId && !s.bot)
  if (slot < 0) throw new RangeError('Player missing from match')
  const world = new Prediction(map, slots.map(s => s.team), match.mapSettings, slot), history = new Map<number, Snapshot>()
  let epoch = -1, tick = -1
  /** Null for whatever tells nothing new: other bytes, a repeat, or a packet that came too late. */
  return (data: Uint8Array): Motion | null => {
    let s: Snapshot | null
    try { s = unpackSnapshot(data, slot, world, history) } catch { return null }
    if (!s || s.epoch < epoch) return null
    if (s.epoch > epoch) { history.clear(); epoch = s.epoch; tick = -1 }
    // A late one can still be what the next one builds on.
    if (s.tick > tick - 96) history.set(s.tick, s)
    if (s.tick <= tick) return null
    tick = s.tick
    for (const t of history.keys()) if (t <= tick - 192) history.delete(t)
    const { alive, x, z } = s.runners[slot]
    return { tick, live: tick > s.liveFrom && !s.overAt, ack: s.ack, alive, x, z }
  }
}
