import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sim as sluice } from '../../maps/sluice/sim.ts'
import { sim as heliostat } from '../../maps/heliostat/sim.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { Button } from '../../src/sim/types.ts'
import { wrapYaw } from '../../src/sim/math.ts'
import { idle } from '../../src/sim/runner.ts'
import { course } from '../sim/yard.ts'
import { play } from './links.ts'

test('one minute of uninterrupted movement stays exact at 0 and 100 ms RTT', () => {
  const { last } = play({
    map: course, steps: 64 * TICK, paths: [{ rtt: 0, every: 1 }, { rtt: 100 }],
    input: i => ({ take(ms) {
      const buttons = ms % 2100 < 200 ? Button.jump : ms % 2100 > 1700 ? Button.slide : 0
      return { ...idle(1, wrapYaw(ms * (i ? -185 : 185))), buttons, forward: 1 }
    } }),
  })
  for (const f of last) {
    assert.ok(f.net.ack > 7500 && f.self.alive)
    assert.equal(f.net.corrections, 0)
    assert.equal(f.net.maxError, 0)
  }
})

test('two through eight clients keep playing through loss, jitter, duplication, reordering, stalls, clock drift and a slow display', t => {
  for (let n = 2; n <= 8; n++) {
    const paths = Array.from({ length: n }, (_, i) => ({
      rtt: Math.round(i * 250 / (n - 1)), jitter: i ? 14 : 0, loss: i ? .1 : 0, duplicate: i ? .08 : 0,
      every: i === 1 ? 6 : 2, drift: i % 2 ? .003 : -.002,
      stall: i === 2 ? 'hold' as const : i === 3 ? 'drop' as const : undefined,
    }))
    const seconds = 10
    const map = n === 7 ? sluice : n === 8 ? heliostat : course
    let events = 0, shots = 0, total = 0, maximum = 0
    const ticks = paths.map(() => 0)
    const { last, traffic } = play({ map, steps: seconds * TICK, paths,
      picture(i, f) {
        assert.ok(f.net.serverTick >= ticks[i] && Number.isFinite(f.self.x + f.self.y + f.self.z))
        ticks[i] = f.net.serverTick
        events += f.events.length
      },
      afterTick(w) { shots += w.events.filter(e => e.type === 'fire').length },
    })
    for (const [i, p] of traffic.entries()) {
      const f = last[i]
      assert.ok(f.net.serverTick >= 1170 && f.net.ack > 160, JSON.stringify(f.net))
      assert.ok(f.net.pending <= 60 && f.net.maxError < 15)
      assert.ok(p.sends > 100 && p.sends <= 60 * seconds)
      assert.equal(p.snapshots, 60 * seconds)
      assert.ok(p.largest < 1400 && p.down / p.snapshots < 700 && p.up / seconds < 7200)
      if (i) assert.ok(p.drops > 0 && p.duplicates > 0)
      total += p.down
      maximum = Math.max(maximum, p.largest)
    }
    assert.ok(events > 0)
    if (n === 8) assert.ok(shots > 10)
    if (n >= 7) t.diagnostic(JSON.stringify({ map: map.id, players: n, shots, events, maximum,
      average: total / n / seconds / 60, down: total / n / seconds,
      up: traffic.reduce((a, p) => a + p.up, 0) / n / seconds,
      maxError: Math.max(...last.map(f => f.net.maxError)), corrections: last.map(f => f.net.corrections) }))
  }
})

test('a predicted throw keeps one ID and one sound through reordered confirmations', () => {
  const seen = new Set<number>()
  let throws = 0, authoritative = 0, pictures = 0
  play({ map: course, steps: 900, paths: [{ rtt: 120, jitter: 25, duplicate: .1, loss: .1 }, { rtt: 0 }],
    input: i => ({ take(ms) {
      return { ...idle(0), buttons: !i && ms >= 5100 && ms < 5180 ? Button.charge : 0 }
    } }),
    afterTick(w) { authoritative += w.events.filter(e => e.type === 'throw').length },
    picture(i, f) {
      if (i) return
      throws += f.events.filter(e => e.type === 'throw').length
      for (const p of f.projectiles) if (!p.owner && p.kind === 'charge') { seen.add(p.id); pictures++ }
    },
  })
  assert.equal(throws, 1)
  assert.equal(authoritative, 1)
  assert.ok(pictures > 25)
  assert.equal(seen.size, 1)
})
