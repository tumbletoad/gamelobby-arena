// All light of one place: sun, sky, haze, probes, reflections and flashes. Every material reads it through one lighting node.
// There are no three.js lights in the scene, so the number of lights never changes a shader.
import { Box3, Color, LightingModel, LightingNode, PhysicalLightingModel, Vector3, type ColorRepresentation, type NodeBuilder, type Object3D, type Scene, type Texture, type WebGPURenderer } from 'three/webgpu'
import {
  cameraPosition, cameraViewMatrix, cameraWorldMatrix, diffuseContribution, Fn, If, int, Loop, mix, normalView, normalWorld, normalWorldGeometry, positionViewDirection, positionWorld, property, roughness, specularColor,
  specularColorBlended, vec3, vec4
} from 'three/tsl'
import { packGloss } from '../frame/mirror.ts'
import { tools } from '../tools.ts'
import { luminance, rgb, shared, simply, type Scalar, type Vec3 } from '../tsl.ts'
import { Air, type AirLook } from './air.ts'
import { Flashes } from './flashes.ts'
import { gather, gridOf, type GatherArea } from './gather.ts'
import { Reflections, REFLECTION_SPOTS, type ReflectionSpot } from './reflections.ts'
import { SunShadow } from './shadow.ts'
import { Sky, type SkyLook } from './sky.ts'
import { readProbes, Volume, writeProbes, type ProbeGrid } from './volume.ts'

/** The look of a place. Angles are in degrees. Colours are linear or CSS colours. */
export interface Environment {
  sun: {
    /** 0 stands over -Z, 90 over +X. */
    azimuth: number
    elevation: number
    color: ColorRepresentation
    /** Light on a surface that faces the sun. A white wall in full sun has the brightness power / pi. */
    power: number
    /** Width of shadow edges. 1 is a clear sky, 3 a sun behind thin cloud. */
    softness?: number
  }
  sky?: Partial<Omit<SkyLook, 'ground' | 'cloudColor'>> & { ground?: ColorRepresentation; cloudColor?: ColorRepresentation }
  air?: Partial<Omit<AirLook, 'tint'>> & { tint?: ColorRepresentation }
  picture?: Partial<PictureLook>
  /** Everything that throws or receives sun shadows. The still objects by default. */
  bounds?: { min: [number, number, number]; max: [number, number, number] }
}
export interface PictureLook {
  exposure: number
  /** 1 keeps the contrast of the film curve. */
  contrast: number
  saturation: number
  /** Tint of dark and bright parts. White is neutral. */
  shadows: ColorRepresentation
  highlights: ColorRepresentation
  bloom: number
}
export const neutralPicture: PictureLook = { exposure: 1, contrast: 1, saturation: 1, shadows: '#ffffff', highlights: '#ffffff', bloom: 0.05 }

/** What a map or an effect may change. */
export interface LightRig {
  /** Sun, sky, haze and picture. Takes effect with the next `compile()` or `refresh()`. */
  set(environment: Environment): void
  /** Indirect light for moving objects, and for still ones without a light map. A `.probes` file or its content. */
  probes(grid: ProbeGrid | ArrayBuffer): void
  /**
   * Indirect light that the engine collects itself. That takes seconds, so a finished map brings it along as `file`.
   * `node tools/stage/probes.mjs <map>` writes it. Without a file, or with one for another area, `compile()` collects.
   */
  gather(area: GatherArea, bounces?: number, file?: ArrayBuffer | null): void
  /** Places where reflections are taken. At most 15. */
  spots(spots: readonly ReflectionSpot[]): void
  /**
   * Gives still objects baked light. The texture holds outgoing light of a white surface (irradiance / pi) in the second UV set,
   * with sky and bounced light but without direct sun.
   */
  map(root: Object3D, texture: Texture, scale?: number): void
  /** Draws the still shadows, the sky and the reflections again, for example after a wall was removed. */
  refresh(): Promise<void>
  /** A short light. Returns a handle to move it, to change its power or to end it. */
  flash(at: Vector3, flash: { radius?: number; color?: ColorRepresentation; power?: number; life?: number }): { move(at: Vector3): void; dim(power: number): void; end(): void }
  /** Points at the sun. */
  readonly towardsSun: Readonly<Vector3>
}

/** From a surface to the camera, in the space of the world. */
const towardsEye = (Fn(() => cameraPosition.sub(positionWorld).normalize()) as any).once()().toVar('towardsEye') as Vec3
/** Strength and roughness of the reflection, packed. Zero where a pixel mirrors nothing. */
export const glossPart = property('float', 'glossPart') as unknown as Scalar
/** The part of the outgoing light that small-scale occlusion may darken. Written by lit materials, read by the frame. */
export const ambientPart = property('vec3', 'ambientPart') as unknown as Vec3

export class Light implements LightRig {
  readonly direction = shared(new Vector3(0, 1, 0))
  readonly color = shared(new Color())
  readonly shadow = new SunShadow()
  readonly volume = new Volume()
  readonly reflections = new Reflections()
  readonly flashes = new Flashes()
  readonly sky = new Sky()
  readonly air = new Air(this.reflections, this.volume, this.direction as unknown as Vec3, rgb(this.color))
  picture: PictureLook = { ...neutralPicture }
  onmap: (root: Object3D, texture: Texture, scale: number) => void = () => {}
  onrefresh: () => Promise<void> = async () => {}
  private environment: Environment = { sun: { azimuth: 30, elevation: 45, color: '#ffffff', power: 3 } }
  private places: readonly ReflectionSpot[] = []
  private hasProbes = false
  /** Set until the light of the place has been collected. */
  private area: { area: GatherArea; bounces: number } | null = null

  /** Moves the eye. */
  aim(eye: { x: number; y: number; z: number }): void { this.air.aim(eye); this.reflections.aim(eye) }
  get towardsSun(): Vector3 { return this.direction.value }
  /** Places inside the map, for measuring. */
  get standpoints(): readonly [number, number, number][] { return this.places.map(({ at }) => at) }

  set(environment: Environment): void {
    this.environment = environment
    const { sun, air } = environment
    const azimuth = sun.azimuth * Math.PI / 180, elevation = sun.elevation * Math.PI / 180
    this.direction.value.set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation))
    this.color.value.set(sun.color).multiplyScalar(sun.power)
    this.shadow.softness.value = sun.softness ?? 1
    this.air.set({ density: 0.003, height: 30, base: 0, glow: 0.5, ...air, tint: new Color(air?.tint ?? '#ffffff') })
    this.picture = { ...neutralPicture, ...environment.picture }
  }
  probes(grid: ProbeGrid | ArrayBuffer): void {
    this.volume.set(grid instanceof ArrayBuffer ? readProbes(grid) : grid)
    this.hasProbes = true
  }
  gather(area: GatherArea, bounces = 3, file: ArrayBuffer | null = null): void {
    this.area = { area, bounces }
    this.hasProbes = false
    if (!file || tools().probes) return
    const grid = readProbes(file), wanted = gridOf(area), same = (['size', 'origin', 'spacing'] as const).every(key => grid[key].every((value, i) => Math.abs(value - wanted[key][i]!) < 1e-3))
    if (!same) return
    this.probes(grid)
    this.area = null
  }
  spots(spots: readonly ReflectionSpot[]): void {
    // Small rooms come first, so they win over the hall around them.
    const volume = ({ min, max }: ReflectionSpot) => (max[0] - min[0]) * (max[1] - min[1]) * (max[2] - min[2])
    this.places = [...spots].sort((a, b) => volume(a) - volume(b)).slice(0, REFLECTION_SPOTS)
  }
  map(root: Object3D, texture: Texture, scale = 1): void { this.onmap(root, texture, scale) }
  refresh(): Promise<void> { return this.onrefresh() }
  flash(at: Vector3, { radius = 6, color = '#ffd9a0', power = 6, life = 0.08 }: { radius?: number; color?: ColorRepresentation; power?: number; life?: number }) {
    return this.flashes.add(at, { radius, color: new Color(color), power, life })
  }

  /** Every kind of picture that `prepare` and a frame take for the light. */
  rehearse(renderer: WebGPURenderer, scene: Scene, still: Object3D): void {
    this.outside(renderer, still)
    this.shadow.draw(renderer, scene, still, 'still')
    this.shadow.draw(renderer, scene, still, 'moving')
    this.only(scene, this.sky.mesh, still)
    this.reflections.draw(renderer, scene, 0, undefined, 1)
    this.show()
  }
  /** The sky, and how the sun looks at the place. */
  private outside(renderer: WebGPURenderer, still: Object3D): Color {
    const { sun, sky, bounds: box } = this.environment
    const look: SkyLook = { brightness: 1, haze: 1.5, clouds: 0, streaks: 0, ...sky, cloudColor: new Color(sky?.cloudColor ?? '#c8d0d4'), ground: new Color(sky?.ground ?? '#4a4a46') }
    const disc = this.color.value.clone().multiplyScalar(60 / Math.max(1, (sun.softness ?? 1) ** 4))
    this.sky.draw(renderer, this.direction.value, new Vector3(disc.r, disc.g, disc.b), look)
    const bounds = box ? new Box3(new Vector3(...box.min), new Vector3(...box.max)) : new Box3().setFromObject(still)
    if (bounds.isEmpty()) bounds.set(new Vector3(-10, -1, -10), new Vector3(10, 8, 10))
    this.shadow.fit(renderer, bounds, this.direction.value)
    return disc
  }

  /** Draws everything that does not change from frame to frame. */
  async prepare(renderer: WebGPURenderer, scene: Scene, still: Object3D): Promise<void> {
    const disc = this.outside(renderer, still)
    this.shadow.draw(renderer, scene, still, 'still')
    this.shadow.draw(renderer, scene, still, 'moving')
    this.sky.discColor.value.set(0, 0, 0)

    // The sky comes first. The haze and every open place use it.
    this.reflections.use(1)
    const sky = await this.take(renderer, scene, 0, [this.sky.mesh]), world = [this.sky.mesh, still]
    // Collected light starts from darkness, where only the sun and the sky itself shine.
    if (!this.hasProbes) this.volume.set({ size: [1, 1, 1], origin: [0, 0, 0], spacing: [1000, 1000, 1000], data: this.area ? new Uint16Array(12) : sky })
    // Each round adds one more bounce of light.
    if (this.area) {
      let grid!: ProbeGrid
      this.only(scene, ...world)
      for (let bounce = 0; bounce < this.area.bounces; bounce++) this.volume.set(grid = await gather(renderer, scene, this.area.area, (x, y, z) => this.aim({ x, y, z })))
      this.show()
      this.hasProbes = true
      this.area = null
      const { probes } = tools()
      if (probes) probes(writeProbes(grid))
      else console.warn('This place collects its light at every start, which takes seconds. node tools/stage/probes.mjs writes it to a file.')
    }
    for (const [index, spot] of this.places.entries()) {
      const [x, y, z] = spot.at
      this.aim({ x, y, z })
      await this.take(renderer, scene, index + 1, world, spot)
    }
    this.reflections.use(this.places.length + 1)
    this.sky.discColor.value.set(disc.r, disc.g, disc.b)
  }

  /** The game goes on while the card is asked for the result, and shows its runners again. So the rest is hidden only while the picture is taken. */
  private take(renderer: WebGPURenderer, scene: Scene, index: number, kept: Object3D[], spot?: ReflectionSpot): Promise<Uint16Array> {
    this.only(scene, ...kept)
    try { return this.reflections.take(renderer, scene, index, spot) } finally { this.show() }
  }

  private hidden: Object3D[] = []
  /** Hides everything else in the scene until `show`. */
  private only(scene: Scene, ...kept: Object3D[]): void {
    this.hidden = scene.children.filter(child => child.visible && !kept.includes(child))
    for (const child of this.hidden) child.visible = false
  }
  /** Shows what `prepare` has hidden, also when it could not finish. */
  show(): void { for (const child of this.hidden.splice(0)) child.visible = true }

  dispose(): void {
    this.shadow.dispose()
    this.reflections.dispose()
    this.sky.dispose()
  }
}

/**
 * Keeps the part of the light that occlusion may darken apart, when the frame asks for it.
 * The simple way takes shorter sums for highlights and reflections. After Brian Karis, "Physically Based Shading on Mobile".
 */
export class SplitLightingModel extends PhysicalLightingModel {
  /** Part of the surroundings that the surface mirrors. */
  private mirrored: Vec3 | null = null

  override start(builder: NodeBuilder): void {
    if (!simply(builder)) return super.start(builder)
    const facing = normalWorld.dot(towardsEye).clamp(0, 1)
    const r = roughness.mul(vec4(-1, -0.0275, -0.572, 0.022)).add(vec4(1, 0.0425, 1.04, -0.04)).toConst()
    const a = r.x.mul(r.x).min(facing.mul(-9.28).exp2()).mul(r.x).add(r.y).toConst()
    this.mirrored = rgb(specularColorBlended).mul(a.mul(-1.04).add(r.z)).add(a.mul(1.04).add(r.w)).toConst()
    LightingModel.prototype.start.call(this, builder)
  }
  override direct(light: any, builder: NodeBuilder): void {
    if (!simply(builder)) return (super.direct as any)(light, builder)
    // Here directions stay in the space of the world, which saves turning them.
    const { lightDirection, lightColor, reflectedLight } = light
    const arrives = normalWorld.dot(lightDirection).clamp(0, 1).mul(lightColor).div(Math.PI).toConst()
    const across = normalWorld.dot(towardsEye.add(lightDirection).normalize()).clamp(0, 1), square = roughness.pow2().pow2().toConst()
    const spread = across.mul(across).mul(square.sub(1)).add(1)
    reflectedLight.directDiffuse.addAssign(arrives.mul(diffuseContribution))
    reflectedLight.directSpecular.addAssign(arrives.mul(rgb(specularColorBlended)).mul(roughness.mul(0.25).add(0.25)).mul(square).div(spread.mul(spread)))
  }
  override indirect(builder: NodeBuilder): void {
    if (!simply(builder)) return super.indirect(builder)
    const { ambientOcclusion, irradiance, radiance, reflectedLight } = builder.context as any
    reflectedLight.indirectDiffuse.addAssign(irradiance.mul(diffuseContribution).div(Math.PI).mul(ambientOcclusion))
    reflectedLight.indirectSpecular.addAssign(radiance.mul(this.mirrored!).mul(ambientOcclusion))
  }
  override finish(builder: NodeBuilder): void {
    super.finish(builder)
    if (!builder.renderer.getMRT()?.has('ambient')) return
    const { reflectedLight, outgoingLight } = builder.context as any
    // A polished surface shows a sharp picture of its surroundings, which nearby corners hardly hide.
    const part = reflectedLight.indirectDiffuse.add(reflectedLight.indirectSpecular.mul(roughness.smoothstep(0.05, 0.6))).toVar()
    ambientPart.assign(part)
    const edge = normalView.dot(positionViewDirection).clamp(0, 1).oneMinus().pow(5), f0 = luminance(specularColor as unknown as Vec3)
    glossPart.assign(packGloss(mix(f0, f0.max(roughness.oneMinus().mul(0.9)), edge), roughness as unknown as Scalar))
    outgoingLight.assign(outgoingLight.sub(part).max(0))
  }
}

/** Adds the light of the rig to a material. `baked` is the light map as irradiance / pi. */
export class RigNode extends LightingNode {
  private readonly rig: Light
  private readonly baked: Vec3 | null
  private readonly occlusion: Scalar | null
  private readonly corner: Scalar | null
  constructor(rig: Light, baked: Vec3 | null, occlusion: Scalar | null, corner: Scalar | null = null) {
    super()
    this.rig = rig
    this.baked = baked
    this.occlusion = occlusion
    this.corner = corner
  }

  override setup(builder: NodeBuilder): null {
    const { rig } = this
    const context = builder.context as any
    const { lightingModel, reflectedLight, irradiance, radiance } = context
    const face = normalWorldGeometry.toConst(), normal = normalWorld.toConst()
    const simple = simply(builder), turned = (direction: Vec3): Vec3 => simple ? direction : cameraViewMatrix.transformDirection(direction).toConst()
    const direct = (direction: Vec3, lightColor: Vec3) => lightingModel.direct({ lightDirection: turned(direction), lightColor, reflectedLight, lightNode: this }, builder)

    direct(vec3(rig.direction), rgb(rig.color).mul(rig.shadow.visibility(positionWorld, face, vec3(rig.direction))).toConst())

    Loop({ start: int(0), end: int(rig.flashes.count), type: 'int', condition: '<' }, ({ i }) => {
      const place = rig.flashes.row(i.mul(2)).toConst()
      const way = place.xyz.sub(positionWorld).toConst(), distance = way.length().toConst()
      const reach = distance.mul(place.w).toConst()
      If(reach.lessThan(1), () => {
        const fade = reach.pow(4).oneMinus().pow(2).div(distance.mul(distance).add(0.05))
        direct(way.div(distance.max(1e-3)).toConst(), rig.flashes.row(i.mul(2).add(1)).xyz.mul(fade).toConst())
      })
    })

    // The simple way leaves the probes out where a light map is, and lets the relief take its light from above.
    const around = this.baked && simple ? null : rig.volume.sample(positionWorld, face)
    const probe = around ? around.irradiance(normal).toConst() : vec3(0)
    let indirect: Vec3 = probe
    if (this.baked && !around) indirect = this.baked.mul(Math.PI).mul(normal.sub(face).dot(vec3(0.3, 0.75, 0.4)).add(1).clamp(0.4, 1.6)).toConst()
    else if (this.baked && around) {
      // A light map knows how much light arrives. The probes know from where, which brings out the normal map.
      const relief = luminance(probe).div(luminance(around.irradiance(face)).max(1e-4)).clamp(0.4, 1.8)
      indirect = this.baked.mul(Math.PI).mul(relief).toConst()
    }
    irradiance.addAssign(indirect)
    if (this.occlusion) context.ambientOcclusion.mulAssign(this.occlusion)
    if (this.corner && !this.baked) context.ambientOcclusion.mulAssign(this.corner)

    const reflected = simple ? towardsEye.negate().reflect(normal) : positionViewDirection.negate().reflect(normalView).transformDirection(cameraWorldMatrix)
    const towards = mix(reflected, normal, roughness.pow2().pow2()), mirror = (simple ? towards : towards.normalize()).toConst()
    const ambient: Scalar = luminance(this.baked ?? around!.mean).max(1e-4)
    const reflection = rig.reflections.sample(positionWorld, mirror, roughness as unknown as Scalar, ambient)
    radiance.addAssign(this.corner && this.baked ? reflection.mul(this.corner) : reflection)
    return null
  }
}
export type { GatherArea, ProbeGrid, ReflectionSpot }
