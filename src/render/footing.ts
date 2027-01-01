// What of a runner lies close to the floor, as boxes for the contact shadow: the feet and the body above them, and every limb once the body is low.
import type { Boxes } from './frame/contacts.ts'
import type { RunnerBody } from './runner/model.ts'
import { mulInv, smooth, spin } from './runner/pose.ts'

/** Heel and tip of the sole, from the bones of foot and toes, in the axes of the model at rest. */
const HEEL = [0, -0.085, 0.10] as const, TIP = [0, -0.017, -0.13] as const
/** Width of the sole and of the limbs. */
const SOLE = 0.15, THIGH = 0.19, SHIN = 0.15, TRUNK = 0.36, HEAD = 0.22
const KNEES = 0.33
const at = new Float64Array(3), turn = new Float64Array(4), still = new Float64Array([0, 0, 0, 1])

export function footing({ root, rig }: RunnerBody): (boxes: Boxes) => void {
  const { anatomy } = rig, { bones } = anatomy
  /** A point in the axes of the model at rest as a point in those of a bone. */
  const own = (bone: number, [x, y, z]: readonly [number, number, number]) => {
    mulInv(turn, 0, bones.restTurn, bone * 4, still, 0)
    spin(at, 0, turn, 0, x, y, z)
    return Float64Array.from(at)
  }
  const heels = anatomy.foot.map(bone => own(bone, HEEL)), tips = anatomy.toe.map(bone => own(bone, TIP))
  const points = new Float64Array(3 * 11)
  /** Places a point of a bone in the world. */
  const put = (i: number, bone: number, offset?: ArrayLike<number>) => {
    const sin = Math.sin(root.rotation.y), cos = Math.cos(root.rotation.y), { position: { x, y, z } } = root
    spin(at, 0, rig.turn, bone * 4, offset?.[0] ?? 0, offset?.[1] ?? 0, offset?.[2] ?? 0, rig.at[bone * 3], rig.at[bone * 3 + 1], rig.at[bone * 3 + 2])
    points[i * 3] = x + at[0]! * cos + at[2]! * sin
    points[i * 3 + 1] = y + at[1]!
    points[i * 3 + 2] = z - at[0]! * sin + at[2]! * cos
  }
  return boxes => {
    const p = points, bar = (a: number, b: number, wide: number, thick: number, strength: number, lift = 0) =>
      boxes.bar(p[a * 3]!, p[a * 3 + 1]! + lift, p[a * 3 + 2]!, p[b * 3]!, p[b * 3 + 1]! + lift, p[b * 3 + 2]!, wide, thick, strength)
    for (let s = 0; s < 2; s++) {
      put(s, anatomy.foot[s]!, heels[s]); put(2 + s, anatomy.toe[s]!, tips[s])
      put(4 + s, anatomy.foot[s]!); put(6 + s, anatomy.shin[s]!)
    }
    put(8, anatomy.pelvis); put(9, anatomy.chest); put(10, anatomy.head)
    const y = (i: number) => p[i * 3 + 1]!, floor = Math.min(y(0), y(1), y(2), y(3)), tall = smooth(0.42, 0.72, y(8) - floor)
    for (let s = 0; s < 2; s++) bar(s, 2 + s, SOLE, 0.09, 1.7, 0.045)
    // Upright it takes some light from the floor all around, which is what still reads from far away. Between the legs light comes through, so the box starts at the knees.
    if (tall > 0) {
      const low = floor + KNEES, high = Math.max(low + 0.4, y(10) + 0.15)
      boxes.box(p[24]!, (low + high) / 2, p[26]!, 0, 1, 0, Math.cos(root.rotation.y), 0, -Math.sin(root.rotation.y), (high - low) / 2, 0.26, 0.22, 1.5 * tall, 0.9)
    }
    if (tall < 1) {
      const low = 1 - tall
      for (let s = 0; s < 2; s++) { bar(8, 6 + s, THIGH, THIGH, low); bar(6 + s, 4 + s, SHIN, SHIN, low) }
      bar(8, 9, TRUNK, 0.27, low); bar(9, 10, HEAD, HEAD, low)
    }
  }
}
