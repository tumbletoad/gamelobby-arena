// Reflections of the surroundings, taken at a few places by drawing the scene itself.
// Every place is one tile in a single texture, so a material needs one texture unit for all of them and blends per pixel.
// A tile holds six sharpness levels side by side. Each level is an octahedral map with a border of one texel.
import {
  CubeCamera, CubeRenderTarget, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NodeMaterial, QuadMesh, RenderTarget, Vector4,
  type Node, type Scene, type WebGPURenderer
} from 'three/webgpu'
import { cubeTexture, float, Fn, If, int, Loop, mix, screenCoordinate, texture, uniform, uniformArray, vec2, vec3, vec4, renderGroup } from 'three/tsl'
import { fromOctahedral, luminance, octahedral, shared, type Scalar, type Vec2, type Vec3, type Vec4 } from '../tsl.ts'

/** A place where reflections are taken. The box is the room around it. Smaller boxes win over larger ones. */
export interface ReflectionSpot {
  at: [number, number, number]
  min: [number, number, number]
  max: [number, number, number]
}
export const REFLECTION_SPOTS = 15
const LEVELS = 6, COLUMNS = 4
/** Perceptual roughness of a level, and the reverse. */
const roughnessOf = (level: number) => (level / (LEVELS - 1)) ** 1.4
const levelOf = (roughness: Scalar) => roughness.max(0).pow(1 / 1.4).mul(LEVELS - 1)

export class Reflections {
  private readonly atlas = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
  private readonly map = texture(this.atlas.texture)
  /** Three rows per spot: place and mean light, lower corner, upper corner. */
  private readonly rows = uniformArray(Array.from({ length: (REFLECTION_SPOTS + 1) * 3 }, () => new Vector4()), 'vec4').setGroup(renderGroup)
  private readonly count = shared(0)
  private readonly size = shared(128)
  private readonly atlasSize = uniform(new Vector4(1, 1, 0, 0)).setGroup(renderGroup)

  // For filling the atlas.
  private cube = new CubeRenderTarget(16, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter })
  private camera = new CubeCamera(0.05, 1000, this.cube)
  private readonly source = cubeTexture(this.cube.texture)
  private readonly corner = uniform(new Vector4())
  private readonly roughness = uniform(0)
  private readonly filter = new QuadMesh(new NodeMaterial())
  private readonly mean = new QuadMesh(new NodeMaterial())
  private readonly meanTarget = new RenderTarget(3, 1, { type: HalfFloatType, depthBuffer: false })

  constructor() {
    this.atlas.texture.name = 'Reflections'
    this.atlas.scissorTest = true
    const material = this.filter.material as NodeMaterial
    material.name = 'Reflection filter'
    material.fragmentNode = vec4(this.filtered(), 1)
    ;(this.mean.material as NodeMaterial).name = 'Reflection mean'
    ;(this.mean.material as NodeMaterial).fragmentNode = this.average()
  }

  /** Tells whether all places have to be taken again. */
  prepare(size: number): boolean {
    if (this.size.value === size && this.atlas.width > 1) return false
    this.size.value = size
    const width = size * 1.5 * COLUMNS, height = size * Math.ceil((REFLECTION_SPOTS + 1) / COLUMNS)
    this.atlas.setSize(width, height)
    this.atlasSize.value.set(1 / width, 1 / height, 0, 0)
    this.cube.dispose()
    this.cube = new CubeRenderTarget(size, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter })
    this.camera = new CubeCamera(0.05, 1000, this.cube)
    this.source.value = this.cube.texture
    return true
  }

  /** Takes the sky (index 0) or a spot (index 1 and up). Returns the light at that place as one probe. */
  async take(renderer: WebGPURenderer, scene: Scene, index: number, spot?: ReflectionSpot): Promise<Uint16Array> {
    this.draw(renderer, scene, index, spot)
    const pixel = await renderer.readRenderTargetPixelsAsync(this.meanTarget, 0, 0, 3, 1) as Uint16Array
    const rows = this.rows.array as Vector4[]
    rows[index * 3]!.set(...(spot?.at ?? [0, 0, 0]), Math.max(half(pixel[0]!) * 0.2126 + half(pixel[4]!) * 0.7152 + half(pixel[8]!) * 0.0722, 1e-4))
    rows[index * 3 + 1]!.set(...(spot?.min ?? [0, 0, 0]), 0)
    rows[index * 3 + 2]!.set(...(spot?.max ?? [0, 0, 0]), 0)
    return pixel.slice(0, 12)
  }
  draw(renderer: WebGPURenderer, scene: Scene, index: number, spot?: ReflectionSpot): void {
    if (spot) this.camera.position.set(...spot.at)
    else this.camera.position.set(0, 0, 0)
    this.camera.updateMatrixWorld()
    this.camera.update(renderer as any, scene)
    const size = this.size.value, left = (index % COLUMNS) * size * 1.5, top = Math.floor(index / COLUMNS) * size
    renderer.setRenderTarget(this.atlas)
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    for (let level = 0, x = left, y = top, width = size; level < LEVELS; level++, width /= 2) {
      this.corner.value.set(x, y, width, 0)
      this.roughness.value = roughnessOf(level)
      this.atlas.viewport.set(x, y, width, width)
      this.atlas.scissor.set(x, y, width, width)
      this.filter.render(renderer as any)
      if (level === 0) x += width
      else if (level === 1) y += width
      else x += width
    }
    renderer.setRenderTarget(this.meanTarget)
    this.mean.render(renderer as any)
    renderer.setRenderTarget(null)
    renderer.autoClear = autoClear
  }

  /** How many tiles count, the sky included. */
  use(count: number): void { this.count.value = count }

  /** Light that arrives along `direction` at a surface. `ambient` is the mean light at that place, which dims reflections in dark corners. */
  sample(position: Vec3, direction: Vec3, roughness: Scalar, ambient: Scalar): Vec3 {
    return Fn(() => {
      const level = levelOf(roughness).toConst()
      const sum = vec3(0).toVar(), left = float(1).toVar()
      Loop({ start: int(1), end: int(this.count), type: 'int', condition: '<' }, ({ i }) => {
        const low = this.row(i.mul(3).add(1)).xyz.toConst(), high = this.row(i.mul(3).add(2)).xyz.toConst()
        // Distance to the nearest wall of the box. The spot fades out over the last metre.
        const inside = position.sub(low).min(high.sub(position)).toConst()
        const weight = inside.x.min(inside.y).min(inside.z).add(0.5).clamp(0, 1).min(left).toConst()
        If(weight.greaterThan(0.001), () => {
          const spot = this.row(i.mul(3)).toConst()
          // Follows the ray to the wall of the box, so the picture sits where the room is.
          const towards = direction.abs().max(1e-4).mul(vec3(direction.x.lessThan(0).select(float(-1), float(1)), direction.y.lessThan(0).select(float(-1), float(1)), direction.z.lessThan(0).select(float(-1), float(1)))).toConst()
          const reach = high.sub(position).div(towards).max(low.sub(position).div(towards)).toConst()
          const hit = position.add(direction.mul(reach.x.min(reach.y).min(reach.z).max(0))).sub(spot.xyz).normalize()
          const local = mix(hit, direction, roughness.mul(roughness)).normalize()
          const dim = ambient.div(spot.w).clamp(0, 1.6)
          const scale = mix(float(1), dim, roughness.mul(0.5).add(0.5))
          sum.addAssign(this.read(i, local, level).mul(scale).mul(weight))
          left.subAssign(weight)
        })
      })
      If(left.greaterThan(0.001), () => {
        const dim = ambient.div(this.row(int(0)).w).clamp(0, 1.2)
        sum.addAssign(this.read(int(0), direction, level).mul(dim).mul(left))
      })
      return sum
    })()
  }

  /** The sky, blurred. */
  sky(direction: Vec3, level: number): Vec3 { return this.read(int(0), direction, float(level)) }

  private row(index: Int): Vec4 { return this.rows.element(index) as unknown as Vec4 }
  private read(index: Int, direction: Vec3, level: Scalar): Vec3 {
    const square = octahedral(direction).mul(0.5).add(0.5).toConst()
    const base = level.floor().min(LEVELS - 1).toConst()
    const origin = vec2(float(index.mod(int(COLUMNS))).mul(1.5), float(index.div(int(COLUMNS)))).mul(this.size).toConst()
    const near = this.readLevel(origin, square, base)
    const far = this.readLevel(origin, square, base.add(1).min(LEVELS - 1))
    return mix(near, far, level.sub(base).clamp(0, 1))
  }
  private readLevel(origin: Vec2, square: Vec2, level: Scalar): Vec3 {
    const width = this.size.div(level.exp2()).toConst()
    // Level 0 is on the left, level 1 at the top right. The others follow below level 1 from left to right.
    const x = level.lessThan(0.5).select(float(0), this.size.add(level.lessThan(1.5).select(float(0), this.size.mul(0.5).sub(width.mul(2)))))
    const y = level.lessThan(1.5).select(float(0), this.size.mul(0.5))
    const at = origin.add(vec2(x, y)).add(square.mul(width.sub(2)).add(1))
    return this.map.sample(at.mul(this.atlasSize.xy)).level(float(0)).rgb as unknown as Vec3
  }

  private filtered(): Vec3 {
    return Fn(() => {
      const width = this.corner.z
      const square = screenCoordinate.xy.sub(this.corner.xy).sub(1).div(width.sub(2)).mul(2).sub(1).toVar()
      // The border shows what lies past the edge of the octahedron.
      const flip = square.abs().greaterThan(1)
      const wrapped = vec2(square.x.sign().mul(2).sub(square.x), square.y.sign().mul(2).sub(square.y))
      const folded = vec2(flip.x.select(wrapped.x, square.x), flip.y.select(wrapped.y, square.y)).toVar()
      folded.assign(vec2(flip.y.select(folded.x.negate(), folded.x), flip.x.select(folded.y.negate(), folded.y)))
      const n = fromOctahedral(folded).toConst()
      const color = vec3(0).toVar()
      If(this.roughness.lessThan(0.01), () => { color.assign(this.look(n, float(0))) }).Else(() => {
        const alpha = this.roughness.mul(this.roughness).toConst(), a2 = alpha.mul(alpha).toConst()
        const up = n.y.abs().lessThan(0.99).select(vec3(0, 1, 0), vec3(1, 0, 0))
        const tangent = up.cross(n).normalize().toConst(), bitangent = n.cross(tangent).toConst()
        const total = float(0).toVar(), samples = 96
        Loop(samples, ({ i }) => {
          const u = float(i).add(0.5).div(samples), angle = float(i).mul(2.399963)
          const cosine = u.oneMinus().div(u.mul(a2.sub(1)).add(1)).sqrt().toConst(), sine = cosine.mul(cosine).oneMinus().max(0).sqrt()
          const h = tangent.mul(angle.cos().mul(sine)).add(bitangent.mul(angle.sin().mul(sine))).add(n.mul(cosine)).toConst()
          const l = h.mul(n.dot(h).mul(2)).sub(n).toConst()
          const facing = n.dot(l).toConst()
          If(facing.greaterThan(0), () => {
            // Reads a blurrier level where the samples lie far apart.
            const d = cosine.mul(cosine).mul(a2.sub(1)).add(1)
            const density = a2.div(d.mul(d).mul(Math.PI)).mul(0.25)
            const spacing = float(1).div(density.mul(samples)), texel = float(4 * Math.PI / 6).div(this.size.mul(this.size))
            color.addAssign(this.look(l, spacing.div(texel).log2().mul(0.5).add(0.5).max(0)).mul(facing))
            total.addAssign(facing)
          })
        })
        color.divAssign(total.max(0.001))
      })
      return color
    })()
  }

  // One pixel per colour with the mean and the first moment, as in a probe file.
  private average(): Vec4 {
    return Fn(() => {
      const sum = vec4(0).toVar(), samples = 512, pixel = screenCoordinate.x.floor().toConst()
      Loop(samples, ({ i }) => {
        const y = float(i).add(0.5).div(samples).mul(2).oneMinus(), angle = float(i).mul(2.399963), r = y.mul(y).oneMinus().sqrt()
        const direction = vec3(angle.cos().mul(r), y, angle.sin().mul(r)).toConst()
        const color = this.look(direction, this.size.log2().sub(4).max(0)).toConst()
        const part = pixel.lessThan(0.5).select(color.x, pixel.lessThan(1.5).select(color.y, color.z))
        sum.addAssign(vec4(part, direction.mul(part)))
      })
      return sum.div(samples)
    })()
  }

  // Very bright spots, such as the sun on metal, would leave single sparks in the rough levels.
  private look(direction: Vec3, level: Scalar): Vec3 {
    const color = (this.source.sample(direction).level(level) as unknown as Vec4).rgb.toConst()
    return color.mul(float(1).min(float(24).div(luminance(color).max(1e-4))))
  }

  dispose(): void {
    for (const target of [this.atlas, this.cube, this.meanTarget]) target.dispose()
    for (const quad of [this.filter, this.mean]) (quad.material as NodeMaterial).dispose()
  }
}
type Int = Node<'int'>

function half(bits: number): number {
  const exponent = bits >> 10 & 31, fraction = bits & 1023, sign = bits >> 15 ? -1 : 1
  return sign * (exponent === 0 ? fraction * 2 ** -24 : exponent === 31 ? 65504 : (1 + fraction / 1024) * 2 ** (exponent - 15))
}
