// Surfaces from the library in assets/surfaces: concrete, tile, iron and so on. One material can cover a whole hall without showing its repeat.
import { Color, type ColorRepresentation, type Texture } from 'three/webgpu'
import {
  attribute, cameraViewMatrix, dFdx, dFdy, float, Fn, mix, modelNormalMatrix, normalGeometry, normalLocal, normalWorldGeometry, positionGeometry, positionWorld,
  texture, uniform, uv, vec2, vec3, vec4
} from 'three/tsl'
import type { Assets } from '../assets.ts'
import type { Light } from '../light/rig.ts'
import { luminance, noise, rgb, type Scalar, type Vec2, type Vec3, type Vec4 } from '../tsl.ts'
import { LitMaterial } from './lit.ts'

export interface SurfaceLook {
  /** Metres that one repeat covers. The library knows a good value. */
  tile?: number
  /**
   * `world` lays the picture on walls and floors by their direction and is right for still, mostly flat things.
   * `blend` does the same with soft transitions, for round and rough shapes. It costs three times as much.
   * `object` moves with the object. `uv` uses the first UV set, one repeat per unit.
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
  /** Whether vertex colours hold these marks. */
  marks?: boolean
}
interface Entry { tile: number; maps: Partial<Record<'base' | 'normal' | 'orm' | 'height' | 'mask', string>>; macro?: number; alpha?: boolean; decal?: boolean }

export class Surfaces {
  private readonly assets: Assets
  private readonly rig: Light
  private index: Promise<Record<string, Entry>> | null = null
  private readonly made = new Map<string, Promise<LitMaterial>>()

  constructor(assets: Assets, rig: Light) { this.assets = assets; this.rig = rig }

  private list(): Promise<Record<string, Entry>> { return this.index ??= this.assets.data<Record<string, Entry>>('surfaces/surfaces.json') }
  async has(name: string): Promise<boolean> { return name in await this.list() }
  /** The same name and look give the same material. */
  get(name: string, look: SurfaceLook = {}): Promise<LitMaterial> {
    const key = name + JSON.stringify(look)
    let material = this.made.get(key)
    if (!material) this.made.set(key, material = this.make(name, look))
    return material
  }

  private async make(name: string, look: SurfaceLook): Promise<LitMaterial> {
    const list = await this.list(), entry = list[name]
    if (!entry?.maps.base) throw new Error(`No surface "${name}". There are: ${Object.keys(list).join(', ')}`)
    const read = (file: string | undefined, use: 'color' | 'data') => file ? this.assets.shared('surfaces/' + file, use) : null
    const [base, normal, orm, macro, fine] = await Promise.all([
      read(entry.maps.base, 'color'), read(entry.maps.normal, 'data'), read(entry.maps.orm, 'data'), read(list.macro?.maps.mask, 'data'),
      look.detail ? read(list[look.detail.surface]?.maps.normal, 'data') : null
    ])
    const material = new LitMaterial(this.rig)
    material.name = name
    paint(material, look, { ...entry, tile: look.tile ?? entry.tile }, { base: base!, normal, orm, macro, fine })
    return material
  }
}

interface Maps { base: Texture; normal: Texture | null; orm: Texture | null; macro: Texture | null; fine: Texture | null }
/** One way in which a picture lies on the surface: its coordinates in metres, and its right and up in the space of the normal. */
interface Sheet { at: Vec2; right: Vec3; up: Vec3; share: Scalar }

function paint(material: LitMaterial, look: SurfaceLook, entry: Entry, maps: Maps): void {
  const map = look.map ?? 'world', own = map === 'object'
  const position = (own ? positionGeometry : positionWorld) as unknown as Vec3
  const face = (own ? normalGeometry : normalWorldGeometry) as unknown as Vec3
  const sheets = map === 'uv' ? [{ at: (uv() as unknown as Vec2).mul(entry.tile), right: vec3(0), up: vec3(0), share: float(1) }] : lay(position, face, map === 'blend')
  const offset = vec2(...(look.offset ?? [0, 0]))

  /** Reads a picture on every sheet and mixes. */
  const all = (picture: Texture, tile: number): Vec4 => {
    let sum: Vec4 | null = null
    for (const { at, share } of sheets) {
      const color = read(picture, at.add(offset).div(tile), look.scatter ?? false).mul(sheets.length > 1 ? share : float(1))
      sum = sum ? sum.add(color) : color
    }
    return sum!
  }
  const base = all(maps.base, entry.tile).toConst()
  const orm = (maps.orm ? all(maps.orm, entry.tile) : vec4(1, 0.7, 0, 1)).toConst()
  let color = base.rgb.mul(rgb(uniform(new Color(look.tint ?? '#ffffff').multiplyScalar(look.brightness ?? 1)))) as unknown as Vec3
  let roughness: Scalar = orm.y.mul(look.roughness ?? 1), metalness: Scalar = orm.z

  // Two slow patterns at sizes that never line up with the repeat.
  const strength = (look.variation ?? 1) * (entry.macro ?? 0.1)
  const slow = maps.macro && (strength > 0 || look.dirt) ? mix(all(maps.macro, 23), all(maps.macro, 7.3), 0.35).toConst() : null
  if (slow && strength > 0) {
    color = color.mul(slow.x.sub(0.5).mul(2 * strength).add(1))
    roughness = roughness.add(slow.z.sub(0.5).mul(strength * 1.2))
  }

  const marks = look.marks ? (attribute('color', 'vec4') as unknown as Vec4).toConst() : null
  // Fine breaks for the edges of wear and dirt, from the surface itself.
  const crumbs = luminance(base.rgb).mul(0.6).add(slow ? slow.y.mul(0.8) : float(0.4)).toConst()
  if (look.wear && marks) {
    const worn = marks.x.mul(1.6).sub(crumbs.mul(0.8)).smoothstep(0.15, 0.4).toConst()
    color = mix(color, rgb(uniform(new Color(look.wear.color))), worn)
    roughness = mix(roughness, float(look.wear.roughness), worn)
    metalness = mix(metalness, float(look.wear.metalness), worn)
  }
  if (look.dirt) {
    const stains = slow ? slow.y.smoothstep(0.55, 0.95).mul(look.dirt.stains ?? 0.3) : float(0)
    const dirt = (marks ? stains.max(marks.y.mul(1.5).sub(crumbs.mul(0.6)).smoothstep(0, 0.7)) : stains).toConst()
    color = mix(color, color.mul(rgb(uniform(new Color(look.dirt.color ?? '#c2b8a6')))), dirt)
    roughness = mix(roughness, roughness.max(0.85), dirt)
    metalness = metalness.mul(dirt.mul(-0.7).add(1))
  }
  let flat: Scalar = float(0)
  if (look.wet || marks) {
    // Water soaks in first, which makes a surface darker and richer. Where more of it gathers it stands as a pool with a clear edge.
    const water = marks ? marks.z.max(look.wet ?? 0) : float(look.wet ?? 0), uneven = slow ? slow.y.sub(0.5).mul(0.45) : float(0)
    const level = water.add(uneven.mul(water.min(1).mul(4).min(1))).add(crumbs.sub(0.4).mul(-0.25)).toConst()
    const damp = level.smoothstep(0.05, 0.45).mul(metalness.oneMinus()), pool = level.smoothstep(0.52, 0.62).toConst()
    color = color.mul(mix(vec3(1), color.pow(vec3(0.35)).mul(0.6), damp))
    roughness = mix(mix(roughness, roughness.mul(0.6), damp), float(0.045), pool)
    flat = pool.mul(0.97).toConst()
  }

  material.colorNode = vec4(color, entry.alpha ? base.w : 1) as any
  material.roughnessNode = roughness.clamp(0.045, 1) as any
  material.metalnessNode = metalness as any
  material.aoNode = orm.x as any
  if (!maps.normal) return

  const depth = uniform(look.relief ?? 1), fineDepth = uniform(look.detail?.strength ?? 0.5)
  if (map === 'uv') {
    material.normalMap = maps.normal
    material.normalNode = null
    return
  }
  const bumped = (() => {
    let sum: Vec3 | null = null
    for (const { at, right, up, share } of sheets) {
      let slope = read(maps.normal!, at.add(offset).div(entry.tile), look.scatter ?? false).xy.mul(2).sub(1).mul(depth) as unknown as Vec2
      if (maps.fine) slope = slope.add(read(maps.fine, at.div(look.detail!.tile), false).xy.mul(2).sub(1).mul(fineDepth)) as unknown as Vec2
      const lean = slope.mul(flat.oneMinus()).toConst()
      const tilt = right.mul(lean.x).add(up.mul(lean.y)).mul(sheets.length > 1 ? share : float(1)) as unknown as Vec3
      sum = sum ? sum.add(tilt) : tilt
    }
    return sum!
  })()
  const smooth = (own ? normalLocal : normalWorldGeometry) as unknown as Vec3
  const pointing = smooth.normalize().add(bumped).normalize()
  material.normalNode = (own ? modelNormalMatrix.mul(pointing).normalize() : cameraViewMatrix.transformDirection(pointing)) as any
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
function read(picture: Texture, at: Vec2, scatter: boolean): Vec4 {
  const map = texture(picture)
  if (!scatter) return map.sample(at) as unknown as Vec4
  // Mixes two copies that are shifted by a slow noise. After Inigo Quilez, "Texture Repetition".
  return Fn(() => {
    const k = noise(vec3(at.mul(1.7), 3.1)).mul(8).toConst(), i = k.floor().toConst(), f = k.sub(i).toConst()
    const shift = (n: Scalar) => vec2(n.mul(3).sin(), n.mul(7).sin()).mul(0.37)
    const dx = dFdx(at).toConst(), dy = dFdy(at).toConst()
    const a = (map.sample(at.add(shift(i))) as any).grad(dx, dy).toConst() as Vec4, b = (map.sample(at.add(shift(i.add(1)))) as any).grad(dx, dy).toConst() as Vec4
    const change = a.sub(b)
    return mix(a, b, f.sub(change.x.add(change.y).add(change.z).mul(0.1)).smoothstep(0.2, 0.8))
  })() as unknown as Vec4
}
