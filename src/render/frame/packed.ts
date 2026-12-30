// What the main pass writes for one pixel, as whole numbers in a single target. Only WebGL 2 takes this way.
// Direct3D 11, which most browsers use for WebGL on Windows, builds a shader for its first target and builds it again when it draws into
// three, one after the other and a quarter of a second each. With one target the first shader is the right one.
import { DepthTexture, NearestFilter, NoBlending, RenderTarget, RGBAIntegerFormat, UnsignedIntType, type NodeMaterial, type Texture, type WebGPURenderer } from 'three/webgpu'
import { float, Fn, ivec2, outputStruct, screenCoordinate, texture, uint, uvec4, vec2, vec3, vec4 } from 'three/tsl'
import { highest, type Scalar, type Vec2, type Vec3, type Vec4 } from '../tsl.ts'
import { Pass } from './pass.ts'

// Shader code for whole numbers is untyped.
type N = any
const bits = (value: N, count: number, at: number): N => uint(value).shiftRight(uint(at)).bitAnd(uint(2 ** count - 1))
const join = (...parts: [value: N, at: number][]): N => parts.map(([value, at]) => at ? value.shiftLeft(uint(at)) : value).reduce((all, part) => all.bitOr(part))
/** 0 to 1 as a whole number of `count` bits. */
const whole = (value: N, count: number): N => uint(value.clamp(0, 1).mul(2 ** count - 1).add(0.5))
const part = (value: N, count: number): N => float(value).div(2 ** count - 1)

/** Three numbers of nine bits with a common exponent of five. */
const pack9 = Fn(([color]: [Vec3]) => {
  const c = color.clamp(0, 65000).toConst(), top = highest(c).max(2 ** -16).toConst()
  const exponent = top.log2().floor().add(1).toVar(), unit = exponent.sub(9).exp2().toVar()
  // Rounding up can need the next exponent.
  const over = top.div(unit).add(0.5).floor().greaterThan(511).toConst()
  unit.assign(over.select(unit.mul(2), unit))
  exponent.assign(over.select(exponent.add(1), exponent))
  const m = c.div(unit).add(0.5).floor().toConst()
  return join([uint(m.x), 0], [uint(m.y), 9], [uint(m.z), 18], [uint(exponent.add(15)), 27])
}, { color: 'vec3', return: 'uint' } as any) as unknown as (color: Vec3) => N
const open9 = (value: N): Vec3 => vec3(float(bits(value, 9, 0)), float(bits(value, 9, 9)), float(bits(value, 9, 18))).mul(float(bits(value, 5, 27)).sub(24).exp2()) as unknown as Vec3

// Movement keeps most of its detail near zero, and zero stays exactly zero.
const MIDDLE = 8192, STEPS = 8191
const packWay = (way: Scalar): N => uint(way.abs().mul(2).min(1).sqrt().mul(way.sign()).mul(STEPS).round().add(MIDDLE))
const openWay = (value: N): Scalar => { const step = float(value).sub(MIDDLE).div(STEPS).toConst(); return step.mul(step.abs()).mul(0.5) as unknown as Scalar }

/** Direct light with urgency, ambient light with gloss, and direction with movement, in the order of `layers`. */
export function pack(direct: Vec4, ambient: Vec4, travel: Vec4): N {
  const [d, a, t] = [direct, ambient, travel] as N[]
  return uvec4(
    pack9(d.rgb), pack9(a.rgb),
    join([whole(t.x.mul(0.5).add(0.5), 10), 0], [whole(t.y.mul(0.5).add(0.5), 10), 10], [uint(a.a.clamp(0, 4095).add(0.5)), 20]),
    join([packWay(t.z), 0], [packWay(t.w), 14], [whole(d.a, 4), 28])
  )
}
/** Where nothing is drawn: black, looking at the eye, at rest. */
export const EMPTY = [0, 0, 512 | 512 << 10, MIDDLE | MIDDLE << 14] as const

/** A target for `pack`. */
export function wholeTarget(depthTexture: DepthTexture): RenderTarget {
  const target = new RenderTarget(1, 1, { format: RGBAIntegerFormat, type: UnsignedIntType, depthTexture, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false })
  target.texture.name = 'whole'
  return target
}
/** Direct and ambient light of a packed pixel together. */
export const openLight = (pixel: N): Vec3 => { const p = pixel.toConst(); return open9(p.x).add(open9(p.y)) as unknown as Vec3 }

export class Packed {
  readonly target: RenderTarget
  private readonly pass: Pass

  constructor(depth: DepthTexture) {
    this.target = wholeTarget(depth)
    this.pass = new Pass('Unpack', this.open(this.target.texture))
    ;(this.pass.material as NodeMaterial).blending = NoBlending
  }
  private open(picture: Texture): N {
    const p = (texture(picture) as N).load(ivec2(screenCoordinate.xy)).toConst()
    const side = (at: number) => part(bits(p.z, 10, at), 10).mul(2).sub(1)
    return outputStruct(
      vec4(open9(p.x), part(bits(p.w, 4, 28), 4)) as N, vec4(open9(p.y), float(bits(p.z, 12, 20))) as N,
      vec4(vec2(side(0), side(10)), vec2(openWay(bits(p.w, 14, 0)), openWay(bits(p.w, 14, 14)) as N) as unknown as Vec2) as N
    )
  }
  /** Spreads it over the three targets that decals and the rest of the frame work with. */
  spread(renderer: WebGPURenderer, world: RenderTarget): void {
    renderer.autoClear = false
    this.pass.draw(renderer, world)
    renderer.autoClear = true
  }
  dispose(): void { this.pass.dispose(); this.target.dispose() }
}
