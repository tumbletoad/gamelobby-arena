// The context of WebGL goes away and comes back at every point of a start. It takes a while, so it has a file of its own.
import assert from 'node:assert/strict'
import { test } from './clock.ts'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { createCard } from './card.ts'
import { blink, pause, soon, start } from './start.ts'

const { WebGPURenderer } = await import('three/webgpu')

for (const parallel of [false, true]) test(`wherever a start loses its context and has it back at once, nothing old touches it, in a browser like ${parallel ? 'Chrome' : 'Firefox'}`, async t => {
  const turn = () => new Promise(done => setImmediate(done)), { now } = performance, stage = Object.getPrototypeOf(WebGPURenderer.prototype), { _finishPreCompile: finish } = stage
  // three.js gives the page a turn after 8 ms of work. With this clock it does so after every thing it builds.
  let built = 0
  performance.now = () => now.call(performance) + built * 10
  stage._finishPreCompile = function () { built++; finish.call(this) }
  // Node hands out a thousand messages in one turn of the page, a browser one.
  const { MessageChannel: real } = globalThis
  t.after(() => { globalThis.MessageChannel = real; performance.now = now; stage._finishPreCompile = finish })
  globalThis.MessageChannel = class {
    port1 = { onmessage: null as ((event: object) => void) | null, close() { this.onmessage = null } }
    port2 = { postMessage: () => { setImmediate(() => this.port1.onmessage?.({})) } }
  } as any
  /** A start that loses its context as soon as the card has heard and three.js has built `at` things together. Gives all such numbers at which the page had a turn. */
  const run = async (at: number) => {
    const card = createCard({ parallel }), steps = new Set<number>(), before = built, there = () => card.calls + built - before
    let done = false
    const watch = (async () => { for (; !done && !t.signal.aborted; await turn()) {
      steps.add(there())
      // One program is done with every turn.
      if (card.done < card.sent) card.done++
      if (card.losses || there() < at) continue
      await blink(card)
    } })()
    try {
      const { engine, compiled, close } = await start(t, card, 1, 'low', 2)
      assert.equal(await compiled, 'ready')
      done = true
      await watch
      await engine.settled()
      await pause(10)
      assert.ok(engine.ready)
      assert.deepEqual([...new Set([...card.late, ...card.dead])], [])
      close()
      return [...steps]
    } catch (error) { throw new Error(`lost at ${at}: ${(error as Error).stack}`) } finally { done = true }
  }
  const steps = (await run(Infinity)).filter(step => step)
  t.diagnostic(`${steps.length} steps`)
  assert.ok(steps.length > 20)
  for (const step of steps) await run(step)
})

test('three.js stops at the next thing of its row once the context is lost', async t => {
  const { card, engine, compiled, stopAt } = await start(t, createCard({ parallel: true }))
  stopAt(12)
  await soon(() => card.done === 12)
  const { backend } = (engine as any).renderer, { createNodeBuilder: create } = backend
  let built = 0
  backend.createNodeBuilder = (...what: unknown[]) => { built++; return create.apply(backend, what) }
  await blink(card)
  stopAt(Infinity)
  assert.equal(await compiled, 'ready')
  assert.equal(built, 0, 'the old renderer still builds shaders')
})

test('a device that is lost before the engine listens is replaced', async t => {
  const card = createCard(), stage = Object.getPrototypeOf(WebGPURenderer.prototype), { init } = stage
  // The picture after a loss is made before the test has its engine, so the card has to work from the beginning.
  const work = setInterval(() => { if (card.done < card.sent) card.done++ }, 1)
  t.after(() => { clearInterval(work); stage.init = init })
  stage.init = async function () { stage.init = init; await init.call(this); card.lose(); setTimeout(card.restore, 5) }
  const { engine, compiled } = await start(t, card)
  assert.equal(await compiled, 'ready')
  assert.ok(engine.ready)
  assert.equal(card.losses, 1)
  assert.deepEqual([...card.late, ...card.dead], [])
})

test('a start that loses its device in a hidden tab gets on without a tick of the screen', async t => {
  const { requestAnimationFrame: ticks } = globalThis
  t.after(() => { globalThis.requestAnimationFrame = ticks })
  const { card, engine, compiled, stopAt } = await start(t, createCard({ parallel: true }))
  globalThis.requestAnimationFrame = () => 0
  stopAt(12)
  await soon(() => card.done === 12)
  await blink(card)
  stopAt(Infinity)
  assert.equal(await Promise.race([compiled, pause(5000)]), 'ready')
  assert.ok(engine.ready)
})

test('nothing keeps the old renderer in memory', async t => {
  setFlagsFromString('--expose_gc')
  const collect = runInNewContext('gc') as () => void, card = createCard(), { engine, compiled } = await start(t, card, 0, 'low', 3)
  assert.equal(await compiled, 'ready')
  const old = (() => new WeakRef((engine as any).renderer))()
  await blink(card)
  await engine.settled()
  // The stand-in of the console keeps where it was called from, and the old renderer with it.
  for (const kind of ['warn', 'error'] as const) (console[kind] as any).mock.resetCalls()
  for (let i = 0; i < 40 && old.deref(); i++) { await pause(5); collect() }
  assert.ok(!old.deref())
})
