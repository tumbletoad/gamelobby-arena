import assert from 'node:assert/strict'
import { test } from 'node:test'
import { zoomOf } from '../../src/sim/hands.ts'
import { idle } from '../../src/sim/runner.ts'
import { Button, Tool } from '../../src/sim/types.ts'
import { course } from '../sim/yard.ts'
import { play } from './links.ts'

test('without an aim callback the picture still follows the first and last step of a zoom', () => {
  let scoped = false, lifted = false, pressing = false
  play({
    map: course, steps: 740, paths: [{ rtt: 50, every: 1 }],
    input: () => ({ take: () => ({ ...idle(1, 0, 0), buttons: pressing ? Button.alt : 0 }) }),
    afterTick(w) {
      if (w.tick === 560) Object.assign(w.runners[0], { tool: Tool.plumbline, toolNext: Tool.plumbline, owned: 31, ammo: [0, 12, 140, 8, 6], toolWait: 0 })
      pressing = w.tick >= 600 && w.tick < 660
    },
    picture(_, { self, zoom }, tick) {
      if (tick < 590) return
      if (zoomOf(self) > 1) scoped = true
      else if (scoped) lifted = true
      assert.equal(zoom, zoomOf(self), 'scope at tick ' + tick)
    },
  })
  assert.ok(scoped && lifted)
})
