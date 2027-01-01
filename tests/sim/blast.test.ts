import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Button } from '../../src/sim/types.ts'
import { press, put, start } from './yard.ts'

test('the runner who shoots a charge takes its blast and spares teammates', () => {
  const w = start([0, 0, 1])
  w.tick = 599
  const shooter = put(w, 0, 0, .004, 0)
  const friend = put(w, 1, 1, .004, -1.5)
  const opponent = put(w, 2, -1, .004, -1.5)
  w.launch(friend, press({ seq: 70 }), 'charge', 0, 0, shooter.eye, -1.5, 0, 0, 0)
  w.step([])
  const shield = shooter.shield
  w.step([press({ buttons: Button.fire })])
  assert.equal(w.projectiles.length, 0)
  assert.ok(shooter.vz > 1 && shooter.shield < shield)
  assert.equal(friend.vx, 0)
  assert.equal(friend.shield, shield)
  assert.ok(opponent.vx < -1 && opponent.shield < shield)
  const hits = w.events.flatMap(e => e.type === 'hit' && e.cause === 'charge' ? [[e.attacker, e.slot]] : [])
  assert.deepEqual(hits, [[0, 0], [0, 2]])
})
