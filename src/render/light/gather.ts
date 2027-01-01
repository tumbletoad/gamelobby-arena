// Collects indirect light in the engine itself, for places that have no baked probes yet. It draws the scene in all directions from every probe.
import { CubeCamera, CubeRenderTarget, DataUtils, HalfFloatType, LinearMipmapLinearFilter, NodeMaterial, QuadMesh, RenderTarget, WebGLCoordinateSystem, type Scene, type WebGPURenderer } from 'three/webgpu'
import { cubeTexture, float, Fn, Loop, screenCoordinate, uniform, vec3, vec4 } from 'three/tsl'
import type { Vec4 } from '../tsl.ts'
import type { ProbeGrid } from './volume.ts'

export interface GatherArea {
  min: [number, number, number]
  max: [number, number, number]
  /** Metres between probes. */
  spacing: number
  /** False inside walls. Such a probe takes the light of its free neighbours. */
  free?: (x: number, y: number, z: number) => boolean
}
const SIDE = 32, ROW = 128

/** Where the probes of an area stand. */
export function gridOf({ min, max, spacing: wanted }: GatherArea): Omit<ProbeGrid, 'data'> {
  const size = min.map((low, i) => Math.max(1, Math.round((max[i]! - low) / wanted))) as [number, number, number]
  const spacing = min.map((low, i) => (max[i]! - low) / size[i]!) as [number, number, number]
  return { size, spacing, origin: min.map((low, i) => low + spacing[i]! / 2) as [number, number, number] }
}

export async function gather(renderer: WebGPURenderer, scene: Scene, area: GatherArea, place: (x: number, y: number, z: number) => void): Promise<ProbeGrid> {
  const { size, origin, spacing: step } = gridOf(area), { free = () => true } = area
  const at = (i: number, axis: number) => origin[axis]! + i * step[axis]!
  const cells: [number, number, number][] = []
  for (let z = 0; z < size[2]; z++) for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++) cells.push([x, y, z])
  const open = cells.map(([x, y, z]) => free(at(x, 0), at(y, 1), at(z, 2)))

  const cube = new CubeRenderTarget(SIDE, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter })
  const camera = new CubeCamera(0.03, 500, cube), start = uniform(0)
  const sums = new RenderTarget(ROW * 3, Math.ceil(cells.length / ROW), { type: HalfFloatType, depthBuffer: false })
  const quad = new QuadMesh(new NodeMaterial())
  const material = quad.material as NodeMaterial
  material.name = 'Gather'
  // One pixel per colour with the mean and the first moment of the light.
  material.fragmentNode = Fn(() => {
    const sum = vec4(0).toVar(), samples = 160, channel = screenCoordinate.x.sub(start).floor().toConst()
    Loop(samples, ({ i }) => {
      const y = float(i).add(0.5).div(samples).mul(2).oneMinus(), angle = float(i).mul(2.399963), r = y.mul(y).oneMinus().sqrt()
      const direction = vec3(angle.cos().mul(r), y, angle.sin().mul(r)).toConst()
      const color = (cubeTexture(cube.texture, direction).level(float(2)) as unknown as Vec4).rgb.min(vec3(40)).toConst()
      const part = channel.lessThan(0.5).select(color.x, channel.lessThan(1.5).select(color.y, color.z))
      sum.addAssign(vec4(part, direction.mul(part)))
    })
    return sum.div(samples)
  })()
  sums.scissorTest = true
  const clears = renderer.autoClear
  for (const [index, [x, y, z]] of cells.entries()) {
    if (!open[index]) continue
    camera.position.set(at(x, 0), at(y, 1), at(z, 2))
    camera.updateMatrixWorld()
    place(camera.position.x, camera.position.y, camera.position.z)
    camera.update(renderer as any, scene)
    const left = index % ROW * 3, top = Math.floor(index / ROW)
    start.value = left
    sums.viewport.set(left, top, 3, 1)
    sums.scissor.set(left, top, 3, 1)
    renderer.setRenderTarget(sums)
    renderer.autoClear = false
    quad.render(renderer as any)
    renderer.autoClear = clears
    // The page stays alive, and the queue of the card short.
    if (index % 64 === 63) await renderer.readRenderTargetPixelsAsync(sums, 0, 0, 1, 1)
  }
  renderer.setRenderTarget(null)
  const pixels = await renderer.readRenderTargetPixelsAsync(sums, 0, 0, sums.width, sums.height) as Uint16Array
  for (const part of [cube, sums, material]) part.dispose()
  const stride = pixels.length / sums.height, light = new Float32Array(cells.length * 12)
  // WebGL reads its pictures from the bottom up.
  const upward = renderer.coordinateSystem === WebGLCoordinateSystem
  for (let i = 0; i < cells.length; i++) {
    const row = Math.floor(i / ROW), from = (upward ? sums.height - 1 - row : row) * stride + i % ROW * 12
    for (let k = 0; k < 12; k++) light[i * 12 + k] = DataUtils.fromHalfFloat(pixels[from + k]!)
  }
  fill(light, open, cells, size)

  const data = new Uint16Array(cells.length * 12)
  for (let i = 0; i < cells.length; i++) for (let c = 0; c < 3; c++) for (let k = 0; k < 4; k++) data[(c * cells.length + i) * 4 + k] = DataUtils.toHalfFloat(light[i * 12 + c * 4 + k]!)
  return { size, origin, spacing: step, data }
}

/** Probes inside walls take the light of their neighbours, from the outside in. */
function fill(light: Float32Array, open: boolean[], cells: [number, number, number][], [nx, ny, nz]: [number, number, number]): void {
  let known = [...open]
  for (let round = 0; round < nx + ny + nz && known.includes(false); round++) {
    const next = [...known]
    cells.forEach(([x, y, z], i) => {
      if (known[i]) return
      let count = 0
      const sum = new Float32Array(12)
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, Z = z + dz, j = X + nx * (Y + ny * Z)
        if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz || !known[j]) continue
        const weight = 1 / (Math.abs(dx) + Math.abs(dy) + Math.abs(dz))
        count += weight
        for (let k = 0; k < 12; k++) sum[k]! += light[j * 12 + k]! * weight
      }
      if (!count) return
      for (let k = 0; k < 12; k++) light[i * 12 + k] = sum[k]! / count
      next[i] = true
    })
    known = next
  }
}
