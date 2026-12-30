// The materials of the works. Everything that is drawn in the world gets its material here.
import { Color, Mesh, type ColorRepresentation, type Material, type Object3D, type Texture } from 'three/webgpu'
import { attribute, texture, uv, vec3 } from 'three/tsl'
import type { Solid } from '../../sim/solids.ts'
import type { Assets } from '../assets.ts'
import type { Light } from '../light/rig.ts'
import { merge } from '../merge.ts'
import type { Scalar, Vec3, Vec4 } from '../tsl.ts'
import { greyboxMaterial, greyboxMesh } from './greybox.ts'
import { GlassMaterial, type GlassLook } from './glass.ts'
import { DECALS, LitMaterial, overlay } from './lit.ts'
import { RunnerMaterial, type RunnerMaps } from './runner.ts'
import { Surfaces, type SurfaceLook } from './surface.ts'

/** Changes of surfaces by the name of the material in a model. */
export type Looks = Record<string, SurfaceLook & { surface?: string }>

export class Materials {
  private readonly rig: Light
  readonly assets: Assets
  private readonly surfaces: Surfaces
  private readonly lamps = new Map<Material, Material>()
  private box: LitMaterial | null = null
  // Nodes that several materials use, so that they share a shader.
  private corner: Scalar | null = null
  private readonly baked = new Map<Texture, Map<number, Vec3>>()

  constructor(rig: Light, assets: Assets) {
    this.rig = rig
    this.assets = assets
    this.surfaces = new Surfaces(assets, rig)
    rig.onmap = (root, map, scale) => this.bake(root, map, scale)
  }

  /** A plain solid material. Set maps, colours and nodes on it as on a MeshStandardNodeMaterial. */
  lit(look: { color?: ColorRepresentation; roughness?: number; metalness?: number; name?: string } = {}): LitMaterial {
    const material = new LitMaterial(this.rig)
    material.color = new Color(look.color ?? '#ffffff')
    material.roughness = look.roughness ?? 0.8
    material.metalness = look.metalness ?? 0
    material.name = look.name ?? ''
    return material
  }

  /** A material from the library in assets/surfaces, for example `concrete_board`. What the library says about its wear and dirt comes along, unless `look` changes it. */
  surface(name: string, look?: SurfaceLook): Promise<LitMaterial> { return this.surfaces.get(name, look) }
  glass(look?: GlassLook): LitMaterial { return new GlassMaterial(this.rig, look) }
  /** All runners can share one. Every runner sets `userData.runner` on its root. */
  runner(maps: RunnerMaps = {}): LitMaterial { return new RunnerMaterial(this.rig, maps) }

  /**
   * Dresses a model whose materials are named after surfaces, with everything the library says about them: wear and dirt at the marks in the vertex colours,
   * decals, glass and gratings. Models with texture coordinates use them. `looks` changes some materials by the name in the model, and may point to
   * another surface. Every other material goes through `adopt`. There only `brightness` counts, for things that glow.
   */
  async dress(root: Object3D, looks: Looks = {}): Promise<void> {
    const meshes: Mesh[] = [], flat: Mesh[] = [], clear: Mesh[] = [], far = new Map<Mesh, LitMaterial>()
    root.traverse(object => { if (object instanceof Mesh) meshes.push(object) })
    const find = async (material: Material, mesh: Mesh): Promise<Material> => {
      const { surface = material.name, ...changes } = looks[material.name] ?? {}, found = await this.surfaces.find(surface)
      if (!found) return this.glow(material, changes.brightness)
      const has = (name: string) => mesh.geometry.hasAttribute(name)
      const made = await this.surface(surface, { ...has('uv') && { map: 'uv' as const }, ...has('color') && { marks: true }, ...changes })
      if (found.kind === 'decal') { flat.push(mesh); return this.decal(made) }
      if (found.kind === 'glass') clear.push(mesh)
      if (made.beyond) far.set(mesh, made.beyond)
      return made
    }
    await Promise.all(meshes.map(async mesh => {
      mesh.material = Array.isArray(mesh.material) ? await Promise.all(mesh.material.map(part => find(part, mesh))) : await find(mesh.material, mesh)
    }))
    this.adopt(root, true)
    for (const mesh of flat) this.lay(mesh)
    for (const [mesh, material] of far) {
      const veil = new Mesh(mesh.geometry, material)
      veil.name = mesh.name
      veil.applyMatrix4(mesh.matrix)
      // After water, which would cover it.
      veil.renderOrder = 2
      mesh.parent?.add(veil)
      clear.push(veil)
    }
    for (const mesh of clear) mesh.castShadow = false
  }
  /** A lamp is far brighter than a wall in the sun. Models only say its colour. */
  private glow(material: Material, brightness = material.name === 'lamp_glow' ? 14 : 1): Material {
    if (brightness === 1 || !('emissiveIntensity' in material)) return material
    let bright = this.lamps.get(material)
    if (!bright) {
      this.lamps.set(material, bright = material.clone())
      ;(bright as Material & { emissiveIntensity: number }).emissiveIntensity *= brightness
    }
    return bright
  }

  /**
   * Joins still meshes that share a material, after they are dressed and before light maps are given out by `light.map`.
   * Keep machines and other moving parts out of `root`.
   */
  merge(root: Object3D, cell?: number): void { merge(root, cell) }

  /** Turns a material into one that lies on a surface. Meshes that use it need `materials.lay(mesh)`. */
  decal<T extends LitMaterial>(material: T): T {
    return Object.assign(material, overlay, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 })
  }
  /** Prepares any node material for `engine.marks`. An unlit one gives its result as `outputNode`, multiplied by its alpha. */
  mark<T extends Material>(material: T): T { return Object.assign(material, overlay, { depthTest: false }) }
  /** Draws a mesh as a decal, after the solid world and before its corners and haze. */
  lay(mesh: Object3D): void {
    mesh.layers.set(DECALS)
    mesh.castShadow = false
  }

  /**
   * Gives every mesh below `root` a material that uses the light of the engine, and turns its shadow on.
   * Transparent materials with a name that starts with `decal` become decals. `marks` says that vertex colours are marks, not paint.
   */
  adopt(root: Object3D, marks = false): void {
    const known = new Map<Material, LitMaterial>()
    root.traverse(object => {
      if (!(object instanceof Mesh)) return
      object.castShadow = object.receiveShadow = true
      const change = (material: Material) => {
        if (material instanceof LitMaterial || (material as any).isNodeMaterial) return material
        let lit = known.get(material)
        if (!lit) {
          known.set(material, lit = new LitMaterial(this.rig))
          lit.copy(material as any)
          lit.name = material.name
          if (marks && lit.vertexColors) {
            lit.vertexColors = false
            lit.cornerNode = this.corner ??= (attribute('color', 'vec4') as unknown as Vec4).w
          }
          if (material.transparent && /^decal/i.test(material.name)) this.decal(lit)
        }
        return lit
      }
      object.material = Array.isArray(object.material) ? object.material.map(change) : change(object.material)
      if (!Array.isArray(object.material) && /^decal/i.test(object.material.name) && object.material.transparent) this.lay(object)
    })
  }

  /** Level brushes with a measured grid. */
  greybox(solids: readonly Solid[]): Mesh { return greyboxMesh(solids, this.box ??= greyboxMaterial(this.rig)) }

  private bake(root: Object3D, map: Texture, scale: number): void {
    const scales = this.baked.get(map) ?? new Map<number, Vec3>(), baked = scales.get(scale) ?? (vec3((texture(map, uv(1)) as any).rgb).mul(scale)) as unknown as Vec3
    this.baked.set(map, scales.set(scale, baked))
    const known = new Map<LitMaterial, LitMaterial>()
    root.traverse(object => {
      if (!(object instanceof Mesh) || !(object.material instanceof LitMaterial) || !object.geometry.getAttribute('uv1')) return
      let material = known.get(object.material)
      if (!material) {
        known.set(object.material, material = new LitMaterial(this.rig).copy(object.material) as LitMaterial)
        material.baked = baked
      }
      object.material = material
    })
  }
}
