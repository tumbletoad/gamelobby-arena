// A start of the real engine on the card of `card.ts`, for the tests of it.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { BufferGeometry } from 'three/webgpu'
import { createCard } from './card.ts'

const nothing = () => {}
Object.assign(globalThis, {
  self: globalThis, window: globalThis, innerWidth: 64, innerHeight: 64, devicePixelRatio: 1, addEventListener: nothing, removeEventListener: nothing,
  // three.js asks for ticks forever, which must not keep the test alive.
  requestAnimationFrame: (then: FrameRequestCallback) => setTimeout(() => then(performance.now()), 1).unref(),
  cancelAnimationFrame: nothing,
  document: { createElementNS: () => createCard().canvas, addEventListener: nothing, removeEventListener: nothing },
  ProgressEvent: class { constructor(_: string, what: object) { Object.assign(this, what) } },
})
const MARK = 40000
const { BoxGeometry, Mesh, MeshBasicNodeMaterial } = await import('three/webgpu'), { float, vec3 } = await import('three/tsl')
const { createEngine } = await import('../../src/render/engine.ts')

export const THINGS = 30, pause = (ms: number) => new Promise(done => setTimeout(done, ms))
/** The context is lost and back again before any timer runs. The engine has only heard of it. */
export async function blink(card: ReturnType<typeof createCard>) {
  card.lose()
  for (let i = 0; i < 50; i++) await null
  card.restore()
}
/** On a busy computer a fixed time can be too short. */
export const soon = async (there: () => boolean) => { for (let i = 0; i < 2000 && !there(); i++) await pause(1) }
/** The real engine with a world of thirty things, each with a program of its own, on a card that does nothing by itself. */
export async function start(t: TestContext, card = createCard(), early = 0, quality: 'low' | 'auto' = 'low', things = THINGS, shapes = (): BufferGeometry[] => [new BoxGeometry()], onlost = () => {}) {
  // three.js and the engine tell their troubles to the console.
  const told: string[] = []
  for (const kind of ['error', 'warn'] as const) t.mock.method(console, kind, (...what: unknown[]) => { if (kind === 'error') told.push(what.join(' ')) })
  const load = async () => new ArrayBuffer(0), fates: string[] = [], steps: number[] = []
  const engine = await createEngine(card.canvas, { load, map: load, quality, backend: 'webgl2', onlost: () => { fates.push('lost'); onlost() }, onprogress: done => steps.push(done) })
  const add = (from: number, to: number) => { for (let i = from; i < to; i++) {
    const material = new MeshBasicNodeMaterial()
    material.name = 'thing ' + i
    material.colorNode = vec3(float(MARK + i), 0, 0)
    for (const shape of shapes()) engine.still.add(new Mesh(shape, material))
  } }
  let until = Infinity
  const work = setInterval(() => { if (card.done < Math.min(card.sent, until)) card.done++ }, 1)
  // Whatever still waits for a program gets it, or it would ask forever.
  const close = () => { clearInterval(work); card.done = Infinity; engine.dispose() }
  t.after(close)
  add(0, early || things)
  // The rest of the world arrives while the first programs are on their way.
  if (early) { engine.warm().catch(nothing); await soon(() => card.sent > 5); add(early, things) }
  const compiled = engine.compile().then(() => 'ready', (error: Error) => error.message)
  return { card, engine, told, fates, steps, compiled, close, stopAt(program: number) { until = program } }
}
/** What the loading screen is told: always more, and at the end all but the last word. */
export function counted(steps: number[]) {
  assert.ok(steps.every((step, i) => step > (steps[i - 1] ?? 0)), 'the progress does not always grow')
  assert.equal(steps.at(-1), 0.999)
}
/** The text of one of the things. */
export const thing = (i: number) => (text: string) => text.includes(`${MARK + i}.0`)
