// When the card is asked for its time on WebGPU. The device is made up. It counts every query, also those that nobody reads.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { card, open } from './device.ts'
import type { Engine } from '../../src/render/engine.ts'

const view = { x: 0, y: 2, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 }
const quiet = (t: TestContext) => { for (const kind of ['log', 'info', 'warn'] as const) t.mock.method(console, kind, () => {}) }
/** Plays that many seconds with so many milliseconds between two pictures, and answers with the seconds in which there was a query of any kind. */
async function play(engine: Engine, seconds: number, pace = 1000 / 60) {
  const busy: number[] = []
  let queries = 0
  for (let at = 0; at < seconds * 1000; at += pace) {
    const before = card.passes + card.readings + card.lists
    engine.render(view, pace / 1000)
    await new Promise(done => setImmediate(done))
    const now = card.passes + card.readings + card.lists - before
    queries += now
    if (now && busy.at(-1) !== Math.floor(at / 1000)) busy.push(Math.floor(at / 1000))
  }
  return { busy, queries }
}

test('at a fixed quality there is no query at all, not even while the engine starts, until somebody watches the number', async t => {
  quiet(t)
  const engine = await open('medium')
  assert.deepEqual([card.lists, card.passes, card.readings], [0, 0, 0])
  assert.deepEqual(await play(engine, 70), { busy: [], queries: 0 })
  assert.equal(engine.stats.gpu, null)
  engine.watched = true
  card.time = 7
  const seen = await play(engine, 5)
  assert.deepEqual(seen.busy, [0, 1, 2, 3, 4])
  assert.ok(Math.abs(engine.stats.gpu! - 7) < 0.01)
  engine.watched = false
  await play(engine, 0.1)
  assert.deepEqual(await play(engine, 70), { busy: [], queries: 0 })
  engine.dispose()
})

test('`auto` asks at the beginning of every fifteen seconds, for less than 15 % of the pictures', async t => {
  quiet(t)
  card.time = 5
  const engine = await open('auto'), before = card.readings
  // A round ends with the first picture after its fifteen seconds, and a look goes on until there are sixty answers.
  const { busy } = await play(engine, 130)
  assert.deepEqual(busy.filter(second => (second + 1) % 15 > 6), [])
  assert.deepEqual([...new Set(busy.map(second => Math.floor((second + 1) / 15)))], [0, 1, 2, 3, 4, 5, 6, 7, 8])
  const share = (card.readings - before) / (130 * 60)
  t.diagnostic(`${(share * 100).toFixed(1)} %`)
  assert.ok(share < 0.15)
  engine.dispose()
})

test('a card that gets slow is asked until it is known, and the picture gets easier', async t => {
  quiet(t)
  card.time = 5
  const engine = await open('auto'), levels = [engine.stats.quality]
  await play(engine, 20)
  assert.equal(engine.stats.quality, levels[0])
  card.time = 40
  for (let second = 0; second < 40; second++) {
    await play(engine, 1, 40)
    if (engine.stats.quality !== levels.at(-1)) levels.push(engine.stats.quality)
    await engine.settled()
  }
  t.diagnostic(levels.join(', '))
  assert.ok(levels.length > 2)
  engine.dispose()
})
