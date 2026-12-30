// Living arcs. A bolt runs from one point to another, never twice the same way, and may grow side arms.
import { BufferAttribute, BufferGeometry, DoubleSide, type NodeMaterial } from 'three/webgpu'
import type { Engine } from '../engine.ts'
import { clipOf, nowhere, pixel, viewOf, type Air } from './air.ts'
import { abs, cos, cross, float, Fn, fract, If, mix, positionGeometry, sin, varyingProperty, vec2, vec3, vec4, glass, type N } from './nodes.ts'
import { Pool, row } from './pool.ts'
import type { Light3 } from './looks.ts'

const ROWS = 5, PIECES = 40

export interface BoltLook {
  /** Half width in metres. */
  width: number
  /** How far it strays from the straight way, in metres. */
  stray: number
  /** New shapes per second. */
  rate: number
  core: Light3
  edge: Light3
}

export class Bolts {
  readonly pool: Pool
  private readonly calm: { readonly quiet: boolean }

  constructor(engine: Engine, air: Air, calm: { readonly quiet: boolean }, capacity = 160) {
    this.calm = calm
    const strip = new BufferGeometry(), points: number[] = [], index: number[] = []
    for (let i = 0; i <= PIECES; i++) {
      points.push(-1, i / PIECES, 0, 1, i / PIECES, 0)
      if (i < PIECES) index.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2)
    }
    strip.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
    strip.setIndex(index)
    this.pool = new Pool(engine.late, 'bolts', strip, bolt(air), capacity, ROWS, 25)
  }

  /** Shows a bolt until `until`. An arm leaves the bolt with the same seed at `from` (0 to 1) and is `arm` metres long. */
  add(look: BoltLook, ax: number, ay: number, az: number, bx: number, by: number, bz: number, seed: number, until: number, from = 0, arm = 0, turn = 0, strength = 1): void {
    const at = this.pool.take(until) * this.pool.stride, d = this.pool.data
    d[at] = ax; d[at + 1] = ay; d[at + 2] = az; d[at + 3] = seed
    d[at + 4] = bx; d[at + 5] = by; d[at + 6] = bz; d[at + 7] = until
    // For a calm picture a bolt changes its shape slowly instead of trembling.
    d[at + 8] = look.width; d[at + 9] = look.stray; d[at + 10] = this.calm.quiet ? look.rate * 0.2 : look.rate; d[at + 11] = strength
    d[at + 12] = from; d[at + 13] = arm; d[at + 14] = turn; d[at + 15] = 0
    d[at + 16] = look.edge[0]; d[at + 17] = look.edge[1]; d[at + 18] = look.edge[2]; d[at + 19] = look.core[1]
  }
}

const grain = (whole: N): N => { const x = whole.mod(199); return fract(vec2(x, x.add(17.7)).mul(vec2(0.1031, 0.11369)).mul(x.add(33.33))).mul(2).sub(1) }
/** A broken line through random points, one per unit. The key is a whole number, so that both ends of a piece agree on it. */
const zigzag = (x: N, key: N): N => { const i = x.floor(); return mix(grain(i.add(key)), grain(i.add(key).add(1)), x.fract()) }

function bolt(air: Air): NodeMaterial {
  const [r0, r1, r2, r3, r4]: N[] = Array.from({ length: ROWS }, (_, i) => row(i))
  const vPlace: N = varyingProperty('vec4', 'boltPlace'), vEdge: N = varyingProperty('vec4', 'boltEdge')
  const material = glass('bolts', DoubleSide)

  /** The way of a bolt in the plane across it, at `s` metres of `size`. */
  const stray = (s: N, size: N, seed: N, amount: N, rate: N): N => {
    const beat = air.now.mul(rate).floor(), key = seed.mul(913).floor().add(beat.mul(57)).toConst()
    const slow = zigzag(s.mul(0.55).add(air.now.mul(1.7)), seed.mul(311).floor())
    // Long bolts have wider teeth, because there are only so many pieces.
    const teeth = float(PIECES * 0.4).div(size).min(5).toConst()
    const middle = zigzag(s.mul(1.9), key), fine = zigzag(s.mul(teeth), key.add(401))
    const ends = s.mul(0.7).min(size.sub(s).mul(2.2)).clamp(0, 1)
    return slow.mul(0.5).add(middle.mul(0.8)).add(fine.mul(0.42)).mul(amount).mul(ends)
  }

  material.vertexNode = Fn(() => {
    const clip = vec4(nowhere).toVar()
    If(air.now.lessThan(r1.w), () => {
      const way = r1.xyz.sub(r0.xyz).toConst(), size = way.length().max(0.01).toConst(), ahead = way.div(size).toConst()
      const x = cross(ahead, abs(ahead.y).lessThan(0.9).select(vec3(0, 1, 0), vec3(1, 0, 0))).normalize().toConst(), y = cross(x, ahead).toConst()
      const arm = r3.y.greaterThan(0).toConst()
      const point = (v: N): N => {
        const s = arm.select(r3.x.mul(size), v.mul(size))
        const off = stray(s, size, r0.w, r2.y, r2.z)
        const base = r0.xyz.add(ahead.mul(s)).add(x.mul(off.x)).add(y.mul(off.y))
        // An arm leaves at a flat angle and dies in the air.
        const reach = v.mul(r3.y)
        const own = zigzag(reach.mul(4.3), r0.w.mul(777).add(r3.x.mul(1931)).floor().add(air.now.mul(r2.z).floor().mul(31))).mul(reach.min(0.5).mul(0.42))
        const lean = ahead.mul(0.8).add(x.mul(cos(r3.z).mul(0.6))).add(y.mul(sin(r3.z).mul(0.6)))
        return arm.select(base.add(lean.mul(reach)).add(x.mul(own.x)).add(y.mul(own.y)), base)
      }
      const v = positionGeometry.y, step = 1 / PIECES
      const p = point(v).toConst(), next = point(v.add(step)).toConst(), last = point(v.sub(step).max(0)).toConst()
      const view = viewOf(p).toConst(), own = view.z.negate().toConst()
      const side = cross(viewOf(next).sub(viewOf(last)), view).toConst()
      const thin = arm.select(v.oneMinus().mul(0.75), float(1)).toConst()
      const width = r2.x.mul(thin).min(own.max(0.05).mul(0.016)).toConst(), wide = width.max(own.mul(pixel).mul(1.1)).toConst()
      clip.assign(clipOf(view.add(side.div(side.length().max(1e-5)).mul(positionGeometry.x.mul(wide)))))
      vPlace.assign(vec4(positionGeometry.x, v, own, width.div(wide).min(1).sqrt().mul(r2.w).mul(air.haze(p).clear)))
      vEdge.assign(vec4(r4.xyz, r4.w.mul(thin)))
    })
    return clip
  })()

  material.fragmentNode = Fn(() => {
    const across = abs(vPlace.x).toConst(), halo = across.oneMinus().toConst()
    const core = across.smoothstep(0.1, 0.3).oneMinus()
    const shown = air.before(vPlace.z, 0.05).mul(vPlace.w).mul(vPlace.z.smoothstep(0.1, 0.4))
    return vec4(vec3(1, 0.97, 1).mul(vEdge.w).mul(core).add(vEdge.rgb.mul(halo.pow(2.6))).mul(shown), 0)
  })()
  return material
}
