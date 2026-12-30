// Small flat things that face the eye: sparks, puffs, drops, flashes. All of them share one texture sheet and one draw call.
import { BufferAttribute, BufferGeometry, type NodeMaterial, type Texture } from 'three/webgpu'
import type { Engine } from '../engine.ts'
import { clipOf, nowhere, pixel, viewOf, worldOf, type Air } from './air.ts'
import { cameraViewMatrix, cos, exp, float, Fn, If, mix, positionGeometry, sin, texture, varyingProperty, vec2, vec3, vec4, glass, type N } from './nodes.ts'
import { Pool, row } from './pool.ts'
import { random, type Light3 } from './looks.ts'
import { sheet } from './sheet.ts'

/** How one kind of sprite is born and ages. */
export interface SpriteLook {
  /** Pictures on the sheet, played once over the life of the sprite. */
  cells: readonly [first: number, count: number]
  /** Seconds, shortest and longest. */
  life: readonly [number, number]
  /** Radius in metres at birth and at the end. Most of the change happens early. */
  size: readonly [number, number]
  /** Part by which the size differs between sprites. */
  vary?: number
  /** How quickly the air stops it, per second. */
  drag?: number
  /** Metres per second squared, downwards. Warm smoke has a negative one. */
  fall?: number
  /** Light or, for lit sprites, the colour of the surface. */
  from: Light3
  to?: Light3
  /** How late the first colour turns into the second. Below 1 is early. */
  cool?: number
  /** How much it hides. 0 only adds light. */
  cover?: number
  /** 1 takes its light from the place. */
  lit?: number
  /** Turns per second, most. */
  spin?: number
  /** Seconds of its way that it is drawn out over. */
  stretch?: number
  /** 1 breaks up from its thin parts inwards. 0 only fades. */
  erode?: number
  /** How fast it fades. 0 stays until the end. */
  fade?: number
  /** Metres over which it blends with a wall. */
  soft?: number
  /** Stays upright. */
  upright?: boolean
  /** A ball of light that is computed, because pictures have too few steps for something this bright. 0 is a sharp point, 1 only a wide halo. */
  round?: number
}

const ROWS = 8

export class Sprites {
  readonly pool: Pool
  private readonly clock: { value: number }

  constructor(engine: Engine, air: Air, map: Texture, capacity = 3072) {
    this.clock = air.now as unknown as { value: number }
    const quad = new BufferGeometry()
    quad.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    quad.setIndex([0, 1, 2, 0, 2, 3])
    this.pool = new Pool(engine.late, 'sprites', quad, sprite(air, map), capacity, ROWS, 30)
  }

  /** `scale` changes the size, `tint` the colours, `after` delays the birth by seconds, `floor` is a height it bounces off once. Returns its place in the pool. */
  add(look: SpriteLook, x: number, y: number, z: number, vx: number, vy: number, vz: number, scale = 1, tint?: Light3, after = 0, floor = -1e4): number {
    const birth = this.clock.value + after
    const life = look.life[0] + (look.life[1] - look.life[0]) * random()
    const index = this.pool.take(birth + life), at = index * this.pool.stride, d = this.pool.data
    const vary = look.vary ?? 0.25, size = scale * (1 + (random() * 2 - 1) * vary)
    const from = look.from, to = look.to ?? look.from, tr = tint ? tint[0] : 1, tg = tint ? tint[1] : 1, tb = tint ? tint[2] : 1
    d[at] = x; d[at + 1] = y; d[at + 2] = z; d[at + 3] = birth
    d[at + 4] = vx; d[at + 5] = vy; d[at + 6] = vz; d[at + 7] = life
    d[at + 8] = look.size[0] * size; d[at + 9] = look.size[1] * size; d[at + 10] = Math.max(0.05, look.drag ?? 0); d[at + 11] = look.fall ?? 0
    d[at + 12] = from[0] * tr; d[at + 13] = from[1] * tg; d[at + 14] = from[2] * tb; d[at + 15] = look.cover ?? 0
    d[at + 16] = to[0] * tr; d[at + 17] = to[1] * tg; d[at + 18] = to[2] * tb; d[at + 19] = look.cool ?? 1
    d[at + 20] = look.cells[0]; d[at + 21] = look.cells[1]
    d[at + 22] = look.upright ? 0 : random() * Math.PI * 2; d[at + 23] = (random() * 2 - 1) * (look.spin ?? 0) * Math.PI * 2
    d[at + 24] = look.stretch ?? 0; d[at + 25] = look.erode ?? 0; d[at + 26] = floor; d[at + 27] = look.fade ?? 1
    d[at + 28] = look.soft ?? 0.15; d[at + 29] = look.lit ?? 0; d[at + 30] = random(); d[at + 31] = look.round ?? -1
    return index
  }

  /** Many at once, thrown into a cone around a direction. `spread` 0 is a line, 1 a half sphere, 2 everywhere. */
  spray(look: SpriteLook, count: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, slow: number, fast: number, spread: number,
    scale = 1, tint?: Light3, floor = -1e4): void {
    for (let i = 0; i < count; i++) {
      // A point in a ball, pushed along the direction. Cheap, and denser in the middle than a cone.
      let a: number, b: number, c: number, s: number
      do { a = random() * 2 - 1; b = random() * 2 - 1; c = random() * 2 - 1; s = a * a + b * b + c * c } while (s > 1 || s < 0.01)
      s = spread / Math.sqrt(s)
      a = nx + a * s; b = ny + b * s; c = nz + c * s
      const into = a * nx + b * ny + c * nz
      if (spread <= 1.5 && into < 0) { a -= 2 * into * nx; b -= 2 * into * ny; c -= 2 * into * nz }
      const speed = (slow + (fast - slow) * random()) / (Math.sqrt(a * a + b * b + c * c) || 1)
      this.add(look, x, y, z, a * speed, b * speed, c * speed, scale, tint, 0, floor)
    }
  }
}

function sprite(air: Air, map: Texture): NodeMaterial {
  const [r0, r1, r2, r3, r4, r5, r6, r7]: N[] = Array.from({ length: ROWS }, (_, i) => row(i))
  const vAt: N = varyingProperty('vec4', 'spriteAt'), vMore: N = varyingProperty('vec4', 'spriteMore'), vColor: N = varyingProperty('vec4', 'spriteColor')
  const vShade: N = varyingProperty('vec4', 'spriteShade'), vWorld: N = varyingProperty('vec3', 'spriteWorld'), vHaze: N = varyingProperty('vec4', 'spriteHaze')
  const vSide: N = varyingProperty('vec4', 'spriteSide'), vLit: N = varyingProperty('vec4', 'spriteLit')
  const material = glass('sprites')

  material.vertexNode = Fn(() => {
    const clip = vec4(nowhere).toVar()
    const age = air.now.sub(r0.w).toConst(), t = age.div(r1.w).toConst()
    If(t.greaterThanEqual(0).and(t.lessThan(1)), () => {
      const drag = r2.z, slowed = exp(drag.negate().mul(age)).toConst(), went = slowed.oneMinus().div(drag).toConst()
      const p = r0.xyz.add(r1.xyz.mul(went)).sub(vec3(0, r2.w.mul(age.sub(went)).div(drag), 0)).toVar()
      const speed = r1.xyz.mul(slowed).sub(vec3(0, r2.w.mul(went), 0)).toVar()
      // One bounce. The path is mirrored in the floor and loses most of its height.
      If(p.y.lessThan(r6.z), () => { p.y.assign(r6.z.add(r6.z.sub(p.y).mul(0.3))); speed.y.assign(speed.y.mul(-0.3)) })

      const view = viewOf(p).toConst(), own = view.z.negate().toConst()
      // A streak of light right in front of the eye stays a streak.
      const most = r6.x.greaterThan(0).and(r7.y.equal(0)).select(own.max(0).mul(0.0045), float(1e3))
      const ease = t.oneMinus().toConst(), size = mix(r2.y, r2.x, ease.mul(ease).mul(ease)).min(most).toConst()
      const thin = own.mul(pixel).mul(0.75).toConst(), wide = size.max(thin).toConst()

      const flow = cameraViewMatrix.mul(vec4(speed, 0)).xyz.toConst()
      const across = flow.xy.sub(view.xy.mul(flow.z.div(view.z.min(-0.05)))).toConst(), pace = across.length().toConst()
      const angle = r5.z.add(r5.w.mul(went)).toConst()
      const turned = vec2(sin(angle).negate(), cos(angle)), drawn = r6.x.greaterThan(0).and(pace.greaterThan(1e-3))
      const up = drawn.select(across.div(pace.max(1e-3)), turned).toConst(), right = vec2(up.y, up.x.negate()).toConst()
      // A streak is never longer than the way it has come. Otherwise it would begin behind its own source.
      const long = pace.mul(r6.x.min(went.div(slowed.max(1e-3)))).mul(0.5).min(own.max(0).mul(0.12)).toConst()
      const corner = positionGeometry.xy
      const at = view.xy.add(right.mul(corner.x.mul(wide))).add(up.mul(corner.y.mul(wide.add(long)).sub(long)))
      clip.assign(clipOf(vec3(at, view.z)))

      const frame = ease.mul(ease).oneMinus().mul(r5.y.sub(1)).toConst()
      vAt.assign(vec4(sheet.place(r5.x.add(frame.floor()), corner), sheet.place(r5.x.add(frame.floor().add(1).min(r5.y.sub(1))), corner)))
      const fade = ease.pow(r6.w).mul(size.div(wide).min(1))
        // Nothing may fill the picture. What is too close for its size fades out, and nothing at all hangs right on the eye.
        .mul(own.div(wide.max(0.05)).smoothstep(1.3, 3.2)).mul(own.smoothstep(0.15, 0.45)).toConst()
      // Thin parts go first when it breaks up.
      const gone = r6.y.mul(t.pow(2.2)).mul(0.6), edge = mix(float(1), float(0.75), r6.y)
      vMore.assign(vec4(frame.fract(), gone, edge, own))
      const color = mix(r3.xyz, r4.xyz, t.pow(r4.w)).toConst()
      const dim = vec3(1).toVar()
      If(r7.y.greaterThan(0), () => { dim.assign(mix(vec3(1), air.ambient(p), r7.y)) })
      const place = air.haze(p)
      vColor.assign(vec4(color.mul(fade), r3.w.mul(fade)))
      const sunView = cameraViewMatrix.mul(vec4(air.light.direction, 0)).xyz.toConst()
      const above = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.toConst()
      vShade.assign(vec4(dim, r7.x))
      vWorld.assign(worldOf(vec3(at, view.z)))
      vHaze.assign(vec4(place.light, place.clear))
      vSide.assign(vec4(sunView.xy.dot(right), sunView.xy.dot(up), above.xy.dot(right), above.xy.dot(up)))
      vLit.assign(vec4(r7.y, r7.w, corner))
    })
    return clip
  })()

  const picture: N = texture(map)
  material.fragmentNode = Fn(() => {
    const image = mix(picture.sample(vAt.xy), picture.sample(vAt.zw), vMore.x).toConst()
    const off = vLit.zw.dot(vLit.zw).toConst(), ball = mix(off.mul(-34).exp(), off.mul(-5).exp().sub(0.0067).max(0), vLit.y)
    // The first steps of a compressed picture are noise.
    const drawn = image.a.sub(vMore.y.max(0.03)).div(vMore.z).clamp(0, 1)
    const body = vLit.y.greaterThan(-0.5).select(ball, drawn).mul(air.before(vMore.w, vShade.w)).toConst()
    const lean = image.xy.mul(2).sub(1).toConst(), open = image.z
    const light = vec3(1).toVar()
    If(vLit.x.greaterThan(0), () => {
      const sun = air.sunlight.mul(1.6).mul(air.sunny(vWorld)).mul(open.mul(0.6).add(0.4).add(lean.dot(vSide.xy)).max(0.12))
      light.assign(mix(vec3(1), vShade.rgb.mul(open.add(lean.dot(vSide.zw).mul(0.5)).max(0).mul(0.75).add(0.6)).add(sun), vLit.x))
    })
    const cover = body.mul(vColor.a).toConst()
    // Burning gas is brightest where it is thick and open, dark in its folds.
    const thick = body.mul(open).toConst(), gas = vMore.z.lessThan(0.9).and(vLit.x.lessThan(0.5)).toConst()
    const burning = gas.select(body.mul(body).mul(open.mul(open).mul(1.7).add(0.08)), body)
    const strength = mix(burning, cover, vLit.x)
    // The thin edge has already lost most of its heat.
    const cooled = gas.select(mix(vec3(0.8, 0.46, 0.3), vec3(1.05), thick.smoothstep(0.1, 0.65)), vec3(1))
    return vec4(vColor.rgb.mul(light).mul(cooled).mul(strength).mul(vHaze.w).add(vHaze.rgb.mul(vHaze.w.oneMinus()).mul(cover)), cover)
  })()
  return material
}
