import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Input, listen, type Mouse } from '../../src/client/input.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { Button } from '../../src/sim/types.ts'

const game = JSON.parse(readFileSync(new URL('../../game.json', import.meta.url), 'utf8'))
const defaults = Object.fromEntries(game.localSettings.map((s: { id: string; default: unknown }) => [s.id, s.default]))
const create = (more = {}) => new Input(readPreferences({ ...defaults, ...more }))
const toDegrees = (steps: number) => { const d = steps / ANGLE_STEPS * 360; return d > 180 ? d - 360 : d }

test('a click is sent with the aim of its own moment, not of the frame', () => {
  const input = create({ sensitivity: 1 })
  input.turn(1, 100, 0)
  input.press(2, 'Mouse0', true)
  input.turn(3, 400, 0)
  const wish = input.take(8)
  assert.ok(wish.buttons & Button.fire)
  assert.ok(Math.abs(toDegrees(wish.yaw) + 2.2) < 0.001, String(toDegrees(wish.yaw)))
  assert.ok(Math.abs(toDegrees(input.take(16).yaw) + 11) < 0.001)
})

test('a tap between two steps still fires once', () => {
  const input = create()
  input.press(1, 'Mouse0', true)
  input.press(2, 'Mouse0', false)
  assert.ok(input.take(8).buttons & Button.fire)
  assert.equal(input.take(16).buttons & Button.fire, 0)
})

test('changes later than a step wait for the next one', () => {
  const input = create()
  input.press(5, 'KeyW', true)
  input.press(12, 'KeyW', false)
  assert.equal(input.take(8.3).forward, 1)
  assert.equal(input.take(16.6).forward, 0)
})

test('the picture always uses the newest aim', () => {
  const input = create({ sensitivity: 1 })
  input.turn(1, 0, -100)
  assert.ok(Math.abs(toDegrees(input.aim().pitch) - 2.2) < 0.001)
  input.turn(2, 0, -1e6)
  assert.ok(toDegrees(input.aim().pitch) <= 89)
})

test('the wheel walks through carried tools and the last tool returns', () => {
  const input = create()
  const runner = { ...createRunner(0, -1), owned: 0b10101, ammo: [0, 0, 50, 0, 3] }
  input.carry(runner)
  input.press(1, 'WheelDown', true)
  assert.equal(input.take(2).tool, 2)
  input.carry({ ...runner, tool: 2, toolNext: 2 })
  input.press(3, 'WheelDown', true)
  assert.equal(input.take(4).tool, 4)
  input.press(5, 'KeyQ', true)
  assert.equal(input.take(6).tool, 0)
})

test('keys can be bound anew and releasing the mouse lets go of everything', () => {
  const input = create({ jump: 'Mouse4', forward: 'KeyE', ram: 'KeyF' })
  assert.equal(input.press(1, 'Space', true), false)
  input.press(1, 'Mouse4', true)
  input.press(1, 'KeyE', true)
  const wish = input.take(2)
  assert.equal(wish.forward, 1)
  assert.ok(wish.buttons & Button.jump)
  input.release()
  assert.deepEqual({ ...input.take(3), yaw: 0, pitch: 0 }, { yaw: 0, pitch: 0, forward: 0, right: 0, buttons: 0, tool: -1 })
})

/** A page with a mouse the browser may or may not hand over. */
function page(lock: (doc: EventTarget & { pointerLockElement: unknown }, canvas: EventTarget) => unknown) {
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null as unknown, exitPointerLock() {} })
  const canvas = Object.assign(new EventTarget(), { style: { cursor: '' }, focus() {}, requestPointerLock: () => lock(doc, canvas) })
  Object.assign(globalThis, { document: doc, window: new EventTarget(), innerWidth: 1000, innerHeight: 500 })
  const input = create({ sensitivity: 1 }), seen: Mouse[] = []
  const stop = listen(canvas as never, input, mouse => seen.push(mouse))
  const send = (type: string, more = {}) => doc.dispatchEvent(Object.assign(new Event(type), more))
  /** Clicks, and waits until both questions have an answer. */
  const click = async (timers: { tick(ms: number): void }) => {
    canvas.dispatchEvent(new Event('mousedown', { cancelable: true }))
    for (let i = 0; i < 90; i++) { await new Promise(setImmediate); timers.tick(20) }
  }
  return { doc, canvas, input, seen, send, click, stop }
}

test('a mouse the browser refuses is reported, however it refuses, and a later click still works', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const ways = {
    promise: () => Promise.reject(new Error('no')),
    throws: () => { throw new Error('no') },
    event: (doc: EventTarget) => { queueMicrotask(() => doc.dispatchEvent(new Event('pointerlockerror'))) },
    both: (doc: EventTarget) => { setTimeout(() => doc.dispatchEvent(new Event('pointerlockerror')), 5); return Promise.reject(new Error('no')) },
    silence: () => undefined,
  }
  for (const [name, way] of Object.entries(ways)) {
    let willing = false
    const p = page((doc, canvas) => {
      if (!willing) return way(doc)
      doc.pointerLockElement = canvas
      queueMicrotask(() => doc.dispatchEvent(new Event('pointerlockchange')))
    })
    await p.click(t.mock.timers)
    assert.deepEqual(p.seen, ['refused'], name)
    willing = true
    await p.click(t.mock.timers)
    assert.deepEqual(p.seen, ['refused', 'held'], name)
    p.stop()
  }
})

test('raw counts that the browser does not have fall back to plain ones without a word', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  let asked = 0
  const p = page((doc, canvas) => {
    if (!asked++) { setTimeout(() => doc.dispatchEvent(new Event('pointerlockerror')), 5); return Promise.reject(new Error('no raw counts')) }
    setTimeout(() => { doc.pointerLockElement = canvas; doc.dispatchEvent(new Event('pointerlockchange')) }, 10)
  })
  await p.click(t.mock.timers)
  assert.deepEqual(p.seen, ['held'])
  p.stop()
})

test('without capture the game never takes the mouse by itself, and Enter plays with a free one', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  let asked = 0
  const p = page(() => { asked++; return Promise.reject(new Error('no')) })
  p.send('keydown', { code: 'Enter' })
  assert.deepEqual(p.seen, [])
  await p.click(t.mock.timers)
  const once = asked
  p.send('keydown', { code: 'Enter' })
  assert.deepEqual(p.seen, ['refused', 'open'])
  p.send('pointermove', { movementX: 100, movementY: 0, clientX: 500, clientY: 250 })
  assert.ok(Math.abs(toDegrees(p.input.aim().yaw) + 2.2) < 0.001)
  t.mock.timers.tick(400)
  assert.ok(Math.abs(toDegrees(p.input.aim().yaw) + 2.2) < 0.001, 'rests away from the edges')
  p.send('pointermove', { movementX: 0, movementY: 0, clientX: 999, clientY: 250 })
  t.mock.timers.tick(400)
  assert.ok(toDegrees(p.input.aim().yaw) < -20, 'keeps turning at the edge')
  p.send('keydown', { code: 'Escape' })
  assert.deepEqual(p.seen, ['refused', 'open', 'free'])
  assert.equal(asked, once)
  p.stop()
})
