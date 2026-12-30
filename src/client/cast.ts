import type { Vector3 } from 'three/webgpu'
import type { Frame, Slot } from '../net/client.ts'
import type { Level } from '../map/contract.ts'
import { createEffects } from '../render/effects/index.ts'
import type { Engine, View } from '../render/engine.ts'
import { TICK } from '../sim/tuning.ts'
import type { GameEvent } from '../sim/types.ts'
import { createCrew } from './crew.ts'
import { createFirstPerson } from './firstperson/index.ts'
import { createThings } from './firstperson/things.ts'
import type { Preferences } from './preferences.ts'

export interface CastOptions { slots: readonly Slot[]; self: number; colors: readonly string[]; level: Level }

/** Everybody and everything that moves in the world, apart from the machine of the map. */
export async function createCast(engine: Engine, { slots, self, colors, level }: CastOptions) {
  // All load at the same time. The effects ask for a place only during play, when everybody is there.
  const { load } = engine.assets, loading = createThings(engine, load)
  const [hands, things, crew, effects] = await Promise.all([
    createFirstPerson(engine, { load, self, color: colors[self] }),
    loading,
    createCrew(engine, { slots, self, colors }, loading),
    createEffects(engine, {
      level, self, colors,
      muzzle: (slot, out): Vector3 => slot === self ? hands.muzzle(out) : crew.muzzle(slot, out),
      ram: (slot, out): Vector3 => slot === self ? hands.fist(out) : crew.ram(slot, out),
    }),
  ])
  const items = level.items.map(({ kind, at }, i) => {
    const thing = things.item(kind, i)
    thing.root.position.set(at[0], at[1], at[2])
    engine.scene.add(thing.root)
    return thing
  })

  return {
    event(event: GameEvent, frame: Frame) { hands.event(event); crew.event(event, frame); effects.event(event, frame) },
    update(frame: Frame, view: View, preferences: Preferences, eyes = -1) {
      crew.update(frame, view, eyes)
      // The wait of an item out of sight is not known. It keeps its look until it is.
      frame.items.forEach((item, i) => { if (item.wait >= 0) items[i]?.update(frame.time, item.wait / TICK) })
      hands.update(frame, view, preferences)
      effects.update(frame, view, preferences.motion)
    },
  }
}
