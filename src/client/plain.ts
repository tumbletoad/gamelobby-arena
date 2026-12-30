import type { MapSim } from '../map/contract.ts'
import type { MapView, ViewKit } from '../map/view.ts'

/** Draws any level from its solids alone, so a new map is playable before it has art. */
export async function plainView({ THREE, engine, level, panel, colors }: ViewKit, sim: MapSim): Promise<MapView> {
  const { materials } = engine
  engine.still.add(materials.greybox(level.solids))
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
  const score = document.createElement('div')
  score.style.fontSize = '1.9em'
  panel.append(score)
  let written = ''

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
      const text = sim.teams
        ? frame.teamPoints.map(Math.round).join('  :  ')
        : [...frame.points].map((p, slot) => ({ p, slot })).sort((a, b) => b.p - a.p).slice(0, 3)
          .map(({ p, slot }) => `<span style="color:${colors[slot]}">${Math.round(p)}</span>`).join('  ')
      if (text !== written) score.innerHTML = written = text
    },
    dispose() { score.remove() },
  }
}
