// Flat round things in a plane: ripples on water, collars of pressed air, the gauge of an item that is on its way back.
import { BufferAttribute, BufferGeometry, DoubleSide, type NodeMaterial } from 'three/webgpu'
import type { Engine } from '../engine.ts'
import { clipOf, nowhere, pixel, viewOf, type Air } from './air.ts'
import { abs, cross, float, Fn, If, mix, positionGeometry, varyingProperty, vec3, vec4, glass, type N } from './nodes.ts'
import { Pool, row } from './pool.ts'
import type { Light3 } from './looks.ts'

/** `air` is one collar that runs outwards. `ripple` is a train of waves on water. `gauge` fills up clockwise until its time is over. */
export type RingKind = 'air' | 'ripple' | 'gauge'
const kinds: Record<RingKind, number> = { air: 0, ripple: 1, gauge: 2 }
const ROWS = 4

export class Rings {
  readonly pool: Pool
  private readonly now: { value: number }

  constructor(engine: Engine, air: Air, capacity = 160) {
    this.now = air.now
    const quad = new BufferGeometry()
    quad.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    quad.setIndex([0, 1, 2, 0, 2, 3])
    this.pool = new Pool(engine.late, 'rings', quad, ring(air), capacity, ROWS, 15)
  }

  /** A ring around `n` that grows from `from` to `to` metres. `line` is its width in metres. `cover` hides what is behind. */
  add(kind: RingKind, x: number, y: number, z: number, nx: number, ny: number, nz: number, from: number, to: number, life: number, line: number, color: Light3, cover = 0, after = 0): number {
    const birth = this.now.value + after
    const index = this.pool.take(birth + life), at = index * this.pool.stride, d = this.pool.data
    d[at] = x; d[at + 1] = y; d[at + 2] = z; d[at + 3] = birth
    const size = Math.hypot(nx, ny, nz) || 1
    d[at + 4] = nx / size; d[at + 5] = ny / size; d[at + 6] = nz / size; d[at + 7] = life
    d[at + 8] = from; d[at + 9] = to; d[at + 10] = line; d[at + 11] = kinds[kind]
    d[at + 12] = color[0]; d[at + 13] = color[1]; d[at + 14] = color[2]; d[at + 15] = cover
    return index
  }
}

const grain = (x: N): N => x.mul(127.1).sin().mul(43758.5453).fract()
/** Soft noise around a circle that is cut into `count` parts, without a seam. */
const around = (x: N, count: number, key: N): N => {
  const i = x.floor(), f = x.fract()
  return mix(grain(i.mod(count).add(key)), grain(i.add(1).mod(count).add(key)), f.mul(f).mul(f.mul(-2).add(3)))
}

function ring(air: Air): NodeMaterial {
  const [r0, r1, r2, r3]: N[] = Array.from({ length: ROWS }, (_, i) => row(i))
  const vPlace: N = varyingProperty('vec4', 'ringPlace'), vColor: N = varyingProperty('vec4', 'ringColor'), vMore: N = varyingProperty('vec4', 'ringMore'), vHaze: N = varyingProperty('vec4', 'ringHaze'), vShade: N = varyingProperty('vec3', 'ringShade'), vWorld: N = varyingProperty('vec3', 'ringWorld')
  const material = glass('rings', DoubleSide)

  material.vertexNode = Fn(() => {
    const clip = vec4(nowhere).toVar()
    const age = air.now.sub(r0.w).toConst(), t = age.div(r1.w).toConst()
    If(t.greaterThanEqual(0).and(t.lessThan(1)), () => {
      const g = t.oneMinus().toConst()
      const radius = mix(r2.y, r2.x, g.mul(g).mul(g)).toConst()
      const n = r1.xyz
      const right = cross(abs(n.y).lessThan(0.9).select(vec3(0, 1, 0), vec3(0, 0, -1)), n).normalize().toConst(), up = cross(n, right).toConst()
      // Up close a collar stays a line. It never becomes a band across the picture.
      const near = viewOf(r0.xyz).z.negate().max(0.05).toConst()
      const line = r2.w.equal(1).select(r2.z, r2.z.min(near.mul(0.012))).toConst()
      const reach = radius.mul(1.09).add(line.max(near.mul(pixel)).mul(2.5)).toConst()
      const p = r0.xyz.add(right.mul(positionGeometry.x.mul(reach))).add(up.mul(positionGeometry.y.mul(reach))).toConst()
      const view = viewOf(p).toConst(), own = view.z.negate().toConst(), place = air.haze(p)
      clip.assign(clipOf(view))
      vPlace.assign(vec4(positionGeometry.xy.mul(reach), own, t))
      vColor.assign(r3)
      vShade.assign(air.ambient(p))
      vWorld.assign(p)
      // A collar around the eye would only hide the fight.
      const whole = r2.w.equal(1).select(float(1), near.div(radius.max(0.05)).smoothstep(0.7, 1.9).mul(r2.w.equal(0).select(near.smoothstep(0.5, 1.6), float(1))))
      // The whole part of the last number tells rings apart, the rest is how much of its width is shown.
      const wide = line.max(own.mul(pixel)).toConst()
      vMore.assign(vec4(radius, wide, r2.w, r0.w.mul(61).fract().mul(40).floor().add(line.div(wide).min(1).mul(whole).mul(0.98).add(0.01))))
      vHaze.assign(vec4(place.light, place.clear))
    })
    return clip
  })()

  material.fragmentNode = Fn(() => {
    const far = vPlace.xy.length().toConst(), t = vPlace.w, left = t.oneMinus().toConst(), radius = vMore.x, line = vMore.y, kind = vMore.z
    const strength = float(0).toVar(), dark = float(0).toVar(), light = vec3(1).toVar()
    If(kind.lessThan(0.5), () => {
      // Pressed air is never even. The collar is thick here and thin there, and tears where it is thin.
      const turn = vPlace.x.atan(vPlace.y).mul(1.2732).add(4).toConst(), key = vMore.w.floor()
      const lump = around(turn, 8, key).mul(0.6).add(around(turn.mul(3), 24, key.add(7)).mul(0.4)).toConst()
      const off = far.sub(radius.mul(lump.sub(0.5).mul(t).mul(0.16).add(1))).div(line.mul(lump.mul(0.9).add(0.45))).toConst()
      strength.assign(off.mul(off).negate().exp().mul(left).mul(lump.smoothstep(t.mul(1.25).sub(0.45), t.mul(1.25).sub(0.05))))
    }).ElseIf(kind.lessThan(1.5), () => {
      const behind = radius.sub(far).div(line).toConst()
      // A slope that faces the sky is light, the one behind it is dark. Broken up, because no water is still.
      const swell = behind.mul(3.14159).cos().toConst(), turn = vPlace.x.atan(vPlace.y).mul(1.9099).add(6).toConst()
      const calm = around(turn, 12, vMore.w.floor()).mul(0.9).add(0.35)
      const reach = behind.greaterThan(-0.5).select(float(1), float(0)).mul(behind.div(-2.6).exp().min(1)).mul(left).mul(far.div(radius.max(0.01)).smoothstep(0.02, 0.4)).mul(calm).toConst()
      light.assign(vShade.add(air.sunlight.mul(air.sunny(vWorld))))
      strength.assign(swell.max(0).pow(3).mul(reach))
      dark.assign(swell.negate().max(0).pow(2).mul(reach).mul(0.3))
    }).Else(() => {
      // Clockwise from the far side. What is still missing stays as a faint track.
      const turn = vPlace.x.atan(vPlace.y).div(6.28318).add(1).fract().toConst()
      const band = abs(far.sub(radius)).div(line).smoothstep(0.7, 1).oneMinus().toConst()
      const tip = turn.sub(t).abs().mul(-60).exp()
      const soon = t.smoothstep(0.93, 1)
      strength.assign(band.mul(turn.lessThan(t).select(float(0.55).add(tip.mul(1.2)).add(soon), float(0.1))))
    })
    const seen = air.before(vPlace.z, 0.02).mul(vMore.w.fract()).mul(vPlace.z.smoothstep(0.1, 0.4)).toConst(), shown = strength.mul(seen).toConst()
    const cover = shown.mul(vColor.a).add(dark.mul(seen)).clamp(0, 1).toConst()
    return vec4(vColor.rgb.mul(light).mul(shown).mul(vHaze.w).add(vHaze.rgb.mul(vHaze.w.oneMinus()).mul(cover)), cover)
  })()
  return material
}
