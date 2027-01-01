// The runner as it ships, read without a renderer: bones and clips for the rig, and its meshes as plain numbers.
import { NodeIO, type Mesh } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Anatomy, Bones, RUNNER, type RigSource } from '../../src/render/runner/index.ts'

export interface Shape { name: string; at: Float32Array; uv: Float32Array; joints: Uint16Array; weights: Float32Array; index: Uint32Array }

/** `from` is the folder with the model. The variable RUNNER_SET names another one, to look at a build that does not ship yet. */
export async function load(file: 'runner' | 'arms', from = process.env.RUNNER_SET ? pathToFileURL(process.env.RUNNER_SET + '/') : new URL(`../../assets/${RUNNER}/`, import.meta.url)) {
  await MeshoptDecoder.ready
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
  const root = (await io.read(fileURLToPath(new URL(file + '.glb', from)))).getRoot()
  const joints = root.listSkins()[0].listJoints()
  const source: RigSource = {
    bones: joints.map(node => ({ name: node.getName(), parent: joints.indexOf(node.getParentNode()!), position: node.getTranslation(), rotation: node.getRotation() })),
    sockets: joints.flatMap(node => node.listChildren().filter(c => !joints.includes(c)).map(c => ({ name: c.getName(), bone: node.getName(), position: c.getTranslation(), rotation: c.getRotation() }))),
    clips: root.listAnimations().map(clip => {
      const channels = clip.listChannels(), numbers = (a: { getCount(): number; getElement(i: number, to: number[]): number[] }) => Float32Array.from(Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, [])).flat())
      const times = channels.map(c => numbers(c.getSampler()!.getInput()!)).reduce((a, b) => b.length > a.length ? b : a, new Float32Array(1))
      return { name: clip.getName(), times, tracks: channels.map(c => ({ bone: c.getTargetNode()!.getName(), kind: c.getTargetPath() === 'rotation' ? 'turn' as const : 'move' as const, values: numbers(c.getSampler()!.getOutput()!) })) }
    }),
  }
  return { source, nodes: root.listNodes().map(n => n.getName()), shapes: root.listNodes().filter(n => n.getMesh()).map(n => shape(n.getName(), n.getMesh()!)) }
}

function shape(name: string, mesh: Mesh): Shape {
  const [p] = mesh.listPrimitives(), read = (key: string, size: number) => {
    const a = p.getAttribute(key)!, out = new Float32Array(a.getCount() * size), one: number[] = []
    for (let i = 0; i < a.getCount(); i++) out.set(a.getElement(i, one), i * size)
    return out
  }
  return { name, at: read('POSITION', 3), uv: read('TEXCOORD_0', 2), joints: Uint16Array.from(read('JOINTS_0', 4)), weights: read('WEIGHTS_0', 4), index: Uint32Array.from(p.getIndices()!.getArray()!) }
}

export const anatomyOf = (source: RigSource) => new Anatomy(new Bones(source))

/** Moves the vertices of a shape by skin matrices. */
export function bend(shape: Shape, matrices: Float32Array, out = new Float32Array(shape.at.length)) {
  const { at, joints, weights } = shape
  for (let i = 0; i < at.length / 3; i++) {
    const x = at[i * 3], y = at[i * 3 + 1], z = at[i * 3 + 2]
    let a = 0, b = 0, c = 0
    for (let k = i * 4; k < i * 4 + 4; k++) {
      const w = weights[k], m = joints[k] * 16
      if (!w) continue
      a += w * (matrices[m] * x + matrices[m + 4] * y + matrices[m + 8] * z + matrices[m + 12])
      b += w * (matrices[m + 1] * x + matrices[m + 5] * y + matrices[m + 9] * z + matrices[m + 13])
      c += w * (matrices[m + 2] * x + matrices[m + 6] * y + matrices[m + 10] * z + matrices[m + 14])
    }
    out[i * 3] = a; out[i * 3 + 1] = b; out[i * 3 + 2] = c
  }
  return out
}

/** Pieces of a shape that hang together, with vertices at one place counted as one. */
export function pieces(shape: Shape): number[][] {
  const count = shape.at.length / 3, same = new Map<string, number>(), root = Int32Array.from({ length: count }, (_, i) => i)
  const find = (i: number) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i }
  for (let i = 0; i < count; i++) {
    const key = `${shape.at[i * 3].toFixed(4)},${shape.at[i * 3 + 1].toFixed(4)},${shape.at[i * 3 + 2].toFixed(4)},${shape.joints[i * 4]}`, first = same.get(key)
    if (first === undefined) same.set(key, i); else root[i] = first
  }
  for (let i = 0; i < shape.index.length; i += 3) { const a = find(shape.index[i]); root[find(shape.index[i + 1])] = a; root[find(shape.index[i + 2])] = a }
  const out = new Map<number, number[]>()
  for (const i of new Set(shape.index)) { const r = find(i); if (out.has(r)) out.get(r)!.push(i); else out.set(r, [i]) }
  return [...out.values()]
}
