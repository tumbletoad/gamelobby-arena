// The end of the simple way. The film curve comes first, on the small picture. Then one pass smooths the edges and enlarges.
// After Timothy Lottes, "FXAA". A pixel looks at its four corners. Where they differ it takes the mean along the edge, elsewhere it gets a little sharper.
import { LinearFilter, NoBlending, RenderTarget, UnsignedByteType, Vector4, type Texture, type WebGPURenderer } from 'three/webgpu'
import { float, Fn, If, texture, uv, vec2, vec3, vec4 } from 'three/tsl'
import { shared, type Scalar, type Vec2, type Vec4 } from '../tsl.ts'
import { dither, type Output } from './output.ts'
import { Pass } from './pass.ts'

/** Pixels along an edge that the mean reaches to each side. */
const REACH = 8

export class Finish {
  private readonly toned = new RenderTarget(1, 1, { type: UnsignedByteType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
  /** One divided by the size of the small picture, and how much it is sharpened. */
  private readonly texel = shared(new Vector4(1, 1, 0, 0))
  private readonly tone: Pass
  private readonly edges: Pass

  constructor(picture: Texture, output: Output) {
    this.toned.texture.name = 'Toned'
    this.tone = new Pass('Tone', output.graded(picture))
    this.edges = new Pass('Edges', this.smooth())
    this.tone.material.blending = this.edges.material.blending = NoBlending
  }
  resize(width: number, height: number): void {
    this.toned.setSize(width, height)
    this.texel.value.set(1 / width, 1 / height, this.texel.value.z, 0)
  }
  draw(renderer: WebGPURenderer, sharpen: number): void {
    this.texel.value.z = sharpen
    this.tone.draw(renderer, this.toned)
    this.edges.draw(renderer, null)
  }

  private smooth(): Vec4 {
    const map = texture(this.toned.texture)
    // The alpha holds the brightness.
    const read = (at: Vec2): Vec4 => map.sample(at).level(float(0)) as unknown as Vec4
    return Fn(() => {
      const at = uv() as unknown as Vec2, step = this.texel.xy
      const middle = read(at).toConst(), corner = (x: number, y: number) => read(at.add(step.mul(vec2(x, y))) as Vec2).toConst()
      const a = corner(-0.5, -0.5), b = corner(0.5, -0.5), c = corner(-0.5, 0.5), d = corner(0.5, 0.5)
      const low = a.w.min(b.w).min(c.w).min(d.w).toConst(), high = a.w.max(b.w).max(c.w).max(d.w).toConst()
      const bottom = low.min(middle.w).toConst(), top = high.max(middle.w).toConst(), color = middle.rgb.toVar()
      If(top.sub(bottom).greaterThan(top.mul(0.12).max(0.035)), () => {
        const way = vec2(c.w.add(d.w).sub(a.w).sub(b.w), a.w.add(c.w).sub(b.w).sub(d.w)).toConst()
        const least = a.w.add(b.w).add(c.w).add(d.w).mul(1 / 32).max(1 / 128)
        const along = way.div(way.x.abs().min(way.y.abs()).add(least)).clamp(-REACH, REACH).mul(step).toConst() as unknown as Vec2
        const near = read(at.sub(along.mul(1 / 6)) as Vec2).add(read(at.add(along.mul(1 / 6)) as Vec2)).mul(0.5).toConst()
        const far = near.mul(0.5).add(read(at.sub(along.mul(0.5)) as Vec2).add(read(at.add(along.mul(0.5)) as Vec2)).mul(0.25)).toConst()
        // Further away may lie something else.
        color.assign(far.w.lessThan(bottom).or(far.w.greaterThan(top)).select(near.rgb, far.rgb))
      }).Else(() => {
        const round = a.rgb.add(b.rgb).add(c.rgb).add(d.rgb).mul(0.25)
        color.addAssign(middle.rgb.sub(round).mul(this.texel.z as unknown as Scalar))
      })
      return vec4(vec3(color).add(dither()), 1)
    })() as unknown as Vec4
  }
  dispose(): void { for (const part of [this.toned, this.tone, this.edges]) part.dispose() }
}
