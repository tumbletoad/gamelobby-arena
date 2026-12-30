// Makes pipelines ahead of time, so nothing has to be compiled in the middle of a picture.
import { Scene, type Camera, type Object3D, type WebGPURenderer } from 'three/webgpu'

/** What the page may send to a browser that stops it when too much is under way, see `patient`. It counts from `watch()` to `rest()`. */
interface Traffic { watch(): void; room(): Promise<unknown> | undefined; rest(): void }
const traffic = new WeakMap<object, Traffic>()

/** The kinds of things that asked for a program before. */
const known = new WeakMap<object, Set<string>>()
/** What a program counts in the progress against a thing that shares one. A compiler takes about that much longer than the page. */
const PROGRAM = 200
/** Things of one kind share a program. Close enough to say how many programs a row will need before the first is written. */
const kind = ({ object, material, side, renderContext }: any): string =>
  [material.id, side, renderContext.id, object.isInstancedMesh, object.isSkinnedMesh, ...Object.keys(object.geometry.attributes)].join()

/**
 * Runs drawing code without drawing. Every picture it would take only asks for its pipelines. Because this is the real drawing code, it cannot forget
 * a pipeline that the first frame needs. All the work forms one row, and after a few milliseconds of it the page gets its turn. So the loading screen
 * stays alive, and pictures of play may go on meanwhile. `progress` counts things and programs that are done, out of all in the row.
 */
export async function rehearse(renderer: WebGPURenderer, draw: () => void, progress: (done: number, all: number) => void = () => {}): Promise<void> {
  const jobs: Promise<void>[] = [], stage = renderer as any, { depth } = stage, row: unknown[] = []
  let camera!: Camera
  // A pass over the whole screen has its corners only while it is drawn. What gets built later still needs them, or it is built once more with the first picture.
  const corners = new Map<any, unknown>()
  // three.js puts each thing that needs a pipeline into the row of its own call, and builds the first of every row at once.
  stage._createObjectPipeline = function (...what: unknown[]) {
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
    try { jobs.push(renderer.compileAsync(scene, camera)) } finally {
      stage.depth = depth
      if (filter) delete stage.renderObject
    }
  }
  try { draw() } finally { delete stage.render; delete stage._createObjectPipeline }
  // For good. A rehearsal that a loss has ended may notice that only while the next one builds the same passes.
  for (const [material, node] of corners) material.vertexNode = node
  const all = new Scene(), { backend } = stage, { createRenderPipeline: create } = backend, { compileComputeAsync: compute } = stage, room = traffic.get(backend)
  const kinds = known.get(backend) ?? new Set<string>(), weights = row.map(thing => { const { size } = kinds; return kinds.add(kind(thing)).size > size ? PROGRAM : 1 })
  const total = weights.reduce((a, b) => a + b, 0)
  known.set(backend, kinds)
  let done = 0, asked: Promise<unknown>[] = []
  backend.createRenderPipeline = (object: any, promises: Promise<unknown>[] | null) => {
    if (!promises) return create.call(backend, object, promises)
    const own: Promise<unknown>[] = []
    create.call(backend, object, own)
    promises.push(...own)
    asked.push(...own)
  }
  // three.js waits for nothing between two things of the row but a step of computing. So one that computes nothing follows each of them.
  stage.compileComputeAsync = (step: unknown) => {
    if (typeof step !== 'number') return compute.call(stage, step)
    const count = () => progress(done += step, total)
    if (asked.length) Promise.all(asked).then(count, () => {})
    else count()
    asked = []
    return room?.room()
  }
  all.onBeforeRender = () => { stage._compilationPromises.push(...row.flatMap((thing, i) => [thing, { computeNodes: weights[i] }])) }
  room?.watch()
  jobs.push(renderer.compileAsync(all, camera))
  try { await Promise.all(jobs) } finally {
    backend.createRenderPipeline = create
    delete stage.compileComputeAsync
    room?.rest()
  }
}

const broken = (backend: any, pipeline: any): boolean => {
  const { gl } = backend, { pipeline: made, error } = backend.get(pipeline)
  return Boolean(error || gl && made && gl.getProgramParameter(made, gl.LINK_STATUS) === false)
}
/** The names of all programs that could not be built. The picture has holes in their place. */
export function holes(renderer: WebGPURenderer): string[] {
  const { backend, _pipelines: { caches } } = renderer as any
  return [...caches.values()].filter(pipeline => pipeline.fragmentProgram && broken(backend, pipeline)).map(pipeline => pipeline.fragmentProgram.name || 'without a name')
}
/** Asks once more for a program that could not be built, from its text on. What fails twice stays a hole, and three.js says so. Without the last pass there is no picture at all. */
export function stubborn(renderer: WebGPURenderer): void {
  const backend = renderer.backend as any, { createRenderPipeline: create } = backend
  backend.createRenderPipeline = (object: any, promises: Promise<unknown>[] | null) => {
    if (!promises) return create.call(backend, object, promises)
    const { pipeline } = object, build = () => { const jobs: Promise<unknown>[] = []; create.call(backend, object, jobs); return Promise.all(jobs) }
    promises.push(build().then(async () => {
      if (object.pipeline !== pipeline || !broken(backend, pipeline)) return
      for (const program of [pipeline.vertexProgram, pipeline.fragmentProgram]) backend.createProgram(program)
      backend.get(pipeline).error = false
      await build()
      if (object.context.textures === null && broken(backend, pipeline)) throw new Error('The last pass of the picture could not be built')
    }))
  }
}

/** So many programs, or so many characters of them, go off together. Firefox tells of a group only when all of it is done, and the progress should not stand still for a second. */
const GROUP = 4, LONG = 100_000
/** Firefox sends what the page asks for in pieces of this many bytes, and anything larger at once. */
const PIECE = 100_000
/** After 70 pieces without an answer Firefox holds the page until the card has caught up. One thing of a map can need twenty by itself. */
const PIECES = 30
/** What carries much to the card, and the place of its content. */
const LARGE: Record<string, number> = { shaderSource: 1, bufferData: 1, bufferSubData: 2, texSubImage2D: 8, texSubImage3D: 10, compressedTexSubImage2D: 7, compressedTexSubImage3D: 9 }

/**
 * Lets the browser build programs of WebGL while the page goes on. Firefox cannot say whether one is ready, and asking for it stops the page until all
 * that were sent before are done. So they go in groups. A fence behind each group tells when it is done, and only then the page asks for them.
 */
export function patient(renderer: WebGPURenderer): void {
  const backend = renderer.backend as any, gl = backend.guarded as WebGL2RenderingContext | undefined
  if (!gl || backend.parallel) return
  const { createRenderPipeline: create, _completeCompile: complete } = backend, waiting: { size: number; send(): void; take(): void }[] = []
  const pause = (time: number) => new Promise(next => setTimeout(next, time))
  // Direct3D leaves a fence lying for more than a second when nothing before it is work for the card. Building programs and filling buffers is none, a copy is.
  // Without both buffers there is no copy, and the answers only take longer.
  const buffers = [gl.createBuffer(), gl.createBuffer()] as const, [from, to] = buffers, able = from !== null && to !== null
  for (const buffer of buffers) {
    if (!able) { gl.deleteBuffer(buffer); continue }
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, buffer)
    gl.bufferData(gl.COPY_WRITE_BUFFER, 4, gl.STATIC_COPY)
  }
  gl.bindBuffer(gl.COPY_WRITE_BUFFER, null)
  const wake = () => {
    if (!able) return
    gl.bindBuffer(gl.COPY_READ_BUFFER, from)
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, to)
    gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, 4)
    gl.bindBuffer(gl.COPY_READ_BUFFER, null)
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, null)
  }
  /** False when the context was lost. */
  const done = async (): Promise<boolean> => {
    wake()
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (fence) {
      // Sent once, and then only looked at. After 70 sendings without an answer Firefox holds the page until the card has caught up, and a look can send too.
      gl.flush()
      let answer: number
      while ((answer = gl.clientWaitSync(fence, 0, 0)) === gl.TIMEOUT_EXPIRED) await pause(2)
      gl.deleteSync(fence)
      if (answer !== gl.WAIT_FAILED) return true
    }
    // A loss shows by now. Without one the page asks for the programs all the same, and stands still for as long as they take.
    await pause(50)
    return !gl.isContextLost()
  }
  // three.js sends with every look when it waits for numbers from the card.
  backend.utils._clientWaitAsync = async () => { if (!await done()) throw new Error('The graphics device was lost') }
  // The pieces that were sent since a group went off, and the end of that group.
  let pieces = 0, under: Promise<unknown> | undefined
  const { gl: all } = backend, clean = () => { for (const name in LARGE) delete all[name] }
  traffic.set(backend, {
    watch() {
      // The context of a lost device comes back with the counting of the renderer before.
      clean()
      for (const [name, at] of Object.entries(LARGE)) {
        const own = all[name] as (...what: any[]) => void
        all[name] = (...what: any[]) => {
          const size = what[at]?.byteLength ?? what[at]?.length ?? 0
          // What was collected so far goes off before anything large.
          pieces += size > PIECE ? 2 : size / PIECE
          own.apply(all, what)
        }
      }
    },
    room: () => pieces > PIECES ? under : undefined,
    // After a loss the counting may be that of the next renderer.
    rest() { if (!gl.isContextLost()) clean() },
  })
  const next = () => {
    const group: typeof waiting = []
    for (let size = 0; waiting.length && group.length < GROUP && size < LONG; size += group.at(-1)!.size) group.push(waiting.shift()!)
    return group
  }
  let busy = false
  const work = async () => {
    if (busy) return
    busy = true
    // Whatever is asked for in the same turn goes along, and three.js counts a program as used only after asking for it.
    await null
    for (let group; (group = next()).length;) {
      for (const one of group) one.send()
      const there = done()
      under = there
      // Nobody waits for these any more.
      if (!await there) return
      under = undefined
      pieces = 0
      for (const one of group) one.take()
    }
    busy = false
  }
  backend.createRenderPipeline = (object: any, promises: Promise<void>[] | null) => {
    if (!promises) return create.call(backend, object, promises)
    // The object may get another material before its turn comes.
    const { pipeline } = object, bindings = object.getBindings(), asked = { pipeline, getBindings: () => bindings }
    promises.push(new Promise((built, refuse) => {
      // What was thrown away meanwhile needs no program any more.
      const step = (work: () => void) => { try { if (pipeline.usedTimes > 0) work() } catch (error) { refuse(error) } }
      waiting.push({
        size: pipeline.vertexProgram.code.length + pipeline.fragmentProgram.code.length,
        send: () => step(() => {
          // three.js would ask right after sending.
          backend._completeCompile = () => {}
          try { create.call(backend, asked, null) } finally { backend._completeCompile = complete }
        }),
        take: () => { step(() => complete.call(backend, asked, pipeline)); built() },
      })
    }))
    void work()
  }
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
