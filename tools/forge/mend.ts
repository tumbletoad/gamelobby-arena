// Repairs small dark faults in the baked light of a map, as far as a runner can see them. lib/light.py runs it after every bake.
// node tools/forge/mend.ts <map> <folder of a bake> [--raw folder] [--clefts rock_cut,...] [--lost file] [--out folder]
// A black place in the open takes the light of the nearest lit surface that looks the same way, 60 cm away at most. Where two faces lie in one plane, the darker one
// takes the light of the brighter one, because nobody knows which of them the picture shows.
// Where nothing near looks the same way, like at the flat side of a ring, a black place takes the light of what is lit within 30 cm, but never from a surface turned away.
// --raw is the scratch folder of the bake with the light from before it was packed. Without it the packed light is read, and packed a second time.
// --clefts names the materials that are dark on purpose. The recipe says so in light.bake(clefts=...), and light.json passes it on.
// --out writes the light maps there. Without it the tool only says what it would change.
// The brighter face is not always the right one. The tool says where it is more than twice as bright as what lies around it. Two faces in one plane are a fault of the
// recipe anyway, so repair them there when it matters which one wins.
// --lost is a list of texels that lost their light on the way into the map, [page, x, y] each. The tool asks whether anybody can see them.
// Ends with 1 and writes nothing when it would change more than two texels in a hundred. Then something in the recipe is wrong and has to be repaired there.
// Ends with 1 as well when somebody can see a place that lost its light. The repair is written then, but must not ship.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
// @ts-expect-error The packer is plain JavaScript without types.
import { texture } from './pack.mjs'
import { Light, OPEN, dim, look, openBake, search, type Places, type Scene, type Shown, type Vec } from './sight.ts'
import { bound } from './unread.ts'

/** One texel that takes the light of another one. `area` is its share of the dark places that somebody sees, in square metres. `odd` is the light
 * around it, when the brighter face of two is more than twice as bright as that. */
export interface Change { to: number; from: number; before: number; after: number; p: Vec; n: Vec; mat: string; twin: boolean; area: number; odd: number }
/** How far from a place that somebody sees its texels may lie, how far the light may come from, and the most that may change. */
const AROUND = 0.3, REACH = 0.6, MOST = 0.02

/** Which texels to change. `seen` and `open` belong to the places, as `look` gives them. */
export function repair({ walls, light }: Scene, { usual, limit, at, area, wall, twin, lit }: Places, seen: ArrayLike<number>, open: ArrayLike<number>): Change[] {
  /** The middle one of the lights that lie 40 cm away and look the same way, or 0. */
  const around = (p: Vec, n: Vec) => {
    const found = [0, 1, 2].flatMap(c => [-0.4, 0.4].map(d => lit.near(p.map((v, k) => k === c ? v + d : v) as Vec, n, 0.3))).filter(i => i >= 0).map(i => light.value(i)).sort((a, b) => a - b)
    return found[found.length >> 1] ?? 0
  }
  const faults = new Map<number, number[]>(), changes = new Map<number, Change>()
  wall.forEach((w, i) => { if (seen[i] && open[i] > OPEN) { const list = faults.get(w); if (list) list.push(i); else faults.set(w, [i]) } })
  for (const [w, list] of faults) {
    const { q, uv, n, mat, page } = walls[w], { width, height } = light.pages[page], x = uv.map(o => o[0] * width - 0.5), y = uv.map(o => o[1] * height - 0.5)
    const det = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]), pair = list.some(i => twin[i]), mine: Change[] = []
    // A face narrower than a texel lies on the map as a line, along the longest of its sides there. Such a line belongs to a larger face or to several narrow ones,
    // so it only changes where it is black. Otherwise a repair for one of them would light up all the others.
    const sides = [[0, 1], [1, 2], [2, 0]].map(([a, b]) => ({ a, b, long: Math.hypot(x[b] - x[a], y[b] - y[a]) })), { a, b, long } = sides.reduce((m, side) => side.long > m.long ? side : m), line = Math.abs(det) <= long
    for (let v = Math.floor(Math.min(...y)); v <= Math.ceil(Math.max(...y)); v++) for (let u = Math.floor(Math.min(...x)); u <= Math.ceil(Math.max(...x)); u++) {
      const to = light.texel(page, u, v), before = light.value(to), dark = dim(before, usual)
      if (!dark && (!pair || line)) continue
      // The place on the face that is nearest to this texel, because the border of a face lies between texels.
      let p: Vec
      if (line) {
        const k = long ? Math.min(1, Math.max(0, ((u - x[a]) * (x[b] - x[a]) + (v - y[a]) * (y[b] - y[a])) / long ** 2)) : 0
        if (Math.hypot(x[a] + (x[b] - x[a]) * k - u, y[a] + (y[b] - y[a]) * k - v) > 0.9) continue
        p = [0, 1, 2].map(c => q[a][c] + (q[b][c] - q[a][c]) * k) as Vec
      } else {
        const s = Math.min(1, Math.max(0, ((u - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (v - y[0])) / det)), t = Math.min(1 - s, Math.max(0, ((x[1] - x[0]) * (v - y[0]) - (u - x[0]) * (y[1] - y[0])) / det))
        p = [0, 1, 2].map(c => q[0][c] * (1 - s - t) + q[1][c] * s + q[2][c] * t) as Vec
      }
      if (!list.some(i => Math.hypot(at[i * 6] - p[0], at[i * 6 + 1] - p[1], at[i * 6 + 2] - p[2]) < AROUND)) continue
      const other = pair ? lit.twin(p, w) : -1, both = other >= 0 && light.value(other) > 2 * before
      let from = both ? other : dark ? lit.near(p, n, REACH) : -1
      if (from < 0 && before < limit) from = lit.near(p, n, AROUND, 0)
      if (from < 0 || light.value(from) <= (changes.get(to)?.after ?? 0)) continue
      const after = light.value(from), near = both ? around(p, n) : 0, change = { to, from, before, after, p, n, mat, twin: both, area: 0, odd: after > near * 2 ? near : 0 }
      changes.set(to, change); mine.push(change)
    }
    const size = list.reduce((sum, i) => sum + area[i], 0) / mine.length
    for (const change of mine) change.area = size
  }
  return [...changes.values()]
}

/** The numbers of the light maps after the repair. */
export function mended({ light }: Scene, changes: Change[]): Uint16Array<ArrayBuffer> {
  const px = light.px.slice()
  for (const { to, from } of changes) for (let c = 0; c < 3; c++) px[to + c] = light.px[from + c]
  return px
}

/** Says where the changes are, the largest first, one line for each material, side and block of four metres. */
export function describe(changes: Change[]): string[] {
  const groups = new Map<string, { list: Change[]; area: number }>()
  for (const c of changes) {
    const key = [c.mat, c.twin, ...c.n.map(Math.round), ...c.p.map(v => Math.floor(v / 4))].join(), g = groups.get(key)
    if (g) { g.list.push(c); g.area += c.area } else groups.set(key, { list: [c], area: c.area })
  }
  return [...groups.values()].sort((a, b) => b.area - a.area).map(({ list, area }) => {
    const odd = list.filter(c => c.odd), mean = (key: 'before' | 'after') => (list.reduce((sum, c) => sum + c[key], 0) / list.length).toFixed(3), span = (f: typeof Math.min) => [0, 1, 2].map(c => list.reduce((m, o) => f(m, o.p[c]), list[0].p[c]).toFixed(1)).join(' ')
    return `${area.toFixed(3).padStart(8)} m2 ${String(list.length).padStart(6)} texels  ${(list[0].twin ? 'two in one plane' : 'black').padEnd(17)} ${list[0].mat.padEnd(20)} ${span(Math.min)} to ${span(Math.max)}  looks ${list[0].n.map(v => Math.round(v) || 0).join(' ')}  light ${mean('before')} to ${mean('after')}${odd.length > list.length / 2 ? `, around it ${(odd.reduce((sum, c) => sum + c.odd, 0) / odd.length).toFixed(3)}` : ''}`
  })
}

/** Which places that lost their light somebody can see, and which nobody can, one for each half metre. Texels that no face shows are `astray`. */
export async function hidden(scene: Scene, shown: Shown, texels: number): Promise<{ seen: { p: Vec; eye: Vec }[]; unseen: Vec[]; astray: number }> {
  const { seen: from, eyes } = await look('', scene, shown, true), seen: { p: Vec; eye: Vec }[] = [], unseen: Vec[] = [], apart = (p: Vec) => (o: Vec) => Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]) > 0.5
  const each = (visit: (p: Vec, e: number) => void) => from.forEach((e, i) => visit(shown.at.slice(i * 6, i * 6 + 3) as Vec, e * 3 - 3))
  each((p, e) => { if (e >= 0 && seen.every(o => apart(p)(o.p))) seen.push({ p, eye: [...eyes.subarray(e, e + 3)] as Vec }) })
  each((p, e) => { if (e < 0 && seen.every(o => apart(p)(o.p)) && unseen.every(apart(p))) unseen.push(p) })
  return { seen, unseen, astray: texels - new Set(shown.texel).size }
}

/** What share of all texels changes, and whether that is still a repair. */
export function judge(changes: number, texels: number): { share: number; fine: boolean } { return { share: changes / texels, fine: changes <= texels * MOST } }

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const { positionals: [id, folder], values } = parseArgs({ allowPositionals: true, options: { raw: { type: 'string' }, clefts: { type: 'string' }, lost: { type: 'string' }, out: { type: 'string' }, all: { type: 'boolean' } } })
  if (!id || !folder) { console.error('node tools/forge/mend.ts <map> <folder of a bake> [--raw folder] [--clefts rock_cut,...] [--lost file] [--out folder]'); process.exit(2) }
  const lost: number[][] = values.lost ? JSON.parse(readFileSync(values.lost, 'utf8')) : [], faults: string[] = []
  const scene = await openBake(id, folder, values.raw, lost), { pages, px } = scene.light, clefts = values.clefts?.split(',').filter(Boolean) ?? scene.clefts
  const places = search(scene, clefts), { seen, open } = await look(id, scene, places), changes = repair(scene, places, seen, open), { share, fine } = judge(changes.length, px.length / 4), lines = describe(changes), odd = changes.filter(c => c.odd)
  const next = mended(scene, changes), after = new Light(pages, next), black = places.texel.reduce((sum, i, k) => sum + (seen[k] && open[k] > OPEN && after.value(i) < places.limit ? places.area[k] : 0), 0)
  console.log(`${id}: ${changes.length} texels ${values.out && fine ? 'take' : 'would take'} the light of others, ${(share * 100).toFixed(2)} % of all, ${changes.reduce((sum, c) => sum + c.area, 0).toFixed(2)} square metres. ${clefts.length ? 'Left alone: ' + clefts.join(', ') : 'No material is named as dark on purpose'}`)
  console.log(`${black.toFixed(2)} square metres in the open stay black`)
  if (odd.length) console.log(`LOOK THERE: ${odd.length} texels, ${odd.reduce((sum, c) => sum + c.area, 0).toFixed(2)} square metres, become more than twice as bright as what lies around them. Two faces lie in one plane, and the brighter one may be wrong`)
  for (const line of lines.slice(0, values.all ? undefined : 20)) console.log(line)
  if (lines.length > 20 && !values.all) console.log(`and ${lines.length - 20} more places, --all lists them`)
  if (!fine) faults.push(`Too much for a repair, ${MOST * 100} % at most. Something in the recipe of ${id} is wrong, repair it there. Nothing is written`)
  if (lost.length) {
    const { seen, unseen, astray } = await hidden(scene, scene.shown, lost.length), list = (all: string[]) => all.slice(0, 8).join(', ') + (all.length > 8 ? ' and more' : ''), say = (p: Vec) => `(${p.map(v => v.toFixed(1)).join(', ')})`
    if (unseen.length) console.log(`${unseen.length} places lost their light where nobody can see them, at ${list(unseen.map(say))}`)
    if (seen.length) faults.push(`${seen.length} places in sight lost their light on the way into the map, at ${list(seen.map(({ p, eye }) => `${say(p)} seen from ${say(eye)}`))}`)
    // A few beside a face are normal, they colour nothing.
    if (astray * 2 > lost.length) faults.push(`No face shows ${astray} of ${lost.length} texels that lost their light, so the list does not fit the model`)
  }
  if (values.out && fine) {
    bound(join(folder, 'world.glb'), pages)
    for (const { file, node, width, height, start } of pages) {
      const to = join(values.out, file), size = width * height * 4, changed = changes.some(c => c.to >= start && c.to < start + size)
      if (changed || values.raw) writeFileSync(to, await texture(Buffer.from(next.buffer, start * 2, size * 2), { kind: 'hdr', width, height, model: join(folder, 'world.glb'), node }))
      else if (resolve(folder) !== resolve(values.out)) copyFileSync(join(folder, file), to)
    }
  }
  if (faults.length) console.error(faults.join('. '))
  process.exit(faults.length ? 1 : 0)
}
