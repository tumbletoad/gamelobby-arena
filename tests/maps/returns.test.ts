import assert from 'node:assert/strict'
import { test } from 'node:test'
import game from '../../game.json' with { type: 'json' }
import { simFor } from '../../src/map/modes.ts'
import { maps } from '../../src/maps.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { body, TICK } from '../../src/sim/tuning.ts'
import { World } from '../../src/sim/world.ts'
import { degrees, press, put } from '../sim/yard.ts'

/**
 * Places with a good look and a shorter way straight ahead: so many seconds are free, and lead so far. The same after half a turn.
 * Sluice: the quay ends 14.5 m from the runner, before the floating stair. The door of the duct leaves no longer line.
 * Counterweight: two boxes stand beside the way to the tower. No line leads past both and shows the front ramp.
 */
const shorter = [
  { id: 'sluice', at: [36.8, 0, 15.3], seconds: 1.75, metres: 12 },
  { id: 'counterweight', at: [21.5, 0, 4.6], seconds: 1.5, metres: 8 },
]

for (const { id } of game.maps) {
  const { sim } = maps.get(id)!, { free } = sim.level
  if (free) test(`${id}: whoever returns when only kills count looks far into the arena and can run straight on`, () => {
    const faults: string[] = [], hit = createTrace()
    for (const { at, yaw } of free) {
      const world = new World(simFor(sim, 'deathmatch'), { teams: [-1], settings: {}, random: createRandom(3), countdown: 0 }), { space } = world
      const [x, y, z] = at, eye = y + body.eye, a = yaw * Math.PI / 180, wrong = (what: string) => faults.push(`${at} at ${yaw}: ${what}`)
      world.step([])
      space.ray(hit, x, eye, z, x - Math.sin(a) * 60, eye, z - Math.cos(a) * 60, Blocks.sight)
      if (hit.t === 1) wrong('looks out of the arena')
      else if (hit.t * 60 < 12) wrong(`sees no farther than ${(hit.t * 60).toFixed(1)} m`)

      const { seconds, metres } = shorter.find(s => s.id === id && s.at.every((v, i) => v === Math.abs(at[i]))) ?? { seconds: 2, metres: 13 }
      const r = put(world, 0, x, y + 0.02, z)
      let floor = r.y, fell = 0, wet = false
      for (let i = 0; i < seconds * TICK; i++) {
        world.step([press({ yaw: degrees(yaw), forward: 1 })])
        // A ramp or a stair that leads down is no fall: the feet stay on it.
        if (r.grounded) floor = r.y
        fell = Math.max(fell, floor - r.y)
        if (r.water) wet = true
      }
      const far = Math.hypot(r.x - x, r.z - z)
      if (!r.alive || fell > 0.1) wrong(`falls ${fell.toFixed(1)} m within ${seconds} s`)
      if (wet) wrong('runs into the water')
      if (far < metres) wrong(`comes no farther than ${far.toFixed(1)} m in ${seconds} s`)
    }
    assert.deepEqual(faults, [])
  })
}
