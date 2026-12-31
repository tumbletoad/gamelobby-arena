import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { NodeIO, type Document } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
// @ts-expect-error The build scripts are plain JavaScript.
import { derived, root } from '../../tools/maps.mjs'

// A map may have a surface of the library a second time, under a name of its own and in another colour. The model has to say which surface that is, or
// tools/forge/pack.mjs does not know how many metres its picture covers. Boards and tiles then come out two or three times too small.
const library: Record<string, { tile?: number; decal?: boolean }> = JSON.parse(readFileSync(root + 'tools/forge/surfaces/surfaces.json', 'utf8'))
const maps: string[] = derived().maps.map(({ id }: { id: string }) => id)

/** The copies that the scenery of a map dresses, and the surface of each. They stand in its place.json or in scenery.ts itself. */
function copies(id: string): Map<string, string> {
  const looks: Record<string, { surface?: string }> = JSON.parse(readFileSync(`${root}maps/${id}/art/place.json`, 'utf8')).looks ?? {}, written = readFileSync(`${root}maps/${id}/scenery.ts`, 'utf8').matchAll(/^\s*(\w+): \{ surface: '(\w+)'/gm)
  return new Map([...Object.entries(looks).map(([name, { surface = name }]) => [name, surface] as const), ...Array.from(written, ([, name, surface]) => [name, surface] as const)].filter(([name, surface]) => name !== surface))
}

/** Of each material how many metres one repeat covers, on half of its area, and that area. */
function sizes(model: Document): Map<string, { metres: number; area: number }> {
  const parts = new Map<string, [number, number][]>()
  for (const node of model.getRoot().listNodes()) for (const part of node.getMesh()?.listPrimitives() ?? []) {
    const uv = part.getAttribute('TEXCOORD_0')?.getArray(), at = part.getAttribute('POSITION')!.getArray()!, order = part.getIndices()!.getArray()!, name = part.getMaterial()!.getName(), scale = Math.cbrt(Math.abs(node.getWorldScale().reduce((a, b) => a * b)))
    if (!uv) continue
    const list = parts.get(name) ?? parts.set(name, []).get(name)!
    for (let i = 0; i < order.length; i += 3) {
      const [a, b, c] = [order[i], order[i + 1], order[i + 2]], side = (to: number, k: number) => at[to * 3 + k] - at[a * 3 + k], turn = (to: number, k: number) => uv[to * 2 + k] - uv[a * 2 + k]
      const area = Math.hypot(...[0, 1, 2].map(k => side(b, (k + 1) % 3) * side(c, (k + 2) % 3) - side(b, (k + 2) % 3) * side(c, (k + 1) % 3))) * scale * scale / 2, share = Math.abs(turn(b, 0) * turn(c, 1) - turn(c, 0) * turn(b, 1)) / 2
      if (area) list.push([Math.sqrt(area / share), area])
    }
  }
  return new Map(Array.from(parts, ([name, list]) => {
    const area = list.reduce((sum, [, one]) => sum + one, 0)
    let gone = 0
    return [name, { area, metres: list.sort((a, b) => a[0] - b[0]).find(([, one]) => (gone += one) >= area / 2)?.[0] ?? 0 }]
  }))
}

test('A copy of a surface names it in the model, and shows its picture in the same size', async () => {
  await MeshoptDecoder.ready
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }), wrong: string[] = []
  await Promise.all(maps.map(async id => {
    const known = copies(id)
    for (const file of ['world.glb', 'props.glb', 'moving.glb']) {
      const path = `${root}maps/${id}/assets/${file}`
      if (!existsSync(path)) continue
      const model = await io.read(path), size = sizes(model)
      for (const material of model.getRoot().listMaterials()) {
        const name = material.getName(), surface = known.get(name), { tile = 1, decal } = library[surface!] ?? {}, { metres, area } = size.get(name) ?? { metres: 0, area: 0 }
        if (!surface) continue
        if (material.getExtras().surface !== surface) wrong.push(`${id} ${file}: ${name} does not say that it is ${surface}`)
        // Signs lie on their sheet one by one. Turned and tiny parts stretch a picture, and rock may be larger on purpose.
        if (!decal && area > 20 && metres < tile * 0.9) wrong.push(`${id} ${file}: ${name} shows ${surface} at ${metres.toFixed(2)} m instead of ${tile} m, on ${area.toFixed(0)} m²`)
      }
    }
  }))
  assert.deepEqual(wrong, [])
})
