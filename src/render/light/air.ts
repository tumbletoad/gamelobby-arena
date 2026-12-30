// Haze. It is thicker near the ground, takes its colour from the sky behind it, and glows towards the sun.
import { Color, Vector3 } from 'three/webgpu'
import { float, mix, vec3 } from 'three/tsl'
import { shared, type Scalar, type Vec3 } from '../tsl.ts'
import type { Reflections } from './reflections.ts'
import type { Volume } from './volume.ts'

export interface AirLook {
  /** Part of the light lost per metre at the height `base`. 0.004 is a clear view, 0.02 a thick mist. */
  density: number
  /** Height in metres over which the haze thins to a third. */
  height: number
  base: number
  /** Extra light towards the sun, 0 to 1. */
  glow: number
  tint: Color
}

export class Air {
  readonly eye = shared(new Vector3())
  readonly density = shared(0)
  readonly falloff = shared(0.1)
  readonly base = shared(0)
  readonly glow = shared(0.5)
  readonly tint = shared(new Color(1, 1, 1))
  private readonly reflections: Reflections
  private readonly volume: Volume
  private readonly sunColor: Vec3
  private readonly towardsSun: Vec3

  constructor(reflections: Reflections, volume: Volume, towardsSun: Vec3, sunColor: Vec3) {
    this.reflections = reflections
    this.volume = volume
    this.towardsSun = towardsSun
    this.sunColor = sunColor
  }

  set(look: AirLook): void {
    this.density.value = look.density
    this.falloff.value = 1 / Math.max(look.height, 0.1)
    this.base.value = look.base
    this.glow.value = look.glow
    this.tint.value.copy(look.tint)
  }

  /** The part of the light that survives the way from `position` to the eye. */
  clear(position: Vec3): Scalar {
    const way = position.sub(this.eye).toConst()
    const rise = way.y.mul(this.falloff).toConst()
    const bend = rise.abs().lessThan(1e-3).select(rise.mul(-0.5).add(1), rise.negate().clamp(-30, 30).exp().oneMinus().div(rise.abs().max(1e-3).mul(rise.sign())))
    const start = this.density.mul(this.eye.y.sub(this.base).mul(this.falloff).negate().clamp(-20, 4).exp())
    return start.mul(way.length()).mul(bend).negate().exp()
  }

  /** The light that far haze in one direction sends to the eye. `sun` is the part of the way that lies in the sun. */
  light(direction: Vec3, sun: Scalar): Vec3 { return this.distant(direction).add(this.beam(direction, sun)) }

  /** The light that the haze up to `position` sends to the eye. */
  veil(position: Vec3, sun: Scalar): Vec3 {
    const way = position.sub(this.eye).toConst(), distance = way.length().max(1e-3).toConst(), direction = way.div(distance).toConst()
    // Indoors the haze takes the light of the room. Far away it takes the colour of the sky behind it.
    const near = this.volume.sample(this.eye.add(way.mul(0.5)), vec3(0)).mean.mul(this.tint)
    return mix(near, this.distant(direction), distance.smoothstep(12, 90)).add(this.beam(direction, sun))
  }
  private distant(direction: Vec3): Vec3 {
    return this.reflections.sky(vec3(direction.x, direction.y.max(0.05), direction.z).normalize(), 3).mul(this.tint)
  }
  private beam(direction: Vec3, sun: Scalar): Vec3 {
    const g = 0.65, phase = float((1 - g * g) / (4 * Math.PI)).div(direction.dot(this.towardsSun).mul(-2 * g).add(1 + g * g).pow(1.5))
    return vec3(this.sunColor).mul(phase).mul(this.glow).mul(sun)
  }

  /** Puts a finished colour behind the haze. */
  apply(color: Vec3, position: Vec3, cover: Scalar = float(1)): Vec3 {
    const clear = this.clear(position).toConst()
    return color.mul(clear).add(this.veil(position, float(0.6)).mul(clear.oneMinus()).mul(cover))
  }
}
