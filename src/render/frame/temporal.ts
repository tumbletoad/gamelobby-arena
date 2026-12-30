// Smooths edges and surfaces over time. Every frame looks through a slightly different part of each pixel.
// The past follows the movement of what it shows, and is cut back to what the present picture can explain.
// It also fills a larger picture from a smaller one. After Karis, "High Quality Temporal Supersampling", and Jimenez, "Filmic SMAA".
import { HalfFloatType, LinearFilter, RenderTarget, Vector4, type Texture, type WebGPURenderer } from 'three/webgpu'
import { float, Fn, If, ivec2, mix, screenCoordinate, texture, uniform, vec2, vec3, vec4 } from 'three/tsl'
import { shared, within, type Scalar, type Vec2, type Vec3, type Vec4 } from '../tsl.ts'
import type { Lens } from './lens.ts'
import { Pass } from './pass.ts'

export class Temporal {
  private readonly history = [target('History A'), target('History B')]
  private readonly passes: Pass[]
  private readonly size = shared(new Vector4(1, 1, 1, 1))
  /** 0 after a jump, when the past shows another place. */
  private readonly keep = uniform(0)
  private turn = 0

  constructor(lens: Lens, picture: Texture, movement: Texture) {
    this.passes = [1, 0].map(past => new Pass('Temporal', this.blend(lens, texture(picture), texture(movement), texture(this.history[past]!.texture))))
  }
  resize(width: number, height: number): void {
    for (const map of this.history) map.setSize(width, height)
    this.size.value.set(width, height, 1 / width, 1 / height)
    this.keep.value = 0
  }
  forget(): void { this.keep.value = 0 }

  draw(renderer: WebGPURenderer): RenderTarget {
    this.turn ^= 1
    const target = this.history[this.turn]!
    this.passes[this.turn]!.draw(renderer, target)
    this.keep.value = 1
    return target
  }

  private blend(lens: Lens, picture: any, movement: any, history: any): Vec4 {
    return Fn(() => {
      const at = screenCoordinate.xy.mul(this.size.zw).toConst() as unknown as Vec2
      // Where this pixel lies in the shifted picture, and how far the nearest sample is from it.
      const p = at.mul(lens.size.xy).add(lens.jitter).toConst(), centre = p.floor().toConst(), off = centre.add(0.5).sub(p).toConst()
      const sum = vec3(0).toVar(), total = float(0).toVar(), mean = vec3(0).toVar(), square = vec3(0).toVar()
      const low = vec3(1e4).toVar(), high = vec3(-1e4).toVar(), nearest = float(1e6).toVar(), from = vec2(0).toVar(), urgent = float(0).toVar()
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const texel = within(ivec2(centre).add(ivec2(x, y)), lens.size.xy).toConst()
        const sample = picture.load(texel).toConst(), color = pack(sample.rgb).toConst()
        const way = off.add(vec2(x, y)), weight = way.dot(way).mul(-2.29).exp().toConst()
        sum.addAssign(color.mul(weight))
        total.addAssign(weight)
        mean.addAssign(color)
        square.addAssign(color.mul(color))
        low.assign(low.min(color))
        high.assign(high.max(color))
        urgent.assign(urgent.max(sample.a))
        const distance = lens.at(texel).toConst()
        If(distance.lessThan(nearest), () => { nearest.assign(distance); from.assign(vec2(texel)) })
      }
      const present = sum.div(total).toConst()
      mean.divAssign(9)
      const travel = movement.load(ivec2(from)).zw.toConst()
      const before = at.sub(travel).toConst()
      const inside = before.x.greaterThan(0).and(before.y.greaterThan(0)).and(before.x.lessThan(1)).and(before.y.lessThan(1))
      const speed = travel.mul(this.size.xy).length().toConst()

      const past = this.sharp(history, before).toConst()
      const color = pack(past.rgb.max(0)).toVar()
      // A tight box while things move, a wider one at rest, so thin lines stay.
      const spread = square.div(9).sub(mean.mul(mean)).max(0).sqrt().mul(mix(float(1.35), float(1), speed.div(4).min(1))).toConst()
      const lower = mean.sub(spread).max(low).toConst(), upper = mean.add(spread).min(high).toConst()
      const middle = lower.add(upper).mul(0.5).toConst(), half = upper.sub(lower).mul(0.5).add(1e-4).toConst()
      const away = color.sub(middle).toConst(), unit = away.div(half).abs(), most = unit.x.max(unit.y).max(unit.z).toConst()
      color.assign(most.greaterThan(1).select(middle.add(away.div(most)), color))

      // Counts what a pixel has seen. New places settle in a few frames, old ones change slowly.
      const confidence = off.dot(off).mul(-2.29).exp().toConst()
      const limit = mix(float(18), float(7), speed.div(24).min(1)).mul(urgent.mul(-0.75).add(1))
      const seen = inside.select(past.a, float(0)).mul(this.keep).min(limit).toConst()
      const share = confidence.div(seen.add(confidence)).toConst()
      return vec4(unpack(mix(color, present, share)).max(0), seen.add(confidence))
    })() as unknown as Vec4
  }

  // A bicubic lookup from five filtered reads, so the past does not blur as it moves.
  private sharp(history: any, at: Vec2): Vec4 {
    const p = at.mul(this.size.xy).toConst(), centre = p.sub(0.5).floor().add(0.5).toConst(), f = p.sub(centre).toConst()
    const f2 = f.mul(f).toConst(), f3 = f2.mul(f).toConst()
    const w0 = f2.sub(f3.add(f).mul(0.5)).toConst(), w1 = f3.mul(1.5).sub(f2.mul(2.5)).add(1).toConst(), w3 = f3.sub(f2).mul(0.5).toConst()
    const w2 = w0.add(w1).add(w3).oneMinus().toConst(), w12 = w1.add(w2).toConst()
    const near = centre.sub(1).mul(this.size.zw).toConst(), middle = centre.add(w2.div(w12)).mul(this.size.zw).toConst(), far = centre.add(2).mul(this.size.zw).toConst()
    const read = (x: Scalar, y: Scalar) => history.sample(vec2(x, y)).level(float(0))
    const parts: [Vec4, Scalar][] = [
      [read(middle.x, near.y), w12.x.mul(w0.y)], [read(near.x, middle.y), w0.x.mul(w12.y)], [read(middle.x, middle.y), w12.x.mul(w12.y)],
      [read(far.x, middle.y), w3.x.mul(w12.y)], [read(middle.x, far.y), w12.x.mul(w3.y)]
    ]
    let sum: Vec4 = vec4(0), total: Scalar = float(0)
    for (const [color, weight] of parts) { sum = sum.add(color.mul(weight)); total = total.add(weight) }
    return sum.div(total)
  }
  dispose(): void { for (const part of [...this.history, ...this.passes]) part.dispose() }
}

// Brightness and two colour differences, with bright light pressed together. Single bright samples count less that way.
const pack = (color: Vec3): Vec3 => {
  const y = color.dot(vec3(0.25, 0.5, 0.25)).toConst()
  return vec3(y, color.dot(vec3(0.5, 0, -0.5)), color.dot(vec3(-0.25, 0.5, -0.25))).div(y.add(1))
}
const unpack = (packed: Vec3): Vec3 => {
  const color = packed.div(packed.x.oneMinus().max(1e-4)).toConst()
  return vec3(color.x.add(color.y).sub(color.z), color.x.add(color.z), color.x.sub(color.y).sub(color.z))
}
function target(name: string): RenderTarget {
  const map = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
  map.texture.name = name
  return map
}
