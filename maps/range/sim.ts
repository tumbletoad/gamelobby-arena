// The rules of the yard. There is nothing to win: targets stand or walk, one wheel changes which, and whatever lies here comes back.
import type { Level, MapSim, Rules, RulesOptions } from '../../src/map/contract.ts'
import { TICK, vitals } from '../../src/sim/tuning.ts'
import data from './generated/level.json' with { type: 'json' }
import { wheel } from './plan.ts'
import { createTargets, place } from './targets.ts'

/** A target that fell stands at its post again after this long. Its fall can be seen, and nobody waits for it. */
export const back = TICK * 0.8

function rules({ level, settings, slots, players = slots }: RulesOptions): Rules {
  /** `walk` is 1 while the targets walk, `turned` the step in which somebody last rammed the wheel. */
  const state = { walk: settings.targets === 'walk' ? 1 : 0, turned: -1000 }
  const targets = createTargets(players), isTarget = (slot: number) => slot >= players
  const [x, y, z] = wheel.at
  return {
    state, fields: { walk: 1, turned: 1 },
    announcements: ['wheel'],
    points: Array(slots).fill(0), teamPoints: [],
    targets: [{ id: 0, x, y, z, radius: wheel.radius }],
    machine() {},

    rammed(_, runner, world) {
      state.walk = 1 - state.walk
      state.turned = world.tick
      world.announce('wheel', state.walk, x, y, z, runner.slot)
    },

    start(r) {
      // Players always begin behind the rack, so they find the tools without looking.
      if (!isTarget(r.slot)) return level.spawns[r.slot % level.spawns.length]
      targets.begin(r)
      return place(targets.postOf(r))
    },
    respawn: ({ slot }) => isTarget(slot) ? back : vitals.respawn,
    steer: (r, world) => targets.steer(r, world, state.walk === 1),

    step(world) {
      for (const r of world.runners) {
        if (!isTarget(r.slot) || !r.alive) continue
        // The first shot at a fresh one counts.
        r.safeLeft = 0
        // Whoever is left alone until the shield is back is whole again, so the next test starts from the same place.
        if (r.shield >= vitals.shield) r.health = vitals.health
      }
    },
    outcome: () => null,
    goals: () => [],
  }
}

export const sim: MapSim = { id: 'range', teams: 0, seats: 4, practice: true, level: data as unknown as Level, rules }
