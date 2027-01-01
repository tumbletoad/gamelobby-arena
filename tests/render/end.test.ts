// What a lost device leads to: one attempt per match, and none after a hang. All signals are made up, and no card is asked.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { TestContext } from 'node:test'
import { test } from './clock.ts'
import { Input } from '../../src/client/input.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { round } from '../../src/client/round.ts'
import { Button } from '../../src/sim/types.ts'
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
  await pass(200)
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
  assert.deepEqual(all.fates, ['lost'])
  assert.equal(questions, answer === 'no adapter' ? 30 : 1)
  for (let i = 0; i < 10; i++) await pass(500)
  assert.equal(questions, answer === 'no adapter' ? 30 : 1, 'somebody still asks for a device')
  await engine.setQuality('high')
  assert.deepEqual(all.fates, ['lost'])
})

/** A browser with WebGPU for the next attempt. It counts every question, and answers when the test says so. */
function browser(t: TestContext, engine: any) {
  const { navigator } = globalThis, answers: ((adapter: object | null) => void)[] = [], devices: ((device: object) => void)[] = [], destroyed: object[] = []
  t.after(() => { Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true }) })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { gpu: { requestAdapter: () => new Promise(done => { answers.push(done) }) } } })
  engine.options.backend = undefined
  engine.stats.backend = 'webgpu'
  const adapter = { features: new Set(), requestDevice: () => new Promise(done => { devices.push(done) }) }
  const device = () => { const own = { features: new Set(['core-features-and-limits']), lost: new Promise(() => {}), limits: {}, destroy() { destroyed.push(own) } }; return own }
  return { answers, devices, destroyed, adapter, device }
}
const passed = async () => { for (let i = 0; i < 30; i++) await new Promise(done => setImmediate(done)) }

for (const [name, answer] of [['an adapter', true], ['the word that there is none', false]] as const) test(`${name} that comes after the fifteen seconds leads to no device and to no other way`, async t => {
  const all = await match(t), pass = stand(t), { answers, devices, adapter } = browser(t, all.engine), before = all.asked()
  all.tell('Unknown reason')
  await pass(10)
  answers[0]!(adapter)
  await passed()
  // three.js has asked again for itself.
  assert.equal(answers.length, 2)
  await pass(15_000)
  assert.deepEqual(all.fates, ['lost'])
  answers[1]!(answer ? adapter : null)
  await pass(5000)
  assert.deepEqual([answers.length, devices.length, all.asked(), ...all.fates], [2, 0, before, 'lost'])
})

test('a device that comes after the fifteen seconds goes back at once', async t => {
  const all = await match(t), pass = stand(t), { answers, devices, destroyed, adapter, device } = browser(t, all.engine), before = all.asked()
  all.tell('Unknown reason')
  await pass(10)
  answers[0]!(adapter)
  await passed()
  answers[1]!(adapter)
  await passed()
  assert.equal(devices.length, 1)
  await pass(15_000)
  assert.deepEqual([destroyed.length, ...all.fates], [0, 'lost'])
  devices[0]!(device())
  await pass(5000)
  assert.deepEqual([destroyed.length, answers.length, devices.length, all.asked()], [1, 2, 1, before])
})

test('whoever closes the game while the graphics start again starts nothing', async t => {
  const all = await match(t), { engine, card } = all, before = all.asked()
  card.lose()
  await pause(5)
  engine.dispose()
  const { calls } = card
  card.restore()
  await pause(200)
  assert.deepEqual([all.asked(), card.calls, engine.ready, ...all.fates], [before, calls, false])
})

test('a change of quality that is under way then does not look at the card any more', async t => {
  const all = await match(t), engine = all.engine as any
  engine.asked = 'high'
  let built = () => {}
  engine.ahead = () => new Promise<void>(done => { built = done })
  engine.settings = { ...engine.settings, simple: false }
  const change = engine.setQuality('auto')
  await passed()
  engine.dispose()
  engine.card = null
  const before = all.asked()
  built()
  await change
  assert.deepEqual([all.asked(), engine.card], [before, null])
})

for (const when of ['the first adapter', 'the second adapter', 'the device']) test(`the same while WebGPU waits for ${when}`, async t => {
  const all = await match(t), { answers, devices, destroyed, adapter, device } = browser(t, all.engine), before = all.asked()
  all.tell('Unknown reason')
  await passed()
  if (when !== 'the first adapter') { answers[0]!(adapter); await passed() }
  if (when === 'the device') { answers[1]!(adapter); await passed() }
  const had = [answers.length, devices.length]
  all.engine.dispose()
  answers.at(-1)!(adapter)
  devices[0]?.(device())
  await pause(700)
  assert.deepEqual([answers.length, devices.length, all.asked(), destroyed.length, ...all.fates], [...had, before, devices.length])
})

test('nobody asks the browser for a context back after the last loss', async t => {
  const lose = (card: ReturnType<typeof createCard>, statusMessage = '') => {
    const event = Object.assign(new Event('webglcontextlost', { cancelable: true }), { statusMessage })
    card.drop()
    card.canvas.dispatchEvent(event)
    return event.defaultPrevented
  }
  const first = await match(t)
  assert.ok(lose(first.card))
  await pause(1)
  first.card.restore()
  await first.engine.settled()
  assert.ok(!lose(first.card))
  assert.deepEqual(first.fates, ['lost'])
  const second = await match(t)
  assert.ok(!lose(second.card, 'The GPU hung'))
  assert.deepEqual(second.fates, ['lost'])
})

test('a new quality that somebody asks for during a wait in vain asks for nothing either', async t => {
  const all = await match(t), pass = stand(t), before = all.asked()
  all.card.lose()
  await pass(10)
  const change = all.engine.setQuality('auto')
  await pass(15_000)
  await change
  await pass(3000)
  assert.deepEqual([all.asked(), ...all.fates], [before, 'lost'])
})

test('the lobby hears exactly once that a start has failed, whatever ends it', async t => {
  const hang = (engine: any) => engine.renderer.onDeviceLost({ message: 'DXGI_ERROR_DEVICE_HUNG', reason: 'unknown' })
  type Start = Awaited<ReturnType<typeof start>>
  const ways: Record<string, (all: Start) => Promise<unknown>> = {
    'a hang while loading': async ({ engine }) => { hang(engine) },
    'two losses while loading': async ({ card, engine }) => {
      const { renderer } = engine as any
      await blink(card)
      await soon(() => (engine as any).renderer !== renderer)
      await blink(card)
    },
    'a hang after the last program': async ({ engine, compiled }) => { await compiled; hang(engine) },
    'a hang in the match': async ({ engine, compiled }) => { await compiled; await pause(20); hang(engine) },
    'a hang that comes twice': async ({ engine }) => { const { renderer } = engine as any, tell = renderer.onDeviceLost; hang(engine); tell({ message: 'hung' }) },
  }
  for (const [name, end] of Object.entries(ways)) {
    const told: unknown[] = []
    await round({ failed: (...why: unknown[]) => { told.push(why) } }, async fail => {
      const all = await start(t, createCard({ parallel }), 0, 'low', 3, undefined, () => fail('graphics'))
      void end(all)
      const answer = await all.compiled
      if (answer !== 'ready') throw new Error(answer)
      await all.engine.settled()
    })
    await pause(60)
    assert.deepEqual(told, [['graphics']], name)
  }
  // Without a loss, and without an engine.
  for (const play of [() => Promise.reject(new Error('no map')), async (fail: () => void) => { fail(); fail(); throw new Error('no picture') }]) {
    const told: unknown[] = []
    await round({ failed: (...why: unknown[]) => { told.push(why) } }, play)
    assert.deepEqual(told, [[]])
  }
  let failed = 0
  await round({ failed() { failed++ } }, async () => {})
  assert.equal(failed, 0)
})

test('who holds fire while the graphics go away and come back between two pictures has to press again', async t => {
  const game = JSON.parse(readFileSync(new URL('../../game.json', import.meta.url), 'utf8'))
  const input = new Input(readPreferences(Object.fromEntries(game.localSettings.map((s: { id: string; default: unknown }) => [s.id, s.default]))))
  const all = await match(t), { engine, card } = all, view = { x: 0, y: 2, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 }
  // As in the game.
  ;(engine as any).options.ongone = () => { input.blind = true }
  const draw = () => { if (engine.render(view, 1 / 60)) input.blind = false }, doing = (at: number) => { const { buttons, forward } = input.take(at); return [buttons & Button.fire, forward] }
  input.press(1, 'Mouse0', true); input.press(1, 'KeyW', true)
  draw()
  assert.deepEqual(doing(8), [Button.fire, 1])
  card.lose()
  // In the same moment, without a picture.
  assert.deepEqual(doing(16), [0, 0])
  await pause(1)
  card.restore()
  await engine.settled()
  assert.ok(engine.ready)
  // The picture is there, but nobody has seen one.
  input.press(17, 'KeyD', true); input.press(17, 'Mouse0', true)
  assert.deepEqual(doing(24), [0, 0])
  draw()
  assert.deepEqual(doing(32), [0, 0])
  input.press(33, 'Mouse0', false); input.press(34, 'Mouse0', true)
  assert.deepEqual(doing(40), [Button.fire, 0])
})

/** three.js asks the browser and gets no answer. */
async function mute(t: TestContext) {
  const { WebGPURenderer } = await import('three/webgpu'), stage = Object.getPrototypeOf(WebGPURenderer.prototype), { init } = stage, made: any[] = []
  const back = () => { stage.init = init }
  t.after(back)
  stage.init = function () { made.push(this); return new Promise(() => {}) }
  return { made, back }
}

test('a hang while three.js still waits for its answers ends the start at once', async t => {
  const { made } = await mute(t)
  let lost = 0
  const engine = start(t, createCard({ parallel }), 0, 'low', 3, undefined, () => lost++)
  const failed = assert.rejects(engine, /device was lost.*HUNG/)
  await passed()
  assert.equal(made.length, 1)
  made[0].onDeviceLost({ api: 'WebGPU', message: 'DXGI_ERROR_DEVICE_HUNG', reason: 'unknown' })
  assert.equal(lost, 1)
  await failed
  await pause(50)
  assert.deepEqual([lost, made.length], [1, 1])
})

test('another loss at that point gets its attempt', async t => {
  const { made, back } = await mute(t), card = createCard({ parallel }), work = setInterval(() => { if (card.done < card.sent) card.done++ }, 1)
  t.after(() => clearInterval(work))
  let lost = 0
  const engine = start(t, card, 0, 'low', 3, undefined, () => lost++)
  await passed()
  back()
  card.drop()
  made[0].onDeviceLost({ api: 'WebGL', message: 'Unknown reason', reason: null })
  await pause(1)
  card.restore()
  const all = await engine
  assert.equal(await all.compiled, 'ready')
  assert.deepEqual([all.engine.ready, lost, made.length], [true, 0, 1])
})

test('a first start without any answer ends by itself, well before the lobby gives up', async t => {
  await mute(t)
  const pass = stand(t), engine = start(t, createCard({ parallel }), 0, 'low', 3), failed = assert.rejects(engine, /gave no graphics/)
  let over = false
  void failed.then(() => { over = true })
  await pass(59_000)
  assert.ok(!over)
  await pass(1001)
  // An error waits a second for the word of a lost device.
  await pass(1001)
  await failed
})

test('a loss after a start that failed for another reason brings nothing back', async t => {
  const { WebGPURenderer } = await import('three/webgpu'), stage = Object.getPrototypeOf(WebGPURenderer.prototype), { init } = stage, card = createCard()
  t.after(() => { stage.init = init })
  // three.js asks for its start again when it ends, so this counts renderers.
  const made = new Set<object>()
  let lost = 0
  stage.init = async function () { made.add(this); await init.call(this); throw new Error('something else') }
  await assert.rejects(start(t, card, 0, 'low', 3, undefined, () => lost++), /something else/)
  await blink(card)
  await pause(50)
  assert.deepEqual([made.size, lost], [1, 0])
})

test('a start that breaks off for another reason closes the engine before the lobby hears of it, and a later loss brings nothing back', async t => {
  let all!: Awaited<ReturnType<typeof match>>, before = 0
  const told: boolean[] = []
  await round({ failed() { told.push((all.engine as any).over) } }, async fail => {
    all = await match(t)
    fail.keep(all.engine)
    before = all.asked()
    await Promise.all([all.engine.compile(), Promise.reject(new Error('no sound'))])
  })
  await pause(5)
  const { calls } = all.card
  await blink(all.card)
  await pause(50)
  assert.deepEqual([told, all.asked(), all.card.calls, all.engine.ready, ...all.fates], [[true], before, calls, false])
})

test('the lobby hears of a failure also when something cannot be closed, and what comes later is closed at once', async () => {
  const seen: string[] = []
  let later!: { keep(part: { dispose(): void }): void }
  await round({ failed() { seen.push('failed') } }, async fail => {
    later = fail
    fail.keep({ dispose() { throw new Error('stuck') } })
    fail.keep({ dispose() { seen.push('first') } })
    throw new Error('no map')
  })
  later.keep({ dispose() { seen.push('late') } })
  assert.deepEqual(seen, ['first', 'failed', 'late'])
})

/** How the picture ends for good, and how often each renderer is closed, in the order in which they were made. The engine asks for it more than once, and `init` in device.ts lets it happen once. */
const losses: [string, number[], (all: Awaited<ReturnType<typeof match>>, stage: any) => Promise<void>][] = [
  ['a named hang', [1], async ({ tell }) => { tell('The GPU timed out') }],
  ['a second loss', [1, 1], async ({ card, engine }) => { await blink(card); await engine.settled(); await blink(card) }],
  ['no new context', [1], async ({ card }) => { card.lose(); await pause(15_100) }],
  ['a new start that fails', [1, 1], async ({ card, fates }, stage) => { stage.init = async () => { throw new Error('no device') }; await blink(card); await soon(() => fates.length > 0) }],
]
for (const [what, times, lose] of losses) test(`every renderer is closed once: ${what}`, async t => {
  const { WebGPURenderer } = await import('three/webgpu'), stage = Object.getPrototypeOf(WebGPURenderer.prototype), { init, dispose } = stage, closed = new Map<object, number>()
  t.after(() => { Object.assign(stage, { init, dispose }) })
  stage.dispose = function () { closed.set(this, (closed.get(this) ?? 0) + 1); return dispose.call(this) }
  const all = await match(t), { engine, fates } = all, { options } = engine as any, { onlost } = options
  // The round closes the engine as soon as it hears of the end.
  options.onlost = () => { onlost(); engine.dispose() }
  await lose(all, stage)
  assert.deepEqual(fates, ['lost'])
  engine.dispose()
  await passed()
  assert.deepEqual([...closed.values()], times)
})

for (const held of ['read probes.bin', 'merge part', 'merge props.glb']) test(`a place whose last step is still under way when the picture ends uses nothing any more, and nothing is closed twice: ${held}`, async t => {
  const { Group, WebGPURenderer } = await import('three/webgpu'), stage = Object.getPrototypeOf(WebGPURenderer.prototype), { dispose } = stage, log: string[] = []
  t.after(() => { stage.dispose = dispose })
  /** Writes down every call of a part. */
  const watch = (part: any, name: string, calls: Record<string, (...what: any[]) => unknown>) => {
    for (const [call, run] of Object.entries(calls)) part[call] = function (...what: unknown[]) { log.push(`${name}.${call}`); return run.apply(this, what) }
  }
  watch(stage, 'renderer', { dispose })
  const all = await match(t), engine = all.engine as any, { assets, graph, light, materials, still } = engine
  let release = () => {}
  const late = new Promise<void>(done => { release = done }), wait = async (name: string) => { if (name === held) { log.push('held'); await late } }
  const read = async (file: string) => {
    await wait('read ' + file)
    return new Uint8Array(new TextEncoder().encode(file === 'light.json' ? JSON.stringify({ maps: [{ file: 'a.ktx2', node: 'part' }], probes: { file: 'probes.bin' }, spots: [] }) : file)).buffer
  }
  const model = async (file: ArrayBuffer) => {
    const scene = new Group(), part = new Group()
    scene.name = new TextDecoder().decode(file); part.name = 'part'
    return { scene: scene.add(part) }
  }
  watch(assets, 'assets', { model, texture: async () => ({}), dispose: assets.dispose })
  watch(materials, 'materials', { dress: async () => {}, merge: ({ name }) => wait('merge ' + name) })
  watch(light, 'light', { probes() {}, map() {}, spots() {}, dispose: light.dispose })
  watch(still, 'still', { add() {} })
  watch(graph, 'graph', { dispose: graph.dispose })
  void round({ failed(...why: unknown[]) { log.push(['failed', ...why].join(' ')) } }, async fail => {
    engine.options.onlost = () => fail('graphics')
    fail.keep(engine)
    await engine.place(read)
    // Here a map adds its own parts and makes its panel and its sound.
    log.push('map.build')
    fail.keep({ dispose() { log.push('map.dispose') } })
  })
  await passed()
  assert.ok(log.includes('held'))
  const before = log.length
  all.tell('The GPU timed out')
  assert.deepEqual(log.slice(before), ['renderer.dispose', 'graph.dispose', 'light.dispose', 'assets.dispose', 'failed graphics'])
  const ended = log.length
  release()
  await passed()
  const after = log.slice(ended).join(' ')
  assert.equal(after, '', `after the end came ${after}`)
})

for (const wait of ['programs', 'whole picture', 'light']) test(`the end while the picture is made anew and waits for the ${wait} draws nothing more`, async t => {
  const all = await match(t), { card, look } = all, engine = all.engine as any
  let release: (() => void) | undefined, draws = 0
  const held = () => new Promise<void>(done => { release = done }), { draw } = engine.graph
  await pause(20)
  if (wait === 'programs') engine.rehearse = held
  else if (wait === 'whole picture') engine.drained = held
  else engine.prepare = held
  await blink(card)
  await soon(() => release !== undefined)
  engine.graph.draw = function (...what: unknown[]) { draws++; return draw.apply(this, what) }
  engine.dispose()
  // Giving back what the card holds is all that may still come.
  await pause(5)
  const { calls } = card
  release!()
  look()
  await pause(60)
  assert.deepEqual([draws, card.calls, engine.ready, ...all.fates], [0, calls, false])
  await assert.rejects(engine.settled())
})

test('the end in the middle of a start stops its programs, and the start says so', async t => {
  const { card, engine, compiled, stopAt, told } = await start(t, createCard({ parallel }))
  stopAt(12)
  await soon(() => card.done === 12)
  engine.dispose()
  await pause(5)
  const { calls } = card
  stopAt(Infinity)
  assert.match(await compiled, /no picture any more/)
  await pause(100)
  assert.deepEqual([card.calls, engine.ready, told], [calls, false, []])
})

test('a normal end gives the card all its buffers back', async t => {
  const { engine, card } = await match(t), made = card.buffers
  engine.dispose()
  await pause(5)
  assert.ok(made > 30)
  assert.equal(new Set(card.deleted).size, made)
})
