import { strict as assert } from 'node:assert'
import { test } from 'node:test'
// @ts-expect-error The sound tools are plain JavaScript.
import { lead, press } from '../../tools/sound/press.mjs'

const rate = 48000, front = Math.round(lead * rate)
/** The worst recording there can be: no front at all, and a room that never falls silent. */
function hiss(seed: number) {
  return Float32Array.from({ length: rate * .2 }, () => {
    seed = Math.imul(seed, 48271) % 2147483647
    return seed / 2147483647
  })
}
const level = (x: Float64Array, from: number, to: number) => {
  const part = x.subarray(from * rate / 1000, to * rate / 1000)
  return 10 * Math.log10(part.reduce((sum, v) => sum + v * v, 1e-12) / part.length)
}

test('a pressed shot has a hard front, and no room or hiss behind it', () => {
  for (const plan of ['pistol', 'crack', 'rifle', 'heavy', 'deep', 'shotgun']) {
    const x: Float64Array = press(hiss(7), plan, plan), peak = x.reduce((a, b) => Math.max(a, Math.abs(b)), 0)
    assert.ok(x.subarray(front, front + rate * .0003).some(v => Math.abs(v) > peak * .8), plan)
    assert.ok(level(x, 100, 140) < level(x, 1, 11) - 15, plan)
    assert.ok(level(x, 0, 1) < level(x, 1, 11) - 20, plan)
  }
})

test('the press gives the same take each time, and another one for another recording', () => {
  const first: Float64Array = press(hiss(7), 'heel', 'a'), other: Float64Array = press(hiss(8), 'heel', 'b')
  assert.deepEqual(press(hiss(7), 'heel', 'a'), first)
  const product = first.reduce((sum, v, i) => sum + v * other[i], 0)
  assert.ok(Math.abs(product) < .5 * Math.sqrt(first.reduce((s, v) => s + v * v, 0) * other.reduce((s, v) => s + v * v, 0)))
})
