// Somebody changes the quality while the start waits for the sounds, or in a match, and the tab is hidden.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from './clock.ts'
import { createCard } from './card.ts'
import { blink, pause, soon, start } from './start.ts'

/** From now on the screen gives no ticks, until the function that comes back is called. */
function hide(t: TestContext) {
  const { requestAnimationFrame: tick } = globalThis, waiting: FrameRequestCallback[] = []
  globalThis.requestAnimationFrame = then => waiting.push(then)
  const show = () => { globalThis.requestAnimationFrame = tick; for (const then of waiting.splice(0)) tick(then) }
  t.after(show)
  return show
}
/** Counts short pauses and not the clock, because a test that the computer holds up for seconds did not wait. */
const within = async (job: Promise<unknown>, ms = 5000) => {
  const done = job.then(() => true)
  for (let i = 0; i < ms / 15; i++) if (await Promise.race([done, pause(15).then(() => false)])) return 'done'
  return 'still waiting'
}
const ready = async (t: TestContext, card = createCard({ parallel: true })) => {
  const all = await start(t, card, 0, 'low', 3)
  assert.equal(await all.compiled, 'ready')
  return all
}
const view = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1, zoom: 1 }

test('a change of quality during the start needs no tick of the screen', async t => {
  const { engine } = await ready(t)
  hide(t)
  const change = engine.setQuality('medium')
  assert.equal(await within(engine.settled()), 'done')
  await change
  assert.equal(engine.stats.quality, 'medium')
  assert.ok(engine.ready)
})

test('of two changes shortly after each other during the start the last one counts', async t => {
  for (const [first, last] of [['medium', 'low'], ['medium', 'high'], ['high', 'medium']] as const) {
    const { engine } = await ready(t), show = hide(t)
    const changes = [engine.setQuality(first), pause(3).then(() => engine.setQuality(last))]
    assert.equal(await within(Promise.all(changes)), 'done')
    assert.equal(await within(engine.settled()), 'done')
    assert.equal(engine.stats.quality, last)
      show()
  }
})

test('a device that is lost during such a change comes back without a tick of the screen', async t => {
  const { card, engine, stopAt } = await ready(t), { sent } = card
  hide(t)
  stopAt(sent + 2)
  const change = engine.setQuality('medium')
  await soon(() => card.done === sent + 2)
  await blink(card)
  stopAt(Infinity)
  assert.equal(await within(engine.settled()), 'done')
  await change
  assert.ok(engine.ready)
})

test('in a match a change of quality waits for the tab to come back, and the picture goes on with the old one', async t => {
  const { engine } = await ready(t)
  engine.render(view, 0)
  const show = hide(t), change = engine.setQuality('medium')
  assert.equal(await within(change, 300), 'still waiting')
  assert.ok(engine.ready)
  assert.equal(engine.stats.quality, 'low')
  engine.render(view, 0.016)
  show()
  assert.equal(await within(change), 'done')
  assert.equal(engine.stats.quality, 'medium')
  await engine.settled()
  engine.render(view, 0.016)
})
