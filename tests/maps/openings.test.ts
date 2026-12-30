import assert from 'node:assert/strict'
import { test } from 'node:test'
import game from '../../game.json' with { type: 'json' }
import { maps } from '../../src/maps.ts'
import { createRandom } from '../../src/sim/random.ts'
import { World } from '../../src/sim/world.ts'

for (const { id, maxPlayers } of game.maps) test(`${id} deals starts out of sight of every enemy, also for a later round`, () => {
  const { sim } = maps.get(id)!
  for (let seed = 1; seed <= 30; seed++) {
    const world = new World(sim, { teams: Array.from({ length: maxPlayers }, (_, i) => sim.teams ? i % sim.teams : -1), settings: {}, random: createRandom(seed) })
    const look = (when: string) => {
      for (const a of world.runners) for (const b of world.runners) if (world.enemies(a, b)) assert.ok(!world.space.shows(a, b), `${when} ${seed}: ${[a.x, a.y, a.z]} sees ${[b.x, b.y, b.z]}`)
    }
    world.step([])
    look('match')
    world.restart(600)
    look('round after match')
  }
})
