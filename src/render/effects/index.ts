// Everything short-lived that is drawn: shots, projectiles, impacts, blasts, pushes, water and marks.
import { CapsuleGeometry, Mesh, SphereGeometry, Vector3 } from 'three/webgpu'
import type { Frame } from '../../net/client.ts'
import type { GameEvent, Projectile } from '../../sim/types.ts'
import type { Level } from '../../map/contract.ts'
import type { Engine, View } from '../engine.ts'

export interface EffectsOptions {
  level: Level
  self: number
  /** Colour per slot. */
  colors: readonly string[]
  /** Where the tool of a runner ends, in the world. For the own runner this is where the first-person tool seems to end. */
  muzzle(slot: number, out: Vector3): Vector3
  /** Where the Ram of a runner is. */
  ram(slot: number, out: Vector3): Vector3
}

export interface Effects {
  /** `motion` is off for players who asked for a calm picture. */
  event(event: GameEvent, frame: Frame): void
  update(frame: Frame, view: View, motion: boolean): void
  dispose(): void
}

export async function createEffects(engine: Engine, options: EffectsOptions): Promise<Effects> {
  // First version: enough to play and measure with.
  const { lit } = { lit: (color: string) => { const m = engine.materials.lit({ color, roughness: 0.4 }); m.emissive.set(color); m.emissiveIntensity = 3; return m } }
  const hot = lit('#ffb060'), cold = lit('#bfefff')
  const small = new SphereGeometry(0.07, 10, 8), big = new SphereGeometry(0.16, 14, 10), unit = new SphereGeometry(1, 20, 14)
  const flying = Array.from({ length: 96 }, () => { const mesh = new Mesh(small, hot); mesh.visible = false; engine.scene.add(mesh); return mesh })
  const lines = Array.from({ length: 32 }, () => { const mesh = new Mesh(new CapsuleGeometry(0.012, 1, 2, 6).rotateX(Math.PI / 2), cold); mesh.visible = false; engine.scene.add(mesh); return { mesh, until: 0 } })
  const blasts = Array.from({ length: 12 }, () => { const mesh = new Mesh(unit, hot); mesh.visible = false; engine.scene.add(mesh); return { mesh, from: 0, size: 1 } })
  let line = 0, blast = 0
  const a = new Vector3(), b = new Vector3()

  function burst(x: number, y: number, z: number, size: number, time: number) {
    const next = blasts[blast++ % blasts.length]
    next.mesh.position.set(x, y, z); next.from = time; next.size = size
  }
  return {
    event(e, frame) {
      if (e.type === 'shot') {
        const next = lines[line++ % lines.length]
        options.muzzle(e.slot, a); b.set(e.tx, e.ty, e.tz)
        next.mesh.position.copy(a).add(b).multiplyScalar(0.5)
        next.mesh.lookAt(b)
        next.mesh.scale.z = a.distanceTo(b)
        next.until = frame.time + (e.tool === 4 ? 0.25 : 0.05)
      } else if (e.type === 'explode') burst(e.x, e.y, e.z, e.radius, frame.time)
      else if (e.type === 'ram' && e.on !== 'air') burst(e.x, e.y, e.z, 0.5, frame.time)
      else if (e.type === 'hit') burst(e.x, e.y, e.z, 0.14, frame.time)
    },
    update(frame) {
      flying.forEach((mesh, i) => {
        const p: Projectile | undefined = frame.projectiles[i]
        mesh.visible = p !== undefined
        if (!p) return
        mesh.geometry = p.kind === 'slug' || p.kind === 'charge' || p.kind === 'puck' ? big : small
        mesh.position.set(p.x, p.y, p.z)
      })
      for (const { mesh, until } of lines) mesh.visible = frame.time < until
      for (const { mesh, from, size } of blasts) {
        const age = (frame.time - from) / 0.16
        mesh.visible = from > 0 && age < 1
        if (mesh.visible) mesh.scale.setScalar(size * (0.3 + 0.7 * age) * (1 - age * age))
      }
    },
    dispose() {},
  }
}
