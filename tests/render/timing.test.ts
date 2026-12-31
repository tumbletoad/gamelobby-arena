// The game never asks a card how long something takes. On both ways of drawing the cards are made up and count every call about a time, from the start to the end.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { during, finish, pass, spend, test } from './clock.ts'
import { card, open } from './device.ts'
import type { WebGPURenderer } from 'three/webgpu'
import { whenDone } from '../../src/render/done.ts'
import type { Engine } from '../../src/render/engine.ts'
import { clock } from '../../tools/stage/clock.ts'

const view = { x: 0, y: 2, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 }
const quiet = (t: TestContext) => { for (const kind of ['log', 'info', 'warn'] as const) t.mock.method(console, kind, () => {}) }
const turn = () => new Promise(done => setImmediate(done))
/** From now on the card answers so many pictures after the question, and before the next one after three milliseconds. */
function answers(t: TestContext, after: number) {
  const { answer } = card, open: { left: number; done: () => void }[] = []
  t.after(() => { card.answer = answer; for (const { done } of open) done() })
  card.answer = () => new Promise<void>(done => { open.push({ left: after, done }) })
  /** A picture is over. */
  return () => { for (const one of open.splice(0)) if (one.left-- > 0) open.push(one); else { if (after === 0) spend(3); one.done() } }
}
/** Plays that many seconds with so many milliseconds between two pictures, and answers with the seconds in which somebody asked whether the card is done. */
async function play(engine: Engine, seconds: number, pace = 1000 / 60, over = () => {}) {
  const asked = new Set<number>()
  let questions = 0, pictures = 0
  for (let at = 0; at < seconds * 1000; at += pace) {
    const before = card.questions, from = performance.now()
    if (engine.render(view, pace / 1000)) pictures++
    over()
    await pass(Math.max(0, from + pace - performance.now()))
    questions += card.questions - before
    if (card.questions > before) asked.add(Math.floor(at / 1000))
  }
  return { asked: [...asked], questions, pictures }
}

test('no picture on WebGPU asks for a time, whatever happens in between', async t => {
  quiet(t)
  const engine = await open(t, 'auto') as any, before = card.questions
  assert.ok((await play(engine, 20)).pictures > 1100 && card.questions > before)
  // A row of fixed levels, each with a few pictures, and other sizes.
  for (const level of ['low', 'high', 'ultra', 'medium']) { await during(engine.setQuality(level)); await play(engine, 2) }
  engine.resize(80, 60, 1)
  await play(engine, 1)
  await during(engine.setQuality('auto'))
  await play(engine, 6)
  // The device goes, and the next one shows the picture.
  engine.renderer.onDeviceLost({ message: 'unknown' })
  await during(engine.settled())
  const after = await play(engine, 20)
  assert.ok(after.pictures > 1100)
  // Nobody asks the new device for anything that a picture does not need.
  assert.equal(after.questions, 0)
  // The end counts too, with all that three.js gives back.
  await finish(engine)
  assert.deepEqual([card.lists, card.passes, card.readings], [0, 0, 0])
  assert.deepEqual([card.most, card.open], [1, 0], 'one question at a time, and none at the end')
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

test('a fixed quality has no question at all', async t => {
  quiet(t)
  const engine = await open(t, 'medium'), before = card.questions
  assert.ok((await play(engine, 20)).pictures > 1100)
  assert.equal(card.questions, before)
})

for (const after of [0, 1, 2, 5, 30]) {
  const row = `${after} pictures after the question`
  test(`\`auto\` asks at the beginning of every fifteen seconds, with an answer ${row}`, async t => {
    quiet(t)
    const over = answers(t, after), engine = await open(t, 'auto'), { asked, questions, pictures } = await play(engine, 62, undefined, over)
    // A look goes on for two seconds and until there are sixty answers. The next round begins fifteen seconds after the last one, or with the end of a longer look.
    const look = Math.max(2, 1 + after)
    t.diagnostic(`${questions} questions in ${pictures} pictures, in the seconds ${asked.join(' ')}`)
    if (look < 15) assert.ok(asked.every(second => (second + 1) % 15 <= look + 1), asked.join(' '))
    assert.ok(questions / pictures < 0.17)
    assert.equal(engine.stats.quality, 'ultra')
  })
  test(`a slow card gets an easier picture, an easy one stays, with an answer ${row}`, async t => {
    quiet(t)
    const over = answers(t, after), engine = await open(t, 'auto')
    engine.calm = false
    await play(engine, after > 20 ? 90 : 20, 40, over)
    assert.equal(engine.stats.quality, 'ultra', 'nothing changes while somebody fights')
    engine.calm = true
    await play(engine, 0.1, 40, over)
    await during(engine.settled())
    // An answer before the next picture, or with it, means that the card keeps up as far as anybody knows.
    assert.equal(engine.stats.quality, after > 1 ? 'high' : 'ultra')
  })
}

test('one question is open at a time, none begins during a change of quality, and an old answer counts for nothing', async t => {
  quiet(t)
  const waiting: (() => void)[] = [], { answer } = card
  t.after(() => { card.answer = answer; for (const done of waiting) done() })
  const engine = await open(t, 'auto') as any
  card.answer = () => new Promise<void>(done => { waiting.push(done) })
  assert.equal((await play(engine, 20)).questions, 1)
  // Work beside the picture belongs to no picture.
  engine.jobs++
  engine.beside = true
  waiting.pop()!()
  await turn()
  assert.equal((await play(engine, 20)).questions, 0)
  engine.jobs--
  engine.beside = false
  assert.equal((await play(engine, 20)).questions, 1)
  // The quality changes, and the answer to the old question reaches nobody.
  await during(engine.setQuality('medium'))
  await during(engine.setQuality('auto'))
  waiting.pop()!()
  await turn()
  assert.equal(engine.judge.round.length, 0)
  assert.equal((await play(engine, 1)).questions, 1)
})

test('a question that fails, at once or later, stops neither the picture nor the next question', async t => {
  quiet(t)
  const engine = await open(t, 'auto') as any, { queue } = engine.renderer.backend.device, { onSubmittedWorkDone } = queue, { answer } = card
  t.after(() => { card.answer = answer })
  let asked = 0
  for (const failure of [() => { throw new Error('no answer') }, () => Promise.reject(new Error('no answer'))]) {
    queue.onSubmittedWorkDone = () => { asked++; return failure() }
    const { length } = engine.judge.round, before = asked
    assert.equal((await play(engine, 0.5)).pictures, 30)
    assert.equal(asked - before, 30)
    assert.equal(engine.judge.round.length, length, 'a failed question tells nothing')
    queue.onSubmittedWorkDone = onSubmittedWorkDone
    assert.equal((await play(engine, 0.5)).questions, 30)
  }
})

test('an answer after the end or after a loss reaches nobody', async t => {
  quiet(t)
  const waiting: (() => void)[] = [], { answer } = card
  t.after(() => { card.answer = answer; for (const done of waiting) done() })
  card.answer = () => new Promise<void>(done => { waiting.push(done) })
  for (const go of [(engine: any) => finish(engine), (engine: any) => { engine.renderer.onDeviceLost({ message: 'unknown' }); return during(engine.settled()) }]) {
    const engine = await open(t, 'auto') as any, { judge } = engine, heard = t.mock.method(judge, 'add')
    engine.render(view, 0.016)
    assert.equal(waiting.length, 1)
    await go(engine)
    assert.deepEqual([engine.judge, engine.question], [null, null])
    waiting.pop()!()
    await pass(50)
    assert.equal(heard.mock.callCount(), 0)
    assert.equal(card.open, 0)
  }
})

test('a question that was taken back tells nobody', async () => {
  const told: boolean[] = [], done: (() => void)[] = []
  const renderer = { backend: { device: { queue: { onSubmittedWorkDone: () => new Promise<void>(end => { done.push(end) }) } } } } as unknown as WebGPURenderer
  const first = whenDone(renderer, done => told.push(done)), second = whenDone(renderer, done => told.push(done))
  first!()
  for (const end of done) end()
  await pass(5)
  assert.deepEqual(told, [true])
  second!()
})

test('a card that never answers keeps nothing of a question that was taken back', async () => {
  setFlagsFromString('--expose_gc')
  const collect = runInNewContext('gc') as () => void, never = new Promise<void>(() => {})
  const renderer = { backend: { device: { queue: { onSubmittedWorkDone: () => never } } } } as unknown as WebGPURenderer
  const ask = (take: boolean) => { const engine = { told: [] as boolean[] }, back = whenDone(renderer, done => engine.told.push(done))!; if (take) back(); return new WeakRef(engine) }
  const open = ask(false), taken = ask(true)
  for (let i = 0; i < 4; i++) { await pass(0); collect() }
  assert.ok(open.deref())
  assert.ok(!taken.deref())
})

test('a picture that fails leaves no question behind', async t => {
  quiet(t)
  const engine = await open(t, 'auto') as any, { graph } = engine, { draw } = graph
  graph.draw = () => { throw new Error('a draw failed') }
  const before = card.questions
  for (let i = 0; i < 5; i++) assert.throws(() => engine.render(view, 0.016), /a draw failed/)
  graph.draw = draw
  assert.equal(card.questions, before)
  assert.ok((await play(engine, 1)).questions > 20)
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
  assert.ok((await play(engine, 1)).pictures > 50)
})
