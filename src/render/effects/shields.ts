// The skin of pressed air around a runner. It is only seen where something hits it, when it returns and right after a spawn.
import { BufferAttribute, BufferGeometry, FrontSide, type NodeMaterial } from 'three/webgpu'
import type { Engine } from '../engine.ts'
import { clipOf, viewOf, type Air } from './air.ts'
import { abs, attribute, cameraPosition, exp, float, Fn, If, mix, normalize, positionGeometry, varyingProperty, vec3, vec4, glass, type N } from './nodes.ts'
import { Pool, row } from './pool.ts'
import type { Light3 } from './looks.ts'

const ROWS = 7, HITS = 3
/** Seconds a hit can be seen. */
const HIT = 0.42
/** Seconds the band takes from the soles to the top. */
const BAND = 0.7

export class Shields {
  readonly pool: Pool
  private readonly slots: { used: number; next: number; strength: number }[]
  private readonly now: { value: number }

  constructor(engine: Engine, air: Air, colors: readonly Light3[]) {
    this.now = air.now
    this.pool = new Pool(engine.late, 'shields', skin(), shield(air), colors.length, ROWS, 18)
    this.slots = colors.map((color, slot) => {
      const at = slot * this.pool.stride, d = this.pool.data
      for (let i = 0; i < HITS; i++) d[at + 4 + i * 4 + 3] = -1e3
      d[at + 16] = color[0]; d[at + 17] = color[1]; d[at + 18] = color[2]; d[at + 19] = 1
      d[at + 20] = d[at + 21] = -1e3
      return { used: -Infinity, next: 0, strength: 0 }
    })
  }

  /** Follows the body. Call every frame for everybody who is seen. */
  place(slot: number, x: number, y: number, z: number, height: number, shown: boolean): void {
    const at = slot * this.pool.stride, d = this.pool.data
    const until = this.slots[slot]!.used
    if (this.now.value > until + 0.1) return
    d[at] = x; d[at + 1] = y; d[at + 2] = z; d[at + 3] = shown ? height : 0
    this.pool.touch(slot, until)
  }

  /** A hit at a point relative to the soles. `level` is what is left of the shield, 0 to 1, and `quiet` how much of its light shows. */
  hit(slot: number, x: number, y: number, z: number, level: number, strength: number, quiet: number): void {
    const state = this.slots[slot]!, at = slot * this.pool.stride, d = this.pool.data, last = at + 4 + (state.next + HITS - 1) % HITS * 4
    // Pellets that land together are one hit. Each with rings of its own would hide the runner behind them.
    const together = d[last + 3] === Math.fround(this.now.value) && Math.hypot(d[last]! - x, d[last + 1]! - y, d[last + 2]! - z) < 0.45, i = together ? last : at + 4 + state.next * 4
    if (!together) state.next = (state.next + 1) % HITS
    d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = this.now.value
    d[at + 19] = level
    state.strength = together ? Math.min(1.5, Math.max(strength, state.strength) + 0.2) : strength
    d[at + 22] = state.strength * quiet
    this.use(slot, HIT)
  }
  /** A band runs up the body when the shield comes back. */
  back(slot: number): void { this.pool.data[slot * this.pool.stride + 20] = this.now.value; this.use(slot, BAND) }
  /** The skin stands for a moment around somebody who has just arrived. */
  arrive(slot: number): void { this.pool.data[slot * this.pool.stride + 21] = this.now.value; this.use(slot, 1.2) }
  /** Nothing is left to see. */
  drop(slot: number): void {
    const at = slot * this.pool.stride, d = this.pool.data
    for (let i = 0; i < HITS; i++) d[at + 4 + i * 4 + 3] = -1e3
    d[at + 20] = d[at + 21] = -1e3
    this.pool.touch(slot, this.now.value)
  }
  private use(slot: number, seconds: number) {
    const state = this.slots[slot]!
    state.used = Math.max(state.used, this.now.value + seconds)
    this.pool.touch(slot, state.used)
  }
}

/** A smooth skin a hand wide around the body, one metre tall. The shader stretches it. */
function skin(): BufferGeometry {
  // Radius at heights from the soles to the top.
  const knots = [[0.01, 0.1], [0, 0.24], [0.06, 0.33], [0.2, 0.36], [0.42, 0.4], [0.62, 0.44], [0.76, 0.44], [0.87, 0.37], [0.96, 0.27], [1.03, 0.14], [1.05, 0]] as const
  const around = 36, points: number[] = [], normals: number[] = [], index: number[] = [], line: [number, number][] = []
  for (let i = 0; i + 1 < knots.length; i++) {
    const a = knots[Math.max(0, i - 1)]!, b = knots[i]!, c = knots[i + 1]!, d = knots[i + 2] ?? [c[0], -b[1]]
    for (let k = 0; k < 4; k++) {
      const t = k / 4, curve = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]!) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]!) * t * t * t)
      line.push([curve(0), Math.max(0, curve(1))])
    }
  }
  line.push([1.05, 0])
  line.forEach(([y, r], i) => {
    const [y0, r0] = line[Math.max(0, i - 1)]!, [y1, r1] = line[Math.min(line.length - 1, i + 1)]!
    const slope = Math.hypot(r1 - r0, (y1 - y0) * 1.8) || 1
    for (let k = 0; k <= around; k++) {
      const a = k / around * Math.PI * 2
      points.push(Math.sin(a) * r, y, Math.cos(a) * r)
      const out = (y1 - y0) * 1.8 / slope, up = -(r1 - r0) / slope
      normals.push(Math.sin(a) * out, up, Math.cos(a) * out)
      if (i && k) { const c = i * (around + 1) + k; index.push(c - around - 2, c - around - 1, c - 1, c - 1, c - around - 1, c) }
    }
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setIndex(index)
  return geometry
}

function shield(air: Air): NodeMaterial {
  const rows: N[] = Array.from({ length: ROWS }, (_, i) => row(i))
  const vAt: N = varyingProperty('vec4', 'shieldAt'), vNormal: N = varyingProperty('vec4', 'shieldNormal'), vWorld: N = varyingProperty('vec3', 'shieldWorld')
  const vHits: N[] = [0, 1, 2].map(i => varyingProperty('vec4', 'shieldHit' + i)), vColor: N = varyingProperty('vec4', 'shieldColor'), vTimes: N = varyingProperty('vec4', 'shieldTimes')
  const material = glass('shields', FrontSide)
  material.vertexNode = Fn(() => {
    const tall = rows[0].w, since = air.now.sub(rows[5].x).toConst()
    // The band lies on the body itself. The skin only has to be in front of all of it, arms and tool included.
    const wide = since.greaterThanEqual(0).and(since.lessThan(BAND)).select(float(1.5), float(1))
    const local = vec3(positionGeometry.x.mul(wide), positionGeometry.y.mul(tall), positionGeometry.z.mul(wide)).toConst()
    const world = rows[0].xyz.add(local).toConst(), view = viewOf(world).toConst()
    vAt.assign(vec4(local, view.z.negate()))
    vNormal.assign(vec4(normalize(attribute('normal', 'vec3')), tall))
    vWorld.assign(world)
    for (let i = 0; i < HITS; i++) vHits[i].assign(vec4(rows[1 + i].xyz, air.now.sub(rows[1 + i].w)))
    vColor.assign(rows[4])
    vTimes.assign(vec4(air.now.sub(rows[5].x), air.now.sub(rows[5].y), rows[5].z, air.haze(rows[0].xyz).clear))
    return clipOf(view)
  })()
  material.fragmentNode = Fn(() => {
    const n = vNormal.xyz.normalize().toConst(), eye = cameraPosition.sub(vWorld).normalize()
    const flat = abs(n.dot(eye)).oneMinus().toConst()
    const level = vColor.a, weak = level.oneMinus().toConst()
    const light = float(0).toVar(), tint = float(0).toVar()
    for (let i = 0; i < HITS; i++) {
      const hit = vHits[i], age = hit.w.toConst(), left = age.div(HIT).clamp(0, 1).oneMinus().toConst()
      const off = vAt.xyz.sub(hit.xyz).toConst(), far = off.length().toConst()
      // The skin gives way at the point hit. Rings run out from there, more and brighter the less is left of it.
      const reach = exp(age.mul(-9)).oneMinus().mul(weak.mul(0.35).add(0.42)).toConst()
      const inside = far.smoothstep(reach.add(0.02), reach.sub(0.02)).toConst()
      const front = far.sub(reach).div(0.035).toConst(), rings = far.mul(mix(float(46), float(78), weak)).sub(age.mul(60)).sin().mul(0.5).add(0.5).pow(3)
      // Cracks. They grow longer with every hit and show that it is about to fail.
      const turn = off.y.atan(off.x.add(off.z)).mul(2.55).add(hit.x.mul(31)).toConst()
      const crack = abs(turn.add(far.mul(23).sin().mul(0.24)).add(far.mul(51).sin().mul(0.1)).sin()).smoothstep(0.02, 0.1).oneMinus().mul(far.smoothstep(weak.mul(0.62), 0.03)).mul(weak.smoothstep(0.35, 0.8))
      const spot = far.div(0.09).pow(2).negate().exp().mul(age.mul(-22).exp()).mul(2.6)
      light.addAssign(front.mul(front).negate().exp().mul(1.1).add(rings.mul(inside).mul(0.4)).add(crack.mul(1.7)).mul(left.mul(left)).add(spot).mul(age.greaterThanEqual(0).select(float(1), float(0))))
      tint.addAssign(inside.mul(left).mul(0.1))
    }
    // A thin line of light climbs over the plates, two fainter ones follow it.
    const back = vTimes.x.div(BAND).toConst(), rise = float(0).toVar()
    If(back.greaterThanEqual(0).and(back.lessThan(1)), () => {
      const body = air.frame.position().sub(vWorld.sub(vAt.xyz)).toConst(), tall = vNormal.w.max(0.1)
      const on = body.xz.length().smoothstep(0.72, 0.6).mul(body.y.smoothstep(0.015, 0.05))
      const band = body.y.sub(back.mul(tall.add(0.75))).toConst()
      const lines = [[0, 0.012, 1.3], [0.065, 0.007, 0.4], [0.115, 0.006, 0.2]].map(([behind, thin, power]) => { const off = band.add(behind!).div(thin!).toConst(); return off.mul(off).negate().exp().mul(power!) })
      const front = lines[0]!.add(lines[1]!).add(lines[2]!), tail = band.lessThan(0).select(band.div(0.15).exp(), float(0)).mul(0.17)
      rise.assign(front.add(tail).mul(on))
    })
    const here = vTimes.y.div(1.2).toConst()
    const stand = flat.pow(2.5).mul(0.55).mul(here.greaterThanEqual(0).select(here.clamp(0, 1).oneMinus(), float(0)))
    const skin = light.mul(flat.mul(0.9).add(0.35)).mul(vTimes.z).add(rise.mul(0.8))
    const shown = air.before(vAt.w, 0.03).mul(vTimes.w).mul(vAt.w.smoothstep(0.35, 0.8)).toConst()
    return vec4(vec3(0.74, 0.95, 1).mul(skin.add(tint.mul(0.3))).mul(1.7).add(vColor.rgb.mul(stand)).mul(shown), 0)
  })()
  return material
}
