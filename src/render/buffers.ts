// Many small buffers of WebGPU in a few large ones. Direct3D 12 gives every buffer at least 64 kB, and three.js makes some two thousand,
// most of them far smaller: the numbers of one object, or one kind of number for the corners of one part.
import type { WebGPURenderer } from 'three/webgpu'

/** Bytes of a large buffer, the most that a part of it may take, and the steps in which parts begin. Numbers for shaders have to begin at such a step. */
const LARGE = 1 << 20, MOST = 1 << 18, STEP = 256
// The flags of WebGPU, which only exist where the browser has it.
const COPY_FROM = 0x4, COPY_TO = 0x8, INDEX = 0x10, VERTEX = 0x20, UNIFORM = 0x40, STORAGE = 0x80
const SHARED = COPY_FROM | COPY_TO | INDEX | VERTEX | UNIFORM | STORAGE

interface Large { buffer: GPUBufferLike; used: number }
interface GPUBufferLike { destroy(): void }
interface Wanted { size: number; usage: number; label?: string; mappedAtCreation?: boolean }

/** A part of a large buffer. three.js takes it for a buffer of its own. */
class Part {
  readonly whole: GPUBufferLike
  readonly offset: number
  readonly size: number
  private readonly free: Part[]
  constructor(whole: GPUBufferLike, offset: number, size: number, free: Part[]) { this.whole = whole; this.offset = offset; this.size = size; this.free = free }
  destroy(): void { this.free.push(this) }
}

let taught = false
/** The passes learn once per page what a part is. */
function teach(): void {
  if (taught) return
  taught = true
  const pass = (globalThis as any).GPURenderPassEncoder.prototype, { setVertexBuffer, setIndexBuffer } = pass
  pass.setVertexBuffer = function (slot: number, buffer: unknown, offset = 0, size?: number) {
    if (buffer instanceof Part) setVertexBuffer.call(this, slot, buffer.whole, buffer.offset + offset, size ?? buffer.size - offset)
    else setVertexBuffer.call(this, slot, buffer, offset, size)
  }
  pass.setIndexBuffer = function (buffer: unknown, format: string, offset = 0, size?: number) {
    if (buffer instanceof Part) setIndexBuffer.call(this, buffer.whole, format, buffer.offset + offset, size ?? buffer.size - offset)
    else setIndexBuffer.call(this, buffer, format, offset, size)
  }
}

/** Gives a renderer parts of large buffers wherever it asks for a small one. */
export function shareBuffers(renderer: WebGPURenderer): void {
  const { device } = renderer.backend as any
  if (!device) return
  teach()
  const { queue } = device, make = device.createBuffer.bind(device), bind = device.createBindGroup.bind(device), write = queue.writeBuffer.bind(queue)
  /** By kind of use, the large buffer that still has room. By size as well, the parts that nobody uses any more. */
  const open = new Map<number, Large>(), free = new Map<string, Part[]>()
  device.createBuffer = (wanted: Wanted) => {
    const { usage, mappedAtCreation } = wanted, size = Math.ceil(wanted.size / STEP) * STEP
    if (size > MOST || mappedAtCreation || usage & ~SHARED || !(usage & COPY_TO)) return make(wanted)
    const key = `${usage} ${size}`
    let unused = free.get(key)
    if (!unused) free.set(key, unused = [])
    const again = unused.pop()
    if (again) {
      // A new buffer is always empty.
      write(again.whole, again.offset, new Uint8Array(size))
      return again
    }
    let large = open.get(usage)
    if (!large || large.used + size > LARGE) open.set(usage, large = { buffer: make({ label: 'Shared', size: LARGE, usage }), used: 0 })
    const part = new Part(large.buffer, large.used, size, unused)
    large.used += size
    return part
  }
  queue.writeBuffer = (buffer: unknown, offset: number, ...rest: unknown[]) => buffer instanceof Part ? write(buffer.whole, buffer.offset + offset, ...rest) : write(buffer, offset, ...rest)
  device.createBindGroup = (wanted: { entries: { binding: number; resource: any }[] }) => {
    for (const entry of wanted.entries) {
      const part = entry.resource?.buffer
      if (part instanceof Part) entry.resource = { buffer: part.whole, offset: part.offset, size: part.size }
    }
    return bind(wanted)
  }
}
