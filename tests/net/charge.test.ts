import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Prediction } from '../../src/net/predict.ts'
import { capture, packSnapshot, unpackSnapshot } from '../../src/net/snapshot.ts'
import { Button } from '../../src/sim/types.ts'
import { tools } from '../../src/sim/tuning.ts'
import { course, degrees, press, put, start } from '../sim/yard.ts'

function charge(owner: number, seq = 70, teams = [0, 0]) {
  const w = start(teams)
  w.tick = 599
  const p = new Prediction(course, teams, {}, 0)
  const me = put(w, 0, 0, .004, 0)
  put(w, 1, 0, .004, 0)
  w.launch(w.runners[owner], press({ seq }), 'charge', 0, 0, me.eye, -1.5, 0, 0, 0)
  w.step([])
  const restore = () => {
    const s = { ...capture(w), epoch: 1, visible: (1 << w.runners.length) - 1 }
    const bytes = packSnapshot(s, 0, w.rules.fields)
    const decoded = unpackSnapshot(bytes, 0, w, new Map())!
    p.restore(decoded)
    return decoded
  }
  return { w, p, me, restore }
}

test('two teammates shooting one charge predict the shot but the host decides who gets pushed', () => {
  const { w, p, me, restore } = charge(1)
  assert.equal(restore().projectiles[0].seq, -1)
  const shot = press({ seq: 76, buttons: Button.fire })
  const events = p.run(shot)
  assert.ok(events.some(e => e.type === 'shot'))
  assert.ok(events.some(e => e.type === 'explode' && e.kind === 'charge'))
  assert.equal(p.projectiles.length, 0)
  assert.equal(p.self.vz, 0)
  assert.equal(p.self.shield, me.shield)
  // Tick 601 gives the other runner the first shot. A teammate gets no splash.
  w.step([shot, shot])
  assert.ok(w.runners[1].vz > 1)
  assert.equal(me.vz, 0)
  assert.deepEqual(p.self, me)
})

test('the shooter gets the confirmed push from a foreign charge', () => {
  const { w, p, me, restore } = charge(1)
  restore()
  const shot = press({ seq: 76, buttons: Button.fire })
  p.run(shot)
  assert.equal(p.self.vz, 0)
  w.step([shot])
  assert.ok(me.vz > 1)
  assert.ok(me.shield < p.self.shield)
  restore()
  assert.deepEqual(p.self, me)
})

test('a local charge jump stays immediate from either the fuse or the shot', () => {
  for (const fuse of [true, false]) {
    const { w, p, me, restore } = charge(0)
    if (fuse) Object.assign(w.projectiles[0], { age: tools.charge.life - 1, y: .25 })
    assert.equal(restore().projectiles[0].seq, 70)
    const c = press({ seq: 76, buttons: fuse ? 0 : Button.fire })
    const events = p.run(c)
    assert.ok(events.some(e => e.type === 'explode' && e.kind === 'charge'))
    assert.ok(p.self.vz > 1)
    if (fuse) assert.ok(p.self.vy > 1)
    w.step([c])
    assert.deepEqual(p.self, me)
  }
})

test('a charge taken with Ram or kept through a resync is still ours', () => {
  for (const ram of [true, false]) {
    const { w, p, me, restore } = ram ? charge(1) : charge(0, -1)
    if (ram) w.shove(me, press(), 0, 0, -1)
    const returned = restore().projectiles[0]
    assert.equal(returned.owner, 0)
    assert.equal(returned.seq, -1)
    const shot = press({ seq: 76, buttons: Button.fire })
    p.run(shot)
    assert.ok(p.self.vz > 1)
    w.step([shot])
    assert.deepEqual(p.self, me)
  }
})

test('shooting a foreign charge stays immediate without a teammate', () => {
  for (const teams of [[-1, -1], [0, 1], [0, 1, 1]]) {
    const { w, p, me, restore } = charge(1, 70, teams)
    for (let i = 1; i < teams.length; i++) put(w, i, 8 * i, .004, 0)
    restore()
    const shot = press({ seq: 76, buttons: Button.fire })
    p.run(shot)
    assert.ok(p.self.vz > 1)
    assert.ok(p.self.shield < me.shield)
    w.step([shot])
    assert.deepEqual(p.self, me)
  }
})

test('a rival who shoots our charge first wins the confirmed hit', () => {
  const { w, p, me, restore } = charge(0, 70, [0, 1])
  // Slot 1 shoots across our line of fire and acts first on tick 601.
  put(w, 1, .9, .004, -1.5)
  restore()
  const shot = press({ seq: 76, buttons: Button.fire })
  p.run(shot)
  assert.ok(p.self.vz > 1)
  w.step([shot, press({ yaw: degrees(90), buttons: Button.fire })])
  assert.ok(w.events.some(e => e.type === 'hit' && e.cause === 'charge' && e.slot === 0 && e.attacker === 1))
  assert.ok(me.shield < p.self.shield)
  restore()
  assert.deepEqual(p.self, me)
})

test('a chain judges the rivet and each charge independently', () => {
  const { w, p, restore } = charge(1)
  const foreign = w.projectiles[0]
  foreign.x = .8
  const rivet = { ...foreign, id: 2, kind: 'rivet' as const, x: 0, owner: 0, seq: 71, age: tools.riveter.alt.fuse }
  const own = { ...foreign, id: 3, x: -.8, owner: 0, seq: 72 }
  w.projectiles.push(rivet, own)
  restore()
  const shot = press({ seq: 76, buttons: Button.fire })
  const events = p.run(shot)
  assert.equal(events.filter(e => e.type === 'explode').length, 3)
  assert.equal(events.filter(e => e.type === 'hit' && e.cause === 'riveter').length, 1)
  assert.equal(events.filter(e => e.type === 'hit' && e.cause === 'charge').length, 1)
  assert.ok(p.self.vx > 1)
  w.step([shot])
  assert.equal(w.events.filter(e => e.type === 'hit' && e.slot === 0 && e.cause === 'charge').length, 2)
  assert.ok(w.runners[0].shield < p.self.shield)
})
