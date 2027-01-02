// The end of a round whose graphics are gone for good, or whose start breaks off, at every moment of it. Every part that exists is closed once, before what it
// needs, and from the first one on nobody makes or uses any. What arrives later is closed at once.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import type { TestContext } from 'node:test'
import { pass, test, TICK } from '../render/clock.ts'
import { round } from '../../src/client/round.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { match } from '../net/match.ts'
import { course } from '../sim/yard.ts'
import { card, heard, late, log, part, wait } from './parts.ts'

const own = ['three/webgpu', 'three/tsl', '../audio/index.ts', '../hud/index.ts', '../render/engine.ts', './cast.ts'], parts = new URL('parts.ts', import.meta.url).href
registerHooks({ resolve: (name, context, next) => next(context.parentURL?.endsWith('/src/client/game.ts') && own.includes(name) ? parts : name, context) })
/** How many pictures the game asked for, and how many came. */
const pictures = { asked: 0, came: 0 }, ask = requestAnimationFrame
const canvas = Object.assign(new EventTarget(), { style: {} })
let resize = () => {}, look: (() => void) | undefined
Object.assign(globalThis, {
  window: globalThis, innerWidth: 64, innerHeight: 64, devicePixelRatio: 1,
  requestAnimationFrame(work: FrameRequestCallback) { pictures.asked++; return ask(now => { pictures.came++; work(now) }) },
  // Whoever takes the mouse also asks when the window is left.
  addEventListener(type: string, run: () => void) { log.push(type === 'blur' ? 'make mouse' : 'use window'); if (type === 'resize') resize = run; if (type === 'visibilitychange') look = run },
  removeEventListener(type: string, run: () => void) { if (type === 'visibilitychange' && look === run) look = undefined },
  // The game holds the mouse all the time, so one sees when it lets go.
  document: Object.assign(new EventTarget(), { hidden: false, pointerLockElement: canvas, exitPointerLock() { log.push('end mouse') }, getElementById: () => canvas }),
})
const { play } = await import('../../src/client/game.ts')

const place = async (): Promise<object> => { await wait('map'); return part('map', ['event', 'update']) }
/** A match of two, on the page of the first one. `hold` names what the start waits for until `arrive`, and `said` is what the lobby hears. */
async function start(t: TestContext, { hold = '', view = place, ready = () => {}, last = () => {} } = {}) {
  const errors = t.mock.method(console, 'error', () => {}), m = match(2), said: unknown[] = []
  let arrive = () => {}, end = () => {}, change = (_next: object) => {}, hear = (_from: 'server', _data: Uint8Array) => {}
  log.length = heard.events.length = pictures.asked = pictures.came = 0
  resize = () => {}
  look = undefined
  card.last = last
  Object.assign(late, { name: hold, comes: new Promise<void>(done => { arrive = done }) })
  const host = new ArenaAuthority(course, m, { send(data, id) { if (id === 'p0') hear('server', data) }, update() {}, finish() {} })
  const session = {
    selfId: 'p0', match: m, localSettings: {}, asset: async () => new ArrayBuffer(0),
    send(data: Uint8Array) { log.push('use lobby'); host.input('p0', data, 40) },
    onMessage(run: typeof hear) { log.push('use lobby'); hear = run },
    onLocalSettings(run: typeof change) { log.push('use lobby'); change = run },
    progress() { log.push('use lobby') },
    ready() { ready(); said.push('ready') }, failed(...why: unknown[]) { said.push('failed', ...why) },
  }
  t.after(() => end())
  void round(session as never, fail => { end = fail; return play(session as never, { sim: course, view } as never, fail) })
  /** So many pictures of the screen later. The host makes two steps for each, and the page hears of them. */
  const go = async (count: number) => {
    for (let i = 0; i < count; i++) {
      for (let step = 0; step < 2; step++) host.tick(host.world.tick + 1)
      await pass(TICK)
    }
  }
  await go(5)
  return {
    said, go, host, arrive: () => arrive(), errors: () => errors.mock.callCount(),
    /** Somebody pulls at the window and changes the settings in the lobby. */
    poke() { resize(); change({}) },
  }
}

/** From that line on every part that was made is closed, once and before what it needs, and nothing else happens. */
function closed(from: number) {
  const before = log.slice(0, from), lines = log.slice(from), made = before.filter(line => line.startsWith('make ')).map(line => line.slice(5))
  assert.deepEqual([...lines].sort(), made.map(name => 'end ' + name).sort())
  for (const [one, needs] of [['mouse', 'hud'], ['hearing', 'audio'], ['map', 'hud'], ['map', 'audio'], ['map', 'engine'], ['cast', 'engine'], ['hud', 'engine'], ['engine', 'audio']]) {
    if (made.includes(one) && made.includes(needs)) assert.ok(lines.indexOf('end ' + one) < lines.indexOf('end ' + needs), `the ${needs} was closed before the ${one}`)
  }
  return lines
}
const first = () => log.findIndex(line => line.startsWith('end '))

for (const [name, comes] of [['engine', true], ['map', true], ['cast', true], ['compile', false], ['sounds', false], ['settled', false]] as const) {
  test(`graphics that go for good while a start waits for this: ${name}. What arrives later is closed at once`, async t => {
    const { said, go, arrive, poke } = await start(t, { hold: name }), from = log.length
    assert.deepEqual(said, [])
    card.lose()
    const lines = closed(from)
    await go(5)
    arrive()
    await go(5)
    poke()
    await go(5)
    assert.deepEqual(log.slice(from), comes ? [...lines, 'make ' + name, 'end ' + name] : lines)
    assert.deepEqual([pictures.asked, ...said], [0, 'failed', 'graphics'])
  })
}

test('graphics that go for good with the last wait of a start leave no pictures behind, and the lobby does not hear that it is ready', async t => {
  let from = 0
  const { said, go, poke } = await start(t, { last() { from = log.length; card.lose() } })
  const lines = closed(from)
  poke()
  await go(5)
  assert.deepEqual(log.slice(from), lines)
  assert.deepEqual([pictures.asked, ...said], [0, 'failed', 'graphics'])
})

test('a map that fails ends the start, and the runners that arrive later are closed at once', async t => {
  const { said, go, arrive, poke, errors } = await start(t, { hold: 'cast', view: async () => { throw new Error('no map') } }), from = first()
  const lines = closed(from)
  arrive()
  await go(5)
  poke()
  assert.deepEqual(log.slice(from), [...lines, 'make cast', 'end cast'])
  assert.deepEqual([pictures.asked, errors(), ...said], [0, 1, 'failed'])
})

test('an error at the end of a start stops the pictures that have begun', async t => {
  const { said, go, poke, errors } = await start(t, { ready() { throw new Error('nobody listens') } }), from = first()
  const lines = closed(from)
  poke()
  await go(5)
  assert.deepEqual(log.slice(from), lines)
  // The one that was already on its way comes, and asks for no other.
  assert.deepEqual([pictures.asked, pictures.came, errors(), ...said], [1, 1, 1, 'failed'])
})

test('graphics that go for good in the middle of a round close everything, and the picture that is already on its way touches nothing', async t => {
  const { said, go, host, poke, errors } = await start(t)
  await go(Math.ceil(host.world.liveFrom / 2) + 60)
  assert.ok(host.world.live)
  assert.deepEqual(said, ['ready'])
  for (const name of ['engine', 'hud', 'map', 'cast', 'hearing', 'audio']) assert.ok(log.includes('use ' + name), `no picture uses the ${name}`)
  // The engine gets over a first loss by itself. The match goes on meanwhile, and hears of the window and the settings.
  card.blink()
  const before = log.length
  poke()
  assert.deepEqual(log.slice(before), ['use engine', 'use hud', 'use audio', 'use engine'])
  await go(10)
  assert.equal(first(), -1)
  const from = log.length, { asked } = pictures
  assert.equal(pictures.came, asked - 1)
  card.lose()
  const lines = closed(from)
  await go(20)
  poke()
  assert.equal(look, undefined)
  // Whoever reports it again ends nothing a second time.
  card.lose()
  await go(5)
  assert.deepEqual(log.slice(from), lines)
  assert.deepEqual([pictures.asked, pictures.came, errors(), ...said], [asked, asked, 0, 'ready', 'failed', 'graphics'])
})

test('the hearing learns which snapshot came last, and that none comes any more', async t => {
  const { go, host } = await start(t)
  await go(60)
  const last = heard.news!
  assert.ok(Number.isInteger(last) && last > host.world.tick - 10, `${last} of ${host.world.tick}`)
  const before = log.length
  for (let i = 0; i < 60; i++) await pass(TICK)
  assert.ok(log.slice(before).filter(line => line === 'use hearing').length > 50)
  assert.equal(heard.news, last)
})

test('a page that is out of sight while the place loads is mute before the map can make a sound, and heard again with the page', async t => {
  const hide = (hidden: boolean) => { Object.assign(document, { hidden }); look!() }
  t.after(() => { Object.assign(document, { hidden: false }) })
  for (const hidden of [true, false]) {
    let mute: boolean | undefined
    Object.assign(document, { hidden })
    const { said, go, arrive } = await start(t, { hold: 'map', view: () => { mute = heard.mute; return place() } })
    assert.equal(mute, hidden)
    for (const next of [!hidden, hidden, true, false]) { hide(next); assert.equal(heard.mute, next) }
    assert.deepEqual(said, [])
    arrive()
    await go(5)
    assert.deepEqual([heard.mute, ...said], [false, 'ready'])
  }
})

test('every event is heard from where the picture with it is seen, also the first ones of a new life', async t => {
  const { go, host: { world } } = await start(t)
  await go(Math.ceil(world.liveFrom / 2) + 30)
  world.runners[0].y = world.map.level.floor - 1
  const from = heard.events.length
  const lives = [heard.life!]
  for (let i = 0; i < 150; i++) { await go(1); if (heard.life !== lives.at(-1)) lives.push(heard.life!) }
  assert.ok(lives.length === 3 && lives[1] < 0 && lives[2] === lives[0] + 1, String(lives))
  const events = heard.events.slice(from)
  assert.deepEqual(events.map(e => e.type).filter(type => type === 'death' || type === 'spawn'), ['death', 'spawn'])
  for (const { type, ear, seen } of events) assert.equal(ear, seen, type)
})
