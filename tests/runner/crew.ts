// The bodies of a match as the game draws them, with the model that ships and without a renderer: for whoever has to know where the figure in the picture is.
import { readFile } from 'node:fs/promises'
import { MeshoptDecoder } from 'meshoptimizer'
import { MeshBasicMaterial, type Object3D, type SkinnedMesh } from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createCrew } from '../../src/client/crew.ts'
import type { Slot } from '../../src/net/client.ts'
import type { Model } from '../../src/render/assets.ts'
import type { Engine } from '../../src/render/engine.ts'
import { RUNNER, Runners } from '../../src/render/runner/index.ts'
import type { RigSkeleton } from '../../src/render/runner/model.ts'
import { bend, load, type Shape } from './load.ts'
import { boneOf } from './outline.ts'

const file = await readFile(new URL(`../../assets/${RUNNER}/runner.glb`, import.meta.url)), plain = new MeshBasicMaterial()
const model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '')
Runners.load = async () => new (Runners as any)(model as unknown as Model, { body: plain, arms: plain, optic: plain })

const light = { volume: { level: () => 1 }, towardsSun: { x: 0, y: 1, z: 0 }, color: { value: { r: 1, g: 1, b: 1 } } }
const { source, shapes } = await load('runner'), head = source.bones.findIndex(bone => bone.name === 'head')
const levels = [0, 1, 2, 3].map(level => {
  const parts = shapes.filter(s => s.name === 'body_' + level || s.name === 'arms_' + level)
  const shape = { at: Float32Array.from(parts.flatMap(s => [...s.at])), joints: Uint16Array.from(parts.flatMap(s => [...s.joints])), weights: Float32Array.from(parts.flatMap(s => [...s.weights])) } as Shape
  const crown = Array.from({ length: shape.at.length / 3 }, (_, v) => v).filter(v => boneOf(shape, v) === head)
  return { shape, crown, all: new Float32Array(shape.at.length), geometry: (model.scene.getObjectByName('body_' + level) as SkinnedMesh).geometry }
})
/** Only the textures, the tools and the picture itself are left out. */
export async function bodies(count: number, self = 0) {
  const roots: Object3D[] = [], engine = { assets: {}, materials: {}, scene: { add: (root: Object3D) => roots.push(root) }, contacts: { add() {} }, light } as unknown as Engine
  const crew = await createCrew(engine, { slots: Array<Slot>(count).fill({} as Slot), self, colors: Array(count).fill('#888') }, Promise.resolve({ tool: () => null } as never))
  return {
    ...crew,
    /** Every vertex of the armour in the last picture, at its actual level of detail, and those of the helmet alone. */
    armour(slot: number) {
      const { position: { x, y, z }, rotation, children } = roots[slot]!, c = Math.cos(rotation.y), s = Math.sin(rotation.y)
      const mesh = children.find(o => o.visible && levels.some(l => l.geometry === (o as SkinnedMesh).geometry)) as SkinnedMesh
      const level = levels.findIndex(l => l.geometry === mesh.geometry), { shape, all, crown } = levels[level]!
      bend(shape, (mesh.skeleton as RigSkeleton).next, all)
      const at = new Float64Array(all.length), helmet = new Float64Array(crown.length * 3)
      for (let i = 0; i < at.length; i += 3) { const a = all[i]!, b = all[i + 2]!; at[i] = x + a * c + b * s; at[i + 1] = all[i + 1]! + y; at[i + 2] = z - a * s + b * c }
      crown.forEach((v, i) => helmet.set(at.subarray(v * 3, v * 3 + 3), i * 3))
      return { at, helmet, level }
    },
  }
}
