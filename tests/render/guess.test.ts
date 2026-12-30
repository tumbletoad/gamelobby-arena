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
