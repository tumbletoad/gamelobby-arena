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

const THINGS = 30, pause = (ms: number) => new Promise(done => setTimeout(done, ms))
/** The real engine with a world of thirty things, each with a program of its own, on a card that does nothing by itself. */
async function start(t: TestContext, card = createCard()) {
  // three.js and the engine tell their troubles to the console.
  const told: string[] = []
  for (const kind of ['error', 'warn'] as const) t.mock.method(console, kind, (...what: unknown[]) => { if (kind === 'error') told.push(what.join(' ')) })
  const load = async () => new ArrayBuffer(0), fates: string[] = []
  const engine = await createEngine(card.canvas, { load, map: load, quality: 'low', backend: 'webgl2', onlost: () => fates.push('lost') })
  for (let i = 0; i < THINGS; i++) {
    const material = new MeshBasicNodeMaterial()
    material.name = 'thing ' + i
    material.colorNode = vec3(float(1000 + i), 0, 0)
    engine.still.add(new Mesh(new BoxGeometry(), material))
  }
  const steps: number[] = [], compiled = engine.compile(done => steps.push(done)).then(() => 'ready', (error: Error) => error.message)
  let until = Infinity
  const work = setInterval(() => { if (card.done < Math.min(card.sent, until)) card.done++ }, 1)
  // Whatever still waits for a program gets it, or it would ask forever.
  t.after(() => { clearInterval(work); card.done = Infinity; engine.dispose() })
  return { card, engine, told, fates, steps, compiled, stopAt(program: number) { until = program } }
}
/** The text of one of the things. */
const thing = (i: number) => (text: string) => text.includes(`${1000 + i}.0`)

test('programs go off in groups, and the page never waits for one', async t => {
  const { card, engine, told, steps, compiled } = await start(t)
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready)
  assert.ok(card.sent > THINGS && card.done === card.sent)
  assert.equal(card.stops, 0, 'the page asked for a program before it was done')
  assert.ok(card.most > 5 && card.most <= 10, `${card.most} at a time`)
  assert.deepEqual(told, [])
  assert.ok(steps.length > THINGS && steps.every((step, i) => i === 0 || step >= steps[i - 1]), 'the progress goes back')
  assert.equal(steps.at(-1), 1)
})

test('nothing is ready before the last program is there', async t => {
  const { card, engine, steps, compiled, stopAt } = await start(t)
  stopAt(THINGS - 2)
  assert.equal(await Promise.race([compiled, pause(600)]), undefined)
  assert.ok(!engine.ready && steps.at(-1)! < 1)
  stopAt(Infinity)
  assert.equal(await compiled, 'ready')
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
  assert.equal(steps.at(-1), 1)
})

test('a fence that fails without a lost device does not end the start, only the page stands still for the programs', async t => {
  for (const silent of [false, true]) {
    const { card, engine, told, compiled } = await start(t, createCard({ faulty: 2, silent }))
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
  const { card, engine, fates, compiled, stopAt } = await start(t)
  stopAt(12)
  await pause(200)
  card.lose()
  assert.equal(await Promise.race([compiled, pause(300)]), undefined)
  assert.ok(!engine.ready)
  stopAt(Infinity)
  card.restore()
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready)
  assert.deepEqual(fates, [])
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
