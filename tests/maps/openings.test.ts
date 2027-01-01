import assert from 'node:assert/strict'
import { test } from 'node:test'
import game from '../../game.json' with { type: 'json' }
import { modes, simFor } from '../../src/map/modes.ts'
import { maps } from '../../src/maps.ts'
import { createRandom } from '../../src/sim/random.ts'
import { World } from '../../src/sim/world.ts'

for (const { id, maxPlayers } of game.maps) for (const mode of [undefined, ...Object.keys(modes)]) test(`${id}${mode ? ' as ' + mode : ''} deals starts out of sight of every enemy, also for a later round`, () => {
  const original = maps.get(id)!.sim, sim = simFor(original, mode), { level } = original, sided = level.spawns.filter(spot => spot.team >= 0)
  // Teams open where the sides of the map open, everybody else where people return.
  const first = !mode ? undefined : !sim.teams || !sided.length ? level.free ?? level.spawns : sided.some(spot => spot.opening) ? sided.filter(spot => spot.opening) : sided
  for (let seed = 1; seed <= 30; seed++) {
    const world = new World(sim, { teams: Array.from({ length: maxPlayers }, (_, i) => sim.teams ? i % sim.teams : -1), settings: {}, random: createRandom(seed) })
    const look = (when: string) => {
      for (const r of world.runners) {
        assert.ok(r.alive, `${when} ${seed}: slot ${r.slot} is there`)
        assert.ok(world.runners.every(o => o === r || Math.hypot(o.x - r.x, o.y - r.y, o.z - r.z) > 1.3), `${when} ${seed}: slot ${r.slot} stands in somebody`)
        const spot = first?.find(({ at }) => Math.hypot(r.x - at[0], r.y - at[1], r.z - at[2]) < 0.1)
        if (first) assert.ok(spot && (spot.team === -1 || spot.team === r.team), `${when} ${seed}: slot ${r.slot} is where its side opens`)
      }
      for (const a of world.runners) for (const b of world.runners) if (world.enemies(a, b)) assert.ok(!world.space.shows(a, b), `${when} ${seed}: ${[a.x, a.y, a.z]} sees ${[b.x, b.y, b.z]}`)
    }
    world.step([])
    look('match')
    world.restart(600)
    look('round after match')
  }
})
