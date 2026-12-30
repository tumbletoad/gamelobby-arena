// Marks on the world. Each is a flat box around a hit. Inside it the solid scene itself says where the mark goes. The picture is laid on straight from above,
// so on a surface that stands upright on the hit one it would become long streaks. There it ends after a few centimetres.
import { BackSide, BoxGeometry, NodeMaterial, type Texture } from 'three/webgpu'
import type { Engine } from '../engine.ts'
import { clipOf, nowhere, viewOf, type Air } from './air.ts'
import { abs, cos, cross, float, Fn, If, mix, positionGeometry, screenSize, screenUV, sin, texture, varyingProperty, vec2, vec3, vec4, type N } from './nodes.ts'
import { Pool, row } from './pool.ts'
import { random, type Light3 } from './looks.ts'
import { stamps } from './sheet.ts'

const ROWS = 5

export interface MarkLook {
  /** One of the four pictures from here on. */
  stamp: number
  /** Half size in metres, smallest and largest. */
  size: readonly [number, number]
  /** Seconds. The last fifth fades. */
  life: number
  cover: number
  /** How strongly the edges catch the light. */
  relief: number
}

export class Marks {
  readonly pool: Pool
  private readonly now: { value: number }

  constructor(engine: Engine, air: Air, map: Texture, capacity = 384) {
    this.now = air.now
    this.pool = new Pool(engine.marks, 'marks', new BoxGeometry(2, 2, 2), mark(engine, air, map), capacity, ROWS, 5)
  }

  /** `stain` is the colour of the middle, `bare` of the broken edge. `hot` glows and cools. A direction draws the mark out along it. */
  add(look: MarkLook, x: number, y: number, z: number, nx: number, ny: number, nz: number, stain: Light3, bare: Light3, hot = 0, scale = 1, dx = 0, dy = 0, dz = 0, long = 1): void {
    const now = this.now.value
    const at = this.pool.take(now + look.life) * this.pool.stride, d = this.pool.data
    d[at] = x; d[at + 1] = y; d[at + 2] = z; d[at + 3] = now
    d[at + 4] = nx; d[at + 5] = ny; d[at + 6] = nz; d[at + 7] = look.life
    d[at + 8] = (look.size[0] + (look.size[1] - look.size[0]) * random()) * scale; d[at + 9] = look.stamp + Math.floor(random() * 4); d[at + 10] = look.cover; d[at + 11] = look.relief
    d[at + 12] = stain[0]; d[at + 13] = stain[1]; d[at + 14] = stain[2]; d[at + 15] = hot
    // The angle in the plane. Marks with a direction lie along it, the others anywhere.
    d[at + 16] = bare[0]; d[at + 17] = bare[1]; d[at + 18] = bare[2]
    const { angle } = dx || dy || dz ? turnTo(nx, ny, nz, dx, dy, dz) : { angle: random() * Math.PI * 2 }
    d[at + 19] = Math.floor(angle * 100) + Math.min(0.99, 1 / long)
  }
}

const found = { angle: 0 }
/** Angle of a direction in the plane, measured in the frame that the shader builds from the normal. */
function turnTo(nx: number, ny: number, nz: number, dx: number, dy: number, dz: number) {
  const flat = Math.abs(ny) < 0.9
  let rx = flat ? nz : -ny, ry = flat ? 0 : nx, rz = flat ? -nx : 0
  const size = Math.hypot(rx, ry, rz) || 1
  rx /= size; ry /= size; rz /= size
  const ux = ny * rz - nz * ry, uy = nz * rx - nx * rz, uz = nx * ry - ny * rx
  found.angle = (Math.atan2(dx * ux + dy * uy + dz * uz, dx * rx + dy * ry + dz * rz) + Math.PI * 2) % (Math.PI * 2)
  return found
}

/** Metres above and below the hit surface at which a mark of this half size ends: on surfaces that lie like the hit one, such as a tread of a stair, and on those upright on it. */
const flat = (size: N): N => size.mul(0.09).add(0.08), upright = (size: N): N => size.mul(0.05).add(0.012)

/** How much a surface at `place` looks the way `normal` does, from the distances of the pixels around it. */
function facing(air: Air, place: N, normal: N): N {
  const next = (x: number, y: number): N => air.frame.position(screenUV.add(vec2(x, y).div(screenSize))).sub(place).toConst()
  // At an edge one of two neighbours lies on something else. The nearer one counts.
  const pick = (a: N, b: N): N => a.dot(a).lessThan(b.dot(b)).select(a, b.negate())
  const out = cross(pick(next(0, 1), next(0, -1)), pick(next(1, 0), next(-1, 0))).toConst()
  return out.dot(normal).div(out.length().max(1e-9))
}

function mark(engine: Engine, air: Air, map: Texture): NodeMaterial {
  const [r0, r1, r2, r3, r4]: N[] = Array.from({ length: ROWS }, (_, i) => row(i))
  const vCentre: N = varyingProperty('vec4', 'markCentre'), vRight: N = varyingProperty('vec4', 'markRight'), vUp: N = varyingProperty('vec4', 'markUp'), vNormal: N = varyingProperty('vec4', 'markNormal')
  const vStain: N = varyingProperty('vec4', 'markStain'), vBare: N = varyingProperty('vec4', 'markBare'), vLight: N = varyingProperty('vec4', 'markLight')
  const material = engine.materials.mark(new NodeMaterial())
  material.name = 'Effects marks'
  material.side = BackSide
  material.fog = false

  material.vertexNode = Fn(() => {
    const clip = vec4(nowhere).toVar()
    const age = air.now.sub(r0.w).toConst(), t = age.div(r1.w).toConst()
    If(t.greaterThanEqual(0).and(t.lessThan(1)), () => {
      const n = r1.xyz
      const right = cross(abs(n.y).lessThan(0.9).select(vec3(0, 1, 0), vec3(0, 0, -1)), n).normalize().toConst(), up = cross(n, right).toConst()
      const angle = r4.w.floor().div(100).toConst(), thin = r4.w.fract().toConst()
      const x = right.mul(cos(angle)).add(up.mul(sin(angle))).toConst(), y = up.mul(cos(angle)).sub(right.mul(sin(angle))).toConst()
      const long = thin.greaterThan(0.98).select(float(1), float(1).div(thin)).toConst()
      const size = r2.x, deep = flat(size).toConst()
      const p = r0.xyz.add(x.mul(positionGeometry.x.mul(size).mul(long))).add(y.mul(positionGeometry.y.mul(size))).add(n.mul(positionGeometry.z.mul(deep))).toConst()
      clip.assign(clipOf(viewOf(p)))
      vCentre.assign(vec4(r0.xyz, r2.y))
      vRight.assign(vec4(x.div(size.mul(long)), r2.w)); vUp.assign(vec4(y.div(size), upright(size))); vNormal.assign(vec4(n, deep))
      const fade = t.smoothstep(0.8, 1).oneMinus()
      vStain.assign(vec4(r3.xyz, r2.z.mul(fade)))
      vBare.assign(vec4(r4.xyz, r3.w.mul(age.mul(-6).exp())))
      vLight.assign(vec4(air.ambient(r0.xyz.add(n.mul(0.1))), 0))
    })
    return clip
  })()

  const picture: N = texture(map)
  material.outputNode = Fn(() => {
    const place = air.frame.position().toConst(), point = place.sub(vCentre.xyz).toConst()
    const at = vec2(point.dot(vRight.xyz), point.dot(vUp.xyz)).toConst(), high = abs(point.dot(vNormal.xyz)).toConst()
    // At the height of the hit surface the angle does not count. So nothing jumps where two surfaces meet there, and most pixels need no neighbours.
    const like = float(1).toVar()
    If(high.greaterThan(vUp.w.mul(0.1)).and(high.lessThan(vNormal.w)), () => { like.assign(facing(air, place, vNormal.xyz).smoothstep(0, 0.5)) })
    const wraps = high.div(mix(vUp.w, vNormal.w, like)).smoothstep(like.mul(0.35), 1).oneMinus()
    const image = picture.sample(stamps.place(vCentre.w, at.clamp(-1, 1))).toConst()
    const cover = image.a.mul(vStain.a).mul(abs(at.x).max(abs(at.y)).smoothstep(0.85, 1).oneMinus()).mul(wraps).toConst()
    const lean = image.xy.mul(2).sub(1).mul(vRight.w).toConst()
    const normal = vNormal.xyz.add(vRight.xyz.normalize().mul(lean.x)).add(vUp.xyz.normalize().mul(lean.y)).normalize().toConst()
    const sun = air.sunlight.mul(air.sunny(place.add(vNormal.xyz.mul(0.06)))).mul(normal.dot(air.light.direction).max(0))
    const light = vLight.rgb.mul(normal.y.mul(0.25).add(0.8)).add(sun.mul(1.33)).toConst()
    const color = mix(vBare.rgb, vStain.rgb, image.b).toConst()
    return vec4(color.mul(light).mul(cover).add(vec3(1, 0.34, 0.09).mul(vBare.a).mul(image.b).mul(cover)), cover)
  })()
  return material
}
