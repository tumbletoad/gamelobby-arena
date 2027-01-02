import { Blocks, createTrace } from '../sim/solids.ts'
import type { Space } from '../sim/space.ts'
import type { Runner } from '../sim/types.ts'
import { Tool } from '../sim/types.ts'
import { TICK, gravity, tools } from '../sim/tuning.ts'
import { has } from '../sim/hands.ts'
import type { Ability } from './skill.ts'

// Which tool for which distance, and how a thrown thing flies.

/** Straight lines between measured points. */
function between(points: readonly (readonly [number, number])[], x: number): number {
  if (x <= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i], [x0, y0] = points[i - 1]
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
  }
  return points[points.length - 1][1]
}

// Shares of the full damage that bots land on somebody who dodges, by distance.
// Measured with `node tools/play/arms.ts`. Measure again after a change to the hand or the senses.
const steady = [[3, 1], [12, 0.95], [25, 0.92], [40, 0.85]] as const
const pellets = [[3, 0.83], [5, 0.75], [8, 0.56], [11, 0.2], [14, 0.08], [24, 0.05], [27, 0]] as const
/** Somebody close crosses the view too fast for one careful shot. */
const line = [[3, 0.55], [8, 0.7], [15, 0.9], [25, 1]] as const
/** By seconds of flight, so it holds for any speed. */
const blast = [[0.1, 0.57], [0.17, 0.53], [0.26, 0.45], [0.4, 0.31], [0.55, 0.21], [0.85, 0.11], [1.3, 0.06]] as const

/** Damage to expect from each tool within the next moment. Waiting for a slow tool counts against it. `bare`: their shield is off. */
export function promise(r: Runner, tool: number, far: number, skill: Ability, grounded: boolean, bare: boolean): number {
  if (!has(r, tool)) return 0
  const horizon = 1.3
  const swap = tool === r.tool ? 0 : tools.swap / TICK + 0.05
  const begin = Math.max(r.toolWait / TICK, r.ready[tool] / TICK - swap) + swap
  const time = horizon - begin
  if (time <= 0) return 0
  const share = skill.shares[tool]
  const shots = (wait: number) => 1 + time / (wait / TICK) * 0.9
  switch (tool) {
    case Tool.riveter: {
      const { near, far: limit, farDamage, damage, wait } = tools.riveter
      const each = damage + (farDamage - damage) * Math.max(0, Math.min(1, (far - near) / (limit - near)))
      return each * share * between(steady, far) * time / (wait / TICK)
    }
    case Tool.breaker: return tools.breaker.damage * 9 * share * between(pellets, far) * shots(tools.breaker.wait)
    case Tool.arc: return far > tools.arc.range - 0.7 ? 0 : (bare ? tools.arc.damage : (tools.arc.suck[0] + tools.arc.suck[1]) / 2) * share * TICK / tools.arc.wait * time
    // Easier against somebody on the floor.
    // Very near it hurts its owner as well.
    case Tool.piledriver: return tools.piledriver.damage * share * between(blast, far / tools.piledriver.speed) * (grounded ? 1.05 : 0.75) * (far < 3.5 ? 0.6 : 1) * shots(tools.piledriver.wait)
    case Tool.plumbline: return tools.plumbline.damage * share * between(line, far) * shots(tools.plumbline.wait)
    default: return 0
  }
}

/** From where to where each tool is at its best. Riveter and Piledriver are good almost anywhere. */
const place = [[0, 0], [0, 3.5], [4, 13.3], [0, 0], [11, 99]] as const
/** Whether a tool is made for this distance. */
export const suits = (tool: number, far: number) => far >= place[tool][0] && far < place[tool][1]

/** Range each tool wants. */
export const wanted = [13, 3.4, 8, 10, 30]

export interface Shot { x: number; y: number; z: number; time: number }

/** Where to aim so that something of a given speed meets a moving target. */
export function meet(ex: number, ey: number, ez: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, speed: number, out: Shot): Shot {
  let t = Math.sqrt((x - ex) ** 2 + (y - ey) ** 2 + (z - ez) ** 2) / speed
  for (let i = 0; i < 3; i++) {
    out.x = x + vx * t; out.y = y + vy * t; out.z = z + vz * t
    t = Math.sqrt((out.x - ex) ** 2 + (out.y - ey) ** 2 + (out.z - ez) ** 2) / speed
  }
  out.time = t
  return out
}

const trace = createTrace()
/** Where a charge bursts that leaves the hand like this, foreseen with the bounces. */
export function burst(space: Space, r: Runner, ey: number, yaw: number, pitch: number, out: Shot): Shot {
  const { speed, lift, life, bounce } = tools.charge, step = 3 / TICK, flat = Math.cos(pitch) * speed
  let x = r.x, y = ey, z = r.z
  let vx = -Math.sin(yaw) * flat + r.vx * 0.5, vy = Math.sin(pitch) * speed + lift + Math.max(0, r.vy) * 0.3, vz = -Math.cos(yaw) * flat + r.vz * 0.5
  for (let t = 0; t < life; t += 3) {
    vy -= gravity * step
    const dx = vx * step, dy = vy * step, dz = vz * step
    const hit = space.sweep(trace, x, y, z, x + dx, y + dy, z + dz, 0.12, 0.12, 0.12, Blocks.shots)
    x += dx * hit.t; y += dy * hit.t; z += dz * hit.t
    if (hit.t === 1) continue
    const into = vx * hit.nx + vy * hit.ny + vz * hit.nz
    vx = (vx - 2 * into * hit.nx) * bounce; vy = (vy - 2 * into * hit.ny) * bounce; vz = (vz - 2 * into * hit.nz) * bounce
    if (Math.abs(vy) < 1.1 && hit.ny > 0.7) vy = 0
    if (Math.abs(vx) + Math.abs(vy) + Math.abs(vz) < 0.6) break
  }
  out.x = x; out.y = y; out.z = z; out.time = life / TICK
  return out
}
