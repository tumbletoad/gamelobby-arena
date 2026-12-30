import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, Mesh, Vector3 } from 'three/webgpu'
import type { Frame, Slot } from '../net/client.ts'
import type { ItemKind, Level } from '../map/contract.ts'
import { createEffects } from '../render/effects/index.ts'
import type { Engine, View } from '../render/engine.ts'
import { ANGLE } from '../sim/math.ts'
import type { GameEvent } from '../sim/types.ts'
import type { Preferences } from './preferences.ts'

export interface CastOptions { slots: readonly Slot[]; self: number; colors: readonly string[]; level: Level }

const itemColor: Record<ItemKind, string> = {
  breaker: '#d9d3c4', arc: '#8fe6f2', piledriver: '#c9a36a', plumbline: '#e6e6ee',
  health: '#f2f2f2', 'health-large': '#ffffff', plate: '#7fdcec', charges: '#e8c15a',
}

/** Everybody and everything that moves in the world, apart from the machine of the map. */
export async function createCast(engine: Engine, { slots, self, colors, level }: CastOptions) {
  const { materials, scene, first } = engine
  const runners = slots.map((_, slot) => {
    const root = new Group(), head = new Group()
    const material = materials.lit({ color: colors[slot], roughness: 0.5 })
    material.emissive.set(colors[slot]); material.emissiveIntensity = 0.12
    const dark = materials.lit({ color: '#23282a', roughness: 0.4 })
    const trunk = new Mesh(new CapsuleGeometry(0.3, 1.05, 6, 14), material)
    trunk.position.y = 0.83
    const visor = new Mesh(new BoxGeometry(0.34, 0.14, 0.2), dark), barrel = new Mesh(new BoxGeometry(0.1, 0.12, 0.75), dark)
    visor.position.set(0, 0, -0.24); barrel.position.set(0.27, -0.26, -0.45)
    head.position.y = 1.58
    head.add(visor, barrel)
    root.add(trunk, head)
    root.traverse(node => { node.castShadow = true })
    root.visible = false
    scene.add(root)
    return { root, head, trunk, barrel }
  })
  const items = level.items.map(({ kind, at }) => {
    const mesh = new Mesh(kind.startsWith('health') || kind === 'plate' ? new CylinderGeometry(0.22, 0.22, 0.4, 20) : new BoxGeometry(0.22, 0.26, 0.9),
      materials.lit({ color: itemColor[kind], roughness: 0.35, metalness: 0.2 }))
    mesh.position.set(at[0], at[1] + 0.75, at[2])
    mesh.castShadow = true
    scene.add(mesh)
    return mesh
  })
  const hand = new Mesh(new BoxGeometry(0.09, 0.11, 0.55), materials.lit({ color: '#3a4144', roughness: 0.35, metalness: 0.6 }))
  hand.position.set(0.2, -0.13, -0.42)
  first.add(hand)

  const eye: View = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 }
  const tip = (slot: number, out: Vector3) => {
    if (slot !== self) return runners[slot].barrel.localToWorld(out.set(0, 0, -0.4))
    const sy = Math.sin(eye.yaw), cy = Math.cos(eye.yaw)
    return out.set(eye.x + cy * 0.2 - sy * 0.7, eye.y - 0.18 + Math.sin(eye.pitch) * 0.7, eye.z - sy * 0.2 - cy * 0.7)
  }
  const effects = await createEffects(engine, { level, self, colors, muzzle: tip, ram: tip })

  return {
    event(event: GameEvent, frame: Frame) { effects.event(event, frame) },
    update(frame: Frame, view: View, preferences: Preferences) {
      Object.assign(eye, view)
      for (const model of runners) model.root.visible = false
      for (const r of frame.runners) {
        const { root, head, trunk } = runners[r.slot]
        root.visible = r.alive && r.slot !== self
        root.position.set(r.x, r.y, r.z)
        root.rotation.y = r.yaw * ANGLE
        root.scale.y = r.low ? 0.56 : 1
        head.rotation.x = r.pitch * ANGLE
        trunk.rotation.x = r.sliding ? 0.5 : 0
      }
      frame.items.forEach((item, i) => {
        const mesh = items[i]
        if (!mesh) return
        mesh.visible = item.wait === 0
        mesh.rotation.y = frame.time * 0.9 + i
      })
      hand.visible = frame.self.alive
      effects.update(frame, view, preferences.motion)
    },
  }
}
