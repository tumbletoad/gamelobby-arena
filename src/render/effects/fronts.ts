// Pressure fronts. A thin shell of dense air that bends the picture, and paints a line on everything it touches.
// The line lies exactly at the radius the shell has reached, because it is measured on the solid scene.
import { BackSide, IcosahedronGeometry, type NodeMaterial } from 'three/webgpu'
import type { Engine } from '../engine.ts'
import { clipOf, nowhere, pixel, shifted, viewOf, type Air } from './air.ts'
import { cameraPosition, cameraProjectionMatrix, cameraViewMatrix, float, Fn, fwidth, If, int, mix, positionGeometry, varyingProperty, vec2, vec3, vec4, glass, type N } from './nodes.ts'
import { Pool, row } from './pool.ts'
import { random, type Light3 } from './looks.ts'

const ROWS = 5

export interface FrontLook {
  /** Seconds to reach the full radius, then how long it stands there, then how long it breaks up. */
  grow: number
  hold: number
  fade: number
  /** Part of the radius at which it starts. */
  start: number
  /** Light on the edge of the shell. */
  rim: Light3
  /** Brightness of the line it paints on the world. */
  paint: number
  /** How strongly it bends the picture behind it. */
  bend: number
  /** Width of the painted line in metres. */
  line: number
}

export class Fronts {
  readonly pool: Pool
  private readonly now: { value: number }

  constructor(engine: Engine, air: Air, capacity = 48) {
    this.now = air.now
    this.pool = new Pool(engine.late, 'fronts', new IcosahedronGeometry(1, 3), front(air), capacity, ROWS, 10)
  }

  /** `open` is the cosine of the half angle around the axis. -1 is a whole ball. */
  add(look: FrontLook, x: number, y: number, z: number, radius: number, ax = 0, ay = 1, az = 0, open = -1.1, strength = 1): void {
    const now = this.now.value
    const at = this.pool.take(now + look.grow + look.hold + look.fade) * this.pool.stride, d = this.pool.data
    d[at] = x; d[at + 1] = y; d[at + 2] = z; d[at + 3] = now
    d[at + 4] = ax; d[at + 5] = ay; d[at + 6] = az; d[at + 7] = open
    d[at + 8] = radius; d[at + 9] = look.grow; d[at + 10] = look.hold; d[at + 11] = look.fade
    d[at + 12] = look.rim[0] * strength; d[at + 13] = look.rim[1] * strength; d[at + 14] = look.rim[2] * strength; d[at + 15] = look.bend * strength
    d[at + 16] = look.paint * strength; d[at + 17] = look.line; d[at + 18] = look.start; d[at + 19] = random()
  }
}

function front(air: Air): NodeMaterial {
  const [r0, r1, r2, r3, r4]: N[] = Array.from({ length: ROWS }, (_, i) => row(i))
  const vWorld: N = varyingProperty('vec4', 'frontWorld'), vCentre: N = varyingProperty('vec4', 'frontCentre'), vAxis: N = varyingProperty('vec4', 'frontAxis')
  const vRim: N = varyingProperty('vec4', 'frontRim'), vMore: N = varyingProperty('vec4', 'frontMore')
  const material = glass('fronts', BackSide)

  material.vertexNode = Fn(() => {
    const clip = vec4(nowhere).toVar()
    const age = air.now.sub(r0.w).toConst(), stands = r2.y.add(r2.z).toConst()
    If(age.greaterThanEqual(0).and(age.lessThan(stands.add(r2.w))), () => {
      const g = age.div(r2.y).clamp(0, 1).oneMinus().toConst()
      const radius = r2.x.mul(mix(float(1), r4.z, g.mul(g).mul(g))).toConst()
      // The mesh is a little larger than the ball it holds, because its faces are flat.
      const p = r0.xyz.add(positionGeometry.mul(radius.mul(1.06))).toConst(), view = viewOf(p).toConst()
      clip.assign(clipOf(view))
      vWorld.assign(vec4(p, view.z.negate()))
      vCentre.assign(vec4(r0.xyz, radius))
      vAxis.assign(r1)
      vRim.assign(r3)
      vMore.assign(vec4(r4.x, r4.y, age.sub(stands).div(r2.w).clamp(0, 1), r4.w))
    })
    return clip
  })()

  material.fragmentNode = Fn(() => {
    const centre = vCentre.xyz, radius = vCentre.w, gone = vMore.z.toConst(), left = gone.oneMinus().toConst()
    const ray = vWorld.xyz.sub(cameraPosition).normalize().toConst()
    const from = cameraPosition.sub(centre).toConst()
    const b = from.dot(ray).toConst(), miss = from.dot(from).sub(b.mul(b)).toConst(), root = radius.mul(radius).sub(miss).max(0).sqrt().toConst()
    const along = vWorld.w.div(vWorld.xyz.sub(cameraPosition).length()).toConst()
    const wall = air.frame.distance().div(along).toConst()
    const rgb = vec3(0).toVar(), cover = float(0).toVar()

    const middle = cameraViewMatrix.mul(vec4(cameraPosition.add(ray.mul(b.negate())).sub(centre), 0)).xy.toConst()
    // The nearest point of the way to the centre tells how flat the shell is seen.
    const flat = miss.sqrt().div(radius).toConst()
    const shell = (t: N): N => {
      const at = cameraPosition.add(ray.mul(t)).sub(centre).div(radius).toConst()
      const inside = at.dot(vAxis.xyz).smoothstep(vAxis.w, vAxis.w.add(0.22))
      const torn = at.mul(5).add(vMore.w.mul(40)).sin().mul(at.zxy.mul(7).cos()).dot(vec3(0.33)).mul(0.5).add(0.5)
      return inside.mul(t.greaterThan(0.05).and(t.lessThan(wall)).select(float(1), float(0))).mul(torn.smoothstep(gone.mul(1.3).sub(0.3), gone.mul(1.3)))
    }
    const seen = shell(b.negate().sub(root)).add(shell(b.negate().add(root))).toConst()
    // Uneven, because air is. The outside stays exact.
    const lump = middle.x.atan(middle.y).mul(3).add(vMore.w.mul(40)).sin().mul(0.5).add(0.5).toConst()
    const edge = flat.smoothstep(lump.mul(0.05).add(0.925), 0.985).mul(flat.smoothstep(0.985, 1).oneMinus()).mul(lump.mul(0.5).add(0.5)).toConst()
    // Right beside the shell or inside it the rim would fill the picture.
    // Strong where it runs over something, thin in the open air. That keeps it a front and not a bubble.
    const middling = b.negate().toConst(), touches = wall.sub(middling).div(radius).smoothstep(0, 1.1).oneMinus().toConst()
    const rim = edge.mul(edge).mul(seen).mul(touches.mul(0.6).add(0.4)).mul(from.length().div(radius).sub(1).smoothstep(0.02, 0.45)).toConst()

    // Dense air bends the picture towards the outside, only near the edge, so a body in the middle stays sharp.
    const push = flat.smoothstep(0.76, 0.96).mul(flat.smoothstep(0.985, 1).oneMinus()).mul(vRim.w).mul(left).mul(seen.min(1)).toConst()
    // Only what lies behind the shell is bent. A body in front of it keeps its shape.
    const scale = vec2(cameraProjectionMatrix.element(int(0)).x, cameraProjectionMatrix.element(int(1)).y.negate()).mul(0.5).toConst()
    const moved = shifted(middle.div(middling.max(0.3)).mul(scale).mul(push).mul(-0.05)).toConst()
    const beyond = middling.add(radius.mul(0.45)).toConst()
    const free = air.frame.distance(moved).div(along).greaterThan(beyond).and(wall.greaterThan(beyond)).toConst()
    const bent = air.frame.behind(moved).toConst()
    const lens = push.greaterThan(0.001).and(free).select(float(1), float(0)).toConst()
    rgb.addAssign(bent.mul(lens)); cover.assign(lens)
    rgb.addAssign(vRim.rgb.mul(rim).mul(left))

    // The line on the world, sharp on the outside and soft on the inside.
    const point = air.frame.position().sub(centre).toConst(), far = point.length().toConst()
    const within = radius.sub(far).toConst()
    const cone = point.div(far.max(1e-3)).dot(vAxis.xyz).smoothstep(vAxis.w, vAxis.w.add(0.05))
    // As wide as it has to be to be seen from here, and no wider. A surface that lies along the shell would smear it out.
    const step = fwidth(within).max(1e-5).toConst()
    const wide = vMore.y.min(point.add(centre).sub(cameraPosition).length().mul(pixel).mul(5).clamp(0.02, 0.14)).min(step.mul(7)).max(step.mul(1.6).min(0.6)).toConst()
    const line = within.smoothstep(0, wide.mul(0.2)).mul(within.div(wide).oneMinus().clamp(0, 1).pow(1.5)).toConst()
    // A trace of light behind the line. More of it would brighten a large part of the picture with every burst.
    const veil = within.smoothstep(0, 0.02).mul(within.div(radius).oneMinus().clamp(0, 1).pow(3)).mul(0.016)
    rgb.addAssign(vec3(1, 0.97, 0.92).mul(vMore.x).mul(line.add(veil)).mul(cone).mul(left.mul(left)))
    return vec4(rgb, cover)
  })()
  return material
}
