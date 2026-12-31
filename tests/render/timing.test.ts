// The game never asks a card how long something takes. On both ways of drawing the cards are made up and count every call about a time, from the start to the end.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { during, finish, pass, test } from './clock.ts'
import { card, open } from './device.ts'
import type { Engine } from '../../src/render/engine.ts'
import { clock } from '../../tools/stage/clock.ts'

const view = { x: 0, y: 2, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 }
const quiet = (t: TestContext) => { for (const kind of ['log', 'info', 'warn'] as const) t.mock.method(console, kind, () => {}) }
const turn = () => new Promise(done => setImmediate(done))
/** Plays that many seconds, and answers with the number of pictures. */
async function play(engine: Engine, seconds: number, pace = 1000 / 60) {
  let pictures = 0
  for (let at = 0; at < seconds * 1000; at += pace) { if (engine.render(view, pace / 1000)) pictures++; await pass(pace) }
  return pictures
}

test('no picture on WebGPU asks for a time or whether the card is done, whatever happens in between', async t => {
  quiet(t)
  const engine = await open(t, 'auto') as any
  assert.ok(await play(engine, 20) > 1100)
  // A row of fixed levels, each with a few pictures, and other sizes.
  for (const level of ['low', 'high', 'ultra', 'medium']) { await during(engine.setQuality(level)); await play(engine, 2) }
  engine.resize(80, 60, 1)
  await play(engine, 1)
  await during(engine.setQuality('auto'))
  await play(engine, 6)
  // The device goes, and the next one shows the picture.
  engine.renderer.onDeviceLost({ message: 'unknown' })
  await during(engine.settled())
  assert.ok(await play(engine, 20) > 1100)
  // The end counts too, with all that three.js gives back.
  await finish(engine)
  assert.deepEqual([card.lists, card.passes, card.readings, card.questions], [0, 0, 0, 0])
})

test('`auto` is the first guess, however slow the pictures come', async t => {
  quiet(t)
  const engine = await open(t, 'auto') as any, guessed = [engine.stats.quality, engine.scale]
  for (const pace of [1000 / 60, 40, 200]) await play(engine, 20, pace)
  assert.deepEqual([engine.stats.quality, engine.scale], guessed)
})

test('the made-up card counts every question for a time', async t => {
  quiet(t)
  const engine = await open(t, 'medium') as any
  clock(engine).whole = true
  await play(engine, 0.2)
  assert.ok(card.lists > 0 && card.passes > 0 && card.readings > 0)
  const { passes } = card
  for (const kind of ['beginRenderPass', 'beginComputePass']) {
    engine.renderer.backend.device.createCommandEncoder()[kind]({ colorAttachments: [], timestampWrites: {} })
  }
  assert.equal(card.passes, passes + 2, 'in passes of both kinds')
})

test('our own clock times a picture and its parts, and ends its timer when a draw fails', async t => {
  quiet(t)
  const engine = await open(t, 'medium') as any, own = clock(engine), { backend } = engine.renderer
  let begun = 0, ended = 0
  backend.beginTimer = () => { begun++; return {} }
  backend.endTimer = async () => { ended++; return { delta: 7 } }
  await play(engine, 1)
  assert.equal(begun, 0)
  own.whole = true
  await play(engine, 1)
  assert.equal(own.gpu, 7)
  own.apart = true
  await play(engine, 1)
  assert.ok(Object.keys(own.parts).length > 5 && Object.values(own.parts).every(ms => ms === 7))
  const { graph } = engine, { draw } = graph
  graph.draw = () => { throw new Error('a draw failed') }
  own.apart = false
  assert.throws(() => engine.render(view, 0.016), /a draw failed/)
  graph.draw = draw
  await turn()
  assert.equal(begun, ended)
  assert.ok(await play(engine, 1) > 50)
})
