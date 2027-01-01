import assert from 'node:assert/strict'
import { test } from 'node:test'
import { awake } from '../../src/render/awake.ts'

test('a start does not wait for a screen that gives no picture ticks', async () => {
  const never = () => 0
  globalThis.requestAnimationFrame = never
  const at = await awake(() => new Promise<number>(done => { requestAnimationFrame(done) }))
  assert.ok(at > 0)
  assert.equal(globalThis.requestAnimationFrame, never)
  await assert.rejects(awake(async () => { throw new Error('no card') }), /no card/)
  assert.equal(globalThis.requestAnimationFrame, never)
})
