// A page with WebGPU for tests, on the device of `tools/shaders`, which draws nothing. It notes every question about time, and when somebody asks whether it is done.
// @ts-expect-error It has no types.
import { createDevice } from '../../tools/shaders/device.mjs'
import type { TestContext } from 'node:test'
import type { BufferGeometry } from 'three/webgpu'
import { during } from './clock.ts'

const nothing = () => {}
export const card = {
  /** Lists for times that were made, passes of both kinds that were timed, and readings, each of which starts a shader of the browser. */
  lists: 0, passes: 0, readings: 0,
  /** How often somebody asked whether the card is done, how many of these wait for the answer, and the most that ever did. */
  questions: 0, open: 0, most: 0,
  /** Comes when the card is done. */
  answer: (): Promise<void> => Promise.resolve(),
}
const { gpu, context, Pass, Encoder } = createDevice() as any
const sheet = () => Object.assign(new EventTarget(), {
  setAttribute: nothing, width: 64, height: 64, style: {} as Record<string, string>, picture: null as object | null,
  getContext(kind: string) { return kind === 'webgpu' ? this.picture ??= context(this) : null },
})
const { requestAdapter: ask } = gpu
gpu.requestAdapter = async () => {
  const adapter = await ask(), { requestDevice } = adapter
  adapter.requestDevice = async () => {
    const device = await requestDevice(), { createQuerySet, queue } = device
    device.createQuerySet = (what: object) => { card.lists++; return createQuerySet(what) }
    queue.onSubmittedWorkDone = () => {
      card.questions++
      const answer = card.answer()
      card.most = Math.max(card.most, ++card.open)
      return answer.finally(() => { card.open-- })
    }
    return device
  }
  return adapter
}
const { resolveQuerySet } = Encoder.prototype
for (const kind of ['beginRenderPass', 'beginComputePass']) {
  const begin = Encoder.prototype[kind]
  Encoder.prototype[kind] = function (what: any) { if (what?.timestampWrites) card.passes++; return begin.call(this, what) }
}
Encoder.prototype.resolveQuerySet = function (...what: unknown[]) { card.readings++; return resolveQuerySet.apply(this, what) }

Object.defineProperty(globalThis, 'navigator', { value: { gpu, userAgent: 'node', platform: 'node', hardwareConcurrency: 4 }, configurable: true })
Object.assign(globalThis, {
  self: globalThis, window: globalThis, innerWidth: 64, innerHeight: 64, devicePixelRatio: 1, addEventListener: nothing, removeEventListener: nothing,
  document: { createElement: () => ({ getContext: () => null }), createElementNS: sheet, addEventListener: nothing, removeEventListener: nothing },
  ProgressEvent: class { constructor(_: string, what: object) { Object.assign(this, what) } },
  GPUShaderStage: { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 }, GPUMapMode: { READ: 1, WRITE: 2 }, GPUColorWrite: { ALL: 15 },
  GPUBufferUsage: { MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128, INDIRECT: 256, QUERY_RESOLVE: 512 },
  GPUTextureUsage: { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 },
  GPURenderPassEncoder: Pass, GPUComputePassEncoder: Pass, GPUCommandEncoder: Encoder, GPURenderBundleEncoder: class {}, GPUDevice: class {}, GPUTexture: class {}, GPUCanvasContext: class {},
})
const { BoxGeometry, Mesh, MeshBasicNodeMaterial } = await import('three/webgpu'), { createEngine } = await import('../../src/render/engine.ts')

/** The real engine with one box, ready for its first picture. It ends with the test, however that ends. */
export const open = (t: TestContext, quality: 'auto' | 'medium') => during(begin(t, quality))
async function begin(t: TestContext, quality: 'auto' | 'medium') {
  const load = async () => new ArrayBuffer(0), engine = await createEngine(sheet() as unknown as HTMLCanvasElement, { load, map: load, quality })
  t.after(() => engine.dispose())
  engine.still.add(new Mesh(new BoxGeometry() as BufferGeometry, new MeshBasicNodeMaterial()))
  await engine.compile()
  await engine.settled()
  return engine
}
