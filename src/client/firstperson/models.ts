// What the first-person tools, the tools of the others and the things in the arena have in common.
import { Color, Mesh, type Material, type Object3D } from 'three/webgpu'
import {
  cameraPosition, diffuseColor, dot, float, materialAO, materialEmissive, normalView, normalize, normalWorld, positionViewDirection, positionWorld, roughness, specularColor, vec3,
} from 'three/tsl'
import type { Engine, LitMaterial } from '../../render/engine.ts'
import { feel } from './tuning.ts'

/** assets/tools/grips.json. Places are metres in the frame of the tool, whose origin is the palm of the right hand: x right, y up, -z ahead. */
export interface Grips {
  tools: Record<string, {
    /** Place of the tool in front of the eye, in metres and degrees. */
    hold: { at: number[]; pitch: number; yaw: number; roll: number }
    axes: Record<string, number[]>
    right: { at: number[]; lean: number }
    /** `turn` is there when the hand carries from below. */
    left: { at: number[]; turn?: [number, number, number, number] }
    muzzle: number[]
    lens?: number[]
    loops: string[]
  }>
}

/** A material that shines, with the strength the art gave it. `spill` is light that falls on the body of the tool. */
export interface Lamp { material: LitMaterial; strength: number; spill: boolean }

const clear: Record<string, { tint: string; density: number; roughness: number }> = {
  glass: { tint: '#c4d6cd', density: 0.05, roughness: 0.05 },
  aqua: { tint: '#2f8f7c', density: 0.42, roughness: 0.06 },
  lens: { tint: '#c9d8e2', density: 0.03, roughness: 0.03 },
}
const spark = new Set(['hot', 'arc', 'filament', 'fuse'])
/** The body of a tool carries the name of the tool, and one of them is called arc as well. Only the body has textures. */
const shines = (material: LitMaterial) => !material.map && spark.has(material.name)

/** Gives a model the materials of the engine and returns the ones that shine. */
export function dress(engine: Engine, root: Object3D): Lamp[] {
  const glasses = new Map<string, Material>(), lamps = new Map<LitMaterial, Lamp>()
  root.traverse(node => {
    if (!(node instanceof Mesh)) return
    const { name } = node.material as Material, look = clear[name]
    if (!look) return
    if (!glasses.has(name)) glasses.set(name, engine.materials.glass(look))
    node.material = glasses.get(name)!
    node.renderOrder = 1
  })
  engine.materials.adopt(root)
  root.traverse(node => {
    if (!(node instanceof Mesh) || clear[node.material.name]) return
    const material = node.material as LitMaterial
    if (material.emissiveMap || shines(material)) lamps.set(material, { material, strength: material.emissiveIntensity, spill: !!material.emissiveMap })
  })
  return [...lamps.values()]
}

/**
 * Gives the own hands a faint light of their own, as if a pale window stood above the left shoulder. In the sun nobody sees it.
 * In the shade it keeps the edges of dark steel apart, so the tool never turns into one black shape.
 */
export function eyeLight(root: Object3D): void {
  const { from, body, sheen, rim } = feel.eyeLight, done = new Set<Material>()
  const toward = normalize(vec3(from[0]!, from[1]!, from[2]!)), facing = dot(normalView, positionViewDirection).saturate()
  const wrapped = dot(normalView, toward).mul(0.5).add(0.5).saturate().pow(2)
  const window = dot(normalView, normalize(toward.add(positionViewDirection))).saturate().pow(18).mul(float(1).sub(roughness.mul(0.7)))
  const light = (diffuseColor.rgb as any).add(specularColor).mul(wrapped.mul(body)).add(window.mul(sheen).add(facing.oneMinus().pow(4).mul(rim)))
  root.traverse(node => {
    if (!(node instanceof Mesh)) return
    const material = node.material as LitMaterial
    if (done.has(material) || material.transparent || !(material as any).isMeshStandardNodeMaterial || shines(material)) return
    done.add(material)
    add(material, light)
  })
}

const add = (material: LitMaterial, light: any) => { material.emissiveNode = ((material.emissiveNode ?? materialEmissive) as any).add(material.aoMap ? light.mul(materialAO) : light) }

/**
 * Light of the ring in the floor on the thing above it, and a pale edge around it, so dark steel stands out from a dark hall.
 * It grows with the distance: near by the steel looks like steel, from afar the outline counts.
 * Runners carry the same tools without this light, so it goes on copies of the materials. `known` lets all things share them.
 */
export function ringLight(root: Object3D, { color, body, sheen, rim, near, far, gain }: { color: string; body: number; sheen: number; rim: number; near: number; far: number; gain: number }, known: Map<Material, Material>): void {
  const pale = vec3(...new Color(color).toArray()), below = vec3(0, -1, 0), facing = dot(normalView, positionViewDirection).saturate()
  const away = positionWorld.sub(cameraPosition), mirrored = away.normalize().reflect(normalWorld).y.negate().saturate()
  const light = (diffuseColor.rgb as any).add(specularColor).mul(dot(normalWorld, below).mul(0.5).add(0.5).saturate().mul(body)).add(mirrored.pow(3).mul(sheen)).add(facing.oneMinus().pow(2.5).mul(rim)).mul(pale).mul(away.length().smoothstep(near, far).mul(gain - 1).add(1))
  root.traverse(node => {
    if (!(node instanceof Mesh)) return
    const own = node.material as LitMaterial
    if (own.transparent || !(own as any).isMeshStandardNodeMaterial || shines(own)) return
    let copy = known.get(own)
    if (!copy) { known.set(own, copy = own.clone()); add(copy as LitMaterial, light) }
    node.material = copy
  })
}
