import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guess, speedOf } from '../../src/render/guess.ts'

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
  const apple = (name: string) => `ANGLE (Apple, ANGLE Metal Renderer: Apple ${name}, Unspecified Version)`
  assert.deepEqual([HD, 2560 * 1440, 3200 * 1800].map(pixels => guess(apple('M6'), pixels).level), ['high', 'medium', 'low'])
  assert.deepEqual(guess(apple('M1'), 2560 * 1440), { level: 'low', scale: 0.9 })
  assert.equal(guess('', HD).level, 'medium')
  assert.deepEqual(guess(angle('Intel(R) UHD Graphics 620'), HD), { level: 'low', scale: 0.5 })
  const { level, scale } = guess(angle('AMD Radeon(TM) Graphics'), HD)
  assert.ok(level === 'low' && scale > 0.5 && scale < 1)
})
