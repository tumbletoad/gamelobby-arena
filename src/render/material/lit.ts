// The base of every solid material. It takes its light from the rig and writes what the frame needs besides colour.
import {
  BlendMode, CustomBlending, MaterialBlending, MeshStandardNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, ZeroFactor,
  type NodeBuilder
} from 'three/webgpu'
import { float, mrt, normalView, output, positionWorld, property, vec4 } from 'three/tsl'
import { lively, stirred, travel } from '../frame/motion.ts'
import { pack } from '../frame/packed.ts'
import { ambientPart, glossPart, RigNode, SplitLightingModel, type Light } from '../light/rig.ts'
import type { Scalar, Vec3, Vec4 } from '../tsl.ts'
import type { Own } from './own.ts'
import { gatherNumbers, watch } from './steady.ts'

/** 0 to 1. A high value makes temporal smoothing follow quickly, for things a player aims at. Above zero it keeps no lines of the past. */
export const urgency = property('float', 'urgency') as unknown as Scalar

/** The layer of three.js that holds decals, so the frame can draw them after the surfaces they lie on. */
export const DECALS = 1

const anyNode = float(0)

export class LitMaterial extends MeshStandardNodeMaterial {
  /** Light map as irradiance / pi. */
  baked: Vec3 | null = null
  urgencyNode: Scalar | null = null
  /** Part of the light around it that a corner of the model receives. A light map knows that already, so there it only darkens reflections. */
  cornerNode: Scalar | null = null
  /** Has holes, so its shadow is a thin one. */
  sheer = false
  /** What stands for it far away and lets light through. `dress` draws both. */
  beyond: LitMaterial | null = null
  private readonly rig: Light
  /** Numbers and pictures that its shader reads from it, so that others can share the shader. */
  own: Own | null = null
  /**
   * three.js looks for nodes among the properties of a material. Without one it takes a still object for unchanged and leaves its textures as they were,
   * also when the light has replaced its shadows, probes or reflections. One for all, because materials with the same nodes share their shader.
   */
  readonly lightNode = anyNode

  constructor(rig: Light) {
    super()
    this.rig = rig
  }
  /** three.js makes the copy without arguments, which would leave it without light. */
  override clone(): this { return new (this.constructor as new (rig: Light) => this)(this.rig).copy(this) }
  override setup(builder: NodeBuilder): void {
    gatherNumbers(this)
    super.setup(builder)
  }
  override setupObserver(builder: NodeBuilder) { return watch(super.setupObserver(builder)) }
  override setupLightingModel() { return new SplitLightingModel() }
  override setupMaterialLightings(builder: NodeBuilder) {
    if (this.urgencyNode) urgency.assign(this.urgencyNode)
    const occlusion = (builder.context as any).ambientOcclusion
    return [new RigNode(this.rig, this.baked, occlusion ?? null, this.cornerNode)] as any
  }
  /** Solid surfaces get their haze from the frame. Reflections and transparent things add it here. */
  override setupFog(builder: NodeBuilder, color: any) {
    if (builder.renderer.getMRT()?.has('ambient')) return color
    return vec4(this.rig.air.apply(color.rgb, positionWorld as unknown as Vec3, color.a), color.a)
  }
}

/** What the main pass writes: direct light, light that corners may darken, and direction with movement. A target takes the outputs that carry the names of its textures. */
const written = { output: vec4(output.rgb, urgency.max(lively.max(stirred).mul(0.1))), ambient: vec4(ambientPart, glossPart), velocity: vec4(normalView.xy as any, travel) }
export const layers = mrt({ ...written, whole: pack(written.output as unknown as Vec4, written.ambient as unknown as Vec4, written.velocity as unknown as Vec4) })
/** Decals and marks cover both kinds of light. Materials that know nothing of this darken the ambient light by their alpha. */
const covered = vec4(ambientPart.mul(output.a), output.a)
export const decalLayers = mrt({ output, ambient: covered, velocity: vec4(normalView.xy as any, travel) }).setBlendMode('ambient', new BlendMode(MaterialBlending))
/** A mark has no movement of its own. Under its blending an empty value leaves what is there. */
export const markLayers = mrt({ output, ambient: covered, velocity: vec4(0) }).setBlendMode('ambient', new BlendMode(MaterialBlending)).setBlendMode('velocity', new BlendMode(MaterialBlending))
/** Blending for things that lie on a surface. The alpha of the picture steers temporal smoothing, so it stays as it is. */
export const overlay = {
  transparent: true, depthWrite: false, premultipliedAlpha: true, blending: CustomBlending,
  blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor
} as const
