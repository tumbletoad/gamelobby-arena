// Finds black places in the baked light of a map, as far as a runner can see them. White light reaches every open corner after a few
// bounces, so a visible place without any is a fault of the bake or of a face that looks the wrong way.
// node tools/forge/dark.ts <map> [folder of a bake]
// A slit or a narrow foot is dark by itself. Only places with room before them count: a quarter of what they look at is more than two metres away.
// "beside light" means that the same face is lit within 1.5 m: the bake lost the light there. "all dark" means the whole face, often one that is turned inwards.
// Ends with 1 when it finds more than a tenth of a square metre.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { createRandom } from '../../src/sim/random.ts'
import { createTrace } from '../../src/sim/solids.ts'
import { World } from '../../src/sim/world.ts'
import { loadMap, readNav } from '../play/maps.ts'

type Vec = [number, number, number]
/** A regular grid over the arena. `first` says where the list of a cell starts in `items`. */
interface Grid { low: Vec; size: Vec; first: Int32Array; items: Int32Array }
interface Task { id: string; from: number; every: number; spots: Float32Array; eyes: Float32Array; corners: Float32Array; grid: Grid; seen: Int32Array; open: Float32Array }
const STEP = 0.25, FAR = 32, EYE = 1.62, DARK = 0.02, THREADS = 8, ROOM = 12, REACH = 2, OPEN = 0.25
// A dial half a millimetre before a plate already hides it. Two skins closer than this fight for the pixel, so both count as seen.
const SKIN = 0.0002
// 32 directions over half a sphere, more of them near its middle, as light counts there.
const WAYS = Array.from({ length: 32 }, (_, i): Vec => { const r = Math.sqrt((i + 0.5) / 32), a = i * 2.39996; return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)] })
const shared = <T extends Float32Array | Int32Array>(kind: { new (b: SharedArrayBuffer): T; BYTES_PER_ELEMENT: number }, count: number) => new kind(new SharedArrayBuffer(count * kind.BYTES_PER_ELEMENT))

if (isMainThread) await main(); else await look(workerData as Task)

/** One thread of the sight test: writes for every spot from which place a runner sees it, counted from 1. */
async function look({ id, from, every, spots, eyes, corners, grid, seen, open }: Task): Promise<void> {
  const map = await loadMap(id), world = new World(map, { teams: map.teams ? [0, 1] : [-1, -1], settings: {}, random: createRandom(1), countdown: 0 }), trace = createTrace()
  world.step([]); world.step([])
  const tried = new Int32Array(corners.length / 9).fill(-1)
  let turn = 0
  /** Whether something of the picture itself, like a panel before a wall, stands within `far` metres. */
  const covered = (p: Vec, d: Vec, far: number): boolean => {
    turn++
    for (let t = 0; t <= far; t += 0.25) {
      const cell = cellOf(grid, p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t)
      if (cell < 0) continue
      for (let k = grid.first[cell]; k < grid.first[cell + 1]; k++) {
        const one = grid.items[k], o = one * 9
        if (tried[one] === turn) continue
        tried[one] = turn
        const ax = corners[o + 3] - corners[o], ay = corners[o + 4] - corners[o + 1], az = corners[o + 5] - corners[o + 2], bx = corners[o + 6] - corners[o], by = corners[o + 7] - corners[o + 1], bz = corners[o + 8] - corners[o + 2]
        const hx = d[1] * bz - d[2] * by, hy = d[2] * bx - d[0] * bz, hz = d[0] * by - d[1] * bx, det = ax * hx + ay * hy + az * hz
        if (Math.abs(det) < 1e-9) continue
        const sx = p[0] - corners[o], sy = p[1] - corners[o + 1], sz = p[2] - corners[o + 2], u = (sx * hx + sy * hy + sz * hz) / det
        if (u < 0 || u > 1) continue
        const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det
        if (v < 0 || u + v > 1) continue
        const at = (bx * qx + by * qy + bz * qz) / det
        if (at > 0 && at < far) return true
      }
    }
    return false
  }
  const before = new Int32Array(eyes.length / 3)
  for (let i = from; i < seen.length; i += every) {
    const [x, y, z, a, b, c] = spots.subarray(i * 6, i * 6 + 6)
    let count = 0
    for (let e = 0; e < eyes.length; e += 3) {
      const dx = eyes[e] - x, dy = eyes[e + 1] - y, dz = eyes[e + 2] - z, up = dx * a + dy * b + dz * c, far = dx * dx + dy * dy + dz * dz
      if (up > 0 && far < FAR * FAR && up * up > far * 0.0064) before[count++] = e
    }
    // Up to 60 places, near and far ones mixed.
    for (let k = 0, step = Math.max(1, count / 60); k < count; k += step) {
      const e = before[Math.floor(k)], dx = eyes[e] - x, dy = eyes[e + 1] - y, dz = eyes[e + 2] - z, far = Math.hypot(dx, dy, dz)
      world.space.ray(trace, eyes[e], eyes[e + 1], eyes[e + 2], x + a * 0.05, y + b * 0.05, z + c * 0.05, 1)
      if (trace.t === 1 && !covered([x + a * SKIN, y + b * SKIN, z + c * SKIN], [dx / far, dy / far, dz / far], far - 0.3)) { seen[i] = e / 3 + 1; break }
    }
    if (seen[i]) for (const [u, v, w] of WAYS) {
      const [p, q] = Math.abs(b) > 0.9 ? [[1, 0, 0], [0, 0, 1]] : [[-c, 0, a].map(k => k / Math.hypot(a, c)), [0, 1, 0]]
      const d = [0, 1, 2].map(k => p[k] * u + q[k] * v + [a, b, c][k] * w), long = Math.hypot(...d)
      if (!covered([x + a * SKIN, y + b * SKIN, z + c * SKIN], d.map(k => k / long) as Vec, REACH)) open[i] += 1 / WAYS.length
    }
  }
  parentPort!.postMessage('done')
}

function cellOf({ low, size }: Grid, x: number, y: number, z: number): number {
  const i = Math.floor(x - low[0]), j = Math.floor(y - low[1]), k = Math.floor(z - low[2])
  return i < 0 || j < 0 || k < 0 || i >= size[0] || j >= size[1] || k >= size[2] ? -1 : (i * size[1] + j) * size[2] + k
}

async function main(): Promise<void> {
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url))), [id, folder = join(root, 'maps', id ?? '', 'assets')] = process.argv.slice(2)
  if (!id) { console.error('node tools/forge/dark.ts <map> [folder of a bake]'); process.exit(2) }
  const nav = readNav(id)
  if (!nav) throw new Error('No walkable places for ' + id)
  const { Nav } = await import('../../src/bots/nav.ts'), ways = new Nav(nav), eyes = shared(Float32Array, ways.x.length * 3)
  for (let i = 0; i < ways.x.length; i++) eyes.set([ways.x[i], ways.y[i] + EYE, ways.z[i]], i * 3)
  const low: Vec = [1e9, 1e9, 1e9], high: Vec = [-1e9, -1e9, -1e9]
  eyes.forEach((v, i) => { low[i % 3] = Math.min(low[i % 3], Math.floor(v - ROOM)); high[i % 3] = Math.max(high[i % 3], Math.ceil(v + ROOM)) })

  // Every triangle of the still things can hide a place. Only those with a light map have light to look at. Decals and glass hide nothing.
  await MeshoptDecoder.ready
  const { maps } = JSON.parse(readFileSync(join(folder, 'light.json'), 'utf8')) as { maps: { file: string; node: string }[] }
  const lights = await readLights(maps.map(m => join(folder, m.file))), corners: number[] = [], walls: { q: Vec[]; uv: number[][]; mat: string; page: number; n: Vec; twice: number }[] = []
  for (const name of ['world.glb', 'props.glb']) for (const { q, uv, mat, clear, page } of triangles(join(folder, name), maps.map(m => m.node))) {
    if ([0, 1, 2].some(c => Math.max(q[0][c], q[1][c], q[2][c]) < low[c] || Math.min(q[0][c], q[1][c], q[2][c]) > high[c])) continue
    const a = q[1].map((x, c) => x - q[0][c]), b = q[2].map((x, c) => x - q[0][c]), cross = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], twice = Math.hypot(...cross)
    if (twice < 1e-7) continue
    if (!clear) corners.push(...q[0], ...q[1], ...q[2])
    if (uv && twice >= 0.004) walls.push({ q, uv, mat, page, n: cross.map(x => x / twice) as Vec, twice })
  }
  /** Goes over a wall in steps of STEP. */
  const over = ({ q, uv, page, twice }: typeof walls[0], visit: (p: Vec, light: number, area: number) => void) => {
    const N = Math.max(1, Math.min(160, Math.ceil(Math.max(Math.hypot(...q[1].map((x, c) => x - q[0][c])), Math.hypot(...q[2].map((x, c) => x - q[0][c]))) / STEP)))
    for (let j = 0; j < N; j++) for (let k = 0; j + k < N; k++) {
      const s = (j + 1 / 3) / N, t = (k + 1 / 3) / N, r = 1 - s - t, p = [0, 1, 2].map(c => q[0][c] * r + q[1][c] * s + q[2][c] * t) as Vec
      if (p.some((x, c) => x < low[c] || x > high[c])) continue
      visit(p, lights[page](uv[0][0] * r + uv[1][0] * s + uv[2][0] * t, uv[0][1] * r + uv[1][1] * s + uv[2][1] * t), twice / (N * (N + 1)))
    }
  }
  // One place in sixteen tells how bright the map usually is. After that only the dark ones are kept.
  const some: number[] = [], at: number[] = [], light: number[] = [], area: number[] = [], kind: string[] = []
  let places = 0
  for (const wall of walls) over(wall, (_, v) => { if (places++ % 16 === 0 && v > 0) some.push(v) })
  some.sort((a, b) => a - b)
  const usual = some[some.length >> 1] ?? 1, limit = usual * DARK
  for (const wall of walls) over(wall, (p, v, size) => { if (v < limit) { at.push(...p, ...wall.n); light.push(v); area.push(size); kind.push(wall.mat) } })
  const spots = shared(Float32Array, at.length), seen = shared(Int32Array, light.length), open = shared(Float32Array, light.length), grid = sort(corners, low, high)
  spots.set(at)
  const solid = shared(Float32Array, corners.length)
  solid.set(corners)
  await Promise.all(Array.from({ length: THREADS }, (_, from) => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { id, from, every: THREADS, spots, eyes, corners: solid, grid, seen, open } satisfies Task })
    w.once('message', () => done()); w.once('error', fail)
  })))

  // Neighbours on the same face: the same plane and material, within a metre and a half.
  const face = (mat: string, [x, y, z]: number[], [a, b, c]: number[]) => mat + [a, b, c, x * a + y * b + z * c].map(v => Math.round(v * 20)).join(), sum = (list: number[]) => list.reduce((t, i) => t + area[i], 0)
  const place = (i: number) => at.slice(i * 6, i * 6 + 3), way = (i: number) => at.slice(i * 6 + 3, i * 6 + 6), sight = light.flatMap((_, i) => seen[i] ? [i] : []), black = sight.filter(i => open[i] > OPEN), all = sum(black)
  const wanted = new Set(black.map(i => face(kind[i], place(i), way(i)))), faces = new Map<string, Vec[]>()
  for (const wall of walls) {
    const key = face(wall.mat, wall.q[0], wall.n)
    if (wanted.has(key)) over(wall, (p, v) => { if (v > limit * 8) { const list = faces.get(key); if (list) list.push(p); else faces.set(key, [p]) } })
  }
  const groups = new Map<string, { area: number; beside: number; low: Vec; high: Vec; light: number; count: number; eye: number }>()
  for (const i of black) {
    const p = place(i), n = way(i), beside = (faces.get(face(kind[i], p, n)) ?? []).some(o => Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]) < 1.5)
    const key = [kind[i], ...n.map(Math.round), ...p.map(v => Math.floor(v / 4))].join(), g = groups.get(key) ?? { area: 0, beside: 0, low: [...p] as Vec, high: [...p] as Vec, light: 0, count: 0, eye: seen[i] - 1 }
    g.area += area[i]; g.light += light[i]; g.count++; if (beside) g.beside += area[i]
    p.forEach((v, c) => { g.low[c] = Math.min(g.low[c], v); g.high[c] = Math.max(g.high[c], v) })
    groups.set(key, g)
  }
  console.log(`${id}: usual light ${usual.toFixed(3)}, black below ${limit.toFixed(4)}. ${light.length} of ${places} places are black, ${sum(sight).toFixed(2)} square metres of them in sight, ${all.toFixed(2)} of these in the open`)
  for (const [key, g] of [...groups].sort((a, b) => b[1].area - a[1].area).slice(0, 40)) {
    const [mat, a, b, c] = key.split(',')
    console.log(`${g.area.toFixed(3).padStart(8)} m2  ${(g.beside > g.area / 2 ? 'beside light' : 'all dark').padEnd(13)} ${mat.padEnd(24)} ${g.low.map(v => v.toFixed(1)).join(' ')} to ${g.high.map(v => v.toFixed(1)).join(' ')}  looks ${a} ${b} ${c}  light ${(g.light / g.count).toFixed(4)}  seen from ${[...eyes.subarray(g.eye * 3, g.eye * 3 + 3)].map(v => v.toFixed(2)).join(' ')}`)
  }
  process.exit(all > 0.1 ? 1 : 0)
}

/** Sorts triangles into the cells of a metre that they may touch. */
function sort(corners: number[], low: Vec, high: Vec): Grid {
  const size = high.map((v, c) => v - low[c] + 1) as Vec, cells = size[0] * size[1] * size[2], pairs: number[] = []
  for (let o = 0; o < corners.length; o += 9) {
    const a = [3, 4, 5].map(k => corners[o + k] - corners[o + k - 3]), b = [6, 7, 8].map(k => corners[o + k] - corners[o + k - 6]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], long = Math.hypot(...n)
    const [from, to] = [Math.min, Math.max].map((f, side) => [0, 1, 2].map(c => Math.max(0, Math.min(size[c] - 1, Math.floor(f(corners[o + c], corners[o + c + 3], corners[o + c + 6]) - low[c] + (side ? 0.01 : -0.01))))))
    for (let x = from[0]; x <= to[0]; x++) for (let y = from[1]; y <= to[1]; y++) for (let z = from[2]; z <= to[2]; z++) {
      const away = [x, y, z].reduce((t, v, c) => t + (v + 0.5 + low[c] - corners[o + c]) * n[c], 0)
      if (Math.abs(away) <= long * 0.9) pairs.push((x * size[1] + y) * size[2] + z, o / 9)
    }
  }
  const first = shared(Int32Array, cells + 1), items = shared(Int32Array, pairs.length / 2), next = new Int32Array(cells)
  for (let i = 0; i < pairs.length; i += 2) first[pairs[i] + 1]++
  for (let i = 0; i < cells; i++) { first[i + 1] += first[i]; next[i] = first[i] }
  for (let i = 0; i < pairs.length; i += 2) items[next[pairs[i]]++] = pairs[i + 1]
  return { low, size, first, items }
}

/** Reads light maps as plain numbers. */
async function readLights(paths: string[]): Promise<((u: number, v: number) => number)[]> {
  const file = fileURLToPath(import.meta.resolve('three/examples/jsm/libs/basis/basis_transcoder.js')), RGBA_HALF = 25
  const BASIS = await new Function('module', 'exports', 'require', '__dirname', '__filename', readFileSync(file, 'utf8') + ';return BASIS')({ exports: {} }, {}, createRequire(file), dirname(file), file)({ wasmBinary: readFileSync(file.replace(/js$/, 'wasm')) })
  BASIS.initializeBasis()
  const half = (h: number) => { const e = h >> 10 & 31, f = h & 1023; return h & 0x8000 ? 0 : e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * f / 1024 }
  return paths.map(path => {
    const ktx = new BASIS.KTX2File(new Uint8Array(readFileSync(path)))
    if (!ktx.isValid() || !ktx.startTranscoding()) throw new Error('Cannot read ' + path)
    const w = ktx.getWidth(), h = ktx.getHeight(), bytes = new Uint8Array(ktx.getImageTranscodedSizeInBytes(0, 0, 0, RGBA_HALF))
    if (!ktx.transcodeImage(bytes, 0, 0, 0, RGBA_HALF, 0, -1, -1)) throw new Error('Cannot decode ' + path)
    const px = new Uint16Array(bytes.buffer)
    return (u, v) => {
      const i = (Math.min(h - 1, Math.max(0, Math.floor(v * h))) * w + Math.min(w - 1, Math.max(0, Math.floor(u * w)))) * 4
      return 0.2126 * half(px[i]) + 0.7152 * half(px[i + 1]) + 0.0722 * half(px[i + 2])
    }
  })
}

/** The triangles of a model file in the world, with the light map they use, if any. */
function* triangles(path: string, roots: string[]): Generator<{ q: Vec[]; uv: number[][] | null; mat: string; clear: boolean; page: number }> {
  const bytes = readFileSync(path), head = bytes.readUInt32LE(12), gltf = JSON.parse(bytes.toString('utf8', 20, 20 + head)), body = bytes.subarray(28 + head)
  const views = gltf.bufferViews.map((v: any) => {
    const packed = v.extensions?.EXT_meshopt_compression
    if (!packed) return { step: v.byteStride, data: body.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength) }
    const out = new Uint8Array(packed.count * packed.byteStride)
    MeshoptDecoder.decodeGltfBuffer(out, packed.count, packed.byteStride, body.subarray(packed.byteOffset ?? 0, (packed.byteOffset ?? 0) + packed.byteLength), packed.mode, packed.filter)
    return { step: packed.byteStride, data: out }
  })
  const kinds: Record<number, [number, string, number]> = { 5120: [1, 'getInt8', 127], 5121: [1, 'getUint8', 255], 5122: [2, 'getInt16', 32767], 5123: [2, 'getUint16', 65535], 5125: [4, 'getUint32', 1], 5126: [4, 'getFloat32', 1] }
  const reader = (index: number) => {
    const a = gltf.accessors[index], { step, data } = views[a.bufferView], [size, get, most] = kinds[a.componentType], wide = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type as 'VEC3'] * size
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength) as any, k = a.normalized ? 1 / most : 1
    return { count: a.count as number, at: (i: number, c: number): number => view[get]((a.byteOffset ?? 0) + i * (step ?? wide) + c * size, true) * k }
  }
  const place = (t: number[] = [0, 0, 0], [x, y, z, w]: number[] = [0, 0, 0, 1], s: number[] = [1, 1, 1]) => (p: Vec): Vec => {
    const v = p.map((e, c) => e * s[c]), a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0])
    return [v[0] + w * a + y * c - z * b + t[0], v[1] + w * b + z * a - x * c + t[1], v[2] + w * c + x * b - y * a + t[2]]
  }
  function* visit(index: number, up: ((p: Vec) => Vec)[], page: number): ReturnType<typeof triangles> {
    const n = gltf.nodes[index], way = [place(n.translation, n.rotation, n.scale), ...up], named = roots.indexOf(n.name), of = named < 0 ? page : named
    if (n.matrix) throw new Error('A node with a matrix: ' + n.name)
    for (const child of n.children ?? []) yield* visit(child, way, of)
    if (n.mesh == null) return
    const many = n.extensions?.EXT_mesh_gpu_instancing?.attributes, [T, R, S] = ['TRANSLATION', 'ROTATION', 'SCALE'].map(k => many?.[k] == null ? null : reader(many[k])), copies = (T ?? R ?? S)?.count ?? 1
    for (const part of gltf.meshes[n.mesh].primitives) {
      const P = reader(part.attributes.POSITION), U = part.attributes.TEXCOORD_1 == null ? null : reader(part.attributes.TEXCOORD_1), I = reader(part.indices), m = gltf.materials[part.material] ?? {}, mat = m.name ?? ''
      const clear = mat.startsWith('decal') || mat.startsWith('glass') || (m.alphaMode ?? 'OPAQUE') !== 'OPAQUE'
      for (let one = 0; one < copies; one++) {
        const all = many ? [place(T ? [0, 1, 2].map(c => T.at(one, c)) : undefined, R ? [0, 1, 2, 3].map(c => R.at(one, c)) : undefined, S ? [0, 1, 2].map(c => S.at(one, c)) : undefined), ...way] : way
        for (let i = 0; i < I.count; i += 3) {
          const v = [0, 1, 2].map(k => I.at(i + k, 0))
          yield { q: v.map(k => all.reduce((p, f) => f(p), [P.at(k, 0), P.at(k, 1), P.at(k, 2)] as Vec)), uv: U && v.map(k => [U.at(k, 0), U.at(k, 1)]), mat, clear, page: of }
        }
      }
    }
  }
  for (const index of gltf.scenes[0].nodes) yield* visit(index, [], 0)
}
