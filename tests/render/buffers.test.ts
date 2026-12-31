// Shared buffers beside buffers of their own. Two devices that keep to the rules of the browser get the same calls, one of them shares,
// and after every call both have to say the same: what was thrown, how many errors were told, and what the card saw.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { WebGPURenderer } from 'three/webgpu'
import { shareBuffers } from '../../src/render/buffers.ts'
import { createRandom } from '../../src/sim/random.ts'

const COPY_FROM = 4, COPY_TO = 8, INDEX = 16, VERTEX = 32, UNIFORM = 64, STORAGE = 128, INDIRECT = 256, RESOLVE = 512, READ = 1
const NUMBERS = UNIFORM | COPY_TO, CORNERS = VERTEX | COPY_FROM | COPY_TO, LIST = INDEX | COPY_FROM | COPY_TO

/** How the browser reads a size. */
const whole = (value: unknown): number => { const n = Math.trunc(Number(value)); if (!(n >= 0 && n <= Number.MAX_SAFE_INTEGER)) throw new TypeError(`${value} is no size`); return n }
class Buffer {
  gone = false
  readonly size: number
  readonly usage: number
  readonly bytes: Uint8Array
  constructor({ size, usage }: { size: number; usage: number }) { this.size = whole(size); this.usage = usage; this.bytes = new Uint8Array(this.size) }
  destroy() { this.gone = true }
}
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const real = (buffer: unknown): Buffer => { if (!(buffer instanceof Buffer)) throw new TypeError('no buffer'); return buffer }
type View = { buffer: Buffer; at: number; size: number }
class Encoder {
  readonly told: string[]
  wrong = ''
  readonly used = new Set<Buffer>()
  readonly work: ((seen: string[]) => void)[] = []
  constructor(told: string[]) { this.told = told }
  view(buffer: unknown, at: unknown, size: unknown): View {
    const one = real(buffer), offset = whole(at ?? 0), bytes = size === undefined ? Math.max(0, one.size - offset) : whole(size)
    if (offset + bytes > one.size || offset % 4) this.wrong = `${bytes} bytes at ${offset} of ${one.size}`
    this.used.add(one)
    return { buffer: one, at: offset, size: bytes }
  }
  copyBufferToBuffer(...what: [unknown, number, unknown, number, number]) {
    const [from, at, to, there, size] = what, a = this.view(from, at, size), b = this.view(to, there, size)
    if (a.buffer === b.buffer) this.wrong = 'a copy within one buffer'
    if (!(a.buffer.usage & COPY_FROM) || !(b.buffer.usage & COPY_TO)) this.wrong = 'another use'
    this.work.push(() => b.buffer.bytes.set(a.buffer.bytes.slice(a.at, a.at + a.size), b.at))
  }
  finish() { if (this.wrong) this.told.push(this.wrong); return this }
}
class Pass {
  private readonly encoder: Encoder
  private readonly set = new Map<string, View[]>()
  constructor(encoder: Encoder) { this.encoder = encoder }
  setVertexBuffer(slot: number, buffer: unknown, offset?: number, size?: number) { this.set.set('corners ' + slot, [this.encoder.view(buffer, offset, size)]) }
  setIndexBuffer(buffer: unknown, _: string, offset?: number, size?: number) { this.set.set('index', [this.encoder.view(buffer, offset, size)]) }
  setBindGroup(i: number, group: { views: View[]; wrong: string }) {
    if (group.wrong) this.encoder.wrong = group.wrong
    for (const { buffer } of group.views) this.encoder.used.add(buffer)
    this.set.set('group ' + i, group.views)
  }
  /** What a shader could read. */
  draw() {
    const all = [...this.set]
    this.encoder.work.push(seen => { for (const [name, views] of all) for (const { buffer, at, size } of views) seen.push(`${name}: ${size} ${hex(buffer.bytes.slice(at, at + size))}`) })
  }
}

class Bundle extends Pass { override setVertexBuffer(...what: Parameters<Pass['setVertexBuffer']>) { super.setVertexBuffer(...what) } override setIndexBuffer(...what: Parameters<Pass['setIndexBuffer']>) { super.setIndexBuffer(...what) } }
Object.assign(globalThis, { GPURenderPassEncoder: Pass, GPURenderBundleEncoder: Bundle, GPUCommandEncoder: Encoder })

function createDevice(shares: boolean) {
  const told: string[] = [], seen: string[] = []
  const made: Buffer[] = []
  const device = {
    createBuffer(wanted: { size: number; usage: number }) { const buffer = new Buffer(wanted); made.push(buffer); return buffer },
    createBindGroup({ entries }: { entries: { binding: number; resource: any }[] }) {
      let wrong = ''
      const views = entries.map(({ resource }) => {
        const what = resource, buffer = real(what.buffer), at = whole(what.offset ?? 0), size = what.size === undefined ? Math.max(0, buffer.size - at) : whole(what.size)
        if (at + size > buffer.size || !size || at % 256) wrong = `bound ${size} bytes at ${at} of ${buffer.size}`
        return { buffer, at, size }
      })
      if (wrong) told.push(wrong)
      return { views, wrong }
    },
    queue: {
      writeBuffer(buffer: unknown, offset: number, data: ArrayBuffer | ArrayBufferView, from = 0, size?: number) {
        if (!ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer)) throw new TypeError('no data')
        const one = real(buffer), at = whole(offset), first = whole(from), count = size === undefined ? undefined : whole(size)
        const unit = ArrayBuffer.isView(data) && !(data instanceof DataView) ? (data as Uint8Array).BYTES_PER_ELEMENT : 1, all = data.byteLength / unit, wanted = count ?? all - first
        if (wanted < 0 || first + wanted > all || wanted * unit % 4) throw new DOMException('the data', 'OperationError')
        const bytes = wanted * unit, start = (ArrayBuffer.isView(data) ? data.byteOffset : 0) + first * unit
        if (one.gone) told.push('written after its end')
        else if (at % 4 || at + bytes > one.size) told.push(`${bytes} bytes written at ${at} of ${one.size}`)
        else one.bytes.set(new Uint8Array(ArrayBuffer.isView(data) ? data.buffer : data, start, bytes), at)
      },
      submit(list: Encoder[]) {
        for (const { wrong, used, work } of list) if (wrong) told.push('sent what is wrong')
          else if ([...used].some(buffer => buffer.gone)) told.push('sent after its end')
          else for (const step of work) step(seen)
      },
    },
  }
  if (shares) shareBuffers({ backend: { device } } as unknown as WebGPURenderer)
  return { device, told, seen, /** What the browser gave out. */ made }
}
type Device = ReturnType<typeof createDevice>['device']
/** A picture with these things in it. */
function show(device: Device, told: string[], set: (pass: Pass) => void, kind = Pass) {
  const encoder = new Encoder(told), pass = new kind(encoder)
  set(pass)
  pass.draw()
  device.queue.submit([encoder.finish()])
}
/** Two devices, the second of which shares. `step` does the same with both and compares. */
function pair() {
  const devices = [createDevice(false), createDevice(true)] as const
  const step = (what: (device: Device, told: string[], i: number) => unknown, name = ''): { threw: string; errors: number; seen: string[] } => {
    const [own, shared] = devices.map((one, i) => {
      const errors = one.told.length, pictures = one.seen.length
      let threw = ''
      try { what(one.device, one.told, i) } catch (error) { threw = (error as Error).name }
      return { threw, errors: one.told.length - errors, seen: one.seen.slice(pictures) }
    }) as [ReturnType<typeof step>, ReturnType<typeof step>]
    // Node takes minutes to draw the difference of two long lines.
    const [was, is] = [own, shared].map(one => `${one.threw || 'done'}, ${one.errors} errors, ${one.seen.join(' | ').slice(0, 200)}`)
    assert.ok(JSON.stringify(shared) === JSON.stringify(own), `${name} alone: ${was}. Shared: ${is}`)
    return own
  }
  /** The same buffer on both. */
  const make = (size: number, usage: number) => { const made = devices.map(one => one.device.createBuffer({ size, usage })) as [Buffer, Buffer]; return made }
  const read = (buffer: [Buffer, Buffer]) => step((device, told, i) => show(device, told, pass => pass.setVertexBuffer(0, buffer[i as 0 | 1])))
  return { devices, step, make, read }
}
type Pair = [Buffer, Buffer]
const of = (buffer: Pair, i: number) => buffer[i as 0 | 1], filled = (n: number, value: number) => new Uint8Array(n).fill(value)

test('Whoever ends a buffer twice ends it once, and the next two owners do not share one', () => {
  const { step, make, read } = pair(), old = make(240, CORNERS)
  step((_, __, i) => { of(old, i).destroy(); of(old, i).destroy() })
  const one = make(240, CORNERS), two = make(240, CORNERS)
  step((device, _, i) => { device.queue.writeBuffer(of(one, i), 0, filled(240, 1)); device.queue.writeBuffer(of(two, i), 0, filled(240, 2)) })
  assert.ok(read(one).seen[0]!.endsWith('0101'))
  assert.ok(read(two).seen[0]!.endsWith('0202'))
})

test('A buffer that is gone can do nothing to a later one, and an error is told each time', () => {
  const { step, make, read } = pair(), kinds = [CORNERS, NUMBERS, LIST], beside = kinds.map(kind => make(512, kind)), [old, group, index] = kinds.map(kind => make(512, kind)) as [Pair, Pair, Pair]
  step((_, __, i) => { for (const buffer of [old, group, index]) of(buffer, i).destroy() })
  const later = kinds.map(kind => make(512, kind)), all = [...beside, ...later]
  step((device, _, i) => { for (const [k, buffer] of all.entries()) device.queue.writeBuffer(of(buffer, i), 0, filled(512, k + 1)) })
  const refused = (what: Parameters<typeof step>[0], name: string) => { const { errors, seen } = step(what, name); assert.ok(errors > 0, name); assert.deepEqual(seen, [], name) }
  refused((device, _, i) => device.queue.writeBuffer(of(old, i), 0, filled(512, 9)), 'written')
  refused((device, told, i) => show(device, told, pass => pass.setVertexBuffer(0, of(old, i))), 'corners')
  refused((device, told, i) => show(device, told, pass => pass.setIndexBuffer(of(index, i), 'uint16')), 'index')
  refused((device, told, i) => { const bound = device.createBindGroup({ entries: [{ binding: 0, resource: { buffer: of(group, i) } }] }); show(device, told, pass => pass.setBindGroup(0, bound)) }, 'bound')
  step((_, __, i) => of(old, i).destroy())
  for (const [k, buffer] of all.entries()) assert.ok(read(buffer).seen[0]!.endsWith(`0${k + 1}0${k + 1}`), `${k} is as it was`)
})

test('Commands and bindings from before the end of a buffer never read a later one', () => {
  for (const alone of [false, true]) {
    const { device, told, seen, made } = createDevice(true), old = [CORNERS, LIST, NUMBERS].map(usage => { if (!alone) device.createBuffer({ size: 4, usage }); return device.createBuffer({ size: 4, usage }) }) as [Buffer, Buffer, Buffer]
    for (const buffer of old) device.queue.writeBuffer(buffer, 0, filled(4, 1))
    const group = device.createBindGroup({ entries: [{ binding: 0, resource: { buffer: old[2] } }] })
    const commands = [Pass, Bundle].map(kind => { const encoder = new Encoder(told), pass = new kind(encoder); pass.setVertexBuffer(0, old[0]); pass.setIndexBuffer(old[1], 'uint16'); pass.setBindGroup(0, group); pass.draw(); return encoder.finish() })
    for (const buffer of old) buffer.destroy()
    for (const { usage } of made.slice(1, 4)) device.queue.writeBuffer(device.createBuffer({ size: 4, usage }), 0, filled(4, 2))
    device.queue.submit(commands)
    show(device, told, pass => pass.setBindGroup(0, group))
    // Its own numbers are still there as long as others live beside it. After that the browser refuses.
    assert.deepEqual(seen, alone ? [] : [...Array(2).fill(['corners 0: 4 01010101', 'index: 4 01010101', 'group 0: 4 01010101']).flat(), 'group 0: 4 01010101'])
    assert.equal(told.length, alone ? 3 : 0)
  }
})

test('A large buffer goes with its last part, and the next one gets a new one', () => {
  const { device, made, told } = createDevice(true), size = 1 << 18, parts = Array.from({ length: 6 }, () => device.createBuffer({ size, usage: CORNERS })), [, first, second] = made as [Buffer, Buffer, Buffer]
  assert.equal(made.length, 3, 'four in the first, two in the second')
  for (const part of parts.slice(0, 3)) { part.destroy(); part.destroy() }
  assert.ok(!first.gone, 'the fourth one still needs it')
  parts[3]!.destroy()
  assert.ok(first.gone && !second.gone)
  for (const part of parts.slice(4)) part.destroy()
  assert.ok(second.gone, 'also while it has room')
  device.queue.writeBuffer(device.createBuffer({ size, usage: CORNERS }), 0, filled(8, 1))
  assert.equal(made.length, 4)
  assert.deepEqual(told, [])
})

test('A size that the browser refuses reaches it and moves nobody', () => {
  const { step, make, read, devices } = pair(), one = make(256, CORNERS)
  for (const size of [-256, NaN, Infinity, -Infinity, 2 ** 53, undefined]) assert.equal(step(device => device.createBuffer({ size: size as number, usage: CORNERS }), `${size}`).threw, 'TypeError')
  for (const size of [0, -0.5, 255.5, '256']) for (const { device } of devices) assert.ok(device.createBuffer({ size: size as number, usage: CORNERS }) instanceof Buffer, `${size} stays on its own`)
  const two = make(256, CORNERS)
  step((device, _, i) => { device.queue.writeBuffer(of(one, i), 0, filled(256, 1)); device.queue.writeBuffer(of(two, i), 0, filled(256, 2)) })
  assert.ok(read(one).seen[0]!.endsWith('0101'))
  assert.ok(read(two).seen[0]!.endsWith('0202'))
})

const numbers = Uint8Array.from({ length: 64 }, (_, i) => i + 1)
const kinds: [string, ArrayBuffer | ArrayBufferView][] = [
  ['bytes', numbers], ['bytes from the middle', numbers.subarray(4, 48)], ['halves', new Uint16Array(numbers.buffer, 8, 20)], ['signed halves', new Int16Array(numbers.buffer, 2, 12)], ['floats', new Float32Array(numbers.buffer, 4, 12)],
  ['whole numbers', new Uint32Array(numbers.buffer)], ['long numbers', new BigUint64Array(numbers.buffer, 8, 6)], ['a plain buffer', numbers.buffer], ['a view', new DataView(numbers.buffer, 12, 40)],
]
for (const [name, data] of kinds) test(`Writing takes ${name} from where and as long as the browser does`, () => {
  const { step, make, read } = pair()
  let written = 0, refused = 0, threw = 0
  for (const room of [16, 40, 64]) {
    const target = make(room, CORNERS), beside = make(room, CORNERS)
    for (const at of [0, 4, 4.9, 8, 256, -0.5, -4, NaN, Infinity]) for (const from of [undefined, 0, 0.5, 1, 2, 2.9, 4, 100, -1, 2 ** 53]) for (const size of [undefined, 0, 1, 2, 2.5, 4, 8, 12, 40, null, Infinity]) {
      const told = step((device, _, i) => device.queue.writeBuffer(of(target, i), at, data, from, size as number), `${room} bytes: at ${at}, from ${from}, ${size}`)
      if (told.threw) threw++; else if (told.errors) refused++; else written++
      step((device, _, i) => device.queue.writeBuffer(of(target, i), at, data as ArrayBuffer), 'the short form')
    }
    read(target)
    assert.match(read(beside).seen[0]!, / 0+$/, 'the neighbour')
  }
  assert.ok(written && refused && threw, `${written} written, ${refused} refused, ${threw} thrown`)
})

test('Half a number of the data is none, and only a real typed array has a unit', () => {
  const { step, make, read } = pair(), one = make(256, CORNERS), next = make(256, CORNERS)
  assert.equal(step((device, _, i) => device.queue.writeBuffer(of(one, i), 252, new Float64Array([-1]), 0.5)).errors, 1)
  const view = Object.assign(new DataView(new ArrayBuffer(8)), { BYTES_PER_ELEMENT: 0.25 })
  assert.equal(step((device, _, i) => device.queue.writeBuffer(of(one, i), 252, view, 0, 8)).errors, 1)
  assert.equal(step((device, _, i) => device.queue.writeBuffer(of(one, i), 252, { byteLength: 4, BYTES_PER_ELEMENT: 1 } as any)).threw, 'TypeError')
  for (const buffer of [one, next]) assert.match(read(buffer).seen[0]!, / 0+$/)
})

test('One byte or one number too much is refused and leaves the neighbours alone', () => {
  const { step, make, read } = pair(), before = make(240, CORNERS), one = make(240, CORNERS), after = make(240, CORNERS), told = (what: Parameters<typeof step>[0]) => { const { errors, threw } = step(what); return errors + (threw ? 1 : 0) }
  assert.equal(told((device, _, i) => device.queue.writeBuffer(of(one, i), 0, filled(240, 3))), 0)
  assert.equal(told((device, _, i) => device.queue.writeBuffer(of(one, i), 0, filled(244, 4))), 1)
  assert.equal(told((device, _, i) => device.queue.writeBuffer(of(one, i), 236, filled(8, 4))), 1)
  assert.equal(told((device, _, i) => device.queue.writeBuffer(of(one, i), 240, filled(4, 4))), 1)
  for (const buffer of [before, after]) assert.match(read(buffer).seen[0]!, / 0+$/)
  assert.match(read(one).seen[0]!, /: 240 (03)+$/)
  for (const [offset, size, good] of [[0, 240, true], [0, 241, false], [4, 236, true], [4, 237, false], [4, undefined, true], [240, undefined, true], [244, undefined, false], [4.5, 236.5, true], [NaN, 4, false], [0, -1, false]] as const) {
    assert.equal(told((device, list, i) => show(device, list, pass => pass.setVertexBuffer(0, of(one, i), offset, size))) === 0, good, `corners ${offset} ${size}`)
    assert.equal(told((device, list, i) => show(device, list, pass => pass.setIndexBuffer(of(one, i), 'uint16', offset, size))) === 0, good, `index ${offset} ${size}`)
    assert.equal(told((device, list, i) => show(device, list, pass => pass.setVertexBuffer(0, of(one, i), offset, size), Bundle)) === 0, good, `bundle ${offset} ${size}`)
  }
})

test('A binding begins and ends where it is asked to', () => {
  const { step, make } = pair(), one = make(1000, NUMBERS), beside = make(1000, NUMBERS)
  step((device, _, i) => { device.queue.writeBuffer(of(one, i), 0, Uint8Array.from({ length: 1000 }, (_, k) => k % 251)); device.queue.writeBuffer(of(beside, i), 0, filled(1000, 255)) })
  const bind = (more: object) => step((device, told, i) => { const group = device.createBindGroup({ entries: [{ binding: 3, resource: { buffer: of(one, i), ...more } }] }); show(device, told, pass => pass.setBindGroup(1, group)) }, JSON.stringify(more))
  assert.match(bind({}).seen[0]!, /^group 1: 1000 000102/)
  assert.match(bind({ offset: 256 }).seen[0]!, /^group 1: 744 0506/)
  assert.match(bind({ offset: 512, size: 16 }).seen[0]!, /^group 1: 16 0a0b.{28}$/)
  assert.match(bind({ size: 4 }).seen[0]!, /^group 1: 4 00010203$/)
  for (const wrong of [{ size: 1001 }, { offset: 768, size: 233 }, { offset: 1024 }, { offset: 1024, size: 4 }, { offset: 100 }, { size: 0 }, { size: null }]) assert.ok(bind(wrong).errors > 0, JSON.stringify(wrong))
  for (const wrong of [{ offset: -256 }, { size: -4 }, { offset: Infinity }, { size: NaN }]) assert.equal(bind(wrong).threw, 'TypeError')
  assert.match(bind({ offset: 256.9, size: 4.9 }).seen[0]!, /^group 1: 4 05060708$/)
})

test('What was asked for stays as it was, so the same list can be used again', () => {
  const { devices: [, { device }] } = pair(), buffer = device.createBuffer({ size: 64, usage: NUMBERS }), resource = { buffer }, wanted = { label: 'numbers', entries: [{ binding: 0, resource }] }
  device.createBindGroup(wanted)
  assert.ok(wanted.entries[0]!.resource === resource && resource.buffer === buffer && Object.keys(resource).length === 1)
})

test('What three.js copies is never shared, and a copy of a part is refused', () => {
  const { device, told } = createDevice(true), copy = (from: unknown, to: unknown) => { const encoder = new Encoder(told); encoder.copyBufferToBuffer(from, 0, to, 0, 64); device.queue.submit([encoder.finish()]) }
  // Storage that somebody reads back, the times of the card, and what the page reads them from.
  const [storage, times, page] = [STORAGE | VERTEX | COPY_FROM | COPY_TO, RESOLVE | COPY_FROM, COPY_TO | READ].map(usage => device.createBuffer({ size: 64, usage }))
  for (const buffer of [storage, times]) { assert.ok(buffer instanceof Buffer); copy(buffer, page) }
  assert.deepEqual(told, [])
  const [one, two] = [device.createBuffer({ size: 64, usage: CORNERS }), device.createBuffer({ size: 64, usage: CORNERS })]
  for (const [from, to] of [[one, two], [one, page], [storage, one]]) assert.throws(() => copy(from, to), TypeError)
  copy(storage, storage)
  assert.equal(told.length, 2, 'the browser copies nothing within one buffer')
})

test('Large ones, and those for a use that is never shared, stay on their own', () => {
  const { device } = createDevice(true)
  for (const wanted of [{ size: 1 << 19, usage: NUMBERS }, { size: 64, usage: STORAGE | COPY_TO | INDIRECT }, { size: 64, usage: UNIFORM }]) assert.ok(device.createBuffer(wanted) instanceof Buffer)
  for (const usage of [NUMBERS, CORNERS, LIST]) assert.ok(!(device.createBuffer({ size: 64, usage }) instanceof Buffer))
})

test('Thousands of calls in any order end the same with and without sharing', () => {
  for (const seed of [1, 2, 3, 4]) {
    const random = createRandom(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!, { step, make, devices } = pair(), all: Pair[] = []
    const some = () => Math.floor(random() * 90) * 4
    let errors = 0, pictures = 0
    for (let k = 0; k < 4000; k++) {
      const what = random(), one = all.length && pick(all)
      if (!one || what < 0.12) { all.push(make(pick([4, 16, 240, 256, 260, 512, 1000]), CORNERS | INDEX | UNIFORM)); if (all.length > 60) all.shift(); continue }
      const at = random() < 0.5 ? 0 : some() + pick([0, 0, 0, 0.7]), size = random() < 0.5 ? undefined : some() + pick([0, 0, 0, 0, 0, 0, 0, 0.5, 1]), start = pick([undefined, 0, 256, 512]), data = filled(some() + 4, k % 256)
      const told = what < 0.22 ? step((_, __, i) => of(one, i).destroy())
        : what < 0.6 ? step((device, _, i) => device.queue.writeBuffer(of(one, i), at, data, 0, size))
        : what < 0.7 ? step((device, told, i) => show(device, told, pass => { pass.setVertexBuffer(0, of(one, i), at, size); pass.setIndexBuffer(of(one, i), 'uint32', at) }))
        : step((device, told, i) => { const group = device.createBindGroup({ entries: [{ binding: 0, resource: { buffer: of(one, i), offset: start, size } }] }); show(device, told, pass => pass.setBindGroup(0, group)) })
      errors += told.errors
      pictures += told.seen.length
    }
    assert.ok(errors > 200 && pictures > 200, `${errors} errors, ${pictures} pictures`)
    assert.ok(devices[1].made.length < 10, `${devices[1].made.length} buffers`)
  }
})
