import { test } from 'node:test'
import assert from 'node:assert/strict'
import { idle } from '../../src/sim/runner.ts'
import { Button } from '../../src/sim/types.ts'
import { move } from '../../src/sim/tuning.ts'
import type { Vec } from '../../src/sim/math.ts'
import { course, pitchDegrees, put } from '../sim/yard.ts'
import { play } from './links.ts'

const actions = ['ram', 'shove', 'start', 'reverse'] as const
const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

// The shooter is still. Measure the remote feet against where the host will
// sample them at the displayed time, including the fraction between steps.
function trace(action: typeof actions[number], rtt: number, every: number) {
  const actual: Vec[] = []
  const frames: { at: number; pos: Vec; tick: number }[] = []
  let change = 0
  play({
    map: course, paths: [{ rtt, every }, { rtt: 0 }], steps: 700,
    input: i => ({ take(ms) {
      if (!i) return idle(0)
      const go = ms >= 5000
      if (action === 'ram') return { ...idle(0, 0, pitchDegrees(-75)), buttons: go ? Button.ram : 0 }
      const right = action === 'start' && !go ? 0 : action === 'reverse' && go ? -1 : 1
      return { ...idle(0), right }
    } }),
    afterTick(w) {
      if (w.tick === 480) {
        put(w, 0, 0, 0, 0)
        put(w, 1, -6, 0, -10)
      }
      const r = w.runners[1]
      if (w.tick === 600 && action === 'shove') {
        assert.equal(w.shove({ ...w.runners[0], x: r.x - 2, z: r.z }, idle(0, 0, 0, w.tick), 1, 0, 0), 'runner')
        change = w.tick
      }
      if (!change && w.tick >= 596) {
        if (action === 'ram' && w.events.some(e => e.type === 'ram' && e.on === 'surface')) change = w.tick
        if (action === 'start' && r.vx > 0) change = w.tick
        if (action === 'reverse' && r.vx < move.run - .1) change = w.tick
      }
      actual[w.tick] = { x: r.x, y: r.y, z: r.z }
    },
    picture(i, f) {
      if (!i && f.view > 580 && f.view < 670) frames.push({ at: f.view, pos: f.runners[1], tick: f.net.serverTick })
    },
  })
  assert.ok(change >= 600 && change <= 610, action + ' at ' + change)
  const errors: number[] = [], settled: number[] = []
  let excess = 0, before: Vec | undefined, previous: Vec | undefined
  for (const { at, pos, tick } of frames) {
    const n = Math.floor(at), a = actual[n], b = actual[n + 1], f = at - n
    const truth = { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), z: a.z + f * (b.z - a.z) }
    if (at >= change && at < change + 24) errors.push(distance(pos, truth))
    if (tick >= change + 8 && tick <= change + 24) settled.push(distance(pos, truth))
    if (previous && before) excess = Math.max(excess, distance(pos, previous) - distance(truth, before))
    before = truth
    previous = pos
  }
  assert.ok(errors.length && settled.length)
  return { errors, settled, excess }
}

for (const action of actions) test('remote movement at the displayed time after a ' + action, t => {
  const rows = [60, 90, 150, 180].map(rtt => {
    const frames = [1, 2, 6].map(every => trace(action, rtt, every))
    const errors = frames.flatMap(row => row.errors)
    const mean = errors.reduce((a, b) => a + b) / errors.length
    const settled = Math.max(...frames.flatMap(row => row.settled))
    const excess = Math.max(...frames.map(row => row.excess))
    return { action, rtt, mean, settled, excess }
  })
  for (const row of rows) t.diagnostic(JSON.stringify(row))
  for (const row of rows) {
    // Include the interval when the impulse is still in flight. Once the
    // host has reported eight steps of movement, require centimetre accuracy.
    assert.ok(row.mean < (action === 'shove' ? .20 : .06), JSON.stringify(row))
    assert.ok(row.settled < .1, JSON.stringify(row))
    assert.ok(row.excess < (action === 'shove' ? 1.35 : .6), JSON.stringify(row))
  }
})
