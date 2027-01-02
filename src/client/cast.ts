import type { Vector3 } from 'three/webgpu'
import type { Frame, Slot } from '../net/client.ts'
import type { Level } from '../map/contract.ts'
import { createEffects } from '../render/effects/index.ts'
import type { Engine, View } from '../render/engine.ts'
import type { GameEvent } from '../sim/types.ts'
import { createCrew } from './crew.ts'
import { createFirstPerson } from './firstperson/index.ts'
import { createThings } from './firstperson/things.ts'
import type { Preferences } from './preferences.ts'

export interface CastOptions { slots: readonly Slot[]; self: number; colors: readonly string[]; level: Level }

/** Everybody and everything that moves in the world, apart from the machine of the map. */
export async function createCast(engine: Engine, { slots, self, colors, level }: CastOptions) {
  // All load at the same time. The effects ask for a place only during play, when everybody is there.
  const { load } = engine.assets, loading = createThings(engine, load), viewer = self >= slots.length
  /** Whose hands are in the picture. For a viewer that changes with the eyes, and the effects read it anew each time. */
  const own = {
    level, self, colors,
    muzzle: (slot: number, out: Vector3): Vector3 => slot === own.self ? hands.muzzle(out) : crew.muzzle(slot, out),
    ram: (slot: number, out: Vector3): Vector3 => slot === own.self ? hands.fist(out) : crew.ram(slot, out),
    flare: (slot: number, strength: number) => crew.flare(slot, strength),
  }
  const [hands, things, crew, effects] = await Promise.all([
    createFirstPerson(engine, { load, self, color: colors[self] ?? colors[0] }),
    loading,
    createCrew(engine, { slots, self, colors }, loading),
    createEffects(engine, own),
  ])
  const lying = things.lay(level.items)
  engine.scene.add(lying.root)

  return {
    event(event: GameEvent, frame: Frame) { hands.event(event); crew.event(event, frame); effects.event(event, frame) },
    update(frame: Frame, view: View, preferences: Preferences, eyes = -1) {
      crew.update(frame, view, eyes)
      lying.update(frame.time, frame.items)
      const lent = viewer ? frame.runners[eyes] as Frame['self'] | undefined : undefined, slot = lent ? eyes : self
      if (slot !== own.self) hands.lend(own.self = slot, colors[slot] ?? colors[0])
      hands.update(lent ? { ...frame, self: lent } : frame, view, preferences)
      effects.update(frame, view, preferences.motion)
    },
    outline: crew.outline,
    /** Ends what the runners share. The engine ends all that is its own. */
    dispose() { crew.dispose() },
  }
}
