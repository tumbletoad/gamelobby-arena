// A place from its bake, loaded as a map does it. STAGE_ASSETS names the folder above `place/`, which holds world.glb, props.glb and light.json,
// and may hold stage.json with an environment and with cameras as { eye, at, fov in degrees }.
import { Box3, Vector3 } from 'three/webgpu'
import type { Engine, Environment, View } from '../../src/render/engine.ts'
import { lights } from './lights.ts'

export async function place(engine: Engine): Promise<{ cameras: Record<string, View> }> {
  const read = async (file: string) => {
    const response = await fetch('/assets/place/' + file)
    if (!response.ok) throw new Error(`${file}: ${response.status}`)
    return response.arrayBuffer()
  }
  const own = await read('stage.json').then(file => JSON.parse(new TextDecoder().decode(file)) as { environment?: Environment; cameras?: Record<string, { eye: number[]; at: number[]; fov: number }> }, () => ({ environment: undefined, cameras: undefined }))
  const { world } = await engine.place(read)
  engine.light.set(own.environment ?? lights.coast!)
  const middle = new Box3().setFromObject(world).getCenter(new Vector3())
  const cameras: Record<string, View> = { middle: { x: middle.x, y: 1.6, z: middle.z, yaw: 0, pitch: 0, roll: 0, fov: 1.7, zoom: 1 } }
  for (const [name, { eye: [x = 0, y = 0, z = 0], at: [u = 0, v = 0, w = 0], fov }] of Object.entries(own.cameras ?? {})) {
    const [dx, dy, dz] = [u - x, v - y, w - z]
    cameras[name] = { x, y, z, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), roll: 0, fov: fov * Math.PI / 180, zoom: 1 }
  }
  return { cameras }
}
