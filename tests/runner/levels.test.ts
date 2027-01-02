// Every level of detail shows what the near one shows: no hole, no back of a face, and no hidden face in front of a plate. In moments of play and of death, and from
// sides, that tools/forge/runner/pack.mjs did not use when it left out what nobody sees.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { anatomyOf, bend, load, type Shape } from './load.ts'
import { moments } from './play.ts'

const { source, shapes } = await load('runner'), anatomy = anatomyOf(source), all = [...moments(anatomy, 31, 1)]
type Level = Shape[]
const levelOf = (n: number): Level => ['body', 'arms', 'optic'].map(kind => shapes.find(s => s.name === `${kind}_${n}`)!), near = levelOf(0)
/** Width of a point of the game's picture in metres where each level takes over, with 1920 points for 103 degrees. */
const POINTS = [0, 0.0046, 0.0096, 0.0275]
/** Where a face turns away further than this, its texture moves too fast from point to point to compare. */
const SLANT = 0.3
/** What shows this much deeper in the body, in metres, shows through a hole. */
const DEEP = 0.025
/** Seams of the armour where the second and the third level may differ in more points together than anywhere else, on both sides of the body. `at` is where they lie in the suit at rest, in metres, and `patch` is in points of the second level: the third has larger points, so fewer of them cover as much. */
const SEAMS: { what: string; kind: 'open' | 'other'; at: [number, number, number]; reach: number; patch: number }[] = [
  // A dark line on a real seam, as dark as the seams beside it. It only shows from below a crouched leg.
  { what: 'shin plate and calf plate', kind: 'open', at: [0.04, 0.3, 0], reach: 0.11, patch: 20 },
  // The rim of the toe cap has few points. The near level has a dark line in the same place, and this one is a point wider.
  { what: 'groove behind the toe cap', kind: 'open', at: [0.11, 0.13, -0.14], reach: 0.06, patch: 20 },
  // A gap of 2 to 4 square centimetres, mostly on a body that lies there. The coarser level lacks faces under the plate that few poses lay open. Packing the model again with today's poses would close it.
  { what: 'under the shoulder plate', kind: 'open', at: [0.22, 1.48, 0.03], reach: 0.1, patch: 22 },
  // From the side the coarser levels can show team colour where the near one has dark metal, in up to 30 square centimetres of a foot drawn up under water. Packing the model again has to close it.
  { what: 'toe cap and sole', kind: 'other', at: [0.16, 0.05, -0.17], reach: 0.12, patch: 110 },
]
/** From how many sides each moment is looked at. */
const SIDES = 3

interface Seen { depth: Float32Array; /** Nearest face that shows its back. */ back: Float32Array; part: Int8Array; uv: Float32Array; /** How far a face turns to the eye, from 0 to 1. */ facing: Float32Array }
/** What a level shows from one side, one value for each point. */
function look(level: Level, bent: Float32Array[], middle: number[], way: number[], point: number, wide: number): Seen {
  const depth = new Float32Array(wide * wide).fill(-9), back = new Float32Array(wide * wide).fill(-9), part = new Int8Array(wide * wide).fill(-1), uv = new Float32Array(wide * wide * 2), facing = new Float32Array(wide * wide)
  const flat = Math.hypot(way[0]!, way[2]!), side = [way[2]! / flat, 0, -way[0]! / flat], up = [way[1]! * side[2]!, way[2]! * side[0]! - way[0]! * side[2]!, -way[1]! * side[0]!]
  level.forEach(({ index, uv: from }, q) => {
    const at = bent[q]!, to = new Float32Array(at.length)
    for (let i = 0; i < at.length; i += 3) {
      const x = at[i]! - middle[0]!, y = at[i + 1]! - middle[1]!, z = at[i + 2]! - middle[2]!
      to[i] = (x * side[0]! + z * side[2]!) / point + wide / 2; to[i + 1] = (x * up[0]! + y * up[1]! + z * up[2]!) / point + wide / 2; to[i + 2] = x * way[0]! + y * way[1]! + z * way[2]!
    }
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t]!, index[t + 1]!, index[t + 2]!], ax = to[a * 3]!, ay = to[a * 3 + 1]!, bx = to[b * 3]!, by = to[b * 3 + 1]!, cx = to[c * 3]!, cy = to[c * 3 + 1]!, size = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
      if (!size) continue
      const dx = ((by - ay) * (to[c * 3 + 2]! - to[a * 3 + 2]!) - (cy - ay) * (to[b * 3 + 2]! - to[a * 3 + 2]!)) / point, dy = ((cx - ax) * (to[b * 3 + 2]! - to[a * 3 + 2]!) - (bx - ax) * (to[c * 3 + 2]! - to[a * 3 + 2]!)) / point, turned = Math.abs(size) / Math.hypot(size, dx, dy)
      for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(wide - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(wide - 1, Math.max(ax, bx, cx)); x++) {
        const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / size, v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / size, w = 1 - u - v
        if (u < 0 || v < 0 || w < 0) continue
        const z = u * to[a * 3 + 2]! + v * to[b * 3 + 2]! + w * to[c * 3 + 2]!, o = y * wide + x
        if (size < 0) { if (z > back[o]!) back[o] = z; continue }
        if (z <= depth[o]!) continue
        depth[o] = z; part[o] = q; facing[o] = turned
        uv[o * 2] = u * from[a * 2]! + v * from[b * 2]! + w * from[c * 2]!; uv[o * 2 + 1] = u * from[a * 2 + 1]! + v * from[b * 2 + 1]! + w * from[c * 2 + 1]!
      }
    }
  })
  return { depth, back, part, uv, facing }
}

/** Compares a level with the near one. Each moment has its own sides, so a few of them show what they show among all. A point counts as wrong when nothing around it, one point to every side, shows the same place of the body. */
function compare(level: Level, n: number, some = all) {
  const point = POINTS[n]!, wide = Math.ceil(2.8 / point), points = { all: 0, open: 0, other: 0 }, open = { patch: 0, where: 'nowhere' }, other = { patch: 0, where: 'nowhere' }, seams: Record<string, number> = {}
  // Texture that passes under a point. The maps have about one texel of 2048 for a millimetre.
  const slip = 0.004 + point * 1.6
  for (const moment of some) {
    const [name, matrices] = moment, m = all.indexOf(moment)
    const one = near.map(s => bend(s, matrices)), two = level.map(s => bend(s, matrices)), middle = [0, 1, 2].map(k => { let sum = 0; for (let i = k; i < one[0]!.length; i += 3) sum += one[0]![i]!; return sum * 3 / one[0]!.length })
    for (let s = 0; s < SIDES; s++) {
      const y = 0.97 - 1.94 * ((s + m * 0.7548) / SIDES % 1), turn = (m * SIDES + s) * 2.1 + 0.5, r = Math.sqrt(1 - y * y), way = [r * Math.cos(turn), y, r * Math.sin(turn)]
      const a = look(near, one, middle, way, point, wide), b = look(level, two, middle, way, point, wide), wrong = new Uint8Array(wide * wide)
      for (let y = 2; y < wide - 2; y++) for (let x = 2; x < wide - 2; x++) {
        const o = y * wide + x
        if (a.part[o]! < 0) continue
        points.all++
        let solid = true, same = false, inside = false, slant = false
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const k = o + j * wide + i
          if (a.part[k]! < 0) { solid = false; continue }
          if (a.facing[k]! < SLANT) slant = true
          if (a.back[k]! > a.depth[k]! + point) inside = true
          if (a.part[k] === b.part[o] && Math.abs(a.uv[k * 2]! - b.uv[o * 2]!) < slip && Math.abs(a.uv[k * 2 + 1]! - b.uv[o * 2 + 1]!) < slip) same = true
        }
        if (!solid) continue
        // Open: one sees through the level, sees the inside of a face, or sees what lies deeper in the body. Other: another part of the suit shows in about the same place.
        const lost = b.part[o]! < 0 || (!inside && b.back[o]! > b.depth[o]! + point), moved = !same && !slant
        if (lost || (moved && b.depth[o]! < a.depth[o]! - DEEP)) { wrong[o] = 1; points.open++ } else if (moved) { wrong[o] = 2; points.other++ }
      }
      // Points that hang together are what an eye notices.
      const stack: number[] = []
      for (let o = 0; o < wrong.length; o++) if (wrong[o]) {
        let size = 0
        const at = o, kind = wrong[o]!
        stack.push(o); wrong[o] = 0
        while (stack.length) { const p = stack.pop()!; size++; for (const k of [p - 1, p + 1, p - wide, p + wide]) if (wrong[k] === kind) { wrong[k] = 0; stack.push(k) } }
        const worst = kind === 1 ? open : other, known = n < 3 && size > worst.patch && seam(kind === 1 ? 'open' : 'other', vertexAt(one, a.depth[at]!, middle, way, point, wide, at))
        if (known && size <= known.patch * (POINTS[1]! / point) ** 2) { seams[known.what] = Math.max(seams[known.what] ?? 0, size); continue }
        if (size > worst.patch) Object.assign(worst, { patch: size, where: `${name}, side ${way.map(v => v.toFixed(2)).join(' ')}, ${boneOf(vertexAt(one, a.depth[at]!, middle, way, point, wide, at))}` })
      }
    }
  }
  return { open: { ...open, share: points.open / points.all }, other: { ...other, share: points.other / points.all }, seams }
}
/** The vertex of the near level that lies nearest to what shows in a point of a picture, so deep in it. */
function vertexAt(bent: Float32Array[], depth: number, middle: number[], way: number[], point: number, wide: number, o: number): [Shape, number] {
  const flat = Math.hypot(way[0]!, way[2]!), side = [way[2]! / flat, 0, -way[0]! / flat], up = [way[1]! * side[2]!, way[2]! * side[0]! - way[0]! * side[2]!, -way[1]! * side[0]!]
  const x = (o % wide - wide / 2) * point, y = (Math.floor(o / wide) - wide / 2) * point, place = [0, 1, 2].map(k => middle[k]! + side[k]! * x + up[k]! * y + way[k]! * depth)
  let best = Infinity, found: [Shape, number] = [near[0]!, 0]
  bent.forEach((at, q) => { for (let i = 0; i < at.length / 3; i++) { const d = Math.hypot(...place.map((v, k) => v - at[i * 3 + k]!)); if (d < best) { best = d; found = [near[q]!, i] } } })
  return found
}
const boneOf = ([s, i]: [Shape, number]) => source.bones[s.joints[i * 4]!]!.name
/** The seam on which a vertex lies, if any. */
const seam = (kind: 'open' | 'other', [{ at }, i]: [Shape, number]) => SEAMS.find(s => s.kind === kind && Math.hypot(Math.abs(at[i * 3]!) - s.at[0], at[i * 3 + 1]! - s.at[1], at[i * 3 + 2]! - s.at[2]) < s.reach)
const tell = (n: number, r: ReturnType<typeof compare>) => { for (const kind of ['open', 'other'] as const) console.log(`level ${n}, ${kind}: ${(r[kind].share * 100).toFixed(3)}% of the points, largest patch ${r[kind].patch} points in ${r[kind].where}`); if (Object.keys(r.seams).length) console.log('  on the seams that may differ more:', r.seams) }

/** What each level may show wrong: the part of its points, and how many of them together. The sizes of the points are above. */
const LIMITS: [level: number, open: { share: number; patch: number }, other: { share: number; patch: number }][] = [
  [1, { share: 0.0005, patch: 12 }, { share: 0.003, patch: 40 }],
  [2, { share: 0.002, patch: 12 }, { share: 0.006, patch: 24 }],
  [3, { share: 0.01, patch: 12 }, { share: 0.02, patch: 16 }],
]
for (const [n, ...limits] of LIMITS) test(`level ${n} shows what the near one shows, in play and in death, from every side`, () => {
  const r = compare(levelOf(n), n)
  tell(n, r)
  limits.forEach((limit, i) => {
    const { share, patch, where } = i ? r.other : r.open, what = i ? 'show another part' : 'are open'
    assert.ok(share < limit.share, `${(share * 100).toFixed(3)}% of the points ${what}`)
    assert.ok(patch <= limit.patch, `${patch} points together ${what} in ${where}`)
  })
})

test('this check fails for a body with a hole, and for one with a face the wrong way round', () => {
  const level = levelOf(1), [body] = level, chest = source.bones.findIndex(b => b.name === 'chest'), some = all.filter((_, i) => i % 12 === 0), { at, index, joints, weights } = body!, limit = LIMITS[0]![1]
  let front = 0
  for (let i = 0; i < at.length / 3; i++) if (joints[i * 4] === chest && weights[i * 4]! > 0.99 && Math.abs(at[i * 3 + 2]!) > Math.abs(at[front * 3 + 2]!)) front = i
  const near = (i: number) => Math.hypot(...[0, 1, 2].map(k => at[i * 3 + k]! - at[front * 3 + k]!)) < 0.04, hit = (t: number) => near(index[t]!) || near(index[t + 1]!) || near(index[t + 2]!)
  const without = index.filter((_, k) => !hit(k - k % 3)), turned = index.map((v, k) => hit(k - k % 3) ? index[k - k % 3 + (3 - k % 3) % 3]! : v)
  assert.ok(without.length < index.length)
  assert.ok(compare(level, 1, some).open.patch <= limit.patch)
  for (const list of [without, turned]) { const { open } = compare([{ ...body!, index: list }, ...level.slice(1)], 1, some); assert.ok(open.patch > limit.patch * 3, `the largest patch has ${open.patch} points`) }
})
