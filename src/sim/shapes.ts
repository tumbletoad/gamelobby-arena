import { ANGLE, cos, sin, type Vec } from './math.ts'
import { body, move } from './tuning.ts'
import type { Runner } from './types.ts'

/** Upright capsules around a runner for the trunk and the legs, from the soles up. Simple enough to follow by eye. The helmet has its own shape below. */
export interface Volume { bottom: number; top: number; radius: number }
const standing: Volume[] = [
  { bottom: 0.92, top: 1.38, radius: 0.285 },
  { bottom: 0.18, top: 0.86, radius: 0.215 },
]
/** The legs are inside the trunk here. */
const lowered: Volume[] = [
  { bottom: 0.3, top: 0.62, radius: 0.33 },
  { bottom: 0.3, top: 0.5, radius: 0.215 },
]
const shape = standing.map(v => ({ ...v }))

/** Trunk and legs of a runner whose eye is at this height. It changes as evenly as the eye, so a shot meets what the picture shows. */
export function bodyAt(eye: number): readonly Volume[] {
  const tall = (eye - body.eyeLow) / (body.eye - body.eyeLow)
  for (let i = 0; i < shape.length; i++) {
    const v = shape[i], a = lowered[i], b = standing[i]
    v.bottom = a.bottom + (b.bottom - a.bottom) * tall
    v.top = a.top + (b.top - a.top) * tall
    v.radius = a.radius + (b.radius - a.radius) * tall
  }
  return shape
}

/** Fraction along a segment where it first meets an upright capsule, or 2. */
export function meetCapsule(x: number, y: number, z: number, dx: number, dy: number, dz: number,
  cx: number, cz: number, bottom: number, top: number, radius: number): number {
  const ox = x - cx, oz = z - cz
  let best = 2
  const a = dx * dx + dz * dz, b = ox * dx + oz * dz, c = ox * ox + oz * oz - radius * radius
  if (c <= 0 && y >= bottom && y <= top) return 0
  if (a > 1e-12) {
    const root = b * b - a * c
    if (root >= 0) {
      const t = (-b - Math.sqrt(root)) / a
      const height = y + dy * t
      if (t >= 0 && t <= 1 && height >= bottom && height <= top) best = t
    }
  }
  for (const cy of [bottom, top]) {
    const oy = y - cy
    const aa = a + dy * dy, bb = b + oy * dy, cc = ox * ox + oz * oz + oy * oy - radius * radius
    if (cc <= 0) return 0
    if (aa < 1e-12) continue
    const root = bb * bb - aa * cc
    if (root < 0) continue
    const t = (-bb - Math.sqrt(root)) / aa
    if (t >= 0 && t <= 1 && t < best) best = t
  }
  return best
}

/** What a hit needs to know of a runner. Yaw and pitch are angle steps. */
export type Body = Pick<Runner, 'x' | 'y' | 'z' | 'vx' | 'vz' | 'eye' | 'yaw' | 'pitch' | 'grounded' | 'sliding' | 'water'>

/** Half of the helmet: to the side, up and ahead. */
export const helmet = [0.118, 0.162, 0.15]

/**
 * The helmet, and what can be in front of it, measured on the drawn armour. They lean and bend with the aim and the way somebody moves.
 * Each line moves the helmet, the shoulders, the top of the chest and the waist: metres ahead of the middle and above the eye.
 */
const figure = {
  places: [
    // Standing still, going low and its square, looking up by one radian, the same while low,
    [0.035, -0.025, -0.034, -0.171, -0.054, -0.205, -0.03, -0.495],
    [-0.07, 0.165, -0.053, 0.114, -0.122, 0.155, -0.267, 0.28],
    [0.08, -0.03, 0.022, -0.004, 0.048, 0.058, 0.08, 0.015],
    [-0.18, 0.015, -0.12, -0.015, -0.095, -0.015, -0.02, -0.035],
    [0.125, 0.03, 0.1, 0.011, 0.07, 0.042, -0.11, 0.05],
    // running, in the air, in a slide, looking up in a slide, low in the air, looking up while running, its square while tall or in a slide.
    [0.02, -0.045, 0.021, -0.021, -0.011, -0.04, -0.025, -0.02],
    [0.05, 0.07, 0.055, 0.093, 0.023, 0.066, 0.06, 0.07],
    [-0.085, -0.04, 0, -0.017, 0.002, -0.13, 0.163, -0.255],
    [-0.09, -0.05, -0.045, -0.035, -0.022, -0.063, -0.07, -0.161],
    [-0.025, -0.065, -0.011, -0.001, -0.017, -0.06, 0.029, -0.08],
    [0, 0.05, 0.009, 0.045, 0, 0.053, 0, 0.05],
    [0, -0.035, 0.005, 0.025, 0.008, -0.035, 0, -0.035],
  ],
  helmet,
  /** The shoulders are balls this far to each side. */
  shoulder: 0.09, apart: 0.192,
  chest: 0.185,
}
const shares = new Float64Array(12), places = new Float64Array(8)
/** Fills in the places of the figure. The last three say how much of a run, a flight and a slide it is, from 0 to 1. `pitch` is in radians. The rig keeps the drawn helmet here as well. */
export function lay(eye: number, pitch: number, run: number, air: number, slide: number): Readonly<Float64Array> {
  const low = (body.eye - eye) / (body.eye - body.eyeLow)
  shares[0] = 1; shares[1] = low; shares[2] = low * low; shares[3] = pitch; shares[4] = pitch * low
  shares[5] = run * (1 - low); shares[6] = air; shares[7] = slide; shares[8] = pitch * slide; shares[9] = air * low; shares[10] = pitch * shares[5]; shares[11] = pitch * pitch * Math.max(1 - low, slide)
  for (let i = 0; i < 8; i++) {
    places[i] = 0
    for (let k = 0; k < 12; k++) places[i] += shares[k] * figure.places[k][i]
  }
  return places
}

function pose(who: Body): Readonly<Float64Array> {
  const run = who.grounded ? Math.min(1, Math.sqrt(who.vx * who.vx + who.vz * who.vz) / move.run) : 0
  return lay(who.eye, who.pitch * ANGLE, run, who.grounded ? 0 : 1, who.sliding && who.water < 2 ? 1 : 0)
}

/** The middle of the helmet. Somebody low holds it well above the body that collides. */
export function helmetAt(who: Body, out: Vec): Vec {
  const p = pose(who)
  out.x = who.x - p[0] * sin(who.yaw * ANGLE)
  out.y = who.y + who.eye + p[1]
  out.z = who.z - p[0] * cos(who.yaw * ANGLE)
  return out
}

const points = new Float64Array(21), head = { x: 0, y: 0, z: 0 }
/** Where somebody is looked at, three numbers for each point: the chest, the top of the helmet, a foot, and both shoulders and both sides of the helmet as the eye at `a` has them. Nobody is in view while something stands before all seven.
 * The host tells by these who is in view, and the ear from where a runner is heard. The next call writes over them. */
export function pointsOf(a: Pick<Vec, 'x' | 'z'>, b: Body): Readonly<Float64Array> {
  const chest = b.y + b.eye + body.crown - .52, h = helmetAt(b, head), p = points
  const dx = b.x - a.x, dz = b.z - a.z, apart = Math.sqrt(dx * dx + dz * dz) || 1
  const sx = dz * body.half / apart, sz = -dx * body.half / apart, hx = dz * helmet[0] / apart, hz = -dx * helmet[0] / apart
  p[0] = b.x; p[1] = chest; p[2] = b.z
  p[3] = h.x; p[4] = h.y + helmet[1]; p[5] = h.z
  p[6] = b.x; p[7] = b.y + .15; p[8] = b.z
  p[9] = b.x + sx; p[10] = chest; p[11] = b.z + sz
  p[12] = b.x - sx; p[13] = chest; p[14] = b.z - sz
  p[15] = h.x + hx; p[16] = h.y; p[17] = h.z + hz
  p[18] = h.x - hx; p[19] = h.y; p[20] = h.z - hz
  return p
}

/** Fraction along a segment where it enters a ball with three radii, 0 inside it, or 2. */
function meetBall(x: number, y: number, z: number, dx: number, dy: number, dz: number, rx: number, ry: number, rz: number): number {
  x /= rx; y /= ry; z /= rz; dx /= rx; dy /= ry; dz /= rz
  const a = dx * dx + dy * dy + dz * dz, b = x * dx + y * dy + z * dz, c = x * x + y * y + z * z - 1
  if (c <= 0) return 0
  const root = b * b - a * c
  if (a < 1e-12 || root < 0) return 2
  const t = (-b - Math.sqrt(root)) / a
  return t >= 0 && t <= 1 ? t : 2
}

/** The same for the chest, a capsule in the middle of the body that leans from the waist at `z0`, `y0` to its top. */
function meetChest(x: number, y: number, z: number, dx: number, dy: number, dz: number, z0: number, y0: number, z1: number, y1: number, radius: number): number {
  const ly = y1 - y0, lz = z1 - z0, long = ly * ly + lz * lz, oy = y - y0, oz = z - z0
  const along = dy * ly + dz * lz, from = oy * ly + oz * lz
  const a = long * (dx * dx + dy * dy + dz * dz) - along * along, b = long * (x * dx + oy * dy + oz * dz) - from * along
  const root = b * b - a * (long * (x * x + oy * oy + oz * oz - radius * radius) - from * from)
  let best = Math.min(meetBall(x, oy, oz, dx, dy, dz, radius, radius, radius), meetBall(x, y - y1, z - z1, dx, dy, dz, radius, radius, radius))
  if (a > 1e-12 && root >= 0) {
    const t = (-b - Math.sqrt(root)) / a, at = from + t * along
    if (t >= 0 && t < best && at > 0 && at < long) best = t
  }
  return best
}

export interface Meeting { t: number; head: boolean }

/** First contact of a segment, thickened by `extra`, with a runner. It is the head where the helmet comes before the shoulders and the chest, because that is what one sees there. */
export function meetRunner(x: number, y: number, z: number, dx: number, dy: number, dz: number, who: Body, extra: number, out: Meeting): boolean {
  out.t = 2
  out.head = false
  for (const v of bodyAt(who.eye)) out.t = Math.min(out.t, meetCapsule(x, y, z, dx, dy, dz, who.x, who.z, who.y + v.bottom, who.y + v.top, v.radius + extra))
  // From here on x is to the right of the body and z ahead of it.
  const s = sin(who.yaw * ANGLE), c = cos(who.yaw * ANGLE), ox = x - who.x, oz = z - who.z, oy = y - who.y - who.eye
  const px = ox * c - oz * s, pz = -ox * s - oz * c, wx = dx * c - dz * s, wz = -dx * s - dz * c
  const p = pose(who), [side, up, ahead] = figure.helmet
  const t = meetBall(px, oy - p[1], pz - p[0], wx, dy, wz, side + extra, up + extra, ahead + extra)
  if (t > 1) return out.t <= 1
  const r = figure.shoulder + extra, sy = oy - p[3], sz = pz - p[2]
  out.head = t <= Math.min(meetBall(px - figure.apart, sy, sz, wx, dy, wz, r, r, r), meetBall(px + figure.apart, sy, sz, wx, dy, wz, r, r, r),
    meetChest(px, oy, pz, wx, dy, wz, p[6], p[7], p[4], p[5], figure.chest + extra))
  out.t = Math.min(out.t, t)
  return true
}

/** Whether the middle of a runner is not ahead of somebody who looks that way. */
export const behind = (x: number, z: number, dx: number, dz: number, rx: number, rz: number) => (rx - x) * dx + (rz - z) * dz <= 0

/** Squared distance from a point to the box of a runner. */
export function gap(r: Runner, height: number, x: number, y: number, z: number): number {
  const dx = Math.max(0, Math.abs(x - r.x) - 0.36), dz = Math.max(0, Math.abs(z - r.z) - 0.36)
  const dy = Math.max(0, r.y - y, y - r.y - height)
  return dx * dx + dy * dy + dz * dz
}
