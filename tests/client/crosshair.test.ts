// The crosshair tells when the trigger works. The rules of that are in tests/sim/ready.test.ts, this plays the display.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import type { Frame } from '../../src/net/client.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { ram, tools } from '../../src/sim/tuning.ts'
import { Tool, type Runner } from '../../src/sim/types.ts'
import { Page } from './page.ts'

function display() {
  const root = new Page(), slots = [{ id: 'Me', name: 'Me', team: -1, bot: false }]
  const hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888'], teamNames: [], preferences: readPreferences({}), sound: true })
  const self = Object.assign(createRunner(0, -1), { alive: true, owned: 31, ammo: [0, 9, 110, 6, 5], health: 100 }), aim = root.all('hud')[0]!.querySelector('.aim')
  /** Whether the crosshair is whole in the picture of this step. */
  const whole = (fields: Partial<Runner> = {}, tick = 1000, liveFrom = 0) => {
    Object.assign(self, fields)
    hud.update({ practice: false, self, authorityAlive: true, runners: [self], dt: 1 / 60, time: tick / 120, tick, liveFrom, overAt: 0, outcome: null, phase: tick > liveFrom ? 'live' : 'countdown', projectiles: [], items: [], space: { sees: () => true }, state: {}, targets: [], points: [0], teamPoints: [], tally: [{ kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0, best: 0 }], events: [], cues: [], net: { rttMs: 60, pending: 0, loss: 0 } } as unknown as Frame, 0, false, { fps: 60, gpu: 0, backend: '', picture: true })
    return !aim.is('waits')
  }
  return Object.assign(whole, { rams: () => !aim.querySelector('.ramming').is('wait') })
}

test('the crosshair is whole from the step in which the trigger works, and a hairline before', () => {
  const whole = display()
  assert.equal(whole(), true)
  assert.equal(whole({ tool: Tool.breaker, toolNext: Tool.breaker, toolWait: tools.swap }), false, 'a change')
  assert.equal(whole({ toolWait: 2 }), false)
  assert.equal(whole({ toolWait: 1 }), true, 'a click now fires in the next step')
  assert.equal(whole({ toolWait: 0, ready: [0, 60, 0, 0, 0] }), false, 'after a shot')
  assert.equal(whole({ ready: [0, 1, 0, 0, 0] }), true)
  assert.equal(whole({ ammo: [0, 0, 110, 6, 5] }), false, 'an empty tool')
})

test('it waits through the countdown and is whole with the word Go', () => {
  const whole = display()
  assert.equal(whole({}, 100, 480), false)
  assert.equal(whole({}, 479.9, 480), false)
  assert.equal(whole({}, 480, 480), true)
})

test('the arc of the Ram is full when the Ram works, not when somebody has pressed it early', () => {
  const whole = display()
  whole({ ramWait: ram.wait })
  assert.equal(whole.rams(), false)
  whole({ ramWait: ram.buffer, ramQueued: true })
  assert.equal(whole.rams(), false, 'pressed early')
  assert.equal(whole({ ramWait: 1 }), true, 'and it says nothing about the tool')
  assert.equal(whole.rams(), false)
  whole({ ramWait: 0, ramQueued: false })
  assert.equal(whole.rams(), true)
})
