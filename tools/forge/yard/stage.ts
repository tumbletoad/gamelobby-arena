// Shows a place that tools/forge/lib/light.py baked, in the real engine. Maps load their light in the same way.
import { Mesh, type Material, type Object3D } from 'three/webgpu'
import type { Engine, Environment, SurfaceLook, View } from '../../../src/render/engine.ts'

interface Baked {
  maps: { file: string; node: string }[]
  probes: { file: string }
  spots: { at: [number, number, number]; min: [number, number, number]; max: [number, number, number] }[]
}
interface Entry { decal?: boolean; alpha?: boolean; look?: SurfaceLook }

/** `folder` holds what the bake wrote, `read` gives a file of it. */
export async function loadBaked(engine: Engine, read: (file: string) => Promise<ArrayBuffer>): Promise<void> {
  const text = async (file: string) => JSON.parse(new TextDecoder().decode(await read(file)))
  const [info, surfaces] = await Promise.all([text('light.json') as Promise<Baked>, engine.assets.data<Record<string, Entry>>('surfaces/surfaces.json')])
  // The models carry coordinates that follow the parts, so boards run along a column and slabs differ.
  const looks = Object.fromEntries(Object.entries(surfaces).map(([name, entry]) => [name, { ...entry.look, map: 'uv' as const }]))
  const glass: Record<string, Material> = { glass: engine.materials.glass(), glass_wired: engine.materials.glass({ density: 0.34 }) }
  const dress = async (file: string): Promise<Object3D> => {
    const { scene } = await engine.assets.model(await read(file))
    const special: [Mesh, string][] = []
    scene.traverse(object => {
      if (object instanceof Mesh && !Array.isArray(object.material) && (surfaces[object.material.name]?.decal || object.material.name in glass)) special.push([object, object.material.name])
    })
    await engine.materials.dress(scene, looks)
    // Decals and glass are surfaces too, so they get their own materials last.
    for (const [mesh, name] of special) {
      if (name in glass) mesh.material = glass[name]!
      else {
        mesh.material = engine.materials.decal(await engine.materials.surface(name, looks[name]))
        engine.materials.lay(mesh)
      }
    }
    engine.still.add(scene)
    return scene
  }
  const world = await dress('world.glb')
  await dress('props.glb')
  for (const { file, node } of info.maps) engine.light.map(world.getObjectByName(node)!, await engine.assets.texture(await read(file), 'light'))
  engine.light.probes(await read(info.probes.file))
  engine.light.spots(info.spots)
}

/** The scene `yard` of the stage. STAGE_ASSETS names the folder above `yard/`. */
export async function yard(engine: Engine): Promise<{ cameras: Record<string, View> }> {
  const read = async (file: string) => {
    const response = await fetch('/assets/yard/' + file)
    if (!response.ok) throw new Error(`${file}: ${response.status}`)
    return response.arrayBuffer()
  }
  const { environment, cameras } = JSON.parse(new TextDecoder().decode(await read('yard.json'))) as { environment: Environment; cameras: Record<string, View> }
  await loadBaked(engine, read)
  engine.light.set(environment)
  return { cameras }
}
