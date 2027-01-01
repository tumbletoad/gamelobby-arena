// Straight pieces of light and fog between two points: tracers, trails, lines. Each end knows when the thing that made it passed there.
import { BufferAttribute, BufferGeometry, DoubleSide, type NodeMaterial } from 'three/webgpu'
import type { Engine } from '../engine.ts'
import { clipOf, nowhere, pixel, viewOf, type Air } from './air.ts'
import { abs, cross, float, Fn, If, mix, positionGeometry, varyingProperty, vec3, vec4, glass, type N } from './nodes.ts'
import { Pool, row } from './pool.ts'
import { random, type Light3 } from './looks.ts'
import type { Sun } from './sun.ts'

/** `heat` glows and fades behind the thing that passed. `line` stands and then breaks up. `fog` hides, takes light and frays. */
export type RibbonKind = 'heat' | 'line' | 'fog'
const kinds: Record<RibbonKind, number> = { heat: 0, line: 1, fog: 2 }

export interface RibbonLook {
  kind: RibbonKind
  /** Seconds after the passage until a point is gone. */
  life: number
  /** Half width in metres at the passage and at the end. */
  width: readonly [number, number]
  /** Colour of the middle and of the sides. */
  core: Light3
  edge: Light3
  /** Part of the width that is core. */
  share?: number
  cover?: number
  /** How fast it fades. */
  fade?: number
}

const ROWS = 6
/** `along` of a line that stays with its source. A trail counts its metres from 0 instead, and its root goes out while the mouth moves on. */
const HELD = 64

export class Ribbons {
  readonly pool: Pool
  private readonly sun: Sun

  constructor(engine: Engine, air: Air, sun: Sun, capacity = 1024) {
    this.sun = sun
    const quad = new BufferGeometry()
    quad.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3))
    quad.setIndex([0, 1, 2, 0, 2, 3])
    this.pool = new Pool(engine.late, 'ribbons', quad, ribbon(air), capacity, ROWS, 20)
  }

  /** A piece from `a`, passed at time `ta`, to `b`, passed at `tb`. `edge` replaces the colour of the sides. Returns its place for `move`. */
  add(look: RibbonLook, ax: number, ay: number, az: number, ta: number, bx: number, by: number, bz: number, tb: number, along = HELD, edge?: Light3, seed = random()): number {
    const index = this.pool.take(Math.max(ta, tb) + look.life), at = index * this.pool.stride, d = this.pool.data
    const side = edge ?? look.edge
    d[at + 8] = look.width[0]; d[at + 9] = look.width[1]; d[at + 10] = look.life; d[at + 11] = kinds[look.kind]
    d[at + 12] = look.core[0]; d[at + 13] = look.core[1]; d[at + 14] = look.core[2]; d[at + 15] = look.share ?? 0.35
    if (look.kind === 'fog') {
      // Fog has no core. How much of the sun reaches its two ends stands there instead. The shadow of a grating is too sharp for so thin a thing: it would stand in bars.
      const a = this.sun.point(ax, ay, az), b = this.sun.point(bx, by, bz)
      d[at + 12] = Math.max(0, a < 0 ? b : a); d[at + 13] = Math.max(0, b < 0 ? a : b)
    }
    d[at + 16] = side[0]; d[at + 17] = side[1]; d[at + 18] = side[2]; d[at + 19] = look.cover ?? 0
    d[at + 22] = seed; d[at + 23] = look.fade ?? 2
    this.put(at, ax, ay, az, ta, bx, by, bz, tb, along)
    return index
  }

  /** Changes the ends of a piece that is still growing. */
  move(index: number, ax: number, ay: number, az: number, ta: number, bx: number, by: number, bz: number, tb: number, along = HELD): void {
    const at = index * this.pool.stride
    this.put(at, ax, ay, az, ta, bx, by, bz, tb, along)
    this.pool.touch(index, Math.max(ta, tb) + this.pool.data[at + 10]!)
  }

  private put(at: number, ax: number, ay: number, az: number, ta: number, bx: number, by: number, bz: number, tb: number, along: number): void {
    const d = this.pool.data
    d[at] = ax; d[at + 1] = ay; d[at + 2] = az; d[at + 3] = ta
    d[at + 4] = bx; d[at + 5] = by; d[at + 6] = bz; d[at + 7] = tb
    d[at + 20] = along; d[at + 21] = along + Math.hypot(bx - ax, by - ay, bz - az)
  }
}

/** Noise along a line. One cell per unit. */
const grain = (x: N): N => x.mul(127.1).sin().mul(43758.5453).fract()
export const wave = (x: N): N => { const i = x.floor(), f = x.fract(); return mix(grain(i), grain(i.add(1)), f.mul(f).mul(f.mul(-2).add(3))) }

function ribbon(air: Air): NodeMaterial {
  const [r0, r1, r2, r3, r4, r5]: N[] = Array.from({ length: ROWS }, (_, i) => row(i))
  const vPlace: N = varyingProperty('vec4', 'ribbonPlace'), vCore: N = varyingProperty('vec4', 'ribbonCore'), vEdge: N = varyingProperty('vec4', 'ribbonEdge')
  const vMore: N = varyingProperty('vec4', 'ribbonMore'), vHaze: N = varyingProperty('vec4', 'ribbonHaze'), vShade: N = varyingProperty('vec4', 'ribbonShade')
  const material = glass('ribbons', DoubleSide)

  material.vertexNode = Fn(() => {
    const clip = vec4(nowhere).toVar()
    const v = positionGeometry.y, u = positionGeometry.x
    const newest = air.now.sub(r0.w.max(r1.w)).toConst()
    If(newest.lessThan(r2.z).and(air.now.greaterThanEqual(r0.w.min(r1.w))), () => {
      const age = air.now.sub(mix(r0.w, r1.w, v)).toConst(), q = age.div(r2.z).toConst(), kind = r2.w
      const p = mix(r0.xyz, r1.xyz, v).toConst()
      const view = viewOf(p).toConst(), own = view.z.negate().toConst()
      const way = viewOf(r1.xyz).sub(viewOf(r0.xyz)).toConst()
      const side = cross(way, view).toConst()
      const eased = q.clamp(0, 1).oneMinus().toConst()
      const width = mix(r2.y, r2.x, eased.mul(eased)).toConst()
      // A thing right in front of the eye stays thin, a thing far away stays visible.
      const near = kind.lessThan(1.5).select(own.max(0.05).mul(0.011), float(1e3))
      // Lines and covered heat have to be read from their far end too. The dark sides of heat need a pixel of their own.
      const held = kind.lessThan(0.5).and(r4.w.greaterThan(0)).toConst(), line = kind.sub(1).abs().lessThan(0.5).or(held).toConst()
      const wide = width.min(near).max(own.mul(pixel).mul(line.select(held.select(float(2.4), float(1.5)), float(0.8)))).toConst()
      const at = view.add(side.div(side.length().max(1e-5)).mul(u.mul(wide))).toConst()
      clip.assign(clipOf(at))
      const place = air.haze(p)
      vPlace.assign(vec4(u, mix(r5.x, r5.y, v), q, own))
      vCore.assign(vec4(r3.xyz, r3.w))
      vShade.assign(vec4(1, 1, 1, age))
      If(kind.greaterThan(1.5), () => { vShade.xyz.assign(air.ambient(p).add(air.sunlight.mul(mix(r3.x, r3.y, v)))) })
      vEdge.assign(r4)
      vMore.assign(vec4(kind, r5.z.mul(97), r5.w, width.min(near).div(wide).max(line.select(float(0.7), float(0))).min(1)))
      vHaze.assign(vec4(place.light, place.clear))
    })
    return clip
  })()

  material.fragmentNode = Fn(() => {
    const across = abs(vPlace.x).toConst(), along = vPlace.y, q = vPlace.z.toConst(), kind = vMore.x
    const alive = q.greaterThanEqual(0).select(q.oneMinus().clamp(0, 1), float(0)).toConst()
    const core = across.div(vCore.w.max(1e-3)).smoothstep(0.55, 1).oneMinus(), halo = across.oneMinus().toConst()
    const rgb = vec3(0).toVar(), cover = float(0).toVar()
    If(kind.lessThan(0.5), () => {
      // Heat: the middle goes out before the sides.
      const hot = alive.pow(vMore.z).toConst()
      rgb.assign(vCore.rgb.mul(core).mul(hot).add(vEdge.rgb.mul(halo.mul(halo)).mul(alive)))
      cover.assign(vEdge.a.mul(halo.smoothstep(0, 0.45)).mul(alive.pow(0.6)))
    }).ElseIf(kind.lessThan(1.5), () => {
      // A line that holds, then falls apart into shorter and shorter dashes.
      const left = q.sub(0.35).div(0.65).clamp(0, 1).toConst()
      const dash = wave(along.mul(7).add(vMore.y)).mul(0.65).add(wave(along.mul(31).add(vMore.y)).mul(0.35))
      const whole = dash.smoothstep(left.mul(1.15).sub(0.1), left.mul(1.15)).toConst()
      const flare = q.mul(9).oneMinus().clamp(0, 1).toConst()
      rgb.assign(vCore.rgb.mul(core).mul(flare.mul(flare).mul(3).add(left.oneMinus())).add(vEdge.rgb.mul(halo.mul(halo)).mul(flare.add(left.oneMinus().mul(0.6)))).mul(whole))
      cover.assign(vEdge.a.mul(halo.smoothstep(0, 0.4)).mul(whole).mul(left.oneMinus()))
    }).Else(() => {
      const s = along.mul(3).add(vMore.y)
      const torn = wave(s).mul(0.5).add(wave(s.mul(2.7).add(vPlace.x.mul(1.7))).mul(0.3)).add(wave(s.mul(6.1).sub(vPlace.x.mul(2.3))).mul(0.2)).toConst()
      const body = halo.smoothstep(0, 0.9).mul(torn.add(alive.mul(1.1)).sub(0.7).mul(0.95).clamp(0, 1)).toConst()
      cover.assign(body.mul(vEdge.a).mul(alive.smoothstep(0, 0.35)))
      rgb.assign(vEdge.rgb.mul(vShade.rgb).mul(cover))
    })
    const shown = air.before(vPlace.w, mix(float(0.02), float(0.2), kind.greaterThan(1.5).select(float(1), float(0)))).mul(vMore.w).mul(vPlace.w.smoothstep(0.1, 0.5))
      // The root of a trail goes out first, at twenty metres per second.
      .mul(along.div(vShade.w.mul(20).max(0.01)).smoothstep(0.2, 1)).toConst()
    cover.mulAssign(shown)
    return vec4(rgb.mul(shown).mul(vHaze.w).add(vHaze.rgb.mul(vHaze.w.oneMinus()).mul(cover)), cover)
  })()
  return material
}
