// What the first-person tools, the tools of the others and the things in the arena have in common.
import { Color, Mesh, NormalGAPacking, type Material, type Object3D } from 'three/webgpu'
import {
  cameraPosition, cameraViewMatrix, diffuseColor, dot, float, Fn, If, int, Loop, materialAO, materialEmissive, normalMap, normalView, normalize, normalWorld, positionViewDirection, positionWorld, roughness, specularColor, texture, vec2, vec3, vec4,
} from 'three/tsl'
import type { Engine, LitMaterial } from '../../render/engine.ts'
import { luminance } from '../../render/tsl.ts'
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
const spark = new Set(['hot', 'arc', 'filament', 'fuse', 'level'])
/** The body of a tool carries the name of the tool, and one of them is called arc as well. Only the body has textures. */
const shines = (material: LitMaterial) => !material.map && spark.has(material.name)

/** The normal maps of the tools hold how far a face leans to the right in the colour and how far up in the opacity, see tools/forge/tools/assemble.mjs. */
function twoWays({ normalMap: map, normalScale }: LitMaterial) {
  const node = normalMap(texture(map!), vec2(normalScale.x, normalScale.y)) as any
  node.unpackNormalMode = NormalGAPacking
  return node
}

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
    if (material.normalMap && !material.normalNode) material.normalNode = twoWays(material)
    if (material.emissiveMap || shines(material)) lamps.set(material, { material, strength: material.emissiveIntensity, spill: !!material.emissiveMap })
  })
  return [...lamps.values()]
}

/**
 * What a shot adds to the upper faces of the own hands. Its light stands ahead of the mouth, a little lower than the top of the tool, so as a point it
 * misses everything the eye sees. In truth smoke, walls and ceiling throw it back from above. Here every short light close ahead of the eye is met once
 * more from `lift` metres higher. Lamps overhead and lights far away work as they are.
 * Strength, colour, life and the limit for flashes stay those of the effects. It fades between a dark place and a bright one, so a shot in the sun looks as it did.
 */
const caught = (engine: Engine) => {
  const { flashes, volume } = engine.light, { lift, body, sheen, most, near, dark, bright } = feel.flashLight, up = vec3(0, 1, 0)
  return Fn(() => {
    const sum = vec3(0).toVar()
    If((flashes.count as any).greaterThan(0), () => {
      const eye = cameraPosition.sub(positionWorld).normalize().toConst(), gloss = roughness.oneMinus().mul(40).add(6).toConst()
      Loop({ start: int(0), end: int(flashes.count), type: 'int', condition: '<' }, ({ i }: any) => {
        const place = flashes.row(i.mul(2)).toConst(), seen = cameraViewMatrix.mul(vec4(place.xyz, 1)).xyz.toConst(), away = seen.length().toConst()
        const close = away.smoothstep(near[0]!, near[1]!).oneMinus().mul(seen.z.negate().div(away).smoothstep(0.85, 0.95)).toConst()
        If(close.greaterThan(0), () => {
          const way = place.xyz.add(up.mul(lift)).sub(positionWorld).toConst(), far = way.length().toConst(), toward = way.div(far).toConst()
          const facing = dot(normalWorld, toward).saturate(), mirrored = dot(normalWorld, normalize(toward.add(eye))).saturate().pow(gloss)
          const power = (flashes.row(i.mul(2).add(1)) as any).xyz.mul(far.mul(place.w).pow(4).oneMinus().saturate().pow(2)).div(far.mul(far).add(0.05))
          sum.addAssign(power.mul(close).mul(facing).mul(mirrored.mul(sheen).add(body)))
        })
      })
      sum.divAssign(luminance(sum).div(most).add(1))
      sum.mulAssign(luminance(volume.sample(cameraPosition, up).mean).smoothstep(dark, bright).oneMinus())
    })
    return sum
  })() as any
}

/**
 * Gives the own hands a faint light of their own, as if a pale window stood above the left shoulder. In the sun nobody sees it.
 * In the shade it keeps the edges of dark steel apart, so the tool never turns into one black shape. It also lets them catch the light of shots.
 */
export function eyeLight(engine: Engine, root: Object3D, strength = 1): void {
  const { from, body, sheen, rim } = feel.eyeLight, done = new Set<Material>()
  const toward = normalize(vec3(from[0]!, from[1]!, from[2]!)), facing = dot(normalView, positionViewDirection).saturate()
  const wrapped = dot(normalView, toward).mul(0.5).add(0.5).saturate().pow(2)
  const window = dot(normalView, normalize(toward.add(positionViewDirection))).saturate().pow(18).mul(float(1).sub(roughness.mul(0.7)))
  const light = (diffuseColor.rgb as any).add(specularColor).mul(caught(engine).add(wrapped.mul(body * strength))).add(window.mul(sheen * strength).add(facing.oneMinus().pow(4).mul(rim)))
  root.traverse(node => {
    if (!(node instanceof Mesh)) return
    const material = node.material as LitMaterial
    if (done.has(material) || material.transparent || !(material as any).isMeshStandardNodeMaterial || shines(material)) return
    done.add(material)
    add(material, light)
  })
}

const add = (material: LitMaterial, light: any) => { material.emissiveNode = ((material.emissiveNode ?? materialEmissive) as any).add(material.aoMap ? light.mul(material.aoNode ?? materialAO) : light) }

/**
 * Light of the ring in the floor on the thing above it, and from afar a pale stripe on its upper edges, so its outline shows before any wall.
 * Near by the steel looks like steel. Runners carry the same tools without this light, so it goes on copies of the materials. `known` lets all things share them.
 */
export function ringLight(root: Object3D, { white, tint, tinted, body, sheen, rim, near, far, crown }: { white: string; tint: string; tinted: number; body: number; sheen: number; rim: number; near: number; far: number; crown: number }, known: Map<Material, Material>): void {
  const pale = new Color(white), below = vec3(0, -1, 0), facing = dot(normalView, positionViewDirection).saturate()
  const away = positionWorld.sub(cameraPosition), afar = away.length().smoothstep(near, far), mirrored = away.normalize().reflect(normalWorld).y.negate().saturate()
  const thrown = (diffuseColor.rgb as any).add(specularColor).mul(dot(normalWorld, below).mul(0.5).add(0.5).saturate().mul(body)).add(mirrored.pow(3).mul(sheen)).add(facing.oneMinus().pow(2.5).mul(rim))
  const light = thrown.mul(vec3(...pale.toArray())).add(vec3(...pale.clone().lerp(new Color(tint), tinted).toArray()).mul(normalWorld.y.smoothstep(0.5, 0.85).mul(afar).mul(crown)))
  root.traverse(node => {
    if (!(node instanceof Mesh)) return
    const own = node.material as LitMaterial
    if (own.transparent || !(own as any).isMeshStandardNodeMaterial || shines(own)) return
    let copy = known.get(own)
    if (!copy) { known.set(own, copy = own.clone()); add(copy as LitMaterial, light) }
    node.material = copy
  })
}
