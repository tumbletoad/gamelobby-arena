// The body that ships holds together: in every clip, in falls and at every level of detail.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RunnerRig, type RunnerInput } from '../../src/render/runner/index.ts'
import { chain, skin } from '../../src/render/runner/pose.ts'
import { follow } from '../../src/render/runner/rig.ts'
import { anatomyOf, bend, load, pieces, type Shape } from './load.ts'
import { play, scenes } from './play.ts'

const { source, shapes } = await load('runner')
const anatomy = anatomyOf(source), { bones } = anatomy, matrices = new Float32Array(bones.count * 16)
const input = (over: Partial<RunnerInput> = {}): RunnerInput => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, eye: 1.62, grounded: true, sliding: false, water: 0, tool: 0, tether: false, tetherX: 0, tetherY: 0, tetherZ: 0, alive: true, ...over })

/** Every pose that the body is checked in, with its name. */
function* poses(): Generator<string> {
  const at = new Float64Array(bones.count * 3), turn = new Float64Array(bones.count * 4), n = bones.count * 4
  for (const clip of bones.clips.values()) for (let k = 0, some = Math.min(clip.frames, clip.name.startsWith('hold') ? 5 : 8); k < some; k++) {
    const f = Math.round(k * (clip.frames - 1) / Math.max(1, some - 1)), turns = Float64Array.from(clip.turns.subarray(f * n, f * n + n))
    chain(bones, turns, clip.hips.subarray(f * 3, f * 3 + 3), 0, at, turn)
    follow(anatomy, at, turn, clip.ram[f], turns)
    skin(bones, at, turn, matrices)
    yield `${clip.name} at ${(f / clip.rate).toFixed(2)} s`
  }
  // Falls in eight ways, from a run and from a slide.
  for (let way = 0; way < 8; way++) {
    const rig = new RunnerRig(anatomy, way), speed = way % 2 ? 9 : 3, r = input({ vx: Math.sin(way * Math.PI / 4) * speed, vz: Math.cos(way * Math.PI / 4) * speed, sliding: way > 5, eye: way > 5 ? 0.82 : 1.62 })
    for (let i = 0; i < 20; i++) rig.update(r, 1 / 60)
    r.alive = false
    rig.die(r.vx * 1.4, way % 3 * 3, r.vz * 1.4)
    for (let i = 0; i < 180; i++) {
      rig.update(r, 1 / 60)
      if (i % 12 || i > 120 && i < 170) continue
      rig.skin(matrices)
      yield `fall ${way} after ${(i / 60).toFixed(2)} s`
    }
  }
}

/** An edge may grow to this many times its length and by so much more. */
const STRETCH = 2.5, SLACK = 0.040
/** How much further a plate may get from the nearest thing that carries it, and how far a joint may open that plates hide. */
const LOOSE = 0.012, OPEN = 0.030
/** The last level starts at 26 m, where a pixel of a picture 1080 lines high is 34 mm wide. */
const LOOSE_FAR = 0.030
/** Width of a point of the game's picture in metres where each level takes over. */
const POINT = [0, 0.0046, 0.0096, 0.0275]
/** How deep a hip plate may dip into the thigh plate. */
const DEEP = 0.012
/** Joints that plates cover on both sides. */
const HINGES = [['pelvis', 'spine1'], ['spine1', 'spine2'], ['spine2', 'chest'], ['chest', 'clavicle'], ['clavicle', 'pauldron'], ['pelvis', 'skirt'], ['foot', 'toe'], ['forearm', 'hand'], ['ram', 'ramhead']]
const hinged = (a: string, b: string) => HINGES.some(([x, y]) => [[a, b], [b, a]].some(([p, q]) => p.replace(/[LR]$/, '') === x && q.replace(/[LR]$/, '') === y))

interface Plate { bone: string; name: string; some: number[] }
const rigid = (shape: Shape, piece: number[]) => piece.every(i => shape.weights[i * 4] > 0.995 && shape.joints[i * 4] === shape.joints[piece[0] * 4])
/** Rigid plates of a shape, and the vertices of everything that bends. */
function parts(shape: Shape) {
  const plates: Plate[] = [], soft: number[] = [], byPlate = new Map<string, number[]>()
  for (const piece of pieces(shape)) {
    if (!rigid(shape, piece)) { soft.push(...piece); continue }
    // Where nobody sees them, the coarser levels lack the faces between two parts of one plate. Both are still that plate.
    const key = cutFrom(shape, piece), known = byPlate.get(key)
    if (known) known.push(...piece); else byPlate.set(key, piece)
  }
  for (const piece of byPlate.values()) {
    const joint = shape.joints[piece[0] * 4]
    const mid = [0, 1, 2].map(k => (piece.reduce((s, i) => s + shape.at[i * 3 + k], 0) / piece.length).toFixed(2))
    plates.push({ bone: bones.names[joint], name: `the plate on ${bones.names[joint]} around ${mid.join(', ')}`, some: piece })
  }
  return { plates, soft }
}
/** The plate of the near level that a piece was cut from, by the places in the texture that most of its vertices have. */
function cutFrom(shape: Shape, piece: number[]) {
  const { shape: near, plate } = nearPlates(), votes = new Map<number, number>()
  for (const i of piece) {
    let best = Infinity, of = -1
    for (let k = 0; k < plate.length; k++) {
      if (plate[k] < 0 || near.joints[k * 4] !== shape.joints[i * 4]) continue
      const d = (near.at[k * 3] - shape.at[i * 3]) ** 2 + (near.at[k * 3 + 1] - shape.at[i * 3 + 1]) ** 2 + (near.at[k * 3 + 2] - shape.at[i * 3 + 2]) ** 2 + ((near.uv[k * 2] - shape.uv[i * 2]) ** 2 + (near.uv[k * 2 + 1] - shape.uv[i * 2 + 1]) ** 2) * 0.25
      if (d < best) { best = d; of = plate[k] }
    }
    votes.set(of, (votes.get(of) ?? 0) + 1)
  }
  return String([...votes].sort((a, b) => b[1] - a[1])[0][0])
}
let known: { shape: Shape; plate: Int32Array } | undefined
/** For every vertex of the near level the number of its plate, or -1 where it bends. */
function nearPlates() {
  if (known) return known
  const shape = whole(0), plate = new Int32Array(shape.at.length / 3).fill(-1)
  pieces(shape).forEach((piece, n) => { if (rigid(shape, piece)) for (const i of piece) plate[i] = n })
  return known = { shape, plate }
}
const between = (at: Float32Array, from: number[], to: number[], stop = 0) => {
  let best = Infinity
  for (const i of from) for (const j of to) {
    const x = at[i * 3] - at[j * 3], y = at[i * 3 + 1] - at[j * 3 + 1], z = at[i * 3 + 2] - at[j * 3 + 2], d = x * x + y * y + z * z
    if (d < best) { best = d; if (d < stop * stop) return Math.sqrt(d) }
  }
  return Math.sqrt(best)
}

/** Squared distance of a point to a triangle. */
function toTriangle(p: Float32Array, i: number, a: number, b: number, c: number) {
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = p[i] - p[a], y = p[i + 1] - p[a + 1], z = p[i + 2] - p[a + 2]
  const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, xu = x * ux + y * uy + z * uz, xv = x * vx + y * vy + z * vz, det = uu * vv - uv * uv
  const off = (s: number, t: number) => (x - s * ux - t * vx) ** 2 + (y - s * uy - t * vy) ** 2 + (z - s * uz - t * vz) ** 2
  if (det > 1e-16) { const s = (vv * xu - uv * xv) / det, t = (uu * xv - uv * xu) / det; if (s >= 0 && t >= 0 && s + t <= 1) return off(s, t) }
  const cut = (n: number) => Math.min(1, Math.max(0, n)), s = cut(xu / (uu || 1)), t = cut(xv / (vv || 1)), k = cut((uu - uv - xu + xv) / (uu + vv - 2 * uv || 1))
  return Math.min(off(s, 0), off(0, t), off(1 - k, k))
}
/** Distance between two pieces with their surfaces, from the vertices of each to the triangles of the other. */
function surfaces(at: Float32Array, a: Side, b: Side, stop: number) {
  let best = Infinity
  for (const [p, q] of [[a, b], [b, a]]) for (const i of p.some) for (let t = 0; t < q.faces.length; t += 3) {
    const d = toTriangle(at, i * 3, q.faces[t], q.faces[t + 1], q.faces[t + 2])
    if (d < best) { best = d; if (d < stop * stop) return Math.sqrt(d) }
  }
  return Math.sqrt(best)
}
interface Side { some: number[]; /** Places of the corners of its triangles in the list of numbers. */ faces: Uint32Array }

const whole = (level: number): Shape => join('level ' + level, ['body', 'arms'].map(kind => shapes.find(s => s.name === `${kind}_${level}`)!))
function join(name: string, list: Shape[]): Shape {
  let base = 0
  const index = list.flatMap(s => { const own = Array.from(s.index, i => i + base); base += s.at.length / 3; return own })
  const all = (key: 'at' | 'uv' | 'weights') => Float32Array.from(list.flatMap(s => Array.from(s[key])))
  return { name, at: all('at'), uv: all('uv'), weights: all('weights'), joints: Uint16Array.from(list.flatMap(s => Array.from(s.joints))), index: Uint32Array.from(index) }
}

/** Faces of the near level that lie further than `off` from everything a coarser one has. It leaves out what nobody sees, but that still lies under the plates. */
function unseen(shape: Shape, off: number): Shape {
  const near = whole(0), CELL = 0.03, grid = new Map<string, number[]>(), cell = (v: number) => Math.floor(v / CELL), places = Float32Array.from([...shape.at, 0, 0, 0]), spot = shape.at.length, index: number[] = []
  for (let t = 0; t < shape.index.length; t += 3) {
    const [low, high] = [Math.min, Math.max].map((of, side) => [0, 1, 2].map(k => cell(of(...[0, 1, 2].map(j => shape.at[shape.index[t + j] * 3 + k])) + (side ? off : -off))))
    for (let x = low[0]; x <= high[0]; x++) for (let y = low[1]; y <= high[1]; y++) for (let z = low[2]; z <= high[2]; z++) { const key = `${x},${y},${z}`; if (grid.has(key)) grid.get(key)!.push(t); else grid.set(key, [t]) }
  }
  for (let t = 0; t < near.index.length; t += 3) {
    for (let k = 0; k < 3; k++) places[spot + k] = [0, 1, 2].reduce((sum, j) => sum + near.at[near.index[t + j] * 3 + k] / 3, 0)
    const some = grid.get([0, 1, 2].map(k => cell(places[spot + k])).join()) ?? []
    if (!some.some(o => toTriangle(places, spot, shape.index[o] * 3, shape.index[o + 1] * 3, shape.index[o + 2] * 3) < off * off)) index.push(near.index[t], near.index[t + 1], near.index[t + 2])
  }
  return { ...near, index: Uint32Array.from(index) }
}

/** Looks for faults in some poses. `spoil` may damage the bent body first. Edges count up to `own` in the list of the triangles. */
function inspect(shape: Shape, some: Iterable<string>, spoil?: (bent: Float32Array, plates: Plate[]) => void, loose = LOOSE, own = shape.index.length) {
  const { at, index, weights, joints } = shape, { plates, soft } = parts(shape)
  const far = (p: Float32Array, i: number, j: number) => Math.hypot(p[i * 3] - p[j * 3], p[i * 3 + 1] - p[j * 3 + 1], p[i * 3 + 2] - p[j * 3 + 2])
  const edges: [number, number, number][] = [], known = new Set<number>()
  for (let t = 0; t < own; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
    const i = Math.min(index[t + a], index[t + b]), j = Math.max(index[t + a], index[t + b]), key = i * 1e6 + j
    if (known.has(key) || weights[i * 4] > 0.995 && weights[j * 4] > 0.995 && joints[i * 4] === joints[j * 4]) continue
    known.add(key); edges.push([i, j, far(at, i, j)])
  }
  // What lies beside each plate at rest: plates on other bones, and the suit under it.
  interface Pair { name: string; a: Side; b: Side; rest: number; hinge: boolean }
  const near = (list: number[], to: number[], reach: number) => list.filter(i => between(at, [i], to, reach) < reach)
  const side = (some: number[]): Side => { const mine = new Set(some), faces: number[] = []; for (let t = 0; t < index.length; t += 3) if (mine.has(index[t]) || mine.has(index[t + 1]) || mine.has(index[t + 2])) faces.push(index[t] * 3, index[t + 1] * 3, index[t + 2] * 3); return { some, faces: Uint32Array.from(faces) } }
  const beside = plates.map(p => {
    let out: Pair[] = []
    const add = (q: number[], name: string, reach: number, hinge: boolean) => {
      const rest = between(at, p.some, q, 0.002)
      if (rest > reach) return
      const near_ = near(p.some, q, reach + 0.03), a = side(near_), b = side(near(q, near_, reach + 0.03))
      out.push({ name: `${p.name} and ${name}`, a, b, rest: surfaces(at, a, b, 0.0005), hinge })
    }
    // A hip plate hangs on its drum. When the leg goes out and covers that drum, the plate lies on the thigh plate.
    for (const q of plates) if (q.bone !== p.bone) add(q.some, q.name, /skirt/.test(p.bone) && /thigh/.test(q.bone) ? 0.03 : 0.012, hinged(p.bone, q.bone))
    add(soft, 'the suit', 0.025, false)
    // The thigh plate only counts for a hip plate that also has its drum, and the drum itself is fixed to the hip: its joint is looked at from the side of the plate.
    const hip = (x: Pair) => /skirt/.test(x.name) && !/thigh/.test(x.name)
    if (!out.some(hip)) out = out.filter(x => !/skirt/.test(x.name))
    else if (p.bone === 'pelvis') out = []
    return { name: p.name, pairs: out }
  }).filter(b => b.pairs.length)
  const bent = new Float32Array(at.length), worst = { edge: [0, 'no edge'], loose: [0, 'no plate'], open: [0, 'no joint'] } as Record<string, [number, string]>, bad = new Map<string, { over: number; times: number; text: string }>()
  const note = (kind: string, what: string, over: number, limit: number, text: () => string) => {
    if (over > worst[kind][0]) worst[kind] = [over, text()]
    if (over <= limit) return
    const known = bad.get(kind + what)
    if (!known) bad.set(kind + what, { over, times: 1, text: text() })
    else { known.times++; if (over > known.over) { known.over = over; known.text = text() } }
  }
  const mm = (x: number) => (x * 1000).toFixed(0) + ' mm'
  for (const pose of some) {
    bend(shape, matrices, bent)
    spoil?.(bent, plates)
    for (const [i, j, rest] of edges) {
      const over = far(bent, i, j) - rest * STRETCH
      if (over > worst.edge[0] || over > SLACK) note('edge', bones.names[joints[i * 4]], over, SLACK, () => `${pose}: an edge on ${bones.names[joints[i * 4]]} at ${[0, 1, 2].map(k => at[i * 3 + k].toFixed(2)).join(', ')} goes from ${mm(rest)} to ${mm(far(bent, i, j))}`)
    }
    for (const { name, pairs } of beside) {
      let least = Infinity
      const opens: [string, number][] = []
      for (const { name, a, b, rest, hinge } of pairs) {
        // Vertices are quick to compare. Only where they part, the surfaces between them count.
        let wide = Math.max(0, between(bent, a.some, b.some, rest + 0.003) - rest)
        if (wide > 0.006) wide = Math.max(0, surfaces(bent, a, b, rest + 0.003) - rest)
        least = Math.min(least, wide)
        if (hinge) opens.push([name, wide])
      }
      // The drum of a hip is a joint that nobody sees as long as the plate lies on the thigh plate over it.
      for (const [name, wide] of opens) if (!name.includes('skirt') || least === wide || least > LOOSE) note('open', name, wide, OPEN, () => `${pose}: ${mm(wide)} more between ${name}`)
      note('loose', name, least, loose, () => `${pose}: ${name} floats ${mm(least)} off everything beside it`)
    }
  }
  return { bad: [...bad.values()].sort((a, b) => b.over - a.over).map(f => `${f.times} times, worst in ${f.text}`), plates, worst, count: `${edges.length} edges, ${beside.length} plates` }
}

for (const level of [0, 1, 2, 3]) test(`level ${level}: nothing tears and no plate drifts off, in any clip or fall`, () => {
  const shape = whole(level), { bad, plates, worst, count } = inspect(level ? join(shape.name, [shape, unseen(shape, POINT[level])]) : shape, poses(), undefined, level === 3 ? LOOSE_FAR : LOOSE, shape.index.length)
  console.log(`level ${level}: ${count}. Worst: ${Object.values(worst).map(w => w[1]).join('; ')}`)
  assert.ok(plates.length > [40, 40, 30, 15][level], plates.length + ' plates')
  assert.equal(bad.length, 0, `${bad.length} places fail\n${bad.slice(0, 24).join('\n')}`)
})

test('no hip plate goes into the thigh plate, in any clip, fall or moment of play', () => {
  const shape = whole(0), { plates } = parts(shape), { at, index } = shape, skinned = new Float32Array(bones.count * 16)
  // Both plates are rigid, so one of them can stay still: the thigh plate at rest, with the hip plate moving over it. Around the bone it is a map of radii, one per degree and 4 mm.
  const TURNS = 360, STEP = 0.004, ROWS = 100
  const sides = ['R', 'L'].map(s => {
    const thigh = bones.id('thigh' + s), shin = bones.id('shin' + s), hip = Array.from(bones.restAt.subarray(thigh * 3, thigh * 3 + 3)), knee = bones.restAt.subarray(shin * 3, shin * 3 + 3)
    const long = Math.hypot(...hip.map((x, k) => knee[k] - x)), z = hip.map((x, k) => (knee[k] - x) / long), x = [1, 0, 0].map((v, k) => v - z[0] * z[k]), l = Math.hypot(...x), ux = x.map(v => v / l)
    const uy = [z[1] * ux[2] - z[2] * ux[1], z[2] * ux[0] - z[0] * ux[2], z[0] * ux[1] - z[1] * ux[0]]
    /** Angle in degrees, distance down the bone and distance from it. */
    const around = (px: number, py: number, pz: number) => { const p = [px - hip[0], py - hip[1], pz - hip[2]], d = (v: number[]) => p[0] * v[0] + p[1] * v[1] + p[2] * v[2], i = d(ux), j = d(uy); return [(Math.atan2(j, i) * 180 / Math.PI + 360) % 360, d(z), Math.hypot(i, j)] }
    const map = new Float32Array(TURNS * ROWS), mine = new Set(plates.filter(p => p.bone === 'thigh' + s).flatMap(p => p.some))
    for (let t = 0; t < index.length; t += 3) if (mine.has(index[t])) for (let i = 0; i <= 24; i++) for (let j = 0; i + j <= 24; j++) {
      const w = [i / 24, j / 24, 1 - (i + j) / 24], [turn, down, wide] = around(...[0, 1, 2].map(k => w[0] * at[index[t] * 3 + k] + w[1] * at[index[t + 1] * 3 + k] + w[2] * at[index[t + 2] * 3 + k]) as [number, number, number]), row = Math.floor(down / STEP)
      if (row >= 0 && row < ROWS) { const o = row * TURNS + Math.floor(turn) % TURNS; map[o] = Math.max(map[o], wide) }
    }
    return { s, thigh, hip: bones.id('skirt' + s), some: plates.filter(p => p.bone === 'skirt' + s).flatMap(p => p.some), around, map }
  })
  let worst = 0, where = 'never', count = 0
  const look = (what: string, m: Float32Array) => {
    count++
    for (const { s, thigh, hip, some, around, map } of sides) for (const i of some) {
      const t = thigh * 16, h = hip * 16, x = at[i * 3], y = at[i * 3 + 1], z = at[i * 3 + 2]
      const p = [0, 1, 2].map(k => m[h + k] * x + m[h + 4 + k] * y + m[h + 8 + k] * z + m[h + 12 + k] - m[t + 12 + k]), q = [0, 1, 2].map(k => p[0] * m[t + k * 4] + p[1] * m[t + k * 4 + 1] + p[2] * m[t + k * 4 + 2])
      const [turn, down, wide] = around(q[0], q[1], q[2]), row = Math.floor(down / STEP)
      if (row < 0 || row >= ROWS) continue
      const deep = map[row * TURNS + Math.floor(turn) % TURNS] - wide
      if (deep > worst) { worst = deep; where = `${what}: ${s}, ${(deep * 1000).toFixed(0)} mm` }
    }
  }
  for (const pose of poses()) look(pose, matrices)
  for (const scene of scenes) { let k = 0; play(anatomy, scene, (rig, _, t) => { if (k++ % 3) return; rig.skin(skinned); look(`${scene.name} at ${t.toFixed(2)} s`, skinned) }) }
  console.log('deepest hip plate:', where, 'in', count, 'poses')
  assert.ok(worst < DEEP, where)
})

test('nobody sinks into the floor', () => {
  const shape = whole(1), bent = new Float32Array(shape.at.length), skinned = new Float32Array(bones.count * 16)
  let worst = 0, at = ''
  for (const scene of scenes) {
    let k = 0
    play(anatomy, scene, (rig, r, t) => {
      if (!r.grounded || k++ % 2) return
      rig.skin(skinned)
      bend(shape, skinned, bent)
      for (let i = 1; i < bent.length; i += 3) if (bent[i] < worst) { worst = bent[i]; at = `${scene.name} at ${t.toFixed(2)} s: ${bones.names[shape.joints[(i - 1) / 3 * 4]]} ${(-worst * 1000).toFixed(0)} mm deep` }
    })
  }
  console.log('deepest in the floor:', at)
  assert.ok(worst > -0.030, at)
})

/** Where rays through some triangles meet a segment, as the least share of its length, or 2. */
function meets(at: Float32Array, index: ArrayLike<number>, some: number[], from: number[], way: number[]) {
  let best = 2
  for (const t of some) {
    const [a, b, c] = [0, 1, 2].map(k => index[t + k] * 3), u = [0, 1, 2].map(k => at[b + k] - at[a + k]), v = [0, 1, 2].map(k => at[c + k] - at[a + k])
    const p = [way[1] * v[2] - way[2] * v[1], way[2] * v[0] - way[0] * v[2], way[0] * v[1] - way[1] * v[0]], det = u[0] * p[0] + u[1] * p[1] + u[2] * p[2]
    if (Math.abs(det) < 1e-12) continue
    const s = [0, 1, 2].map(k => from[k] - at[a + k]), x = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det
    if (x < 0 || x > 1) continue
    const q = [s[1] * u[2] - s[2] * u[1], s[2] * u[0] - s[0] * u[2], s[0] * u[1] - s[1] * u[0]], y = (way[0] * q[0] + way[1] * q[1] + way[2] * q[2]) / det
    if (y < 0 || x + y > 1) continue
    const d = (v[0] * q[0] + v[1] * q[1] + v[2] * q[2]) / det
    if (d > 0 && d < best) best = d
  }
  return best
}

/** Points on the triangles of the sight that look ahead, at the middles of the parts when every side is cut in `cuts`. */
const sight = (level: number, cuts = 1) => {
  const { at, index } = shapes.find(s => s.name === 'optic_' + level)!, out: { mid: number[]; size: number }[] = []
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => index[t + k] * 3), u = [0, 1, 2].map(k => at[b + k] - at[a + k]), v = [0, 1, 2].map(k => at[c + k] - at[a + k])
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], size = Math.hypot(...n)
    if (n[2] < -0.5 * size) for (let i = 0; i < cuts; i++) for (let j = 0; j < 2 * (cuts - i) - 1; j++) {
      const x = (i + (j % 2 ? 2 : 1) / 3) / cuts, y = ((j >> 1) + (j % 2 ? 2 : 1) / 3) / cuts
      out.push({ mid: [0, 1, 2].map(k => at[a + k] + u[k] * x + v[k] * y), size: size / cuts ** 2 })
    }
  }
  return out
}

test('the sight shows equally well at every level of detail, from ahead, both sides and above', () => {
  const ways = { ahead: [0, 0, -1], left: [-0.6, 0, -0.8], right: [0.6, 0, -0.8], above: [0, 0.35, -0.94] }, seen = [0, 1, 2, 3].map(level => {
    const shape = whole(level), all = Array.from({ length: shape.index.length / 3 }, (_, i) => i * 3).filter(t => shape.at[shape.index[t] * 3 + 1] > 1.3), points = sight(level, 4)
    return Object.values(ways).map(way => points.reduce((s, p) => s + (meets(shape.at, shape.index, all, p.mid.map((x, k) => x + way[k] * 0.001), way) > 1 ? p.size : 0), 0) / points.reduce((s, p) => s + p.size, 0))
  })
  console.log(`share of the sight that shows ${Object.keys(ways).join(', ')}:`, seen.map(s => s.map(x => Math.round(x * 100) + '%').join(' ')).join(' | '))
  for (const [level, s] of seen.entries()) for (const [k, share] of s.entries()) assert.ok(Math.abs(share - seen[0][k]) < 0.15 && (k || share > 0.6), `level ${level}, ${Object.keys(ways)[k]}: ${Math.round(share * 100)}% of the sight shows, and ${Math.round(seen[0][k] * 100)}% at level 0`)
})

/** How far the space in front of the sight reaches that belongs to the face. */
const FACE = 0.045
test('nothing comes through the face, in any clip, fall or moment of play, at every level of detail', () => {
  const head = bones.id('head') * 16, faults: string[] = []
  for (const level of [0, 1, 2, 3]) {
    const shape = whole(level), bent = new Float32Array(shape.at.length), own = new Float32Array(shape.at.length), points = sight(level).map(p => p.mid), skinned = new Float32Array(matrices.length)
    const low = [0, 1, 2].map(k => Math.min(...points.map(p => p[k])) - (k === 2 ? FACE : 0)), high = [0, 1, 2].map(k => Math.max(...points.map(p => p[k])))
    // By bone, a ball around the vertices that it moves. Only triangles whose balls come near the face are looked at.
    const balls = bones.names.map((_, b) => {
      const mine = Array.from(shape.weights, (w, k) => w > 0 && shape.joints[k] === b ? k >> 2 : -1).filter(i => i >= 0), mid = [0, 1, 2].map(k => mine.reduce((s, i) => s + shape.at[i * 3 + k], 0) / (mine.length || 1))
      return { mid, reach: Math.max(-1, ...mine.map(i => Math.hypot(...mid.map((x, k) => shape.at[i * 3 + k] - x)))) }
    })
    const middle = low.map((x, k) => (x + high[k]) / 2), half = Math.hypot(...low.map((x, k) => (high[k] - x) / 2)) + 0.03
    const others: number[] = []
    for (let t = 0; t < shape.index.length; t += 3) if ([0, 1, 2].some(k => shape.joints[shape.index[t + k] * 4] * 16 !== head)) others.push(t)
    const put = (m: Float32Array, b: number, [x, y, z]: number[]) => [0, 1, 2].map(k => m[b * 16 + k] * x + m[b * 16 + 4 + k] * y + m[b * 16 + 8 + k] * z + m[b * 16 + 12 + k])
    const look = (m: Float32Array, name: string) => {
      const face = put(m, head / 16, middle), close = balls.map(({ mid, reach }, b) => b * 16 !== head && reach >= 0 && Math.hypot(...put(m, b, mid).map((x, k) => x - face[k])) < reach + half)
      const mine = others.filter(t => [0, 1, 2].some(j => { const i = shape.index[t + j] * 4; return [0, 1, 2, 3].some(k => shape.weights[i + k] > 0 && close[shape.joints[i + k]]) }))
      if (!mine.length) return
      bend(shape, m, bent)
      // Back into the space of the head at rest.
      const [x0, y0, z0] = [m[head + 12], m[head + 13], m[head + 14]]
      for (let i = 0; i < bent.length; i += 3) {
        const x = bent[i] - x0, y = bent[i + 1] - y0, z = bent[i + 2] - z0
        for (let k = 0; k < 3; k++) own[i + k] = m[head + k * 4] * x + m[head + k * 4 + 1] * y + m[head + k * 4 + 2] * z
      }
      const near = mine.filter(t => [0, 1, 2].every(k => { const v = [0, 1, 2].map(j => own[shape.index[t + j] * 3 + k]); return Math.min(...v) < high[k] && Math.max(...v) > low[k] }))
      if (near.length && points.some(p => meets(own, shape.index, near, p, [0, 0, -FACE]) <= 1)) faults.push(`level ${level}, ${name}: ${bones.names[shape.joints[shape.index[near[0]] * 4]]}`)
    }
    // The arms of a hold are never seen without the trunk that aims with them.
    for (const pose of poses()) if (!pose.startsWith('hold')) look(matrices, pose)
    for (const scene of scenes) { let k = 0; play(anatomy, scene, (rig, _, t) => { if (k++ % 4 === 0) { rig.skin(skinned); look(skinned, `${scene.name} at ${t.toFixed(2)} s`) } }) }
  }
  assert.equal(faults.length, 0, `${faults.length} moments\n${faults.slice(0, 20).join('\n')}`)
})

test('the check fails on a body that is torn or loses a plate', () => {
  const shape = whole(1), one = function* () { for (const pose of poses()) { yield pose; return } }
  const lost = inspect(shape, one(), (bent, plates) => { for (const i of plates.find(p => p.bone === 'kneeR')!.some) bent[i * 3 + 2] -= 0.10 })
  assert.ok(lost.bad.some(b => b.includes('floats')), 'a lost plate passes')
  const { soft } = parts(shape), torn = inspect(shape, one(), bent => { bent[soft[0] * 3] += 0.3 })
  assert.ok(torn.bad.some(b => b.includes('an edge')), 'a torn suit passes')
})

/** What a picture of a bent shape shows, seen level from a side: how near its outside and its inside lie in every point. */
function picture(shape: Shape, at: Float32Array, angle: number, [x0, y0, z0]: number[]) {
  const wide = 200, high = 200, scale = 90, outer = new Float32Array(wide * high).fill(-9), inner = new Float32Array(wide * high).fill(-9), p = new Float32Array(at.length), c = Math.cos(angle), s = Math.sin(angle)
  for (let i = 0; i < at.length; i += 3) { const x = at[i] - x0, z = at[i + 2] - z0; p[i] = wide / 2 + (x * c + z * s) * scale; p[i + 1] = high / 2 - (at[i + 1] - y0) * scale; p[i + 2] = z * c - x * s }
  for (let t = 0; t < shape.index.length; t += 3) {
    const [a, b, d] = [0, 1, 2].map(k => shape.index[t + k] * 3), size = (p[b] - p[a]) * (p[d + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[d] - p[a]), to = size < 0 ? outer : inner
    if (!size) continue
    for (let y = Math.max(0, Math.ceil(Math.min(p[a + 1], p[b + 1], p[d + 1]))); y <= Math.min(high - 1, Math.max(p[a + 1], p[b + 1], p[d + 1])); y++) for (let x = Math.max(0, Math.ceil(Math.min(p[a], p[b], p[d]))); x <= Math.min(wide - 1, Math.max(p[a], p[b], p[d])); x++) {
      const u = ((x - p[a]) * (p[d + 1] - p[a + 1]) - (y - p[a + 1]) * (p[d] - p[a])) / size, v = ((p[b] - p[a]) * (y - p[a + 1]) - (p[b + 1] - p[a + 1]) * (x - p[a])) / size
      if (u >= 0 && v >= 0 && u + v <= 1) to[y * wide + x] = Math.max(to[y * wide + x], p[a + 2] + (p[b + 2] - p[a + 2]) * u + (p[d + 2] - p[a + 2]) * v)
    }
  }
  return { outer, inner }
}

test('from afar the body keeps its outline and stays closed', () => {
  const levels = [0, 1, 2, 3].map(whole), skinned = new Float32Array(matrices.length), sum = levels.map(() => ({ body: 0, gone: 0, more: 0, open: 0 }))
  for (const [name, moment] of [['aim_2', 1], ['run_0', 0.55], ['low_90', 0.8], ['slide', 0.6]] as const) {
    let done = false
    play(anatomy, scenes.find(s => s.name === name)!, (rig, _, t) => {
      if (done || t < moment) return
      done = true
      rig.skin(skinned)
      const bent = levels.map(shape => bend(shape, skinned)), low = [9, 9, 9], high = [-9, -9, -9]
      bent[0].forEach((v, i) => { low[i % 3] = Math.min(low[i % 3], v); high[i % 3] = Math.max(high[i % 3], v) })
      for (const angle of [0.3, 1.8, 3.5, 5]) {
        const seen = levels.map((shape, k) => picture(shape, bent[k], angle, low.map((v, k) => (v + high[k]) / 2)))
        for (const [k, { outer, inner }] of seen.entries()) for (let i = 0; i < outer.length; i++) {
          const was = seen[0].outer[i] > -9, is = outer[i] > -9
          if (was) sum[k].body++
          if (was && !is) sum[k].gone++; else if (!was && is) sum[k].more++; else if (is && inner[i] > outer[i] + 0.004) sum[k].open++
        }
      }
    })
  }
  const share = sum.map(s => [s.gone, s.more, s.open].map(n => n / s.body))
  console.log('gone, more and open from afar:', share.map(s => s.map(x => (x * 100).toFixed(1) + '%').join(' ')).join(' | '))
  for (const [k, [gone, more, open]] of share.entries()) assert.ok(gone < 0.02 * (k + 1) && more < 0.02 && open < 0.01, `level ${k}: ${(gone * 100).toFixed(1)}% of the body is gone, ${(more * 100).toFixed(1)}% stands out, ${(open * 100).toFixed(1)}% shows its inside`)
})
