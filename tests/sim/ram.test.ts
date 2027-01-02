import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ram, vitals } from '../../src/sim/tuning.ts'
import { Button } from '../../src/sim/types.ts'
import { degrees, press, put, start } from './yard.ts'

test('the last ten steps remember a tap, a hold still spends only one Ram', () => {
  for (const early of [0, 1, 5, 10, 11]) for (const held of [false, true]) {
    const w = start([-1])
    const r = put(w, 0, 0, 0, 0, { ramWait: early + 1, chargeWait: early + 1 })
    const uses: number[] = []
    for (let i = 0; i <= early + ram.wait + 2; i++) {
      const buttons = !i || held ? Button.ram | Button.charge : 0
      w.step([press({ buttons })])
      if (i < early) assert.equal(r.ramQueued, early <= 10)
      if (w.events.some(e => e.type === 'ram')) uses.push(i)
      if (early) assert.ok(!w.events.some(e => e.type === 'throw'))
    }
    assert.deepEqual(uses, early <= 10 ? [early] : [], `${early} early, held ${held}`)
    assert.equal(r.ramQueued, false)
  }
})

test('a missing command cannot release a held Ram, even at the end of the next wait', () => {
  const w = start([-1]), r = put(w, 0, 0, 0, 0)
  const hold = () => press({ buttons: Button.ram })
  w.step([hold()])
  assert.ok(w.events.some(e => e.type === 'ram'))
  for (let i = 1; i <= ram.wait + 5; i++) {
    w.step([i === ram.wait - 3 || i === ram.wait + 1 ? null : hold()])
    assert.ok(!w.events.some(e => e.type === 'ram'))
  }
  assert.equal(r.ramWait, 0)
  w.step([press()])
  w.step([hold()])
  assert.ok(w.events.some(e => e.type === 'ram'))
})

test('a queued Ram uses the new aim and view for the wheel, projectile and runner together', () => {
  const w = start()
  const a = put(w, 0, 0, 0, 0, { ramWait: 6 }), b = put(w, 1, 0, 0, 6)
  const pulls: number[] = []
  w.rules.targets.push({ id: 8, x: 0, y: a.eye, z: -2, radius: .3 })
  w.rules.rammed = id => { assert.equal(id, 8); pulls.push(w.tick) }
  const away = degrees(180)
  w.step([press({ yaw: away, buttons: Button.ram })])
  w.step([press({ yaw: away })])
  w.step([press({ yaw: away, buttons: Button.ram })])
  w.step([press({ yaw: away })])
  put(w, 1, 0, 0, -2.35)
  w.launch(b, press(), 'charge', 0, .4, a.eye, -1.4, 0, 0, 0)
  w.step([press({ yaw: away })])
  assert.deepEqual(pulls, [])
  const shot = w.projectiles[0]
  assert.equal(shot.owner, 1)
  // Only the picture of step five puts the other runner in reach.
  put(w, 1, 0, 0, 6)
  w.step([press({ view: 5 })])
  assert.ok(w.events.some(e => e.type === 'ram' && e.on === 'target'))
  assert.equal(b.shield, vitals.shield - ram.damage)
  assert.equal(shot.owner, 0)
  assert.ok(shot.vz < 0)
  assert.equal(a.ramWait, ram.wait)
  assert.equal(a.ramQueued, false)
  for (let i = 0; i <= ram.wait; i++) w.step([])
  assert.deepEqual(pulls, [6])
})

test('a death or a new round ends the request, and a button held through spawn stays blocked', () => {
  for (const restart of [false, true]) {
    const w = start([-1]), r = put(w, 0, 0, 0, 0, { ramWait: 6 })
    const hold = () => press({ buttons: Button.ram })
    w.step([hold()])
    assert.ok(r.ramQueued)
    if (restart) w.restart(2)
    else {
      w.kill(r, null, 'machine')
      assert.equal(r.ramQueued, false)
      while (!r.alive) w.step([hold()])
    }
    assert.equal(r.ramQueued, false)
    for (let i = 0; i < 15; i++) {
      w.step([i === 6 ? null : hold()])
      assert.ok(!w.events.some(e => e.type === 'ram'))
    }
    w.step([press()])
    w.step([hold()])
    assert.ok(w.events.some(e => e.type === 'ram'))
  }
})

test('a map that lets the wait run faster, as in the light of Heliostat, leaves no request behind', () => {
  for (let wait = 1; wait <= 24; wait++) for (let at = 0; at < 8; at++) {
    const w = start([-1]), r = put(w, 0, 0, 0, 0, { ramWait: wait })
    w.rules.affect = r => { r.ramWait = Math.max(0, r.ramWait - 2) }
    let uses = 0
    for (let i = 0; i < 16; i++) {
      w.step([press({ buttons: i === at ? Button.ram : 0 })])
      if (w.events.some(e => e.type === 'ram')) uses++
      assert.ok(!r.ramQueued || r.ramWait > 0)
    }
    assert.equal(uses, wait - 3 * (at + 1) <= ram.buffer ? 1 : 0, `${wait} steps, pressed at ${at}`)
  }
})
