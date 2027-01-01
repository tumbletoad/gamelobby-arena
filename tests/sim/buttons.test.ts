import assert from 'node:assert/strict'
import { test } from 'node:test'
import { take } from '../../src/sim/hands.ts'
import { ram, tools } from '../../src/sim/tuning.ts'
import { Button, Tool } from '../../src/sim/types.ts'
import { degrees, press, put, start } from './yard.ts'

test('one hold throws one charge through a gap, then a release arms another', () => {
  for (const gap of [null, press({ seq: -1 })]) {
    const w = start([-1]), r = put(w, 0, 0, 0, 0)
    const hold = () => press({ buttons: Button.charge })
    w.step([hold()])
    assert.equal(r.charges, 1)
    for (let i = 1; i < tools.charge.wait; i++) w.step([hold()])
    w.step([gap])
    w.step([hold()])
    assert.equal(r.charges, 1)
    w.step([press()])
    w.step([hold()])
    assert.equal(r.charges, 0)
  }
})

test('a gap cannot repeat a detonation', () => {
  const w = start([-1]), tool = Tool.piledriver
  const r = put(w, 0, 0, 0, 0, { tool, toolNext: tool, owned: 31 })
  r.ammo[tool] = 8
  let requests = 0
  w.detonate = () => { requests++ }
  const hold = () => press({ buttons: Button.alt })
  w.step([hold()])
  w.step([null])
  w.step([hold()])
  assert.equal(requests, 1)
  w.step([press()])
  w.step([hold()])
  assert.equal(requests, 2)
})

test('a held jump cannot buffer another in mid-air after a missing step', () => {
  const w = start([-1]), r = put(w, 0, 0, 0, 0)
  const hold = () => press({ buttons: Button.jump })
  w.step([hold()])
  assert.ok(r.vy > 0)
  w.step([null])
  w.step([hold()])
  assert.equal(r.hop, 0)
  w.step([press()])
  w.step([hold()])
  assert.ok(r.hop > 0)
})

test('a gap across the start neither fires a weapon nor turns a hold into a press', () => {
  const w = start([-1]), r = put(w, 0, 0, 0, 0)
  w.liveFrom = 2
  const hold = () => press({ buttons: Button.charge | Button.fire })
  w.step([hold()])
  w.step([null])
  w.step([null])
  assert.equal(r.charges, 2)
  assert.ok(!w.events.some(e => e.type === 'fire'))
  w.step([hold()])
  assert.equal(r.charges, 2)
  assert.ok(w.events.some(e => e.type === 'fire'))
})

test('a whole life or round can pass without input but a held trigger stays blocked', () => {
  for (const buttons of [Button.fire, Button.alt, Button.charge, Button.ram]) for (const fall of [true, false]) {
    const w = start([-1]), r = put(w, 0, 0, 0, 0)
    w.step([press({ buttons })])
    w.step([null])
    if (fall) {
      r.y = -30
      w.step([null])
      for (let i = 0; i < 300 && !r.alive; i++) w.step([null])
    } else w.restart(2)
    assert.ok(r.alive)
    w.step([null]); w.step([null])
    w.step([press({ buttons })])
    assert.equal(r.blocked, buttons)
    assert.ok(!w.events.some(e => e.type === 'throw' || e.type === 'ram' || e.type === 'fire'))
    w.step([press()])
    w.step([press({ buttons })])
    assert.ok(w.events.some(e => e.type === 'throw' || e.type === 'ram' || e.type === 'fire'))
  }
})

test('a missed draw waits for the next real aim, but never overrides a release or a queued switch', () => {
  for (const gap of [null, press({ seq: -1 })]) for (const length of [1, 9]) {
    for (const end of ['grab', 'release', 'swap', 'miss']) {
      const w = start([-1]), r = put(w, 0, 15, 0, 0, { owned: 31 })
      r.ammo[Tool.arc] = r.ammo[Tool.piledriver] = 8
      let detonations = 0
      w.detonate = () => { detonations++ }
      w.step([press({ tool: Tool.arc })])
      const alt = () => press({ buttons: Button.alt, yaw: degrees(-90) })
      for (let i = 1; i < tools.swap; i++) {
        w.step([press({ buttons: Button.alt, tool: end === 'swap' && i === 3 ? Tool.piledriver : -1 })])
      }
      assert.equal(r.toolWait, 1)
      for (let i = 0; i < length; i++) {
        w.step([gap])
        assert.equal(r.tether, false)
        assert.ok(!w.events.some(e => e.type === 'dry'))
      }
      if (end === 'swap') assert.equal(r.tool, Tool.piledriver)
      w.step([end === 'release' ? press() : end === 'miss' ? press({ buttons: Button.alt }) : alt()])
      assert.equal(r.tether, end === 'grab')
      assert.equal(w.events.some(e => e.type === 'dry'), end === 'miss')
      w.step([end === 'release' ? press() : alt()])
      assert.equal(r.tether, end === 'grab')
      assert.ok(!w.events.some(e => e.type === 'dry' || (e.type === 'tether' && e.on)))
      assert.equal(detonations, 0)
    }
  }
})

test('a held Ram or empty charge does not fire when its wait ends or a pickup refills it during a gap', () => {
  const w = start([-1]), r = put(w, 0, 0, 0, 0, { charges: 0 })
  const hold = () => press({ buttons: Button.ram | Button.charge })
  w.step([hold()])
  assert.ok(w.events.some(e => e.type === 'ram'))
  for (let i = 1; i < ram.wait; i++) w.step([hold()])
  w.step([null])
  assert.equal(r.ramWait, 0)
  assert.ok(take(r, 'charges'))
  w.step([hold()])
  assert.ok(!w.events.some(e => e.type === 'ram' || e.type === 'throw'))
  w.step([press()])
  w.step([hold()])
  assert.ok(w.events.some(e => e.type === 'ram'))
  assert.ok(w.events.some(e => e.type === 'throw'))
})
