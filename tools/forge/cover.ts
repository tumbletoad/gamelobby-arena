// Compares the picture of a map with its collision, by rays from every place where a runner can be. Cover must tell the truth: what stops a shot must look
// closed, and what looks closed must stop it. In a drop the drawn walls must stand where the solid ones do, or whoever falls ends up inside them.
// It also finds flush faces: two surfaces in one plane claim the same pixels and can flicker, so one of them has to lie a millimetre lower.
// node tools/forge/cover.ts <map> [folder of a bake] [--closed grating] [--all] [--known]
// cover.json holds what the tool must know of each map. `moves` names the parts of moving.glb that together stand for a mover of the level. `still` names those
// that stand or only turn in their place, if need be after a turn by some degrees. `panes` are the round panes of glass that the game draws itself, discs that face
// x and tubes that stand. `known` holds the faults that a map has already.
// Ends with 1 when something is new or clearly worse than that. --known writes the present numbers down. --closed takes materials for solid that are drawn with
// holes, to see what is left once they are closed. --all lists every place.
// A hole counts when it is more than three centimetres wide and one sees at least 0.4 m past it. What shots pass counts from a width of 24 centimetres, so
// rails and pipes do not.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { Nav } from '../../src/bots/nav.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, SolidSet, clearTrace, createTrace } from '../../src/sim/solids.ts'
import { World } from '../../src/sim/world.ts'
import { loadMap, readNav } from '../play/maps.ts'
import { cast, plant, triangles, type Tree, type Tri, type Vec } from './rays.ts'

/** What was found at one solid or one drawn thing, within a cube of `CUBE` metres. `deep` is the worst case, seen from `eye` at `at`. */
interface Find { kind: Kind; name: string; n: number; low: number[]; high: number[]; deep: number; eye: number[]; at: number[] }
type Kind = 'through' | 'early' | 'ghost' | 'flush' | 'inside' | 'air'
interface Part { name: string; mover: string; tree: Tree; names: string[] }
interface Task { id: string; seed: number; tree: Tree; names: string[]; of: Int32Array; drops: Float32Array; reached: Uint8Array; grid: Grid; parts: (Part & { of: Int32Array })[] }
interface Grid { low: Vec; size: Vec }
/** What cover.json says of a map. Faults are counted in rays by kind and name, those of moving parts in percent of the shots that they stop. */
interface Notes { moves?: Record<string, string>; still?: string[]; panes?: Pane[]; known?: Record<string, Record<string, number>> }
type Pane = { x: number; z: number; r: number; y: number } | { x: number; z: number; r: number; low: number; high: number }
interface Moved { name: string; shots: number; through: number; early: number; ghost: number }

const THREADS = 8, RAYS = 150_000, FALLS = 40_000, TURNS = 25_000, FAR = 60, CUBE = 3
/** Half the width of the smallest hole that counts, and of the smallest thing that hides somebody, in metres. */
const HOLE = 0.015, COVER = 0.12
/** Steps of the grid through which a fall is followed, half the size of the body there, how far somebody jumps aside, and how much farther for every metre of falling. */
const CELL = 0.5, BODY = { side: 0.35, up: 0.45 }, JUMP = 6, DRIFT = 0.65
/** How far drawn and solid walls may differ in a drop. */
const LOOSE = 0.3
/** Two faces with less than this between them claim the same pixel. The rounding of a model file is about as large. */
const FLUSH = 0.0003
const titles: Record<Kind, string> = {
  through: 'Seen through, but stops shots', early: 'Shots stop in the air before what one sees', ghost: 'Looks solid, but shots pass and somebody can be behind it',
  flush: 'Two surfaces lie in one plane and claim the same pixels',
  inside: 'In a drop, a body gets into what is drawn', air: 'In a drop, a body meets something that is not drawn',
}

function cellOf({ low, size }: Grid, x: number, y: number, z: number): number {
  const i = Math.floor((x - low[0]) / CELL), j = Math.floor((y - low[1]) / CELL), k = Math.floor((z - low[2]) / CELL)
  return i < 0 || j < 0 || k < 0 || i >= size[0] || j >= size[1] || k >= size[2] ? -1 : (j * size[2] + k) * size[0] + i
}

async function open(id: string) {
  const map = await loadMap(id), nav = readNav(id)
  if (!nav) throw new Error('No walkable places for ' + id)
  const world = new World(map, { teams: map.teams ? [0, 1] : [-1, -1], settings: {}, random: createRandom(1), countdown: 0 })
  world.step([]); world.step([])
  // Whatever moves is compared by itself, so here it is out of the way.
  for (const pose of world.space.machine.poses) pose.y = -500
  return { map, space: world.space, nav: new Nav(nav) }
}

/** One thread. */
async function shoot({ id, seed, tree, names, of, drops, reached, grid, parts }: Task): Promise<{ finds: Find[]; moved: Moved[] }> {
  const surfaces = names.map(name => name.slice(name.lastIndexOf('(') + 1, -1))
  const { map, space, nav } = await open(id), random = createRandom(seed), a = createTrace(), b = createTrace(), finds = new Map<string, Find>()
  const note = (kind: Kind, name: string, at: number[], eye: number[], deep: number) => {
    const key = [kind, name, ...at.map(v => Math.floor(v / CUBE))].join('|'), f = finds.get(key) ?? { kind, name, n: 0, low: [...at], high: [...at], deep: -Infinity, eye, at }
    f.n++; at.forEach((v, c) => { f.low[c] = Math.min(f.low[c], v); f.high[c] = Math.max(f.high[c], v) })
    if (deep > f.deep) Object.assign(f, { deep, eye, at })
    finds.set(key, f)
  }
  /** Asks the same question for four rays that pass close beside a place, so a joint or an edge does not count. */
  const wide = (o: number[], d: number[], far: number, half: number, ask: (d: number[]) => boolean): boolean => {
    const [p, q] = Math.abs(d[1]) > 0.9 ? [[1, 0, 0], [0, 0, 1]] : [[-d[2], 0, d[0]].map(v => v / Math.hypot(d[0], d[2])), [0, 1, 0]]
    return [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([s, t]) => {
      const e = d.map((v, c) => v + (p[c] * s + q[c] * t) * half / far), long = Math.hypot(...e)
      return ask(e.map(v => v / long))
    })
  }
  const way = (steep: number) => { const yaw = random() * Math.PI * 2, y = Math.sin((random() * 2 - 1) * 1.2) * steep, flat = Math.sqrt(1 - y * y); return [Math.cos(yaw) * flat, y, Math.sin(yaw) * flat] }
  const see = (o: number[], d: number[]) => cast(tree, o[0], o[1], o[2], d[0], d[1], d[2], FAR)
  const meet = (out: typeof a, o: number[], d: number[], far: number, blocks: number) => space.ray(out, o[0], o[1], o[2], o[0] + d[0] * far, o[1] + d[1] * far, o[2] + d[2] * far, blocks)
  const along = (o: number[], d: number[], t: number) => o.map((v, c) => v + d[c] * t)
  /** Glass that a map draws by itself is not in its models, and neither is water. */
  const plain = (solid: { surface: string }, [x, y, z]: number[]) => solid.surface !== 'glass' && !(space.water(x, y, z) > y)

  /** Whether a runner can stand here. */
  const cells = new Map<string, number[]>()
  for (let i = 0; i < nav.x.length; i++) { const key = Math.floor(nav.x[i]) + ',' + Math.floor(nav.z[i]), list = cells.get(key); if (list) list.push(i); else cells.set(key, [i]) }
  const stands = ([x, y, z]: number[]): boolean => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of cells.get((Math.floor(x) + i) + ',' + (Math.floor(z) + j)) ?? [])
      if (Math.hypot(nav.x[k] - x, nav.z[k] - z) < 0.9 && y > nav.y[k] && y < nav.y[k] + 2.6) return true
    return false
  }

  /** What a ray says: how deep the lie is, or nothing. */
  const judge = (o: number[], d: number[]): { kind: Kind; name: string; at: number[]; deep: number } | null => {
    meet(a, o, d, FAR, Blocks.shots)
    if (a.inside) return null
    const stop = a.t * FAR, hit = see(o, d), sight = hit?.t ?? FAR, solid = a.solid as (typeof a.solid & { name?: string }) | null, slope = Math.abs(d[0] * a.nx + d[1] * a.ny + d[2] * a.nz)
    if (solid && sight > stop + 0.12) {
      if (!plain(solid, along(o, d, stop))) return null
      // Back from what one sees. When that way is free up to the same solid, one looks right through it.
      const from = along(o, d, sight - 0.02)
      meet(b, from, d.map(v => -v), sight - 0.02, Blocks.shots)
      const deep = b.inside || !b.solid ? 0 : b.t * (sight - 0.02)
      if (deep > 0.4) return { kind: 'through', name: solid.name ?? '', at: along(o, d, stop), deep }
      return (sight - stop) * slope > 0.14 ? { kind: 'early', name: solid.name ?? '', at: along(o, d, stop), deep: (sight - stop) * slope } : null
    }
    if (!hit || sight > stop - 0.7) return null
    for (let t = sight + 0.3; t < stop; t += 0.4) if (stands(along(o, d, t))) return { kind: 'ghost', name: names[of[hit.tri]], at: along(o, d, sight), deep: stop - sight }
    return null
  }
  const normal = (tri: number): number[] => {
    const c = tree.corners, p = tri * 9, u = [0, 1, 2].map(k => c[p + 3 + k] - c[p + k]), v = [0, 1, 2].map(k => c[p + 6 + k] - c[p + k])
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], long = Math.hypot(...n) || 1
    return n.map(w => w / long)
  }
  /** Whether a second surface lies in the plane of what one sees. The nearest place says most, so it counts as the deepest. */
  const twin = (o: number[], d: number[]): void => {
    const hit = see(o, d)
    if (!hit) return
    const from = along(o, d, hit.t - 0.002), other = cast(tree, from[0], from[1], from[2], d[0], d[1], d[2], 0.004, false, hit.tri), [mine, its] = [hit.tri, other?.tri ?? hit.tri].map(t => surfaces[of[t]])
    if (!other || mine === its) return
    const n = normal(hit.tri), m = normal(other.tri), slope = n[0] * d[0] + n[1] * d[1] + n[2] * d[2], side = -Math.sign(slope) * n[1]
    if (Math.abs(n[0] * m[0] + n[1] * m[1] + n[2] * m[2]) < 0.9998 || Math.abs((other.t - 0.002) * slope) > FLUSH) return
    const at = along(o, d, hit.t), pair = [mine, its].sort().join(' and ')
    note('flush', Math.abs(side) > 0.99 ? `${pair}, ${side > 0 ? 'top' : 'underside'} at ${(+at[1].toFixed(2) + 0).toFixed(2)}` : `${pair}, ${Math.abs(side) > 0.05 ? 'slope' : 'wall'}`, at, o, -hit.t)
  }
  for (let i = 0; i < RAYS; i++) {
    const k = Math.floor(random() * nav.x.length), o = [nav.x[k] + (random() - 0.5) * 0.3, nav.y[k] + (random() < 0.3 ? 1 : 1.62), nav.z[k] + (random() - 0.5) * 0.3], d = way(0.95), found = judge(o, d)
    if (!a.inside) twin(o, d)
    if (found && wide(o, d, Math.hypot(...found.at.map((v, c) => v - o[c])), found.kind === 'ghost' ? COVER : HOLE, e => judge(o, e)?.kind === found.kind)) note(found.kind, found.name, found.at, o, found.deep)
  }

  for (let i = 0; i < FALLS && drops.length; i++) {
    const k = Math.floor(random() * drops.length / 3) * 3, o = [0, 1, 2].map(c => drops[k + c] + (random() - 0.5) * 0.3), d = way(0.8)
    meet(a, o, d, FAR, Blocks.runners)
    if (a.inside) continue
    const stop = a.t * FAR, hit = see(o, d), sight = hit?.t ?? FAR
    if (hit) {
      // The middle of a body keeps its distance from what is solid. How far behind the drawn face can it still be, before it comes out at the other side?
      const at = along(o, d, sight), n = normal(hit.tri), sign = n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0 ? -1 : 1
      const thick = cast(tree, ...along(at, n, sign * 0.002) as Vec, ...n.map(v => v * sign) as Vec, 6, true)?.t ?? 6
      let deep = 0
      while (deep < thick && reached[cellOf(grid, ...along(at, n, sign * (deep + BODY.side)) as Vec)]) deep += 0.1
      if (deep > LOOSE && stop > sight + LOOSE) note('inside', names[of[hit.tri]], at, o, deep)
    }
    const gap = (sight - stop) * Math.abs(d[0] * a.nx + d[1] * a.ny + d[2] * a.nz)
    if (a.solid && a.solid.blocks & Blocks.shots && gap > LOOSE && plain(a.solid, along(o, d, stop))) note('air', (a.solid as { name?: string }).name ?? '', along(o, d, stop), o, gap)
  }

  // Moving parts, from a ring around each towards a place in one of its solids.
  const moved = parts.map(({ name, mover, tree: own }): Moved => {
    const { solids } = map.level.movers.find(m => m.id === mover)!, set = new SolidSet(solids), sum = { name, shots: 0, through: 0, early: 0, ghost: 0 }
    const ask = (o: number[], d: number[], far: number): 'through' | 'early' | 'ghost' | null => {
      clearTrace(a)
      set.sweep(a, o[0], o[1], o[2], o[0] + d[0] * far, o[1] + d[1] * far, o[2] + d[2] * far, 0, 0, 0, Blocks.shots)
      const hit = a.inside ? null : cast(own, o[0], o[1], o[2], d[0], d[1], d[2], far)
      return a.inside ? null : a.solid ? !hit ? 'through' : (hit.t - a.t * far) * Math.abs(d[0] * a.nx + d[1] * a.ny + d[2] * a.nz) > 0.14 ? 'early' : null : hit ? 'ghost' : null
    }
    const tall = Math.min(...solids.map(s => s.min[1])), high = Math.max(...solids.map(s => s.max[1]))
    for (let i = 0; i < TURNS; i++) {
      const s = solids[Math.floor(random() * solids.length)], aim = [0, 1, 2].map(c => s.min[c] + (s.max[c] - s.min[c]) * (random() * 1.1 - 0.05)), yaw = random() * Math.PI * 2, away = Math.max(...s.max.map(Math.abs), ...s.min.map(Math.abs)) + random() * 12
      const o = [Math.cos(yaw) * away, tall + random() * (high - tall + 2), Math.sin(yaw) * away], long = Math.hypot(...o.map((v, c) => v - aim[c])), d = o.map((v, c) => (aim[c] - v) / long), found = ask(o, d, long + 6)
      if (a.solid && !a.inside) sum.shots++
      if (found && wide(o, d, long, found === 'ghost' ? COVER : HOLE, e => ask(o, e, long + 6) === found)) sum[found]++
    }
    return sum
  })
  return { finds: [...finds.values()], moved }
}

/** Follows everybody who jumps off an edge, down to where a fall ends. Returns the places in the air under which there is no floor, and all that were reached. */
async function falls(id: string): Promise<Pick<Task, 'drops' | 'reached' | 'grid'>> {
  const { map: { level }, nav } = await open(id), walls = new SolidSet(level.solids), a = createTrace(), ends = [nav.x, nav.y, nav.z].map(list => [Math.min(...list), Math.max(...list)])
  const low: Vec = [ends[0][0] - 12, level.floor, ends[2][0] - 12], size = [ends[0][1] + 12, ends[1][1] + 3, ends[2][1] + 12].map((v, c) => Math.ceil((v - low[c]) / CELL)) as Vec, grid = { low, size }
  const [w, h, l] = size, floor = w * l, left = new Float32Array(floor * h).fill(-1), at = (i: number, c: number) => low[c] + ((c === 0 ? i % w : c === 1 ? Math.floor(i / floor) : Math.floor(i / w) % l) + 0.5) * CELL
  const free = (i: number, j: number): boolean => {
    clearTrace(a)
    walls.sweep(a, at(i, 0), at(i, 1), at(i, 2), at(j, 0), at(j, 1), at(j, 2), BODY.side, BODY.up, BODY.side, Blocks.runners)
    return !a.inside && a.t === 1
  }
  const stand = new Uint8Array(floor)
  for (let i = 0; i < nav.x.length; i++) {
    const x = Math.floor((nav.x[i] - low[0]) / CELL), z = Math.floor((nav.z[i] - low[2]) / CELL)
    stand[z * w + x] = 1
    const c = cellOf(grid, nav.x[i], nav.y[i] + 1.2, nav.z[i])
    if (c >= 0) left[c] = JUMP
  }
  for (let y = h - 1; y >= 0; y--) {
    const rows: number[][] = Array.from({ length: Math.ceil((JUMP + h * CELL * DRIFT) / CELL) + 2 }, () => [])
    for (let i = y * floor; i < (y + 1) * floor; i++) {
      const above = i + floor < left.length ? left[i + floor] : -1
      if (above >= 0 && above + CELL * DRIFT > left[i] && free(i + floor, i)) left[i] = above + CELL * DRIFT
      if (left[i] >= 0) rows[Math.floor(left[i] / CELL)].push(i)
    }
    for (let r = rows.length - 1; r > 0; r--) for (const i of rows[r]) {
      if (Math.floor(left[i] / CELL) !== r) continue
      const x = i % w, z = Math.floor(i / w) % l
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, z > 0 ? i - w : -1, z < l - 1 ? i + w : -1]) {
        if (j < 0 || left[j] >= left[i] - CELL || !free(i, j)) continue
        left[j] = left[i] - CELL
        rows[r - 1].push(j)
      }
    }
  }
  // A drop is where nothing walkable lies in or beside the column below.
  const bottomless = (i: number) => { const x = i % w, z = Math.floor(i / w) % l; for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) if (stand[(z + q) * w + x + p]) return false; return true }
  const drops: number[] = [], reached = new Uint8Array(new SharedArrayBuffer(left.length))
  for (let i = 0; i < left.length; i++) if (left[i] >= 0) { reached[i] = 1; if (bottomless(i)) drops.push(at(i, 0), at(i, 1), at(i, 2)) }
  return { drops: Float32Array.from(drops), reached, grid }
}

/** One name for things of the same kind: both teams, both sides and every number of a row. */
const family = (name: string) => name.replace(/^(ember|tide)\//, '').replace(/[-_ ](left|right|\d+)(?=$|[ )])/g, '').replace(/\/\d+(?=$|\/)/g, '')
/** Few rays more or less come from a changed edge somewhere. */
const worse = (now: number, before = 0, room = 12) => now > before * 1.4 + room

async function main(): Promise<void> {
  const { values: options, positionals: [id, folder] } = parseArgs({ allowPositionals: true, options: { closed: { type: 'string', default: '' }, all: { type: 'boolean', default: false }, known: { type: 'boolean', default: false } } })
  if (!id) { console.error('node tools/forge/cover.ts <map> [folder of a bake] [--closed material,...] [--all] [--known]'); process.exit(2) }
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url))), models = folder ? resolve(folder) : join(root, 'maps', id, 'assets'), recipe = join(root, 'maps', id, 'art/place.json')
  const book = fileURLToPath(new URL('cover.json', import.meta.url)), notes = JSON.parse(readFileSync(book, 'utf8')) as Record<string, Notes>, { moves = {}, still: stands = [], panes = [], known = {} } = notes[id] ?? {}
  const looks = existsSync(recipe) ? JSON.parse(readFileSync(recipe, 'utf8')).looks ?? {} : {}, library = JSON.parse(readFileSync(join(root, 'assets/surfaces/surfaces.json'), 'utf8')), closed = options.closed.split(',')
  /** Paint hides nothing. Glass does not either, but one sees that it is there. Surfaces of the library show their front, everything else both sides. */
  const shows = (mat: string): 0 | 1 | 2 => {
    const entry = library[looks[mat]?.surface ?? mat]
    return /^decal/.test(mat) || entry?.decal ? 0 : /^glass/.test(looks[mat]?.surface ?? mat) || closed.includes(mat) ? 2 : entry?.alpha ? 0 : entry?.maps?.base ? 1 : 2
  }
  const collect = (list: Iterable<Tri>, own = false) => {
    const corners: number[] = [], both: number[] = [], names: string[] = [], known = new Map<string, number>(), of: number[] = []
    for (const { q, mat, node, at } of list) {
      const side = shows(mat), name = `${node.replace(/\.\d+$|(_\d+)+$/, '')} (${mat})`.trim()
      if (!side) continue
      for (const p of q) corners.push(...own ? p.map((v, c) => v - at[c]) : p)
      both.push(side - 1)
      if (!known.has(name)) { known.set(name, names.length); names.push(name) }
      of.push(known.get(name)!)
    }
    return { tree: plant(corners, both), names, of: Int32Array.from(of) }
  }
  const pairs = Object.entries(moves), moving = pairs.length + stands.length ? [...triangles(join(models, 'moving.glb'))] : []
  const pick = (name: string) => {
    const found = moving.filter(t => t.root.replace(/\.\d+$/, '') === name)
    if (!found.length) throw new Error(`moving.glb has no part "${name}". There are: ${[...new Set(moving.map(t => t.root))].join(', ')}`)
    return found
  }
  const parts = pairs.map(([name, mover]) => ({ name, mover, ...collect(name.split('+').flatMap(pick), true) }))
  const still = function* () {
    for (const file of ['world.glb', 'props.glb']) if (existsSync(join(models, file))) yield* triangles(join(models, file))
    for (const [name, degrees = '0'] of stands.map(part => part.split('@'))) {
      const c = Math.cos(+degrees * Math.PI / 180), s = Math.sin(+degrees * Math.PI / 180)
      for (const t of pick(name)) yield { ...t, node: name, q: t.q.map(([x, y, z]): Vec => [c * x + s * z, y, c * z - s * x]) }
    }
    for (const pane of panes) for (let i = 0; i < 48; i++) {
      const { x, z, r } = pane, [p, q] = [i, i + 1].map(k => [r * Math.cos(k * Math.PI / 24), r * Math.sin(k * Math.PI / 24)]), glass = (...q: Vec[]): Tri => ({ q, mat: 'glass', node: 'pane', root: 'pane', at: [0, 0, 0] })
      if ('y' in pane) yield glass([x, pane.y, z], [x, pane.y + p[0], z + p[1]], [x, pane.y + q[0], z + q[1]])
      else for (const [a, b] of [[pane.low, pane.high], [pane.high, pane.low]]) yield glass([x + p[0], a, z + p[1]], [x + q[0], a, z + q[1]], [x + (a < b ? q : p)[0], b, z + (a < b ? q : p)[1]])
    }
  }
  const [scene, fall] = [collect(still()), await falls(id)]
  const answers = await Promise.all(Array.from({ length: THREADS }, (_, seed) => new Promise<{ finds: Find[]; moved: Moved[] }>((done, fail) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { id, seed: seed + 1, ...scene, ...fall, parts } satisfies Task })
    worker.once('message', done); worker.once('error', fail)
  })))

  const all = new Map<string, Find>()
  for (const f of answers.flatMap(answer => answer.finds)) {
    const key = [f.kind, f.name, ...f.at.map(v => Math.floor(v / CUBE))].join('|'), g = all.get(key)
    if (!g) { all.set(key, f); continue }
    g.n += f.n; f.low.forEach((v, c) => { g.low[c] = Math.min(g.low[c], v); g.high[c] = Math.max(g.high[c], f.high[c]) })
    if (f.deep > g.deep) Object.assign(g, { deep: f.deep, eye: f.eye, at: f.at })
  }
  const say = (v: number[]) => v.map(x => x.toFixed(1)).join(' '), lines = [`${id}: ${scene.of.length} triangles, ${THREADS * RAYS} rays from walkable places, ${THREADS * FALLS} from ${fall.drops.length / 3} places in a fall`]
  const now: Record<string, Record<string, number>> = {}, fresh: string[] = []
  for (const kind of Object.keys(titles) as Kind[]) {
    const groups = new Map<string, Find[]>()
    for (const f of all.values()) if (f.kind === kind) { const name = family(f.name), list = groups.get(name); if (list) list.push(f); else groups.set(name, [f]) }
    const list = [...groups].map(([name, own]) => ({ name, own: own.sort((p, q) => q.n - p.n), n: own.reduce((sum, f) => sum + f.n, 0) })).sort((p, q) => q.n - p.n), n = list.reduce((sum, f) => sum + f.n, 0)
    now[kind] = Object.fromEntries(list.filter(f => f.n > 12).map(f => [f.name, f.n]))
    lines.push('', `${titles[kind]}: ${n} rays, ${(n / THREADS / (kind === 'inside' || kind === 'air' ? FALLS : RAYS) * 100).toFixed(2)} %`)
    for (const { name, own, n } of list) {
      const isNew = worse(n, known[kind]?.[name])
      if (isNew) fresh.push(`${titles[kind]}: ${name}`)
      if (n <= 12 && !options.all) continue
      lines.push(`${String(n).padStart(7)}  ${name.padEnd(34)}${isNew ? ' NEW' : ''} ${say([0, 1, 2].map(c => Math.min(...own.map(f => f.low[c]))))} to ${say([0, 1, 2].map(c => Math.max(...own.map(f => f.high[c]))))}`)
      for (const f of own.slice(0, options.all ? own.length : 1)) lines.push(`${' '.repeat(9)}${f.n} at ${say(f.at)}, ${kind === 'flush' ? `${(-f.deep).toFixed(1)} m away` : `${f.deep.toFixed(2)} m deep`}, seen from ${say(f.eye)}`)
    }
  }
  parts.forEach(({ name }, i) => {
    const sum = answers.map(answer => answer.moved[i]).reduce((p, q) => ({ name, shots: p.shots + q.shots, through: p.through + q.through, early: p.early + q.early, ghost: p.ghost + q.ghost }))
    const share = Object.fromEntries((['through', 'early', 'ghost'] as const).map(kind => [kind, +(sum[kind] / sum.shots * 100).toFixed(2)]))
    now[name] = share
    for (const kind of ['through', 'early', 'ghost'] as const) if (worse(share[kind], known[name]?.[kind], 0.3)) fresh.push(`${name}: ${titles[kind]}`)
    lines.push('', `${name}: of the shots that it stops ${share.through} % are seen through and ${share.early} % stop in the air. ${share.ghost} % as many pass through something that looks solid`)
  })
  if (options.known) {
    notes[id] = { ...notes[id], known: Object.fromEntries(Object.entries(now).filter(([, list]) => Object.keys(list).length)) }
    writeFileSync(book, JSON.stringify(notes, null, 2).replace(/\{[^{}]*\}|\[[^[\]]*\]/g, list => list.replace(/\s*\n\s*/g, ' ')) + '\n')
  } else lines.push('', fresh.length ? `NEW or worse than in cover.json:\n  ${fresh.join('\n  ')}` : 'Nothing new.')
  console.log(lines.join('\n'))
  process.exit(fresh.length && !options.known ? 1 : 0)
}

if (isMainThread) await main(); else parentPort!.postMessage(await shoot(workerData as Task))
