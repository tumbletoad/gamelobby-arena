// The display asks the page to tell it of every change of a size. That ends with the display.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import { match } from '../net/match.ts'
import { Page } from './page.ts'

test('a display that goes away leaves no listener and no observer behind', () => {
  const page = new EventTarget(), watching = new Set<object>()
  let heard = 0
  Object.assign(globalThis, {
    addEventListener(type: string, run: () => void, options?: AddEventListenerOptions) { page.addEventListener(type, () => { heard++; run() }, options) },
    ResizeObserver: class { constructor() { watching.add(this) } observe() {} disconnect() { watching.delete(this) } },
  })
  const slots = match(2).players.map(({ id, name }) => ({ id, name, team: -1, bot: false }))
  const hud = createHud(new Page() as never, { slots: slots as never, self: 0, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({}), sound: true })
  // One for the signs, one for the score and the panel, and one for the damage numbers, which observe nothing.
  page.dispatchEvent(new Event('resize'))
  assert.deepEqual([heard, watching.size], [3, 2])
  hud.dispose()
  page.dispatchEvent(new Event('resize'))
  assert.deepEqual([heard, watching.size], [3, 0])
})
