import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guess, Judge, speedOf } from '../../src/render/guess.ts'

const angle = (name: string) => `ANGLE (Vendor, ${name} (0x00002204) Direct3D11 vs_5_0 ps_5_0, D3D11)`
const HD = 1920 * 1080, wide = 3840 * 1600

test('cards are put in a sensible order', () => {
  const order = ['Microsoft Basic Render Driver', 'Intel(R) UHD Graphics 620', 'Intel(R) Iris(R) Xe Graphics', 'AMD Radeon 780M Graphics', 'NVIDIA GeForce GTX 1060 6GB', 'NVIDIA GeForce RTX 3060', 'NVIDIA GeForce RTX 3080', 'NVIDIA GeForce RTX 4090']
  const speeds = order.map(name => speedOf(angle(name))!)
  assert.deepEqual(speeds, [...speeds].sort((a, b) => a - b))
  assert.ok(speedOf(angle('NVIDIA GeForce RTX 4070 Laptop GPU'))! < speedOf(angle('NVIDIA GeForce RTX 4070'))!)
  assert.ok(speedOf(angle('AMD Radeon RX 7900 XTX'))! > speedOf(angle('AMD Radeon RX 6600'))!)
  assert.ok(speedOf('ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)')! < speedOf('Apple M3 Max')!)
  assert.equal(speedOf('Mozilla'), null)
})

test('the first guess leaves room for a fight', () => {
  assert.deepEqual(guess(angle('NVIDIA GeForce RTX 3090'), wide), { level: 'ultra', scale: 1 })
  assert.equal(guess(angle('NVIDIA GeForce RTX 3060'), 2560 * 1440).level, 'high')
  assert.equal(guess(angle('Intel(R) Iris(R) Xe Graphics'), HD).level, 'low')
  assert.equal(guess('', HD).level, 'medium')
  assert.deepEqual(guess(angle('Intel(R) UHD Graphics 620'), HD), { level: 'low', scale: 0.5 })
  const { level, scale } = guess(angle('AMD Radeon(TM) Graphics'), HD)
  assert.ok(level === 'low' && scale > 0.5 && scale < 1)
})

test('the correction ignores frames that somebody else made slow', () => {
  const judge = new Judge()
  for (let i = 0; i < 100; i++) judge.add(i % 3 ? 25 : 5, 16)
  assert.equal(judge.advise('high', 1), null)
  for (let i = 0; i < 240; i++) judge.add(12, 13)
  assert.deepEqual(judge.advise('high', 1), { level: 'medium', scale: 1 })
  assert.equal(judge.advise('medium', 1), null)
  for (let i = 0; i < 240; i++) judge.add(2, 7)
  assert.equal(judge.advise('medium', 1), null, 'it does not go back up')
})

test('nothing goes into the simple way or leaves it during play', () => {
  const slow = new Judge(), quick = new Judge()
  for (let i = 0; i < 240; i++) { slow.add(20, 21); quick.add(2, 17) }
  assert.deepEqual(slow.advise('medium', 1), { level: 'medium', scale: 0.85 })
  assert.equal(quick.advise('low', 1), null)
})

test('a card without a timer that falls behind gets less to do, also when its pictures come unevenly', () => {
  const judge = new Judge()
  for (let i = 0; i < 80; i++) judge.add(i % 5 < 2 ? 28 : 42, i % 5 < 2 ? 28 : 42)
  assert.deepEqual(judge.advise('ultra', 1), { level: 'high', scale: 1 })
  for (let i = 0; i < 80; i++) judge.add(5, 14)
  assert.equal(judge.advise('high', 1), null)
})

test('a card that saves power is not taken for a slow one', () => {
  const judge = new Judge()
  for (let i = 0; i < 240; i++) judge.add(10, 16.7)
  assert.equal(judge.advise('ultra', 1), null)
  for (let i = 0; i < 240; i++) judge.add(16, 16.7)
  assert.deepEqual(judge.advise('ultra', 1), { level: 'high', scale: 1 })
})

/**
 * Plays pictures on a screen of `hertz` until a step, with a card that takes `cost(ms)` for each and works one picture ahead of the screen.
 * Like in the engine only one question is on its way, and its answer comes with the next picture.
 */
function play(judge: Judge, hertz: number, cost: (now: number) => number, end: number) {
  const rhythm = 1000 / hertz
  let done = 0, now = 0, before = 0, waiting: number | null = null, wanted = 0, pictures = 0
  while (now < end) {
    const time = cost(now)
    done = Math.max(done, before) + time
    before = now
    // The next free tick of the screen.
    now = Math.max(now + rhythm, Math.ceil(done / rhythm - 1e-6) * rhythm)
    const asks = judge.picture(now - before)
    pictures++
    if (asks) wanted++
    if (waiting !== null) { judge.add(waiting, now - before); waiting = null } else if (asks) waiting = time
    const next = judge.advise('ultra', 1)
    if (next) return { at: now, to: next.level, share: wanted / pictures }
  }
  return { at: Infinity, to: null, share: wanted / pictures }
}

test('the card is timed for at most 15 % of the pictures while it keeps up', () => {
  for (const hertz of [60, 144, 240]) {
    const { to, share } = play(new Judge(), hertz, () => 4, 300_000)
    assert.equal(to, null)
    assert.ok(share > 0.1 && share <= 0.15, `${share} at ${hertz} Hz`)
  }
})

test('a slow card is found at the latest a round and a look after it got slow', t => {
  let most = 0
  for (const [hertz, cost] of [[60, 15], [60, 17], [60, 20], [60, 34], [60, 50], [75, 15], [144, 12], [240, 25]] as const) for (let at = 0; at < 32_000; at += 430) {
    const step = play(new Judge(), hertz, now => now < at ? 4 : cost, at + 30_000), late = step.at - at
    assert.equal(step.to, 'high')
    // Every other picture is timed, and a look ends with sixty answers.
    const look = Math.max(2000, 122 * Math.max(cost, 1000 / hertz))
    assert.ok(late <= 15_000 + look + 100, `${hertz} Hz, ${cost} ms from ${at} on: ${late} ms`)
    most = Math.max(most, late)
  }
  t.diagnostic(`${Math.round(most)} ms at the latest`)
})

test('a round begins without the answers of the one before, and one of a card that is far too slow lasts until there are enough', () => {
  const judge = new Judge()
  for (let i = 0; i < 240; i++) { judge.picture(16); judge.add(4, 16) }
  // Up to the next round.
  for (let now = 240 * 16; now + 16 < 15_000; now += 16) judge.picture(16)
  assert.equal(judge.picture(16), true)
  for (let i = 0; i < 59; i++) { judge.picture(16); judge.add(16, 16); assert.equal(judge.advise('ultra', 1), null) }
  judge.add(16, 16)
  assert.deepEqual(judge.advise('ultra', 1), { level: 'high', scale: 1 })
  // After a step it starts anew as well.
  assert.equal(judge.picture(16), true)
  assert.equal(judge.advise('high', 1), null)
  assert.equal(play(new Judge(), 60, () => 400, 60_000).to, 'high')
})

test('what a round has found counts until the next one has its answers, so a fight that lasts long keeps nothing from the judge', () => {
  const judge = new Judge()
  // Three pictures a second. Every twelfth moment is calm, and no other.
  let found = 0
  for (let i = 1; i <= 200 && !found; i++) {
    if (judge.picture(300)) judge.add(300, 300)
    if (i % 12 === 7 && judge.advise('ultra', 1)) found = i
  }
  assert.equal(found, 67)
  // The next round has begun and has nothing to say yet.
  const quick = new Judge()
  for (let i = 0; i < 60; i++) { quick.picture(16); quick.add(16, 16) }
  for (let now = 0; now < 15_000; now += 16) quick.picture(16)
  assert.deepEqual(quick.advise('ultra', 1), { level: 'high', scale: 1 })
})
