// Loading that somebody gives up, that breaks, or that a lost device interrupts.
// Every file, fetch, address, worker, message, unpacking and piece of a file is counted, and the first one more than a case needs throws. Turns of the page have a limit,
// and so has every wait. Only a chain of promises that never lets the page have a turn is out of reach from here. A limit from outside has to end that.
// Files have one byte, no worker and no decoder is real, and whoever waits gets an answer only when the test gives it. The loader of three.js itself is the real one.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { CompressedTexture, FileLoader, RGBA_BPTC_Format, WebGPURenderer, type Mesh, type MeshStandardMaterial, type Object3D } from 'three/webgpu'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { round } from '../../src/client/round.ts'
import { Assets } from '../../src/render/assets.ts'
import { createEngine, type Engine } from '../../src/render/engine.ts'
import { createCard } from './card.ts'
import { pass, test } from './clock.ts'
import { blink } from './start.ts'

type Counts = Record<string, number>
/** What a case may still do, how many turns the page may have for that, and what somebody wanted beyond it. */
let left: Counts = {}, turns = 0, extra: string[] = []
/** The one call that fails, and how many of its kind come before it. */
let bad: { what: string; before: number } | undefined
const over = (what: string): never => { extra.push(what); throw new Error(`One call too many: ${what}`) }
function spend(what: string): void {
  if (!left[what]) over(what)
  left[what]!--
  if (bad?.what === what && bad.before-- === 0) throw new Error(`No ${what}`)
}
const may = (needs: Counts, most = 8) => { left = { ...needs }; turns = most; extra = [] }
/** Turns for a start of the engine, which has one for nearly every millisecond of the clock. */
const START = 10_000
/** Everything has happened exactly as often as it may. */
function exact(where: string): void {
  assert.ok(!extra.length, `${where}. One call too many: ${extra.join(', ')}`)
  const never = Object.entries(left).filter(([, count]) => count).map(([what, count]) => `${what} (${count})`)
  assert.ok(!never.length, `${where}. Did not happen: ${never.join(', ')}`)
}

interface Question { what: string; answer(error?: string): void }
let waiting: Question[] = []
function ask<T>(what: string, value: () => T): Promise<T> {
  spend(what)
  return new Promise((done, fail) => waiting.push({ what, answer: error => { if (error) fail(new Error(error)); else done(value()) } }))
}
/** Everybody goes on as far as they can without an answer. */
const calm = async () => { for (let i = 0; i < 8; i++) await new Promise(done => setImmediate(done)) }
/** Answers everybody who waits for something of that kind now. An error goes to the first of them. */
async function give(kind: string, error?: string): Promise<void> {
  const now = waiting.filter(({ what }) => what.startsWith(kind))
  assert.ok(now.length, `nobody waits for ${kind}`)
  waiting = waiting.filter(one => !now.includes(one))
  for (const [i, one] of now.entries()) one.answer(i ? undefined : error)
  await calm()
}
/** What has to be there by now. Nobody waits any longer for it. */
const due = <T>(what: string, job: Promise<T>): Promise<T> => Promise.race([job, calm().then(() => { throw new Error(`This never came: ${what}`) })])
const load = (path: string) => ask('read ' + path, () => new Uint8Array([path.charCodeAt(9)]).buffer as ArrayBuffer)

/** Addresses that nobody took back, workers that nobody ended, and timers that go on. */
const addresses = new Set<string>(), workers = new Set<object>(), timers = new Set<unknown>()
/** The formats that each worker was made for. */
let configs: Record<string, boolean>[] = []
let names = 0
Object.assign(URL, {
  createObjectURL: () => { spend('address'); const name = `blob:${++names}`; addresses.add(name); return name },
  revokeObjectURL: (name: string) => { addresses.delete(name) },
})
const { setInterval: every, clearInterval: drop } = globalThis
Object.assign(globalThis, {
  setInterval: (...what: Parameters<typeof every>) => { const name = every(...what); timers.add(name); return name },
  clearInterval: (name: any) => { timers.delete(name); drop(name) },
  Blob: class {
    private readonly parts: ArrayBuffer[]
    constructor(parts: ArrayBuffer[]) { spend('piece'); this.parts = parts }
    async arrayBuffer() { return this.parts[0]!.slice(0) }
  },
  // One turn of the page for each message.
  MessageChannel: class {
    port1 = { onmessage: null as ((event: object) => void) | null, close() { this.onmessage = null } }
    port2 = { postMessage: () => { if (--turns < 0) over('turn'); setImmediate(() => this.port1.onmessage?.({})) } }
  },
  Worker: class extends EventTarget {
    constructor(address: string) {
      super()
      spend('worker')
      if (!addresses.has(address)) throw new Error(`Failed to construct 'Worker': ${address} was taken back`)
      workers.add(this)
    }
    postMessage({ type, config, buffer }: { type: string; config: Record<string, boolean>; buffer: ArrayBuffer }) {
      spend('message')
      if (type === 'init') configs.push(config)
      else waiting.push({ what: 'unpacked', answer: () => { if (workers.has(this)) this.dispatchEvent(Object.assign(new Event('message'), { data: new Uint8Array(buffer) })) } })
    }
    terminate() { workers.delete(this) }
  },
})
Object.assign(FileLoader.prototype, {
  load(this: any, url: string, done: (content: unknown) => void, _: unknown, fail: (error: unknown) => void) {
    const address = this.manager.resolveURL((this.path ?? '') + url)
    if (!addresses.has(address)) throw new Error(`${address} was taken back before it was read`)
    ask('fetch', () => this.responseType === 'arraybuffer' ? new ArrayBuffer(1) : '').then(done, fail)
  },
})
/** What three.js does with a packed file, without a look into it. Whoever puts something around this a second time throws, before any file can go in a circle. */
function unpack(this: any, buffer: ArrayBuffer, done: (texture: CompressedTexture) => void, fail: (error: unknown) => void): void {
  spend('unpack')
  this.init().then(() => this.workerPool.postMessage({ type: 'transcode', buffer }, []))
    .then(({ data }: { data: Uint8Array }) => done(new CompressedTexture([{ data, width: 4, height: 4 }] as any, 4, 4, RGBA_BPTC_Format))).catch(fail)
}
Object.defineProperty(KTX2Loader.prototype, 'parse', { configurable: true, get(this: any) { return this.around ?? unpack }, set(this: any, around: unknown) { spend('wrap'); this.around = around } })

/** Begins a case. Gives what the console says. */
function open(t: TestContext): string[] {
  const said: string[] = []
  // The made-up card cannot turn its depth around, and three.js says so.
  for (const kind of ['error', 'warn'] as const) t.mock.method(console, kind, (...what: unknown[]) => { if (!String(what[0]).includes('EXT_clip_control')) said.push(`${kind}: ${what.join(' ')}`) })
  waiting = []
  configs = []
  bad = undefined
  for (const what of [addresses, workers, timers]) what.clear()
  may({})
  return said
}
function empty(where: string): void {
  assert.ok(!addresses.size && !workers.size && !timers.size, `${where}: ${addresses.size} addresses, ${workers.size} workers and ${timers.size} timers are left`)
}
/** Answers everybody who still waits, once, although nobody wants to know any more. */
async function late(): Promise<void> {
  for (const one of waiting.splice(0)) one.answer()
  await calm()
}

const ALL = ['astc', 'etc1', 'etc2', 's3tc', 'bc', 'pvrtc']
/** A card that knows these formats. */
const knows = (...formats: string[]) => ({ isWebGPURenderer: true, hasFeature: (name: string) => formats.includes(name.replace('texture-compression-', '')) }) as unknown as WebGPURenderer
const card = knows(...ALL)
const JS = 'read basis/basis_transcoder.js', WASM = 'read basis/basis_transcoder.wasm', RUST = 'surfaces/rust.ktx2', LEAK = 'surfaces/leak.ktx2'
/** What one decoder takes: two files, an address for each and one for its workers, and one thing around `parse`. */
const DECODER = { [JS]: 1, [WASM]: 1, piece: 3, address: 3, fetch: 2, wrap: 1 }
/** Two surfaces that can be read again, and a picture of light that comes from memory. */
const TEXTURES = { [`read ${RUST}`]: 1, [`read ${LEAK}`]: 1, unpack: 3, worker: 3, message: 6 }
const EVERYTHING = { ...DECODER, ...TEXTURES, piece: 4 }
const textures = (assets: Assets) => [assets.shared(RUST, 'data'), assets.shared(LEAK, 'data'), assets.texture(new Uint8Array([7]).buffer, 'light')]
/** The first byte of the picture says from which file it came. */
const seen = (all: unknown[]) => all.map(texture => ((texture as CompressedTexture).mipmaps![0]!.data as Uint8Array | null)?.[0])
const RIGHT = ['r'.charCodeAt(0), 'l'.charCodeAt(0), 7]

async function decoder(assets: Assets, where: string, on = card): Promise<void> {
  may(DECODER)
  const ready = assets.prepare(on)
  await give('read')
  await give('fetch')
  await due('the decoder', ready)
  exact(where)
}
async function loaded(assets: Assets, where: string): Promise<CompressedTexture[]> {
  may({ ...TEXTURES, piece: 1 })
  const all = Promise.all(textures(assets))
  await calm()
  await give('read')
  await give('unpacked')
  const made = await due('the textures', all) as CompressedTexture[]
  exact(where)
  assert.deepEqual(seen(made), RIGHT)
  return made
}
/** three.js counts its loaders. After the end of all others one alone is silent, and a second one beside it is not. */
async function counted(said: string[], where: string): Promise<void> {
  assert.deepEqual(said, [], where)
  const both = [new Assets(load), new Assets(load)]
  await decoder(both[0]!, `the next loader, ${where}`)
  assert.deepEqual(said, [], `three.js counts too many loaders, ${where}`)
  await decoder(both[1]!, `the one after that, ${where}`)
  assert.match(said.splice(0).join(), /^warn: THREE\.KTX2Loader: Multiple active/, `three.js counts too few loaders, ${where}`)
  for (const assets of both) assets.dispose()
  await calm()
  empty(where)
}

test('two starts side by side share one decoder, and every texture arrives', async t => {
  const said = open(t), assets = new Assets(load)
  may(DECODER)
  const both = Promise.allSettled([assets.prepare(card), assets.prepare(card)])
  await calm()
  assert.ok(!extra.length, `A second decoder is made beside the first. One call too many: ${extra.join(', ')}`)
  await give('read')
  await give('fetch')
  assert.deepEqual((await due('both starts', both)).map(({ status }) => status), ['fulfilled', 'fulfilled'])
  exact('one decoder')
  await loaded(assets, 'every texture')
  assets.dispose()
  await calm()
  empty('after the end')
  await counted(said, 'after two starts')
})

/** The windows in which somebody can give up. Each has what happens until then, and what three.js itself still does after an end there. */
const WINDOWS: { when: string; needs: Counts; go(assets: Assets, heard: () => void): unknown; after?: Counts }[] = [
  { when: 'before the files of the decoder are there', needs: { [JS]: 1, [WASM]: 1 }, go: (assets, heard) => { void assets.prepare(card).then(heard, heard); return calm() } },
  // It makes the program of its workers when it has both files, whoever wants it.
  { when: 'while the decoder begins', needs: { piece: 2, address: 2, fetch: 2 }, go: () => give('read'), after: { piece: 1, address: 1 } },
  { when: 'right after that', needs: { piece: 1, address: 1, wrap: 1 }, go: () => give('fetch') },
  { when: 'while textures are read', needs: { [`read ${RUST}`]: 1, [`read ${LEAK}`]: 1, piece: 2, unpack: 2, worker: 2, message: 4 }, go: (assets, heard) => {
    for (const one of textures(assets)) one.then(heard, heard)
    // A picture inside a model comes this way.
    ;(assets as any).textures.parse(new ArrayBuffer(1), heard, heard)
    return calm()
  } },
  { when: 'while they are unpacked', needs: { unpack: 2, worker: 2, message: 4 }, go: () => give('read') },
  { when: 'when all is there', needs: {}, go: () => give('unpacked') },
]
for (const [last, { when, after = {} }] of WINDOWS.entries()) test(`an end ${when} leaves nothing behind, also when it comes twice`, async t => {
  const said = open(t), assets = new Assets(load)
  let answers = 0
  const heard = () => { answers++ }
  assets.onwork = heard
  for (const { when, needs, go } of WINDOWS.slice(0, last + 1)) { may(needs); await go(assets, heard); exact(when) }
  may(after)
  assets.dispose()
  assets.dispose()
  const before = answers
  for (const one of [assets.prepare(card), ...textures(assets), assets.data('list.json')]) one.then(heard, heard)
  await calm()
  await late()
  exact(`after an end ${when}`)
  assert.equal(answers, before, 'somebody still gets an answer')
  // The decoder, three textures, each also counted as work that is done, and the picture of the model.
  if (last === WINDOWS.length - 1) assert.equal(before, 8)
  empty(`after an end ${when}`)
  await counted(said, `after an end ${when}`)
})

for (const [what, kind, spent] of [
  ['a file of the decoder', 'read', { [JS]: 1, [WASM]: 1 }],
  ['the start of the decoder', 'fetch', { [JS]: 1, [WASM]: 1, piece: 2, address: 2, fetch: 2 }],
] as const) test(`an error in ${what} is heard, and the next try and the next game begin with a new one`, async t => {
  const said = open(t), assets = new Assets(load)
  may(spent)
  const failed = assert.rejects(assets.prepare(card), /^Error: No such file$/)
  if (kind === 'fetch') await give('read')
  await give(kind, 'No such file')
  await due('the error', failed)
  exact('the failed try')
  empty('after the failed try')
  await decoder(assets, 'the next try')
  await loaded(assets, 'the textures of the next try')
  assets.dispose()
  await calm()
  empty('after the end')
  await counted(said, 'in the next game')
})

for (const [what, wrong, spent] of [
  ['the second piece', { what: 'piece', before: 1 }, { piece: 2, address: 1 }],
  ['the second address', { what: 'address', before: 1 }, { piece: 2, address: 2 }],
  ['init() itself', undefined, { piece: 2, address: 2 }],
] as const) test(`without ${what} the decoder takes back what it has, and the next try begins with a new one`, async t => {
  const said = open(t), assets = new Assets(load)
  if (wrong) bad = { ...wrong }
  else t.mock.method(KTX2Loader.prototype, 'init', () => { throw new Error('No init') }, { times: 1 })
  may({ [JS]: 1, [WASM]: 1, ...spent })
  const failed = assert.rejects(assets.prepare(card), /^Error: No (piece|address|init)$/)
  await give('read')
  await due('the error', failed)
  exact('the failed try')
  empty('after the failed try')
  bad = undefined
  await decoder(assets, 'the next try')
  assets.dispose()
  await calm()
  empty('after the end')
  await counted(said, `without ${what}`)
})

test('a texture that cannot be read says so, and the next one who asks gets another try', async t => {
  open(t)
  const assets = new Assets(load)
  await decoder(assets, 'the decoder')
  may({ [`read ${RUST}`]: 1 })
  const failed = [assert.rejects(assets.shared(RUST, 'data'), /The texture surfaces\/rust\.ktx2 could not be read\. No such file$/), assert.rejects(assets.shared(RUST, 'data'), /could not be read/)]
  await give('read', 'No such file')
  await due('both errors', Promise.all(failed))
  exact('the failed try')
  await loaded(assets, 'the next try')
  assets.dispose()
  await calm()
  empty('after the end')
})

test('a card that comes while the decoder is read decides about the formats', async t => {
  open(t)
  const assets = new Assets(load)
  may(DECODER)
  const both = Promise.all([assets.prepare(knows('bc', 's3tc')), assets.prepare(knows('bc', 'etc2'))])
  await give('read')
  await give('fetch')
  await due('both starts', both)
  exact('one decoder')
  await loaded(assets, 'every texture')
  assert.deepEqual(configs.map(({ bptcSupported, dxtSupported, etc2Supported }) => [bptcSupported, dxtSupported, etc2Supported]), Array(3).fill([true, false, true]))
  assets.dispose()
})

test('a card that does not know the formats in use ends it with a clear error, and one that lacks others goes on', async t => {
  open(t)
  const assets = new Assets(load)
  await decoder(assets, 'the decoder', knows('bc', 'astc'))
  const all = await loaded(assets, 'every texture')
  may({})
  await due('the error', assert.rejects(assets.prepare(knows('astc', 'etc2')), /The new graphics device cannot read bptc textures/))
  exact('nothing is unpacked again')
  assert.deepEqual(seen(all), RIGHT)
  assets.dispose()
  const other = new Assets(load)
  await decoder(other, 'another decoder', knows('bc', 'astc'))
  const [first] = await loaded(other, 'its textures')
  first!.onUpdate!(first!)
  // The new card also knows a format that the old one did not. The picture still has to come back in the old one.
  configs = []
  may({ [`read ${RUST}`]: 1, unpack: 1, worker: 1, message: 2 })
  const again = other.prepare(knows('bc', 'etc2'))
  await calm()
  await give('read')
  await give('unpacked')
  await due('the picture', again)
  exact('one picture comes again')
  assert.deepEqual(configs.map(({ bptcSupported, astcSupported, etc2Supported }) => [bptcSupported, astcSupported, etc2Supported]), [[true, false, false]])
  assert.equal(seen([first])[0], RIGHT[0])
  other.dispose()
})

/** One triangle with one picture of one byte, as a GLB file. */
function triangle(): ArrayBuffer {
  const text = JSON.stringify({
    asset: { version: '2.0' }, extensionsUsed: ['KHR_texture_basisu'], scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }], materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ extensions: { KHR_texture_basisu: { source: 0 } } }], images: [{ bufferView: 1, mimeType: 'image/ktx2' }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [0, 0, 0] }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 1 }], buffers: [{ byteLength: 40 }],
  })
  const json = new TextEncoder().encode(text.padEnd(Math.ceil(text.length / 4) * 4)), file = new Uint8Array(12 + 8 + json.length + 8 + 40), view = new DataView(file.buffer)
  // The word glTF, version 2 and the length. Then the list and the numbers, each with its length and kind.
  for (const [at, word] of [[0, 0x46546C67], [4, 2], [8, file.length], [12, json.length], [16, 0x4E4F534A], [20 + json.length, 40], [24 + json.length, 0x004E4942]] as const) view.setUint32(at, word, true)
  file.set(json, 20)
  return file.buffer
}
for (const [what, next] of [['still knows', 'bc'], ['does not know', 'etc2']] as const) test(`a picture inside a model that comes after a change of card, in a format that the new one ${what}`, async t => {
  const said = open(t), assets = new Assets(load)
  await decoder(assets, 'the decoder', knows('bc', 's3tc'))
  may({ piece: 1, unpack: 1, worker: 1, message: 2 })
  const model = assets.model(triangle()), end = model.then(({ scene }) => scene, (error: Error) => error.message)
  await calm()
  exact('the picture is with a worker')
  may({})
  await due('the new card', assets.prepare(knows(next)))
  assert.equal(workers.size, 1, 'the busy worker goes on')
  await give('unpacked')
  const made = await due('the model', end)
  exact('after the change')
  if (next === 'bc') {
    let picture: unknown
    ;(made as Object3D).traverse(object => { picture ??= ((object as Mesh).material as MeshStandardMaterial | undefined)?.map })
    assert.ok((picture as CompressedTexture).isCompressedTexture, 'the model has no picture')
    assert.deepEqual(said, [])
  } else {
    assert.equal(made, 'The new graphics device cannot read bptc textures', 'the model comes without its picture')
    // The loader of models names it too.
    assert.deepEqual(said, ["error: THREE.GLTFLoader: Couldn't load texture "])
  }
  assets.dispose()
  await calm()
  empty('after the end')
})

/** A round that loads its textures with the real engine, on a made-up card that can be lost. */
function match(t: TestContext) {
  const said = open(t), screen = createCard({ parallel: true }), told: string[] = [], found: { engine?: Engine; loaded?: CompressedTexture[] } = {}
  const begin = () => round({ failed: (why = 'failed') => { told.push(why) } } as any, async fail => {
    const engine = found.engine = await createEngine(screen.canvas, { load, quality: 'low', backend: 'webgl2', onlost: () => fail('graphics') })
    fail.keep(engine)
    found.loaded = await Promise.all(textures(engine.assets)) as CompressedTexture[]
  })
  /** Lets the clock go on and the card do its work until that is so, for two seconds of that clock at most. */
  const until = async (what: string, there: () => boolean) => {
    for (let i = 0; i < 2000 && !there(); i++) { screen.done = screen.sent; await pass(1) }
    assert.ok(there(), `This never came: ${what}. ${said.join('\n')}`)
  }
  /** Gives the files of the decoder, then those of the textures, up to the moment when all are being unpacked. */
  const files = async () => {
    await give('read')
    await give('fetch')
    await until('the questions for the textures', () => waiting.length === 3)
    await give('read')
    await until('all workers', () => waiting.length === 3)
  }
  const end = async () => { found.engine!.dispose(); await calm(); empty('after the end') }
  return { said, screen, told, found, begin, until, files, end }
}
const LOST = 'warn: The graphics device was lost. Unknown reason'

test('a device that is lost while the decoder is read comes back with one decoder, and every texture arrives', async t => {
  const { said, screen, told, found, begin, until, files, end } = match(t), prepare = t.mock.method(Assets.prototype, 'prepare')
  may(EVERYTHING, START)
  const played = begin()
  await until('the files of the decoder', () => waiting.length === 2)
  await blink(screen)
  await until('the start on the new device', () => prepare.mock.callCount() === 2)
  await calm()
  assert.ok(!extra.length, `The new device gets a second decoder beside the first. One call too many: ${extra.join(', ')}`)
  await files()
  await give('unpacked')
  await until('all textures', () => found.loaded !== undefined)
  await due('the end of the round', played)
  exact('one decoder for both devices')
  assert.deepEqual([seen(found.loaded!), found.engine!.ready, told, said], [RIGHT, true, [], [LOST]])
  await end()
})

test('a device that is lost in play comes back with the same decoder, which only fills in what is missing', async t => {
  const { said, screen, told, found, begin, until, files, end } = match(t)
  may(EVERYTHING, START)
  void begin()
  await until('the files of the decoder', () => waiting.length === 2)
  await files()
  await give('unpacked')
  await until('all textures', () => found.loaded !== undefined)
  const engine = found.engine!, compiled = engine.compile()
  await until('the first picture', () => engine.ready)
  await due('the answer', compiled)
  exact('the start')
  assert.equal(workers.size, 0, 'workers go on in play')
  // The card has taken the pictures, so the page let go of them.
  for (const texture of found.loaded!) texture.onUpdate!(texture)
  assert.deepEqual(seen(found.loaded!), [undefined, undefined, undefined])
  may(TEXTURES, START)
  await blink(screen)
  assert.ok(!engine.ready)
  await until('the questions for the files', () => waiting.length === 3)
  await give('read')
  await until('all workers', () => waiting.length === 3)
  await give('unpacked')
  await until('the picture after the loss', () => engine.ready)
  exact('the way back')
  assert.deepEqual([seen(found.loaded!), told, said], [RIGHT, [], [LOST]])
  await end()
})

for (const when of ['read', 'unpacked']) test(`a device that is lost for good while textures are ${when} leaves one word in the console and nothing else`, async t => {
  const { said, told, found, begin, until, files } = match(t)
  may(when === 'read' ? { ...EVERYTHING, unpack: 1, worker: 1, message: 2 } : EVERYTHING, START)
  void begin()
  await until('the files of the decoder', () => waiting.length === 2)
  if (when === 'unpacked') await files()
  else {
    await give('read')
    await give('fetch')
    await until('the questions for the textures', () => waiting.length === 3)
  }
  exact('until the loss')
  ;(found.engine as any).renderer.onDeviceLost({ api: 'WebGPU', message: 'DXGI_ERROR_DEVICE_HUNG (0x887A0006)', reason: 'unknown' })
  assert.deepEqual(told, ['graphics'])
  await calm()
  await late()
  exact('after the loss')
  empty('after the loss')
  assert.deepEqual([told, found.loaded, said], [['graphics'], undefined, ['warn: The graphics device was lost. DXGI_ERROR_DEVICE_HUNG (0x887A0006)']])
})

test('a broken file in the middle of a load ends the round with its error, and nothing follows from it', async t => {
  const { said, told, begin, until } = match(t)
  may({ ...EVERYTHING, unpack: 1, worker: 1, message: 2 }, START)
  const played = begin()
  await until('the files of the decoder', () => waiting.length === 2)
  await give('read')
  await give('fetch')
  await until('the questions for the textures', () => waiting.length === 3)
  await give('read', 'No such file')
  await until('the end of the round', () => told.length > 0)
  await due('the end of the round', played)
  await late()
  assert.deepEqual([told, said], [['failed'], ['error: Error: The texture surfaces/rust.ktx2 could not be read. No such file']])
  exact('after the error')
  empty('after the error')
})

test('a start without a file of the decoder says which, and gives the card everything back', async t => {
  const { said, screen, told, found, begin, until } = match(t), ended = t.mock.method(Object.getPrototypeOf(WebGPURenderer.prototype) as WebGPURenderer, 'dispose')
  const deaf = t.mock.method(screen.canvas, 'removeEventListener')
  may({ [JS]: 1, [WASM]: 1 }, START)
  const played = begin()
  await until('the files of the decoder', () => waiting.length === 2)
  await give('read', 'No such file: basis_transcoder.js')
  await until('the end of the round', () => told.length > 0)
  await due('the end of the round', played)
  await calm()
  assert.deepEqual([told, said, found.engine], [['failed'], ['error: Error: No such file: basis_transcoder.js'], undefined])
  exact('after the error')
  empty('after the error')
  assert.equal(ended.mock.callCount(), 1, 'the renderer of a failed start stays')
  // Three.js and the engine have each listened for a lost context. Now nobody hears of one or asks for it back.
  await until('the end of both listeners', () => deaf.mock.calls.filter(({ arguments: [name] }) => name === 'webglcontextlost').length === 2)
  const event = new Event('webglcontextlost', { cancelable: true })
  screen.canvas.dispatchEvent(event)
  await calm()
  assert.deepEqual([event.defaultPrevented, said.length], [false, 1])
})
