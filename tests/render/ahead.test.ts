import assert from 'node:assert/strict'
import { test } from './clock.ts'
import { SphereGeometry } from 'three/webgpu'
import { createCard } from './card.ts'
import { blink, counted, pause, soon, start, thing, THINGS } from './start.ts'

test('programs go off in groups, and the page never waits for one', async t => {
  const { card, engine, told, steps, compiled } = await start(t)
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready)
  assert.ok(card.sent > THINGS && card.done === card.sent)
  assert.equal(card.stops, 0, 'the page asked for a program before it was done')
  assert.equal(card.idle, 0, 'a fence without work before it')
  assert.ok(card.most > 1 && card.most <= 4, `${card.most} at a time`)
  assert.deepEqual(told, [])
  assert.ok(steps.length > THINGS)
  counted(steps)
})

test('the page goes on while the card takes long for one program', async t => {
  const { card, compiled, stopAt } = await start(t)
  stopAt(5)
  // Far more looks than Firefox lets pass when each of them sends.
  while (card.looks < 150) await pause(5)
  assert.ok(card.done <= 5, 'the page made the card hurry')
  assert.equal(card.stops, 0, 'the page stood still')
  stopAt(Infinity)
  assert.equal(await compiled, 'ready')
})

/** Three shapes for each program, with more than 200 kB of corners and as much to join them. */
const large = () => [0, 1, 2].map(() => new SphereGeometry(1, 160, 120))

test('the page goes on while large models go to the card beside the programs', async t => {
  const { card, engine, compiled, stopAt } = await start(t, createCard(), 0, 'low', THINGS, large)
  stopAt(5)
  await pause(400)
  stopAt(Infinity)
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready)
  assert.equal(card.stops, 0, 'the page sent more than the browser takes without an answer')
})

test('the page also goes on after a loss, when the browser hands out the same context again', async t => {
  const { card, engine, compiled, stopAt } = await start(t, createCard({ same: true }), 0, 'low', THINGS, large)
  stopAt(5)
  await pause(400)
  await blink(card)
  stopAt(card.sent + 5)
  await pause(400)
  stopAt(Infinity)
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready)
  assert.equal(card.stops, 0, 'the page sent more than the browser takes without an answer')
})

test('the progress follows the compiler', async t => {
  const { card, steps, compiled, stopAt } = await start(t)
  stopAt(20)
  await soon(() => card.done === 20)
  await pause(200)
  // The programs of `compile()` are a third of the way, and there are about fifty.
  const half = steps.at(-1)!, all = steps.length
  assert.ok(half > 0.08 && half < 0.24, `${half} after 20 programs`)
  stopAt(Infinity)
  assert.equal(await compiled, 'ready')
  assert.ok(steps.length >= all + 6)
  counted(steps)
})

test('nothing is ready before the last program is there', async t => {
  const { card, engine, steps, compiled, stopAt } = await start(t)
  stopAt(THINGS - 2)
  assert.equal(await Promise.race([compiled, pause(600)]), undefined)
  assert.ok(!engine.ready && steps.at(-1)! < 1)
  stopAt(Infinity)
  assert.equal(await compiled, 'ready')
  counted(steps)
  assert.ok(engine.ready && card.stops === 0)
})

test('a program that fails is asked for once more', async t => {
  const card = createCard({ broken: (text, again) => thing(7)(text) && !again })
  const { engine, told, compiled } = await start(t, card)
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready)
  assert.equal(card.texts.filter(thing(7)).length, 2)
  assert.ok(!told.some(line => line.includes('holes')))
})

test('a program that fails twice leaves a hole, and the match starts', async t => {
  const card = createCard({ broken: thing(7) })
  const { engine, told, steps, compiled } = await start(t, card)
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready)
  assert.equal(card.texts.filter(thing(7)).length, 2)
  assert.ok(told.some(line => /holes. 1 programs.*thing 7/.test(line)), told.join('\n'))
  counted(steps)
})

test('a fence that fails without a lost device does not end the start, only the page stands still for the programs', async t => {
  for (const silent of [false, true]) {
    const { card, engine, told, compiled, stopAt } = await start(t, createCard({ faulty: 2, silent }))
    // The card gets no further by itself, or it could be done before the page asks.
    stopAt(0)
    await soon(() => card.stops > 0)
    stopAt(Infinity)
    assert.equal(await compiled, 'ready')
    assert.ok(engine.ready && card.done === card.sent && card.stops > 0)
    assert.deepEqual(told, [])
  }
})

test('without buffers for the copy the start only takes longer', async t => {
  for (const missing of [[1], [2], [1, 2]]) {
    const { card, engine, told, compiled } = await start(t, createCard({ empty: buffer => missing.includes(buffer) }))
    assert.equal(card.deleted.length, 2 - missing.length, 'the buffer without a partner stays')
    assert.ok(!card.bound.get('COPY_WRITE_BUFFER'))
    assert.equal(await compiled, 'ready')
    assert.ok(engine.ready && card.idle > 0 && card.done === card.sent)
    assert.equal(card.stops, 0)
    assert.deepEqual(card.errors, [])
    assert.deepEqual(told, [])
  }
})

test('a context lost during the wait for a fence ends that wait', async t => {
  const { card, engine, compiled, stopAt } = await start(t)
  stopAt(12)
  await soon(() => card.done === 12)
  card.lose()
  await pause(100)
  const { looks } = card
  await pause(100)
  assert.equal(card.looks, looks, 'the page still looks at a fence of the lost context')
  assert.ok(!engine.ready)
  stopAt(Infinity)
  card.restore()
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready && card.idle === 0)
})

test('a context that is back before anybody looks again belongs to the next renderer', async t => {
  // Back at once, and back while somebody already waits to see whether it was a loss.
  for (const seen of [false, true]) {
    const { card, engine, fates, compiled, stopAt } = await start(t)
    stopAt(12)
    await soon(() => card.done === 12)
    let { looks } = card
    await soon(() => card.looks > looks + 5)
    assert.ok(card.sent > 12, 'nobody waits')
    if (seen) { ({ looks } = card); card.drop(); await soon(() => card.looks > looks) }
    await blink(card)
    stopAt(Infinity)
    assert.equal(await compiled, 'ready')
    assert.ok(engine.ready)
    assert.deepEqual([...new Set([...card.dead, ...card.late])], [], 'something from before the loss still works')
    assert.deepEqual(fates, [])
  }
})

test('without any picture nothing is ready', async t => {
  const { engine, compiled } = await start(t, createCard({ broken: () => true }))
  assert.match(await compiled, /last pass/)
  assert.ok(!engine.ready)
})

test('a lost device holds the start until there is a picture again', async t => {
  const { card, engine, fates, steps, compiled, stopAt } = await start(t)
  stopAt(12)
  await pause(200)
  const before = steps.length
  card.lose()
  assert.equal(await Promise.race([compiled, pause(300)]), undefined)
  assert.ok(!engine.ready)
  stopAt(Infinity)
  card.restore()
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready)
  assert.deepEqual(fates, [])
  assert.equal(steps.length, before, 'the progress goes on after the loss')
})

test('a device that is lost twice ends the start', async t => {
  const { card, engine, fates, compiled, stopAt } = await start(t)
  stopAt(12)
  for (let i = 0; i < 2; i++) {
    await pause(100)
    card.lose()
    await pause(20)
    card.restore()
  }
  assert.match(await compiled, /device was lost/)
  assert.ok(!engine.ready)
  assert.deepEqual(fates, ['lost'])
})

test('the first programs are built while the rest still loads, and none of them twice', async t => {
  const { card, engine, steps, compiled } = await start(t, createCard(), 20)
  assert.ok(card.sent > 5 && !engine.ready)
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready && card.stops === 0)
  for (let i = 0; i < THINGS; i++) assert.equal(card.texts.filter(thing(i)).length, 1, `thing ${i}`)
  counted(steps)
})

test('what fails in the early part ends the start as well', async t => {
  const { engine, compiled } = await start(t, createCard({ broken: () => true }), 20)
  assert.match(await compiled, /last pass/)
  assert.ok(!engine.ready)
})

test('a device lost in the early part comes back before the start goes on', async t => {
  const { card, engine, compiled, stopAt } = await start(t, createCard(), 20)
  stopAt(card.done)
  card.lose()
  await pause(50)
  assert.ok(!engine.ready)
  stopAt(Infinity)
  card.restore()
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready)
})

test('a device lost after the start, while the sounds still load, holds everything until it is back', async t => {
  const { card, engine, compiled } = await start(t)
  assert.equal(await compiled, 'ready')
  await engine.settled()
  card.lose()
  const settled = engine.settled().then(() => 'settled')
  assert.equal(await Promise.race([settled, pause(200)]), undefined)
  card.restore()
  assert.equal(await settled, 'settled')
  assert.ok(engine.ready)
  void engine.setQuality('medium')
  await engine.settled()
  assert.equal(engine.stats.quality, 'medium')
})

test('nobody asks for ever whether a picture is done that a loss has ended', async t => {
  const { card, engine, compiled } = await start(t, createCard(), 0, 'auto')
  assert.equal(await compiled, 'ready')
  for (let i = 0; i < 4; i++) engine.render({ x: 0, y: 2, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 }, 1 / 60)
  await blink(card)
  await engine.settled()
  assert.ok(engine.ready)
  assert.deepEqual(card.late, [])
})

test('without any picture nobody waits for one, and all hear of the loss that ended it', async t => {
  const { card, engine, fates, compiled, stopAt } = await start(t), message = 'The graphics device was lost'
  assert.equal(await compiled, 'ready')
  // The first loss ends nothing. Whoever waits goes on waiting for the next picture, which never gets done here.
  stopAt(card.done)
  card.lose()
  const waiting = engine.settled().then(() => 'settled', (error: Error) => error.message)
  await pause(20)
  card.restore()
  assert.equal(await Promise.race([waiting, pause(20)]), undefined)
  assert.deepEqual(fates, [])
  for (let i = 0; i < 3; i++) {
    card.lose()
    await pause(20)
    card.restore()
    await pause(20)
  }
  assert.equal(await waiting, message)
  assert.deepEqual(fates, ['lost'])
  await assert.rejects(engine.settled(), { message })
  await assert.rejects(engine.compile(), { message })
  engine.dispose()
  await assert.rejects(engine.settled(), { message })
})

test('a loss that came back is not the reason of a later end', async t => {
  const { card, engine, compiled } = await start(t)
  assert.equal(await compiled, 'ready')
  await blink(card)
  await engine.settled()
  engine.dispose()
  await assert.rejects(engine.settled(), { message: 'There is no picture any more' })
})
