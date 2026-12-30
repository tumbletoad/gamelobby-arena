// Where the camera is and what lies behind a pixel. Passes over the screen and effects read the solid world through it.
import { FloatType, HalfFloatType, LinearFilter, Matrix4, NearestFilter, RedFormat, RenderTarget, Vector2, Vector4, type DepthTexture, type PerspectiveCamera, type Texture, type WebGPURenderer } from 'three/webgpu'
import { float, ivec2, screenCoordinate, screenUV, texture, vec2, vec3, vec4 } from 'three/tsl'
import { Pass } from './pass.ts'
import { shared, within, type Scalar, type Vec2, type Vec3 } from '../tsl.ts'

/** Closer than this lies the tool in the player's hands. */
export const FIRST = 0.0558
export const FAR = 2000, NEAR = 0.05

export class Lens {
  /** Size of the drawn picture, and one divided by it. */
  readonly size = shared(new Vector4(1, 1, 1, 1))
  readonly tan = shared(new Vector2(1, 1))
  readonly toWorld = shared(new Matrix4())
  private readonly linear = shared(new Vector2(0, 1))
  /** From a pixel of the current pass to the depth texture, and to the picture without its sub-pixel shift. */
  private readonly toDepth = shared(new Vector2())
  private readonly toRay = shared(new Vector2())
  /** Sub-pixel shift of this frame in pixels. */
  readonly jitter = shared(new Vector2())
  /** Distances of the solid world. A copy, because no pass may read the depth that it is tested against. */
  private readonly distances = new RenderTarget(1, 1, { format: RedFormat, type: FloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter })
  private readonly map = texture(this.distances.texture)
  private readonly pass: Pass
  private readonly before
  /** The lit solid world, for water. Made only while something looks through. */
  private readonly lit = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
  private readonly world = texture(this.lit.texture)
  private readonly copy: Pass
  /** 1 while `through` shows the world, 0 where the quality level leaves it out. */
  readonly clear = shared(0)

  constructor(depth: DepthTexture, before: Texture, picture: Texture) {
    this.distances.texture.name = 'Distance'
    this.lit.texture.name = 'Through'
    this.copy = new Pass('Through', texture(picture).load(ivec2(screenCoordinate.xy) as any))
    const depthHere = (texture(depth).load(ivec2(screenCoordinate.xy) as any) as any).r as Scalar
    this.pass = new Pass('Distance', vec4(depthHere.mul(this.linear.x).add(this.linear.y).reciprocal(), 0, 0, 1))
    this.before = texture(before)
  }

  /** Distance along the view in metres, from the solid world. The sky returns the far plane. */
  distance(at: Vec2 = screenUV as unknown as Vec2): Scalar {
    return this.at(ivec2(at.add(this.toDepth).mul(this.size.xy)))
  }
  /** The same for a whole pixel of the drawn picture. */
  at(pixel: any): Scalar { return (this.map.load(within(pixel, this.size.xy) as any) as any).r as Scalar }
  /** Position in the space of the eye: x right, y up, -z forward. */
  local(at: Vec2, distance: Scalar): Vec3 {
    const square = at.sub(this.toRay).mul(2).sub(1)
    return vec3(square.mul(this.tan).mul(vec2(1, -1)), -1).mul(distance)
  }
  /** Where the solid world lies behind a pixel. */
  position(at: Vec2 = screenUV as unknown as Vec2): Vec3 {
    return this.toWorld.mul(vec4(this.local(at, this.distance(at)), 1)).xyz
  }
  /** The picture before late effects. */
  behind(at: Vec2 = screenUV as unknown as Vec2): Vec3 { return this.before.sample(at).level(float(0)).rgb as unknown as Vec3 }

  /**
   * The lit solid world without anything transparent, at the pixel that `distance(at)` describes. For materials of the glass pass with `looksThrough = true`.
   * Black where `clear` is 0. Such a material then shows a plain colour of its own.
   */
  through(at: Vec2 = screenUV as unknown as Vec2): Vec3 { return this.world.sample(at).level(float(0)).rgb.mul(this.clear) as unknown as Vec3 }

  set picture(value: Texture) { this.before.value = value }

  resize(width: number, height: number): void {
    this.size.value.set(width, height, 1 / width, 1 / height)
    this.distances.setSize(width, height)
    this.lit.setSize(width, height)
  }
  /** Copies the lit world, before the first transparent thing is drawn on it. */
  keep(renderer: WebGPURenderer): void { this.copy.draw(renderer, this.lit) }
  /** What `behind` shows in the simple way: the same copy. */
  useCopy(): void { this.before.value = this.lit.texture }
  /** Copies the distances, once the solid world is drawn. */
  measure(renderer: WebGPURenderer): void { this.pass.draw(renderer, this.distances) }

  aim(camera: PerspectiveCamera, reversed: boolean): void {
    const y = Math.tan(camera.fov * Math.PI / 360)
    this.tan.value.set(y * camera.aspect, y)
    this.linear.value.set((reversed ? 1 : -1) * (FAR - NEAR) / (NEAR * FAR), reversed ? 1 / FAR : 1 / NEAR)
    this.toWorld.value.copy(camera.matrixWorld)
  }
  /** `shifted` is true for passes that lie exactly on the drawn picture, false for those on the finished one. */
  align(shifted: boolean): void {
    const x = this.jitter.value.x * this.size.value.z, y = this.jitter.value.y * this.size.value.w
    this.toDepth.value.set(shifted ? 0 : x, shifted ? 0 : y)
    this.toRay.value.set(shifted ? x : 0, shifted ? y : 0)
  }
  /** The shift for a frame, from a sequence that fills a pixel evenly. */
  shift(frame: number, length: number): void {
    const halton = (index: number, base: number) => { let f = 1, r = 0; for (let i = index; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base) } return r }
    this.jitter.value.set(halton(frame % length + 1, 2) - 0.5, halton(frame % length + 1, 3) - 0.5)
  }
  dispose(): void { for (const part of [this.distances, this.pass, this.lit, this.copy]) part.dispose() }
}
