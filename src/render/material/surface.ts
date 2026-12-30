// Surfaces from the library in assets/surfaces: concrete, tile, iron and so on. One material can cover a whole hall without showing its repeat.
import { Color, DoubleSide, Vector2, type ColorRepresentation, type Texture } from 'three/webgpu'
import {
  attribute, bitangentView, cameraViewMatrix, dFdx, dFdy, float, Fn, frontFacing, fwidth, mix, modelNormalMatrix, normalGeometry, normalLocal, normalViewGeometry, normalWorldGeometry,
  positionGeometry, positionViewDirection, positionWorld, tangentView, texture, uv, vec2, vec3, vec4
} from 'three/tsl'
import type { Assets } from '../assets.ts'
import type { Light } from '../light/rig.ts'
import { either, luminance, noise, type Scalar, type Vec2, type Vec3, type Vec4 } from '../tsl.ts'
import { GlassMaterial } from './glass.ts'
import { LitMaterial, overlay } from './lit.ts'
import { kindOf, Places } from './own.ts'

export interface SurfaceLook {
  /** Metres that one repeat covers. The library knows a good value. */
  tile?: number
  /**
   * `world` lays the picture on walls and floors by their direction and is right for still, mostly flat things.
   * `blend` does the same with soft transitions, for round and rough shapes. It costs three times as much.
   * `object` moves with the object. `uv` uses the first UV set, one repeat of the library's size per unit.
   */
  map?: 'world' | 'blend' | 'object' | 'uv'
  /** Shifts the picture in metres, so two parts of the same material differ. */
  offset?: [number, number]
  tint?: ColorRepresentation
  /** Factor on the colour, to balance a hall. */
  brightness?: number
  /** Factor on the roughness of the library. */
  roughness?: number
  /** Factor on the depth of the relief. */
  relief?: number
  /** Slow changes of brightness and roughness over many metres. 0 to 1. */
  variation?: number
  /** Breaks the repeat by mixing shifted copies. For sand, gravel and plain stone, not for tiles or boards. */
  scatter?: boolean
  /** A second, finer relief for close looks. */
  detail?: { surface: string; tile: number; strength?: number }
  /** What shows where the surface has worn off, at the places marked red in the vertex colours. */
  wear?: { color: ColorRepresentation; roughness: number; metalness: number }
  /** Dirt, at the places marked green in the vertex colours, and in the slow stains of the whole hall by `stains`. */
  dirt?: { color?: ColorRepresentation; stains?: number }
  /** Water on the surface, 0 to 1, besides the places marked blue in the vertex colours. */
  wet?: number
  /** Whether vertex colours hold these marks. Their alpha is the part of the light around it that a corner receives. */
  marks?: boolean
}
interface Entry { tile: number; maps: Partial<Record<'base' | 'normal' | 'orm' | 'height' | 'mask', string>>; macro?: number; alpha?: boolean; decal?: boolean; look?: SurfaceLook }

/**
 * Bar gratings for far away, as a sheet with holes. How deep the bars are and how far apart, in metres. Where a pixel covers more than `bars` metres
 * they are drawn as a veil, and from `tone` on that veil is even.
 */
const GRATING = { depth: 0.035, pitch: 1 / 30, bars: 0.005, tone: 0.012 }

export class Surfaces {
  private readonly assets: Assets
  private readonly rig: Light
  private index: Promise<Record<string, Entry>> | null = null
  private readonly made = new Map<string, Promise<LitMaterial>>()

  constructor(assets: Assets, rig: Light) { this.assets = assets; this.rig = rig }

  private list(): Promise<Record<string, Entry>> { return this.index ??= this.assets.data<Record<string, Entry>>('surfaces/surfaces.json') }
  /** What the library says about a surface, if it has it. */
  async find(name: string): Promise<{ kind: 'solid' | 'decal' | 'glass' } | null> {
    const entry = (await this.list())[name]
    return entry?.maps.base ? { kind: entry.decal ? 'decal' : /^glass/.test(name) ? 'glass' : 'solid' } : null
  }
  /** The same name and look give the same material. */
  get(name: string, look: SurfaceLook = {}): Promise<LitMaterial> {
    const key = name + JSON.stringify(look)
    let material = this.made.get(key)
    if (!material) this.made.set(key, material = this.make(name, look))
    return material
  }

  private async make(name: string, changes: SurfaceLook): Promise<LitMaterial> {
    const list = await this.list(), entry = list[name]
    if (!entry?.maps.base) throw new Error(`No surface "${name}". There are: ${Object.keys(list).join(', ')}`)
    const look = { ...entry.look, ...changes }
    const read = (file: string | undefined, use: 'color' | 'data') => file ? this.assets.shared('surfaces/' + file, use) : null
    const [base, normal, orm, macro, fine] = await Promise.all([
      read(entry.maps.base, 'color'), read(entry.maps.normal, 'data'), read(entry.maps.orm, 'data'), read(list.macro?.maps.mask, 'data'),
      look.detail ? read(list[look.detail.surface]?.maps.normal, 'data') : null
    ])
    const start = (): LitMaterial => {
      const material = glass ? new GlassMaterial(this.rig) : new LitMaterial(this.rig)
      material.name = name
      paint(material, look, entry, { base: base!, normal, orm, macro, fine })
      return material
    }
    const glass = (await this.find(name))!.kind === 'glass', material = start()
    if (name === 'grating') pierce(material, material.beyond = start(), base!)
    return material
  }
}

/**
 * Holes in a grating. Close by its bars are solid. Far away a pixel covers several of them, and it takes the part of the light that they stop. That part is
 * a clear veil, which stays calm however one moves. Seen from the side the bars stand in front of each other, and the veil closes as the real grating does.
 */
function pierce(material: LitMaterial, veil: LitMaterial, base: Texture): void {
  const at = uv() as unknown as Vec2, bars = (texture(base, at as any) as any).a.toConst() as Scalar
  const pixel = fwidth(at).length().toConst(), close = pixel.lessThan(GRATING.bars)
  material.maskNode = close.and(bars.greaterThan(0.5)) as any
  material.sheer = true
  const near = bars.sub(0.5).div(fwidth(bars).max(1e-3)).add(0.5).clamp(0, 1), eye = positionViewDirection as unknown as Vec3
  const side = eye.dot(tangentView as unknown as Vec3).abs().div(eye.dot(normalViewGeometry as unknown as Vec3).abs().max(0.05))
  const far = bars.add(side.mul(GRATING.depth / GRATING.pitch)).min(1)
  veil.maskNode = close.not() as any
  veil.opacityNode = mix(near, far, pixel.smoothstep(GRATING.bars, GRATING.tone)) as any
  Object.assign(veil, overlay, { forceSinglePass: true })
  for (const part of [material, veil]) {
    // A walkway is seen from below too, where most of the light on its sheet does not reach. The sheet often lies in the plane of the beams that carry it,
    // and gives way to them.
    const { rgb, a } = part.colorNode as unknown as Vec4 & { rgb: Vec3; a: Scalar }
    part.colorNode = vec4(rgb.mul((frontFacing as any).select(1, 0.35)), a) as any
    part.side = DoubleSide
    part.polygonOffset = true
    part.polygonOffsetFactor = 1
    part.polygonOffsetUnits = 4
  }
}

type Picture = ReturnType<Places['picture']>
interface Maps { base: Texture; normal: Texture | null; orm: Texture | null; macro: Texture | null; fine: Texture | null }
/** One way in which a picture lies on the surface: its coordinates in metres, and its right and up in the space of the normal. */
interface Sheet { at: Vec2; right: Vec3; up: Vec3; share: Scalar }

type Painted = Pick<LitMaterial, 'colorNode' | 'roughnessNode' | 'metalnessNode' | 'aoNode' | 'cornerNode' | 'normalNode'>
const painted = new Map<string, Painted>()
/** Numbers and pictures of a look belong to the material. Surfaces that differ only in those share one shader, and a map starts faster. */
function paint(material: LitMaterial, look: SurfaceLook, entry: Entry, maps: Maps): void {
  const places = new Places(), number = (value: number) => places.number(value)
  brush(material, look, entry, maps, places, number)
  material.own = places.own
  // Everything in `brush` that decides about the shader, and not only about numbers and pictures.
  const { map, scatter, marks, dirt, wet } = look, key = JSON.stringify([
    material instanceof GlassMaterial, map, !!scatter, !!marks, !!dirt, !!wet, entry.macro !== 0, !!entry.decal, ...[maps.base, maps.normal, maps.orm, maps.macro, maps.fine].map(kindOf),
    places.own.numbers.length, places.own.pictures.length
  ]), same = painted.get(key)
  if (same) Object.assign(material, same)
  else {
    const { colorNode, roughnessNode, metalnessNode, aoNode, cornerNode, normalNode } = material
    painted.set(key, { colorNode, roughnessNode, metalnessNode, aoNode, cornerNode, normalNode })
  }
}

function brush(material: LitMaterial, look: SurfaceLook, entry: Entry, maps: Maps, places: Places, number: (value: number) => Scalar): void {
  const map = look.map ?? 'world', own = map === 'object', sheet = map === 'uv'
  const position = (own ? positionGeometry : positionWorld) as unknown as Vec3
  const face = (own ? normalGeometry : normalWorldGeometry) as unknown as Vec3
  // Pictures count downwards, relief upwards.
  const sheets = sheet
    ? [{ at: (uv() as unknown as Vec2).mul(number(entry.tile)) as unknown as Vec2, right: tangentView as unknown as Vec3, up: (bitangentView as unknown as Vec3).negate(), share: float(1) }]
    : lay(position, face, map === 'blend')
  const offset = places.pair(new Vector2(...(look.offset ?? [0, 0]))), tile = number(look.tile ?? entry.tile)

  /** Reads a picture on every sheet and mixes. */
  const all = (picture: Picture, size: Scalar): Vec4 => {
    let sum: Vec4 | null = null
    for (const { at, share } of sheets) {
      const color = read(picture, at.add(offset).div(size), look.scatter ?? false).mul(sheets.length > 1 ? share : float(1))
      sum = sum ? sum.add(color) : color
    }
    return sum!
  }
  // Every picture gets its place here, because the ways of `either` are only walked while the shader is written.
  const { orm: rest = null, normal = null, macro = null, fine = null } = Object.fromEntries(Object.entries(maps).map(([name, map]) => [name, map && name !== 'base' ? places.picture(map) : null])) as Partial<Record<keyof Maps, Picture | null>>
  const base = all(places.picture(maps.base), tile).toConst()
  const orm = (rest ? all(rest, tile) : vec4(1, 0.7, 0, 1)).toConst()
  let color = base.rgb.mul(places.color(new Color(look.tint ?? '#ffffff').multiplyScalar(look.brightness ?? 1))) as unknown as Vec3
  let roughness: Scalar = orm.y.mul(number(look.roughness ?? 1)), metalness: Scalar = orm.z

  // Decals, glass and gratings are thin things that nothing else happens to.
  const thick = entry.macro !== 0, marks = look.marks ? (attribute('color', 'vec4') as unknown as Vec4).toConst() : null
  let flat: Scalar = float(0)
  if (thick) {
    // Two slow patterns at sizes that never line up with the repeat.
    const wide = () => all(macro!, float(23))
    const slow = macro ? either(() => mix(wide(), all(macro, float(7.3)), 0.35), () => mix(vec4(0.5), wide(), 0.8)).toConst() : vec4(0.5)
    const strength = number((look.variation ?? 1) * (entry.macro ?? 0.1))
    color = color.mul(slow.x.sub(0.5).mul(2).mul(strength).add(1))
    roughness = roughness.add(slow.z.sub(0.5).mul(1.2).mul(strength))

    // Fine breaks for the edges of wear and dirt, from the surface itself.
    const crumbs = luminance(base.rgb).mul(0.6).add(slow.y.mul(0.8)).toConst()
    if (marks) {
      const { color: under = '#808080', roughness: smooth = 0.5, metalness: metal = 0 } = look.wear ?? {}
      const worn = marks.x.mul(1.6).sub(crumbs.mul(0.8)).smoothstep(0.15, 0.4).mul(number(look.wear ? 1 : 0)).toConst()
      color = mix(color, places.color(new Color(under)), worn)
      roughness = mix(roughness, number(smooth), worn)
      metalness = mix(metalness, number(metal), worn)
    }
    if (look.dirt || marks) {
      const stains = slow.y.smoothstep(0.55, 0.95).mul(number(look.dirt ? look.dirt.stains ?? 0.3 : 0))
      const dirt = (marks ? stains.max(marks.y.mul(1.5).sub(crumbs.mul(0.6)).smoothstep(0, 0.7).mul(number(look.dirt ? 1 : 0))) : stains).toConst()
      color = mix(color, color.mul(places.color(new Color(look.dirt?.color ?? '#c2b8a6'))), dirt)
      roughness = mix(roughness, roughness.max(0.85), dirt)
      metalness = metalness.mul(dirt.mul(-0.7).add(1))
    }
    if (look.wet || marks) {
      // Water soaks in first, which makes a surface darker and richer. Where more of it gathers it stands as a pool with a clear edge.
      const wet = number(look.wet ?? 0), water = marks ? marks.z.max(wet) : wet, uneven = slow.y.sub(0.5).mul(0.45)
      const level = water.add(uneven.mul(water.min(1).mul(4).min(1))).add(crumbs.sub(0.4).mul(-0.25)).toConst()
      const damp = level.smoothstep(0.05, 0.45).mul(metalness.oneMinus()), pool = level.smoothstep(0.52, 0.62).toConst()
      const plain = color, rich = either(() => plain.pow(vec3(0.35)).mul(0.6), () => plain.sqrt().mul(0.72))
      color = color.mul(mix(vec3(1), rich, damp))
      roughness = mix(mix(roughness, roughness.mul(0.6), damp), float(0.045), pool)
      flat = pool.mul(0.97).toConst()
    }
  }

  const rough = roughness.clamp(0.045, 1)
  if (material instanceof GlassMaterial) material.fill(color, base.w, rough)
  else {
    material.colorNode = vec4(color, entry.decal ? base.w : 1) as any
    material.roughnessNode = rough as any
    material.metalnessNode = metalness as any
  }
  material.aoNode = orm.x as any
  material.cornerNode = marks?.w ?? null
  if (!normal) return

  const depth = number(look.relief ?? 1), fineDepth = number(look.detail?.strength ?? 0.5), fineTile = number(look.detail?.tile ?? 1)
  const bumped = (() => {
    let sum: Vec3 | null = null
    for (const { at, right, up, share } of sheets) {
      let slope = read(normal, at.add(offset).div(tile), look.scatter ?? false).xy.mul(2).sub(1).mul(depth) as unknown as Vec2
      if (fine) slope = slope.add(either(() => read(fine, at.div(fineTile), false).xy.mul(2).sub(1).mul(fineDepth), () => vec2(0))) as unknown as Vec2
      const lean = slope.mul(flat.oneMinus()).toConst()
      const tilt = right.mul(lean.x).add(up.mul(lean.y)).mul(sheets.length > 1 ? share : float(1)) as unknown as Vec3
      sum = sum ? sum.add(tilt) : tilt
    }
    return sum!
  })()
  const smooth = (sheet ? normalViewGeometry : own ? normalLocal : normalWorldGeometry) as unknown as Vec3
  const pointing = smooth.normalize().add(bumped).normalize()
  material.normalNode = (sheet ? pointing : own ? modelNormalMatrix.mul(pointing).normalize() : cameraViewMatrix.transformDirection(pointing)) as any
}

/** Lays pictures along the three axes. Up in the picture is up in the world, and on floors it points to -Z. */
function lay(position: Vec3, face: Vec3, soft: boolean): Sheet[] {
  const sign = (value: Scalar): Scalar => value.lessThan(0).select(float(-1), float(1))
  const side = vec3(sign(face.x), 1, sign(face.z)).toConst(), size = face.abs().toConst()
  const x: Omit<Sheet, 'share'> = { at: vec2(position.z.mul(side.x).negate(), position.y.negate()), right: vec3(0, 0, side.x.negate()), up: vec3(0, 1, 0) }
  const y: Omit<Sheet, 'share'> = { at: position.xz, right: vec3(1, 0, 0), up: vec3(0, 0, -1) }
  const z: Omit<Sheet, 'share'> = { at: vec2(position.x.mul(side.z), position.y.negate()), right: vec3(side.z, 0, 0), up: vec3(0, 1, 0) }
  if (soft) {
    const raw = size.pow(vec3(6)).toConst(), share = raw.div(raw.x.add(raw.y).add(raw.z)).toConst()
    return [{ ...x, share: share.x }, { ...y, share: share.y }, { ...z, share: share.z }]
  }
  const onX = size.x.greaterThan(size.y).and(size.x.greaterThan(size.z)).toConst(), onY = size.y.greaterThanEqual(size.z).toConst()
  const pick = <T extends Vec2 | Vec3>(a: T, b: T, c: T): T => (onX as any).select(a, (onY as any).select(b, c)).toConst()
  return [{ at: pick(x.at, y.at, z.at), right: pick(x.right, y.right, z.right), up: pick(x.up, y.up, z.up), share: float(1) }]
}

// A picture that changes its place from one triangle to the next would read a tiny level at the seam. Gradients from the position prevent that.
function read(picture: Picture, at: Vec2, scatter: boolean): Vec4 {
  if (!scatter) return picture(at)
  // Mixes two copies that are shifted by a slow noise. After Inigo Quilez, "Texture Repetition".
  return Fn(() => {
    const k = noise(vec3(at.mul(1.7), 3.1)).mul(8).toConst(), i = k.floor().toConst(), f = k.sub(i).toConst()
    const shift = (n: Scalar) => vec2(n.mul(3).sin(), n.mul(7).sin()).mul(0.37)
    const slopes: [Vec2, Vec2] = [dFdx(at).toConst() as unknown as Vec2, dFdy(at).toConst() as unknown as Vec2]
    const a = picture(at.add(shift(i)), slopes).toConst() as Vec4, b = picture(at.add(shift(i.add(1))), slopes).toConst() as Vec4
    const change = a.sub(b)
    return mix(a, b, f.sub(change.x.add(change.y).add(change.z).mul(0.1)).smoothstep(0.2, 0.8))
  })() as unknown as Vec4
}
