// Where the smoothing over time believes that a runner was in the last picture, while the levels of detail take turns. A wrong answer blurs the whole body for a picture.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { MeshoptDecoder } from 'meshoptimizer'
import { Color, Layers, MeshBasicMaterial, SkinnedMesh, Vector3 } from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Model } from '../../src/render/assets.ts'
import { motion, previousModel } from '../../src/render/frame/motion.ts'
import { RUNNER, Runners } from '../../src/render/runner/index.ts'
import { input } from './play.ts'

const file = await readFile(process.env.RUNNER_SET ? process.env.RUNNER_SET + '/runner.glb' : new URL(`../../assets/${RUNNER}/runner.glb`, import.meta.url)), plain = new MeshBasicMaterial()
const model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '')
// Only the loading of the textures is left out.
const kit: Runners = new (Runners as any)(model as unknown as Model, { body: plain, arms: plain, optic: plain })
/** Metres that somebody runs between two pictures. */
const STEP = 8.1 / 60

/** A runner who goes away from the eye along x, picture by picture. */
function walk() {
  const body = kit.create(new Color('#ff5a36')), layers = new Layers()
  /** The next picture, with the runner so many metres away. For each mesh in it, where that is said to have stood in the picture before. Nothing is asked while nobody looks. */
  return (x: number, seen = true) => {
    body.update(input({ x, vx: 8.1 }), 1 / 60, x * Math.tan(103 / 360 * Math.PI) * 9 / 16 / Math.tan(Math.PI / 6))
    body.root.updateMatrixWorld(true)
    motion.frame++
    const before: number[] = []
    let triangles = 0
    if (seen) body.root.traverse(object => {
      if (!(object instanceof SkinnedMesh) || !object.visible || !object.layers.test(layers)) return
      ;(previousModel as any).update({ object })
      before.push(new Vector3().setFromMatrixPosition(previousModel.value as any).x)
      triangles += object.geometry.index!.count / 3
    })
    return { before, triangles }
  }
}

test('a level that takes over knows where the runner stood in the last picture, on the way out and back', () => {
  const picture = walk(), count = Math.ceil(22 / STEP), way = Array.from({ length: count * 2 }, (_, i) => 2 + (i < count ? i : count * 2 - i) * STEP)
  let last = picture(way[0]!), changes = 0
  way.slice(1).forEach((x, i) => {
    const now = picture(x)
    if (now.triangles !== last.triangles) changes++
    assert.ok(now.before.length > 1)
    for (const was of now.before) assert.ok(Math.abs(was - way[i]!) < 1e-6, `at ${x.toFixed(2)} m it is said to have stood at ${was.toFixed(2)} m, and it was at ${way[i]!.toFixed(2)} m`)
    last = now
  })
  assert.equal(changes, 6)
})

test('whoever comes back into view has no past, also with another level', () => {
  const picture = walk()
  picture(3)
  for (const x of [3.1, 3.2]) picture(x, false)
  for (const was of picture(5).before) assert.ok(Math.abs(was - 5) < 1e-6)
  // The level changes while nobody looks.
  picture(9, false)
  for (const was of picture(9.1).before) assert.ok(Math.abs(was - 9.1) < 1e-6)
})
