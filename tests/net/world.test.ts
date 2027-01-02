import { test } from 'node:test'
import assert from 'node:assert/strict'
import { press, put, start } from '../sim/yard.ts'
import { Button } from '../../src/sim/types.ts'
import { snap } from '../../src/sim/math.ts'
import { rewind } from '../../src/sim/tuning.ts'

test('fractional history samples have the same timestamp during and between steps', () => {
  const w = start()
  const r = put(w, 0, 0, 0, 0)
  const seen: number[] = [0]
  w.rules.step = () => {
    seen.push(r.x)
    if (w.tick > 2) {
      assert.equal(w.at(0, w.tick - .5).x, (seen[w.tick - 1] + r.x) / 2)
      assert.equal(w.at(0, w.tick - 2).x, seen[w.tick - 2])
    }
  }
  for (let i = 0; i < 80; i++) {
    w.step([press({ right: 1 })])
    if (i > rewind) {
      assert.equal(w.at(0, w.tick - 2.5).x, (seen[w.tick - 2] + seen[w.tick - 3]) / 2)
      assert.equal(w.at(0, 0).x, seen[w.tick - rewind])
      assert.equal(w.at(0, w.tick - 2.5, w.tick - 4, w.tick - 2).x, seen[w.tick - 4] + (seen[w.tick - 2] - seen[w.tick - 4]) * 0.75)
      // Two pictures that are not around the view do not count.
      assert.equal(w.at(0, w.tick - 2.5, w.tick - 90, w.tick).x, w.at(0, w.tick - 2.5).x)
      assert.equal(w.at(0, w.tick - 2.5, w.tick - 9, w.tick - 5).x, w.at(0, w.tick - 2.5).x)
    }
  }
})

test('pickup belongs to its taker, a waiting slot cannot tag later events', () => {
  const w = start([-1, -1])
  put(w, 0, 10, 0, 0, { shield: 60, shieldWait: 1 })
  w.step([press({ seq: 11 }), press({ seq: 25 })])
  assert.equal(w.events.find(e => e.type === 'shield-return')?.seq, undefined)
  assert.equal(w.events.find(e => e.type === 'pickup')?.seq, 11)
})

test('projectile velocities stay on the grid through gravity and bounces', () => {
  const w = start()
  put(w, 0, 0, 0, 0)
  let bounced = false
  for (let i = 0; i < 150; i++) {
    w.step([press({ yaw: 12345, buttons: i ? 0 : Button.charge })])
    const p = w.projectiles[0]
    for (const v of [p.vx, p.vy, p.vz]) assert.equal(v, snap(v))
    bounced ||= p.bounces > 0
  }
  assert.ok(bounced)
})
