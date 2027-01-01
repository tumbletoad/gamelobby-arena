// The rules and the machine. The host and every browser run this file, so it holds plain numbers and no chance of its own.
import type { Level, MapSim, Rules, RulesOptions } from '../../src/map/contract.ts'
import type { World } from '../../src/sim/world.ts'
import type { Runner } from '../../src/sim/types.ts'
import { TICK } from '../../src/sim/tuning.ts'
import data from './generated/level.json' with { type: 'json' }
import { column, wheels } from './plan.ts'

/** How long each part of a ride takes, in steps of 1/120 s. */
export const clock = { warn: 3 * TICK, rise: 3 * TICK, stay: 2 * TICK, sink: 4 * TICK }
export const top = clock.warn + clock.rise, whole = top + clock.stay + clock.sink
/** Points of one runner. The score table says them too. */
export const worth = { ride: 1 }
const part = (value: number) => Math.min(1, Math.max(0, value))

/** Height of the column's top, `since` steps after the call. */
export function height(since: number): number {
  const t = part((since - clock.warn) / clock.rise) - part((since - top - clock.stay) / clock.sink)
  return column.low + column.travel * t * t * (3 - 2 * t)
}

/** Whether a runner stands on the column, or is just above it. */
const aboard = (r: Runner, since: number) => Math.abs(r.x) < column.half + 0.4 && Math.abs(r.z) < column.half + 0.4 && r.y > height(since) - 0.5

function rules({ settings, slots }: RulesOptions): Rules {
  const goal = Number(settings.goal) || 5, limit = (Number(settings.minutes) || 8) * 60 * TICK
  /** Everybody knows these numbers. `called` is the step of the last call, `end` the last step of the round. */
  const state = { called: -whole, end: 0 }
  const points: number[] = Array(slots).fill(0)

  return {
    state, points, teamPoints: [],
    // How finely each number is sent. Steps are whole.
    fields: { called: 1, end: 1 },
    announcements: ['call', 'top'],
    // The core writes the score and the clock from this.
    score: { goal, unit: 'rides', ends: 'end' },
    targets: wheels.map(([x, y, z], id) => ({ id, x, y, z, radius: 0.8 })),

    machine(tick, out) {
      Object.assign(out.poses[0], { x: 0, y: height(tick - state.called) - column.low, z: 0, yaw: 0 })
    },

    rammed(target, runner, world) {
      if (!world.live || world.tick < state.called + whole) return
      state.called = world.tick
      world.announce('call', target, ...wheels[target], runner.slot)
    },

    step(world: World) {
      state.end ||= world.tick + limit
      if (world.tick !== state.called + top) return
      for (const r of world.runners) {
        if (!r.alive || !aboard(r, top)) continue
        points[r.slot] += worth.ride
        world.announce('top', points[r.slot], r.x, r.y, r.z, r.slot)
      }
    },

    outcome(world) {
      const best = Math.max(...points), first = points.indexOf(best)
      if (best < goal && world.tick < state.end) return null
      if (first === points.lastIndexOf(best)) return { winner: first }
      // Even. The next ride decides, for one more minute.
      return world.tick < state.end + 60 * TICK ? null : { winner: null }
    },

    /** Where bots want to be. A higher value matters more. */
    goals(world, runner) {
      const since = world.tick - state.called
      // Get on while it waits, and then stay on.
      if (since < clock.warn || (since < top && aboard(runner, since))) return [{ x: 0, y: height(since), z: 0, radius: 1.6, value: 16, act: 'hold' }]
      if (since < whole) return []
      return wheels.map(([x, y, z]) => ({ x, y, z, radius: 1.6, value: 8, act: 'ram' }))
    },
  }
}

export const sim: MapSim = { id: 'starter', teams: 0, level: data as unknown as Level, rules }

/** Moments of the machine in which bots learn their ways: at rest, at the galleries and at the top. */
export const scenes = [whole, clock.warn + clock.rise / 2, top].map(since => ({ state: { called: -since } }))
