import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadSounds } from '../../src/audio/bank.ts'

const load = (root: string) => async (path: string) => Uint8Array.from(readFileSync(root + '/' + path)).buffer
const core = load('assets'), map = load('maps/sluice')
const good = { duration: 1000, numberOfChannels: 1 } as AudioBuffer
const context = (decodeAudioData: (data: ArrayBuffer) => Promise<AudioBuffer>) => ({ decodeAudioData }) as BaseAudioContext

test('a refused file leaves the other banks playable', async () => {
  const size = (await core('sound/tools.ogg')).byteLength
  const result = await loadSounds(context(async data => {
    if (data.byteLength === size) throw Error('unsupported')
    return good
  }), core, map)
  assert.ok(result.missed)
  assert.deepEqual(new Set([...result.samples.values()].map(s => s.file)), new Set(['impacts', 'runner', 'body', 'signals', 'places', 'sluice', 'engines']))
})

test('valid files can all be refused, synchronously or asynchronously', async () => {
  for (const decode of [() => { throw Error('refused') }, async () => { await Promise.resolve(); throw Error('late') }]) {
    const result = await loadSounds(context(decode), core, map)
    assert.ok(result.missed)
    assert.equal(result.samples.size, 0)
  }
})

test('a hung decoder cannot block the other worker or publish a late result', async () => {
  let finish!: (buffer: AudioBuffer) => void, reject!: (error: Error) => void
  const wait = new Promise<AudioBuffer>(resolve => { finish = resolve })
  const size = (await core('sound/tools.ogg')).byteLength
  const ctx = context(data => data.byteLength === size ? wait : Promise.resolve(good))
  const result = await loadSounds(ctx, core, map, 40)
  assert.ok(result.missed && result.samples.has('step.concrete'))
  finish(good)
  await Promise.resolve()
  assert.ok(!result.samples.has('riveter.fire'))
  let asked = 0
  const stuck = context(() => { asked++; return new Promise<AudioBuffer>((_, fail) => { reject = fail }) })
  const silent = await loadSounds(stuck, core, undefined, 20)
  assert.equal(asked, 2, 'a third file waits in vain for a decoder that hangs')
  reject(Error('after timeout'))
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(silent.samples.size, 0)
})

test('no third file waits for a hung decoder, also when the timer runs before the clock has reached the end', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 0, asked = 0
  t.mock.method(performance, 'now', () => now)
  const turn = () => new Promise<void>(resolve => setImmediate(resolve))
  const loading = loadSounds(context(() => { asked++; return new Promise<AudioBuffer>(() => {}) }), core, undefined, 20)
  await turn()
  assert.equal(asked, 2)
  // Timers count in whole milliseconds and may run up to one early.
  now = 19.5
  t.mock.timers.tick(20)
  t.mock.timers.tick(1)
  await turn()
  assert.equal(asked, 2)
  assert.ok((await loading).missed)
})

/** Three files of one byte, and the list of them. */
const cue = (file: string) => ({ file, starts: [0], length: 1, loop: false, bus: 'bed' })
const tiny = async (path: string) => path.endsWith('.json') ? new TextEncoder().encode(JSON.stringify({ a: cue('a'), b: cue('b'), c: cue('c') })).buffer : new ArrayBuffer(1)

test('sounds that nobody waits for any more end their timers and are neither read nor decoded', async t => {
  const said = t.mock.method(console, 'warn', () => {}), cleared = t.mock.method(globalThis, 'clearTimeout'), ended = new AbortController()
  let asked = 0
  const stuck = context(() => { if (++asked > 2) throw Error('One call too many'); return new Promise<AudioBuffer>(() => {}) })
  const loading = loadSounds(stuck, tiny, undefined, 50, ended.signal)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual([asked, cleared.mock.callCount()], [2, 0])
  ended.abort()
  const { samples } = await loading
  assert.deepEqual([asked, samples.size, said.mock.callCount(), cleared.mock.callCount()], [2, 0, 0, 2])
})

test('every decoder stops listening for the end, whether it finishes, fails at once, is refused or is cut off', async t => {
  t.mock.method(console, 'warn', () => {})
  const ended = new AbortController(), added = t.mock.method(ended.signal, 'addEventListener'), removed = t.mock.method(ended.signal, 'removeEventListener')
  const counts = () => [added.mock.callCount(), removed.mock.callCount()]
  const torn = { slice() { throw Error('torn') } } as unknown as ArrayBuffer
  let asked = 0
  await loadSounds(context(() => { if (++asked === 1) throw Error('at once'); return Promise.resolve(good) }), path => path.endsWith('/a.ogg') ? Promise.resolve(torn) : tiny(path), undefined, undefined, ended.signal)
  assert.deepEqual([asked, ...counts()], [2, 3, 3])
  await loadSounds(context(async () => { asked++; throw Error('refused') }), tiny, undefined, undefined, ended.signal)
  assert.deepEqual([asked, ...counts()], [5, 6, 6])
  const cut = loadSounds(context(() => { if (++asked > 7) throw Error('One call too many'); return new Promise<AudioBuffer>(() => {}) }), tiny, undefined, 50, ended.signal)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual([asked, ...counts()], [7, 8, 6])
  ended.abort()
  await cut
  assert.deepEqual([asked, ...counts()], [7, 8, 8])
  // Each takes away its own.
  assert.deepEqual(new Set(removed.mock.calls.map(call => call.arguments[1])), new Set(added.mock.calls.map(call => call.arguments[1])))
})

test('nothing is read after the end, and an end during the list reads none of its files', async () => {
  const read: string[] = [], counting = async (path: string) => { read.push(path); return tiny(path) }, nobody = context(() => { throw Error('One call too many') })
  assert.equal((await loadSounds(nobody, counting, counting, undefined, AbortSignal.abort())).samples.size, 0)
  assert.deepEqual(read, [])
  const ended = new AbortController()
  assert.equal((await loadSounds(nobody, path => { ended.abort(); return counting(path) }, undefined, undefined, ended.signal)).samples.size, 0)
  assert.deepEqual(read, ['sound/bank.json'])
})

test('a refused file does not end the work of a decoder that is only slow', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const asked: number[] = []
  const { samples, missed } = await loadSounds(context(async data => {
    asked.push(data.byteLength)
    if (asked.length === 1) throw Error('unsupported')
    now += 15
    return good
  }), core, undefined, 20)
  assert.ok(missed && samples.size)
  assert.equal(asked.length, 6)
})

test('a map without sounds of its own plays with those of the game, as the map starter does', async () => {
  const ctx = context(async () => good), { samples, missed } = await loadSounds(ctx, core, load('tools/map-starter'))
  assert.ok(!missed && samples.has('riveter.fire'))
  await assert.rejects(loadSounds(ctx, load('tools/map-starter')), /Empty Arena sound bank/, 'the game itself is never silent')
  for (const text of ['[]', 'null', 'false', '0', '""'])
    await assert.rejects(loadSounds(ctx, core, async () => new TextEncoder().encode(text).buffer), /Invalid Arena sound bank/, text)
})

test('missing assets and invalid indexes still fail even without a decoder', async () => {
  const ctx = context(async () => { throw Error('unavailable') })
  await assert.rejects(loadSounds(ctx, async () => { throw Error('missing asset') }), /missing asset/)
  for (const starts of [[-1], [], [null]]) {
    await assert.rejects(loadSounds(ctx, async path => {
      if (!path.endsWith('.json')) return map(path)
      const entry = { file: 'sluice', starts, length: 1, loop: false, bus: 'bed' }
      return new TextEncoder().encode(JSON.stringify({ cue: entry })).buffer
    }), /Invalid Arena sound bank entry/)
  }
  await assert.rejects(loadSounds(context(async () => ({ ...good, duration: .01 })), map), /Invalid decoded/)
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

test('a queued answer survives a 40 second main thread stall even if the timer runs first', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const started = deferred<void>()
  const answer = deferred<AudioBuffer>()
  const loading = loadSounds(context(() => {
    started.resolve()
    return answer.promise
  }), map)
  await started.promise
  // The decoder finishes off-thread at 1 s. The page cannot deliver its
  // callback until the long frame ends. Dispatch the overdue timer first.
  let queued: (() => void) | undefined
  while (now < 40_000) {
    now += 1000
    if (now === 1000) queued = () => answer.resolve(good)
  }
  t.mock.timers.tick(now)
  queued!()
  await new Promise<void>(resolve => setImmediate(resolve))
  t.mock.timers.tick(1)
  const result = await loading
  assert.ok(!result.missed && result.samples.has('gate.fall'))
})

test('an early file decodes before a slow sibling arrives, but a missing sibling still rejects', async () => {
  const started = deferred<void>()
  const slow = deferred<void>()
  const loading = loadSounds(context(async () => {
    started.resolve()
    return good
  }), async path => {
    if (path.endsWith('runner.ogg')) { await slow.promise; throw Error('missing runner') }
    return core(path)
  })
  await started.promise
  slow.resolve()
  await assert.rejects(loading, /missing runner/)
})
