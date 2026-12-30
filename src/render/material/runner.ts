// The look that all runners share. The art brings the maps. The state of each runner comes from its meshes, so all of them use one material.
import { Color, LightingNode, NormalGAPacking, Vector3, type NodeBuilder, type Object3D, type Texture } from 'three/webgpu'
import { float, mix, normalMap as leaning, normalView, normalWorld, positionViewDirection, positionWorld, texture, uniform, uv, vec3 } from 'three/tsl'
import type { Light } from '../light/rig.ts'
import { luminance, noise, rgb, type Scalar, type Vec3 } from '../tsl.ts'
import { LitMaterial } from './lit.ts'

/** Put it on a mesh or on any object above it as `userData.runner`, and change its fields at any time. */
export interface RunnerState {
  color: Color
  /** Strength of the coloured edge light. 1 is normal, 0 for the dead. */
  edge: number
  /** Strength of the soft light that every runner carries along in dark places. 1 is normal. */
  lift: number
  /** Shield from 0 to 1. */
  shield: number
  /** The last hit on the shield: place in the world, seconds since then, strength from 0 to 1. */
  hit: Vector3
  hitAge: number
  hitPower: number
}
export const runnerState = (color: Color): RunnerState => ({ color, edge: 1, lift: 1, shield: 1, hit: new Vector3(), hitAge: 10, hitPower: 0 })

export interface RunnerMaps {
  map?: Texture | null
  /** How far a face leans to the right in the colour and how far up in the opacity. */
  normalMap?: Texture | null
  /** Occlusion, roughness, metalness. */
  orm?: Texture | null
  /** Red takes the colour of the runner, green glows with it. Without a mask the whole surface keeps the colours of `map`. */
  mask?: Texture | null
}
const nobody = runnerState(new Color('#8a8f92'))
function stateOf(object: Object3D | null): RunnerState {
  for (let at = object; at; at = at.parent) if (at.userData.runner) return at.userData.runner as RunnerState
  return nobody
}
const perRunner = <T>(start: T, read: (state: RunnerState, self: any) => void) => (uniform(start as any) as any).onObjectUpdate(({ object }: any, self: any) => read(stateOf(object), self)) as any

/** The colour of a team as its paint shows it: red a little duller and further from orange at the same brightness, blue a little lighter, because it fades first against machinery. */
export function paint({ r, g, b }: Color, to: Color): Color {
  const high = Math.max(r, g, b, 1e-6), warm = Math.max(0, r - b) / high, cold = Math.max(0, b - r) / high
  const light = (r: number, g: number, b: number) => r * 0.2126 + g * 0.7152 + b * 0.0722, gray = light(r, g, b), keep = 1 - 0.08 * warm
  const x = gray + (r - gray) * keep, y = (gray + (g - gray) * keep) * (1 - 0.10 * warm), z = gray + (b - gray) * keep, k = gray / (light(x, y, z) || 1) * (1 + 0.05 * cold)
  return to.setRGB(x * k, y * k, z * k)
}
const color = rgb(perRunner(new Color(), (state, self) => { self.value.copy(state.color) }))
const coat = rgb(perRunner(new Color(), (state, self) => { paint(state.color, self.value) }))
/** The hue of the paint alone, at full strength. */
const pure = rgb(perRunner(new Color(), (state, self) => { const { r, g, b } = paint(state.color, self.value); self.value.multiplyScalar(1 / Math.max(r, g, b, 1e-6)) }))
const edge = perRunner(1, (state, self) => { self.value = state.edge }) as Scalar
const lift = perRunner(1, (state, self) => { self.value = state.lift }) as Scalar
const shield = perRunner(1, (state, self) => { self.value = state.shield }) as Scalar
const hit = perRunner(new Vector3(), (state, self) => { self.value.copy(state.hit) }) as Vec3
const hitAge = perRunner(10, (state, self) => { self.value = state.hitAge }) as Scalar
const hitPower = perRunner(0, (state, self) => { self.value = state.hitPower }) as Scalar

/**
 * Soft light on a runner, so that armour, suit and tool stay apart from each other and from the wall in every shadow. It counts as light from
 * the surroundings: it falls on the colours of the parts, takes over the hue of the place, comes from above the shoulder of whoever looks, and
 * fades where the place is bright itself. `body` is its strength on dull surfaces and `sheen` on metal, which shows nothing of the first.
 * `painted` tells where the paint of the team lies. A little of the soft light there has the hue of the paint, or red turns brown before a grey wall.
 */
class Fill extends LightingNode {
  private readonly body: number
  private readonly sheen: number
  private readonly painted: Scalar | null
  constructor(body: number, sheen: number, painted: Scalar | null = null) { super(); this.body = body; this.sheen = sheen; this.painted = painted }
  override setup(builder: NodeBuilder): null {
    const { irradiance, radiance } = builder.context as any, up = vec3(-0.30, 0.66, 0.69)
    const got = luminance(irradiance).toConst(), need = lift.div(got.mul(fill.fades).add(1)).toConst()
    const hue = mix(vec3(1), irradiance.div(got.max(1e-3)).clamp(0, 2), fill.hue).toConst()
    const form = (at: Vec3) => at.dot(up).mul(0.5).add(0.5).clamp(0, 1).pow2().mul(1 - fill.flat).add(fill.flat)
    irradiance.addAssign(hue.mul(form(normalView as unknown as Vec3)).mul(need).mul(this.body))
    if (this.painted) irradiance.addAssign(pure.mul(this.painted).mul(form(normalView as unknown as Vec3).add(0.35)).mul(need).mul(fill.paint))
    if (this.sheen) radiance.addAssign(hue.mul(form(positionViewDirection.negate().reflect(normalView) as unknown as Vec3)).mul(need).mul(this.sheen))
    return null
  }
}
/** `fades` is how fast the light goes away in bright places, `hue` how much of the colour of the place it takes, `flat` what faces away from it still get, `paint` how much of it has the hue of the team on its paint. */
const fill = { armour: [0.95, 0.10], tool: [5, 1.3], fades: 0.55, hue: 0.45, flat: 0.16, paint: 0.8 } as const

const worn = new WeakMap<LitMaterial, LitMaterial>()
/** The same material as a runner carries it: with the soft light that the armour has as well. */
export function carried(material: LitMaterial): LitMaterial {
  let copy = worn.get(material)
  if (copy) return copy
  copy = material.clone()
  const lights = copy.setupMaterialLightings.bind(copy), key = copy.customProgramCacheKey.bind(copy)
  copy.setupMaterialLightings = builder => [...lights(builder), new Fill(...fill.tool)]
  // Otherwise the renderer takes it for the material on the ground.
  copy.customProgramCacheKey = () => key() + 'carried'
  worn.set(material, copy)
  return copy
}

export class RunnerMaterial extends LitMaterial {
  private readonly painted: Scalar
  constructor(rig: Light, { map = null, normalMap = null, orm = null, mask = null }: RunnerMaps) {
    super(rig)
    this.name = 'runner'
    this.map = map
    if (normalMap) {
      const lean = leaning(texture(normalMap)) as any
      lean.unpackNormalMode = NormalGAPacking
      this.normalNode = lean
    }
    this.roughnessMap = this.metalnessMap = this.aoMap = orm
    this.roughness = orm ? 1 : 0.6
    this.metalness = orm ? 1 : 0
    const parts = mask ? texture(mask, uv()) : vec3(0, 0, 0)
    this.painted = (parts as any).x
    const base = map ? (texture(map, uv()) as any).rgb as Vec3 : vec3(0.32)
    this.colorNode = mix(base, base.mul(coat).mul(2), (parts as any).x) as any

    // The edge light is brightest from above and never on the side that faces the eye. It lifts a runner off any background.
    // Joints and the inside of a collar stay dark, or the armour would look lit from within.
    const open = orm ? ((texture(orm, uv()) as any).x as Scalar).smoothstep(0.35, 0.85) : float(1)
    const facing = normalView.dot(positionViewDirection).clamp(0, 1).toConst()
    const rim = facing.oneMinus().pow(3.2).mul(normalWorld.y.mul(0.35).add(0.75)).mul(open).mul(edge)
    // A hit runs over the shield as a ring, from the place where it landed.
    const distance = positionWorld.sub(hit).length().toConst()
    const front = hitAge.mul(4.2).toConst(), ring = distance.sub(front).div(hitAge.mul(0.5).add(0.09)).pow2().negate().exp()
    const grain = noise(positionWorld.mul(38)).mul(0.7).add(0.55)
    const flare = distance.mul(-7).exp().mul(hitAge.mul(-14).exp()).mul(2.2)
    const answer = ring.mul(grain).add(flare).mul(hitAge.mul(3.4).oneMinus().max(0)).mul(hitPower).toConst()
    const pale = mix(color, vec3(1), 0.45)
    this.emissiveNode = color.mul(rim.mul(1.5)).add(pale.mul(answer.mul(2.6).add(facing.oneMinus().pow(2).mul(answer).mul(3)))).add(color.mul((parts as any).y).mul(shield.mul(1.6).add(0.25))) as any
    this.urgencyNode = float(0.8)
  }
  override setupMaterialLightings(builder: NodeBuilder) { return [...super.setupMaterialLightings(builder), new Fill(...fill.armour, this.painted)] as any }
}
