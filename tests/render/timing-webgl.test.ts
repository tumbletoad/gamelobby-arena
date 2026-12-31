// The same as `timing.test.ts` on WebGL 2. The card offers its timer to everybody, and nobody may touch it.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { createCard } from './card.ts'
import { finish, test } from './clock.ts'
import { blink, pause, start } from './start.ts'
import { clock } from '../../tools/stage/clock.ts'

const view = { x: 0, y: 2, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 }
/** The real engine, and the marks in the queue of its card, by which it knows whether that is done. */
async function begin(t: TestContext) {
  const { card, engine, compiled } = await start(t, createCard({ parallel: true }), 0, 'auto', 3)
  assert.equal(await compiled, 'ready')
  const { gl } = (engine as any).renderer.backend, { fenceSync, deleteSync, getSyncParameter } = gl
  const marks = { made: 0, open: 0, most: 0, looks: 0 }
  gl.fenceSync = (...what: unknown[]) => { marks.made++; marks.most = Math.max(marks.most, ++marks.open); return fenceSync(...what) }
  gl.deleteSync = (...what: unknown[]) => { marks.open--; return deleteSync(...what) }
  gl.getSyncParameter = (...what: unknown[]) => { marks.looks++; return getSyncParameter(...what) }
  const play = async (seconds: number) => {
    const before = marks.made
    let pictures = 0
    for (let i = 0; i < seconds * 60; i++) { if (engine.render(view, 1 / 60)) pictures++; if (i % 4 === 0) await pause(0) }
    return { pictures, asked: marks.made - before }
  }
  return { card, engine, gl, marks, play }
}

test('no picture on WebGL 2 asks for a time, whatever happens in between', async t => {
  const { card, engine, marks, play } = await begin(t), first = await play(20)
  assert.ok(first.pictures > 1100 && first.asked > 5, `${first.asked} questions in ${first.pictures} pictures`)
  t.diagnostic(`${first.asked} questions in ${first.pictures} pictures`)
  await pause(5)
  assert.deepEqual([marks.most, marks.open], [1, 0], 'one question at a time, and none is left')
  await engine.setQuality('medium')
  const still = marks.made
  assert.ok((await play(5)).pictures > 280)
  assert.equal(marks.made, still, 'a fixed quality has no question')
  await engine.setQuality('auto')
  await play(5)
  await blink(card)
  await engine.settled()
  assert.ok((await play(20)).pictures > 1100)
  // The end counts too, with all that three.js gives back.
  await finish(engine)
  await pause(50)
  assert.equal(card.timed, 0)
})

test('the made-up card counts every question for a time', async t => {
  const { card, engine } = await begin(t)
  clock(engine).whole = true
  engine.render(view, 1 / 60)
  assert.ok(card.timed > 0)
})

test('the end gives the mark of an open question back, and nobody looks at it any more', async t => {
  const { engine, marks } = await begin(t)
  engine.render(view, 1 / 60)
  assert.deepEqual([marks.made, marks.open], [1, 1])
  engine.dispose()
  assert.deepEqual([marks.made, marks.open], [1, 0])
  await finish(engine)
  await pause(50)
  assert.deepEqual([marks.made, marks.open, marks.looks], [1, 0, 0])
})

test('a mark that fails, at once or later, is given back, and the next picture asks again', async t => {
  const { engine, gl, marks } = await begin(t), { judge } = engine as any, fails = () => { throw new Error('no answer') }
  // What fails, how often the engine looks at the mark, and how many marks there are.
  for (const [what, instead, looks, made] of [
    ['fenceSync', fails, 0, 0], ['fenceSync', () => null, 0, 0], ['flush', fails, 0, 1], ['getSyncParameter', fails, 0, 1], ['getSyncParameter', () => null, 0, 1],
  ] as const) {
    const real = gl[what], before = { ...marks }, { length } = judge.round
    gl[what] = instead
    assert.equal(engine.render(view, 1 / 60), true)
    await pause(20)
    gl[what] = real
    assert.deepEqual([marks.made - before.made, marks.open, marks.looks - before.looks, judge.round.length], [made, 0, looks, length], what)
    engine.render(view, 1 / 60)
    await pause(20)
    assert.deepEqual([marks.open, judge.round.length], [0, length + 1], 'after ' + what)
  }
})
