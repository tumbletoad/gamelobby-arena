import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '../../src/net/client.ts'
import { unpackInput } from '../../src/net/commands.ts'
import { Prediction } from '../../src/net/predict.ts'
import { capture, packSnapshot } from '../../src/net/snapshot.ts'
import { idle } from '../../src/sim/runner.ts'
import { Button } from '../../src/sim/types.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { course, pitchDegrees, press, put, start } from '../sim/yard.ts'
import { match } from './match.ts'
import { play } from './links.ts'

test('a slow frame sends the click aim, keeps the newer camera aim and advances the fractional step', () => {
  const w = start([-1])
  put(w, 0, 0, 0, 0)
  w.tick = 600
  const out: Uint8Array[] = []
  const c = createClient({ map: course, match: match(1), selfId: 'p0', send: bytes => out.push(bytes) })
  c.receive(packSnapshot({ ...capture(w), epoch: 1, visible: 1 }, 0, w.rules.fields), 0)
  const f = c.frame(5.5 * 1000 / TICK, {
    take(ms) {
      const step = Math.round(ms * TICK / 1000)
      return { ...idle(1, step * 100, -step * 100), right: 1, buttons: step === 3 ? Button.fire : 0 }
    },
    aim: () => ({ yaw: 900, pitch: -900 }),
  })!
  const batch = unpackInput(out[0])!
  assert.equal(batch.commands.length, 5)
  const click = batch.commands.find(c => c.buttons)!
  assert.deepEqual([click.seq, click.yaw, click.pitch], [3, 300, -300])
  assert.deepEqual([f.self.yaw, f.self.pitch], [900, -900])
  assert.equal(f.tick, 605.5)
  for (const cmd of batch.commands) w.step([cmd])
  const x = w.runners[0].x
  w.step([batch.commands[4]])
  assert.ok(w.runners[0].x > x)
  assert.equal(f.self.x, (x + w.runners[0].x) / 2)
  c.dispose()
})

test('a rivet stays on the interpolated opponent when local commands replay', () => {
  const c = createClient({ map: course, match: match(2), selfId: 'p0', send() {} })
  const input = { take: () => idle(1) }
  const w = start()
  w.tick = 600
  const a = put(w, 0, 0, 0, 0), b = put(w, 1, 0, 0, -15)
  w.launch(a, idle(0), 'rivet', 0, 0, 1, -14.75, 0, 0, -10)
  w.step([]); w.step([])
  assert.equal(w.projectiles[0].stuck, 1)
  const sample = () => packSnapshot({ ...capture(w), epoch: 1, visible: 3 }, 0, w.rules.fields)
  c.receive(sample(), 0)
  b.x = .25
  w.step([]); w.step([])
  c.receive(sample(), 1000 / 60)
  const f = c.frame(25, input)!
  assert.ok(f.runners[1].x > 0 && f.runners[1].x < .25)
  assert.equal(f.projectiles[0].x, f.runners[1].x)
  assert.equal(f.projectiles[0].z, f.runners[1].z + w.projectiles[0].oz)
  c.dispose()
})

test('a late restart changes the countdown, resets the camera and never blends two rounds', () => {
  const w = start()
  const c = createClient({ map: course, match: match(2), selfId: 'p0', send() {} })
  const input = { take: () => ({ ...idle(1), forward: 1, buttons: Button.fire }) }
  w.tick = 70000
  w.restart(120)
  const fresh = { ...capture(w), epoch: 1, visible: 3, ack: 3 }
  const old = { ...capture(w), epoch: 1, visible: 3, liveFrom: 480, tick: 69998, ack: 2 }
  // Even a small spawn change, below normal correction and interpolation thresholds, must snap.
  for (const r of old.runners) r.x += 1
  c.receive(packSnapshot({ ...old, tick: 69996, ack: 0 }, 0, w.rules.fields), 0)
  c.frame(17, input)
  c.receive(packSnapshot(old, 0, w.rules.fields), 17)
  c.frame(26, input)
  c.receive(packSnapshot(fresh, 0, w.rules.fields, old), 34)
  const f = c.frame(45, input)!
  assert.ok(f.spawn)
  assert.equal(f.liveFrom, 70120)
  assert.equal(f.phase, 'countdown')
  assert.equal(f.net.error, 0)
  assert.equal(f.self.x, w.runners[0].x)
  assert.equal(f.runners[1].x, w.runners[1].x)
  assert.equal(f.self.vz, 0)
  assert.equal(f.events.filter(e => e.type === 'fire').length, 0)
  assert.equal(c.frame(46, input)!.spawn, null)
  c.dispose()
})

test('an external displacement fades in the picture only, within 80 ms plus one display frame', t => {
  let first = 0, finished = 0, prior = Infinity
  const { last } = play({
    map: course, steps: 740, paths: [{ rtt: 0, every: 1 }, { rtt: 0 }],
    input: () => ({ take: () => idle(1), aim: () => ({ yaw: 44, pitch: 98 }) }),
    afterTick(w) { if (w.tick === 660) w.runners[0].x += .75 },
    picture(i, f, tick) {
      if (i || tick <= 660) return
      assert.equal(f.self.yaw, 44)
      assert.equal(f.self.pitch, 98)
      if (!first && f.net.error) first = tick
      if (!first) return
      assert.ok(f.net.error <= prior)
      prior = f.net.error
      assert.ok(Math.abs(f.self.x + f.net.error - .75) < 1e-8)
      if (!finished && !f.net.error) finished = tick
    },
  })
  assert.equal(last[0].net.corrections, 1)
  assert.equal(last[0].net.maxError, .75)
  const duration = (finished - first) * 1000 / TICK
  assert.ok(first > 0 && duration >= 80 && duration <= 80 + 1000 / TICK)
  t.diagnostic(JSON.stringify({ magnitude: .75, duration }))
})

test('self-blast, tool, movement and pickup prediction follow the simulation step for step', () => {
  const w = start([-1])
  const p = new Prediction(course, [-1], {}, 0)
  const r = put(w, 0, 10, 0, 0)
  w.tick = 600
  p.restore(capture(w))
  let pickups = 0, hits = 0, top = 0
  for (let i = 0; i < 180; i++) {
    const cmd = press({ pitch: pitchDegrees(-88), tool: i === 1 ? 3 : -1,
      buttons: i === 60 ? Button.jump : i === 62 ? Button.fire : 0 })
    w.step([cmd])
    const events = p.run(cmd)
    pickups += events.filter(e => e.type === 'pickup').length
    hits += events.filter(e => e.type === 'hit').length
    top = Math.max(top, p.self.y)
    assert.deepEqual(p.self, r)
    assert.deepEqual(p.items, w.items)
  }
  assert.ok(top > 5 && r.shield < 100)
  assert.equal(pickups, 1)
  assert.equal(hits, 1)
})
