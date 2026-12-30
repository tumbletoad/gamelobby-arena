import type { Command } from '../sim/types.ts'
import { Button } from '../sim/types.ts'
import { clamp } from '../sim/math.ts'
import { TICK } from '../sim/tuning.ts'
import { rewind, type Batch } from './commands.ts'

/** One command at most per world step. Correct clock drift on the producer, never by
 * taking two turns or silently merging a pair of clicks on the authority. */
export class InputQueue {
  ack = 0
  rtt = 0
  rate = 0
  lastPacket: number
  private readonly restarting: boolean
  private next = new Map<number, Command>()
  // First arrival on the host's clock, less the round trip measured then.
  // The maximum 24-command window cannot alias two live entries here.
  private readonly origin = new Float64Array(32)
  private high = 0
  private last: Command | null = null
  private started = false
  private recoverUntil = -1
  private missing = 0
  private previous = 0
  private jitter = 0
  private mean = 0
  private batch = 2
  private budget = 12
  private refilled = 0

  constructor(resetTick = -1) {
    this.restarting = resetTick >= 0
    this.lastPacket = resetTick
  }

  allow(tick: number) {
    this.budget = Math.min(12, this.budget + (tick - this.refilled) * 90 / TICK)
    this.refilled = tick
    if (this.budget < 1) return false
    this.budget--
    return true
  }

  accept(batch: Batch, tick: number, measured: number) {
    const commands = batch.commands, end = commands[commands.length - 1].seq
    if (end <= this.ack || end > this.ack + 60) return false
    // A long gap can outlive every redundant copy. Retire the missing
    // prefix permanently, without spending a single extra simulation turn.
    // The packet budget can split a single returning burst over a few steps.
    if ((!this.high && this.restarting) || this.missing > 6 || end > this.ack + 24) this.recoverUntil = tick + 6
    if (tick <= this.recoverUntil && end > this.ack + 8) {
      this.ack = end - 8
      if (!this.next.has(this.ack + 1)) this.ack = Math.max(this.ack, commands[0].seq - 1)
      for (const seq of this.next.keys()) if (seq <= this.ack) this.next.delete(seq)
    }
    // The newest echoed snapshot made the trip in this time, allowing
    // another two steps for snapshot cadence and scheduling.
    const age = tick - batch.tick + 2
    const rtt = Number.isFinite(measured) ? Math.round(clamp(Math.min(measured, age * 1000 / TICK), 0, 4095)) : 0
    if (end > this.high) {
      const elapsed = this.high ? tick - this.lastPacket : 0
      const fresh = end - this.high
      if (elapsed) {
        this.jitter += (Math.min(8, Math.abs(elapsed - fresh)) - this.jitter) * .1
        this.batch += (fresh - this.batch) * .07
      }
      this.lastPacket = tick
      this.high = end
      this.rtt = rtt
    }
    for (const c of commands) {
      if (c.seq <= this.ack || this.next.has(c.seq)) continue
      this.origin[c.seq & 31] = tick - Math.min(age, rtt * TICK / 1000)
      this.next.set(c.seq, c)
    }
    return true
  }

  take(tick: number): Command | null {
    if (!this.next.size && !this.started) return null
    const cushion = Math.min(6, (this.rtt ? 2 : 1) + this.jitter * 1.4)
    if (!this.started) {
      if (this.next.size < Math.ceil(cushion) + 1 && tick - this.lastPacket < 4) return null
      this.started = true
      // Refill promptly on a reset. Treat a whole frame as a peak, or
      // a slow display gets asked to slow down again before filling a gap.
      this.mean = this.restarting ? (this.next.size + 1) * .5 : this.next.size
    }
    this.mean += (this.next.size - this.mean) * .025
    const target = cushion + (this.batch + 1) * .5
    this.rate = Math.round(clamp((target - this.mean) * 9, -60, 45))
    let c = this.next.get(this.ack + 1)
    if (!c && ++this.missing > 3 && this.next.size) {
      // A gap outlived all redundant copies. Retire it permanently.
      c = this.next.get(Math.min(...this.next.keys()))
    }
    if (!c) {
      if (!this.last || this.missing > 6) return null
      const held = Button.jump | Button.slide
      return { ...this.last, seq: -1, buttons: this.last.buttons & held, tool: -1, view: tick }
    }
    this.missing = 0
    this.ack = c.seq
    this.next.delete(c.seq)
    // Time actually spent waiting is implicit in the first arrival. Commands
    // queued behind this one can never move its window further into the past.
    const expected = this.origin[c.seq & 31] - 2
    const oldest = Math.max(0, tick - rewind, expected - 2, this.previous)
    c.view = clamp(c.view, oldest, Math.max(oldest, Math.min(tick, expected + 2)))
    this.previous = c.view
    this.last = c
    return c
  }
}
