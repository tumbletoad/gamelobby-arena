// A small level of brushes, to test the measured grid, shadows and light without art.
import { BoxGeometry, Mesh, SphereGeometry } from 'three/webgpu'
import type { Engine } from '../../src/render/engine.ts'
import type { Solid, Surface } from '../../src/sim/solids.ts'
import { lights } from './lights.ts'
import type { StageScene } from './scenes.ts'

export function box(min: [number, number, number], max: [number, number, number], surface: Surface = 'concrete'): Solid {
  return { planes: [1, 0, 0, max[0], -1, 0, 0, -min[0], 0, 1, 0, max[1], 0, -1, 0, -min[1], 0, 0, 1, max[2], 0, 0, -1, -min[2]], faces: 6, min, max, surface, blocks: 7 }
}
function ramp(min: [number, number, number], max: [number, number, number], surface: Surface = 'concrete'): Solid {
  const solid = box(min, max, surface), run = max[0] - min[0], rise = max[1] - min[1], length = Math.hypot(run, rise)
  solid.planes = [-rise / length, run / length, 0, (-rise * min[0] + run * min[1]) / length, ...solid.planes]
  solid.faces++
  return solid
}

export async function greybox(engine: Engine): Promise<StageScene> {
  const solids = [
    box([-20, -1, -20], [20, 0, 20]), box([-20, 0, -20], [20, 7, -19], 'tile'), box([-20, 0, -19], [-19, 7, 20]), box([19, 0, -19], [20, 4, 20]),
    box([4, 0, -19], [12, 3, -9], 'stone'), ramp([-4, 0, -14], [4, 3, -10], 'grate'), box([-12, 0, -8], [-9, 1.2, -5], 'wood'), box([-3, 0, -3], [-2, 6, -2], 'iron'), box([6, 0, -3], [7, 6, -2], 'iron'),
    box([-3.4, 6, -3.4], [7.4, 6.8, -1.6]), box([10, 0, 2], [16, 1, 8], 'rubber'), box([11, 1, 3], [15, 2, 7], 'sand')
  ]
  engine.still.add(engine.materials.greybox(solids))
  engine.light.set(lights.coast!)
  const ball = new Mesh(new SphereGeometry(0.6, 48, 32), engine.materials.lit({ color: '#c8cdd0', roughness: 0.2, metalness: 1 }))
  const crate = new Mesh(new BoxGeometry(1, 1, 1), engine.materials.lit({ color: '#ff5a36', roughness: 0.5 }))
  for (const mesh of [ball, crate]) { mesh.castShadow = true; engine.scene.add(mesh) }
  ball.position.set(0, 1.2, -5)
  return {
    cameras: {
      hall: { x: 1, y: 1.7, z: 9, yaw: 0.12, pitch: -0.05, roll: 0, fov: 1.75, zoom: 1 },
      above: { x: 15, y: 11, z: 17, yaw: 0.75, pitch: -0.5, roll: 0, fov: 1.5, zoom: 1 }
    },
    update(time) { crate.position.set(-6 + Math.sin(time) * 3, 0.5, -3); crate.rotation.y = time }
  }
}
