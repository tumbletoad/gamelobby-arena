// Finds black places in the baked light of a map, as far as a runner can see them. White light reaches every open corner after a few
// bounces, so a visible place without any is a fault of the bake or of a face that looks the wrong way.
// node tools/forge/dark.ts <map> [folder of a bake] [--clefts rock_cut,...]
// A slit or a narrow foot is dark by itself. Only places with room before them count: a quarter of what they look at is more than two metres away.
// "beside light" means that the same face is lit within 1.5 m: the bake lost the light there. "all dark" means the whole face, often one that is turned inwards.
// The eye finds a line first, however thin. So black places, those that are dark right beside light, and those where two faces lie in one plane and one of
// them is dark are also joined to lines and listed by their length. `--clefts` leaves out materials that are dark on purpose, light.json names them as well.
// Ends with 1 when it finds more than a tenth of a square metre of black, or a line of more than two metres.
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { BESIDE, OPEN, look, openBake, search, type Places, type Vec } from './sight.ts'

/** Dark places nearer than this belong to one line, in metres. It is between half a centimetre and 12 wide, because nobody sees a finer one, and at least a metre long. */
const JOIN = 0.35, FINE = 0.005, THIN = 0.12, LONG = 1, FAULT = 2
export interface Line { long: number; wide: number; light: number; mat: string; low: number[]; high: number[]; n: Vec; twin: boolean; beside: boolean; eye: number }

/** Joins the chosen places that look the same way to lines. `wide` is the area over the length. */
export function lines({ at, area, light, wall, twin, lit }: Places, chosen: number[], seen: ArrayLike<number>, mat: (wall: number) => string): Line[] {
  // Two faces in one plane are lines of their own, because there the other face may be the one in sight.
  const cells = new Map<string, number[]>(), cell = (i: number) => [0, 1, 2].map(c => Math.floor(at[i * 6 + c] / JOIN)), done = new Set<number>(), found: Line[] = []
  for (const i of chosen) { const key = cell(i).join(), list = cells.get(key); if (list) list.push(i); else cells.set(key, [i]) }
  for (const start of chosen) {
    if (done.has(start)) continue
    done.add(start)
    const mine = [start], n = at.slice(start * 6 + 3, start * 6 + 6) as Vec
    for (const i of mine) {
      const [x, y, z] = cell(i)
      for (let a = x - 1; a <= x + 1; a++) for (let b = y - 1; b <= y + 1; b++) for (let c = z - 1; c <= z + 1; c++) for (const k of cells.get([a, b, c].join()) ?? []) {
        if (done.has(k) || twin[k] !== twin[start] || at[k * 6 + 3] * n[0] + at[k * 6 + 4] * n[1] + at[k * 6 + 5] * n[2] < 0.9) continue
        if (Math.hypot(at[k * 6] - at[i * 6], at[k * 6 + 1] - at[i * 6 + 1], at[k * 6 + 2] - at[i * 6 + 2]) < JOIN) { done.add(k); mine.push(k) }
      }
    }
    const edge = (f: typeof Math.min) => [0, 1, 2].map(c => mine.reduce((m, i) => f(m, at[i * 6 + c]), at[start * 6 + c])), low = edge(Math.min), high = edge(Math.max), long = Math.hypot(...high.map((v, c) => v - low[c])), size = mine.reduce((sum, i) => sum + area[i], 0)
    if (long >= LONG && size / long <= THIN && size / long >= FINE) found.push({ long, wide: size / long, light: mine.reduce((sum, i) => sum + light[i], 0) / mine.length, mat: mat(wall[start]), low, high, n, twin: twin[start], beside: mine.filter(i => lit.near(at.slice(i * 6, i * 6 + 3) as Vec, n, BESIDE) >= 0).length > mine.length / 2, eye: seen[start] - 1 })
  }
  return found.sort((a, b) => b.long - a.long)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const { positionals: [id, folder = join(fileURLToPath(new URL('../../maps', import.meta.url)), id ?? '', 'assets')], values } = parseArgs({ allowPositionals: true, options: { clefts: { type: 'string' } } })
  if (!id) { console.error('node tools/forge/dark.ts <map> [folder of a bake] [--clefts rock_cut,...]'); process.exit(2) }
  const scene = await openBake(id, folder), places = search(scene, values.clefts?.split(',') ?? scene.clefts), { seen, open } = await look(id, scene, places)
  const { usual, limit, all, at, light, area, wall } = places, { walls, eyes } = scene, mat = (w: number) => walls[w].mat
  const place = (i: number) => at.slice(i * 6, i * 6 + 3), way = (i: number) => at.slice(i * 6 + 3, i * 6 + 6), sum = (list: number[]) => list.reduce((t, i) => t + area[i], 0), eye = (i: number) => [...eyes.subarray(i * 3, i * 3 + 3)].map(v => v.toFixed(2)).join(' ')
  const sight = light.flatMap((_, i) => seen[i] ? [i] : []), free = sight.filter(i => open[i] > OPEN), black = free.filter(i => light[i] < limit), size = sum(black)

  const groups = new Map<string, { area: number; beside: number; low: number[]; high: number[]; light: number; count: number; eye: number }>()
  for (const i of black) {
    const p = place(i), n = way(i), beside = places.lit.near(p as Vec, n as Vec, 1.5) >= 0, key = [mat(wall[i]), ...n.map(Math.round), ...p.map(v => Math.floor(v / 4))].join(), g = groups.get(key) ?? { area: 0, beside: 0, low: [...p], high: [...p], light: 0, count: 0, eye: seen[i] - 1 }
    g.area += area[i]; g.light += light[i]; g.count++; if (beside) g.beside += area[i]
    p.forEach((v, c) => { g.low[c] = Math.min(g.low[c], v); g.high[c] = Math.max(g.high[c], v) })
    groups.set(key, g)
  }
  const box = ({ low, high }: { low: number[]; high: number[] }) => `${low.map(v => v.toFixed(1)).join(' ')} to ${high.map(v => v.toFixed(1)).join(' ')}`
  console.log(`${id}: usual light ${usual.toFixed(3)}, black below ${limit.toFixed(4)}. ${light.filter(v => v < limit).length} of ${all} places are black, ${sum(sight.filter(i => light[i] < limit)).toFixed(2)} square metres of them in sight, ${size.toFixed(2)} of these in the open`)
  for (const [key, g] of [...groups].sort((a, b) => b[1].area - a[1].area).slice(0, 40)) {
    const [kind, a, b, c] = key.split(',')
    console.log(`${g.area.toFixed(3).padStart(8)} m2  ${(g.beside > g.area / 2 ? 'beside light' : 'all dark').padEnd(13)} ${kind.padEnd(24)} ${box(g)}  looks ${a} ${b} ${c}  light ${(g.light / g.count).toFixed(4)}  seen from ${eye(g.eye)}`)
  }
  const thin = lines(places, free, seen, mat)
  console.log(`\n${thin.length} dark lines of a metre or more, ${thin.reduce((t, l) => t + l.long, 0).toFixed(0)} m together`)
  for (const l of thin.slice(0, 30)) console.log(`${l.long.toFixed(1).padStart(6)} m long ${(l.wide * 100).toFixed(1).padStart(5)} cm wide  ${(l.twin ? 'two in one plane' : l.beside ? 'beside light' : 'all dark').padEnd(17)} ${l.mat.padEnd(20)} ${box(l)}  looks ${l.n.map(v => Math.round(v) || 0).join(' ')}  light ${l.light.toFixed(4)}  seen from ${eye(l.eye)}`)
  process.exit(size > 0.1 || thin.some(l => l.long > FAULT) ? 1 : 0)
}
