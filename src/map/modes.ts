import type { MapSim, Rules, RulesOptions, Spawn } from './contract.ts'
import { TICK, steps } from '../sim/tuning.ts'

/** The ways to play that every map has beside its own, by their id in the lobby, with their number of teams. */
export const modes: Readonly<Record<string, number>> = { deathmatch: 0, 'team-deathmatch': 2 }

/** Equal on top at the end: the next one to lead wins. A draw when this passes too. */
const overtime = steps(90)

/** A map for one way to play. Without `mode` it is the map with its own rules. */
export function simFor(map: MapSim, mode?: string): MapSim {
  if (mode === undefined) return map
  const teams = Object.hasOwn(modes, mode) ? modes[mode] : undefined
  if (teams === undefined) throw new RangeError('Unknown way to play')
  return { ...map, teams, spawns: starts(map, teams), rules: options => kills(map, teams, options) }
}

/** Teams open on their own sides, if the map has sides. Everybody returns wherever it is safe. */
function starts({ level }: MapSim, teams: number): Spawn[] {
  const free = level.free ?? level.spawns.map(({ at, yaw }) => ({ at, yaw, team: -1 }))
  if (!teams || !level.spawns.some(s => s.team >= 0)) return free
  const marked = level.spawns.some(s => s.opening)
  return [...level.spawns.filter(s => !marked || s.opening).map((s): Spawn => ({ ...s, opening: true })), ...free]
}

/** One point for each kill, with the machine of the map at rest. */
function kills(map: MapSim, teams: number, options: RulesOptions): Rules {
  const { settings, slots } = options, { state, fields, machine, affect } = (map.rest ?? map.rules)(options)
  // The lobby offers the same.
  const goal = Math.max(1, Math.round(Number(settings.kills) || (teams ? 25 : 15)))
  const limit = Math.round((Number(settings.minutes) || 10) * 60 * TICK)
  // The step at which time is up. The map does not know this name.
  state.until = 0
  const self: Rules = {
    state, fields: { ...fields, until: 1 }, machine, affect,
    points: Array(slots).fill(0),
    teamPoints: Array(teams).fill(0),
    score: { goal, unit: goal > 1 ? 'kills' : 'kill', ends: 'until' },
    targets: [],
    step({ tick }) { state.until ||= tick + limit },
    died(_, killer) {
      if (!killer) return
      self.points[killer.slot]++
      if (teams) self.teamPoints[killer.team]++
    },
    outcome({ tick, runners }) {
      const sides = teams ? self.teamPoints : self.points, best = Math.max(...sides), first = sides.indexOf(best), even = first !== sides.lastIndexOf(best)
      // Two got there in the same step. Then time is up now, and the same rule decides.
      if (even && best >= goal) state.until = Math.min(state.until, tick)
      const up = tick >= state.until
      // Who practises has nobody to win against.
      if (runners.every(r => teams ? r.team === runners[0].team : r === runners[0])) return up ? { winner: null } : null
      if (best < goal && !up) return null
      if (!even) return { winner: first }
      return tick >= state.until + overtime ? { winner: null } : null
    },
    // The map asks for nothing, so it is about the others.
    goals: () => [],
  }
  return self
}
