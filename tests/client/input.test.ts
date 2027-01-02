import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Input, listen, type Mouse } from '../../src/client/input.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { tools } from '../../src/sim/tuning.ts'
import { Button } from '../../src/sim/types.ts'
import { Page } from './page.ts'

const game = JSON.parse(readFileSync(new URL('../../game.json', import.meta.url), 'utf8'))
const defaults = Object.fromEntries(game.localSettings.map((s: { id: string; default: unknown }) => [s.id, s.default]))
const create = (more = {}) => new Input(readPreferences({ ...defaults, ...more }))
const scoped = tools.plumbline.alt.zoom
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

test('every count turns the view 0.022 degrees times the sensitivity, whatever the frame rate and however the counts arrive', () => {
  for (const sensitivity of [1.25, 2]) for (const rate of [30, 60, 144]) for (const stall of [0, 250]) {
    const input = create({ sensitivity }), step = 1000 / 120
    let counts = 0, sent = 0, until = 0, turned = 0, last = 0
    // A mouse at 1000 events a second with an uneven hand. Every picture takes the steps that are due, and a busy page shows none for a while.
    for (let now = 1000 / rate; now < 2000; now += 1000 / rate + (stall && Math.floor(now / 500) % 2 ? stall : 0)) {
      for (; sent < now; sent++) { const d = sent % 7 - 2; counts += d; input.turn(sent, d, 0) }
      for (; until + step <= now; until += step) {
        const { yaw } = input.take(until + step)
        turned += ((last - yaw + 1.5 * ANGLE_STEPS) % ANGLE_STEPS) - ANGLE_STEPS / 2
        last = yaw
      }
    }
    turned += ((last - input.aim().yaw + 1.5 * ANGLE_STEPS) % ANGLE_STEPS) - ANGLE_STEPS / 2
    assert.ok(Math.abs(turned / ANGLE_STEPS * 360 - counts * 0.022 * sensitivity) < 0.001, `${sensitivity} at ${rate}: ${counts} counts`)
  }
})

test('zoomed in, the view slows down by the angle of the picture, as in Counter-Strike', () => {
  const turned = (fov: number, more = {}) => { const input = create({ sensitivity: 1, fov, ...more }); input.turn(1, -1000, 0); return toDegrees(input.aim(scoped).yaw) / 22 }
  // Its picture is 90 degrees wide at 4:3, which is 106.26 at 16:9. Ours magnifies 2.6 times, so 42.07 of them are left.
  const fov = Math.atan(4 / 3) * 360 / Math.PI, left = Math.atan(1 / 2.6) * 360 / Math.PI
  assert.ok(Math.abs(turned(fov) - left / 90) < 1e-4, String(turned(fov)))
  assert.ok(Math.abs(turned(fov, { zoomSensitivity: 0.5 }) - left / 180) < 1e-4)
  // What the hand did before the view closed in counts as it was.
  const input = create({ sensitivity: 1 })
  input.turn(1, -1000, 0)
  input.take(8, 1)
  assert.ok(Math.abs(toDegrees(input.aim(scoped).yaw) - 22) < 0.001)
})

test('an inverted mouse looks down when it is pushed away, and turns as before', () => {
  const input = create({ sensitivity: 1, invertY: true })
  input.turn(1, -100, -100)
  const { yaw, pitch } = input.aim()
  assert.ok(Math.abs(toDegrees(yaw) - 2.2) < 0.001 && Math.abs(toDegrees(pitch) + 2.2) < 0.001)
})

test('the count of the mouse starts again after a rest', () => {
  const input = create({ sensitivity: 2 })
  input.turn(1, 300, 0); input.turn(900, 100, 0); input.take(1000)
  assert.equal(input.travel.counts, 400)
  assert.ok(Math.abs(input.travel.degrees - 17.6) < 0.001)
  input.turn(2500, 50, 0); input.take(2600)
  assert.equal(input.travel.counts, 50)
})

test('the count of the mouse starts again with every capture, and holds only what the mouse sent', () => {
  const input = create({ sensitivity: 1 })
  input.turn(1, 300, 0); input.take(8)
  input.recount()
  input.turn(9, 50, 0); input.turn(10, 25.6, 0, false); input.take(16)
  assert.equal(input.travel.counts, 50)
  assert.ok(Math.abs(input.travel.degrees - 1.1) < 1e-9)
  assert.ok(Math.abs(toDegrees(input.aim().yaw) + 375.6 * 0.022) < 0.001, 'the edge still turns the view')
  // A spawn sets the aim, so the counts before it turned nothing, whether a step has used them or not.
  input.turn(17, 400, 0)
  input.face(100, 0)
  input.take(24)
  assert.deepEqual([input.travel.counts, input.travel.degrees], [0, 0])
  input.turn(25, 10, 0); input.take(32)
  assert.equal(input.travel.counts, 10)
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

test('without a picture nobody runs, turns or fires, and what is held counts again only after a new press', () => {
  const input = create({ sensitivity: 1 }), idle = { forward: 0, right: 0, buttons: 0, tool: -1 }
  const rest = (at: number) => { const { yaw, pitch, ...wish } = input.take(at); assert.deepEqual(wish, idle); return [yaw, pitch] }
  input.carry({ ...createRunner(0, -1), owned: 0b10101, ammo: [0, 0, 50, 0, 3] })
  input.press(1, 'KeyW', true); input.press(1, 'Mouse0', true); input.press(1, 'Tab', true)
  input.turn(2, 100, 50)
  const { forward, buttons } = input.take(8), { yaw, pitch } = input.take(8.5)
  assert.deepEqual([forward, buttons & Button.fire, input.scores], [1, Button.fire, true])
  // The last moments before the loss are dropped with the rest.
  input.turn(9, 300, 0); input.press(9, 'Space', true); input.request(2)
  input.blind = true
  assert.deepEqual(rest(16), [yaw, pitch])
  assert.ok(!input.scores)
  for (let at = 17; at < 60; at += 8) {
    input.blind = true
    input.turn(at, 500, 200); input.press(at, 'WheelDown', true); input.press(at, 'WheelDown', false); input.request(4)
    // The page around the game still gets none of it.
    assert.ok(input.press(at, 'KeyD', true) && input.press(at, 'Tab', true) && input.press(at, 'Mouse2', true))
    assert.deepEqual([...rest(at + 8), input.scores], [yaw, pitch, false])
  }
  input.blind = false
  assert.deepEqual(rest(80), [yaw, pitch])
  input.press(81, 'KeyW', false); input.press(81, 'Mouse0', false)
  assert.deepEqual(rest(88), [yaw, pitch])
  input.press(89, 'KeyW', true); input.press(89, 'Mouse0', true); input.turn(89, 100, 0)
  const again = input.take(96)
  assert.deepEqual([again.forward, again.buttons & Button.fire], [1, Button.fire])
  assert.notEqual(input.take(104).yaw, yaw)
})

test('a spawn during that time still sets the aim', () => {
  const input = create()
  input.blind = true
  input.face(1234, 56)
  assert.deepEqual(input.aim(), { yaw: 1234, pitch: 56 })
})

/** A page with a mouse the browser may or may not hand over. */
function page(lock: (doc: EventTarget & { pointerLockElement: unknown }, canvas: EventTarget, options?: PointerLockOptions) => unknown, hear: (mouse: Mouse, raw: boolean) => void = () => {}) {
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null as unknown, exitPointerLock() {}, createElement: () => new Page(), createElementNS: () => new Page() })
  const canvas = Object.assign(new EventTarget(), { style: { cursor: '' }, focus() {}, requestPointerLock: (options?: PointerLockOptions) => lock(doc, canvas, options) })
  Object.assign(globalThis, { document: doc, window: new EventTarget(), innerWidth: 1000, innerHeight: 500 })
  const input = create({ sensitivity: 1 }), seen: Mouse[] = [], raw: boolean[] = []
  const stop = listen(canvas as never, input, (mouse, got) => { seen.push(mouse); if (mouse === 'held' || mouse === 'open') raw.push(got); hear(mouse, got) })
  const send = (type: string, more = {}) => doc.dispatchEvent(Object.assign(new Event(type), more))
  /** Clicks, and waits until both questions have an answer. */
  const click = async (timers: { tick(ms: number): void }) => {
    canvas.dispatchEvent(new Event('mousedown', { cancelable: true }))
    for (let i = 0; i < 90; i++) { await new Promise(setImmediate); timers.tick(20) }
  }
  return { doc, canvas, input, seen, raw, send, click, stop }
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

test('only a browser without raw counts gets the plain ones, and the game knows which it has', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const trial = async (knows: boolean, first: string) => {
    const asked: unknown[] = []
    const p = page((doc, canvas, options) => {
      const raw = knows && options?.unadjustedMovement === true
      asked.push(raw)
      if (asked.length === 1 && first) return Promise.reject(new DOMException('no', first))
      doc.pointerLockElement = canvas
      doc.dispatchEvent(new Event('pointerlockchange'))
    })
    await p.click(t.mock.timers)
    p.stop()
    return { asked, seen: p.seen, raw: p.raw }
  }
  assert.deepEqual(await trial(true, ''), { asked: [true], seen: ['held'], raw: [true] })
  assert.deepEqual(await trial(true, 'NotSupportedError'), { asked: [true, false], seen: ['held'], raw: [false] })
  // It takes the mouse and ignores a wish that it does not know.
  assert.deepEqual(await trial(false, ''), { asked: [false], seen: ['held'], raw: [false] })
  // Too soon after Escape. Plain counts now would stay for the whole match.
  assert.deepEqual(await trial(true, 'NotAllowedError'), { asked: [true], seen: ['refused'], raw: [] })
})

test('silence brings no second question, and a capture that comes late says how its own question was asked', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  for (const promise of [true, false]) for (const wait of [700, 820, 980]) {
    const asked: unknown[] = []
    const p = page((doc, canvas, options) => {
      asked.push(options?.unadjustedMovement === true)
      const lock = () => { doc.pointerLockElement = canvas; doc.dispatchEvent(new Event('pointerlockchange')) }
      if (!promise) { setTimeout(lock, wait); return }
      return new Promise<void>(done => setTimeout(() => { lock(); done() }, wait))
    })
    await p.click(t.mock.timers)
    assert.deepEqual([asked, p.seen, p.raw], [[true], wait < 800 ? ['held'] : ['refused', 'held'], [true]], `${promise} ${wait}`)
    assert.equal(p.input.travel.raw, true)
    p.stop()
  }
})

test('a browser that says late that it has no raw counts is asked for plain ones at the next click', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const asked: unknown[] = []
  const p = page((doc, canvas, options) => {
    asked.push(options?.unadjustedMovement === true)
    if (asked.length === 1) return new Promise((_, no) => setTimeout(() => no(new DOMException('no', 'NotSupportedError')), 900))
    doc.pointerLockElement = canvas
    doc.dispatchEvent(new Event('pointerlockchange'))
  })
  await p.click(t.mock.timers)
  assert.deepEqual([asked, p.seen], [[true], ['refused']])
  await p.click(t.mock.timers)
  assert.deepEqual([asked, p.seen, p.raw], [[true, false], ['refused', 'held'], [false]])
  p.stop()
})

test('the answer to an earlier question for the mouse says nothing about the present capture', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const answers: { yes(): void; no(name: string): void }[] = [], asked: unknown[] = []
  const p = page((doc, canvas, options) => {
    asked.push(options?.unadjustedMovement === true)
    doc.pointerLockElement = canvas
    doc.dispatchEvent(new Event('pointerlockchange'))
    return new Promise<void>((yes, no) => answers.push({ yes, no: name => no(new DOMException('no', name)) }))
  })
  const release = () => { p.doc.pointerLockElement = null; p.send('pointerlockchange') }
  await p.click(t.mock.timers)
  release()
  await p.click(t.mock.timers)
  assert.deepEqual(p.raw, [true, true])
  // The first one turns out to have no raw counts, which only the next question has to know.
  answers[0].no('NotSupportedError')
  await new Promise(setImmediate)
  t.mock.timers.tick(1000)
  assert.deepEqual([p.raw, p.input.travel.raw, asked], [[true, true], true, [true, true]])
  release()
  await p.click(t.mock.timers)
  assert.deepEqual([p.raw, p.input.travel.raw], [[true, true, false], false])
  answers[1].yes()
  await new Promise(setImmediate)
  assert.deepEqual([p.raw, p.input.travel.raw, p.seen.at(-1)], [[true, true, false], false, 'held'])
  p.stop()
})

test('a mouse that arrives after the game was closed is let go again', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const p = page(() => undefined)
  let released = 0
  p.doc.exitPointerLock = () => { released++; p.doc.pointerLockElement = null; p.send('pointerlockchange') }
  const click = p.click(t.mock.timers)
  p.stop()
  await click
  p.doc.pointerLockElement = p.canvas
  p.send('pointerlockchange')
  assert.deepEqual([released, p.seen, p.raw], [1, [], []])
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

test('the screen ends on the words that help: how to turn with a free mouse, and once that a captured one has no raw counts', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const root = new Page(), slots = [{ id: 'Me', name: 'Me', team: -1, bot: false }]
  const hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888'], teamNames: [], preferences: readPreferences({}), sound: true })
  const notice = root.all('notice')[0]!
  let gives = false
  const p = page((doc, canvas) => {
    if (!gives) return Promise.reject(new Error('no'))
    doc.pointerLockElement = canvas
    doc.dispatchEvent(new Event('pointerlockchange'))
  }, hud.mouse)
  await p.click(t.mock.timers)
  p.send('keydown', { code: 'Enter' })
  assert.match(notice.textContent, /^Free mouse/)
  p.send('keydown', { code: 'Escape' })
  assert.equal(notice.textContent, '', 'the help for a free mouse goes with it')
  gives = true
  await p.click(t.mock.timers)
  assert.deepEqual([p.seen, p.raw], [['refused', 'open', 'free', 'held'], [false, false]])
  assert.match(notice.textContent, /^No raw mouse input/)
  hud.say('Something else')
  p.doc.pointerLockElement = null
  p.send('pointerlockchange')
  await p.click(t.mock.timers)
  assert.deepEqual([p.seen.at(-1), notice.textContent], ['held', 'Something else'])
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
  assert.deepEqual([p.seen, p.raw], [['refused', 'open'], [false]])
  p.send('pointermove', { movementX: 100, movementY: 0, clientX: 500, clientY: 250 })
  assert.ok(Math.abs(toDegrees(p.input.aim().yaw) + 2.2) < 0.001)
  t.mock.timers.tick(400)
  assert.ok(Math.abs(toDegrees(p.input.aim().yaw) + 2.2) < 0.001, 'rests away from the edges')
  p.send('pointermove', { movementX: 0, movementY: 0, clientX: 999, clientY: 250 })
  t.mock.timers.tick(400)
  assert.ok(toDegrees(p.input.aim().yaw) < -20, 'keeps turning at the edge')
  p.input.take(1e9)
  assert.equal(p.input.travel.counts, 100, 'the edge sends no counts')
  p.send('keydown', { code: 'Escape' })
  assert.deepEqual(p.seen, ['refused', 'open', 'free'])
  assert.equal(asked, once)
  p.stop()
})

test('a request for the mouse that fails after the end is not made a second time', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  let asked = 0, refuse = () => {}
  const p = page(() => { asked++; return new Promise((_, no) => { refuse = () => no(new Error('no raw counts')) }) }), click = p.click(t.mock.timers)
  p.stop()
  refuse()
  await click
  assert.equal(asked, 1, `the browser was asked ${asked} times`)
  assert.deepEqual(p.seen, [])
})
