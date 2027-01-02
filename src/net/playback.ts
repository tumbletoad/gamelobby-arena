import { ANGLE_STEPS, clamp, wrapYaw } from '../sim/math.ts'
import type { Runner } from '../sim/types.ts'
import { body, DT, mixed, move, TICK } from '../sim/tuning.ts'
import { forecast, rewind } from './commands.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import type { Space } from '../sim/space.ts'
import type { VisibleRunner, NetStats } from './client.ts'
import type { Snapshot } from './snapshot.ts'

export const stepMs = 1000 / TICK
/** Parts of a step that a command can name. Every picture shows one of these moments, so the host looks back to the very same one. */
const moments = 256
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
    this.view = Math.max(this.view, Math.round(Math.min(latest + limit, remote - delay) * moments) / moments)
    return this.view
  }
}

const floor = createTrace()

/** A runner between two pictures, `f` of the way from one to the other. */
export function pose(r: Runner, other: Runner, f: number): VisibleRunner {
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
    tether: near.tether, tetherX: near.tetherX, tetherY: near.tetherY, tetherZ: near.tetherZ, safeLeft: near.safeLeft, shield: near.shield,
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
    if (rate > move.run && rate <= move.start + move.turn) {
      const vx = r.vx + ax * dt, vz = r.vz + az * dt
      const scale = Math.min(1, move.run / (Math.hypot(vx, vz) || 1))
      dx = (r.vx + vx * scale) * .5 * dt
      dz = (r.vz + vz * scale) * .5 * dt
    }
  }
  // Slide once along the first contact. In particular, landing must not stop
  // all horizontal motion just because a capsule touched the ground.
  const h = (r.low ? body.low : r.eye + body.crown) / 2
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
  return space.sees(self.x, self.y + self.eye, self.z, r.x, r.y + r.eye * .7, r.z)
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
  const extra = clamp(view - latest.tick, 0, projection) * DT
  const previous = history.get(latest.tick - 2)
  const runners: VisibleRunner[] = []
  for (const r of a.runners) {
    const i = r.slot, bit = 1 << i
    if (i === self.slot) { runners.push(self); continue }
    if (!(a.visible & bit)) continue
    const next = b.runners[i]
    const interpolate = (b.visible & bit) && b.tick - a.tick <= mixed && next.alive === r.alive &&
      Math.abs(r.x - next.x) + Math.abs(r.y - next.y) + Math.abs(r.z - next.z) < 3
    const runner = pose(r, interpolate ? next : r, f)
    // The host rewinds the body but checks protection now, and a hit is told
    // at once, so the shield is as it is now as well. A hidden slot
    // says nothing, and a nearby respawn may have skipped the dead picture.
    if (r.alive) {
      const current = latest.runners[i], life = a.tally[i].deaths
      if ((latest.visible & bit) && current.alive && latest.tally[i].deaths === life) { runner.safeLeft = current.safeLeft; runner.shield = current.shield }
      else if (b.tally[i].deaths !== life) { runner.safeLeft = r.safeLeft; runner.shield = r.shield }
    }
    // Display the pose for this view. Limiting the distance from the last
    // picture would leave a shoved runner behind the host's hit volume.
    if (r.alive && extra && exposed(space, self, r)) {
      project(runner, previous?.liveFrom === latest.liveFrom ? previous.runners[i] : undefined, extra, space)
    }
    runners.push(runner)
  }
  tread(runners, space)
  return runners
}

/** Finds out what everybody stands on, for the sound of their steps. */
export function tread(runners: readonly VisibleRunner[], space: Space) {
  for (const r of runners) if (r.grounded) {
    r.surface = space.ray(floor, r.x, r.y + .1, r.z, r.x, r.y - .3, r.z, Blocks.runners).solid?.surface ?? null
  }
}
