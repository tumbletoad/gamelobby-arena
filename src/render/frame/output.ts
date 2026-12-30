// The last step: exposure, film curve, grading, sharpening and the 8-bit picture.
import { Color, DataTexture, NodeMaterial, QuadMesh, Vector4, type Texture, type WebGPURenderer } from 'three/webgpu'
import { clamp, float, Fn, fract, ivec2, mix, screenCoordinate, texture, uniform, uv, vec3, vec4 } from 'three/tsl'
import type { PictureLook } from '../light/rig.ts'
import { highest, luminance, rgb, type Scalar, type Vec2, type Vec3, type Vec4 } from '../tsl.ts'

export type Curve = 'arena' | 'agx' | 'neutral'

export class Output {
  private readonly quad = new QuadMesh(new NodeMaterial())
  private readonly source = texture(emptyTexture())
  private readonly glow = texture(emptyTexture())
  private readonly bloom = uniform(0)
  private readonly exposure = uniform(1)
  private readonly contrast = uniform(1)
  private readonly saturation = uniform(1)
  private readonly shadows = uniform(new Color(1, 1, 1))
  private readonly highlights = uniform(new Color(1, 1, 1))
  /** Size of the source and strength of the sharpening. */
  private readonly size = uniform(new Vector4(1, 1, 0, 0))
  private readonly curve: Curve

  constructor(curve: Curve = 'arena') {
    this.curve = curve
    const material = this.quad.material as NodeMaterial
    material.name = 'Output'
    material.fragmentNode = this.picture()
  }

  set(look: PictureLook): void {
    this.exposure.value = look.exposure
    this.contrast.value = look.contrast
    this.saturation.value = look.saturation
    this.shadows.value.set(look.shadows)
    this.highlights.value.set(look.highlights)
    this.bloom.value = look.bloom
  }
  draw(renderer: WebGPURenderer, source: Texture, glow: Texture | null, sharpen: number): void {
    this.source.value = source
    this.glow.value = glow ?? emptyTexture()
    this.size.value.set((source as any).width, (source as any).height, sharpen, glow ? 1 : 0)
    renderer.setRenderTarget(null)
    this.quad.render(renderer as any)
  }

  private picture() {
    return Fn(() => {
      const at = uv() as unknown as Vec2
      const color = this.sharp(at).toVar()
      color.assign(mix(color, this.glow.sample(at).rgb, this.bloom.mul(this.size.w)))
      return vec4(this.grade(color, at).add(dither()), 1)
    })()
  }
  /** A picture of the same size with everything but sharpening and glow. Its alpha is the brightness, for the filter that follows. */
  graded(picture: Texture): Vec4 {
    return Fn(() => {
      const color = this.grade(texture(picture).load(ivec2(screenCoordinate.xy)).rgb as unknown as Vec3, uv() as unknown as Vec2, true).toConst()
      return vec4(color, luminance(color))
    })() as unknown as Vec4
  }
  private grade(light: Vec3, at: Vec2, short = false): Vec3 {
    const color = light.toVar()
    const edge = at.sub(0.5).length()
    color.mulAssign(this.exposure.mul(edge.mul(edge).mul(-0.28).add(1)))
    const film = curves[this.curve](color).toVar()
    // Grading happens on the finished tones, so it never brings back what the curve has rolled off.
    const tone = luminance(film).toConst()
    film.mulAssign(mix(rgb(this.shadows), rgb(this.highlights), tone.smoothstep(0, 0.7)))
    film.assign(mix(vec3(tone), film, this.saturation))
    const coded = film.max(0).pow(vec3(1 / 2.2)).toConst()
    const pivoted = coded.sub(0.42).mul(this.contrast).add(0.42).clamp(0, 1)
    // Exact sRGB in place of the 2.2 power that the grading used. The short way comes within half a step of 8 bits.
    if (short) { const square = pivoted.mul(pivoted).toConst(); return pivoted.mul(square).div(square.add(0.0045)).mul(pivoted.mul(-0.042).add(1.047)).min(1) as unknown as Vec3 }
    const linear = pivoted.pow(vec3(2.2)).toConst()
    return mix(linear.mul(12.92), linear.max(1e-5).pow(vec3(1 / 2.4)).mul(1.055).sub(0.055), linear.step(vec3(0.0031308)))
  }

  // Sharpens what is soft and leaves strong edges alone. After AMD, "FidelityFX RCAS".
  private sharp(at: Vec2): Vec3 {
    const read = (x: number, y: number) => {
      const color = (x || y ? this.source.load(clamp(ivec2(at.mul(this.size.xy)).add(ivec2(x, y)) as any, ivec2(0) as any, ivec2(this.size.xy).sub(1) as any) as any) : this.source.sample(at)).rgb as unknown as Vec3
      return color.div(highest(color).add(1)).toConst()
    }
    const e = read(0, 0), b = read(0, -1), d = read(-1, 0), f = read(1, 0), h = read(0, 1)
    const low = b.min(d).min(f).min(h).toConst(), high = b.max(d).max(f).max(h).toConst()
    const down = low.div(high.mul(4).max(1e-4)), up = high.oneMinus().div(low.mul(4).sub(4).min(-1e-4))
    const room = down.negate().max(up).toConst()
    const lobe: Scalar = highest(room).min(0).max(-0.1875).mul(this.size.z).toConst()
    const result = b.add(d).add(f).add(h).mul(lobe).add(e).div(lobe.mul(4).add(1)).max(0).toConst()
    return result.div(highest(result).oneMinus().max(1e-3))
  }
  dispose(): void { (this.quad.material as NodeMaterial).dispose() }
}

/** Less than one step of the 8-bit picture, different at every pixel. It hides bands. */
export const dither = (): Scalar => fract(screenCoordinate.x.mul(0.06711056).add(screenCoordinate.y.mul(0.00583715)).fract().mul(52.9829189)).sub(0.5).div(255) as unknown as Scalar

// A straight middle, a soft toe and a long shoulder. After Hajime Uchimura, "HDR Theory and Practice".
const film = (x: Vec3): Vec3 => {
  const slope = 1, start = 0.18, length = 0.36, toe = 1.28
  const l0 = (1 - start) * length / slope, s0 = start + l0, s1 = start + slope * l0, c2 = slope / (1 - s1)
  const low = x.smoothstep(0, start).oneMinus(), high = x.step(vec3(s0))
  const middle = float(1).sub(low).sub(high)
  const dark = x.div(start).max(1e-6).pow(vec3(toe)).mul(start), straight = x.sub(start).mul(slope).add(start)
  const bright = float(1).sub(x.sub(s0).mul(-c2).exp().mul(1 - s1))
  return dark.mul(low).add(straight.mul(middle)).add(bright.mul(high))
}
const curves: Record<Curve, (color: Vec3) => Vec3> = {
  // Half of the curve works on each colour channel, as film does. The other half keeps the hue, so team colours stay themselves in glare.
  arena: color => {
    const peak = highest(color).max(1e-5).toConst()
    const kept = color.div(peak).toConst(), mapped = film(vec3(peak)).x.toConst()
    const white = peak.sub(1).max(0).div(peak.add(5)).toConst()
    return mix(film(color), mix(kept, vec3(1), white).mul(mapped), 0.55)
  },
  agx: color => {
    const inset = vec3(0.856627153315983, 0.0951212405381588, 0.0482516061458583).dot(color)
    const x = vec3(inset, vec3(0.137318972929847, 0.761241990602591, 0.101439036467562).dot(color), vec3(0.11189821299995, 0.0767994186031903, 0.811302368396859).dot(color))
      .max(1e-10).log2().add(12.47393).div(16.5).clamp(0, 1).toConst()
    const x2 = x.mul(x).toConst(), x4 = x2.mul(x2).toConst()
    const y = x4.mul(x2).mul(15.5).sub(x4.mul(x).mul(40.14)).add(x4.mul(31.96)).sub(x2.mul(x).mul(6.868)).add(x2.mul(0.4298)).add(x.mul(0.1191)).sub(0.00232).toConst()
    return vec3(vec3(1.1271005818144368, -0.11060664309660323, -0.016493938717834573).dot(y), vec3(-0.1413297634984383, 1.157823702216272, -0.016493938717834257).dot(y),
      vec3(-0.14132976349843826, -0.11060664309660294, 1.2519364065950405).dot(y)).max(0).pow(vec3(2.2))
  },
  neutral: color => {
    const x = color.x.min(color.y).min(color.z).toConst()
    const offset = x.lessThan(0.08).select(x.sub(x.mul(x).mul(6.25)), float(0.04))
    const c = color.sub(offset).toConst(), peak = highest(c).toConst(), d = 1 - 0.76
    const reduced = float(1).sub(float(d * d).div(peak.add(d - 0.76))).toConst()
    const g = float(1).sub(float(1).div(peak.sub(reduced).mul(0.15).add(1)))
    return peak.lessThan(0.76).select(c, mix(c.mul(reduced).div(peak), vec3(reduced), g))
  }
}
let nothing: Texture | undefined
function emptyTexture(): Texture {
  if (!nothing) { nothing = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); nothing.needsUpdate = true }
  return nothing
}
