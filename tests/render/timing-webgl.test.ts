// The same as `timing.test.ts` on WebGL 2. The card offers its timer to everybody, and nobody may touch it.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { createCard } from './card.ts'
import { finish, test } from './clock.ts'
import { blink, pause, start } from './start.ts'
import { clock } from '../../tools/stage/clock.ts'

const view = { x: 0, y: 2, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 }
async function begin(t: TestContext) {
  const { card, engine, compiled } = await start(t, createCard({ parallel: true }), 0, 'auto', 3)
  assert.equal(await compiled, 'ready')
  const play = async (seconds: number) => {
    let pictures = 0
    for (let i = 0; i < seconds * 60; i++) { if (engine.render(view, 1 / 60)) pictures++; if (i % 4 === 0) await pause(0) }
    return pictures
  }
  return { card, engine, play }
}

test('no picture on WebGL 2 asks for a time or whether the card is done, whatever happens in between', async t => {
  const { card, engine, play } = await begin(t)
  let marks = 0
  const watch = () => {
    const { gl, guarded } = (engine as any).renderer.backend, { fenceSync } = gl, before = marks
    gl.fenceSync = (...what: unknown[]) => { marks++; return fenceSync.apply(gl, what) }
    guarded.fenceSync(guarded.SYNC_GPU_COMMANDS_COMPLETE, 0)
    assert.equal(marks, before + 1, 'whichever way somebody asks')
    return gl
  }
  const first = watch()
  for (const quality of ['auto', 'medium', 'auto'] as const) {
    await engine.setQuality(quality)
    // three.js marks the end of what it reads during such a change.
    const before = marks
    assert.ok(await play(10) > 550)
    assert.equal(marks, before)
  }
  await blink(card)
  await engine.settled()
  // The new context gets a count of its own.
  assert.notEqual(watch(), first)
  const before = marks
  assert.ok(await play(20) > 1100)
  assert.equal(marks, before)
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
