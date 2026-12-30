// Solid bits that fly: crumbs of concrete, slivers of tile, plates of a broken shield. Small, so they are lit simply and never throw a shadow.
import { BufferAttribute, BufferGeometry, FrontSide, type NodeMaterial } from 'three/webgpu'
import type { Engine } from '../engine.ts'
import { clipOf, nowhere, pixel, viewOf, type Air } from './air.ts'
import { cos, cross, exp, float, Fn, If, mix, positionGeometry, sin, varyingProperty, vec3, vec4, glass, attribute, type N } from './nodes.ts'
import { Pool, row } from './pool.ts'
import { random, type Light3 } from './looks.ts'

const ROWS = 6

export interface BitLook {
  /** Half length, half width and half thickness in metres. */
  shape: readonly [number, number, number]
  life: readonly [number, number]
  drag: number
  fall: number
  /** Turns per second, most. */
  spin: number
  color: Light3
  /** Own light at birth. It cools within a third of the life. */
  glow?: Light3
  /** How strongly it throws the sun back. */
  shine: number
  /** Part of the height kept in a bounce. */
  bounce?: number
}

export class Bits {
  readonly pool: Pool
  private readonly now: { value: number }

  constructor(engine: Engine, air: Air, capacity = 768) {
    this.now = air.now
    this.pool = new Pool(engine.late, 'bits', chunk(), bit(air), capacity, ROWS, 12)
  }

  add(look: BitLook, x: number, y: number, z: number, vx: number, vy: number, vz: number, scale = 1, color: Light3 = look.color, glow: Light3 | undefined = look.glow, floor = -1e4, after = 0): void {
    const birth = this.now.value + after, life = look.life[0] + (look.life[1] - look.life[0]) * random()
    const at = this.pool.take(birth + life) * this.pool.stride, d = this.pool.data, size = scale * (0.55 + random() * 0.9)
    d[at] = x; d[at + 1] = y; d[at + 2] = z; d[at + 3] = birth
    d[at + 4] = vx; d[at + 5] = vy; d[at + 6] = vz; d[at + 7] = life
    d[at + 8] = look.shape[0] * size; d[at + 9] = look.shape[1] * size; d[at + 10] = look.shape[2] * size; d[at + 11] = look.spin * (0.4 + random() * 0.6) * Math.PI * 2
    d[at + 12] = color[0]; d[at + 13] = color[1]; d[at + 14] = color[2]; d[at + 15] = look.shine
    d[at + 16] = glow ? glow[0] : 0; d[at + 17] = glow ? glow[1] : 0; d[at + 18] = glow ? glow[2] : 0; d[at + 19] = floor
    d[at + 20] = Math.max(0.05, look.drag); d[at + 21] = look.fall; d[at + 22] = random(); d[at + 23] = look.bounce ?? 0.3
  }

  spray(look: BitLook, count: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, slow: number, fast: number, spread: number,
    scale = 1, color?: Light3, glow?: Light3, floor = -1e4): void {
    for (let i = 0; i < count; i++) {
      let a: number, b: number, c: number, s: number
      do { a = random() * 2 - 1; b = random() * 2 - 1; c = random() * 2 - 1; s = a * a + b * b + c * c } while (s > 1 || s < 0.01)
      s = spread / Math.sqrt(s)
      a = nx + a * s; b = ny + b * s; c = nz + c * s
      const into = a * nx + b * ny + c * nz
      if (into < 0) { a -= 2 * into * nx; b -= 2 * into * ny; c -= 2 * into * nz }
      const speed = (slow + (fast - slow) * random()) / (Math.sqrt(a * a + b * b + c * c) || 1)
      this.add(look, x, y, z, a * speed, b * speed, c * speed, scale, color, glow, floor)
    }
  }
}

/** A broken five-sided flake with hard faces. */
function chunk(): BufferGeometry {
  const rim = [[-1, -0.35], [-0.25, -0.95], [0.85, -0.6], [1, 0.45], [-0.1, 1]] as const
  const top = [0.1, 0.05, 1], low = [-0.05, 0.1, -1], points: number[] = [], normals: number[] = []
  for (let i = 0; i < 5; i++) {
    const [ax, ay] = rim[i]!, [bx, by] = rim[(i + 1) % 5]!
    for (const [p, a, b] of [[top, [ax, ay, 0.15], [bx, by, 0.15]], [low, [bx, by, 0.15], [ax, ay, 0.15]]] as const) {
      const u = [a[0]! - p[0]!, a[1]! - p[1]!, a[2]! - p[2]!], v = [b[0]! - p[0]!, b[1]! - p[1]!, b[2]! - p[2]!]
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], size = Math.hypot(...n)
      for (const q of [p, a, b]) { points.push(...q as number[]); normals.push(...n.map(x => x / size)) }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  return geometry
}

function bit(air: Air): NodeMaterial {
  const [r0, r1, r2, r3, r4, r5]: N[] = Array.from({ length: ROWS }, (_, i) => row(i))
  const vColor: N = varyingProperty('vec4', 'bitColor'), vSun: N = varyingProperty('vec3', 'bitSun'), vWorld: N = varyingProperty('vec3', 'bitWorld'), vShown: N = varyingProperty('float', 'bitShown')
  const material = glass('bits', FrontSide)

  material.vertexNode = Fn(() => {
    const clip = vec4(nowhere).toVar()
    const age = air.now.sub(r0.w).toConst(), t = age.div(r1.w).toConst()
    If(t.greaterThanEqual(0).and(t.lessThan(1)), () => {
      const slowed = exp(r5.x.negate().mul(age)).toConst(), went = slowed.oneMinus().div(r5.x).toConst()
      const p = r0.xyz.add(r1.xyz.mul(went)).sub(vec3(0, r5.y.mul(age.sub(went)).div(r5.x), 0)).toVar()
      const rest = float(1).toVar()
      If(p.y.lessThan(r4.w), () => {
        // After the bounce it soon lies still.
        const under = r4.w.sub(p.y)
        p.y.assign(r4.w.add(under.mul(r5.w).min(float(0.5).sub(under.mul(0.4)).max(0))))
        rest.assign(under.mul(2).oneMinus().clamp(0.15, 1))
      })
      const axis = vec3(r5.z.mul(17).sin(), r5.z.mul(29).cos(), r5.z.mul(41).sin()).add(vec3(0.01)).normalize().toConst()
      const angle = r2.w.mul(age.min(went.add(0.2))).mul(rest).add(r5.z.mul(60)).toConst(), c = cos(angle).toConst(), s = sin(angle).toConst()
      const turned = (v: N): N => v.mul(c).add(cross(axis, v).mul(s)).add(axis.mul(axis.dot(v)).mul(c.oneMinus()))
      // A piece that passes the eye may not cover the fight.
      const near = viewOf(p).z.negate().max(0).toConst(), small = near.mul(near.smoothstep(1, 2).mul(0.018).add(0.027)).div(r2.x.max(1e-3)).min(1).mul(near.smoothstep(0.3, 0.9))
      const shape = r2.xyz.mul(t.smoothstep(0.75, 1).oneMinus()).mul(small).toConst()
      // The sharpening of the picture turns a dark piece of one pixel into a black dot, so a piece goes out before it is that small.
      vShown.assign(shape.x.div(near.mul(pixel).max(1e-4)).smoothstep(0.7, 1.7))
      const world = p.add(turned(positionGeometry.mul(shape))).toConst(), n = turned(attribute('normal', 'vec3').div(r2.xyz.max(1e-4)).normalize()).toConst()
      const view = viewOf(world).toConst()
      clip.assign(clipOf(view))
      const sun = air.sunlight, look = viewOf(p).toConst()
      const glint = n.dot(air.light.direction).max(0).toConst()
      const eye = view.normalize().negate(), mirror = viewOf(p.add(n)).sub(look).dot(eye).abs().pow(24).mul(3).add(0.15).mul(r3.w).toConst()
      const around = air.ambient(p).toConst()
      const lit = around.mul(r3.xyz.mul(n.y.mul(0.35).add(0.85)).add(mirror))
      const place = air.haze(p), glow = t.mul(3).oneMinus().clamp(0, 1)
      vColor.assign(vec4(mix(place.light, lit.add(r4.xyz.mul(glow.mul(glow))), place.clear), view.z.negate()))
      vSun.assign(sun.mul(r3.xyz.mul(glint).mul(1.33).add(mirror)).mul(place.clear))
      vWorld.assign(p)
    })
    return clip
  })()
  material.fragmentNode = Fn(() => {
    const shown = air.before(vColor.w, 0.01).mul(vShown).toConst()
    return vec4(vColor.rgb.add(vSun.mul(air.sunny(vWorld))).mul(shown), shown)
  })()
  return material
}
