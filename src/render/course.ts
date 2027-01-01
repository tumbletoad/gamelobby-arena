// How far a start has come, for the loading screen.
import { alive } from './trace.ts'

/** What the parts of a start take of its time in Firefox, where it takes longest. Each part counts its own work. The light ends it and has what is left. */
const shares = { files: 0.08, early: 0.48, programs: 0.34, picture: 0.06 }

/** Tells a growing number that stays below 1, because the picture is not all that a start waits for. It counts only what is done, never says the same twice, and falls silent for good once the device is lost. */
export class Course {
  private readonly done = new Map<keyof typeof shares, number>()
  private told = 0
  private tell: ((fraction: number) => void) | undefined
  constructor(tell?: (fraction: number) => void) { this.tell = tell }

  /** So much of a part is done, out of what was asked for until now. */
  reach(part: keyof typeof shares, done = 1, asked = 1): void {
    alive(part)
    this.done.set(part, Math.max(this.done.get(part) ?? 0, asked > 0 ? Math.min(1, done / asked) : 1))
    let sum = 0
    for (const [part, fraction] of this.done) sum += shares[part] * fraction
    this.say(sum)
  }
  /** The picture is there, also when some part had nothing to do. */
  end(): void { this.say(1) }
  stop(): void { this.tell = undefined }
  private say(sum: number): void {
    const fraction = Math.min(sum, 0.999)
    if (fraction <= this.told) return
    this.told = fraction
    this.tell?.(fraction)
  }
}
