// Reflections of what is on the screen, for wet floors, glazed tile and polished metal. Half size.
// The material has already added the reflection of its nearest spot. This finds the difference to what really stands there.
import { HalfFloatType, NearestFilter, RenderTarget, type Texture, type WebGPURenderer } from 'three/webgpu'
import { abs, Break, float, Fn, If, int, ivec2, Loop, mix, screenCoordinate, texture, uniform, vec2, vec3, vec4 } from 'three/tsl'
import type { Light } from '../light/rig.ts'
import { luminance, within, type Scalar, type Vec2, type Vec3, type Vec4 } from '../tsl.ts'
import { FAR, FIRST, type Lens } from './lens.ts'
import { Pass } from './pass.ts'

/** Strength and roughness of a reflection in one whole number of twelve bits, six for each. Weak reflections get the finer steps. 0 is none. */
export const packGloss = (strength: Scalar, roughness: Scalar): Scalar => strength.clamp(0, 1).sqrt().mul(63).round().mul(64).add(roughness.clamp(0, 1).mul(63).round())
export const glossStrength = (packed: Scalar): Scalar => packed.div(64).floor().div(63).pow(2)
const glossRoughness = (packed: Scalar): Scalar => packed.mod(64).div(63)
/** Weaker reflections are left out. */
const WEAK = 7 * 64
const REACH = 9

export class Mirror {
  private readonly raw = target('Mirror raw')
  private readonly smooth = target('Mirror')
  private readonly steps = uniform(16, 'int')
  private readonly turn = uniform(0)
  private readonly find: Pass
  private readonly blur: Pass

  constructor(lens: Lens, direct: Texture, ambient: Texture, normals: Texture, light: Light) {
    this.find = new Pass('Mirror', this.search(lens, texture(direct), texture(ambient), texture(normals), light))
    this.blur = new Pass('Mirror blur', this.average(texture(this.raw.texture), texture(ambient), lens))
  }
  get texture(): Texture { return this.smooth.texture }
  resize(width: number, height: number): void {
    for (const map of [this.raw, this.smooth]) map.setSize(Math.ceil(width / 2), Math.ceil(height / 2))
  }
  draw(renderer: WebGPURenderer, steps: number, frame: number): void {
    this.steps.value = steps
    this.turn.value = frame % 64 * 0.618034 % 1
    this.find.draw(renderer, this.raw)
    this.blur.draw(renderer, this.smooth)
  }

  private search(lens: Lens, direct: any, ambient: any, normals: any, light: Light): Vec4 {
    return Fn(() => {
      const texel = ivec2(screenCoordinate.xy.floor().mul(2)).toConst(), at = vec2(texel).add(0.5).mul(lens.size.zw).toConst() as unknown as Vec2
      const gloss = ambient.load(texel).a.toConst() as Scalar, rough = glossRoughness(gloss).toConst()
      const distance = lens.at(texel).toConst(), found = vec4(0).toVar()
      If(gloss.greaterThanEqual(WEAK).and(rough.lessThan(0.45)).and(distance.greaterThan(FIRST)).and(distance.lessThan(60)), () => {
        const p = lens.local(at, distance).toConst(), v = p.normalize().toConst()
        const packed = normals.load(texel).xy.toConst(), n = vec3(packed, packed.dot(packed).oneMinus().max(0.0001).sqrt()).normalize().toConst() as unknown as Vec3
        const ray = v.reflect(n).toConst()
        // Rays towards the eye stop at the lens.
        const reach = ray.z.greaterThan(0).select(p.z.negate().sub(0.1).div(ray.z.max(1e-4)).min(REACH), float(REACH)).toConst()
        const end = p.add(ray.mul(reach)).toConst()
        const screen = (q: Vec3) => q.xy.div(q.z.negate()).div(lens.tan).mul(vec2(0.5, -0.5)).add(0.5) as unknown as Vec2
        const from = at, to = screen(end).toConst(), way = to.sub(from).toConst()
        // Steps are even on the screen, where depth runs as one over distance.
        const near = distance.reciprocal().toConst(), far = end.z.negate().reciprocal().toConst()
        const grain = screenCoordinate.x.mul(0.06711056).add(screenCoordinate.y.mul(0.00583715)).fract().mul(52.9829189).add(this.turn).fract().toConst()
        const count = float(this.steps).toConst(), hit = float(-1).toVar(), last = float(0).toVar()
        const depthAt = (t: Scalar) => lens.at(ivec2(from.add(way.mul(t)).mul(lens.size.xy)))
        const rayAt = (t: Scalar) => mix(near, far, t).reciprocal()
        Loop({ start: int(0), end: this.steps, type: 'int', condition: '<' }, ({ i }) => {
          const part = float(i).add(grain).add(0.35).div(count.add(0.4)).toConst(), t = part.pow(1.35).min(1).toConst()
          const spot = from.add(way.mul(t)).toConst()
          If(spot.x.lessThan(0).or(spot.y.lessThan(0)).or(spot.x.greaterThan(1)).or(spot.y.greaterThan(1)), () => { Break() })
          const there = depthAt(t).toConst(), here = rayAt(t).toConst(), before = rayAt(last).toConst()
          const thick = here.sub(before).abs().mul(1.4).add(0.12).add(here.mul(0.015))
          If(here.greaterThan(there.add(here.mul(0.004))).and(here.sub(there).lessThan(thick)).and(there.greaterThan(FIRST)), () => { hit.assign(t); Break() })
          last.assign(t)
        })
        If(hit.greaterThan(0), () => {
          const low = last.toVar(), high = hit.toVar()
          for (let k = 0; k < 5; k++) {
            const middle = low.add(high).mul(0.5).toConst()
            If(rayAt(middle).greaterThan(depthAt(middle)), () => { high.assign(middle) }).Else(() => { low.assign(middle) })
          }
          const spot = from.add(way.mul(high)).toConst()
          // A hit exactly on the right or lower edge would lie one pixel further.
          const pixel = within(ivec2(spot.mul(lens.size.xy)), lens.size.xy).toConst()
          const edge = spot.min(spot.oneMinus()).toConst()
          const sure = edge.x.min(edge.y).div(0.08).clamp(0, 1).mul(high.mul(-3).add(3).clamp(0, 1)).mul(rough.smoothstep(0.42, 0.2)).mul(ray.z.mul(-3).add(1.6).clamp(0, 1)).toConst()
          const seen = direct.load(pixel).rgb.add(ambient.load(pixel).rgb).min(vec3(60)).toConst()
          const position = lens.toWorld.mul(vec4(p, 1)).xyz.toConst(), along = lens.toWorld.mul(vec4(ray, 0)).xyz.toConst()
          const guess = light.reflections.sample(position, along, rough, luminance(light.volume.sample(position, vec3(0)).mean).max(1e-4)).toConst()
          found.assign(vec4(seen.sub(guess).mul(sure), sure))
        })
      })
      return vec4(found.xyz, distance.min(FAR))
    })() as unknown as Vec4
  }

  // Rough surfaces blur what they show. Smooth ones keep it sharp and leave the rest to the smoothing over time.
  private average(source: any, ambient: any, lens: Lens): Vec4 {
    return Fn(() => {
      // As large as `resize` makes it. The last pixel times two still lies in the whole picture, for a size is only rounded up when it is odd.
      const size = lens.size.xy.mul(0.5).ceil().toConst() as unknown as Vec2
      const spot = ivec2(screenCoordinate.xy).toConst(), centre = source.load(spot).toConst(), gloss = ambient.load(spot.mul(int(2))).a.toConst()
      const sum = vec3(0).toVar(), total = float(0).toVar()
      If(gloss.greaterThanEqual(WEAK), () => {
        const narrow = glossRoughness(gloss).mul(9).add(0.35).pow(2).reciprocal().toConst()
        for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
          const other = source.load(within(spot.add(ivec2(x, y)), size)).toConst()
          const weight = narrow.mul(-(x * x + y * y)).sub(abs(other.w.sub(centre.w)).div(centre.w.mul(0.03))).exp().toConst()
          sum.addAssign(other.xyz.mul(weight))
          total.addAssign(weight)
        }
      })
      return vec4(sum.div(total.max(1e-3)), 1)
    })() as unknown as Vec4
  }
  dispose(): void { for (const part of [this.raw, this.smooth, this.find, this.blur]) part.dispose() }
}
function target(name: string): RenderTarget {
  const map = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter })
  map.texture.name = name
  return map
}
