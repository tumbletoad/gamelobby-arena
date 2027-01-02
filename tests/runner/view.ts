// What the armour shows along a way: every triangle of the near body, bent as the rig has it, in a small picture with depth.
import { anatomyOf, bend, load } from './load.ts'

const { source, shapes } = await load('runner')
export const anatomy = anatomyOf(source)
export const HELMET = 1, BODY = 2, ARM = 3, REST = 4
const { names } = anatomy.bones
const armour = shapes.filter(s => s.name === 'body_1' || s.name === 'arms_1').map(shape => ({ shape, part: Uint8Array.from({ length: shape.index.length / 3 }, (_, i) => {
  const at = shape.index[i * 3] * 4
  let most = 0
  for (let k = 1; k < 4; k++) if (shape.weights[at + k] > shape.weights[at + most]) most = k
  const bone = names[shape.joints[at + most]]
  return bone === 'head' ? HELMET : /^(spine|chest|clavicle|pauldron)/.test(bone) ? BODY : /^(upperarm|armtwist)/.test(bone) ? ARM : REST
}) }))

export const SIZE = 120, CELL = 0.02, seen = new Uint8Array(SIZE * SIZE)
const depth = new Float32Array(SIZE * SIZE)
/** The armour in the pose of a rig, with these skin matrices. */
export const worn = (matrices: Float32Array) => armour.map(a => bend(a.shape, matrices))
/** The height of the highest point of the helmet. */
export const crown = (bodies: Float32Array[]) => Math.max(...armour.flatMap(({ shape: { index }, part }, n) => Array.from(index).flatMap((v, i) => part[Math.floor(i / 3)] === HELMET ? [bodies[n][v * 3 + 1]] : [])))
/** Draws the armour into `seen`, along `d`, with `u` to the right and `v` up. The middle of the picture is a metre above the soles. */
export function draw(bodies: Float32Array[], d: number[], u: number[], v: number[]) {
  depth.fill(1e9); seen.fill(0)
  bodies.forEach((at, n) => {
    const { shape: { index }, part } = armour[n], flat = new Float32Array(at.length), to = (i: number, w: number[]) => at[i] * w[0] + (at[i + 1] - 1) * w[1] + at[i + 2] * w[2]
    for (let i = 0; i < at.length; i += 3) { flat[i] = to(i, u) / CELL + SIZE / 2; flat[i + 1] = to(i, v) / CELL + SIZE / 2; flat[i + 2] = to(i, d) }
    for (let t = 0; t < part.length; t++) {
      const a = index[t * 3] * 3, b = index[t * 3 + 1] * 3, c = index[t * 3 + 2] * 3, ax = flat[a], ay = flat[a + 1], bx = flat[b] - ax, by = flat[b + 1] - ay, cx = flat[c] - ax, cy = flat[c + 1] - ay, area = bx * cy - by * cx
      if (Math.abs(area) < 1e-9) continue
      for (let y = Math.max(0, Math.ceil(ay + Math.min(0, by, cy))); y <= Math.min(SIZE - 1, ay + Math.max(0, by, cy)); y++) for (let x = Math.max(0, Math.ceil(ax + Math.min(0, bx, cx))); x <= Math.min(SIZE - 1, ax + Math.max(0, bx, cx)); x++) {
        const f = ((x - ax) * cy - (y - ay) * cx) / area, g = (bx * (y - ay) - by * (x - ax)) / area
        if (f < 0 || g < 0 || f + g > 1) continue
        const z = flat[a + 2] + f * (flat[b + 2] - flat[a + 2]) + g * (flat[c + 2] - flat[a + 2]), q = y * SIZE + x
        if (z < depth[q]) { depth[q] = z; seen[q] = part[t] }
      }
    }
  })
}
