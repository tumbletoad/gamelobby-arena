// Glass. Its reflections keep their full strength, however clear it is.
import { Color, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, ZeroFactor, type ColorRepresentation, type NodeBuilder } from 'three/webgpu'
import { diffuseColor, float, normalView, positionViewDirection, vec4 } from 'three/tsl'
import type { Light } from '../light/rig.ts'
import { SplitLightingModel } from '../light/rig.ts'
import type { Scalar, Vec3 } from '../tsl.ts'
import { LitMaterial } from './lit.ts'
import { Places } from './own.ts'

export interface GlassLook {
  /** Colour of the light it scatters. Old and thick glass is a little green. */
  tint?: ColorRepresentation
  /** Part of the light behind it that it holds back, 0 to 1. */
  density?: number
  roughness?: number
}
class GlassLightingModel extends SplitLightingModel {
  override finish(builder: NodeBuilder): void {
    const { reflectedLight: light, outgoingLight } = builder.context as any
    outgoingLight.assign(light.directDiffuse.add(light.indirectDiffuse).mul(diffuseColor.a).add(light.directSpecular).add(light.indirectSpecular))
  }
}
/** Glass without pictures, with one shader for all of it. */
let clear: Pick<LitMaterial, 'colorNode' | 'roughnessNode'> | null = null
export class GlassMaterial extends LitMaterial {
  constructor(rig: Light, { tint = '#9dbdb2', density = 0.22, roughness = 0.06 }: GlassLook = {}) {
    super(rig)
    this.name = 'glass'
    this.color = new Color(1, 1, 1)
    this.metalness = 0
    const places = new Places(), numbers = [places.color(new Color(tint)), places.number(density), places.number(roughness)] as const
    this.own = places.own
    if (clear) Object.assign(this, clear)
    else {
      this.fill(...numbers)
      clear = { colorNode: this.colorNode, roughnessNode: this.roughnessNode }
    }
    Object.assign(this, {
      transparent: true, depthWrite: false, forceSinglePass: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor
    })
  }
  /** The same look from pictures, for dust and for wire inside the glass. */
  fill(tint: Vec3, density: Scalar, roughness: Scalar): void {
    // More glass lies in the way at a flat angle, and more light turns back at its face.
    const facing = normalView.dot(positionViewDirection).abs().clamp(0.05, 1)
    const held = float(density).oneMinus().pow(facing.reciprocal().min(3)).oneMinus()
    const turned = facing.oneMinus().pow(5).mul(0.96).add(0.04)
    this.colorNode = vec4(tint, held.add(turned.mul(held.oneMinus()))) as any
    this.roughnessNode = roughness as any
  }
  override customProgramCacheKey(): string { return 'glass' + super.customProgramCacheKey() }
  override setupLightingModel() { return new GlassLightingModel() }
}
