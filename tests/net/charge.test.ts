import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Interest } from '../../src/net/interest.ts'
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

test('a guest just behind the thrower lets the departing charge keep its speed', () => {
  const teams = [-1, -1], w = start(teams), guest = new Prediction(course, teams, {}, 0)
  w.tick = 599
  const me = put(w, 0, 0, .004, .05)
  put(w, 1, 0, .004, 0)
  w.step([press(), press({ buttons: Button.charge })])
  assert.equal(w.projectiles[0].leaves, 1)
  const common = capture(w)
  const s = { ...common, projectiles: [] }
  new Interest(() => {}).filter(w, me, s, [], common.projectiles)
  guest.restore(unpackSnapshot(packSnapshot(s, 0, w.rules.fields), 0, w, new Map())!)
  // Step two starts inside the guest. The speed matters for the position on step three.
  for (let i = 0; i < 2; i++) {
    const c = press()
    w.step([c])
    guest.run(c)
    assert.equal(w.projectiles[0].vz, -tools.charge.speed)
    assert.equal(guest.projectiles[0].vz, w.projectiles[0].vz)
    assert.equal(guest.projectiles[0].z, w.projectiles[0].z)
  }
  assert.equal(guest.projectiles[0].leaves, 0)
})

test('a shot discloses only the receiving runner’s overlap, even in a shared sample', () => {
  const { w } = charge(1, 70, [-1, -1, -1, -1])
  const s = { ...capture(w), visible: 15 }, shot = s.projectiles[0]
  const send = (slot: number) => packSnapshot(s, slot, w.rules.fields)
  const ordinary = send(0), bystander = send(3)
  shot.leaves = 1
  const onlyMe = send(0)
  shot.leaves = 5
  assert.deepEqual(send(0), onlyMe)
  assert.deepEqual(send(3), bystander)
  assert.equal(onlyMe.length, ordinary.length)
  for (const slot of [0, 1, 2, 3]) {
    const seen = unpackSnapshot(send(slot), slot, w, new Map())!.projectiles[0]
    assert.equal(seen.stuck, -1)
    assert.equal(seen.leaves ?? 0, 5 & (1 << slot))
  }
  assert.equal(shot.leaves, 5)
})

test('a recycled sample and a delta both forget an overlap that ended', () => {
  const { w } = charge(1, 70, [0, 1])
  w.projectiles[0].leaves = 1
  const first = { ...capture(w), visible: 3 }, reuse = capture(w)
  const before = unpackSnapshot(packSnapshot(first, 0, w.rules.fields), 0, w, new Map())!
  w.step([]); w.step([])
  delete w.projectiles[0].leaves
  const next = capture(w, reuse)
  next.visible = 3
  assert.equal(next.projectiles[0].leaves, undefined)
  const packet = packSnapshot(next, 0, w.rules.fields, first)
  const after = unpackSnapshot(packet, 0, w, new Map([[before.tick, before]]))!
  assert.equal(before.projectiles[0].leaves, 1)
  assert.equal(after.projectiles[0].leaves, undefined)
})

test('of two teammates who shoot one charge the first one flies, and the other lands where the host has them', () => {
  const { w, p, me, restore } = charge(1)
  assert.equal(restore().projectiles[0].seq, -1)
  const shot = press({ seq: 76, buttons: Button.fire })
  const events = p.run(shot)
  assert.ok(events.some(e => e.type === 'shot'))
  assert.ok(events.some(e => e.type === 'explode' && e.kind === 'charge'))
  assert.equal(p.projectiles.length, 0)
  // Nobody here can know that the other one was first. Waiting for the host cost more in 96 matches than this rare push that never was.
  assert.ok(p.self.vz > 1)
  // Tick 601 gives the other runner the first shot. A teammate gets no splash.
  w.step([shot, shot])
  assert.ok(w.runners[1].vz > 1)
  assert.equal(me.vz, 0)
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

test('shooting a foreign charge is immediate, a teammate\'s included', () => {
  for (const teams of [[-1, -1], [0, 1], [0, 1, 1], [0, 0], [0, 0, 1]]) {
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

test('a chain of a rivet and two charges counts every one at once', () => {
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
  assert.equal(events.filter(e => e.type === 'hit' && e.cause === 'charge').length, 2)
  w.step([shot])
  assert.equal(w.events.filter(e => e.type === 'hit' && e.slot === 0 && e.cause === 'charge').length, 2)
  const me = w.runners[0]
  assert.equal(p.self.shield, me.shield)
  assert.equal(p.self.health, me.health)
  // The snapshot rounds the places of the charges.
  assert.ok(Math.hypot(p.self.vx - me.vx, p.self.vy - me.vy, p.self.vz - me.vz) < .01)
})
