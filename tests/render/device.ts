// A page with WebGPU for tests, on the device of `tools/shaders`, which draws nothing. It notes every question about time and answers with `card.time`.
// @ts-expect-error It has no types.
import { createDevice } from '../../tools/shaders/device.mjs'
import type { BufferGeometry } from 'three/webgpu'

const nothing = () => {}
export const card = { /** Milliseconds for a picture. */ time: 5, /** Lists for times that were made, passes that were timed, and readings, each of which starts a shader of the browser. */ lists: 0, passes: 0, readings: 0 }
const { gpu, context, Pass, Encoder } = createDevice() as any
const canvas = Object.assign(new EventTarget(), {
  setAttribute: nothing, width: 64, height: 64, style: {} as Record<string, string>, picture: null as object | null,
  getContext(kind: string) { return kind === 'webgpu' ? this.picture ??= context(this) : null },
})
const { requestAdapter: ask } = gpu
gpu.requestAdapter = async () => {
  const adapter = await ask(), { requestDevice } = adapter
  adapter.requestDevice = async () => {
    const device = await requestDevice(), { createQuerySet, createBuffer } = device
    device.createQuerySet = (what: object) => { card.lists++; return createQuerySet(what) }
    // The times of a pass lie `card.time` apart.
    device.createBuffer = (what: any) => {
      const buffer = createBuffer(what)
      if (what.label === 'buffer_gpu_timer_result') Object.assign(buffer, {
        mapAsync: async () => {}, unmap: nothing, getMappedRange: (_: number, bytes: number) => BigUint64Array.from({ length: bytes / 8 }, (_, i) => BigInt(i % 2 ? Math.round(card.time * 1e6) : 0)).buffer,
      })
      return buffer
    }
    return device
  }
  return adapter
}
const { beginRenderPass, resolveQuerySet } = Encoder.prototype
Encoder.prototype.beginRenderPass = function (what: any) { if (what.timestampWrites) card.passes++; return beginRenderPass.call(this, what) }
Encoder.prototype.resolveQuerySet = function (...what: unknown[]) { card.readings++; return resolveQuerySet.apply(this, what) }

Object.defineProperty(globalThis, 'navigator', { value: { gpu, userAgent: 'node', platform: 'node', hardwareConcurrency: 4 }, configurable: true })
Object.assign(globalThis, {
  self: globalThis, window: globalThis, innerWidth: 64, innerHeight: 64, devicePixelRatio: 1, addEventListener: nothing, removeEventListener: nothing,
  requestAnimationFrame: (then: FrameRequestCallback) => setTimeout(() => then(performance.now()), 1).unref(), cancelAnimationFrame: nothing,
  document: { createElement: () => ({ getContext: () => null }), createElementNS: () => canvas, addEventListener: nothing, removeEventListener: nothing },
  ProgressEvent: class { constructor(_: string, what: object) { Object.assign(this, what) } },
  GPUShaderStage: { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 }, GPUMapMode: { READ: 1, WRITE: 2 }, GPUColorWrite: { ALL: 15 },
  GPUBufferUsage: { MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128, INDIRECT: 256, QUERY_RESOLVE: 512 },
  GPUTextureUsage: { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 },
  GPURenderPassEncoder: Pass, GPUComputePassEncoder: Pass, GPUCommandEncoder: Encoder, GPURenderBundleEncoder: class {}, GPUDevice: class {}, GPUTexture: class {}, GPUCanvasContext: class {},
})
const { BoxGeometry, Mesh, MeshBasicNodeMaterial } = await import('three/webgpu'), { createEngine } = await import('../../src/render/engine.ts')

/** The real engine with one box, ready for its first picture. */
export async function open(quality: 'auto' | 'medium') {
  const load = async () => new ArrayBuffer(0), engine = await createEngine(canvas as unknown as HTMLCanvasElement, { load, map: load, quality })
  engine.still.add(new Mesh(new BoxGeometry() as BufferGeometry, new MeshBasicNodeMaterial()))
  await engine.compile()
  await engine.settled()
  return engine
}
