import { body } from './tuning.ts'
import type { Runner } from './types.ts'

/** Upright capsules around a runner, from the soles up. Simple enough to follow by eye. */
export interface Volume { bottom: number; top: number; radius: number; head: boolean }
const standing: Volume[] = [
  { bottom: 1.62, top: 1.66, radius: 0.165, head: true },
  { bottom: 0.92, top: 1.38, radius: 0.285, head: false },
  { bottom: 0.18, top: 0.86, radius: 0.215, head: false },
]
/** The legs are inside the trunk here. */
const lowered: Volume[] = [
  { bottom: 0.86, top: 0.9, radius: 0.17, head: true },
  { bottom: 0.3, top: 0.62, radius: 0.33, head: false },
  { bottom: 0.3, top: 0.5, radius: 0.215, head: false },
]
const shape = standing.map(v => ({ ...v }))

/** The body of a runner whose eye is at this height. It changes as evenly as the eye, so a shot meets what the picture shows. */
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

export interface Meeting { t: number; head: boolean }

/** First contact of a segment, thickened by `extra`, with a runner at the given place. The round top of the trunk reaches over the lower half of the helmet. Whoever aims there sees a helmet, so it counts as the head. */
export function meetRunner(x: number, y: number, z: number, dx: number, dy: number, dz: number,
  rx: number, ry: number, rz: number, eye: number, extra: number, out: Meeting): boolean {
  out.t = 2
  let helmet = false, rim = 0
  for (const v of bodyAt(eye)) {
    const t = meetCapsule(x, y, z, dx, dy, dz, rx, rz, ry + v.bottom, ry + v.top, v.radius + extra)
    if (v.head) { helmet = t <= 1; rim = ry + v.bottom - v.radius }
    if (t < out.t) out.t = t
  }
  out.head = helmet && y + dy * out.t > rim
  return out.t <= 1
}

/** Whether the middle of a runner is not ahead of somebody who looks that way. */
export const behind = (x: number, z: number, dx: number, dz: number, rx: number, rz: number) => (rx - x) * dx + (rz - z) * dz <= 0

/** Squared distance from a point to the box of a runner. */
export function gap(r: Runner, height: number, x: number, y: number, z: number): number {
  const dx = Math.max(0, Math.abs(x - r.x) - 0.36), dz = Math.max(0, Math.abs(z - r.z) - 0.36)
  const dy = Math.max(0, r.y - y, y - r.y - height)
  return dx * dx + dy * dy + dz * dz
}
