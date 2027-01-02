import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Frame, VisibleRunner } from '../../src/net/client.ts'
import { idle } from '../../src/sim/runner.ts'
import { helmetAt } from '../../src/sim/shapes.ts'
import { Button } from '../../src/sim/types.ts'
import { body, rewind } from '../../src/sim/tuning.ts'
import { visibleSlots } from '../../src/net/interest.ts'
import { course, degrees, put } from '../sim/yard.ts'
import { play } from './links.ts'

type Path = Parameters<typeof play>[0]['paths'][number]

/**
 * Compares what a guest saw with what the host looks back to, around the one step that changes the body of a rival.
 * `slides`: goes under the low roof again and again, and the head comes down at once. `jumps`: runs in a circle and lands again and again, and the helmet leaves its place in the air.
 * `hides`: runs behind a wall again and again. The guest gets no second picture of that step, so the rival stands still there.
 * `swims`: runs or slides into deep water, turns and swims out again, and is a swimmer from one step to the next. `floats` counts those who still slide then, without a floor.
 */
function lookBack(act: 'slides' | 'jumps' | 'hides' | 'swims', path: Path) {
  const seen = new Map<number, VisibleRunner>(), past: { x: number; y: number; z: number; eye: number }[] = []
  const count = { compared: 0, even: 0, odd: 0, middle: 0, eye: 0, place: 0, helmet: 0, state: 0, off: 0, floats: 0, old: 0, pose: 0, jump: 0, limited: 0 }, again = { slides: 150, jumps: 181, hides: 181, swims: 301 }[act]
  let buttons = 0, eye: number = body.eye, grounded = true, moment = -99, turn = 0, shown = true, back = false
  play({
    map: course, steps: { slides: 8000, jumps: 9000, hides: 9000, swims: path.loss === 0.1 ? 40_000 : 12_000 }[act], paths: [path, { rtt: 50, every: act === 'slides' ? 2 : 1 }],
    input: i => ({ take: () => !i ? idle(1) : act === 'slides' ? { ...idle(1), right: -1, buttons } : act === 'hides' ? { ...idle(1), forward: 1 } : act === 'swims' ? { ...idle(1, degrees(back ? 180 : 0)), forward: 1, buttons } : { ...idle(1, degrees(turn++ / 2)), forward: 1, buttons } }),
    picture(i, { view, net, runners }: Frame) {
      const p = runners[1]
      // Beyond the newest picture a guest can only guess.
      if (!i && p?.alive && view < net.serverTick) seen.set(Math.round(view * 256) / 256, { ...p })
    },
    afterTick(w) {
      const r = w.runners[1], now = w.tick % again
      if (w.tick === 480) {
        if (act === 'slides') put(w, 0, -35, 0.004, 14)
        else if (act === 'jumps') put(w, 0, 0, 0.004, -25)
        else if (act === 'hides') put(w, 0, 30, 0.004, 14)
        else put(w, 0, 32, 0.004, -12)
        const step = w.step.bind(w)
        w.step = commands => {
          // Tools look back after the step has counted itself.
          w.tick++
          const c = commands[0], p = c && c.seq >= 0 && seen.get(c.view)
          if (c && c.view < w.tick - 1 && w.tick > 480 + rewind && w.tick % again > rewind + 1) {
            // No lost picture lets a shot reach back to a place that was left before the limit. The steps are 6 cm apart. Right after the test itself moved somebody they have two places.
            const { x, y, z, eye } = w.at(1, c.view, c.from, c.to, c.visible), within = past.slice(w.tick - rewind, w.tick + 1), eyes = within.map(r => r.eye)
            count.old = Math.max(count.old, Math.min(...within.map(r => Math.hypot(x - r.x, y - r.y, z - r.z))))
            count.pose = Math.max(count.pose, eye - Math.max(...eyes), Math.min(...eyes) - eye)
            // The same picture one step later: a body that reached the limit goes on with the steps of the host and never jumps.
            w.tick++
            const on = w.at(1, c.view, c.from, c.to, c.visible)
            count.jump = Math.max(count.jump, Math.hypot(on.x - x, on.y - y, on.z - z))
            w.tick--
          }
          // There the two sides may differ: the picture still shows something of a body from before the limit.
          const limited = c?.from !== undefined && c.from < w.tick - rewind
          if (limited) count.limited++
          if (p && !limited && w.tick - moment < 40) {
            const was = w.at(1, c.view, c.from, c.to, c.visible), eye = Math.abs(was.eye - p.eye), place = Math.hypot(was.x - p.x, was.y - p.y, was.z - p.z)
            const a = helmetAt(was, { x: 0, y: 0, z: 0 }), b = helmetAt(p as never, { x: 0, y: 0, z: 0 }), helmet = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
            const state = was.grounded !== p.grounded || was.sliding !== p.sliding || (was.water >= 2) !== (p.water >= 2)
            count.compared++
            if (p.sliding && !p.grounded && p.water >= 2) count.floats++
            if (Math.abs(c.view - moment + 0.5) < 2) count.middle++
            count.eye = Math.max(count.eye, eye)
            count.place = Math.max(count.place, place)
            count.helmet = Math.max(count.helmet, helmet)
            if (state) count.state++
            if (eye > 0.01 || place > 0.02 || helmet > 0.02 || state) count.off++
          }
          w.tick--
          step(commands)
        }
      }
      // A little further away each time, so the moment falls on other steps.
      if (w.tick > 480 && now === 0) {
        if (act === 'slides') put(w, 1, -26 + w.tick / 6000, 0.004, 5, { eye: body.eye, low: false })
        else if (act === 'jumps') put(w, 1, 0, 0.004, -40)
        else if (act === 'hides') put(w, 1, 18, 0.004, 40)
        else put(w, 1, 35, 0.004, -15 + w.tick / 40_000)
        eye = body.eye
      }
      buttons = act === 'slides' ? r.x < -29.3 ? Button.slide : 0 : act === 'swims' ? w.tick % (again * 3) > again && now > 50 && now < 110 ? Button.slide : 0 : now < 20 ? Button.jump : 0
      back = now > 150
      const sees = act !== 'hides' || w.tick < 600 || (visibleSlots(w, w.runners[0], path.rtt) & 2) > 0
      if (act === 'slides' ? eye - r.eye > 0.2 : act === 'hides' ? shown && !sees : act === 'swims' ? w.tick > 600 && now > 10 && r.grounded !== grounded : w.tick > 600 && r.grounded && !grounded) { moment = w.tick; count[w.tick % 2 ? 'odd' : 'even']++ }
      eye = r.eye; grounded = r.grounded; shown = sees
      past[w.tick] = { x: r.x, y: r.y, z: r.z, eye: r.eye }
    },
  })
  return count
}

/** Nobody is hit in a place or as tall as they were only before the limit. Somebody runs up to 9 cm in a step. */
function within({ old, pose, jump }: ReturnType<typeof lookBack>) {
  assert.ok(old < 0.12, `${old} m from everywhere within the limit`)
  assert.ok(pose < 0.001, `the eye ${pose} m beside every height within the limit`)
  assert.ok(jump < 0.12, `${jump} m from one step to the next in the same picture`)
}

for (const act of ['slides', 'jumps', 'hides', 'swims'] as const) test(`the host looks back to the very body that a guest saw between two pictures, of a rival who ${act}`, t => {
  for (const path of [{ rtt: 0 }, { rtt: 50 }, { rtt: 50, every: 1 }, { rtt: 90, jitter: 8, loss: 0.1 }, { rtt: 60, jitter: 16 }, { rtt: 80, jitter: 20, loss: 0.02 }]) {
    const count = lookBack(act, path)
    t.diagnostic(JSON.stringify({ path, ...count }))
    assert.ok(count.even > 3 && count.odd > 3, 'the body changes on both kinds of steps')
    // Nobody sees more than the beginning of it where somebody hides.
    assert.ok(count.compared > (act === 'hides' ? 20 : 200) && count.middle > (act === 'hides' ? 5 : 20), 'commands saw the moment')
    within(count)
    if (act === 'swims') assert.ok(count.floats > 3, 'commands saw somebody who still slides in deep water')
    assert.equal(count.off, 0, `up to ${count.eye} m at the eye, ${count.place} m at the feet and ${count.helmet} m at the helmet, ${count.state} times on the wrong side of a landing or a slide`)
  }
})

test('no lost picture lets a guest hit somebody where they stood before the limit', t => {
  for (const act of ['slides', 'jumps', 'hides'] as const) for (const path of [{ rtt: 95, jitter: 8, loss: 0.1 }, { rtt: 100, loss: 0.3 }, { rtt: 120, jitter: 20, loss: 0.5 }]) {
    const count = lookBack(act, path), { old, pose, jump, limited } = count
    t.diagnostic(JSON.stringify({ act, path, old, pose, jump, limited }))
    within(count)
    assert.ok(limited > 5, 'pictures from before the limit')
  }
})
