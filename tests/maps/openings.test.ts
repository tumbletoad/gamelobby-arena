import assert from 'node:assert/strict'
import { test } from 'node:test'
import game from '../../game.json' with { type: 'json' }
import { modes, simFor } from '../../src/map/modes.ts'
import { maps } from '../../src/maps.ts'
import { createRandom } from '../../src/sim/random.ts'
import { World } from '../../src/sim/world.ts'
import { empty } from '../../tools/map-check.ts'

for (const { id, maxPlayers } of game.maps) if (!maps.get(id)!.sim.practice) for (const mode of [undefined, ...Object.keys(modes)]) test(`${id}${mode ? ' as ' + mode : ''} deals starts out of sight of every enemy, also for a later round`, () => {
  const original = maps.get(id)!.sim, sim = simFor(original, mode), { level } = original, sided = level.spawns.filter(spot => spot.team >= 0)
  // Teams open where the sides of the map open, everybody else where people return.
  const first = !mode ? undefined : !sim.teams || !sided.length ? level.free ?? level.spawns : sided.some(spot => spot.opening) ? sided.filter(spot => spot.opening) : sided
  // The last ones once left two teams on Heliostat in view of each other.
  for (const seed of [...Array.from({ length: 30 }, (_, i) => i + 1), 121, 847, 894, 1524]) {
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

test('uneven sides on Heliostat open the next round out of sight of one another', () => {
  const sim = simFor(maps.get('heliostat')!.sim, 'team-deathmatch')
  // Slots 2 and 7 could see each other on the first deal after the restart.
  const world = new World(sim, { teams: [0, 1, 0, 1, 0, 1, 1, 1], settings: {}, random: createRandom(194) })
  world.step([])
  world.restart(600)
  for (const a of world.runners) for (const b of world.runners) {
    if (world.enemies(a, b)) assert.ok(!world.space.shows(a, b), `slot ${a.slot} sees ${b.slot}`)
  }
})

test('every start of every map has something solid in the middle of its view, as the map check asks', () => {
  const faults = game.maps.flatMap(({ id, maxPlayers }) => [undefined, ...Object.keys(modes)].flatMap(mode => {
    const name = id + (mode ? ' as ' + mode : ''), sim = simFor(maps.get(id)!.sim, mode), world = new World(sim, { teams: Array.from({ length: maxPlayers }, (_, i) => sim.teams ? i % sim.teams : -1), settings: {}, random: createRandom(1) })
    world.step([])
    assert.ok(world.spawns.length, `${name} has no start to ask`)
    return world.spawns.filter(({ at, yaw }) => empty(world.space, at, yaw)).map(({ at, yaw }) => `${name}: ${at} at ${yaw}`)
  }))
  assert.deepEqual(faults, [])
})
