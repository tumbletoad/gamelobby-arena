// The renderer of the game. It draws one world and the tool in the player's hands, on WebGPU or WebGL 2.
import { Color, ColorManagement, GPUTimer, Group, LOD, NoToneMapping, PerspectiveCamera, WebGPURenderer, type Object3D, type Scene } from 'three/webgpu'
import { context } from 'three/tsl'
import { apart, forgetful, holes, patient, rehearse, stubborn } from './ahead.ts'
import { awake, turn } from './awake.ts'
import { Course } from './course.ts'
import { init } from './device.ts'
import { Assets, type Load } from './assets.ts'
import { shareBuffers } from './buffers.ts'
import type { Contacts } from './frame/contacts.ts'
import { Frame } from './frame/frame.ts'
import { FAR, NEAR, type Lens } from './frame/lens.ts'
import { motion } from './frame/motion.ts'
import type { Curve } from './frame/output.ts'
import { guess, Judge } from './guess.ts'
import { Light } from './light/rig.ts'
import { Materials, type Looks } from './material/index.ts'
import { layers } from './material/lit.ts'
import { steady } from './material/steady.ts'
import { loadPlace, type Place } from './place.ts'
import { qualityLevels, type Quality, type QualityLevel, type QualitySettings } from './quality.ts'
import { tools } from './tools.ts'
import { note, timed } from './trace.ts'
import { allowWhole, mortal, settleFlips } from './webgl.ts'

export type { Environment, Light, LightRig, PictureLook, ProbeGrid, ReflectionSpot } from './light/rig.ts'
export type { Assets, Load, Model, TextureUse } from './assets.ts'
export type { Looks, Materials } from './material/index.ts'
export type { Place } from './place.ts'
export type { GlassLook } from './material/glass.ts'
export type { LitMaterial } from './material/lit.ts'
export { runnerState, type RunnerMaps, type RunnerState } from './material/runner.ts'
export type { SurfaceLook } from './material/surface.ts'
export type { Boxes, Contacts } from './frame/contacts.ts'
export type { Lens } from './frame/lens.ts'
export type { Quality, QualityLevel, QualitySettings } from './quality.ts'

export interface EngineOptions {
  /** Reads a file of the core package. */
  load: Load
  /** Reads a file of the map, which brings the surfaces it uses in `surfaces/`. Without it they come from `load`. */
  map?: Load
  /** `auto` starts with a guess from the card and the size, and corrects it in calm moments. */
  quality?: Quality
  backend?: 'auto' | 'webgpu' | 'webgl2'
  /** Called when the graphics device is gone for good. The picture stands still from then on. */
  onlost?: (reason: Error) => void
  /** Called in the moment the device is gone, also when another one may come. Until `render()` answers with true again nobody sees anything. */
  ongone?: () => void
  /** Hears how far the start has come. The number only grows and stays below 1, which whoever waits for more than the picture says. A lost device ends it. */
  onprogress?: (fraction: number) => void
  /** For comparisons on the stage. */
  curve?: Curve
}

/** Where the player looks from. Metres and radians. Yaw 0 looks along -Z and grows to the left, pitch grows upward. */
export interface View {
  x: number; y: number; z: number
  yaw: number; pitch: number; roll: number
  /** Horizontal angle on a 16:9 screen. Wider screens see more at the sides. */
  fov: number
  /** 1 is normal, 4 shows everything four times as large. */
  zoom: number
}

export interface Stats {
  backend: 'webgpu' | 'webgl2'
  quality: QualityLevel
  /** Milliseconds per frame, smoothed. `gpu` is null where the browser hides it. */
  gpu: number | null
  cpu: number
  drawCalls: number
  triangles: number
  /** Size of the picture before it is scaled to the screen. */
  width: number
  height: number
  /** GPU milliseconds of each part of a frame, while `profile` is on. */
  parts: Record<string, number>
}

export interface Engine {
  /** The world. What is added here directly counts as moving and throws a moving shadow when `castShadow` is on. */
  readonly scene: Scene
  /** A child of `scene` for everything that never moves. Its shadows and reflections are drawn once, by `compile()`. */
  readonly still: Group
  /** The tool in the player's hands, in the space of the eye: x right, y up, -z forward. It has its own angle of view and never cuts into walls. */
  readonly first: Group
  /**
   * Things that lie on the solid world and read its place from `frame.position()`. Drawn before corners, haze and smoothing, without depth.
   * Their materials go through `materials.mark()`.
   */
  readonly marks: Group
  /** Short-lived light and smoke in linear HDR, drawn over the smoothed picture. No depth attachment, `frame.distance()` tells what lies behind. */
  readonly late: Group
  /** Soft shadows under what moves, where the sun does not reach. `contacts.follow(object)` is enough for a solid thing. */
  readonly contacts: Contacts
  /** Nodes that read the solid world behind a pixel. */
  readonly frame: Lens
  /** Horizontal angle of view of `first` on a 16:9 screen, in radians. */
  firstFov: number
  /** Smear of fast movement, 0 to 1. Off by default. A half is what a film camera shows. */
  motionBlur: number
  readonly materials: Materials
  readonly assets: Assets
  /**
   * Loads a place from the files of its bake: world.glb, props.glb, light.json and what that names. It dresses the models, joins their pieces, gives out
   * the light and adds everything to `still`. `looks` changes surfaces by their name, as in `materials.dress`.
   */
  place(read: (file: string) => Promise<ArrayBuffer>, looks?: Looks): Promise<Place>
  /** Sun, sky, haze, probes, light maps and flashes. */
  readonly light: Light
  readonly stats: Readonly<Stats>
  /** False until the first `compile()` is done, and again after a lost device until its successor shows a picture. */
  readonly ready: boolean
  /** Begins with the pipelines of all that is in the scene by now, while the rest still loads. `compile()` then has less to do, and fails if this did. */
  warm(): Promise<void>
  /** Draws sky, still shadows and reflections, and makes every pipeline, also of hidden objects. Afterwards the first frame is complete. */
  compile(): Promise<void>
  /** Resolves when nothing holds up the next frame: no work on the quality and no device on its way back. Fails when there will be no picture any more. */
  settled(): Promise<void>
  /** Pass a function to have the view read as late as possible, after the work that does not depend on it. Answers whether there is a new picture. */
  render(view: View | (() => View), dt: number): boolean
  /** Resolves when the new level is on the screen. The picture stands still for the moment that new shadows and reflections take. */
  setQuality(quality: Quality): Promise<void>
  /**
   * Asks the card how long each frame takes, for `stats.gpu`. Otherwise that happens only on WebGPU, while `auto` has a question or somebody watches the
   * number. WebGL 2 needs a query for it that some drivers handle badly.
   * Only for our own measurements. After a lost device its queries may still use the old context of WebGL, which `mortal` does not end.
   */
  timing: boolean
  /** Somebody reads `stats.gpu`, so it has to be fresh. Does nothing on WebGL 2. */
  watched: boolean
  /** Measures every part of the frame apart, for development. */
  profile: boolean
  /** Set to false while somebody fights. Quality `auto` changes only in calm moments. */
  calm: boolean
  /** Size in CSS pixels. The next frame takes it over, so it may come at any time and any number of times. */
  resize(width: number, height: number, pixelRatio?: number): void
  dispose(): void
}

export async function createEngine(canvas: HTMLCanvasElement, options: EngineOptions): Promise<Engine> {
  const engine = new Renderer(canvas, options)
  await engine.open()
  tools().engine?.(engine)
  return engine
}

class Renderer implements Engine {
  readonly still = new Group()
  readonly first = new Group()
  firstFov = 68 * Math.PI / 180
  timing = false
  watched = false
  profile = false
  calm = true
  readonly assets: Assets
  readonly light = new Light()
  readonly materials: Materials
  readonly stats: Stats = { backend: 'webgpu', quality: 'high', gpu: null, cpu: 0, drawCalls: 0, triangles: 0, width: 0, height: 0, parts: {} }

  private readonly canvas: HTMLCanvasElement
  private readonly options: EngineOptions
  private renderer!: WebGPURenderer
  private timer!: GPUTimer
  private quality: Quality = 'auto'
  private settings: QualitySettings = qualityLevels.high
  private readonly camera = new PerspectiveCamera(60, 1, NEAR, FAR)
  private readonly firstCamera = new PerspectiveCamera(50, 1, 0.01, 10)
  private readonly graph: Frame
  /** The window, until somebody says otherwise. */
  private size = { width: innerWidth, height: innerHeight, ratio: devicePixelRatio }
  /** The size has to be taken over before the next frame. */
  private resized = true
  /** Drawn part of the full width and height. `auto` lowers it when a card cannot keep up. */
  private scale = 1
  ready = false
  /** Jobs that hide parts of the scene or wait for the card. One runs at a time, and no frame of play is drawn meanwhile. */
  private jobs = 0
  /** A job works beside the pictures of play, which go on. */
  private beside = false
  /** The start is over, and the game draws its pictures. */
  private played = false
  /** The canvas takes this size right before the next frame of play, because that empties it. */
  private sheet: { width: number; height: number } | null = null
  private job: Promise<unknown> = Promise.resolve()
  private measuring = false
  /** Ends whatever still works with the WebGL context of a lost device. */
  private end = () => {}
  /** Counts the devices that were lost, so jobs of an old one end quietly. */
  private lost = 0
  /** Fails when the device is lost, because what waits for it then may wait forever. */
  private gone!: Promise<never>
  private lose: (reason: Error) => void = () => {}
  /** Done when the picture is back after a loss. */
  private back: Promise<void> = Promise.resolve()
  /** No device will come any more. */
  private over = false
  /** Gives up the wait for a device. */
  private halt = () => {}
  /** After a loss `auto` stays on the lowest level, until the player asks for another one. */
  private careful = false
  private asked: Quality = 'auto'
  private judge: Judge | null = null
  private card: string | null = null
  /** What `warm()` began. */
  private early: Promise<void> = Promise.resolve()
  private readonly course: Course

  constructor(canvas: HTMLCanvasElement, options: EngineOptions) {
    this.watch()
    this.canvas = canvas
    this.course = new Course(options.onprogress)
    this.options = options
    this.assets = new Assets(options.load, options.map)
    this.assets.onwork = (done, asked) => this.course.reach('files', done, asked)
    this.materials = new Materials(this.light, this.assets)
    this.first.name = 'First person'
    this.still.name = 'Still'
    this.graph = new Frame(this.light, this.camera, this.firstCamera, this.first, options.curve)
    this.scene.add(this.still, this.light.sky.mesh)
    // The world itself never moves. Then three.js walks only through what does.
    this.scene.matrixAutoUpdate = false
    const { still } = this, update = still.updateMatrixWorld
    let children = 0
    still.updateMatrixWorld = force => { if (force || children !== still.children.length) { children = still.children.length; update.call(still, force) } }
    this.light.onrefresh = () => this.alone(() => this.prepare())
    // three.js asks the browser for every lost context back. After the last loss nobody does.
    canvas.addEventListener('webglcontextlost', event => {
      const info: Loss = { message: (event as WebGLContextEvent).statusMessage }
      if (!this.over && !this.final(info)) return
      event.stopImmediatePropagation()
      ;(this.renderer as any).onDeviceLost(info)
    })
  }
  get scene(): Scene { return this.graph.scene }
  get marks(): Group { return this.graph.marks }
  get late(): Group { return this.graph.late }
  get contacts(): Contacts { return this.graph.contacts }
  get frame(): Lens { return this.graph.lens }
  get motionBlur(): number { return this.graph.blur.value }
  set motionBlur(value: number) { this.graph.blur.value = value }

  open(): Promise<void> {
    // Without a first start nobody brings anything back.
    return this.alone(() => this.start(this.wait(START))).catch(error => { this.over = true; throw error })
  }
  private async start(wait: Wait): Promise<void> {
    ColorManagement.enabled = true
    const { gone, lost } = this
    const renderer = this.renderer = new WebGPURenderer({
      canvas: this.canvas, forceWebGL: this.options.backend === 'webgl2', reversedDepthBuffer: true, alpha: false, depth: false, antialias: false, powerPreference: 'high-performance'
    } as any)
    const which = () => { this.stats.backend = 'isWebGPUBackend' in renderer.backend ? 'webgpu' : 'webgl2' }
    which()
    // The card can be gone before three.js is done with it.
    renderer.onDeviceLost = (info: any) => this.recover(info)
    try { await timed('device', Promise.race([init(renderer, () => lost === this.lost && wait.wanted()), gone, wait.late])) } finally { wait.end() }
    if (lost !== this.lost) await gone
    // The output pass writes finished colours, so three.js must not convert them again.
    renderer.outputColorSpace = ColorManagement.workingColorSpace
    renderer.toneMapping = NoToneMapping
    renderer.shadowMap.enabled = false
    renderer.info.autoReset = false
    renderer.setClearColor(new Color(0, 0, 0), 1)
    // All work for the light waits here, and may not go on once the device is lost.
    const read = renderer.readRenderTargetPixelsAsync.bind(renderer)
    renderer.readRenderTargetPixelsAsync = (...what) => Promise.race([read(...what), gone])
    this.timer = new GPUTimer(renderer)
    this.end = mortal(renderer)
    apart(renderer)
    patient(renderer)
    stubborn(renderer)
    forgetful(renderer)
    shareBuffers(renderer)
    which()
    if (this.options.backend === 'webgpu' && this.stats.backend !== 'webgpu') throw new Error('WebGPU is not available')
    if (this.stats.backend === 'webgl2') {
      settleFlips()
      allowWhole(renderer)
      this.graph.pack()
    }
    for (const camera of [this.camera, this.firstCamera]) {
      camera.coordinateSystem = renderer.coordinateSystem as typeof camera.coordinateSystem
      ;(camera as any)._reversedDepth = renderer.reversedDepthBuffer
      camera.matrixWorldAutoUpdate = false
    }
    await Promise.race([timed('texture decoder', this.assets.prepare(renderer)), gone])
    if (!this.lost) this.asked = this.options.quality ?? 'auto'
    await this.choose(this.careful ? 'auto' : this.asked)
  }

  private alone(work: () => Promise<unknown>): Promise<void> {
    if (this.over) return Promise.reject(new Error(ENDED))
    const { lost, gone } = this, old = () => lost !== this.lost
    this.jobs++
    const job = this.job.then(() => {
      if (this.over) throw new Error(ENDED)
      return old() ? gone : Promise.race([work(), gone])
    }).then(() => {}, async error => {
      // An error is often the first sign of a lost device, a moment before the browser says so.
      if (!old() && !this.over) await Promise.race([gone, new Promise(done => setTimeout(done, 1000))])
      throw error
    }).finally(() => { if (!old()) this.jobs-- })
    this.job = job.catch(() => {})
    // What was asked of a lost device is done once the next one shows its first picture.
    return job.catch(error => { if (old()) return this.back; throw error })
  }

  place(read: (file: string) => Promise<ArrayBuffer>, looks?: Looks): Promise<Place> { return loadPlace(this, read, looks) }
  async setQuality(quality: Quality): Promise<void> {
    if (this.over) return
    const change = async () => {
      if (quality === this.asked || this.over) return
      this.asked = quality
      this.careful = false
      const { simple } = qualityLevels[this.plan(quality).level]
      if (this.ready && simple !== this.settings.simple) await timed('shaders beside the picture', this.ahead(simple))
      await this.choose(quality)
    }
    // During the start nothing may wait for the screen. In a match the work leaves room for the pictures of play.
    return this.unless(this.alone(() => this.played ? change() : awake(() => Promise.race([change(), this.gone]))))
  }
  /** For jobs that nobody misses when there is no picture any more. */
  private unless(job: Promise<void>): Promise<void> { return job.catch(error => { if (!this.over) throw error }) }
  private plan(quality: Quality): { level: QualityLevel; scale: number } {
    if (quality !== 'auto') return { level: quality, scale: qualityLevels[quality].scale }
    const { width, height, ratio } = this.size, { level, scale } = guess(this.card ??= cardOf(this.renderer), width * height * ratio * ratio)
    note('card ' + this.card)
    return this.careful ? { level: 'low', scale: level === 'low' ? scale : qualityLevels.low.scale } : { level, scale }
  }
  private async choose(quality: Quality): Promise<void> {
    // A guess about the card may ask the browser for a context.
    if (this.over) throw new Error(ENDED)
    this.quality = quality
    this.judge = quality === 'auto' ? new Judge() : null
    const { level, scale } = this.plan(quality)
    return this.use(level, scale)
  }
  /** Makes the shaders of the simple way, or of the full one, while the picture goes on with the other. */
  private async ahead(simple: boolean): Promise<void> {
    const { renderer, gone, lost } = this
    const take = (simple: boolean) => { renderer.contextNode = shadersOf(simple); this.contacts.simple = this.light.reflections.simple = simple }
    let pipelines: Promise<void>
    try {
      take(simple)
      pipelines = this.rehearse(qualityLevels[simple ? 'low' : 'ultra'])
    } finally { take(!simple) }
    this.beside = true
    try { await Promise.race([pipelines, gone]) } finally { if (lost === this.lost) this.beside = false }
  }
  private async use(level: QualityLevel, scale: number): Promise<void> {
    note(`quality ${level}, scale ${scale}`)
    this.stats.quality = level
    const { simple } = this.settings
    this.settings = qualityLevels[level]
    this.scale = scale
    this.assets.anisotropy = this.settings.anisotropy
    this.assets.skip = this.settings.skip
    this.resized = true
    const shadows = this.light.shadow.prepare(this.renderer, this.settings.shadows), reflections = this.light.reflections.prepare(this.settings.reflections, { layers, packed: this.stats.backend === 'webgl2' }, this.light.air)
    this.renderer.contextNode = shadersOf(this.settings.simple)
    this.contacts.simple = this.light.reflections.simple = this.settings.simple
    // Pickups and tools float or lie close to a wall. The soft spot below them is enough.
    this.light.shadow.least = this.settings.simple ? 1 : 0
    if (!this.ready) return
    // Only the simple way has shaders of its own.
    if (this.settings.simple !== simple) await this.build()
    else if (shadows || reflections) await this.prepare()
  }
  private async prepare(): Promise<void> {
    await this.light.prepare(this.renderer, this.scene, this.still)
    steady.renew()
  }

  resize(width: number, height: number, pixelRatio = 1): void {
    this.size = { width, height, ratio: pixelRatio }
    this.resized = true
  }
  /** Takes over the last size, between two frames, when nothing uses the old targets any more. */
  private fit(): void {
    if (!this.resized) return
    this.resized = false
    // A hidden window has no size, and no texture is larger than the card allows.
    const { width, height } = this.size, ratio = Math.min(this.size.ratio, LARGEST / Math.max(width, height, 1))
    const full = { width: Math.max(1, Math.floor(width * ratio)), height: Math.max(1, Math.floor(height * ratio)) }
    this.stats.width = Math.max(1, Math.round(full.width * this.scale))
    this.stats.height = Math.max(1, Math.round(full.height * this.scale))
    // The simple way leaves the enlarging to the browser, which puts the picture on the screen anyway.
    const { width: across, height: down } = this.settings.simple ? this.stats : full, shown = { width: across, height: down }
    this.sheet = shown
    this.graph.resize(this.renderer, this.stats, shown, this.settings.simple)
    steady.renew()
  }

  warm(): Promise<void> {
    return this.early = this.alone(() => awake(() => Promise.race([this.begin(), this.gone])))
  }
  async compile(): Promise<void> {
    // What fails early may not pass for a finished start. A device that was lost meanwhile has a new picture by then.
    await this.early
    await this.alone(() => awake(() => Promise.race([this.build(), this.gone])))
  }
  settled(): Promise<void> { return timed('settled', this.rest()) }
  private async rest(): Promise<void> {
    while (!this.over && (this.jobs || !this.ready)) { await this.job; await turn() }
    if (this.over) throw new Error(ENDED)
  }
  private async begin(): Promise<void> {
    await this.pose()
    await timed('early pipelines', Promise.race([this.rehearse(this.settings, (done, all) => this.course.reach('early', done, all)), this.gone]))
  }
  /** Takes over quality and size, and looks at the scene from somewhere. */
  private async pose(): Promise<void> {
    // The size of the picture is known now.
    if (this.quality === 'auto') await this.choose('auto')
    this.fit()
    this.scene.updateMatrixWorld(true)
    this.aim(this.view ?? somewhere(this.light.standpoints[0]))
  }
  private async build(): Promise<void> {
    const { renderer, graph, gone, lost, course } = this
    // Nothing is drawn after a loss or the end, whatever was waited for.
    const go = () => { if (this.over || lost !== this.lost) throw new Error(ENDED) }
    // Still objects keep their place, so their matrices are made once.
    this.still.traverse(object => { object.updateMatrix(); object.matrixAutoUpdate = false; steady.add(object) })
    await this.pose()
    go()
    graph.look(this.still)
    await timed('pipelines', Promise.race([this.rehearse(this.settings, (done, all) => course.reach('programs', done, all)), gone]))
    go()
    // One real frame with everything in it uploads what is still missing. Nobody sees it.
    this.revealed(() => {
      this.light.flashes.update(0, this.camera.position)
      this.light.shadow.draw(renderer, this.scene, this.still, 'moving')
      graph.draw(renderer, this.settings, 0, this.sharpen, false)
    })
    graph.forget()
    await timed('whole picture', this.drained())
    go()
    note(`${renderer.info.memory.programs} programs`)
    course.reach('picture')
    await timed('light', this.prepare())
    go()
    this.assets.rest()
    const missing = holes(renderer)
    if (missing.length) console.error(`The picture has holes. ${missing.length} programs could not be built: ${missing.join(', ')}`)
    course.end()
    this.ready = true
  }
  private rehearse(settings: QualitySettings, progress?: (done: number, all: number) => void): Promise<void> {
    const { renderer } = this
    return this.revealed(() => rehearse(renderer, () => {
      this.light.rehearse(renderer, this.scene, this.still)
      this.graph.rehearse(renderer, settings)
    }, progress))
  }
  /**
   * Does something while everything is shown. Hidden things and versions for far away need their pipelines and buffers too, or the first shot would wait for them.
   * That ends before anything is waited for, because the game goes on hiding and showing things meanwhile.
   */
  private revealed<T>(work: () => T): T {
    const changed: { object: Object3D; visible: boolean; culled: boolean }[] = [], switching: LOD[] = []
    for (const root of [this.scene, this.first, this.marks, this.late]) root.traverse(object => {
      changed.push({ object, visible: object.visible, culled: object.frustumCulled })
      object.visible = true
      object.frustumCulled = false
      if (object instanceof LOD && object.autoUpdate) { object.autoUpdate = false; switching.push(object) }
    })
    try { return work() } finally {
      for (const { object, visible, culled } of changed) { object.visible = visible; object.frustumCulled = culled }
      for (const object of switching) object.autoUpdate = true
    }
  }
  private view: View | null = null

  render(from: View | (() => View), dt: number): boolean {
    if (this.over || !this.ready || this.jobs && !this.beside) return false
    this.played = true
    const advice = !this.jobs && this.calm && this.judge?.advise(this.stats.quality, this.scale)
    if (advice) void this.unless(this.alone(() => this.use(advice.level, advice.scale)))
    else try { this.draw(from, dt); return true } catch (error) {
      // WebGL answers with nothing between the loss of the device and the word of it.
      if (!((this.renderer.backend as any).gl as WebGL2RenderingContext | undefined)?.isContextLost()) throw error
    }
    return false
  }
  private draw(from: View | (() => View), dt: number): void {
    this.fit()
    const start = performance.now(), { renderer, light, scene, stats, sheet } = this
    if (sheet) { renderer.setPixelRatio(1); renderer.setSize(sheet.width, sheet.height, false); this.sheet = null }
    // Without `timing` WebGL 2 only shows how long it takes until the card is done.
    const { guarded: gl } = renderer.backend as unknown as { guarded?: WebGL2RenderingContext }, waits = gl && !this.timing, { judge, lost } = this
    const asks = waits ? judge !== null && motion.frame % 4 === 0 : judge?.picture(dt * 1000) ?? false, round = judge?.round
    // Whoever reads the number needs only some of the pictures.
    const timed = (asks || !waits && (this.timing || this.watched && motion.frame % 8 === 0)) && !this.measuring && !this.profile
    if (timed) { this.measuring = true; if (!waits) this.timer.begin() }
    renderer.info.reset()
    // Work that does not depend on the view comes first, so the view is as fresh as possible.
    this.graph.measure = this.profile ? this.part : (_, draw) => draw()
    scene.updateMatrixWorld()
    this.marks.updateMatrixWorld()
    this.late.updateMatrixWorld()
    this.graph.measure('shadow', () => light.shadow.draw(renderer, scene, this.still, 'moving'))
    this.aim(typeof from === 'function' ? from() : from)
    light.flashes.update(dt, this.camera.position)
    this.graph.contacts.update(this.camera.position)
    this.graph.draw(renderer, this.settings, motion.frame, this.sharpen)

    stats.drawCalls = renderer.info.render.drawCalls
    stats.triangles = renderer.info.render.triangles
    if (timed) void (waits ? finished(gl).then(wait => {
      // A card that is more than a picture behind limits the game. How busy it is otherwise stays unknown, so `auto` never goes up from here.
      return wait === null ? null : { delta: wait > dt * 1500 ? dt * 1000 : 5 }
    }) : this.timer.end()).then(result => {
      // An answer of the device before says nothing about this one.
      if (lost !== this.lost) return
      this.measuring = false
      // Without a timer only the pace of the pictures tells that the card is too slow.
      if (asks && round === this.judge?.round) judge!.add(result ? result.delta : dt > 0.019 ? dt * 1000 : 5, dt * 1000)
      if (result && !waits) stats.gpu = stats.gpu === null ? result.delta : stats.gpu + (result.delta - stats.gpu) * 0.1
    })
    stats.cpu += (performance.now() - start - stats.cpu) * 0.1
  }
  /** A smaller picture needs a little more sharpening. */
  private get sharpen(): number { return this.scale < 1 ? 0.85 : 0.6 }

  private readonly part = (name: string, draw: () => void) => {
    this.timer.begin()
    draw()
    void this.timer.end().then(result => { if (result) this.stats.parts[name] = (this.stats.parts[name] ?? result.delta) * 0.9 + result.delta * 0.1 })
  }

  private aim(view: View): void {
    const { camera, firstCamera, first } = this, before = this.view
    this.view = { ...view }
    const aspect = this.stats.width / this.stats.height
    const vertical = (horizontal: number, zoom: number) => Math.atan(Math.tan(horizontal / 2) * 9 / 16 / zoom) * 360 / Math.PI
    camera.position.set(view.x, view.y, view.z)
    camera.rotation.set(view.pitch, view.yaw, view.roll, 'YXZ')
    camera.fov = vertical(view.fov, view.zoom)
    firstCamera.fov = vertical(this.firstFov, 1)
    camera.updateMatrix()
    camera.matrixWorld.copy(camera.matrix)
    camera.matrixWorldInverse.copy(camera.matrix).invert()
    firstCamera.position.copy(camera.position)
    firstCamera.quaternion.copy(camera.quaternion)
    firstCamera.matrixWorld.copy(camera.matrix)
    firstCamera.matrixWorldInverse.copy(camera.matrixWorldInverse)
    first.position.copy(camera.position)
    first.quaternion.copy(camera.quaternion)
    first.updateMatrixWorld()
    for (const each of [camera, firstCamera]) { each.aspect = aspect; each.updateProjectionMatrix() }
    // The tool gets the nearest tenth of the depth range, so it never cuts into a wall.
    const { elements } = firstCamera.projectionMatrix, near = this.renderer.reversedDepthBuffer ? 0.9 : -0.9
    elements[10] = elements[10]! * 0.1 - near
    elements[14] = elements[14]! * 0.1

    motion.frame++
    motion.world.step(camera)
    motion.first.step(firstCamera)
    if (!before || Math.hypot(view.x - before.x, view.y - before.y, view.z - before.z) > 2.5) this.graph.forget()
    this.light.aim(camera.position)
    this.graph.lens.aim(camera, this.renderer.reversedDepthBuffer)
    this.graph.shake(motion.frame, !this.settings.simple, camera, firstCamera)
  }

  /** Waits until the card has done everything it was asked. */
  private async drained(): Promise<void> { await this.graph.readPixel(this.renderer) }

  // The driver may take the card away, when a picture takes it too long or another program crashes it. The match goes on without a picture until there is
  // a new device, and then with the lowest quality. That happens once. After a second loss, or one that the driver calls a hang, nobody asks the card again.
  private recover(info: Loss): void {
    if (this.over) return
    this.options.ongone?.()
    const from = performance.now(), webgl = this.stats.backend === 'webgl2', reason = new Error(`The graphics device was lost${info.message ? '. ' + info.message : ''}`)
    console.warn(reason.message)
    this.over = this.final(info)
    this.lost++
    this.course.stop()
    this.ready = false
    this.measuring = false
    const { lose } = this
    this.end()
    this.stop(reason)
    this.renderer.dispose().catch(() => {})
    this.light.show()
    this.jobs = 0
    this.beside = false
    this.job = Promise.resolve()
    this.watch()
    // The browser shows a lost WebGL canvas as a white page with a broken picture. WebGPU keeps the last picture.
    if (webgl) this.canvas.style.filter = 'brightness(.06)'
    this.careful = true
    const end = (error: Error) => {
      if (this.over) return
      this.over = true
      this.renderer.dispose().catch(() => {})
      this.options.onlost?.(error)
    }
    this.back = this.over ? Promise.reject(reason) : this.alone(async () => {
      const wait = this.wait(PATIENCE)
      try {
        await Promise.race([webgl ? restored(this.canvas) : offered(wait.wanted), wait.late])
        await awake(async () => { await this.start(wait); await this.build() })
        this.canvas.style.filter = ''
        note(`picture back after ${Math.round(performance.now() - from)} ms`)
      } catch (error) {
        end(error as Error)
        throw error
      } finally { wait.end() }
    })
    this.back.catch(() => {})
    lose(reason)
    if (this.over) this.options.onlost?.(reason)
  }
  /** Whatever still works with the renderer ends the next time it waits, and three.js before the next thing of a row. */
  private stop(reason: Error): void {
    const { gone } = this
    Object.assign(this.renderer, { onDeviceLost() {}, render() {}, compileAsync: () => gone, _beginPreCompile() { throw reason } })
    // The canvas, the ticks and every material would keep all of it in memory. A tick of `awake` cannot be called off, so the next one leads nowhere.
    ;(this.renderer as any)._animation?.setContext({ requestAnimationFrame() {}, cancelAnimationFrame() {} })
  }
  /** Whether nobody asks the card again after this loss. */
  private final(info: Loss): boolean { return this.lost > 0 || HANG.test(`${info.reason} ${info.message}`) }
  /** A wait for a device. After that time, or when somebody calls `halt`, it fails, and nobody wants the device any more. */
  private wait(milliseconds: number): Wait {
    let going = true, clock: ReturnType<typeof setTimeout>
    const end = () => clearTimeout(clock), late = new Promise<never>((_, refuse) => {
      this.halt = () => { going = false; end(); refuse(new Error('The browser gave no graphics')) }
    })
    late.catch(() => {})
    clock = setTimeout(this.halt, milliseconds)
    return { wanted: () => going && !this.over, late, end }
  }
  private watch(): void {
    this.gone = new Promise<never>((_, refuse) => { this.lose = refuse })
    this.gone.catch(() => {})
  }

  dispose(): void {
    const reason = new Error(ENDED)
    this.over = true
    this.ready = false
    this.halt()
    this.stop(reason)
    this.lose(reason)
    this.graph.dispose()
    this.light.dispose()
    this.assets.dispose()
    // A card that is still there gets everything back before its context leads nowhere.
    void this.renderer.dispose().catch(() => {}).finally(() => this.end())
  }
}

/** What all shaders know while they are made. three.js makes them again for another one of these. */
const contexts = new Map<boolean, ReturnType<typeof context>>()
function shadersOf(simple: boolean): ReturnType<typeof context> {
  // A corner has to land on the same spot in every pass, bit by bit, or `Walls` would leave black dots.
  if (!contexts.has(simple)) contexts.set(simple, context({ invariant: true, simple }))
  return contexts.get(simple)!
}

/** Whether anybody still wants a device, what fails once nobody does, and what to call when the wait is over. */
interface Wait { wanted: () => boolean; late: Promise<never>; end: () => void }
/** What the browser says about a lost device. */
interface Loss { message?: string; reason?: string | null }
/** The words of Direct3D, Metal and Vulkan for a card that hung or took too long, and of Metal for one that takes no more work because of that. */
const HANG = /hung|\bhang|ErrorHang|time[d ]*[ _-]?out|causing prior|SubmissionsIgnored/i
const ENDED = 'There is no picture any more'
/** Milliseconds until there has to be a new device. Chrome gives one back after a first loss, and none for two minutes after a second one. */
const PATIENCE = 15_000
/** The same for the first one, which may have to wait for a browser that has just begun. The lobby gives up after two minutes without progress. */
const START = 60_000
/** Resolves when the browser gives a lost WebGL context back. */
const restored = (canvas: HTMLCanvasElement): Promise<unknown> => new Promise(done => canvas.addEventListener('webglcontextrestored', done, { once: true }))

/** Resolves when the browser has a WebGPU device again. After a crash that takes a moment. */
async function offered(wanted: () => boolean): Promise<void> {
  while (wanted() && !await (navigator as any).gpu?.requestAdapter().catch(() => null)) await new Promise(done => setTimeout(done, 500))
}

/** Milliseconds until the card has done what it was asked so far, within a few. A busy screen adds some. The driver is not asked for any time. */
function finished(gl: WebGL2RenderingContext): Promise<number | null> {
  const start = performance.now(), sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  gl.flush()
  return new Promise(done => {
    const look = () => {
      if (!sync || gl.isContextLost()) return done(null)
      if (gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) return void setTimeout(look, 1)
      gl.deleteSync(sync)
      done(performance.now() - start)
    }
    setTimeout(look, 1)
  })
}

/** Every card and browser takes textures of this size. */
const LARGEST = 8192

const somewhere = ([x, y, z]: readonly [number, number, number] = [0, 1.7, 0]): View => ({ x, y, z, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 })

/** What the browser tells about the card. WebGPU names only its family, so WebGL is asked too. */
function cardOf(renderer: WebGPURenderer): string {
  const { gl, device } = renderer.backend as any, own = gl as WebGL2RenderingContext | undefined
  const context = own ?? document.createElement('canvas').getContext('webgl2')
  const name = context?.getExtension('WEBGL_debug_renderer_info') ? context.getParameter(0x9246) : ''
  if (!own) context?.getExtension('WEBGL_lose_context')?.loseContext()
  const { vendor = '', architecture = '' } = device?.adapterInfo ?? {}
  return `${name} ${vendor} ${architecture}`.trim()
}
