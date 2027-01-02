import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Frame } from '../../src/net/client.ts'
import { idle } from '../../src/sim/runner.ts'
import { Button } from '../../src/sim/types.ts'
import { body } from '../../src/sim/tuning.ts'
import { course, put } from '../sim/yard.ts'
import { play } from './links.ts'

type Path = Parameters<typeof play>[0]['paths'][number]

/** A rival slides under the low roof again and again, and the head comes down in one step. Compares what a guest saw with what the host looks back to. */
function slides(path: Path) {
  const seen = new Map<number, { x: number; y: number; z: number; eye: number }>()
  const count = { compared: 0, even: 0, odd: 0, middle: 0, eye: 0, place: 0, off: 0 }
  let low = false, eye: number = body.eye, drop = -99
  play({
    map: course, steps: 6000, paths: [path, { rtt: 50 }],
    input: i => ({ take: () => i ? { ...idle(1), right: -1, buttons: low ? Button.slide : 0 } : idle(1) }),
    picture(i, { view, net, runners }: Frame) {
      const p = runners[1]
      // Beyond the newest picture a guest can only guess.
      if (!i && p?.alive && view < net.serverTick) seen.set(Math.round(view * 256) / 256, { x: p.x, y: p.y, z: p.z, eye: p.eye })
    },
    afterTick(w) {
      const r = w.runners[1]
      if (w.tick === 480) {
        put(w, 0, -35, 0.004, 14)
        const step = w.step.bind(w)
        w.step = commands => {
          const c = commands[0], p = c && c.seq >= 0 && seen.get(c.view)
          if (p && w.tick - drop < 40) {
            const was = w.at(1, c.view, c.from, c.to), eye = Math.abs(was.eye - p.eye), place = Math.hypot(was.x - p.x, was.y - p.y, was.z - p.z)
            count.compared++
            if (Math.abs(c.view - drop + 0.5) < 2) count.middle++
            count.eye = Math.max(count.eye, eye)
            count.place = Math.max(count.place, place)
            if (eye > 0.01 || place > 0.02) count.off++
          }
          step(commands)
        }
      }
      // A little further away each time, so the drop falls on other steps.
      if (w.tick > 480 && w.tick % 150 === 0) { put(w, 1, -26 + w.tick / 6000, 0.004, 5, { eye: body.eye, low: false }); eye = body.eye }
      low = r.x < -29.3
      if (eye - r.eye > 0.2) { drop = w.tick; count[w.tick % 2 ? 'odd' : 'even']++ }
      eye = r.eye
    },
  })
  return count
}


test('the host looks back to the very body that a guest saw between two pictures', t => {
  for (const path of [{ rtt: 0 }, { rtt: 50 }, { rtt: 50, every: 1 }, { rtt: 90, jitter: 8, loss: 0.1 }, { rtt: 60, jitter: 16 }, { rtt: 80, jitter: 20, loss: 0.02 }]) {
    const count = slides(path)
    t.diagnostic(JSON.stringify({ path, ...count }))
    assert.ok(count.even > 3 && count.odd > 3, 'the head comes down on both kinds of steps')
    assert.ok(count.compared > 200 && count.middle > 20, 'commands saw the moment')
    assert.equal(count.off, 0, `up to ${count.eye} m at the eye and ${count.place} m at the feet`)
  }
})
