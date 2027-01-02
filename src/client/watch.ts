// One picture of somebody who only watches. The place, the runners, the effects and the sounds are those of everybody else.
import type { ArenaAudio } from '../audio/index.ts'
import type { Watch } from '../hud/watch.ts'
import type { Level, Spawn } from '../map/contract.ts'
import type { MapView } from '../map/view.ts'
import type { Frame } from '../net/client.ts'
import type { Engine, View } from '../render/engine.ts'
import { body } from '../sim/tuning.ts'
import type { createCast } from './cast.ts'
import { createDrone, type DroneInput } from './drone.ts'
import type { createHearing } from '../audio/index.ts'
import type { Preferences } from './preferences.ts'

export interface Stage {
  level: Level; start: Spawn; input: DroneInput; hud: Watch; place: MapView; audio: ArenaAudio; engine: Engine
  cast: Awaited<ReturnType<typeof createCast>>; hearing: ReturnType<typeof createHearing>
}

export function createWatching({ level, start, input, hud, place, audio, engine, cast, hearing }: Stage) {
  const [x, y, z] = start.at, drone = createDrone(level, input, { x, y: y + body.eye, z, yaw: start.yaw * Math.PI / 180 })
  const ears = { health: 0, shield: 0, shieldReturning: false, water: 0, ramReady: false }
  return {
    view: drone.view,
    /** Returns where the next picture is seen from. */
    update(frame: Frame, now: number, preferences: Preferences, fps: number): View {
      for (const event of frame.events) drone.event(event)
      const view = drone.update(frame, now, preferences), { self, space } = frame, { watching } = drone, eyes = drone.eyes(frame)
      // Nobody stands where the picture is. The map gets that place for the sound of its rooms.
      self.x = view.x; self.y = view.y - body.eye; self.z = view.z
      // A hit says nothing of itself to whoever did not land it, and everything comes from where it happens.
      const heard = { self: self.slot, ear: view, runners: frame.runners, items: frame.items, projectiles: frame.projectiles, tick: frame.tick, news: frame.net.serverTick, life: -1 }
      // The ears turn first. What starts in this picture comes from where it is now.
      audio.listener(view, view.yaw, view.pitch, drone.velocity)
      for (const event of frame.events) {
        hearing.hear(event, heard)
        if (event.type === 'death') hud.event(event, frame)
        cast.event(event, frame)
        place.event?.(event, frame)
      }
      place.update(frame)
      cast.update(frame, view, preferences, eyes)
      ears.water = space.water(view.x, view.y, view.z) > view.y ? 3 : 0
      audio.state(ears)
      hearing.frame(heard, frame.dt)
      hud.goal = place.goal ?? ''
      hud.signs(place.signs, view, frame, input.scores)
      hud.update(frame, view, { watching, eyes: eyes >= 0, speed: drone.speed }, input.scores, { fps, backend: engine.stats.backend, picture: engine.ready }, input.clean)
      return view
    },
  }
}
