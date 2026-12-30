// How things move across the screen between two frames. Temporal smoothing follows them with it.
import { Matrix4, type Object3D, type PerspectiveCamera } from 'three/webgpu'
import { Fn, modelWorldMatrix, positionLocal, positionPrevious, uniform, varying, vec2, vec4 } from 'three/tsl'
import { shared, type Vec2, type Vec4 } from '../tsl.ts'

/** Camera matrices without the sub-pixel shift, for this frame and the last one. The tool in the hands has its own camera. */
class Path {
  readonly now = new Matrix4()
  readonly before = new Matrix4()
  step(camera: PerspectiveCamera): void {
    this.before.copy(this.now)
    this.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  }
}
export const motion = {
  world: new Path(), first: new Path(), frame: 0,
  now: shared(new Matrix4()), before: shared(new Matrix4()),
  use(path: Path): void { this.now.value.copy(path.now); this.before.value.copy(path.before) }
}

/** Movement on the screen since the last frame, in texture coordinates. */
const between = (now: Vec4, before: Vec4): Vec2 => now.xy.div(now.w).sub(before.xy.div(before.w)).mul(vec2(0.5, -0.5))
/** For the sky, which is infinitely far away. */
export const skyTravel = between(varying(motion.now.mul(vec4(positionLocal, 0))) as unknown as Vec4, varying(motion.before.mul(vec4(positionLocal, 0))) as unknown as Vec4)
const objectTravel = (() => {
  const previousModel = uniform(new Matrix4()).onObjectUpdate(({ object }: any, self: any) => previousMatrix(object, self.value))
  return between(varying(motion.now.mul(modelWorldMatrix).mul(vec4(positionLocal, 1))) as unknown as Vec4,
    varying(motion.before.mul(previousModel).mul(vec4(positionPrevious, 1))) as unknown as Vec4)
})()
/** A material may say itself how it moves. */
export const travel = Fn((builder: any) => builder.material.travelNode ?? objectTravel)() as unknown as Vec2

interface Place { frame: number; now: Matrix4; before: Matrix4 }
const places = new WeakMap<Object3D, Place>()
function previousMatrix(object: Object3D, out: Matrix4): Matrix4 {
  let place = places.get(object)
  if (!place) places.set(object, place = { frame: motion.frame, now: object.matrixWorld.clone(), before: object.matrixWorld.clone() })
  if (place.frame !== motion.frame) {
    // Something that was not drawn in the last frame has no useful past.
    place.before.copy(place.frame === motion.frame - 1 ? place.now : object.matrixWorld)
    place.now.copy(object.matrixWorld)
    place.frame = motion.frame
  }
  return out.copy(place.before)
}
