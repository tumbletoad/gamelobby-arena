import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { zstdDecompressSync } from 'node:zlib'
import { read } from 'ktx-parse'
import { ClampToEdgeWrapping, CompressedTexture, DataUtils, LinearFilter } from 'three/webgpu'
import { Assets } from '../../src/render/assets.ts'
import { createRandom } from '../../src/sim/random.ts'
// @ts-expect-error The packer is plain JavaScript without types.
import { texture, textures, thin } from '../../tools/forge/pack.mjs'
import { decode } from '../../tools/forge/sight.ts'
import { SPARE, bound, fill, needed, places, wrong } from '../../tools/forge/unread.ts'

type Point = [number, number]
/** Faces given in texels of a page, as shares of it. */
const page = (faces: Point[][], width: number, height: number) => Float64Array.from(faces.flat().flatMap(([x, y]) => [x / width, y / height]))
/** Every texel that the filter of a card weighs somewhere on a face, or up to `room` texels beside it, found by walking over the face in small steps. */
function walked(face: Point[], width: number, height: number, room = 0): Set<number> {
  const shown = new Set<number>(), steps = 90, aside = room ? [-room, 0, room] : [0]
  for (let i = 0; i <= steps; i++) for (let j = 0; i + j <= steps; j++) for (const right of aside) for (const down of aside) {
    const [u, v] = [right, down].map((off, k) => (face[0][k] * (steps - i - j) + face[1][k] * i + face[2][k] * j) / steps + off - 0.5), x = Math.floor(u), y = Math.floor(v)
    for (const [dx, dy, weight] of [[0, 0, (1 - u + x) * (1 - v + y)], [1, 0, (u - x) * (1 - v + y)], [0, 1, (1 - u + x) * (v - y)], [1, 1, (u - x) * (v - y)]])
      if (weight > 0) shown.add(Math.min(height - 1, Math.max(0, y + dy)) * width + Math.min(width - 1, Math.max(0, x + dx)))
  }
  return shown
}
/** Faces of every kind on a page: large, small, narrow, a line, a point, and some at its border. */
function many(width: number, height: number): Point[][] {
  const random = createRandom(7), any = (): Point => [random() * width, random() * height], near = ([x, y]: Point, far: number): Point => [Math.min(width, Math.max(0, x + (random() - 0.5) * far)), Math.min(height, Math.max(0, y + (random() - 0.5) * far))]
  const all: Point[][] = [[[0, 0], [width, 0], [0, 3]], [[width, height], [width, height - 0.3], [width - 9, height]], [[8, 8], [8, 8], [8, 8]], [[3.5, 12], [19, 12], [11, 12]], [[4, 4], [20, 20], [12, 12]]]
  for (let i = 0; i < 60; i++) { const a = any(), b = near(a, i % 3 ? 14 : 40); all.push([a, b, i % 4 ? near(a, 10) : near([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 0.02)]) }
  return all
}

test('A block is needed wherever the filter of a card weighs it at a place of a face or up to 1.5 texels beside it, and not much farther', () => {
  const width = 44, height = 32, wide = width / 4
  for (const face of many(width, height)) {
    const need = needed(page([face], width, height), width, height), shown = walked(face, width, height, 1.5), blocks = new Set([...shown].map(i => (Math.floor(i / width) >> 2) * wide + (i % width >> 2))), what = JSON.stringify(face)
    for (const block of blocks) assert.equal(need[block], 1, `${what} reads block ${block}`)
    // The walk misses a little of a corner.
    need.forEach((one, block) => { if (one) assert.ok([...shown].some(i => { const x = i % width - block % wide * 4, y = Math.floor(i / width) - Math.floor(block / wide) * 4; return x >= -2 && x <= 5 && y >= -2 && y <= 5 }), `${what} is far from block ${block}`) })
  }
})

test('One wrong texel is found wherever a face shows it, and up to 1.5 texels beside it', () => {
  const width = 44, height = 32, before = new Uint16Array(width * height * 4)
  for (const face of many(width, height).slice(0, 24)) {
    const faces = page([face], width, height), shown = walked(face, width, height, 1.5), need = needed(faces, width, height)
    for (let i = 0; i < width * height; i++) {
      const after = before.slice(), x = i % width, y = Math.floor(i / width)
      after[i * 4 + i % 3] = 1
      const found = wrong(before, after, faces, width, height), what = `${JSON.stringify(face)} ${x} ${y}`
      if (found.length) assert.deepEqual(found, [{ x, y }], what)
      if (shown.has(i)) assert.equal(found.length, 1, what)
      // The rule keeps every block in which a wrong texel would be found.
      if (found.length) assert.equal(need[(y >> 2) * (width / 4) + (x >> 2)], 1, what)
    }
  }
})

test('A free block becomes the one before it, and a needed one stays', () => {
  const blocks = Uint8Array.from({ length: 6 * 16 }, (_, i) => i), want = [0, 1, 1, 1, 4, 4].flatMap(k => Array.from({ length: 16 }, (_, i) => k * 16 + i))
  assert.equal(fill(blocks, Uint8Array.of(0, 1, 0, 0, 1, 0)), 3)
  assert.deepEqual([...blocks], want)
  assert.throws(() => fill(blocks, new Uint8Array(5)), /are not 5 blocks/)
})

/** A model whose part `light_0` has these faces, and whose other part has one right across the page. `change` gets its words before they are written. The folder stays in the temporary folder of the system. */
function modelOf(faces: Float64Array, change: (json: any) => void = () => {}): string {
  const path = join(mkdtempSync(join(tmpdir(), 'arena-unread-')), 'world.glb'), uv = Uint16Array.from([...faces, 0, 0, 1, 1, 0, 1], v => Math.round(v * 65535)), count = uv.length / 2
  const data = Buffer.concat([Buffer.alloc(count * 12), Buffer.from(uv.buffer)]), part = (first: number, count: number) => ({ bufferView: 1, byteOffset: first * 4, componentType: 5123, normalized: true, count, type: 'VEC2' })
  const order = Buffer.from(Uint32Array.from({ length: count }, (_, i) => i).buffer), word = (...v: number[]) => Buffer.from(Uint32Array.from(v).buffer), mesh = (uv: number, indices: number) => ({ primitives: [{ attributes: { POSITION: 0, TEXCOORD_1: uv }, indices, material: 0 }] })
  const parts = {
    asset: { version: '2.0' }, scenes: [{ nodes: [0, 2] }], nodes: [{ name: 'light_0', children: [1] }, { name: 'iron_green_0_0_0', mesh: 0 }, { name: 'other', mesh: 1 }], meshes: [mesh(1, 3), mesh(2, 4)], materials: [{ name: 'iron_green' }],
    accessors: [{ bufferView: 0, componentType: 5126, count, type: 'VEC3' }, part(0, count - 3), part(count - 3, 3), { bufferView: 2, componentType: 5125, count: count - 3, type: 'SCALAR' }, { bufferView: 2, componentType: 5125, count: 3, type: 'SCALAR' }],
    bufferViews: [{ byteOffset: 0, byteLength: count * 12 }, { byteOffset: count * 12, byteLength: count * 4 }, { byteOffset: count * 16, byteLength: count * 4 }],
  }
  change(parts)
  const json = JSON.stringify(parts), text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4))
  writeFileSync(path, Buffer.concat([word(0x46546c67, 2, 28 + text.length + count * 20, text.length, 0x4e4f534a), text, word(count * 20, 0x004e4942), data, order]))
  return path
}

test('A model is refused when the game could show other faces than those that are read here', async () => {
  const faces = page([[[1, 1], [9, 1], [9, 9]]], 16, 16), ask = (change?: (json: any) => void) => places(modelOf(faces, change), 'light_0')
  assert.equal((await ask()).length, 6)
  // The numbers of the light, and those of the corners.
  for (const i of [1, 3]) await assert.rejects(ask(json => { json.accessors[i].sparse = { count: 1 } }), new RegExp(`Accessor ${i} of .* is sparse`))
  await assert.rejects(ask(json => { json.scenes.push({ nodes: [2] }) }), /needs exactly one scene/)
  await assert.rejects(ask(json => { json.nodes[2].name = 'light_0' }), /light_0 is there twice/)
  await assert.rejects(ask(json => { json.nodes[1].name = 'light_1' }), /light_1 lies inside light_0/)
  const one = { file: 'light_0.ktx2', node: 'light_0' }, two = { file: 'light_1.ktx2', node: 'light_1' }, single = modelOf(faces), double = modelOf(faces, json => { json.nodes[2].name = 'light_1' })
  bound(single, [one]); bound(double, [one, two])
  for (const maps of [[], [two], [one, one], [one, two]]) assert.throws(() => bound(single, maps), /The pages in light\.json are/)
  for (const maps of [[one], [one, { ...two, file: one.file }]]) assert.throws(() => bound(double, maps), /The pages in light\.json are/)
})

test('A light that is packed with its model shows the same as without it, and is smaller', async () => {
  // A square patch, a slanted one, a face narrower than a texel, and room beside them.
  const width = 128, height = 64, corners: Point[][] = [[[1.5, 1.5], [22.5, 1.5], [22.5, 22.5]], [[1.5, 1.5], [22.5, 22.5], [1.5, 22.5]], [[33.5, 1.5], [94.5, 1.5], [33.5, 62.5]], [[101.5, 1.5], [101.5, 50.5], [101.5, 30]]]
  const random = createRandom(3), pixels = Uint16Array.from({ length: width * height * 4 }, (_, i) => DataUtils.toHalfFloat(i % 4 === 3 ? 1 : random() * 2)), source = Buffer.from(pixels.buffer), model = modelOf(page(corners, width, height))
  const faces = await places(model, 'light_0'), options = { kind: 'hdr', width, height }
  assert.equal(faces.length, corners.length * 6)
  // As lib/light.py writes its jobs.
  const raw = join(model, '../light_0.half'), out = join(model, '../light_0.ktx2')
  writeFileSync(raw, source)
  await textures([{ source: raw, out, ...options, model, node: 'light_0' }])
  const whole = await texture(source, options), packed = readFileSync(out), { file, blocks, free } = await thin(whole, { model, node: 'light_0' })
  assert.equal(Buffer.compare(file, packed), 0)
  assert.equal(blocks, 512); assert.equal(free, needed(faces, width, height).filter(one => !one).length)
  assert.ok(free > 150 && packed.length < whole.length * 0.8, `${free} free blocks, ${whole.length} bytes became ${packed.length}`)
  const [before, after] = await decode([whole, packed])
  assert.deepEqual([after.width, after.height], [width, height])
  const all = Array.from({ length: faces.length / 6 }, (_, i) => [0, 2, 4].map(k => [faces[i * 6 + k] * width, faces[i * 6 + k + 1] * height] as Point))
  for (const face of all) for (const i of walked(face, width, height, SPARE)) for (let c = 0; c < 4; c++) assert.equal(after.px[i * 4 + c], before.px[i * 4 + c], `texel ${i % width} ${Math.floor(i / width)}`)
  // Two files that show something else where the narrow face is do not pass for the same one.
  assert.ok(after.px.some((v, i) => v !== before.px[i]))
  assert.ok(wrong(before.px, before.px.map((v, i) => (i >> 2) % width === 101 ? v ^ 1 : v), faces, width, height).length > 40)
  // A part that the model does not have.
  await assert.rejects(thin(whole, { model, node: 'light_1' }), /has no part light_1/)
})

test('The game reads a light without anything that would reach farther than the filter', async () => {
  const assets = new Assets(async () => new ArrayBuffer(0))
  Object.assign(assets, { unpack: async () => new CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }] as any, 4, 4) })
  const light = await assets.texture(new ArrayBuffer(16), 'light')
  assert.deepEqual([light.anisotropy, light.wrapS, light.wrapT, light.magFilter, light.mipmaps!.length], [1, ClampToEdgeWrapping, ClampToEdgeWrapping, LinearFilter, 1])
})

for (const map of readdirSync('maps')) if (existsSync(join('maps', map, 'assets/light.json'))) test(`The light of ${map} that ships has nothing in the room that no face shows`, async () => {
  const folder = join('maps', map, 'assets'), { maps } = JSON.parse(readFileSync(join(folder, 'light.json'), 'utf8')) as { maps: { file: string; node: string; size: Point }[] }
  bound(join(folder, 'world.glb'), maps)
  for (const { file, node, size: [width, height] } of maps) {
    const { levels, pixelWidth, pixelHeight } = read(readFileSync(join(folder, file)))
    assert.deepEqual([levels.length, pixelWidth, pixelHeight], [1, width, height])
    const blocks = zstdDecompressSync(levels[0].levelData), need = needed(await places(join(folder, 'world.glb'), node), width, height), filled = Uint8Array.from(blocks)
    fill(filled, need)
    assert.ok(Buffer.compare(filled, blocks) === 0, `Run node tools/forge/pack.mjs thin ${folder.replaceAll('\\', '/')} <out folder> and take what it writes`)
  }
})
