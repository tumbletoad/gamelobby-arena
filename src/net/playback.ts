import { ANGLE_STEPS, clamp, wrapYaw } from '../sim/math.ts'
import type { Runner } from '../sim/types.ts'
import { body, DT, move, TICK } from '../sim/tuning.ts'
import { forecast, rewind } from './commands.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import type { Space } from '../sim/space.ts'
import type { VisibleRunner, NetStats } from './client.ts'
import type { Snapshot } from './snapshot.ts'

export const stepMs = 1000 / TICK
/** Keep the packet's forward allowance independent from our display policy. */
const projection = Math.min(forecast, TICK / 10)

export class Clock {
  private origin = 0
  private last = 0
  private period = 2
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
      this.period = 2
    }
    this.last = origin
  }

  advance(now: number, elapsed: number, latest: number, predicted: number, stats: NetStats) {
    if (elapsed > 0) this.period += .15 * (clamp(elapsed / stepMs, .5, 6) - this.period)
    const remote = (now - this.origin) / stepMs
    // This picture serves the next frame's entire input batch. Reserve that time
    // and the host's queue before spending spare time on interpolation.
    // Reserve three quarters of one frame. A two-step allowance avoids
    // forecasting a reversal just to correct a torso-width timing error.
    const budget = Math.min(4 - this.period, remote - predicted + rewind - .75 * this.period + 2)
    const delay = Math.min(budget, 2 + Math.min(4, 1.5 * stats.jitterMs / stepMs))
    stats.delayMs = Math.max(0, delay * stepMs)
    const limit = Math.min(projection, 3 + stats.rttMs / (2 * stepMs) + Math.max(0, this.period - 2))
    this.view = Math.max(this.view, Math.min(latest + limit, remote - delay))
    return this.view
  }
}

const floor = createTrace()

function pose(r: Runner, other: Runner, f: number): VisibleRunner {
  const turn = ANGLE_STEPS
  const angle = ((other.yaw - r.yaw + turn * 1.5) % turn) - turn * .5
  const near = f < .5 ? r : other
  return {
    slot: r.slot, team: r.team, alive: r.alive,
    x: r.x + (other.x - r.x) * f,
    y: r.y + (other.y - r.y) * f,
    z: r.z + (other.z - r.z) * f,
    eye: r.eye + (other.eye - r.eye) * f,
    vx: near.vx, vy: near.vy, vz: near.vz, yaw: wrapYaw(r.yaw + angle * f), pitch: r.pitch + (other.pitch - r.pitch) * f,
    low: near.low, grounded: near.grounded, sliding: near.sliding, water: near.water, tool: near.tool,
    tether: near.tether, tetherX: near.tetherX, tetherY: near.tetherY, tetherZ: near.tetherZ,
  }
}

function project(r: VisibleRunner, prior: Runner | undefined, dt: number, space: Space) {
  let dx = r.vx * dt, dz = r.vz * dt
  let dy = r.vy * dt - (r.grounded || r.water || r.tether ? 0 : .5 * move.gravity * dt * dt)
  // Infer a continuing turn from two ground samples. Never continue a sudden
  // knockback as if it were held acceleration.
  if (prior?.alive && prior.grounded && r.grounded && !r.sliding) {
    const ax = (r.vx - prior.vx) / (2 * DT), az = (r.vz - prior.vz) / (2 * DT)
    const rate = Math.hypot(ax, az)
    if (rate > move.run && rate <= move.run * (move.acceleration + move.friction)) {
      const vx = r.vx + ax * dt, vz = r.vz + az * dt
      const scale = Math.min(1, move.run / (Math.hypot(vx, vz) || 1))
      dx = (r.vx + vx * scale) * .5 * dt
      dz = (r.vz + vz * scale) * .5 * dt
    }
  }
  // Slide once along the first contact. In particular, landing must not stop
  // all horizontal motion just because a capsule touched the ground.
  const h = (r.low ? body.low : body.tall) / 2
  for (let pass = 0; pass < 2; pass++) {
    const { t, nx, ny, nz } = space.sweep(floor, r.x, r.y + h, r.z, r.x + dx, r.y + h + dy, r.z + dz,
      body.half, h, body.half, Blocks.runners)
    r.x += dx * t; r.y += dy * t; r.z += dz * t
    if (t === 1) break
    const into = dx * nx + dy * ny + dz * nz
    dx = (dx - nx * into) * (1 - t)
    dy = (dy - ny * into) * (1 - t)
    dz = (dz - nz * into) * (1 - t)
  }
}

// A pose sent early for a crossing is not permission to invent a peek.
// The last authoritative torso must be visible from the actual camera.
function exposed(space: Space, self: Runner, r: VisibleRunner) {
  return space.sees(self.x, self.y + self.eye, self.z, r.x, r.y + (r.low ? .54 : 1.18), r.z)
}

function follow(r: VisibleRunner, prior: VisibleRunner, dt: number, speed: number) {
  const dx = r.x - prior.x, dy = r.y - prior.y, dz = r.z - prior.z
  const distance = Math.hypot(dx, dy, dz)
  // Follow measured speed with 3 m/s of catch-up. Do not spend the full
  // velocity of a newly confirmed impulse correcting a speculative picture.
  const limit = dt * (Math.max(move.run, speed) + 3)
  if (distance <= limit) return
  const part = limit / distance
  r.x = prior.x + dx * part
  r.y = prior.y + dy * part
  r.z = prior.z + dz * part
}

export function playback(self: Runner, view: number, history: Map<number, Snapshot>, latest: Snapshot, space: Space,
  last?: readonly VisibleRunner[], dt = 0) {
  let a: Snapshot | undefined, b = latest
  for (const s of history.values()) {
    if (s.liveFrom !== latest.liveFrom) continue
    if (s.tick <= view && (!a || s.tick > a.tick)) a = s
    if (s.tick > view && s.tick < b.tick) b = s
  }
  a ??= b
  const f = b.tick === a.tick ? 0 : clamp((view - a.tick) / (b.tick - a.tick), 0, 1)
  const extra = clamp(view - latest.tick, 0, projection) * DT
  const previous = history.get(latest.tick - 2)
  const span = Math.max(2, 2 * Math.round(dt * TICK / 2))
  const earlier = history.get(a.tick - span)
  const runners: VisibleRunner[] = []
  for (const r of a.runners) {
    const i = r.slot, bit = 1 << i
    if (i === self.slot) { runners.push(self); continue }
    if (!(a.visible & bit)) continue
    const next = b.runners[i]
    const interpolate = (b.visible & bit) && b.tick - a.tick <= 12 && next.alive === r.alive &&
      Math.abs(r.x - next.x) + Math.abs(r.y - next.y) + Math.abs(r.z - next.z) < 3
    const runner = pose(r, interpolate ? next : r, f)
    if (r.alive && (extra || last)) {
      const clear = exposed(space, self, r)
      if (clear && extra) project(runner, previous?.liveFrom === latest.liveFrom ? previous.runners[i] : undefined, extra, space)
      const prior = last?.find(p => p.slot === i)
      const before = earlier?.runners[i]
      const travel = before ? Math.hypot(before.x - r.x, before.y - r.y, before.z - r.z) : 0
      const speed = travel * TICK / span
      if (prior?.alive && (!before || (before.alive && travel < 3))) {
        follow(runner, prior, dt, extra ? Math.min(speed, 11) : speed)
      }
      if (!clear && exposed(space, self, runner)) {
        runner.x = r.x; runner.y = r.y; runner.z = r.z
      }
    }
    runners.push(runner)
  }
  for (const r of runners) if (r.grounded) {
    r.surface = space.ray(floor, r.x, r.y + .1, r.z, r.x, r.y - .3, r.z, Blocks.runners).solid?.surface ?? null
  }
  return runners
}
