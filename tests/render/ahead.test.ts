import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createCard } from './card.ts'

const nothing = () => {}
Object.assign(globalThis, {
  self: globalThis, window: globalThis, innerWidth: 64, innerHeight: 64, devicePixelRatio: 1, addEventListener: nothing, removeEventListener: nothing,
  // three.js asks for ticks forever, which must not keep the test alive.
  requestAnimationFrame: (then: FrameRequestCallback) => setTimeout(() => then(performance.now()), 1).unref(),
  cancelAnimationFrame: nothing,
  document: { createElementNS: () => createCard().canvas, addEventListener: nothing, removeEventListener: nothing },
  ProgressEvent: class { constructor(_: string, what: object) { Object.assign(this, what) } },
})
const { BoxGeometry, Mesh, MeshBasicNodeMaterial } = await import('three/webgpu'), { float, vec3 } = await import('three/tsl')
const { createEngine } = await import('../../src/render/engine.ts')

const THINGS = 30, MARK = 40000, pause = (ms: number) => new Promise(done => setTimeout(done, ms))
/** On a busy computer a fixed time can be too short. */
const soon = async (there: () => boolean) => { for (let i = 0; i < 2000 && !there(); i++) await pause(1) }
/** The real engine with a world of thirty things, each with a program of its own, on a card that does nothing by itself. */
async function start(t: TestContext, card = createCard(), early = 0) {
  // three.js and the engine tell their troubles to the console.
  const told: string[] = []
  for (const kind of ['error', 'warn'] as const) t.mock.method(console, kind, (...what: unknown[]) => { if (kind === 'error') told.push(what.join(' ')) })
  const load = async () => new ArrayBuffer(0), fates: string[] = [], steps: number[] = []
  const engine = await createEngine(card.canvas, { load, map: load, quality: 'low', backend: 'webgl2', onlost: () => fates.push('lost'), onprogress: done => steps.push(done) })
  const add = (from: number, to: number) => { for (let i = from; i < to; i++) {
    const material = new MeshBasicNodeMaterial()
    material.name = 'thing ' + i
    material.colorNode = vec3(float(MARK + i), 0, 0)
    engine.still.add(new Mesh(new BoxGeometry(), material))
  } }
  let until = Infinity
  const work = setInterval(() => { if (card.done < Math.min(card.sent, until)) card.done++ }, 1)
  // Whatever still waits for a program gets it, or it would ask forever.
  t.after(() => { clearInterval(work); card.done = Infinity; engine.dispose() })
  add(0, early || THINGS)
  // The rest of the world arrives while the first programs are on their way.
  if (early) { engine.warm().catch(nothing); await soon(() => card.sent > 5); add(early, THINGS) }
  const compiled = engine.compile().then(() => 'ready', (error: Error) => error.message)
  return { card, engine, told, fates, steps, compiled, stopAt(program: number) { until = program } }
}
/** What the loading screen is told: always more, and at the end all but the last word. */
function counted(steps: number[]) {
  assert.ok(steps.every((step, i) => step > (steps[i - 1] ?? 0)), 'the progress does not always grow')
  assert.equal(steps.at(-1), 0.999)
}
/** The text of one of the things. */
const thing = (i: number) => (text: string) => text.includes(`${MARK + i}.0`)

test('programs go off in groups, and the page never waits for one', async t => {
  const { card, engine, told, steps, compiled } = await start(t)
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready)
  assert.ok(card.sent > THINGS && card.done === card.sent)
  assert.equal(card.stops, 0, 'the page asked for a program before it was done')
  assert.equal(card.idle, 0, 'a fence without work before it')
  assert.ok(card.most > 5 && card.most <= 10, `${card.most} at a time`)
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

test('a device that is lost again and again ends the start', async t => {
  const { card, engine, fates, compiled, stopAt } = await start(t)
  stopAt(12)
  for (let i = 0; i < 4; i++) {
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

test('without any picture nobody waits for one', async t => {
  const { card, engine, compiled } = await start(t)
  assert.equal(await compiled, 'ready')
  for (let i = 0; i < 4; i++) {
    card.lose()
    await pause(20)
    card.restore()
    await pause(20)
  }
  await assert.rejects(engine.settled(), /no picture/)
})
