import { ANGLE_STEPS, clamp, wrapYaw } from '../sim/math.ts'
import type { Runner } from '../sim/types.ts'
import { body, DT, rewind, TICK } from '../sim/tuning.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import type { Space } from '../sim/space.ts'
import type { VisibleRunner, NetStats } from './client.ts'
import type { Snapshot } from './snapshot.ts'

export const stepMs = 1000 / TICK

export class Clock {
  private origin = 0
  private last = 0
  private lead = 0
  view = 0

  observe(tick: number, previous: number, now: number, stats: NetStats) {
    const origin = now - tick * stepMs
    if (previous) {
      stats.jitterMs += .1 * (Math.min(50, Math.abs(origin - this.last)) - stats.jitterMs)
      stats.loss += .05 * (1 - 2 / (tick - previous) - stats.loss)
      this.origin += clamp(origin - this.origin, -25, 25) * .1
    } else {
      this.origin = origin
      this.view = 0
    }
    this.last = origin
    // As the return trip approaches the rewind limit spend the interpolation
    // margin first, then lead by at most two steps on a steady connection.
    const budget = rewind * stepMs - stats.rttMs - 5 * stepMs
    const delay = clamp(budget, -2 * stepMs, 2 * stepMs) + Math.min(4 * stepMs, 1.5 * stats.jitterMs)
    stats.delayMs = Math.max(0, delay)
    this.lead = Math.max(0, -delay)
  }

  advance(now: number, latest: number, delay: number) {
    this.view = Math.max(this.view, Math.min(latest + 3, (now - this.origin - delay + this.lead) / stepMs))
    return this.view
  }
}

const floor = createTrace()

function pose(r: Runner, other: Runner, f: number, extra: number): VisibleRunner {
  const turn = ANGLE_STEPS
  const angle = ((other.yaw - r.yaw + turn * 1.5) % turn) - turn * .5
  const near = f < .5 ? r : other
  return {
    slot: r.slot, team: r.team, alive: r.alive,
    x: r.x + (other.x - r.x) * f + r.vx * extra,
    y: r.y + (other.y - r.y) * f + r.vy * extra,
    z: r.z + (other.z - r.z) * f + r.vz * extra,
    eye: r.eye + (other.eye - r.eye) * f,
    vx: near.vx, vy: near.vy, vz: near.vz, yaw: wrapYaw(r.yaw + angle * f), pitch: r.pitch + (other.pitch - r.pitch) * f,
    low: near.low, grounded: near.grounded, sliding: near.sliding, water: near.water, tool: near.tool,
    tether: near.tether, tetherX: near.tetherX, tetherY: near.tetherY, tetherZ: near.tetherZ,
  }
}

export function playback(self: Runner, view: number, history: Map<number, Snapshot>, latest: Snapshot, space: Space) {
  let a: Snapshot | undefined, b = latest
  for (const s of history.values()) {
    if (s.liveFrom !== latest.liveFrom) continue
    if (s.tick <= view && (!a || s.tick > a.tick)) a = s
    if (s.tick > view && s.tick < b.tick) b = s
  }
  a ??= b
  const f = b.tick === a.tick ? 0 : clamp((view - a.tick) / (b.tick - a.tick), 0, 1)
  const extra = clamp(view - latest.tick, 0, 3) * DT
  const runners: VisibleRunner[] = []
  for (const r of a.runners) {
    const i = r.slot, bit = 1 << i
    if (i === self.slot) { runners.push(self); continue }
    if (!(a.visible & bit)) continue
    const next = b.runners[i]
    const interpolate = (b.visible & bit) && b.tick - a.tick <= 12 && next.alive === r.alive &&
      Math.abs(r.x - next.x) + Math.abs(r.y - next.y) + Math.abs(r.z - next.z) < 3
    let flight = extra
    if (extra && r.alive) {
      const h = (r.low ? body.low : body.tall) / 2
      flight *= space.sweep(floor, r.x, r.y + h, r.z, r.x + r.vx * extra, r.y + h + r.vy * extra, r.z + r.vz * extra,
        body.half, h, body.half, Blocks.runners).t
    }
    runners.push(pose(r, interpolate ? next : r, f, flight))
  }
  for (const r of runners) if (r.grounded) {
    r.surface = space.ray(floor, r.x, r.y + .1, r.z, r.x, r.y - .3, r.z, Blocks.runners).solid?.surface ?? null
  }
  return runners
}
