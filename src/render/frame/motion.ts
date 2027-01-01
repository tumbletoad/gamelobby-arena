// How things move across the screen between two frames. Temporal smoothing follows them with it.
import { Matrix4, type Object3D, type PerspectiveCamera } from 'three/webgpu'
import { Fn, modelWorldMatrix, positionLocal, positionPrevious, property, uniform, varying, vec2, vec4 } from 'three/tsl'
import { shared, type Scalar, type Vec2, type Vec4 } from '../tsl.ts'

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
/** Where an object stood in the last picture. */
export const previousModel = uniform(new Matrix4()).onObjectUpdate(({ object }: any, self: any) => self.value.copy(placeOf(object).before))
const objectTravel = between(varying(motion.now.mul(modelWorldMatrix).mul(vec4(positionLocal, 1))) as unknown as Vec4,
  varying(motion.before.mul(previousModel).mul(vec4(positionPrevious, 1))) as unknown as Vec4)
/** A material may say itself how it moves. */
export const travel = Fn((builder: any) => builder.material.travelNode ?? objectTravel)() as unknown as Vec2

/**
 * 1 for things that moved or changed shape by themselves in the last frames, however slowly. The movement on the screen cannot tell that: something
 * that turns far away moves by less than a tenth of a pixel. What they covered must not stay in the smoothed picture.
 */
export const lively = uniform(0).onObjectUpdate(({ object }: any) => motion.frame - placeOf(object).changed <= 2 ? 1 : 0) as unknown as Scalar
/** Above zero in the shadow of something that moves. The light sets it. */
export const stirred = property('float', 'stirred') as unknown as Scalar

/** `changed` is the last frame in which it was somewhere else, had another shape or had just appeared. */
interface Place { frame: number; now: Matrix4; before: Matrix4; changed: number; copies: number }
const places = new WeakMap<Object3D, Place>()
function placeOf(object: Object3D): Place {
  const { frame } = motion, { matrixWorld, isSkinnedMesh, instanceMatrix } = object as any, copies: number = instanceMatrix?.version ?? 0
  let place = places.get(object)
  if (!place) places.set(object, place = { frame, now: matrixWorld.clone(), before: matrixWorld.clone(), changed: frame, copies })
  if (place.frame !== frame) {
    // Something that was not drawn in the last frame has no useful past.
    const drawn = place.frame === frame - 1
    if (!drawn || isSkinnedMesh || copies !== place.copies || !place.now.equals(matrixWorld)) place.changed = frame
    place.before.copy(drawn ? place.now : matrixWorld)
    place.now.copy(matrixWorld)
    place.copies = copies
    place.frame = frame
  }
  return place
}
/** For something that is shown again just where it was, without its numbers being written. Otherwise it would seem to come into view when it moves next. */
export function stays(object: Object3D): void {
  const place = places.get(object)
  if (place) place.frame = motion.frame
}
/** For a mesh that takes over from another one in the same place, as the levels of detail of a body do. It has the past of that one, or it would seem to have just arrived. */
export function follows(object: Object3D, last: Object3D): void {
  const place = places.get(last)
  if (place) places.set(object, { ...place, now: place.now.clone(), before: place.before.clone() })
}
