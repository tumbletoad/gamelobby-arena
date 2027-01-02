// Everything short-lived that is drawn: shots, projectiles, impacts, blasts, pushes, water and marks.
import type { Vector3 } from 'three/webgpu'
import type { Frame } from '../../net/client.ts'
import type { GameEvent } from '../../sim/types.ts'
import type { Level } from '../../map/contract.ts'
import type { Engine, View } from '../engine.ts'
import { explode } from './blasts.ts'
import { Flying } from './flying.ts'
import { Items } from './items.ts'
import { Kit } from './kit.ts'
import { Runners } from './runners.ts'
import { Shots } from './shots.ts'

export interface EffectsOptions {
  level: Level
  self: number
  /** Colour per slot. */
  colors: readonly string[]
  /** Where the tool of a runner ends, in the world. For the own runner this is where the first-person tool seems to end. */
  muzzle(slot: number, out: Vector3): Vector3
  /** Where the Ram of a runner is. */
  ram(slot: number, out: Vector3): Vector3
  /** How white, from 0 to 1, a runner may turn whose shield just broke. */
  flare(slot: number, strength: number): void
}

export interface Effects {
  /** `motion` is off for players who asked for a calm picture. */
  event(event: GameEvent, frame: Frame): void
  update(frame: Frame, view: View, motion: boolean): void
  dispose(): void
}

/** Resolves when the textures are here. `engine.compile()` then makes every pipeline, so the first shot costs no more than the last. */
export async function createEffects(engine: Engine, options: EffectsOptions): Promise<Effects> {
  const [sheet, stamps] = await Promise.all([engine.assets.shared('effects/sprites.ktx2', 'data'), engine.assets.shared('effects/marks.ktx2', 'data')])
  const kit = new Kit(engine, options, sheet, stamps)
  const shots = new Shots(kit), flying = new Flying(kit), runners = new Runners(kit), items = new Items(kit)

  return {
    event(e, frame) {
      kit.moment(frame)
      switch (e.type) {
        case 'fire': shots.fire(e, frame); break
        case 'shot': shots.shot(e); break
        case 'tether': shots.tether(e); break
        case 'impact': case 'bounce': flying.bounce(e); break
        case 'explode': explode(kit, e); break
        case 'hit': runners.hit(e, frame); break
        case 'shield-break': runners.shieldBreak(e.slot, frame); break
        case 'spawn': runners.spawn(e.slot, frame); break
        case 'death': runners.death(e, frame); break
        case 'ram': runners.ram(e, frame); break
        case 'land': runners.land(e, frame); break
        case 'kick': runners.kick(e, frame); break
        case 'splash': runners.splashed(e.slot, frame); break
        case 'pickup': case 'return': items.event(e, frame)
      }
    },
    update(frame, view, motion) {
      kit.moment(frame)
      kit.eye.set(view.x, view.y, view.z)
      kit.calm.quiet = kit.lights.quiet = !motion
      flying.update(frame)
      shots.update(frame)
      kit.mouths.update(frame, view)
      runners.update(frame, frame.dt)
      items.update(frame)
      flying.settle(frame.time)
      kit.armour.update(frame.space, frame.time, kit.eye, Math.tan(view.fov / 2) * 9 / 8 / view.zoom)
      kit.send()
    },
    dispose() { flying.dispose(); kit.dispose() },
  }
}
