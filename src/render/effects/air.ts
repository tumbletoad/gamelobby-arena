// What the effects take from the frame and from the light: how far the solid world is, what lies behind, and how bright smoke is at a place.
import type { Engine } from '../engine.ts'
import type { Light } from '../light/rig.ts'
import { rgb, shared, type Vec3 } from '../tsl.ts'
import { cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cameraWorldMatrix, float, Fn, If, int, Loop, screenSize, screenUV, vec2, vec3, vec4, type N } from './nodes.ts'

export class Air {
  /** Seconds, the clock of all effects. */
  readonly now: N = shared(0)
  /** Reads the solid world and the finished picture behind a pixel. Every `uv` starts at the top left. */
  readonly frame: { distance(uv?: N): N; position(uv?: N): N; behind(uv?: N): N }
  readonly light: Light

  constructor(engine: Engine) {
    this.frame = engine.frame
    this.light = engine.light
  }

  /** 1 where a point at view distance `own` lies in front of the scene, fading over `soft` metres. */
  before(own: N, soft: N = 0.01): N { return this.frame.distance().sub(own).div(float(soft).max(1e-3)).clamp(0, 1) }

  /** Light from everywhere but the sun that a white cloud at a place sends to the eye. Works per vertex. */
  ambient(position: N): N {
    const { volume, flashes } = this.light
    return Fn(() => {
      const sum: N = volume.sample(position, vec3(0)).mean.toVar()
      Loop({ start: int(0), end: int(flashes.count), type: 'int', condition: '<' }, ({ i }: N) => {
        const place: N = flashes.row(i.mul(2)).toConst()
        const far = place.xyz.sub(position).length().toConst(), reach = far.mul(place.w).toConst()
        If(reach.lessThan(1), () => {
          sum.addAssign((flashes.row(i.mul(2).add(1)) as N).xyz.mul(reach.pow(4).oneMinus().pow(2)).div(far.mul(far).add(0.25)).mul(0.12))
        })
      })
      return sum
    })()
  }

  /** Sunlight that enters a cloud leaves it in every direction. This is the part that reaches the eye where no shadow falls. */
  get sunlight(): N { return (rgb(this.light.color) as N).mul(0.24) }
  /** 0 in the shadow of something, 1 in the sun. Only per pixel, because three.js compares no depth in a vertex. */
  sunny(position: N): N { return this.light.shadow.free(position) }

  /** The haze of the place between the eye and a point. Works per vertex. */
  haze(position: N): { clear: N; light: N } {
    const { air } = this.light
    return { clear: air.clear(position), light: air.light(position.sub(cameraPosition).normalize(), float(0.6) as any) as Vec3 }
  }
}

export const worldOf = (view: N): N => cameraWorldMatrix.mul(vec4(view, 1)).xyz
export const viewOf = (position: N): N => cameraViewMatrix.mul(vec4(position, 1)).xyz
export const clipOf = (view: N): N => cameraProjectionMatrix.mul(vec4(view, 1))
/** Metres covered by one pixel at a distance of one metre. */
export const pixel: N = float(2).div(cameraProjectionMatrix.element(int(1)).y.mul(screenSize.y))
/** A vertex that never reaches the screen. */
export const nowhere: N = vec4(0, 0, -2, 1)
/** The place on the picture of this pixel, shifted. */
export const shifted = (offset: N): N => screenUV.add(offset).clamp(vec2(0.002), vec2(0.998))
