// Many small buffers of WebGPU in a few large ones. Direct3D 12 gives every buffer at least 64 kB, and three.js makes some two thousand,
// most of them far smaller: the numbers of one object, or one kind of number for the corners of one part.
import type { WebGPURenderer } from 'three/webgpu'

/** Bytes of a large buffer, the most that a part of it may take, and the steps in which parts begin. Numbers for shaders have to begin at such a step. */
const LARGE = 1 << 20, MOST = 1 << 18, STEP = 256
/** An offset that no large buffer has. What does not fit into its part goes there, so the browser refuses it and says so. */
const OUTSIDE = LARGE + STEP
// The flags of WebGPU, which only exist where the browser has it.
const COPY_FROM = 0x4, COPY_TO = 0x8, INDEX = 0x10, VERTEX = 0x20, UNIFORM = 0x40
/** What three.js copies or reads back, times and storage, has other uses as well and stays on its own. The browser copies nothing within one buffer. */
const SHARED = COPY_FROM | COPY_TO | INDEX | VERTEX | UNIFORM

interface GPUBufferLike { destroy(): void }
interface Wanted { size: number; usage: number; label?: string; mappedAtCreation?: boolean }
/** `parts` still have an owner. */
interface Large { buffer: GPUBufferLike; used: number; parts: number }

/** A part of a large buffer. three.js takes it for a buffer of its own, as large as it asked for. No place has a second owner, so commands from before the end of a part never read what belongs to somebody else. */
class Part {
  whole: GPUBufferLike
  offset: number
  readonly size: number
  private large: Large | null
  /** A real buffer that is already destroyed. */
  private readonly dead: GPUBufferLike
  constructor(large: Large, size: number, dead: GPUBufferLike) {
    this.whole = large.buffer; this.offset = large.used; this.size = size; this.large = large; this.dead = dead
    large.used += Math.ceil(size / STEP) * STEP
    large.parts++
  }
  /** Whoever still holds this part gets what the browser says about a destroyed buffer. */
  destroy(): void {
    const { large } = this
    if (!large) return
    this.large = null
    this.whole = this.dead
    this.offset = 0
    // The last one takes the large buffer along. It counts as full, so nobody gets a part of it any more.
    if (!--large.parts) { large.used = LARGE; large.buffer.destroy() }
  }
  /** Where `size` bytes from `offset` on lie in the large buffer, and how many they are. The browser cuts numbers to whole ones first. Those that it refuses stay as they are. */
  cut(offset: number, size?: number): [offset: number, size: number] {
    const from = Math.trunc(offset), bytes = size === undefined ? Math.max(0, this.size - from) : Math.trunc(size)
    return [from >= 0 && Number.isSafeInteger(from) ? from + bytes <= this.size ? this.offset + from : OUTSIDE : offset, bytes]
  }
}

let taught = false
/** The passes learn once per page what a part is. Any other call refuses it, as it is no buffer of the browser. */
function teach(): void {
  if (taught) return
  taught = true
  for (const { prototype } of [(globalThis as any).GPURenderPassEncoder, (globalThis as any).GPURenderBundleEncoder]) {
    const { setVertexBuffer, setIndexBuffer } = prototype
    prototype.setVertexBuffer = function (slot: number, buffer: unknown, offset = 0, size?: number) {
      if (buffer instanceof Part) { const [at, bytes] = buffer.cut(offset, size); setVertexBuffer.call(this, slot, buffer.whole, at, bytes) }
      else setVertexBuffer.call(this, slot, buffer, offset, size)
    }
    prototype.setIndexBuffer = function (buffer: unknown, format: string, offset = 0, size?: number) {
      if (buffer instanceof Part) { const [at, bytes] = buffer.cut(offset, size); setIndexBuffer.call(this, buffer.whole, format, at, bytes) }
      else setIndexBuffer.call(this, buffer, format, offset, size)
    }
  }
}

/** Gives a renderer parts of large buffers wherever it asks for a small one. */
export function shareBuffers(renderer: WebGPURenderer): void {
  const { device } = renderer.backend as any
  if (!device) return
  teach()
  const { queue } = device, make = device.createBuffer.bind(device), bind = device.createBindGroup.bind(device), write = queue.writeBuffer.bind(queue)
  /** By kind of use, the large buffer that still has room. */
  const open = new Map<number, Large>(), dead = make({ label: 'Destroyed', size: MOST, usage: SHARED })
  dead.destroy()
  device.createBuffer = (wanted: Wanted) => {
    const { size, usage } = wanted
    if (!Number.isSafeInteger(size) || size <= 0 || size > MOST || wanted.mappedAtCreation || usage & ~SHARED || !(usage & COPY_TO)) return make(wanted)
    let large = open.get(usage)
    if (!large || large.used + size > LARGE) open.set(usage, large = { buffer: make({ label: 'Shared', size: LARGE, usage }), used: 0, parts: 0 })
    return new Part(large, size, dead)
  }
  queue.writeBuffer = (buffer: unknown, offset: number, data: ArrayBuffer | ArrayBufferView, from = 0, size?: number) => {
    if (!(buffer instanceof Part)) return write(buffer, offset, data, from, size)
    // Both count the numbers of a typed array, and the bytes of anything else.
    const unit = ArrayBuffer.isView(data) && !(data instanceof DataView) ? (data as Uint8Array).BYTES_PER_ELEMENT : 1
    const count = size === undefined ? data.byteLength / unit - Math.trunc(from) : Math.trunc(size)
    write(buffer.whole, buffer.cut(offset, count * unit)[0], data, from, size)
  }
  device.createBindGroup = (wanted: { entries: { binding: number; resource: any }[] }) => bind({
    ...wanted, entries: wanted.entries.map(entry => {
      const { buffer, offset = 0, size } = entry.resource
      if (!(buffer instanceof Part)) return entry
      const [at, bytes] = buffer.cut(offset, size)
      return { binding: entry.binding, resource: { buffer: buffer.whole, offset: at, size: bytes } }
    }),
  })
}
