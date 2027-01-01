// How many triangles a runner costs in the picture and in the map of the sun, by distance. Eight of them may stand close together.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { MeshoptDecoder } from 'meshoptimizer'
import { Color, Layers, MeshBasicMaterial, SkinnedMesh } from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Model } from '../../src/render/assets.ts'
import { SunShadow } from '../../src/render/light/shadow.ts'
import { RUNNER, Runners } from '../../src/render/runner/index.ts'
import { input } from './play.ts'

const file = await readFile(process.env.RUNNER_SET ? process.env.RUNNER_SET + '/runner.glb' : new URL(`../../assets/${RUNNER}/runner.glb`, import.meta.url)), plain = new MeshBasicMaterial()
const model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '')
// Only the loading of the textures is left out.
const kit: Runners = new (Runners as any)(model as unknown as Model, { body: plain, arms: plain, optic: plain }), body = kit.create(new Color('#ff5a36'))
const picture = new Layers(), sun = new SunShadow()

/** Triangles at so many metres from the eye, in the view of the game: 103 degrees over the width of 16 to 9. */
function cost(metres: number) {
  body.update(input(), 1 / 60, metres * Math.tan(103 / 360 * Math.PI) * 9 / 16 / Math.tan(Math.PI / 6))
  const out = { picture: 0, shadow: 0, least: Infinity }
  body.root.traverse(o => {
    if (!(o instanceof SkinnedMesh) || !o.visible) return
    const triangles = o.geometry.index!.count / 3
    if (o.layers.test(picture)) out.picture += triangles
    if (o.castShadow && o.layers.test(sun.camera.layers)) { out.shadow += triangles; out.least = Math.min(out.least, o.geometry.boundingSphere!.radius) }
  })
  return out
}

test('a runner costs less the further away it is, and its shadow never costs more than the second level', () => {
  const list = [2, 3.3, 3.7, 7, 7.6, 20, 22, 60].map(metres => ({ metres, ...cost(metres) }))
  console.table(list.map(({ metres, picture, shadow }) => ({ metres, picture, shadow, 'eight runners': 8 * (picture + shadow) })))
  const [close, edge, second, end, middle, , far] = list
  assert.equal(close!.picture, edge!.picture)
  assert.equal(second!.picture, end!.picture)
  assert.ok(close!.picture < 47_000 && second!.picture < 18_600 && middle!.picture < 13_600 && far!.picture < 8_500)
  for (const one of list) {
    assert.ok(one.shadow > 0 && one.shadow <= second!.picture, `${one.shadow} triangles in the shadow at ${one.metres} m`)
    // On low quality only what reaches a metre throws a moving shadow.
    assert.ok(one.least > 1)
  }
})

test('nobody who stands right where the level changes goes back and forth', () => {
  for (const line of [3.5, 7.3, 21]) {
    const seen = Array.from({ length: 40 }, (_, i) => cost(line + Math.sin(i * 2.1) * line * 0.01).picture)
    assert.equal(new Set(seen).size, 1, `${line} m`)
  }
})
