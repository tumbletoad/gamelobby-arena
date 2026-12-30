import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAudio, createHearing, silent } from '../../src/audio/index.ts'

const page = globalThis as { AudioContext?: unknown }

test('the game plays without sound where the browser has none or refuses it', async () => {
  const load = () => assert.fail('nothing to load')
  assert.equal(createAudio(load, {}), silent)
  page.AudioContext = class { constructor() { throw new DOMException('no device', 'NotSupportedError') } }
  try { assert.equal(createAudio(load, {}), silent) } finally { delete page.AudioContext }
  await silent.ready
  const hearing = createHearing(silent)
  hearing.hear({ type: 'spawn', slot: 0 } as never, { self: 0, runners: [] })
  hearing.frame({ self: 0, runners: [] }, 1 / 60)
  silent.loop('machine').update({ gain: 1 })
})
