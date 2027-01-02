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
const { source, shapes } = await load('runner'), parts = shapes.filter(s => s.name === 'body_0' || s.name === 'arms_0')
const near = { at: Float32Array.from(parts.flatMap(s => [...s.at])), joints: Uint16Array.from(parts.flatMap(s => [...s.joints])), weights: Float32Array.from(parts.flatMap(s => [...s.weights])) } as Shape, all = new Float32Array(near.at.length)
const head = source.bones.findIndex(bone => bone.name === 'head'), crown = Array.from({ length: all.length / 3 }, (_, v) => v).filter(v => boneOf(near, v) === head)
/** Only the textures, the tools and the picture itself are left out. */
export async function bodies(count: number, self = 0) {
  const roots: Object3D[] = [], engine = { assets: {}, materials: {}, scene: { add: (root: Object3D) => roots.push(root) }, contacts: { add() {} }, light } as unknown as Engine
  const crew = await createCrew(engine, { slots: Array<Slot>(count).fill({} as Slot), self, colors: Array(count).fill('#888') }, Promise.resolve({ tool: () => null } as never))
  return {
    ...crew,
    /** Every vertex of the near armour of somebody where the last picture has it, three numbers each, and those of the helmet alone. */
    armour(slot: number) {
      const { position: { x, y, z }, rotation, children } = roots[slot]!, { skeleton } = children.find(o => (o as SkinnedMesh).isSkinnedMesh) as SkinnedMesh, c = Math.cos(rotation.y), s = Math.sin(rotation.y)
      bend(near, (skeleton as RigSkeleton).next, all)
      const at = new Float64Array(all.length), helmet = new Float64Array(crown.length * 3)
      for (let i = 0; i < at.length; i += 3) { const a = all[i]!, b = all[i + 2]!; at[i] = x + a * c + b * s; at[i + 1] = all[i + 1]! + y; at[i + 2] = z - a * s + b * c }
      crown.forEach((v, i) => helmet.set(at.subarray(v * 3, v * 3 + 3), i * 3))
      return { at, helmet }
    },
  }
}
