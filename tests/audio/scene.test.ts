import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createScene } from '../../src/audio/scene.ts'
import { createRandom } from '../../src/sim/random.ts'

test('single sounds come from their places, never in the same rhythm and only nearby', () => {
  const heard: { id: string; t: number; x: number }[] = [], places = [{ x: 0, y: 0, z: 0 }, { x: 8, y: 0, z: 0 }, { x: 300, y: 0, z: 0 }]
  let t = 0, open = true
  const scene = createScene({ play: (id, params) => { heard.push({ id, t, x: params!.position!.x }) } }, [
    { id: 'drop', at: places, every: [1, 9] }, { id: 'far', at: places[2], every: [1, 2] }, { id: 'valve', at: places[0], every: [1, 2], when: () => open },
  ], createRandom(5))
  for (; t < 400; t += 1 / 60) { open = t < 100; scene.update({ x: 2, y: 1.6, z: 0 }, 1 / 60) }
  const drops = heard.filter(h => h.id === 'drop'), pauses = drops.slice(1).map((h, i) => h.t - drops[i].t)
  assert.ok(drops.length > 60 && pauses.every(p => p > .9 && p < 9.1))
  assert.ok(new Set(pauses.map(p => p.toFixed(1))).size > 25)
  assert.ok(drops.every((h, i) => h.x < 100 && (i === 0 || h.x !== drops[i - 1].x)))
  assert.ok(!heard.some(h => h.id === 'far') && heard.some(h => h.id === 'valve') && !heard.some(h => h.id === 'valve' && h.t > 103))
})

test('a long frame does not set off everything at once', () => {
  let count = 0
  const scene = createScene({ play() { count++ } }, Array.from({ length: 20 }, () => ({ id: 'drop', at: { x: 0, y: 0, z: 0 }, every: [5, 9] as const })), createRandom(3))
  scene.update({ x: 0, y: 0, z: 0 }, 60)
  assert.ok(count < 4)
})
