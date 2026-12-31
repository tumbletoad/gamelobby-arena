// Ambient occlusion and sun shafts at half size, in one texture: open part, sunlit part of the air, distance.
// The occlusion follows Jimenez et al., "Practical Real-Time Strategies for Accurate Indirect Occlusion".
import { HalfFloatType, NearestFilter, RenderTarget, type Texture, type WebGPURenderer } from 'three/webgpu'
import { abs, float, Fn, If, int, ivec2, Loop, max, mix, screenCoordinate, texture, uniform, vec2, vec3, vec4 } from 'three/tsl'
import type { SunShadow } from '../light/shadow.ts'
import { within, type Scalar, type Vec2, type Vec3, type Vec4 } from '../tsl.ts'
import { FAR, FIRST, type Lens } from './lens.ts'
import { Pass } from './pass.ts'

const TURNS = [60, 300, 180, 240, 120, 0], SHIFTS = [0, 0.5, 0.25, 0.75]

export class Corners {
  private readonly raw = target('Corners raw')
  private readonly smooth = target('Corners')
  private readonly directions = uniform(2, 'int')
  private readonly steps = uniform(4, 'int')
  private readonly shaftSteps = uniform(0, 'int')
  private readonly radius = uniform(0.75)
  private readonly turn = uniform(0)
  private readonly shift = uniform(0)
  private readonly find: Pass
  private readonly blur: Pass

  constructor(lens: Lens, normals: Texture, shadow: SunShadow) {
    this.find = new Pass('Corners', this.search(lens, texture(normals), shadow))
    this.blur = new Pass('Corners blur', this.average(texture(this.raw.texture), lens))
  }
  get texture(): Texture { return this.smooth.texture }

  set([directions, steps]: readonly [number, number], shafts: number): void {
    this.directions.value = directions
    this.steps.value = steps
    this.shaftSteps.value = shafts
  }
  resize(width: number, height: number): void {
    for (const map of [this.raw, this.smooth]) map.setSize(Math.ceil(width / 2), Math.ceil(height / 2))
  }
  draw(renderer: WebGPURenderer, frame: number): void {
    this.turn.value = TURNS[frame % 6]! / 360
    this.shift.value = SHIFTS[(frame >> 2) % 4]!
    this.find.draw(renderer, this.raw)
    this.blur.draw(renderer, this.smooth)
  }

  private search(lens: Lens, normals: any, shadow: SunShadow): Vec4 {
    return Fn(() => {
      const spot = screenCoordinate.xy.floor().toConst(), texel = ivec2(spot.mul(2)).toConst()
      const at = vec2(texel).add(0.5).mul(lens.size.zw).toConst() as unknown as Vec2
      const distance = lens.at(texel).toConst()
      const open = float(1).toVar(), sunlit = float(1).toVar()
      If(distance.greaterThan(FIRST).and(distance.lessThan(FAR * 0.5)), () => {
        // Sixteen patterns in a square of four by four. The blur below takes in exactly one square.
        const x = int(spot.x).bitAnd(int(3)), y = int(spot.y).bitAnd(int(3))
        const noise = float(x.add(y).bitAnd(int(3)).mul(4).add(x)).div(16).toConst()
        const offset = float(y.sub(x).bitAnd(int(3))).div(4).add(this.shift).fract().toConst()
        const p = lens.local(at, distance).toConst(), v = p.normalize().negate().toConst()

        If(this.directions.greaterThan(0), () => {
          const packed = normals.load(texel).xy.toConst()
          const n = vec3(packed, packed.dot(packed).oneMinus().max(0.0001).sqrt()).normalize().toConst() as unknown as Vec3
          // The radius on the screen, in pixels.
          const reach = this.radius.div(distance).mul(lens.size.y).div(lens.tan.y.mul(2)).min(lens.size.y.mul(0.16)).toConst()
          const sum = float(0).toVar()
          Loop({ start: int(0), end: this.directions, type: 'int', condition: '<', name: 'i' } as any, ({ i }: any) => {
            const angle = float(i).add(noise).div(float(this.directions)).add(this.turn).mul(Math.PI).toConst()
            const way = vec2(angle.cos(), angle.sin()).toConst()
            const flat = vec3(way, 0), ortho = flat.sub(v.mul(flat.dot(v))).toConst()
            const axis = ortho.cross(v).normalize().toConst()
            const projected = n.sub(axis.mul(n.dot(axis))).toConst(), length = projected.length().max(1e-4).toConst()
            const cosine = projected.dot(v).div(length).clamp(0, 1).toConst()
            const lean = ortho.dot(projected).greaterThanEqual(0).select(float(1), float(-1)).mul(cosine.acos()).toConst()
            const lowA = lean.add(Math.PI / 2).cos().toConst(), lowB = lean.sub(Math.PI / 2).cos().toConst()
            const horizonA = lowA.toVar(), horizonB = lowB.toVar()
            Loop({ start: int(0), end: this.steps, type: 'int', condition: '<', name: 'j' } as any, ({ j }: any) => {
              const part = float(j).add(offset).div(float(this.steps)).toConst()
              const step = way.mul(vec2(1, -1)).mul(part.mul(part).mul(reach).add(1.4)).round().toConst()
              const look = (side: 1 | -1, low: Scalar) => {
                const other = texel.add(ivec2(step.mul(side))).toConst()
                const q = lens.local(vec2(other).add(0.5).mul(lens.size.zw) as unknown as Vec2, lens.at(other)).sub(p).toConst()
                const far = q.length().max(1e-4).toConst()
                return mix(low, q.div(far).dot(v), this.radius.sub(far).div(this.radius.mul(0.6)).clamp(0, 1)) as Scalar
              }
              horizonA.assign(max(horizonA, look(1, lowA)))
              horizonB.assign(max(horizonB, look(-1, lowB)))
            })
            const a = horizonA.clamp(-1, 1).acos().toConst(), b = horizonB.clamp(-1, 1).acos().negate().toConst()
            const sine = lean.sin().toConst()
            const arc = (h: Scalar) => cosine.add(h.mul(2).mul(sine)).sub(h.mul(2).sub(lean).cos()).div(4)
            sum.addAssign(length.mul(arc(a).add(arc(b))))
          })
          open.assign(sum.div(float(this.directions)).clamp(0, 1))
        })

        If(this.shaftSteps.greaterThan(0), () => {
          const start = lens.toWorld.mul(vec4(0, 0, 0, 1)).xyz.toConst(), along = lens.toWorld.mul(vec4(p, 0)).xyz.toConst()
          const sum = float(0).toVar(), shake = noise.add(this.turn).add(0.03).fract().toConst()
          Loop({ start: int(0), end: this.shaftSteps, type: 'int', condition: '<', name: 'k' } as any, ({ k }: any) => {
            sum.addAssign(shadow.free(start.add(along.mul(float(k).add(shake).div(float(this.shaftSteps))))))
          })
          sunlit.assign(sum.div(float(this.shaftSteps)))
        }).Else(() => { sunlit.assign(0.6) })
      })
      return vec4(open, sunlit, distance, 1)
    })() as unknown as Vec4
  }

  // Four by four, so every pattern counts once. Neighbours on another surface do not count.
  private average(source: any, lens: Lens): Vec4 {
    return Fn(() => {
      // As large as `resize` makes it.
      const size = lens.size.xy.mul(0.5).ceil().toConst() as unknown as Vec2
      const spot = ivec2(screenCoordinate.xy).toConst()
      const centre = source.load(spot).toConst()
      const sum = vec2(0).toVar(), total = float(0).toVar()
      for (let y = -2; y < 2; y++) for (let x = -2; x < 2; x++) {
        const other = source.load(within(spot.add(ivec2(x, y)), size)).toConst()
        const weight = abs(other.z.sub(centre.z)).div(centre.z.mul(0.035)).negate().exp().mul(other.w).toConst()
        sum.addAssign(other.xy.mul(weight))
        total.addAssign(weight)
      }
      return vec4(sum.div(total.max(1e-3)), centre.z, 1)
    })() as unknown as Vec4
  }

  dispose(): void { for (const part of [this.raw, this.smooth, this.find, this.blur]) part.dispose() }
}
function target(name: string): RenderTarget {
  const map = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter })
  map.texture.name = name
  return map
}
