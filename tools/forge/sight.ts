// The baked light of a map as a runner meets it: every face with its place in the light map, and which places somebody sees from where a runner walks.
// dark.ts lists what is black there. mend.ts repairs it, and asks whether anybody can see the places that lost their light in the bake.
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { Nav } from '../../src/bots/nav.ts'
import { createRandom } from '../../src/sim/random.ts'
import { createTrace } from '../../src/sim/solids.ts'
import { World } from '../../src/sim/world.ts'
import { loadMap, readNav } from '../play/maps.ts'

export type Vec = [number, number, number]
/** A triangle with light. `n` is where it looks, `twice` its area times two, `uv` its place on a page of the light map. */
export interface Wall { q: Vec[]; uv: number[][]; mat: string; page: number; n: Vec; twice: number }
/** `corners` holds every triangle that can hide something, also those without a light map. One that the game draws from both sides is in it twice, once each way round. */
export interface Scene { walls: Wall[]; corners: number[]; low: Vec; high: Vec; light: Light; eyes: Float32Array }
/** One light map. `node` is the part of the model that wears it, `start` says where its pixels begin in the numbers of all of them. */
export interface Page { file: string; node?: string; width: number; height: number; start: number }
/** Places on faces that are darker than they should be, six numbers each in `at`: the place and where it looks. `twin` marks those with a brighter face in the same plane. */
export interface Places { usual: number; limit: number; all: number; at: number[]; texel: number[]; light: number[]; area: number[]; wall: number[]; twin: boolean[]; lit: Lit }
/** The places where a face shows texels of a list, six numbers each in `at` like those of `Places`, and the texel that each of them belongs to. */
export interface Shown { at: number[]; texel: number[] }
/** A regular grid over the arena. `first` says where the list of a cell starts in `items`. */
interface Grid { low: Vec; size: Vec; first: Int32Array; items: Int32Array }
interface Task { sight: true; id: string; from: number; every: number; spots: Float32Array; eyes: Float32Array; corners: Float32Array; grid: Grid; seen: Int32Array; open: Float32Array; strict: boolean }
const STEP = 0.25, CELL = 0.3, FAR = 32, EYE = 1.62, THREADS = 8, ROOM = 12, REACH = 2
/** Where else the eyes of a runner can be, in metres from their usual height: crouched, in a jump, and lifted or thrown by something. */
const HEIGHTS = [-0.8, 1.2, 2.5, 5, 10], HALF_SLIT = 0.01
/** Shares of the usual light: what counts as black, what is dark enough to look for light beside it, and what is lit enough to lend some. */
const BLACK = 0.02, DIM = 0.12, LIT = 0.16
/** A dark place counts as a fault when the same kind of face is lit this near, in metres. */
export const BESIDE = 0.13
/** Two faces nearer than this lie in one plane. */
const PLANE = 0.0012
/** How far outside another face a place may lie and still be on it, in metres. */
const EDGE = 0.001
/** What a place must see of the open, more than two metres of it, to count as open. */
export const OPEN = 0.25
// A dial half a millimetre before a plate already hides it. Two skins closer than this fight for the pixel, so both count as seen.
const SKIN = 0.0002
// 32 directions over half a sphere, more of them near its middle, as light counts there.
const WAYS = Array.from({ length: 32 }, (_, i): Vec => { const r = Math.sqrt((i + 0.5) / 32), a = i * 2.39996; return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)] })
const shared = <T extends Float32Array | Int32Array>(kind: { new (b: SharedArrayBuffer): T; BYTES_PER_ELEMENT: number }, count: number) => new kind(new SharedArrayBuffer(count * kind.BYTES_PER_ELEMENT))

/** The numbers of all light maps, four half floats per texel. A texel is known by the place of its first number. */
export class Light {
  readonly pages: Page[]
  readonly px: Uint16Array
  constructor(pages: Page[], px: Uint16Array) { this.pages = pages; this.px = px }
  texel(page: number, x: number, y: number): number {
    const { width, height, start } = this.pages[page]
    return start + (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4
  }
  at(page: number, u: number, v: number): number { const { width, height } = this.pages[page]; return this.texel(page, Math.floor(u * width), Math.floor(v * height)) }
  value(i: number): number { return 0.2126 * HALF[this.px[i]] + 0.7152 * HALF[this.px[i + 1]] + 0.0722 * HALF[this.px[i + 2]] }
}
const HALF = Float64Array.from({ length: 65536 }, (_, h) => { const e = h >> 10 & 31, f = h & 1023; return h & 0x8000 ? 0 : e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * f / 1024 })

/** The light maps of a baked folder. `raw` is a folder with the numbers from before they were packed, as `lib/light.py` leaves them in its scratch. */
async function readLight(folder: string, files: { file: string; node: string; size: number[] }[], raw?: string): Promise<Light> {
  const parts = raw ? files.map(({ file, size: [width, height] }) => {
    const path = join(raw, file.replace(/ktx2$/, 'half')), data = readFileSync(path)
    if (data.length !== width * height * 8) throw new Error(`${path} does not hold ${width} x ${height} pixels`)
    return { file, width, height, px: new Uint16Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length)) }
  }) : await decode(files.map(f => readFileSync(join(folder, f.file))))
  const px = new Uint16Array(parts.reduce((n, p) => n + p.px.length, 0)), pages: Page[] = []
  let start = 0
  parts.forEach((p, i) => { px.set(p.px, start); pages.push({ file: files[i].file, node: files[i].node, width: p.width, height: p.height, start }); start += p.px.length })
  return new Light(pages, px)
}

/** The pictures in packed HDR files as they come out of the decoder of the game, four half floats per texel. */
export async function decode(files: Uint8Array[]): Promise<{ width: number; height: number; px: Uint16Array }[]> {
  const file = fileURLToPath(import.meta.resolve('three/examples/jsm/libs/basis/basis_transcoder.js')), RGBA_HALF = 25
  const BASIS = await new Function('module', 'exports', 'require', '__dirname', '__filename', readFileSync(file, 'utf8') + ';return BASIS')({ exports: {} }, {}, createRequire(file), dirname(file), file)({ wasmBinary: readFileSync(file.replace(/js$/, 'wasm')) })
  BASIS.initializeBasis()
  return files.map((packed, i) => {
    const ktx = new BASIS.KTX2File(new Uint8Array(packed))
    if (!ktx.isValid() || !ktx.startTranscoding()) throw new Error(`Cannot read picture ${i} of ${files.length}`)
    const width = ktx.getWidth(), height = ktx.getHeight(), bytes = new Uint8Array(ktx.getImageTranscodedSizeInBytes(0, 0, 0, RGBA_HALF))
    if (!ktx.transcodeImage(bytes, 0, 0, 0, RGBA_HALF, 0, -1, -1)) throw new Error(`Cannot decode picture ${i} of ${files.length}`)
    ktx.close(); ktx.delete()
    return { width, height, px: new Uint16Array(bytes.buffer) }
  })
}

/** Reads a baked folder of a map. `clefts` are the materials that its recipe calls dark on purpose, `shown` says where faces show the texels of `lost`: page, x and y of each. */
export async function openBake(id: string, folder: string, raw?: string, lost: number[][] = []): Promise<Scene & { clefts: string[]; shown: Shown }> {
  const nav = readNav(id)
  if (!nav) throw new Error(`No walkable places for ${id}. Run node tools/play/nav.ts ${id} first`)
  const ways = new Nav(nav), eyes = shared(Float32Array, ways.x.length * 3), low: Vec = [1e9, 1e9, 1e9], high: Vec = [-1e9, -1e9, -1e9]
  for (let i = 0; i < ways.x.length; i++) eyes.set([ways.x[i], ways.y[i] + EYE, ways.z[i]], i * 3)
  eyes.forEach((v, i) => { low[i % 3] = Math.min(low[i % 3], Math.floor(v - ROOM)); high[i % 3] = Math.max(high[i % 3], Math.ceil(v + ROOM)) })

  // Every triangle of the still things can hide a place. Only those with a light map have light to look at. Decals and glass hide nothing.
  await MeshoptDecoder.ready
  const info = JSON.parse(readFileSync(join(folder, 'light.json'), 'utf8')) as { maps: { file: string; node: string; size: number[] }[]; clefts?: string[] }
  const light = await readLight(folder, info.maps, raw), corners: number[] = [], walls: Wall[] = [], wanted = new Set(lost.map(([page, x, y]) => light.texel(page, x, y))), shown: Shown = { at: [], texel: [] }
  for (const name of ['world.glb', 'props.glb']) if (existsSync(join(folder, name))) for (const { q, uv, mat, clear, both, page } of triangles(join(folder, name), info.maps.map(m => m.node))) {
    // Far things count here as well, and small ones.
    if (uv && wanted.size) show(shown, face(q, uv, mat, page), light, wanted, both)
    if ([0, 1, 2].some(c => Math.max(q[0][c], q[1][c], q[2][c]) < low[c] || Math.min(q[0][c], q[1][c], q[2][c]) > high[c])) continue
    const wall = uv && face(q, uv, mat, page)
    if (!clear && twiceOf(q) >= 1e-7) { corners.push(...q[0], ...q[1], ...q[2]); if (both) corners.push(...q[0], ...q[2], ...q[1]) }
    if (wall && wall.twice >= 0.0005) walls.push(wall)
  }
  return { walls, corners, low, high, light, eyes, clefts: info.clefts ?? [], shown }
}

const cross = (q: Vec[]): Vec => { const a = q[1].map((x, c) => x - q[0][c]), b = q[2].map((x, c) => x - q[0][c]); return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
const twiceOf = (q: Vec[]): number => Math.hypot(...cross(q))
export function face(q: Vec[], uv: number[][], mat: string, page = 0): Wall { const n = cross(q), twice = Math.hypot(...n); return { q, uv, mat, page, n: n.map(x => x / twice) as Vec, twice } }

/** Adds the places where a face shows texels of a list, on its back as well when the game draws `both` sides. A texel colours what lies less than a texel from its middle, so its corners on the face count too. */
export function show(to: Shown, { q, uv, n, page, twice }: Wall, light: Light, texels: Set<number>, both = false): void {
  if (!twice) return
  const { width, height } = light.pages[page], x = uv.map(o => o[0] * width - 0.5), y = uv.map(o => o[1] * height - 0.5), det = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0])
  const add = (texel: number, a: number, b: number, c: number) => {
    const p = [0, 1, 2].map(k => q[0][k] * a + q[1][k] * b + q[2][k] * c)
    to.at.push(...p, ...n); to.texel.push(texel)
    if (both) { to.at.push(...p, ...n.map(v => -v)); to.texel.push(texel) }
  }
  for (let v = Math.floor(Math.min(...y)); v <= Math.ceil(Math.max(...y)); v++) for (let u = Math.floor(Math.min(...x)); u <= Math.ceil(Math.max(...x)); u++) {
    const texel = light.texel(page, u, v)
    if (!texels.has(texel)) continue
    let middle = false
    for (const [i, j] of [[0, 0], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
      const s = ((u + i - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (v + j - y[0])) / det, t = ((x[1] - x[0]) * (v + j - y[0]) - (u + i - x[0]) * (y[1] - y[0])) / det
      if (s >= 0 && t >= 0 && s + t <= 1) { add(texel, 1 - s - t, s, t); middle ||= !i }
    }
    if (middle) continue
    // Beside the face, or a face that is only a line on the map: the nearest place on its border.
    let least = 1, best: number[] | null = null
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const dx = x[b] - x[a], dy = y[b] - y[a], k = Math.min(1, Math.max(0, ((u - x[a]) * dx + (v - y[a]) * dy) / (dx * dx + dy * dy || 1))), away = Math.max(Math.abs(x[a] + dx * k - u), Math.abs(y[a] + dy * k - v))
      if (away < least) { least = away; best = [0, 0, 0]; best[a] = 1 - k; best[b] = k }
    }
    if (best) add(texel, best[0], best[1], best[2])
  }
}

/** Goes over a face in steps of STEP. `visit` hears the place, its texel and the area that it stands for. */
function over({ light, low, high }: Scene, { q, uv, page, twice }: Wall, visit: (p: Vec, texel: number, area: number) => void): void {
  const N = Math.max(1, Math.min(160, Math.ceil(Math.max(Math.hypot(...q[1].map((x, c) => x - q[0][c])), Math.hypot(...q[2].map((x, c) => x - q[0][c]))) / STEP)))
  for (let j = 0; j < N; j++) for (let k = 0; j + k < N; k++) {
    const s = (j + 1 / 3) / N, t = (k + 1 / 3) / N, r = 1 - s - t, p = [0, 1, 2].map(c => q[0][c] * r + q[1][c] * s + q[2][c] * t) as Vec
    if (p.some((x, c) => x < low[c] || x > high[c])) continue
    visit(p, light.at(page, uv[0][0] * r + uv[1][0] * s + uv[2][0] * t, uv[0][1] * r + uv[1][1] * s + uv[2][1] * t), twice / (N * (N + 1)))
  }
}

/** The lit places of a scene, in cells of 30 cm, so that a dark one finds light near it. */
export class Lit {
  private readonly scene: Scene
  private readonly low: number[]
  private readonly size: number[]
  /** For each cell the first of its places, and of the faces that have places in it. */
  private readonly first: Int32Array
  private readonly firstFace: Int32Array
  private readonly at: Float64Array
  private readonly texel: Int32Array
  private readonly wall: Int32Array
  private readonly faces: Int32Array
  /** Of each face its normal, a corner, two sides and twice its area. */
  private readonly shape: Float64Array
  private readonly tried: Int32Array
  private turn = 0
  constructor(scene: Scene, from: number) {
    const { light, walls } = scene, low = scene.low.map(v => Math.floor(v / CELL)), size = scene.high.map((v, c) => Math.floor(v / CELL) - low[c] + 1), cells = size[0] * size[1] * size[2]
    this.scene = scene; this.low = low; this.size = size
    const cell = (p: Vec) => ((Math.floor(p[0] / CELL) - low[0]) * size[1] + Math.floor(p[1] / CELL) - low[1]) * size[2] + Math.floor(p[2] / CELL) - low[2]
    this.first = new Int32Array(cells + 1)
    for (const wall of walls) over(scene, wall, (p, i) => { if (light.value(i) > from) this.first[cell(p) + 1]++ })
    for (let i = 0; i < cells; i++) this.first[i + 1] += this.first[i]
    const count = this.first[cells], next = this.first.slice()
    this.at = new Float64Array(count * 3); this.texel = new Int32Array(count); this.wall = new Int32Array(count)
    walls.forEach((wall, w) => over(scene, wall, (p, i) => {
      if (!(light.value(i) > from)) return
      const k = next[cell(p)]++
      this.at[k * 3] = p[0]; this.at[k * 3 + 1] = p[1]; this.at[k * 3 + 2] = p[2]; this.texel[k] = i; this.wall[k] = w
    }))
    // The places of a cell lie in the order of their faces, so each face stands there in one piece.
    this.firstFace = new Int32Array(cells + 1); this.faces = new Int32Array(count)
    let faces = 0
    for (let i = 0; i < cells; i++) { for (let k = this.first[i]; k < this.first[i + 1]; k++) if (k === this.first[i] || this.wall[k] !== this.wall[k - 1]) this.faces[faces++] = this.wall[k]; this.firstFace[i + 1] = faces }
    this.shape = new Float64Array(walls.length * 13); this.tried = new Int32Array(walls.length)
    walls.forEach(({ q, n, twice }, w) => this.shape.set([...n, ...q[0], ...q[1].map((v, c) => v - q[0][c]), ...q[2].map((v, c) => v - q[0][c]), twice], w * 13))
  }
  /** Goes over the cells around a place, up to `r` cells away. */
  private around(p: Vec, r: number, visit: (cell: number) => void): void {
    const [A, B, C] = this.size, [a, b, c] = [0, 1, 2].map(k => Math.floor(p[k] / CELL) - this.low[k])
    for (let x = Math.max(0, a - r); x <= Math.min(A - 1, a + r); x++) for (let y = Math.max(0, b - r); y <= Math.min(B - 1, b + r); y++) for (let z = Math.max(0, c - r); z <= Math.min(C - 1, c + r); z++) visit((x * B + y) * C + z)
  }
  /** The texel of the nearest lit place within `reach` metres that looks the same way, or -1. `same` says how much the same, 1 is exactly and 0 a right angle. */
  near(p: Vec, n: Vec, reach: number, same = 0.9): number {
    const { shape, at } = this
    let best = -1, far = reach * reach
    this.around(p, Math.ceil(reach / CELL), cell => {
      for (let k = this.first[cell]; k < this.first[cell + 1]; k++) {
        const o = this.wall[k] * 13
        if (shape[o] * n[0] + shape[o + 1] * n[1] + shape[o + 2] * n[2] < same) continue
        const x = at[k * 3] - p[0], y = at[k * 3 + 1] - p[1], z = at[k * 3 + 2] - p[2], d = x * x + y * y + z * z
        if (d < far) { far = d; best = this.texel[k] }
      }
    })
    return best
  }
  /** Whether a place lies outside a face, by its shares of the two sides. The points of a model are rounded to half a millimetre, so a little may be missing. */
  private outside(o: number, s: number, t: number): boolean {
    if (s < -0.02 || t < -0.02 || s + t > 1.02) return true
    const h = this.shape, twice = h[o + 12], a = Math.hypot(h[o + 6], h[o + 7], h[o + 8]), b = Math.hypot(h[o + 9], h[o + 10], h[o + 11]), c = Math.hypot(h[o + 9] - h[o + 6], h[o + 10] - h[o + 7], h[o + 11] - h[o + 8])
    return s * twice / b < -EDGE || t * twice / a < -EDGE || (1 - s - t) * twice / c < -EDGE
  }
  /** The brightest texel at the same place on another face in the same plane, or -1. Only one of the two is seen, and nobody knows which. */
  twin(p: Vec, w: number): number {
    const { shape, tried } = this, { walls, light } = this.scene, [a, b, c] = walls[w].n, turn = ++this.turn
    let best = -1, most = 0
    tried[w] = turn
    this.around(p, 1, cell => {
      for (let k = this.firstFace[cell]; k < this.firstFace[cell + 1]; k++) {
        const other = this.faces[k], o = other * 13
        if (tried[other] === turn) continue
        tried[other] = turn
        const l = shape[o], m = shape[o + 1], n = shape[o + 2], x = p[0] - shape[o + 3], y = p[1] - shape[o + 4], z = p[2] - shape[o + 5]
        if (Math.abs(x * a + y * b + z * c) > PLANE || l * a + m * b + n * c < 0.999) continue
        const ax = shape[o + 6], ay = shape[o + 7], az = shape[o + 8], bx = shape[o + 9], by = shape[o + 10], bz = shape[o + 11], twice = shape[o + 12]
        const s = ((y * bz - z * by) * l + (z * bx - x * bz) * m + (x * by - y * bx) * n) / twice, t = ((ay * z - az * y) * l + (az * x - ax * z) * m + (ax * y - ay * x) * n) / twice
        if (this.outside(o, s, t)) continue
        // Never past the edge, because another face has its light there.
        const { uv, page } = walls[other], g = Math.min(1, Math.max(0, s)), h = Math.min(1 - g, Math.max(0, t)), i = light.at(page, uv[0][0] * (1 - g - h) + uv[1][0] * g + uv[2][0] * h, uv[0][1] * (1 - g - h) + uv[1][1] * g + uv[2][1] * h), v = light.value(i)
        if (v > most) { most = v; best = i }
      }
    })
    return best
  }
}

/** Finds places that are black, dark beside lit ones, or darker than another face in the same plane. Whether somebody sees them is for `look`. */
export function search(scene: Scene, clefts: string[] = []): Places {
  const { light, walls } = scene, some: number[] = []
  let all = 0
  // One place in sixteen tells how bright the map usually is.
  for (const wall of walls) over(scene, wall, (_, i) => { const v = light.value(i); if (all++ % 16 === 0 && v > 0) some.push(v) })
  some.sort((a, b) => a - b)
  const usual = some[some.length >> 1] ?? 1, limit = usual * BLACK, lit = new Lit(scene, usual * LIT)
  const found: Places = { usual, limit, all, at: [], texel: [], light: [], area: [], wall: [], twin: [], lit }
  walls.forEach((wall, w) => {
    if (!clefts.includes(wall.mat)) over(scene, wall, (p, i, area) => {
      const v = light.value(i), other = v < usual ? lit.twin(p, w) : -1, twin = other >= 0 && light.value(other) > 2 * v
      if (twin || v < limit || v < usual * DIM && lit.near(p, wall.n, BESIDE) >= 0) { found.at.push(...p, ...wall.n); found.texel.push(i); found.light.push(v); found.area.push(area); found.wall.push(w); found.twin.push(twin) }
    })
  })
  return found
}
/** Whether a texel is dark enough to need light from elsewhere. */
export const dim = (v: number, usual: number): boolean => v < usual * DIM

/** For every found place, from which of the `eyes` a runner sees it, counted from 1, and how much of the open it sees.
 * `strict` is for places that nobody may see at all. It tries every walkable place, near and far, also crouched and high above it, and only the picture of still
 * things can hide them, because a gate may open, and only from the side that the game draws. A slit narrower than two centimetres shows nothing. It leaves `open` at 0. */
export async function look(id: string, { corners, low, high, eyes: usual }: Scene, { at }: { at: number[] }, strict = false): Promise<{ seen: Int32Array; open: Float32Array; eyes: Float32Array }> {
  const eyes = strict ? shared(Float32Array, usual.length * (1 + HEIGHTS.length)) : usual
  if (strict) [0, ...HEIGHTS].forEach((up, k) => eyes.set(usual.map((v, i) => i % 3 === 1 ? v + up : v), usual.length * k))
  const spots = shared(Float32Array, at.length), seen = shared(Int32Array, at.length / 6), open = shared(Float32Array, at.length / 6), solid = shared(Float32Array, corners.length), grid = sort(corners, low, high)
  spots.set(at); solid.set(corners)
  await Promise.all(Array.from({ length: THREADS }, (_, from) => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { sight: true, id, from, every: THREADS, spots, eyes, corners: solid, grid, seen, open, strict } satisfies Task })
    w.once('message', () => done()); w.once('error', fail)
  })))
  return { seen, open, eyes }
}
if (!isMainThread && (workerData as Task | null)?.sight) await watch(workerData as Task)

/** One thread of the sight test. */
async function watch({ id, from, every, spots, eyes, corners, grid, seen, open, strict }: Task): Promise<void> {
  const map = strict ? null : await loadMap(id), world = map && new World(map, { teams: map.teams ? [0, 1] : [-1, -1], settings: {}, random: createRandom(1), countdown: 0 }), trace = createTrace()
  world?.step([]); world?.step([])
  const tried = new Int32Array(corners.length / 9).fill(-1), at = [0, 0, 0], next = [0, 0, 0]
  let turn = 0
  /** Whether something of the picture itself, like a panel before a wall, stands within `far` metres. With `drawn` only what shows its front to somebody at the far end. */
  const covered = (p: Vec, d: Vec, far: number, drawn = false): boolean => {
    turn++
    // Through every cell that the ray crosses, also those that it only cuts at a corner. `next` says how far away the next one is along each axis.
    for (let c = 0; c < 3; c++) { at[c] = Math.floor(p[c]); next[c] = d[c] ? (at[c] + (d[c] > 0 ? 1 : 0) - p[c]) / d[c] : Infinity }
    for (let t = 0; t <= far;) {
      const cell = cellOf(grid, at[0], at[1], at[2]), c = next[0] < next[1] ? next[0] < next[2] ? 0 : 2 : next[1] < next[2] ? 1 : 2
      t = next[c]; at[c] += Math.sign(d[c]); next[c] += 1 / Math.abs(d[c])
      if (cell >= 0) for (let k = grid.first[cell]; k < grid.first[cell + 1]; k++) {
        const one = grid.items[k], o = one * 9
        if (tried[one] === turn) continue
        tried[one] = turn
        const ax = corners[o + 3] - corners[o], ay = corners[o + 4] - corners[o + 1], az = corners[o + 5] - corners[o + 2], bx = corners[o + 6] - corners[o], by = corners[o + 7] - corners[o + 1], bz = corners[o + 8] - corners[o + 2]
        const hx = d[1] * bz - d[2] * by, hy = d[2] * bx - d[0] * bz, hz = d[0] * by - d[1] * bx, det = ax * hx + ay * hy + az * hz
        if (Math.abs(det) < 1e-9 || drawn && det > 0) continue
        const sx = p[0] - corners[o], sy = p[1] - corners[o + 1], sz = p[2] - corners[o + 2], u = (sx * hx + sy * hy + sz * hz) / det
        if (u < 0 || u > 1) continue
        const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det
        if (v < 0 || u + v > 1) continue
        const away = (bx * qx + by * qy + bz * qz) / det
        if (away > 0 && away < far) return true
      }
    }
    return false
  }
  const before = new Int32Array(eyes.length / 3), usual = eyes.length / (1 + HEIGHTS.length)
  /** Whether the way from a place is wide enough to see something. A joint between two blocks lets a single line through. */
  const wide = (p: Vec, d: Vec, far: number): boolean => {
    const flat = Math.hypot(d[0], d[2]), a: Vec = flat < 0.01 ? [1, 0, 0] : [-d[2] / flat, 0, d[0] / flat], b: Vec = [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]]
    return [a, b].every(side => [HALF_SLIT, -HALF_SLIT].some(k => !covered([p[0] + side[0] * k, p[1] + side[1] * k, p[2] + side[2] * k], d, far, true)))
  }
  // Nobody has eyes above the ceiling of the room.
  const real = Array.from(before, (_, i) => { const e = i * 3, foot = e % usual, up = eyes[e + 1] - eyes[foot + 1]; return !strict || !up || !covered([eyes[foot], eyes[foot + 1], eyes[foot + 2]], [0, Math.sign(up), 0], Math.abs(up)) })
  for (let i = from; i < seen.length; i += every) {
    const [x, y, z, a, b, c] = spots.subarray(i * 6, i * 6 + 6)
    let count = 0
    for (let e = 0; e < eyes.length; e += 3) {
      const dx = eyes[e] - x, dy = eyes[e + 1] - y, dz = eyes[e + 2] - z, up = dx * a + dy * b + dz * c, far = dx * dx + dy * dy + dz * dz
      if (up > 0 && (strict ? real[e / 3] : far < FAR * FAR && up * up > far * 0.0064)) before[count++] = e
    }
    // Up to 60 places, near and far ones mixed.
    for (let k = 0, step = strict ? 1 : Math.max(1, count / 60); k < count; k += step) {
      const e = before[Math.floor(k)], dx = eyes[e] - x, dy = eyes[e + 1] - y, dz = eyes[e + 2] - z, far = Math.hypot(dx, dy, dz)
      if (world) { world.space.ray(trace, eyes[e], eyes[e + 1], eyes[e + 2], x + a * 0.05, y + b * 0.05, z + c * 0.05, 1); if (trace.t !== 1) continue }
      const p: Vec = [x + a * SKIN, y + b * SKIN, z + c * SKIN], d: Vec = [dx / far, dy / far, dz / far]
      if (!covered(p, d, far - 0.3, strict) && (!strict || wide(p, d, far - 0.3))) { seen[i] = e / 3 + 1; break }
    }
    if (seen[i] && !strict) for (const [u, v, w] of WAYS) {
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

/** The surfaces that the game dresses with pictures. Their list lies beside this file, and those without pictures are `plain` in it. */
const DRESSED = new Set(Object.entries(JSON.parse(readFileSync(new URL('surfaces/surfaces.json', import.meta.url), 'utf8')) as Record<string, { plain?: object }>).flatMap(([name, { plain }]) => plain ? [] : [name]))
/** How the game draws a material of a model. `clear` hides nothing. `both` says that its back shows too, and has nothing to do with that. A dressed surface shows
 * its front only, but for grating. Any other material keeps the flag of the model, and Blender sets that everywhere. src/render/material/index.ts decides it. */
function drawn({ name = '', doubleSided = false, alphaMode = 'OPAQUE', extras }: { name?: string; doubleSided?: boolean; alphaMode?: string; extras?: { surface?: string } }): { clear: boolean; both: boolean } {
  const surface = extras?.surface ?? name
  return { clear: name.startsWith('decal') || name.startsWith('glass') || alphaMode !== 'OPAQUE', both: surface === 'grating' || doubleSided && !DRESSED.has(surface) }
}

/** The triangles of a model file in the world, with the light map they use, if any. `page` is the place in `roots` of the part that they belong to, and `outside` for those that belong to none. */
export function* triangles(path: string, roots: string[], outside = 0): Generator<{ q: Vec[]; uv: number[][] | null; mat: string; clear: boolean; both: boolean; page: number }> {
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
    if (gltf.accessors[index].sparse) throw new Error(`Accessor ${index} of ${path} is sparse, and its other numbers would be left out here`)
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
      const { clear, both } = drawn(m)
      for (let one = 0; one < copies; one++) {
        const all = many ? [place(T ? [0, 1, 2].map(c => T.at(one, c)) : undefined, R ? [0, 1, 2, 3].map(c => R.at(one, c)) : undefined, S ? [0, 1, 2].map(c => S.at(one, c)) : undefined), ...way] : way
        for (let i = 0; i < I.count; i += 3) {
          const v = [0, 1, 2].map(k => I.at(i + k, 0))
          yield { q: v.map(k => all.reduce((p, f) => f(p), [P.at(k, 0), P.at(k, 1), P.at(k, 2)] as Vec)), uv: U && v.map(k => [U.at(k, 0), U.at(k, 1)]), mat, clear, both, page: of }
        }
      }
    }
  }
  for (const index of gltf.scenes[0].nodes) yield* visit(index, [], outside)
}
