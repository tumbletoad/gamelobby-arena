// Rivets that stay in a wall. They arrive white hot and cool to dark steel within two seconds.
import { CylinderGeometry, FrontSide, type NodeMaterial } from 'three/webgpu'
import type { Engine } from '../engine.ts'
import { clipOf, nowhere, viewOf, type Air } from './air.ts'
import { abs, attribute, cross, Fn, If, mix, positionGeometry, varyingProperty, vec3, vec4, glass, type N } from './nodes.ts'
import { Pool, row } from './pool.ts'

const ROWS = 3

export class Pins {
  readonly pool: Pool
  private readonly now: { value: number }

  constructor(engine: Engine, air: Air, capacity = 160) {
    this.now = air.now
    // Stands on its foot and points out of the wall along +Y.
    const shape = new CylinderGeometry(1, 0.8, 1, 7).toNonIndexed().translate(0, 0.5, 0)
    this.pool = new Pool(engine.late, 'pins', shape, pin(air), capacity, ROWS, 8)
  }

  /** Leans out of the surface along `d`. `size` is the radius in metres. */
  add(x: number, y: number, z: number, dx: number, dy: number, dz: number, size: number, long: number, life: number): void {
    const at = this.pool.take(this.now.value + life) * this.pool.stride, d = this.pool.data
    d[at] = x; d[at + 1] = y; d[at + 2] = z; d[at + 3] = this.now.value
    d[at + 4] = dx; d[at + 5] = dy; d[at + 6] = dz; d[at + 7] = life
    d[at + 8] = size; d[at + 9] = long; d[at + 10] = 0; d[at + 11] = 0
  }
}

function pin(air: Air): NodeMaterial {
  const [r0, r1, r2]: N[] = Array.from({ length: ROWS }, (_, i) => row(i))
  const vColor: N = varyingProperty('vec4', 'pinColor'), vSun: N = varyingProperty('vec3', 'pinSun'), vWorld: N = varyingProperty('vec3', 'pinWorld')
  const material = glass('pins', FrontSide)
  material.vertexNode = Fn(() => {
    const clip = vec4(nowhere).toVar()
    const age = air.now.sub(r0.w).toConst(), t = age.div(r1.w).toConst()
    If(t.greaterThanEqual(0).and(t.lessThan(1)), () => {
      const up = r1.xyz, right = cross(abs(up.y).lessThan(0.9).select(vec3(0, 1, 0), vec3(1, 0, 0)), up).normalize().toConst(), ahead = cross(right, up).toConst()
      const turned = (v: N): N => right.mul(v.x).add(up.mul(v.y)).add(ahead.mul(v.z))
      const shrink = t.smoothstep(0.92, 1).oneMinus()
      const p = r0.xyz.add(turned(positionGeometry.mul(vec3(r2.x, r2.y, r2.x)).mul(shrink))).toConst(), n = turned(attribute('normal', 'vec3')).toConst()
      const view = viewOf(p).toConst(), place = air.haze(r0.xyz)
      clip.assign(clipOf(view))
      const at = r0.xyz.add(up.mul(0.12)).toConst()
      const steel = vec3(0.2, 0.19, 0.18), lit = steel.mul(air.ambient(at)).mul(n.y.mul(0.35).add(0.85))
      // The end in the wall gives its heat away first.
      const warm = age.mul(-2.1).sub(positionGeometry.y.oneMinus().mul(0.5)).exp().toConst()
      const glow = vec3(1, warm.mul(0.62).add(0.1), warm.mul(warm).mul(0.42)).mul(warm.mul(warm)).mul(16)
      vColor.assign(vec4(mix(place.light, lit.add(glow), place.clear), view.z.negate()))
      vSun.assign(steel.mul(air.sunlight).mul(1.33).mul(n.dot(air.light.direction).max(0)).mul(place.clear))
      vWorld.assign(at)
    })
    return clip
  })()
  material.fragmentNode = Fn(() => {
    const shown = air.before(vColor.w, 0.006).toConst()
    return vec4(vColor.rgb.add(vSun.mul(air.sunny(vWorld))).mul(shown), shown)
  })()
  return material
}
