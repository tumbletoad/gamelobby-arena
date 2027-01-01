/** Hands out places in a ring and remembers which part of it changed. No three.js, so it can be tested. */
export class Ring {
  readonly data: Float32Array
  readonly stride: number
  readonly capacity: number
  /** Time at which the last living instance is gone. */
  until = -Infinity
  /** Changed instances, `from` up to but not including `to`. */
  from = Infinity
  to = 0
  private next = 0

  constructor(capacity: number, rows: number) {
    this.capacity = capacity
    this.stride = rows * 4
    this.data = new Float32Array(capacity * this.stride)
  }

  /** The place of a new instance. The oldest one makes room. */
  take(until: number): number {
    const index = this.next
    this.next = (index + 1) % this.capacity
    this.touch(index, until)
    return index
  }

  touch(index: number, until: number): void {
    if (until > this.until) this.until = until
    if (index < this.from) this.from = index
    if (index >= this.to) this.to = index + 1
  }

  settled(): void { this.from = Infinity; this.to = 0 }
}
