import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Frame, VisibleRunner } from '../../src/net/client.ts'
import { idle } from '../../src/sim/runner.ts'
import { helmetAt } from '../../src/sim/shapes.ts'
import { Button } from '../../src/sim/types.ts'
import { body } from '../../src/sim/tuning.ts'
import { visibleSlots } from '../../src/net/interest.ts'
import { course, degrees, put } from '../sim/yard.ts'
import { play } from './links.ts'

type Path = Parameters<typeof play>[0]['paths'][number]

/**
 * Compares what a guest saw with what the host looks back to, around the one step that changes the body of a rival.
 * `slides`: goes under the low roof again and again, and the head comes down at once. `jumps`: runs in a circle and lands again and again, and the helmet leaves its place in the air.
 * `hides`: runs behind a wall again and again. The guest gets no second picture of that step, so the rival stands still there.
 */
function lookBack(act: 'slides' | 'jumps' | 'hides', path: Path) {
  const seen = new Map<number, VisibleRunner>()
  const count = { compared: 0, even: 0, odd: 0, middle: 0, eye: 0, place: 0, helmet: 0, state: 0, off: 0 }
  let buttons = 0, eye: number = body.eye, grounded = true, moment = -99, turn = 0, shown = true
  play({
    map: course, steps: act === 'slides' ? 6000 : 9000, paths: [path, { rtt: 50, every: act === 'slides' ? 2 : 1 }],
    input: i => ({ take: () => !i ? idle(1) : act === 'slides' ? { ...idle(1), right: -1, buttons } : act === 'hides' ? { ...idle(1), forward: 1 } : { ...idle(1, degrees(turn++ / 2)), forward: 1, buttons } }),
    picture(i, { view, net, runners }: Frame) {
      const p = runners[1]
      // Beyond the newest picture a guest can only guess.
      if (!i && p?.alive && view < net.serverTick) seen.set(Math.round(view * 256) / 256, { ...p })
    },
    afterTick(w) {
      const r = w.runners[1], again = act === 'slides' ? 150 : 181
      if (w.tick === 480) {
        if (act === 'slides') put(w, 0, -35, 0.004, 14)
        else if (act === 'jumps') put(w, 0, 0, 0.004, -25)
        else put(w, 0, 30, 0.004, 14)
        const step = w.step.bind(w)
        w.step = commands => {
          const c = commands[0], p = c && c.seq >= 0 && seen.get(c.view)
          if (p && w.tick - moment < 40) {
            const was = w.at(1, c.view, c.from, c.to, c.visible), eye = Math.abs(was.eye - p.eye), place = Math.hypot(was.x - p.x, was.y - p.y, was.z - p.z)
            const a = helmetAt(was, { x: 0, y: 0, z: 0 }), b = helmetAt(p as never, { x: 0, y: 0, z: 0 }), helmet = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
            const state = was.grounded !== p.grounded || was.sliding !== p.sliding
            count.compared++
            if (Math.abs(c.view - moment + 0.5) < 2) count.middle++
            count.eye = Math.max(count.eye, eye)
            count.place = Math.max(count.place, place)
            count.helmet = Math.max(count.helmet, helmet)
            if (state) count.state++
            if (eye > 0.01 || place > 0.02 || helmet > 0.02 || state) count.off++
          }
          step(commands)
        }
      }
      // A little further away each time, so the moment falls on other steps.
      if (w.tick > 480 && w.tick % again === 0) {
        if (act === 'slides') put(w, 1, -26 + w.tick / 6000, 0.004, 5, { eye: body.eye, low: false })
        else if (act === 'jumps') put(w, 1, 0, 0.004, -40)
        else put(w, 1, 18, 0.004, 40)
        eye = body.eye
      }
      buttons = act === 'slides' ? r.x < -29.3 ? Button.slide : 0 : w.tick % again < 20 ? Button.jump : 0
      const sees = act !== 'hides' || w.tick < 600 || (visibleSlots(w, w.runners[0], path.rtt) & 2) > 0
      if (act === 'slides' ? eye - r.eye > 0.2 : act === 'hides' ? shown && !sees : w.tick > 600 && r.grounded && !grounded) { moment = w.tick; count[w.tick % 2 ? 'odd' : 'even']++ }
      eye = r.eye; grounded = r.grounded; shown = sees
    },
  })
  return count
}

for (const act of ['slides', 'jumps', 'hides'] as const) test(`the host looks back to the very body that a guest saw between two pictures, of a rival who ${act}`, t => {
  for (const path of [{ rtt: 0 }, { rtt: 50 }, { rtt: 50, every: 1 }, { rtt: 90, jitter: 8, loss: 0.1 }, { rtt: 60, jitter: 16 }, { rtt: 80, jitter: 20, loss: 0.02 }]) {
    const count = lookBack(act, path)
    t.diagnostic(JSON.stringify({ path, ...count }))
    assert.ok(count.even > 3 && count.odd > 3, 'the body changes on both kinds of steps')
    // Nobody sees more than the beginning of it where somebody hides.
    assert.ok(count.compared > (act === 'hides' ? 20 : 200) && count.middle > (act === 'hides' ? 5 : 20), 'commands saw the moment')
    assert.equal(count.off, 0, `up to ${count.eye} m at the eye, ${count.place} m at the feet and ${count.helmet} m at the helmet, ${count.state} times on the wrong side of a landing or a slide`)
  }
})
