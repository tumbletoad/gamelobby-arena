// The renderer of the game. It draws one world and the tool in the player's hands, on WebGPU or WebGL 2.
import { Color, ColorManagement, GPUTimer, Group, LOD, NoToneMapping, PerspectiveCamera, WebGPURenderer, type Object3D, type Scene } from 'three/webgpu'
import { context } from 'three/tsl'
import { rehearse } from './ahead.ts'
import { awake } from './awake.ts'
import { Assets, type Load } from './assets.ts'
import type { Contacts } from './frame/contacts.ts'
import { Frame } from './frame/frame.ts'
import { FAR, NEAR, type Lens } from './frame/lens.ts'
import { motion } from './frame/motion.ts'
import type { Curve } from './frame/output.ts'
import { guess, Judge } from './guess.ts'
import { Light } from './light/rig.ts'
import { Materials, type Looks } from './material/index.ts'
import { loadPlace, type Place } from './place.ts'
import { qualityLevels, type Quality, type QualityLevel, type QualitySettings } from './quality.ts'
import { tools } from './tools.ts'
import { note, timed } from './trace.ts'
import { allowWhole, settleFlips } from './webgl.ts'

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
  /** Draws sky, still shadows and reflections, and makes every pipeline, also of hidden objects. Afterwards the first frame is complete. */
  compile(progress?: (done: number) => void): Promise<void>
  /** Pass a function to have the view read as late as possible, after the work that does not depend on it. */
  render(view: View | (() => View), dt: number): void
  /** Resolves when the new level is on the screen. The picture stands still for the moment that new shadows and reflections take. */
  setQuality(quality: Quality): Promise<void>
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
  await engine.start()
  tools().engine?.(engine)
  return engine
}

class Renderer implements Engine {
  readonly still = new Group()
  readonly first = new Group()
  firstFov = 68 * Math.PI / 180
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
  private ready = false
  /** Jobs that hide parts of the scene or wait for the card. One runs at a time, and no frame of play is drawn meanwhile. */
  private jobs = 0
  private job: Promise<unknown> = Promise.resolve()
  private measuring = false
  private lost = 0
  private judge: Judge | null = null
  private card: string | null = null

  constructor(canvas: HTMLCanvasElement, options: EngineOptions) {
    this.canvas = canvas
    this.options = options
    this.assets = new Assets(options.load, options.map)
    this.materials = new Materials(this.light, this.assets)
    this.first.name = 'First person'
    this.still.name = 'Still'
    this.graph = new Frame(this.light, this.camera, this.firstCamera, this.first, options.curve)
    this.scene.add(this.still, this.light.sky.mesh)
    this.light.onrefresh = () => this.alone(() => this.light.prepare(this.renderer, this.scene, this.still))
  }
  get scene(): Scene { return this.graph.scene }
  get marks(): Group { return this.graph.marks }
  get late(): Group { return this.graph.late }
  get contacts(): Contacts { return this.graph.contacts }
  get frame(): Lens { return this.graph.lens }
  get motionBlur(): number { return this.graph.blur.value }
  set motionBlur(value: number) { this.graph.blur.value = value }

  async start(): Promise<void> {
    ColorManagement.enabled = true
    const renderer = this.renderer = new WebGPURenderer({
      canvas: this.canvas, forceWebGL: this.options.backend === 'webgl2', reversedDepthBuffer: true, alpha: false, antialias: false, powerPreference: 'high-performance'
    } as any)
    await timed('device', renderer.init())
    // The output pass writes finished colours, so three.js must not convert them again.
    renderer.outputColorSpace = ColorManagement.workingColorSpace
    renderer.toneMapping = NoToneMapping
    renderer.shadowMap.enabled = false
    renderer.info.autoReset = false
    renderer.setClearColor(new Color(0, 0, 0), 1)
    // A corner has to land on the same spot in every pass, bit by bit, or `Walls` would leave black dots.
    renderer.contextNode = context({ invariant: true })
    renderer.onDeviceLost = (info: any) => this.recover(info)
    this.timer = new GPUTimer(renderer)
    this.stats.backend = 'isWebGPUBackend' in renderer.backend ? 'webgpu' : 'webgl2'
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
    await timed('texture decoder', this.assets.prepare(renderer))
    await this.choose(this.lost ? this.quality : this.options.quality ?? 'auto')
  }

  private alone<T>(work: () => Promise<T>): Promise<T> {
    const { lost } = this
    this.jobs++
    const job = this.job.then(async () => { try { return await work() } finally { if (lost === this.lost) this.jobs-- } })
    this.job = job.catch(() => {})
    return job
  }

  place(read: (file: string) => Promise<ArrayBuffer>, looks?: Looks): Promise<Place> { return loadPlace(this, read, looks) }
  setQuality(quality: Quality): Promise<void> {
    return this.alone(async () => {
      if (quality !== this.quality && this.lost <= 1) await this.choose(quality)
    })
  }
  private choose(quality: Quality): Promise<void> {
    this.quality = quality
    this.judge = quality === 'auto' ? new Judge() : null
    if (quality !== 'auto') return this.use(quality)
    const { width, height, ratio } = this.size, { level, scale } = guess(this.card ??= cardOf(this.renderer), width * height * ratio * ratio)
    note('card ' + this.card)
    return this.use(level, scale)
  }
  private async use(level: QualityLevel, scale = qualityLevels[level].scale): Promise<void> {
    note(`quality ${level}, scale ${scale}`)
    this.stats.quality = level
    this.settings = qualityLevels[level]
    this.scale = scale
    this.assets.anisotropy = this.settings.anisotropy
    this.assets.skip = this.settings.skip
    this.resized = true
    const shadows = this.light.shadow.prepare(this.renderer, this.settings.shadows), reflections = this.light.reflections.prepare(this.settings.reflections)
    // No level has shaders of its own, so nothing else has to be made again.
    if (this.ready && (shadows || reflections)) await this.light.prepare(this.renderer, this.scene, this.still)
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
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(full.width, full.height, false)
    this.stats.width = Math.max(1, Math.round(full.width * this.scale))
    this.stats.height = Math.max(1, Math.round(full.height * this.scale))
    this.graph.resize(this.renderer, this.stats, full)
  }

  compile(progress?: (done: number) => void): Promise<void> { return this.alone(() => this.lost ? this.build(progress) : awake(() => this.build(progress))) }
  private async build(progress: (done: number) => void = () => {}): Promise<void> {
    const { renderer, graph } = this
    // The size of the picture is known now.
    if (this.quality === 'auto') await this.choose('auto')
    this.fit()
    // Still objects keep their place, so their matrices are made once.
    this.still.traverse(object => { object.updateMatrix(); object.matrixAutoUpdate = false })
    this.scene.updateMatrixWorld(true)
    graph.look(this.still)
    // Hidden things and versions for far away need their pipelines and buffers too, or the first shot would wait for them.
    const changed: { object: Object3D; visible: boolean; culled: boolean }[] = [], switching: LOD[] = []
    for (const root of [this.scene, this.first, this.marks, this.late]) root.traverse(object => {
      changed.push({ object, visible: object.visible, culled: object.frustumCulled })
      object.visible = true
      object.frustumCulled = false
      if (object instanceof LOD && object.autoUpdate) { object.autoUpdate = false; switching.push(object) }
    })
    const view = this.view ?? somewhere(this.light.standpoints[0])
    try {
      this.aim(view)
      await timed('pipelines', rehearse(renderer, () => {
        this.light.rehearse(renderer, this.scene, this.still)
        graph.rehearse(renderer, this.settings)
      }, done => progress(0.8 * done)))
      // One real frame with everything in it uploads what is still missing.
      this.light.flashes.update(0, this.camera.position)
      this.light.shadow.draw(renderer, this.scene, this.still, 'moving')
      graph.draw(renderer, this.settings, 0, this.sharpen)
      await timed('whole picture', this.drained())
    } finally {
      for (const { object, visible, culled } of changed) { object.visible = visible; object.frustumCulled = culled }
      for (const object of switching) object.autoUpdate = true
      graph.forget()
    }
    note(`${renderer.info.memory.programs} programs`)
    progress(0.9)
    await timed('light', this.light.prepare(renderer, this.scene, this.still))
    this.ready = true
    progress(1)
  }
  private view: View | null = null

  render(from: View | (() => View), dt: number): void {
    if (this.lost > 1 || !this.ready || this.jobs) return
    const advice = this.calm && this.judge?.advise(this.stats.quality, this.scale)
    if (advice) void this.alone(() => this.use(advice.level, advice.scale))
    else this.draw(from, dt)
  }
  private draw(from: View | (() => View), dt: number): void {
    this.fit()
    const start = performance.now(), { renderer, light, scene, stats } = this
    const timed = !this.measuring && !this.profile
    if (timed) { this.measuring = true; this.timer.begin() }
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
    if (timed) void this.timer.end().then(result => {
      this.measuring = false
      // Without a timer only the pace of the pictures tells that the card is too slow.
      this.judge?.add(result ? result.delta : dt > 0.019 ? dt * 1000 : 5, dt * 1000)
      if (result) stats.gpu = stats.gpu === null ? result.delta : stats.gpu + (result.delta - stats.gpu) * 0.1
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
    this.light.air.eye.value.copy(camera.position)
    this.graph.lens.aim(camera, this.renderer.reversedDepthBuffer)
    this.graph.shake(motion.frame, true, camera, firstCamera)
  }

  /** Waits until the card has done everything it was asked. */
  private async drained(): Promise<void> { await this.graph.readPixel(this.renderer) }

  // The driver may take the card away, for example after a crash of another program. One new start is allowed.
  private recover(info: { message?: string; reason?: string | null; api?: string }): void {
    if (info.reason === 'destroyed' && this.lost > 1) return
    const reason = new Error(`The graphics device was lost${info.message ? '. ' + info.message : ''}`)
    if (++this.lost > 1) { this.options.onlost?.(reason); return }
    this.ready = false
    this.measuring = false
    this.renderer.onDeviceLost = () => {}
    // A job that waits for the lost device may never end.
    this.jobs = 0
    this.job = Promise.resolve()
    void this.alone(async () => {
      if (this.stats.backend === 'webgl2') await new Promise(done => this.canvas.addEventListener('webglcontextrestored', done, { once: true }))
      await this.start()
      await this.build()
    }).catch(error => { this.lost = 2; this.options.onlost?.(error instanceof Error ? error : reason) })
  }

  dispose(): void {
    this.lost = 2
    this.graph.dispose()
    this.light.dispose()
    this.assets.dispose()
    void this.renderer.dispose()
  }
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
