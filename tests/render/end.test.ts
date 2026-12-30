// What a lost device leads to: one attempt per match, and none after a hang. All signals are made up, and no card is asked.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createCard } from './card.ts'
import { blink, pause, soon, start } from './start.ts'

const parallel = true
/** A match that draws pictures. */
async function match(t: TestContext) {
  const all = await start(t, createCard({ parallel }), 0, 'low', 3)
  assert.equal(await all.compiled, 'ready')
  // Whoever asks for a device makes a canvas, a renderer or a question to the browser.
  const { engine, card } = all, own = engine as any
  let asked = 0
  const { getContext } = card.canvas, { createElementNS } = document
  card.canvas.getContext = ((...what: [string]) => { asked++; return getContext.apply(card.canvas, what) }) as any
  document.createElementNS = ((...what: [any, any]) => { asked++; return createElementNS.apply(document, what) }) as any
  t.after(() => { document.createElementNS = createElementNS })
  const look = () => engine.render({ x: 0, y: 2, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 }, 1 / 60)
  look()
  return { ...all, look, asked: () => asked, tell: (message: string, reason: string | null = 'unknown') => own.renderer.onDeviceLost({ api: 'WebGPU', message, reason }) }
}
/** Nothing may ask for a device again, whatever the game does. */
async function silent({ engine, card, look, asked, fates }: Awaited<ReturnType<typeof match>>) {
  const before = asked(), { calls } = card
  await engine.setQuality('high')
  await engine.setQuality('auto')
  engine.resize(100, 50, 2)
  look()
  await assert.rejects(engine.warm())
  await assert.rejects(engine.compile())
  await assert.rejects(engine.light.refresh())
  await assert.rejects(engine.settled())
  card.restore()
  await pause(700)
  assert.deepEqual([asked(), card.calls, engine.ready, ...fates], [before, calls, false, 'lost'])
}

for (const words of [
  'ID3D12Device::GetDeviceRemovedReason failed with DXGI_ERROR_DEVICE_HUNG (0x887A0006)',
  'Metal command buffer failed: Caused GPU Hang Error (00000003:kIOGPUCommandBufferCallbackErrorHang) (domain=MTLCommandBufferErrorDomain, code=3)',
  'Metal command buffer failed: Caused GPU Timeout Error (00000002:kIOGPUCommandBufferCallbackErrorTimeout) (domain=MTLCommandBufferErrorDomain, code=2)',
  'Metal command buffer failed: Ignored (for causing prior/excessive GPU errors) (00000004:kIOGPUCommandBufferCallbackErrorSubmissionsIgnored)',
  'vkQueueSubmit failed with VK_TIMEOUT', 'The GPU timed out',
]) test(`a named hang ends it at once: ${words}`, async t => {
  const all = await match(t), before = all.asked()
  all.tell(words)
  // Not even a turn later.
  assert.deepEqual(all.fates, ['lost'])
  assert.equal(all.asked(), before)
  await silent(all)
})

for (const words of [
  'Unknown reason', 'The device was lost, and nothing did change', 'A valid external Instance reference no longer exists.', 'ID3D12Device::GetDeviceRemovedReason failed with DXGI_ERROR_DEVICE_REMOVED (0x887A0005)',
  // Another program was to blame.
  'ID3D12Device::GetDeviceRemovedReason failed with DXGI_ERROR_DEVICE_RESET (0x887A0007)', 'Metal command buffer failed: Innocent Victim of GPU Error/Recovery (00000005:kIOGPUCommandBufferCallbackErrorInnocentVictim)',
  'vkQueueSubmit failed with VK_ERROR_DEVICE_LOST',
]) test(`any other loss gets one attempt on the lowest quality: ${words}`, async t => {
  const all = await match(t), { engine, card, fates, look } = all
  card.drop()
  all.tell(words)
  assert.ok(!engine.ready)
  look()
  await pause(1)
  card.restore()
  await engine.settled()
  assert.deepEqual([engine.ready, engine.stats.quality, card.losses, ...fates], [true, 'low', 1])
  look()
})

test('a second loss ends it, also ten minutes after the first one', async t => {
  const all = await match(t), { engine, card, fates } = all, { now } = performance
  await blink(card)
  await engine.settled()
  assert.deepEqual([engine.ready, ...fates], [true])
  t.after(() => { performance.now = now })
  performance.now = () => now.call(performance) + 600_000
  const before = all.asked()
  await blink(card)
  assert.deepEqual([engine.ready, all.asked(), ...fates], [false, before, 'lost'])
  await silent(all)
})

test('a loss while loading uses up the attempt', async t => {
  const { card, engine, fates, compiled, stopAt } = await start(t, createCard({ parallel }))
  stopAt(12)
  await soon(() => card.done === 12)
  await blink(card)
  stopAt(Infinity)
  assert.equal(await compiled, 'ready')
  await engine.settled()
  assert.deepEqual([engine.ready, ...fates], [true])
  await blink(card)
  assert.deepEqual([engine.ready, ...fates], [false, 'lost'])
})

test('a hang while loading ends the start', async t => {
  const { card, engine, fates, compiled, stopAt } = await start(t, createCard({ parallel }))
  stopAt(12)
  await soon(() => card.done === 12)
  ;(engine as any).renderer.onDeviceLost({ api: 'WebGPU', message: 'DXGI_ERROR_DEVICE_HUNG', reason: 'unknown' })
  assert.deepEqual(fates, ['lost'])
  assert.match(await compiled, /device was lost.*HUNG/)
  await assert.rejects(engine.settled())
})

test('a hang before the engine listens ends the start as well', async t => {
  const { WebGPURenderer } = await import('three/webgpu'), stage = Object.getPrototypeOf(WebGPURenderer.prototype), { init } = stage
  t.after(() => { stage.init = init })
  stage.init = async function () { stage.init = init; await init.call(this); this.onDeviceLost({ api: 'WebGPU', message: 'DXGI_ERROR_DEVICE_HUNG', reason: 'unknown' }) }
  await assert.rejects(start(t), /device was lost.*HUNG/)
})

/** Time passes only when the test says so. */
const stand = (t: TestContext) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(done => setImmediate(done)) }
  return async (ms: number) => { await settle(); t.mock.timers.tick(ms); await settle() }
}

test('without a new context within fifteen seconds it is over, and one that comes later is left alone', async t => {
  const all = await match(t), pass = stand(t), before = all.asked()
  all.card.lose()
  await pass(14_900)
  assert.deepEqual(all.fates, [])
  // An error waits a second for the word of a lost device.
  await pass(200)
  await pass(1000)
  assert.deepEqual(all.fates, ['lost'])
  t.mock.timers.reset()
  assert.equal(all.asked(), before)
  await silent(all)
})

for (const answer of ['nothing', 'no adapter', 'no device']) test(`WebGPU ends after fifteen seconds as well, when the browser answers with ${answer}`, async t => {
  const all = await match(t), pass = stand(t), { navigator } = globalThis, { engine } = all as any
  let questions = 0
  t.after(() => { Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true }) })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { gpu: { requestAdapter: () => {
    questions++
    return answer === 'nothing' ? new Promise(() => {}) : Promise.resolve(answer === 'no adapter' ? null : {})
  } } } })
  if (answer === 'no device') {
    const { WebGPURenderer } = await import('three/webgpu'), stage = Object.getPrototypeOf(WebGPURenderer.prototype), { init } = stage
    t.after(() => { stage.init = init })
    stage.init = () => new Promise(() => {})
  }
  engine.stats.backend = 'webgpu'
  all.tell('Unknown reason')
  for (let i = 0; i < 29; i++) await pass(500)
  assert.deepEqual(all.fates, [])
  await pass(600)
  await pass(1000)
  assert.deepEqual(all.fates, ['lost'])
  assert.equal(questions, answer === 'no adapter' ? 30 : 1)
  for (let i = 0; i < 10; i++) await pass(500)
  assert.equal(questions, answer === 'no adapter' ? 30 : 1, 'somebody still asks for a device')
  await engine.setQuality('high')
  assert.deepEqual(all.fates, ['lost'])
})
