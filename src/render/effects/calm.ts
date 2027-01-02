// Keeps bright flashes rare enough for people with photosensitive epilepsy: no more than three strong ones per second in one part of the picture.
// Further flashes still show, at a strength that does not count as one. No three.js, so it can be tested.

const SECOND = 1, MOST = 3
/** Two flashes share a part of the picture when they are this close in metres, or when the eye sees them within this angle, given as its cosine. A ninth of the picture is 34 degrees wide. */
const PLACE = 7, ANGLE = Math.cos(36 * Math.PI / 180)
/** Strength of a flash beyond the limit. */
export const WEAK = 0.22
/** Strength of every flash within the limit for players who asked for a calm picture. */
export const SOFT = 0.5

export class Calm {
  private readonly recent: { x: number; y: number; z: number; time: number }[] = Array.from({ length: 48 }, () => ({ x: 0, y: 0, z: 0, time: -Infinity }))
  private readonly eye: { readonly x: number; readonly y: number; readonly z: number }
  private next = 0
  /** Set for players who asked for a calm picture. */
  quiet = false

  constructor(eye: { readonly x: number; readonly y: number; readonly z: number }) { this.eye = eye }

  /** Strength from 0 to 1 that a flash may have here and now. Counts it when it is a strong one. */
  allow(x: number, y: number, z: number, time: number): number {
    let count = 0
    for (const flash of this.recent) {
      // Flashes of the same moment melt into one.
      const age = time - flash.time
      if (age >= 0.02 && age <= SECOND && this.together(flash, x, y, z)) count++
    }
    if (count >= MOST) return WEAK
    const slot = this.recent[this.next]!
    this.next = (this.next + 1) % this.recent.length
    slot.x = x; slot.y = y; slot.z = z; slot.time = time
    return this.quiet ? SOFT : 1
  }

  /** Whether the eye sees a place in the same part of the picture as another one. */
  together(a: { x: number; y: number; z: number }, x: number, y: number, z: number): boolean {
    if (Math.hypot(a.x - x, a.y - y, a.z - z) < PLACE) return true
    const { eye } = this, ax = a.x - eye.x, ay = a.y - eye.y, az = a.z - eye.z, bx = x - eye.x, by = y - eye.y, bz = z - eye.z
    return ax * bx + ay * by + az * bz > ANGLE * Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz)
  }
}
