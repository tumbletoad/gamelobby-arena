// Indirect light in the air, from a grid of baked probes. Moving objects take all their indirect light from it.
// Still objects use it for the direction of the light in their light map, or for everything when they have none.
//
// File format, little endian. A probe file has the extension .probes.
//   u32  magic 0x42525041 ("APRB")
//   u32  version 1
//   u32  nx, ny, nz        number of probes along each axis
//   f32  x, y, z           position of the first probe in metres
//   f32  dx, dy, dz        distance between probes in metres
//   f16  [3][nz][ny][nx][4]  red, green, blue. Each has the mean radiance and the first moment:
//                            mean = average of L(w) over the sphere, moment = average of L(w) * w (x, y, z)
// Radiance is in the units of the scene. Direct sunlight is left out. The sky and all bounced light are included.
// A probe inside a wall must hold the light of its nearest free neighbour, or light leaks as darkness.
import { ClampToEdgeWrapping, Data3DTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, Vector3 } from 'three/webgpu'
import { float, Fn, texture3D, vec3 } from 'three/tsl'
import { shared, type Scalar, type Vec3, type Vec4 } from '../tsl.ts'

export interface ProbeGrid {
  size: [number, number, number]
  origin: [number, number, number]
  spacing: [number, number, number]
  /** Half floats in the order of the file. */
  data: Uint16Array
}
const MAGIC = 0x42525041

export function readProbes(file: ArrayBuffer): ProbeGrid {
  const view = new DataView(file)
  if (file.byteLength < 44 || view.getUint32(0, true) !== MAGIC || view.getUint32(4, true) !== 1) throw new Error('Not a probe file')
  const u = (i: number) => view.getUint32(8 + i * 4, true), f = (i: number) => view.getFloat32(20 + i * 4, true)
  const size: [number, number, number] = [u(0), u(1), u(2)]
  const count = size[0] * size[1] * size[2] * 12
  if (file.byteLength !== 44 + count * 2) throw new Error('The probe file has the wrong length')
  return { size, origin: [f(0), f(1), f(2)], spacing: [f(3), f(4), f(5)], data: new Uint16Array(file, 44, count) }
}

export function writeProbes(grid: ProbeGrid): ArrayBuffer {
  const file = new ArrayBuffer(44 + grid.data.length * 2), view = new DataView(file)
  view.setUint32(0, MAGIC, true)
  view.setUint32(4, 1, true)
  grid.size.forEach((value, i) => view.setUint32(8 + i * 4, value, true))
  ;[...grid.origin, ...grid.spacing].forEach((value, i) => view.setFloat32(20 + i * 4, value, true))
  new Uint16Array(file, 44).set(grid.data)
  return file
}

export class Volume {
  private readonly map = texture3D(new Data3DTexture(new Uint16Array(4 * 9), 1, 1, 9))
  private readonly origin = shared(new Vector3())
  private readonly inverseRange = shared(new Vector3(1, 1, 1))
  private readonly size = shared(new Vector3(1, 1, 1))

  constructor() { this.set({ size: [1, 1, 1], origin: [0, 0, 0], spacing: [1, 1, 1], data: new Uint16Array(12) }) }

  set({ size: [nx, ny, nz], origin, spacing, data }: ProbeGrid): void {
    // The three colours are stacked along z. A copy of the outer slices keeps the filter from mixing them.
    const slice = nx * ny * 4, depth = nz + 2, padded = new Uint16Array(slice * depth * 3)
    for (let c = 0; c < 3; c++) for (let z = 0; z < depth; z++) {
      const from = (c * nz + Math.min(Math.max(z - 1, 0), nz - 1)) * slice
      padded.set(data.subarray(from, from + slice), (c * depth + z) * slice)
    }
    const map = new Data3DTexture(padded, nx, ny, depth * 3)
    map.format = RGBAFormat
    map.type = HalfFloatType
    map.minFilter = map.magFilter = LinearFilter
    map.wrapS = map.wrapT = map.wrapR = ClampToEdgeWrapping
    map.needsUpdate = true
    this.map.value.dispose()
    this.map.value = map
    this.size.value.set(nx, ny, nz)
    this.origin.value.set(origin[0] - spacing[0] / 2, origin[1] - spacing[1] / 2, origin[2] - spacing[2] / 2)
    this.inverseRange.value.set(1 / (nx * spacing[0]), 1 / (ny * spacing[1]), 1 / (nz * spacing[2]))
  }

  /** The mean light around a point, from the nearest probe and for the processor. Null as long as a place has no probes. */
  mean(x: number, y: number, z: number): [red: number, green: number, blue: number] | null {
    const { origin: { value: from }, inverseRange: { value: part }, size: { value: size } } = this
    if (size.x * size.y * size.z === 1) return null
    const { data } = this.map.value.image as { data: Uint16Array }, cell = (at: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor(at * count)))
    const index = ((cell((z - from.z) * part.z, size.z) + 1) * size.y + cell((y - from.y) * part.y, size.y)) * size.x + cell((x - from.x) * part.x, size.x)
    const color = (size.z + 2) * size.y * size.x, one = (c: number) => DataUtils.fromHalfFloat(data[(c * color + index) * 4]!)
    return [one(0), one(1), one(2)]
  }
  /** Brightness of the same. Infinity as long as a place has no probes. */
  level(x: number, y: number, z: number): number {
    const mean = this.mean(x, y, z)
    return mean ? 0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2] : Infinity
  }

  /** The probes around a point. `normal` moves the lookup off the surface, away from probes behind it. */
  sample(position: Vec3, normal: Vec3): ProbeSample {
    const half = vec3(0.5).div(this.size)
    const step = normal.div(this.inverseRange.mul(this.size)).mul(0.4)
    const at = position.add(step).sub(this.origin).mul(this.inverseRange).clamp(half, half.oneMinus()).toConst()
    const depth = this.size.z.add(2).mul(3)
    const z = at.z.mul(this.size.z).add(1)
    const read = (c: number): Vec4 => this.map.sample(vec3(at.xy, z.add(this.size.z.add(2).mul(c)).div(depth))).level(float(0)).toConst() as unknown as Vec4
    return new ProbeSample(read(0), read(1), read(2))
  }
}

export class ProbeSample {
  readonly red: Vec4
  readonly green: Vec4
  readonly blue: Vec4
  constructor(red: Vec4, green: Vec4, blue: Vec4) { this.red = red; this.green = green; this.blue = blue }

  irradiance(normal: Vec3): Vec3 {
    return vec3(toIrradiance(this.red, normal), toIrradiance(this.green, normal), toIrradiance(this.blue, normal)).mul(Math.PI)
  }
  /** Mean light from all directions, as radiance. */
  get mean(): Vec3 { return vec3(this.red.x, this.green.x, this.blue.x) }
}

// Keeps contrast without the negative light that a plain sum gives. After Geomerics, "Reconstructing Diffuse Lighting from Spherical Harmonic Data".
const toIrradiance = Fn(([probe, normal]: [Vec4, Vec3]) => {
  const mean = probe.x.max(1e-5).toConst()
  const moment = probe.yzw.toConst()
  const length = moment.length().max(1e-6).toConst()
  const ratio = length.div(mean).min(0.98).toConst()
  const q = moment.div(length).dot(normal).add(1).mul(0.5).toConst()
  const p = ratio.mul(2).add(1).toConst()
  const flat: Scalar = float(1).sub(ratio).div(ratio.add(1)).toConst()
  return mean.mul(flat.add(flat.oneMinus().mul(p.add(1)).mul(q.max(1e-4).pow(p))))
}, { probe: 'vec4', normal: 'vec3', return: 'float' })
