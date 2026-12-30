import type { MapView, ViewKit } from '../map/view.ts'
import { Blocks } from '../sim/solids.ts'

/** Draws any level from its solids alone, so a new map is playable before it has art. */
export async function plainView({ THREE, engine, level }: ViewKit): Promise<MapView> {
  const { materials } = engine
  // What stops only runners is a border nobody sees. Drawn, its lid would hide the sky and the sun.
  engine.still.add(materials.greybox(level.solids.filter(solid => solid.blocks !== Blocks.runners)))
  const movers = level.movers.map(mover => {
    const mesh = materials.greybox(mover.solids)
    mesh.castShadow = true
    engine.scene.add(mesh)
    return mesh
  })
  const water = level.water.map(({ min, max }) => {
    const material = materials.lit({ color: '#2b5a5e', roughness: 0.08, name: 'Plain water' })
    material.transparent = true
    material.opacity = 0.72
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(max[0] - min[0], max[2] - min[2]).rotateX(-Math.PI / 2), material)
    mesh.position.set((min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2)
    engine.scene.add(mesh)
    return mesh
  })
  return {
    update(frame) {
      movers.forEach((mesh, i) => {
        const pose = frame.machine.poses[i]
        mesh.position.set(pose.x, pose.y, pose.z)
        mesh.rotation.y = pose.yaw
      })
      water.forEach((mesh, i) => {
        const height = frame.machine.water[i]
        mesh.visible = height > level.water[i].min[1]
        if (mesh.visible) mesh.position.y = height
      })
    },
    dispose() {},
  }
}
