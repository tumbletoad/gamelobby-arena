// Makes pipelines ahead of time, so nothing has to be compiled in the middle of a picture.
import { Scene, type Camera, type Object3D, type WebGPURenderer } from 'three/webgpu'

/**
 * Runs drawing code without drawing. Every picture it would take only asks for its pipelines, all of them at the same time.
 * Because this is the real drawing code, it cannot forget a pipeline that the first frame needs.
 * With `beside` pictures of play go on meanwhile. Then all the work forms one row, of which each picture gets a few milliseconds.
 */
export async function rehearse(renderer: WebGPURenderer, draw: () => void, progress: (done: number) => void = () => {}, beside = false): Promise<void> {
  const jobs: Promise<void>[] = [], stage = renderer as any, { depth } = stage, row: unknown[] = []
  let done = 0, camera!: Camera
  // A pass over the whole screen has its corners only while it is drawn. What gets built later still needs them, or it is built once more with the first picture.
  const corners = new Map<any, unknown>()
  // three.js puts each thing that needs a pipeline into the row of its own call.
  if (beside) stage._createObjectPipeline = function (...what: unknown[]) {
    const { _compilationPromises: own } = this
    this._compilationPromises = row
    Object.getPrototypeOf(this)._createObjectPipeline.apply(this, what)
    this._compilationPromises = own
  }
  stage.render = (scene: Object3D, from: Camera) => {
    camera = from
    const { isQuadMesh, material } = scene as any
    if (isQuadMesh) corners.set(material, material.vertexNode)
    const target = renderer.getRenderTarget(), filter = renderer.getRenderObjectFunction()
    // three.js compiles for its own `depth` instead of the depth of the target, and leaves out the function that picks objects.
    if (target) stage.depth = target.depthBuffer
    if (filter) stage.renderObject = filter
    try { jobs.push(renderer.compileAsync(scene, camera).then(() => progress(++done / jobs.length))) } finally {
      stage.depth = depth
      if (filter) delete stage.renderObject
    }
  }
  try { draw() } finally { delete stage.render; delete stage._createObjectPipeline }
  for (const [material, node] of corners) material.vertexNode = node
  if (beside) {
    const all = new Scene()
    all.onBeforeRender = () => { stage._compilationPromises.push(...row) }
    jobs.push(renderer.compileAsync(all, camera))
  }
  try { await Promise.all(jobs) } finally { for (const material of corners.keys()) material.vertexNode = null }
}

/**
 * Lets go of the shaders of WebGPU once their pipelines are built. A browser keeps a parsed copy of every shader that the page can still reach,
 * about a megabyte each. One that is asked for again is made again from its text.
 */
export function forgetful(renderer: WebGPURenderer): void {
  const backend = renderer.backend as any
  if (!backend.isWebGPUBackend) return
  backend.createProgram = (program: { stage: string; name: string; code: string }) => {
    let last: WeakRef<object> | null = null
    const make = () => {
      const made = backend.device.createShaderModule({ label: `${program.stage}_${program.name}`, code: program.code }) as object
      last = new WeakRef(made)
      return made
    }
    backend.get(program).module = { entryPoint: 'main', get module() { return last?.deref() ?? make() } }
  }
}

/** Keeps what three.js made with one set of shaders when it draws with another. Otherwise each would throw out what the other has made. */
export function apart(renderer: WebGPURenderer): void {
  const { _objects: objects } = renderer as any, find = objects.getChainMap
  objects.getChainMap = (pass = 'default') => find.call(objects, `${pass} ${renderer.contextNode.id}`)
}
