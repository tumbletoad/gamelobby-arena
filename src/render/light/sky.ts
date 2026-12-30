// The sky as one picture, drawn once per environment. Clear air is computed from the scattering of sunlight. Clouds lie on top.
import { BackSide, HalfFloatType, LinearFilter, Mesh, NodeMaterial, QuadMesh, RenderTarget, RepeatWrapping, SphereGeometry, type WebGPURenderer } from 'three/webgpu'
import { cameraProjectionMatrix, cameraViewMatrix, Fn, float, If, int, Loop, mat3, mix, positionLocal, texture, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl'
import { Color, Vector3 } from 'three/webgpu'
import { skyTravel } from '../frame/motion.ts'
import { fractal, rgb, shared, type Scalar, type Vec2, type Vec3 } from '../tsl.ts'

export interface SkyLook {
  /** Strength of the whole sky. */
  brightness: number
  /** Dust near the ground. 1 is a clear day, 6 a hazy one. */
  haze: number
  /** 0 is a clear sky, 1 a closed cover. */
  clouds: number
  /** Colour of a closed cover from below. */
  cloudColor: Color
  /** Thin high streaks, 0 to 1. */
  streaks: number
  ground: Color
}
const EARTH = 6371, AIR = 6471

export class Sky {
  readonly target = new RenderTarget(2048, 1024, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
  readonly map = texture(this.target.texture)
  readonly mesh: Mesh
  private readonly towardsSun = uniform(new Vector3(0, 1, 0))
  private readonly look = { brightness: uniform(1), haze: uniform(1), clouds: uniform(0), cloudColor: uniform(new Color()), streaks: uniform(0), ground: uniform(new Color()) }
  private readonly quad = new QuadMesh(new NodeMaterial())
  /** Reflections and probes leave the disc out. Its light comes from the sun itself. */
  readonly discColor = shared(new Vector3())
  private readonly discSun = shared(new Vector3(0, 1, 0))

  constructor() {
    this.target.texture.name = 'Sky'
    this.target.texture.wrapS = RepeatWrapping
    ;(this.quad.material as NodeMaterial).name = 'Sky'
    ;(this.quad.material as NodeMaterial).fragmentNode = vec4(this.paint(), 1)

    const material = new NodeMaterial()
    material.name = 'Sky dome'
    material.side = BackSide
    material.depthWrite = false
    material.vertexNode = Fn((builder: any) => {
      const clip = cameraProjectionMatrix.mul(vec4(mat3(cameraViewMatrix).mul(positionLocal), 1)).toVar()
      // Exactly on the far plane.
      return builder.renderer.reversedDepthBuffer ? vec4(clip.xy, 0, clip.w) : vec4(clip.xyw, clip.w)
    })()
    const direction = varying(positionLocal).normalize()
    material.colorNode = vec4(this.radiance(direction).add(this.disc(direction)), 1)
    ;(material as any).travelNode = skyTravel
    this.mesh = new Mesh(new SphereGeometry(1, 32, 16), material)
    this.mesh.name = 'Sky'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1000
    this.mesh.raycast = () => {}
  }

  draw(renderer: WebGPURenderer, towardsSun: Vector3, disc: Vector3, look: SkyLook): void {
    this.towardsSun.value.copy(towardsSun)
    this.discSun.value.copy(towardsSun)
    this.discColor.value.copy(disc)
    for (const name of ['brightness', 'haze', 'clouds', 'streaks'] as const) this.look[name].value = look[name]
    this.look.cloudColor.value.copy(look.cloudColor)
    this.look.ground.value.copy(look.ground)
    renderer.setRenderTarget(this.target)
    this.quad.render(renderer as any)
    renderer.setRenderTarget(null)
  }

  radiance(direction: Vec3): Vec3 {
    const at = vec2(direction.z.atan(direction.x).div(2 * Math.PI).add(0.5), direction.y.clamp(-1, 1).acos().div(Math.PI))
    return this.map.sample(at).level(float(0)).rgb as unknown as Vec3
  }

  private disc(direction: Vec3): Vec3 {
    const angle = direction.sub(this.discSun).length()
    return vec3(this.discColor).mul(angle.smoothstep(0.0050, 0.0062).oneMinus().add(angle.div(0.02).pow(2).negate().exp().mul(0.02)))
  }

  private paint(): Vec3 {
    return Fn(() => {
      const at = uv() as unknown as Vec2
      const longitude = at.x.sub(0.5).mul(2 * Math.PI), polar = at.y.mul(Math.PI)
      const direction = vec3(longitude.cos().mul(polar.sin()), polar.cos(), longitude.sin().mul(polar.sin())).toConst()
      const sun = vec3(this.towardsSun).toConst()
      const seen = rgb(this.look.ground).toVar()
      // Below the horizon lies only the ground.
      If(direction.y.greaterThan(-0.03), () => {
        const upward = vec3(direction.x, direction.y.max(0.004), direction.z).normalize().toConst()
        // Thin streaks take the light of a place higher up. Both views go through one copy of the air, which is long to compile, and a sky without streaks needs only the first.
        const clear = vec3(0).toVar(), high = vec3(0).toVar(), streaky = this.look.streaks.greaterThan(0)
        Loop({ start: 0, end: streaky.select(int(2), int(1)), type: 'int', condition: '<', name: 'view' } as any, ({ view }: any) => {
          const first = view.equal(int(0)), light = air(first.select(upward, vec3(upward.x, float(0.25), upward.z).normalize()), sun, this.look.haze).mul(this.look.brightness).toConst()
          If(first, () => { clear.assign(light) }).Else(() => { high.assign(light) })
        })

        // Clouds live on a flat sheet, so they crowd together towards the horizon.
        const sheet = upward.xz.div(upward.y.add(0.12)).toConst()
        const towards = upward.dot(sun).toConst()
        const streaks = fractal(vec3(sheet.mul(vec2(0.55, 2.6)).add(fractal(vec3(sheet.mul(0.7), 3), int(3), float(0.5)).mul(1.6)), 7), int(5), float(0.5)).smoothstep(0.5, 0.86).mul(this.look.streaks).mul(upward.y.smoothstep(0.02, 0.3)).toConst()
        If(streaky, () => {
          const streakLight = high.mul(1.5).add(vec3(1, 0.82, 0.62).mul(towards.max(0).pow(6)).mul(this.look.brightness).mul(0.6))
          clear.assign(mix(clear, streakLight, streaks.mul(0.55)))
        })

        const billow = fractal(vec3(sheet.mul(0.9), 1), int(6), float(0.55)).toConst(), broad = fractal(vec3(sheet.mul(0.28), 5), int(3), float(0.5)).toConst()
        const thickness = billow.mul(0.6).add(broad.mul(0.4)).toConst()
        const cover = thickness.smoothstep(this.look.clouds.mul(-0.75).add(0.72), this.look.clouds.mul(-0.75).add(0.92)).toConst()
        // The cover is brightest overhead, and lets some sun through around its place.
        const glow = towards.max(0).pow(8).mul(0.9).add(towards.max(0).pow(48).mul(1.1))
        const shade = upward.y.mul(0.75).add(0.55).mul(thickness.sub(0.5).mul(-1.5).add(1)).add(glow.mul(thickness.mul(-1.2).add(1.25).max(0.2)))
        const deck = rgb(this.look.cloudColor).mul(shade)
        const above = mix(clear, deck, cover.mul(upward.y.smoothstep(0, 0.08).mul(0.15).add(0.85)))
        seen.assign(mix(seen, above, direction.y.smoothstep(-0.03, 0.004)))
      })
      return seen
    })()
  }

  dispose(): void {
    this.target.dispose()
    ;(this.quad.material as NodeMaterial).dispose()
    ;(this.mesh.material as NodeMaterial).dispose()
    this.mesh.geometry.dispose()
  }
}

// One scattering event along the ray through a round atmosphere, plus an estimate for the light that scatters more often.
const air = Fn(([direction, sun, haze]: [Vec3, Vec3, Scalar]) => {
  const rayleigh = vec3(5.802e-3, 13.558e-3, 33.1e-3), ozone = vec3(0.65e-3, 1.881e-3, 0.085e-3), mie = haze.mul(3.996e-3).toConst()
  const origin = vec3(0, EARTH + 0.2, 0).toConst()
  const reach = exit(origin, direction).toConst()
  const steps = 32, light = vec3(0).toVar(), more = vec3(0).toVar(), depth = vec3(0).toVar(), before = float(0).toVar()
  const cosine = direction.dot(sun).toConst()
  const phaseR = cosine.mul(cosine).add(1).mul(3 / (16 * Math.PI)).toConst()
  const g = 0.8, phaseM = float((1 - g * g) * 3 / (8 * Math.PI * (2 + g * g))).mul(cosine.mul(cosine).add(1)).div(cosine.mul(-2 * g).add(1 + g * g).pow(1.5)).toConst()
  Loop(steps, ({ i }) => {
    // Short steps near the eye, where the air is thick.
    const next = float(i).add(1).div(steps).pow(2).mul(reach).toConst(), length = next.sub(before).toConst()
    const p = origin.add(direction.mul(before.add(length.mul(0.5)))).toConst()
    before.assign(next)
    const here = densities(p).toConst()
    const extinction = rayleigh.mul(here.x).add(mie.mul(1.11).mul(here.y)).add(ozone.mul(here.z)).toConst()
    depth.addAssign(extinction.mul(length).mul(0.5))
    const through = depth.negate().exp().toConst()
    depth.addAssign(extinction.mul(length).mul(0.5))
    const sunDepth = vec3(0).toVar(), sunReach = exit(p, sun).toConst()
    Loop({ start: 0, end: 8, type: 'int', condition: '<', name: 'j' } as any, ({ j }: any) => {
      const q = densities(p.add(sun.mul(sunReach.mul(float(j).add(0.5).div(8))))).toConst()
      sunDepth.addAssign(rayleigh.mul(q.x).add(mie.mul(1.11).mul(q.y)).add(ozone.mul(q.z)).mul(sunReach.div(8)))
    })
    const arrives = sunDepth.negate().exp().mul(through).mul(length).toConst()
    light.addAssign(arrives.mul(rayleigh.mul(here.x).mul(phaseR).add(mie.mul(here.y).mul(phaseM))))
    more.addAssign(through.mul(length).mul(rayleigh.mul(here.x).add(mie.mul(here.y))).mul(sunDepth.mul(-0.25).exp()))
  })
  return light.add(more.mul(0.022).mul(sun.y.smoothstep(-0.1, 0.35))).mul(20)
}, { direction: 'vec3', sun: 'vec3', haze: 'float', return: 'vec3' })

const densities = (p: Vec3): Vec3 => {
  const height = p.length().sub(EARTH)
  return vec3(height.div(-8).exp(), height.div(-1.2).exp(), height.sub(25).abs().div(15).oneMinus().max(0))
}
const exit = (origin: Vec3, direction: Vec3): Scalar => {
  const b = origin.dot(direction)
  return b.mul(b).sub(origin.dot(origin).sub(AIR * AIR)).max(0).sqrt().sub(b)
}
