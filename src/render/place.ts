// Loads a place whose light was collected ahead of time, as tools/forge/lib/light.py writes it.
import type { Group, Object3D } from 'three/webgpu'
import type { Assets } from './assets.ts'
import type { Light } from './light/rig.ts'
import type { Looks, Materials } from './material/index.ts'

/** What light.json says. */
interface Baked {
  maps: { file: string; node: string }[]
  probes: { file: string }
  spots: { at: [number, number, number]; min: [number, number, number]; max: [number, number, number] }[]
}
export interface Place { world: Object3D; props: Object3D }

export async function loadPlace({ assets, materials, light, still }: { assets: Assets; materials: Materials; light: Light; still: Group }, read: (file: string) => Promise<ArrayBuffer>, looks?: Looks): Promise<Place> {
  const model = async (file: string) => {
    const { scene } = await assets.model(await read(file))
    await materials.dress(scene, looks)
    return scene
  }
  // Reading and merging go on after the end of the picture. With `wanted` nobody uses what they bring then.
  const [{ maps, spots }, world, props] = await Promise.all([
    read('light.json').then(async file => {
      const { maps, probes, spots } = JSON.parse(new TextDecoder().decode(file)) as Baked
      const [pictures, grid] = await assets.wanted(() => Promise.all([Promise.all(maps.map(async ({ file, node }) => ({ node, picture: await assets.texture(await read(file), 'light') }))), read(probes.file)]))
      light.probes(grid)
      return { maps: pictures, spots }
    }),
    model('world.glb'), model('props.glb')
  ])
  for (const { node, picture } of maps) {
    const part = world.getObjectByName(node)
    if (!part) throw new Error(`world.glb has no part "${node}", which light.json names`)
    // A bake comes in thousands of small pieces. Those that share a light map and a surface become one.
    await assets.wanted(() => materials.merge(part))
    light.map(part, picture)
  }
  // The props come in single pieces too. Copies of one shape stay as they are.
  await assets.wanted(() => materials.merge(props))
  light.spots(spots)
  still.add(world, props)
  return { world, props }
}
