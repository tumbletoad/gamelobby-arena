// Puts the light of the main pass together: direct light, ambient light with its corners, and the haze in between.
import { RenderTarget, type Texture, type WebGPURenderer } from 'three/webgpu'
import { abs, float, Fn, If, ivec2, mix, screenCoordinate, texture, uniform, vec2, vec3, vec4 } from 'three/tsl'
import type { Air } from '../light/air.ts'
import { within, type Vec2, type Vec3, type Vec4 } from '../tsl.ts'
import type { Corners } from './corners.ts'
import { FAR, FIRST, type Lens } from './lens.ts'
import { glossStrength, type Mirror } from './mirror.ts'
import { Pass } from './pass.ts'

export class Composite {
  private readonly detailed = uniform(0)
  private readonly mirrored = uniform(0)
  private readonly pass: Pass

  constructor(lens: Lens, direct: Texture, ambient: Texture, corners: Corners, mirror: Mirror, air: Air) {
    this.pass = new Pass('Composite', this.together(lens, texture(direct), texture(ambient), texture(corners.texture), texture(mirror.texture), air))
  }
  /** `detailed` and `mirrored` tell whether the corners and the reflections have been drawn. */
  draw(renderer: WebGPURenderer, target: RenderTarget, detailed: boolean, mirrored: boolean): void {
    this.mirrored.value = mirrored ? 1 : 0
    this.detailed.value = detailed ? 1 : 0
    // The target shares its depth with the world, for the glass that follows.
    renderer.autoClearDepth = false
    this.pass.draw(renderer, target)
    renderer.autoClearDepth = true
  }

  private together(lens: Lens, direct: any, ambient: any, corners: any, mirror: any, air: Air): Vec4 {
    return Fn(() => {
      const texel = ivec2(screenCoordinate.xy).toConst()
      const first = direct.load(texel).toConst(), stored = ambient.load(texel).toConst(), around = stored.rgb
      const distance = lens.at(texel).toConst()
      const open = float(1).toVar(), sunlit = float(0.6).toVar()
      const solid = distance.greaterThan(FIRST).and(distance.lessThan(FAR * 0.5)).toConst()
      If(this.detailed.greaterThan(0.5).and(solid), () => {
        // The four nearest values of the half-size picture, most from those on the same surface.
        const p = vec2(texel).add(1).mul(0.5).toConst(), base = p.floor().toConst(), f = p.sub(base).toConst()
        const sum = vec2(0).toVar(), total = float(0).toVar()
        for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
          const other = corners.load(within(ivec2(base).add(ivec2(x, y)), lens.size.xy.mul(0.5).ceil())).toConst()
          const share = (x ? f.x : f.x.oneMinus()).mul(y ? f.y : f.y.oneMinus()).add(0.02)
          const weight = share.div(abs(other.z.sub(distance)).div(distance).mul(60).add(0.02)).toConst()
          sum.addAssign(other.xy.mul(weight))
          total.addAssign(weight)
        }
        sum.divAssign(total)
        open.assign(sum.x)
        sunlit.assign(sum.y)
      })
      // Light that bounces inside a corner makes it less dark than one bounce says.
      const albedo = 0.35, a = 2.0404 * albedo - 0.3324, b = -4.7951 * albedo + 0.6417, c = 2.7552 * albedo + 0.6903
      const softened = open.max(open.mul(a).add(b).mul(open).add(c).mul(open))
      const color = first.rgb.add(around.mul(softened)).toVar()
      const strength = glossStrength(stored.a).toConst()
      If(this.mirrored.greaterThan(0.5).and(solid).and(strength.greaterThan(0.01)), () => {
        const p = vec2(texel).mul(0.5).toConst(), base = p.floor().toConst(), f = p.sub(base).toConst(), size = lens.size.xy.mul(0.5).ceil()
        const read = (x: number, y: number) => mirror.load(within(ivec2(base).add(ivec2(x, y)), size)).rgb
        color.assign(color.add(mix(mix(read(0, 0), read(1, 0), f.x), mix(read(0, 1), read(1, 1), f.x), f.y).mul(strength).mul(open)).max(0))
      })
      If(solid, () => {
        const at = vec2(texel).add(0.5).mul(lens.size.zw) as unknown as Vec2
        const position = lens.toWorld.mul(vec4(lens.local(at, distance), 1)).xyz.toConst() as unknown as Vec3
        const clear = air.clear(position).toConst()
        color.assign(color.mul(clear).add(air.veil(position, sunlit).mul(clear.oneMinus())))
      })
      return vec4(vec3(color).max(0).min(4000), first.a)
    })() as unknown as Vec4
  }
  dispose(): void { this.pass.dispose() }
}
