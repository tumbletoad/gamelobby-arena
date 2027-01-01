// The look that all runners share. The art brings the maps. The state of each runner comes from its meshes, so all of them use one material.
import {
  Color, CustomBlending, DoubleSide, DstAlphaFactor, EqualDepth, LightingNode, NodeMaterial, NormalGAPacking, OneFactor, OneMinusDstAlphaFactor, Vector3, Vector4, ZeroFactor,
  type NodeBuilder, type Object3D, type Texture,
} from 'three/webgpu'
import { float, mix, modelPosition, modelWorldMatrix, normalMap as leaning, normalView, normalViewGeometry, normalWorld, positionView, positionViewDirection, positionWorld, screenSize, screenUV, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl'
import type { Light } from '../light/rig.ts'
import { luminance, noise, rgb, type Scalar, type Vec3 } from '../tsl.ts'
import { LitMaterial } from './lit.ts'

/** A hit on the shield: place as the runner carries it along, from the soles and with its yaw, seconds since then, strength from 0 to 1. */
export interface Struck { at: Vector3; age: number; power: number }
/** Put it on a mesh or on any object above it as `userData.runner`, and change its fields at any time. */
export interface RunnerState {
  color: Color
  /** Strength of the coloured edge light. 1 is normal, 0 for the dead. */
  edge: number
  /** Strength of the soft light that every runner carries along in dark places. 1 is normal. */
  lift: number
  /** The flat colour that lies on the runner right before the eye. */
  veil: Veil
  /** Shots of the one who looks pass this runner: a friend, or somebody who is still protected. */
  friend: boolean
  /** The next picture takes over nothing from the last one: a new life, somebody else's eyes, or a long time out of sight. */
  fresh: boolean
  /** Shield from 0 to 1. */
  shield: number
  /** The last hit on the shield, as in `Struck`. */
  hit: Vector3
  hitAge: number
  hitPower: number
  /** Those before it, the youngest first. With them even the hits of the Arc run to their end. */
  earlier: readonly Struck[]
}
/**
 * How much of a runner the flat colour covers, how far it has opened to a thin veil, how strong that is at the edge of the picture, and the light on it. `ring` is how much shows of the ring
 * around the aim, and `by` the colour of whoever stops a shot there. That may be another one than the runner before the eye. See `near.ts` of the runner.
 */
export interface Veil { cover: number; open: number; edge: number; light: number; ring: number; by: Color }
export const runnerState = (color: Color): RunnerState => ({ color, edge: 1, lift: 1, veil: { cover: 0, open: 0, edge: 0, light: 0.17, ring: 0, by: color }, friend: false, fresh: true, shield: 1, hit: new Vector3(), hitAge: 10, hitPower: 0, earlier: Array.from({ length: 3 }, () => ({ at: new Vector3(), age: 10, power: 0 })) })

/** A new hit on the shield. Those before it go on where they are, so nothing jumps. Pellets that land together make one strong hit. */
export function strike(state: RunnerState, at: Vector3, damage: number): void {
  const together = !state.hitAge && at.distanceTo(state.hit) < 0.45, { earlier } = state
  if (!together) for (let i = earlier.length - 1; i >= 0; i--) {
    const to = earlier[i]!, from = earlier[i - 1] ?? { at: state.hit, age: state.hitAge, power: state.hitPower }
    to.at.copy(from.at); to.age = from.age; to.power = from.power
  }
  state.hit.copy(at)
  state.hitPower = Math.min(1, (together ? state.hitPower : 0.35) + damage / 80)
  state.hitAge = 0
}

export interface RunnerMaps {
  map?: Texture | null
  /** How far a face leans to the right in the colour and how far up in the opacity. */
  normalMap?: Texture | null
  /** Occlusion, roughness, metalness. */
  orm?: Texture | null
  /** Red takes the colour of the runner, green glows with it, blue is dust that lies on the paint. Without a mask the whole surface keeps the colours of `map`. */
  mask?: Texture | null
}
const nobody = runnerState(new Color('#8a8f92'))
function stateOf(object: Object3D | null): RunnerState {
  for (let at = object; at; at = at.parent) if (at.userData.runner) return at.userData.runner as RunnerState
  return nobody
}
const perRunner = <T>(start: T, read: (state: RunnerState, self: any) => void) => (uniform(start as any) as any).onObjectUpdate(({ object }: any, self: any) => read(stateOf(object), self)) as any

/**
 * What a coat is made of, by the colour of the player, which panels, marks and lamps keep.
 *
 * pigment: deeper than the colour where the coat would go flat in the sun. There the lit side of a plate reaches the end of what a picture shows, and its shaded side
 * catches up, most of all inside a light like that of Heliostat. As deep as the other coats allow: deeper still, ivory and mint would look the same to an eye with
 * red-green weakness.
 *
 * dust: how strongly dust shows on it, from 0 to 1. Dust is warm. In the sun the same dust stands out more than twice as far from blue as from ember, and looks like
 * camouflage there. Each coat gets as much as looks the same as on ember: the same distance between dust and paint, as the mean of sun, beam, shade and hall.
 * Ember, the first, sets how dusty all of them are. With much more, the broad patches look like grime in the shade.
 */
export const coats = new Map(([
  ['#ff5a36', 0.72], ['#2f9bff', 0.43], ['#ff9a3c', 0.72], ['#ff5f8f', 0.36, '#c23868'], ['#a678ff', 0.54], ['#3fe0b0', 0.50, '#34bfae'], ['#4fb4ff', 0.54], ['#f2ead8', 0.58, '#d5cec6'], ['#a8e04a', 0.50], ['#e0603a', 0.65],
] as [string, number, string?][]).map(([color, dust, pigment]) => [new Color(color).getHex(), { dust, pigment: new Color(pigment ?? color) }]))
const pigment = (color: Color) => coats.get(color.getHex())?.pigment ?? color
/** A colour nobody measured gets little dust. */
export const dusty = (color: Color) => coats.get(color.getHex())?.dust ?? 0.43
/** The colour of a team as its paint shows it: red a little duller and further from orange at the same brightness, blue a little lighter, because it fades first against machinery. */
export function paint(color: Color, to: Color): Color {
  const { r, g, b } = pigment(color), high = Math.max(r, g, b, 1e-6), warm = Math.max(0, r - b) / high, cold = Math.max(0, b - r) / high
  const light = (r: number, g: number, b: number) => r * 0.2126 + g * 0.7152 + b * 0.0722, gray = light(r, g, b), keep = 1 - 0.08 * warm
  const x = gray + (r - gray) * keep, y = (gray + (g - gray) * keep) * (1 - 0.10 * warm), z = gray + (b - gray) * keep, k = gray / (light(x, y, z) || 1) * (1 + 0.05 * cold)
  return to.setRGB(x * k, y * k, z * k)
}
/** Red has at most this share of the flat colour, in linear light. The rules about flashes call a colour a saturated red from 0.8 on, and the film curve and the grading still add to it. */
export const REDDEST = 0.7
/** The flat colour of a runner right before the eye: the paint, mixed with a gray of the same brightness as far as `REDDEST` asks for it, and all of it at a brightness of 1. The armour keeps its paint. */
export function flat(color: Color, to: Color): Color {
  const { r, g, b } = paint(color, to), gray = r * 0.2126 + g * 0.7152 + b * 0.0722, over = Math.max(0, r - REDDEST * (r + g + b)), part = over / (over + (3 * REDDEST - 1) * gray || 1)
  const tone = (one: number) => (one + (gray - one) * part) / (gray || 1)
  return to.setRGB(tone(r), tone(g), tone(b))
}
/** The colour of dry dust, as in the recipe of the art. */
const DUST = new Color('#72695d')
const color = rgb(perRunner(new Color(), (state, self) => { self.value.copy(state.color) }))
const coat = rgb(perRunner(new Color(), (state, self) => { paint(state.color, self.value) }))
/** The hue of the paint alone, at full strength. */
const pure = rgb(perRunner(new Color(), (state, self) => { const { r, g, b } = paint(state.color, self.value); self.value.multiplyScalar(1 / Math.max(r, g, b, 1e-6)) }))
const dust = perRunner(1, (state, self) => { self.value = dusty(state.color) }) as Scalar
const edge = perRunner(1, (state, self) => { self.value = state.edge }) as Scalar
const lift = perRunner(1, (state, self) => { self.value = state.lift }) as Scalar
const shield = perRunner(1, (state, self) => { self.value = state.shield }) as Scalar
/** Place and age of the last hits, and their strengths. */
const struck = [
  perRunner(new Vector4(0, 0, 0, 10), (state, self) => { const { x, y, z } = state.hit; self.value.set(x, y, z, state.hitAge) }),
  ...[0, 1, 2].map(i => perRunner(new Vector4(0, 0, 0, 10), (state, self) => { const { at, age } = state.earlier[i]!; self.value.set(at.x, at.y, at.z, age) })),
]
const powers = perRunner(new Vector4(), (state, self) => { const [a, b, c] = state.earlier; self.value.set(state.hitPower, a!.power, b!.power, c!.power) })
/** The first four numbers of `Veil`. */
export const veiled = perRunner(new Vector4(), (state, self) => { const { cover, open, edge, light } = state.veil; self.value.set(cover, open, edge, light) })
const plain = rgb(perRunner(new Color(), (state, self) => { flat(state.color, self.value) })), spare = new Color()
/** The flat colour of whoever stops a shot, and how much of the ring around the aim shows. */
export const stopped = perRunner(new Vector4(), (state, self) => { const { by, ring } = state.veil, { r, g, b } = flat(by, spare); self.value.set(r, g, b, ring) })
/**
 * What lies on a runner right before the eye, for a second set of their meshes: `depth` finds the nearest plate, also among several runners, and `tint` colours that one alone, and once.
 * Both are plain and really blended. Holes in the runner's own material would cost everybody all the time, because a card can no longer skip what is hidden behind it, and a
 * pattern of points as fine as the picture shimmers in the smoothing over time, which shifts each picture by a part of a point.
 */
export function veils(): { depth: NodeMaterial; tint: NodeMaterial } {
  // From inside a runner one sees the back of the plates. Each layer is drawn once, or three.js would make a second pass for the other side.
  const both = { transparent: true, side: DoubleSide, forceSinglePass: true, fog: false, blending: CustomBlending }
  // The alpha of the picture is the mark that lets a colour through once. The nearest plate leaves there how much it covers. The first plate at that very depth is mixed in by that much and
  // takes the mark away, so another one at the same depth changes nothing. A corner lands on the same spot in every pass, see `context` of the engine, so nothing needs a shift that would
  // let two through. What is left tells the smoothing over time that nothing here is in a hurry, and a veil has no pattern that could drag behind.
  const depth = Object.assign(new NodeMaterial(), both, { name: 'runner veil depth', blendSrc: ZeroFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: ZeroFactor })
  const tint = Object.assign(new NodeMaterial(), both, { name: 'runner veil', depthWrite: false, depthFunc: EqualDepth, blendSrc: DstAlphaFactor, blendDst: OneMinusDstAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: ZeroFactor })
  // 0 in the middle of the picture, 1 at its upper and lower edge, and about 2 in its corners.
  const out = (screenUV as any).sub(0.5).mul(vec2((screenSize as any).x.div((screenSize as any).y), 1)).length().mul(2).toConst() as Scalar
  // Plates keep a little of their form, so the veil is a body and no light on the glass, also for somebody who cannot tell the hues apart.
  const facing = (normalViewGeometry as any).dot(positionViewDirection).abs().clamp(0, 1).toConst() as Scalar
  // The colour opens from the aim outwards. The aim and whoever is behind it are free first, and the surroundings say who is here.
  const thin = out.smoothstep(0.3, 1.3).mul(veiled.z as Scalar).mul(facing.oneMinus().pow2().mul(0.5).add(1)), open = (veiled.y as Scalar).mul(3).sub(out.min(2)).clamp(0, 1)
  // The ring begins beyond the crosshair. It is dark inside and light outside, so it shows before every wall and also without its hue. All of it is a fifth of the
  // window that the rules about flashes look at, and those count from a quarter on, because it comes and goes at once.
  const ring = out.smoothstep(0.06, 0.08).mul(out.smoothstep(0.1, 0.15).oneMinus()).mul(stopped.w as Scalar).toConst(), tone = out.smoothstep(0.08, 0.11).mul(1.3).add(0.3)
  depth.colorNode = vec4(0, 0, 0, mix(veiled.x as Scalar, thin, open).max(ring.mul(0.5))) as any
  tint.colorNode = vec4(mix(plain.mul(facing.mul(0.35).add(0.75)), (stopped.xyz as Vec3).mul(tone), ring).mul(veiled.w as Scalar), 1) as any
  return { depth, tint }
}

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
    const lies = ((parts as any).z as Scalar).mul(dust)
    this.painted = ((parts as any).x as Scalar).mul(lies.mul(-0.7).add(1))
    const base = mix(map ? (texture(map, uv()) as any).rgb as Vec3 : vec3(0.32), vec3(DUST.r, DUST.g, DUST.b), lies)
    this.colorNode = mix(base, base.mul(coat).mul(2), this.painted) as any

    // The edge light is brightest from above and never on the side that faces the eye. It lifts a runner off any background.
    // Joints and the inside of a collar stay dark, or the armour would look lit from within.
    const open = orm ? ((texture(orm, uv()) as any).x as Scalar).smoothstep(0.35, 0.85) : float(1)
    const facing = normalView.dot(positionViewDirection).clamp(0, 1).toConst()
    const rim = facing.oneMinus().pow(3.2).mul(normalWorld.y.mul(0.35).add(0.75)).mul(open).mul(edge)
    // The shield answers a hit in two parts, and between them the armour keeps its colour: the place itself, no wider than a hand and gone after two pictures,
    // and a narrow front that runs from there over the plates in the colour of the runner. From four metres on both get wider and stronger, or they would be lost far away.
    const beyond = positionView.z.negate().sub(4).clamp(0, 14).toConst(), here = positionWorld.sub(modelPosition).toConst()
    const [run, spot] = struck.map((one, i) => {
      const age = one.w as Scalar, place = modelWorldMatrix.mul(vec4(one.xyz, 1)).xyz.sub(modelPosition).toConst(), out = place.mul(vec3(1, 0, 1)).toConst(), away = here.sub(place).toConst()
      // The place lies a little before the plates or between them. How deep hardly counts, so both parts show on whatever is there.
      const distance = away.sub(out.mul(away.dot(out).div(out.dot(out).max(1e-4)).mul(0.7))).length().toConst(), power = [powers.x, powers.y, powers.z, powers.w][i] as Scalar
      return [
        distance.sub(age.mul(4.2)).sub(beyond.mul(0.01)).div(beyond.mul(0.009).add(0.026)).pow2().negate().exp().mul(age.mul(5).oneMinus().max(0)).mul(power),
        distance.div(beyond.mul(0.01).add(0.045)).pow2().negate().exp().mul(age.mul(-45).exp()).mul(power),
      ] as const
    }).reduce((a, b) => [a[0].add(b[0]), a[1].add(b[1])]) as [Scalar, Scalar]
    // Pale colours give more light than deep ones, so they get less of it.
    const front = run.mul(noise(here.mul(38)).mul(0.7).add(0.55)).mul(beyond.mul(0.12).add(1)).div(luminance(pure).mul(1.2).add(0.35))
    const answer = pure.mul(front).add(mix(pure, vec3(1), float(0.5).div(beyond.mul(0.3).add(1))).mul(spot.mul(beyond.mul(0.25).add(5))))
    this.emissiveNode = color.mul(rim.mul(1.5)).add(answer).add(color.mul((parts as any).y).mul(shield.mul(1.6).add(0.25))) as any
    this.urgencyNode = float(0.8)
  }
  override setupMaterialLightings(builder: NodeBuilder) { return [...super.setupMaterialLightings(builder), new Fill(...fill.armour, this.painted)] as any }
}
