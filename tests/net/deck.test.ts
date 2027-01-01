import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MapSim } from '../../src/map/contract.ts'
import { Prediction } from '../../src/net/predict.ts'
import { capture, packSnapshot, unpackSnapshot } from '../../src/net/snapshot.ts'
import { flight } from '../../src/sim/projectiles.ts'
import { course, plainRules, press, put, start } from '../sim/yard.ts'

// Grid units a step: a deck of Counterweight that rises with 2.6 metres a second, a piston of Sluice that sinks with 1.4.
for (const step of [22, -12]) test(`a guest sees its own charge ride a deck that ${step > 0 ? 'rises' : 'sinks'} exactly as the host does`, () => {
  const map: MapSim = { ...course, rules: options => ({ ...plainRules(options), machine(tick, out) { Object.assign(out.poses[0], { x: 0, y: 2 + step / 1024 * Math.max(0, tick - 600), z: 50 }); out.water[0] = 3 } }) }
  const world = start([-1, -1], map), guest = new Prediction(map, [-1, -1], {}, 0)
  world.tick = 599
  put(world, 1, 30, 0, 30)
  world.launch(put(world, 0, 334 / 1024, 2 + 4 / 1024, 50, { ride: 0 }), press({ seq: 70 }), 'charge', 0, 0, 2 + 126 / 1024, 50, 0, 0, 0)
  world.step([])
  // Old enough to meet its thrower from the next step on.
  Object.assign(world.projectiles[0], { x: 0, y: 2 + 126 / 1024, z: 50, vx: 0, vy: 0, vz: 0, age: 29 })
  put(world, 0, 334 / 1024, 2 + 4 / 1024, 50, { ride: 0 })
  const restore = () => guest.restore(unpackSnapshot(packSnapshot({ ...capture(world), epoch: 1, visible: 3 }, 0, world.rules.fields), 0, world, new Map())!)
  const seen = ({ projectiles: [p] }: Pick<typeof world, 'projectiles'>) => [p.x, p.y, p.z, p.vx, p.vy, p.vz, p.age, p.bounces]
  for (let i = 0; i < 24; i++) {
    if (i % 8 === 0) restore()
    const command = press({ seq: 71 + i })
    // Half a step is drawn, and may not change what follows.
    const { projectiles: [drawn], machine } = guest.picture(0.5, command), half = drawn.y - machine.poses[0].y - flight.charge.radius
    assert.ok(half >= 0, `half step ${i}: ${half.toFixed(3)} m above the deck`)
    guest.run(command); world.step([command])
    assert.deepEqual(seen(guest), seen(world), `step ${i}`)
    const above = world.projectiles[0].y - world.space.machine.poses[0].y - flight.charge.radius
    assert.ok(above >= 0, `step ${i}: ${above.toFixed(3)} m above the deck`)
  }
})
