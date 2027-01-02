import { PITCH_LIMIT, clamp } from '../sim/math.ts'
import type { Command } from '../sim/types.ts'
import { mixed } from '../sim/tuning.ts'
import { Bits } from './bits.ts'

export interface Batch {
  epoch: number
  /** Last decoded snapshot and a bit for each of the preceding 32 snapshots. */
  tick: number
  mask: number
  commands: Command[]
}

/** A command can only acknowledge a snapshot the host still has. */
export const retention = 96
export const repeat = 12
/** Maximum forward projection encoded in a command, in simulation steps. */
export const forecast = 18
export { rewind } from '../sim/tuning.ts'

export function packInput(batch: Batch): Uint8Array {
  const b = new Bits()
  b.uint(8, 0xa3)
  b.uint(16, batch.epoch)
  b.uint(24, batch.tick)
  b.uint(32, batch.mask)
  b.uint(24, batch.commands[0].seq)
  b.uint(4, batch.commands.length)
  let prev: Command | undefined
  for (const c of batch.commands) {
    if (!prev || b.flag(c.yaw !== prev.yaw || c.pitch !== prev.pitch)) {
      b.uint(20, c.yaw)
      b.uint(19, c.pitch + PITCH_LIMIT)
    }
    if (!prev || b.flag(c.forward !== prev.forward || c.right !== prev.right || c.buttons !== prev.buttons || c.tool !== prev.tool)) {
      b.uint(2, c.forward + 1)
      b.uint(2, c.right + 1)
      b.uint(6, c.buttons)
      b.uint(3, c.tool + 1)
    }
    if (!prev || b.flag(c.view !== prev.view)) {
      // Repeated commands may predate a long gap in the downlink. The server
      // independently clamps their view to its much shorter rewind window.
      const age = clamp(batch.tick - c.view, -forecast, Math.min(batch.tick, 128))
      b.uint(16, forecast * 256 + Math.round(age * 256))
    }
    prev = c
  }
  return b.packet()
}

/** Validate the whole datagram before changing any peer state. */
export function unpackInput(data: Uint8Array): Batch | null {
  if (!(data instanceof Uint8Array) || data.length > 120 || data.length < 22) return null
  try { return read(new Bits(data)) } catch { return null }
}

function read(b: Bits): Batch | null {
  if (b.uint(8) !== 0xa3) return null
  const epoch = b.uint(16), tick = b.uint(24), mask = b.uint(32)
  const first = b.uint(24), count = b.uint(4)
  if (!first || !tick || !count || count > repeat) return null
  const commands: Command[] = []
  let yaw = 0, pitch = 0, forward = 0, right = 0, buttons = 0, tool = -1, view = 0
  for (let i = 0; i < count; i++) {
    if (!i || b.flag()) { yaw = b.uint(20); pitch = b.uint(19) - PITCH_LIMIT }
    if (!i || b.flag()) { forward = b.uint(2) - 1; right = b.uint(2) - 1; buttons = b.uint(6); tool = b.uint(3) - 1 }
    if (!i || b.flag()) view = tick + forecast - b.uint(16) / 256
    if (pitch > PITCH_LIMIT || forward > 1 || right > 1 || tool > 4 || view < Math.max(0, tick - 128)) return null
    commands.push({ seq: first + i, yaw, pitch, forward, right, buttons, tool, view })
  }
  b.end()
  return { epoch, tick, mask, commands }
}

interface Picture { tick: number; visible: number }
/** Notes between which two pictures a command saw the others. `known` gives those that arrived before the newest. */
export function between(c: Command, newest: Picture, known: (tick: number) => Picture | undefined): void {
  for (let tick = newest.tick - 2, to = newest; c.view < to.tick && tick >= newest.tick - 64; tick -= 2) {
    const from = known(tick)
    if (!from) continue
    if (tick <= c.view) { if (to.tick - tick <= mixed) { c.from = tick; c.to = to.tick; c.visible = to.visible }; return }
    to = from
  }
}
