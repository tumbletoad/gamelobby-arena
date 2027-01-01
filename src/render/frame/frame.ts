// Everything between the scene and the screen, in the order in which it happens.
import {
  DepthTexture, FloatType, Group, HalfFloatType, LinearFilter, NearestFilter, RenderTarget, Scene, type MRTNode,
  type Object3D, type PerspectiveCamera, type WebGPURenderer
} from 'three/webgpu'
import { float, Fn, If, screenCoordinate, texture, uniform, uv, vec3, vec4 } from 'three/tsl'
import type { Light } from '../light/rig.ts'
import { decalLayers, DECALS, layers, markLayers } from '../material/lit.ts'
import type { QualitySettings } from '../quality.ts'
import type { Scalar, Vec2, Vec4 } from '../tsl.ts'
import { Bloom } from './bloom.ts'
import { Composite } from './composite.ts'
import { Contacts } from './contacts.ts'
import { Corners } from './corners.ts'
import { Finish } from './finish.ts'
import { FIRST, Lens } from './lens.ts'
import { Mirror } from './mirror.ts'
import { motion } from './motion.ts'
import { Output, type Curve } from './output.ts'
import { Packed } from './packed.ts'
import { Pass } from './pass.ts'
import { Temporal } from './temporal.ts'
import { Walls } from './walls.ts'

/** One drawing of a scene. */
interface Step {
  name: string
  scene: Scene
  camera: PerspectiveCamera
  target: RenderTarget
  layers: MRTNode | null
  kind: 'solid' | 'clear'
  layer: number
  needed(): boolean
}

/** What of the target is emptied before something is drawn into it. */
type Empty = 'all' | 'colour' | 'nothing'

export class Frame {
  readonly scene = named(new Scene(), 'World')
  readonly firstScene = named(new Scene(), 'First person')
  readonly marks = named(new Group(), 'Marks')
  readonly late = named(new Group(), 'Late')
  readonly lens: Lens
  readonly contacts: Contacts
  private readonly marksScene = named(new Scene(), 'Marks')
  private readonly lateScene = named(new Scene(), 'Late')
  /** Direct light, ambient light, and direction with movement. */
  private readonly world = new RenderTarget(1, 1, { count: 3, type: HalfFloatType, depthTexture: new DepthTexture(1, 1, FloatType), minFilter: NearestFilter, magFilter: NearestFilter })
  /**
   * The lit picture, with the depth of the world for transparent things. Two targets may share a depth texture, which knows its owner,
   * but never a colour texture. After a new size three.js would make that one again for each of them, and the first would keep the old one.
   */
  private readonly picture = new RenderTarget(1, 1, { type: HalfFloatType, depthTexture: this.world.depthTexture!, minFilter: NearestFilter, magFilter: NearestFilter })
  private readonly finished = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
  /** Lays down the depth of large walls and floors before anything is shaded. */
  private readonly walls = new Walls(this.world.depthTexture!)
  /** On WebGL 2 solid things are drawn here first. */
  private packed: Packed | null = null
  private readonly corners: Corners
  private readonly mirror: Mirror
  private readonly composite: Composite
  private readonly temporal: Temporal
  private readonly bloom = new Bloom()
  private readonly output: Output
  private readonly copySource
  private readonly copy: Pass
  /** Part of the way between two frames that smears, 0 to 1. */
  readonly blur = uniform(0)
  /** The end of the simple way. */
  private readonly finish: Finish
  private readonly steps: Record<'world' | 'decals' | 'first' | 'marks' | 'glass' | 'firstGlass' | 'late', Step>
  private readonly light: Light
  private readonly camera: PerspectiveCamera
  /** Draws one part of the picture. `tools/stage/clock.ts` puts itself here to time each. */
  measure: (part: string, draw: () => void) => void = (_, draw) => draw()

  constructor(light: Light, camera: PerspectiveCamera, firstCamera: PerspectiveCamera, first: Object3D, curve?: Curve) {
    this.light = light
    this.camera = camera
    const { world } = this
    const [direct, ambient, velocity] = world.textures as [any, any, any]
    direct.name = 'output'
    ambient.name = 'ambient'
    velocity.name = 'velocity'
    world.depthTexture!.name = 'Depth'
    this.picture.texture.name = 'Picture'
    this.finished.texture.name = 'Finished'

    this.lens = new Lens(world.depthTexture!, this.finished.texture, this.picture.texture)
    this.corners = new Corners(this.lens, velocity, light.shadow)
    this.mirror = new Mirror(this.lens, direct, ambient, velocity, light)
    this.composite = new Composite(this.lens, direct, ambient, this.corners, this.mirror, light.air)
    this.temporal = new Temporal(this.lens, this.picture.texture, velocity)
    this.output = new Output(curve)
    this.finish = new Finish(this.picture.texture, this.output)
    this.copySource = texture(this.finished.texture)
    this.copy = new Pass('Copy', smear(this.lens, this.copySource, texture(velocity), this.blur as unknown as Scalar))

    this.contacts = new Contacts(this.lens, this.marks, this.scene)
    this.marksScene.add(this.marks)
    this.lateScene.add(this.late)
    this.firstScene.add(first)
    for (const scene of [this.scene, this.firstScene, this.marksScene, this.lateScene]) scene.matrixWorldAutoUpdate = false
    const { scene, firstScene, marksScene, lateScene, picture, finished } = this
    const held = () => first.visible && first.children.length > 0, always = () => true
    this.steps = {
      world: { name: 'world', scene, camera, target: world, layers, kind: 'solid', layer: 0, needed: always },
      decals: { name: 'decals', scene, camera, target: world, layers: decalLayers, kind: 'clear', layer: DECALS, needed: () => this.has.decals },
      first: { name: 'first person', scene: firstScene, camera: firstCamera, target: world, layers, kind: 'solid', layer: 0, needed: held },
      marks: { name: 'marks', scene: marksScene, camera, target: world, layers: markLayers, kind: 'clear', layer: 0, needed: () => shown(this.marks) },
      glass: { name: 'glass', scene, camera, target: picture, layers: null, kind: 'clear', layer: 0, needed: () => this.clear.some(visible) },
      firstGlass: { name: 'first person glass', scene: firstScene, camera: firstCamera, target: picture, layers: null, kind: 'clear', layer: 0, needed: () => held() && this.firstClear.some(visible) },
      late: { name: 'late', scene: lateScene, camera, target: finished, layers: null, kind: 'clear', layer: 0, needed: () => shown(this.late) }
    }
  }
  private readonly has = { decals: false }
  private clear: Object3D[] = []
  private firstClear: Object3D[] = []
  /** Those that show the world behind them bent, such as water. */
  private bending: Object3D[] = []

  /** Draws solid things into one target of whole numbers. Call it before the first size. */
  pack(): void {
    this.packed ??= new Packed(this.world.depthTexture!)
    this.steps.world.target = this.steps.first.target = this.packed.target
  }

  /** `drawn` is the size of the world, `full` that of the finished picture. */
  resize(renderer: WebGPURenderer, drawn: { width: number; height: number }, full: { width: number; height: number }, simple: boolean): void {
    const { width, height } = drawn, own = [this.world, ...this.packed ? [this.packed.target] : []], sharing = simple ? [this.picture] : [...own, this.picture]
    // What only the full way draws into takes no memory in the simple one, and the other way round.
    const nothing = { width: 1, height: 1 }, part = simple ? nothing : drawn, whole = simple ? nothing : full, last = simple ? drawn : nothing
    // three.js makes everything of the target that owns the depth. After a change of the owner each target has to look for the depth again.
    const depth = this.world.depthTexture!, owner = simple ? this.picture : this.world, moved = depth.renderTarget !== owner
    depth.renderTarget = owner
    if (moved) for (const target of [...own, this.picture]) target.dispose()
    for (const target of own) target.setSize(part.width, part.height)
    this.picture.setSize(width, height)
    this.walls.resize(renderer, width, height, moved)
    this.lens.resize(width, height)
    this.corners.resize(part.width, part.height)
    this.mirror.resize(part.width, part.height)
    this.finished.setSize(whole.width, whole.height)
    this.temporal.resize(whole.width, whole.height)
    this.bloom.resize(whole.width, whole.height)
    this.finish.resize(last.width, last.height)
    // Before its first use three.js clears the depth of a target. That has to happen before the world is drawn into it.
    for (const target of [...sharing, this.walls.target]) {
      renderer.setRenderTarget(target)
      renderer.clear()
    }
    renderer.setRenderTarget(null)
  }

  /** Looks up what kinds of things there are. */
  look(still: Object3D): void {
    this.walls.build(still)
    const clear = (root: Object3D) => {
      const found: Object3D[] = []
      root.traverse(object => {
        const material = (object as any).material
        if (material && [material].flat().some(part => part.transparent) && !object.layers.isEnabled(DECALS)) found.push(object)
      })
      return found
    }
    this.clear = clear(this.scene)
    this.firstClear = clear(this.firstScene)
    this.bending = this.clear.filter(object => [(object as any).material].flat().some(part => part.looksThrough))
    this.has.decals = false
    this.scene.traverse(object => { if (object.layers.isEnabled(DECALS)) this.has.decals = true })
  }
  /** Every pass of a frame. The smoothing has one for each half of its history. */
  rehearse(renderer: WebGPURenderer, settings: QualitySettings): void {
    this.draw(renderer, settings, 0, 0)
    if (!settings.simple) this.temporal.draw(renderer)
  }

  /** All but the last step, which puts the picture on the screen, also works unseen. */
  draw(renderer: WebGPURenderer, settings: QualitySettings, frame: number, sharpen: number, seen = true): void {
    if (settings.simple) return this.drawSimple(renderer, sharpen, seen)
    const { lens, steps, measure, light } = this
    const detailed = settings.occlusion[0] > 0 || settings.shafts > 0
    light.shadow.turn.value = frame % 64 * 0.618034 % 1
    lens.align(true)
    // The nearest things come first, so that little is shaded that something else covers later.
    let empty: Empty = 'all'
    measure('walls', () => { if (this.walls.draw(renderer, this.camera)) empty = 'colour' })
    if (steps.first.needed()) measure('hands', () => { this.run(renderer, steps.first, empty); empty = 'nothing' })
    measure('world', () => this.run(renderer, steps.world, empty))
    measure('decals', () => {
      this.packed?.spread(renderer, this.world)
      this.run(renderer, steps.decals)
      lens.measure(renderer)
    })
    if (steps.marks.needed()) measure('marks', () => this.run(renderer, steps.marks))
    if (detailed) {
      this.corners.set(settings.occlusion, settings.shafts)
      measure('corners', () => this.corners.draw(renderer, frame))
    }
    if (settings.mirror) measure('mirror', () => this.mirror.draw(renderer, settings.mirror, frame))
    measure('composite', () => this.composite.draw(renderer, this.picture, detailed, settings.mirror > 0))
    const bends = settings.refraction && this.bending.some(visible)
    lens.clear.value = bends ? 1 : 0
    if (bends) measure('through', () => lens.keep(renderer))
    measure('glass', () => { this.run(renderer, steps.glass); this.run(renderer, steps.firstGlass) })
    let done!: RenderTarget
    measure('temporal', () => { done = this.temporal.draw(renderer) })
    if (steps.late.needed() || this.blur.value > 0) {
      const before = done
      measure('late', () => {
        // The finished picture stays as it is for the next frame. Late effects are drawn on a copy.
        this.copySource.value = lens.picture = before.texture
        lens.align(false)
        this.copy.draw(renderer, this.finished)
        this.straight(true)
        this.run(renderer, steps.late)
        this.straight(false)
      })
      done = this.finished
    }
    if (settings.bloom) measure('bloom', () => this.bloom.draw(renderer, done.texture))
    this.output.set(light.picture)
    if (seen) measure('output', () => this.output.draw(renderer, done.texture, settings.bloom ? this.bloom.texture : null, sharpen))
  }
  /** Everything into one picture, with its light and haze already in it. */
  private drawSimple(renderer: WebGPURenderer, sharpen: number, seen: boolean): void {
    const { lens, picture: target, measure } = this, plain = (step: Step): Step => ({ ...step, target, layers: null })
    const { world, first, decals, marks, glass, firstGlass, late } = this.steps
    lens.align(true)
    lens.clear.value = 0
    let empty: Empty = 'all'
    measure('walls', () => { if (this.walls.draw(renderer, this.camera)) empty = 'colour' })
    if (first.needed()) measure('hands', () => { this.run(renderer, plain(first), empty); empty = 'nothing' })
    measure('world', () => this.run(renderer, plain(world), empty))
    measure('decals', () => { this.run(renderer, plain(decals)); lens.measure(renderer) })
    if (marks.needed()) measure('marks', () => this.run(renderer, plain(marks)))
    measure('glass', () => { this.run(renderer, plain(glass)); this.run(renderer, plain(firstGlass)) })
    if (late.needed()) measure('late', () => {
      // Dense air shows a bent copy of what lies behind it.
      lens.keep(renderer)
      lens.useCopy()
      this.run(renderer, plain(late))
    })
    this.output.set(this.light.picture)
    if (seen) measure('output', () => this.finish.draw(renderer, sharpen))
  }
  forget(): void { this.temporal.forget() }
  /** Resolves when the card has finished everything before it. */
  async readPixel(renderer: WebGPURenderer): Promise<void> { await renderer.readRenderTargetPixelsAsync(this.picture, 0, 0, 1, 1) }

  /** Takes the sub-pixel shift out of the camera and puts it back. */
  private straight(on: boolean): void {
    const { elements } = this.camera.projectionMatrix, { jitter, size } = this.lens, sign = on ? 1 : -1
    elements[8]! += sign * 2 * jitter.value.x * size.value.z
    elements[9]! -= sign * 2 * jitter.value.y * size.value.w
  }
  /** Shifts a camera by a part of a pixel, for `frame`. */
  shake(frame: number, on: boolean, ...cameras: PerspectiveCamera[]): void {
    const { jitter, size } = this.lens
    if (on) this.lens.shift(frame, Math.min(32, Math.max(8, Math.round(8 * (this.finished.width / size.value.x) ** 2))))
    else jitter.value.set(0, 0)
    for (const camera of cameras) {
      camera.projectionMatrix.elements[8]! -= 2 * jitter.value.x * size.value.z
      camera.projectionMatrix.elements[9]! += 2 * jitter.value.y * size.value.w
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    }
  }

  private run(renderer: WebGPURenderer, step: Step, empty: Empty = 'nothing'): void {
    if (!step.needed()) return
    this.enter(renderer, step, empty)
    renderer.render(step.scene, step.camera)
    this.leave(renderer)
  }
  private enter(renderer: WebGPURenderer, step: Step, empty: Empty): void {
    renderer.setRenderTarget(step.target)
    renderer.setMRT(step.layers)
    renderer.opaque = step.kind === 'solid'
    renderer.transparent = step.kind === 'clear'
    renderer.autoClear = empty !== 'nothing'
    renderer.autoClearDepth = empty === 'all'
    step.camera.layers.set(step.layer)
    motion.use(step.camera === this.camera ? motion.world : motion.first)
  }
  private leave(renderer: WebGPURenderer): void {
    renderer.setMRT(null)
    renderer.setRenderTarget(null)
    renderer.opaque = renderer.transparent = renderer.autoClear = renderer.autoClearDepth = true
  }

  dispose(): void {
    for (const part of [this.world, this.picture, ...this.packed ? [this.packed] : [], this.walls, this.contacts, this.lens, this.finished, this.corners, this.mirror, this.composite, this.temporal, this.bloom, this.output, this.finish, this.copy]) part.dispose()
  }
}

/** Copies the picture, smeared along its movement when `amount` says so. The tool in the hands stays sharp. */
function smear(lens: Lens, picture: any, movement: any, amount: Scalar): Vec4 {
  return Fn(() => {
    const at = uv() as unknown as Vec2, color = picture.sample(at).level(float(0)).rgb.toVar()
    If(amount.greaterThan(0), () => {
      const way = movement.sample(at).level(float(0)).zw.mul(amount).toConst(), length = way.length().max(1e-6).toConst()
      const step = way.mul(length.min(0.035).div(length)).div(9).toConst()
      const shake = screenCoordinate.x.mul(0.06711056).add(screenCoordinate.y.mul(0.00583715)).fract().mul(52.9829189).fract().sub(0.5).toConst()
      const sum = vec3(0).toVar(), total = float(0).toVar()
      If(lens.distance(at).greaterThan(FIRST), () => {
        for (let i = -4; i <= 4; i++) {
          const other = at.add(step.mul(shake.add(i)) as Vec2).toConst(), share = lens.distance(other).greaterThan(FIRST).select(float(1), float(0)).toConst()
          sum.addAssign(picture.sample(other).level(float(0)).rgb.mul(share))
          total.addAssign(share)
        }
        color.assign(sum.div(total.max(1)))
      })
    })
    return vec4(color, 1)
  })() as unknown as Vec4
}
const named = <T extends Object3D>(object: T, name: string): T => { object.name = name; return object }
const shown = (group: Group) => group.visible && group.children.some(child => child.visible)
function visible(object: Object3D): boolean {
  for (let at: Object3D | null = object; at; at = at.parent) if (!at.visible) return false
  return true
}
