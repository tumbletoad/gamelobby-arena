import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Prediction } from '../../src/net/predict.ts'
import { Interest } from '../../src/net/interest.ts'
import { capture, packSnapshot, unpackSnapshot } from '../../src/net/snapshot.ts'
import { Button, Tool } from '../../src/sim/types.ts'
import { rewind, vitals } from '../../src/sim/tuning.ts'
import { course, degrees, pitchDegrees, press, put, start } from '../sim/yard.ts'

test('only a real release rearms an attack held through respawn, including during replay', () => {
  for (const buttons of [Button.fire, Button.alt, Button.ram, Button.charge]) {
    const w = start([-1])
    const r = put(w, 0, 0, 0, 0)
    w.rules.respawn = () => rewind
    w.kill(r, null, 'machine')
    for (let i = 0; i <= rewind; i++) w.step([i === rewind ? null : press({ buttons })])
    assert.ok(r.alive)
    const s = capture(w)
    s.visible = 1
    const predicted = new Prediction(course, [-1], {}, 0)
    predicted.restore(unpackSnapshot(packSnapshot(s, 0, w.rules.fields), 0, w, new Map())!)
    for (let t = 1; t <= vitals.safe + 3; t++) {
      const cmd = press(t === 3 ? { seq: -1 } : { buttons })
      w.step([cmd])
      predicted.run(cmd)
      for (const world of [w, predicted]) {
        assert.equal(world.runners[0].safeLeft, Math.max(0, vitals.safe - t))
        assert.ok(!world.events.some(e => e.type === 'fire' || e.type === 'ram' || e.type === 'throw'))
      }
    }
    for (const cmd of [press(), press({ buttons })]) { w.step([cmd]); predicted.run(cmd) }
    for (const world of [w, predicted]) {
      assert.ok(world.events.some(e => e.type === 'fire' || e.type === 'ram' || e.type === 'throw'))
    }
  }
})

test('protected runners take no contact, impulse, hit mark or accuracy credit', () => {
  const w = start()
  const a = put(w, 0, 0, 0, 0), b = put(w, 1, 0, 0, -2, { safeLeft: 60 })
  w.step([press({ buttons: Button.fire | Button.ram })])
  w.hurt(b, 250, a, 'charge', 10, 4, 0)
  assert.ok(!w.events.some(e => e.type === 'hit' || (e.type === 'shot' && e.victim === 1) ||
    (e.type === 'ram' && e.on === 'runner')))
  assert.deepEqual([b.vx, b.vy, b.vz, w.tally[0].hits], [0, 0, 0, 0])
  w.launch(a, press(), 'puck', 0, 0, 1, -1.5, 0, 0, -60)
  w.step([])
  assert.equal(w.tally[0].hits, 0)
  assert.equal(w.projectiles.length, 1)
  const s = capture(w)
  s.visible = 3
  const p = new Prediction(course, [-1, -1], {}, 0)
  p.restore(unpackSnapshot(packSnapshot(s, 0, w.rules.fields), 0, w, new Map())!)
  assert.notEqual(p.shove(p.self, press(), 0, 0, -1), 'runner')
})

test('an attack ends protection for the next step, also against what flies', () => {
  const w = start()
  const a = put(w, 0, 0, 0, 0), b = put(w, 1, 0, 0, -2, { safeLeft: 60 })
  const puck = () => w.launch(a, press(), 'puck', 0, 0, 1, -1.5, 0, 0, -60)
  puck()
  w.step([null, press({ buttons: Button.fire })])
  assert.equal(b.safeLeft, 0)
  assert.ok(!w.events.some(e => e.type === 'hit'))
  w.projectiles = []
  puck()
  w.step([])
  assert.ok(w.events.some(e => e.type === 'hit' && e.slot === 1))
})

test('the own blast throws a protected runner and does no harm', () => {
  const w = start()
  const r = put(w, 0, 0, 0, 0, { safeLeft: 60, owned: 9, ammo: [0, 0, 0, 5, 0], tool: Tool.piledriver, toolNext: Tool.piledriver })
  w.step([press({ buttons: Button.fire, pitch: pitchDegrees(-89) })])
  let up = 0
  for (let i = 0; i < 40; i++) { r.safeLeft = 2; w.step([press({ pitch: pitchDegrees(-89) })]); up = Math.max(up, r.y) }
  assert.ok(up > 1, String(up))
  assert.equal(r.shield, vitals.shield)
})

for (const kind of ['rifle', 'fragment']) test('one finishing contact for simultaneous shots from two people with ' + kind, () => {
  const w = start([-1, -1, -1])
  put(w, 0, 0, 0, 3)
  put(w, 1, 0, 0, -3)
  put(w, 2, 0, 0, 0, { health: 1, shield: 0 })
  if (kind === 'rifle') {
    w.step([press({ buttons: Button.fire }), press({ buttons: Button.fire, yaw: degrees(180) })])
    assert.equal(w.events.filter(e => e.type === 'shot' && e.victim === 2).length, 1)
  } else {
    w.launch(w.runners[0], press(), 'fragment', 0, 0, 1, .5, 0, 0, -60)
    w.launch(w.runners[1], press(), 'fragment', 0, 0, 1, -.5, 0, 0, 60)
    w.step([])
  }
  assert.equal(w.events.filter(e => e.type === 'hit').length, 1)
  assert.equal(w.tally[0].hits + w.tally[1].hits, 1)
  assert.equal(w.tally[2].deaths, 1)
})

test('the attacker receives the shield break only on the exact hit that caused it', () => {
  const w = start([-1, -1, -1])
  w.step([])
  const [a, b, c] = w.runners
  c.safeLeft = 0
  c.shield = 10
  for (const by of [a, b, a]) w.hurt(c, 5, by, 'riveter', 0, 0, 0)
  function hits(slot: number) {
    const s = capture(w)
    const listener = new Interest(event => s.notices.push({ event, id: s.notices.length + 1, retry: 0 }))
    listener.filter(w, w.runners[slot], s, w.events)
    const decoded = unpackSnapshot(packSnapshot(s, slot, w.rules.fields), slot, w, new Map())!
    return decoded.notices.flatMap(({ event: e }) => e.type === 'hit' ? [[e.attacker, e.broke]] : [])
  }
  assert.deepEqual(hits(0), [[0, false], [0, false]])
  assert.deepEqual(hits(1), [[1, true]])
  assert.deepEqual(hits(2), [[0, false], [1, true], [0, false]])
})

test('the shortest map respawn leaves a full rewind window between lives', () => {
  const w = start()
  const r = put(w, 0, 0, 0, 0)
  w.rules.respawn = () => 0
  w.kill(r, null, 'machine')
  for (let i = 0; i < rewind; i++) { w.step([]); assert.ok(!r.alive) }
  w.step([])
  assert.ok(r.alive)
})
