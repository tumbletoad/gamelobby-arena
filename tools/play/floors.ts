import type { Level, Machine, Target } from '../../src/map/contract.ts'
import type { Space } from '../../src/sim/space.ts'
import { Nav, STATIC, Way } from '../../src/bots/nav.ts'
import { Picture, amount, edge, ground, hair, ink, soft, type Colour, hex } from './paint.ts'
import type { RoundRecord } from './round.ts'

// Draws what happened over the floors of a map, seen from above.

/** Heights at which a map has a floor, from the lowest up. `feet` are the nodes that count. */
function floorsOf(nav: Nav, feet: Uint8Array): number[] {
  const { height } = nav, bins = new Map<number, number>()
  for (let s = 0; s < height.length; s++) if (feet[nav.owner[s]]) { const b = Math.round(height[s] * 2) / 2; bins.set(b, (bins.get(b) ?? 0) + 1) }
  const all = [...bins.values()].reduce((a, b) => a + b, 0)
  const chosen: number[] = []
  for (const [h, n] of [...bins].sort((a, b) => b[1] - a[1])) if (n > all * 0.03 && chosen.every(c => Math.abs(c - h) > 1.9)) chosen.push(h)
  return chosen.sort((a, b) => a - b)
}
export const floorAt = (floors: number[], y: number) => floors.reduce((best, h, i) => Math.abs(h - y) < Math.abs(floors[best] - y) ? i : best, 0)

const letters: Record<string, string> = { breaker: 'BR', arc: 'AR', piledriver: 'PD', plumbline: 'PL', health: '+', 'health-large': '++', plate: 'SH', charges: 'CH' }
const key = Object.entries(letters).map(([kind, sign]) => `${sign} ${kind === 'plate' ? 'shield plate' : kind.replace('health-large', 'large health')}`).join(', ') + ', small o spawn'

interface Sheet { picture: Picture; at(floor: number, x: number, z: number): [number, number]; floors: number[]; scale: number }

function sheet(level: Level, nav: Nav, title: string, legend: string): Sheet {
  const feet = onFoot(level, nav), floors = floorsOf(nav, feet)
  const [x0, , z0] = level.min, [x1, , z1] = level.max
  const wide = x1 - x0, deep = z1 - z0, across = wide > deep * 1.6 ? 1 : 2
  const rows = Math.ceil(floors.length / across)
  const scale = Math.max(4, Math.min(11, Math.floor(Math.min(1560 / across / wide, 1500 / rows / deep))))
  const pw = Math.ceil(wide * scale), ph = Math.ceil(deep * scale), gap = 34, head = 84, width = Math.max(760, across * pw + (across + 1) * 16)
  const foot = head + rows * (ph + gap) + 8
  const picture = new Picture(width, foot + 66)
  picture.text(16, 14, title, ink, 3)
  picture.words(16, 42, legend, width - 32, soft, 2)
  // A measure of ten metres and the meaning of the letters.
  picture.box(16, foot + 4, 10 * scale, 3, ink)
  for (const x of [16, 16 + 10 * scale - 3]) picture.box(x, foot, 3, 11, ink)
  picture.text(26 + 10 * scale, foot - 1, '10 m', ink, 2)
  picture.words(16, foot + 20, key, width - 32, soft, 2)
  const at = (floor: number, x: number, z: number): [number, number] =>
    [16 + floor % across * (pw + 16) + (x - x0) * scale, head + 20 + Math.floor(floor / across) * (ph + gap) + (z - z0) * scale]
  floors.forEach((h, f) => { const [x, y] = at(f, x0, z0); picture.text(x, y - 18, `floor at ${h.toFixed(1)} m`, soft, 2) })
  // The ground of each floor, with a line where it ends.
  const { data } = nav, size = Math.ceil(data.cell * scale)
  for (let c = 0; c < data.nx * data.nz; c++) for (let s = nav.start[c]; s < nav.start[c + 1]; s++) {
    if (nav.owner[s] >= nav.size) continue
    const f = floorAt(floors, nav.height[s])
    // Far above every floor lie only the tops of walls.
    if (!feet[nav.owner[s]] && Math.abs(nav.height[s] - floors[f]) > 2.5) continue
    const [x, y] = at(f, data.x + (c % data.nx - 0.5) * data.cell, data.z + (Math.floor(c / data.nx) - 0.5) * data.cell)
    picture.box(Math.floor(x), Math.floor(y), size, size, nav.open[s] === 255 ? ground : hair)
  }
  return { picture, at, floors, scale }
}

/** Marks items and spawns on a sheet, so that one can find one's way. */
function landmarks({ picture, at, floors }: Sheet, level: Level) {
  for (const item of level.items) { const [x, y] = at(floorAt(floors, item.at[1]), item.at[0], item.at[2]); picture.text(x - letters[item.kind].length * 6, y - 7, letters[item.kind], ink, 2) }
  for (const spot of level.spawns) { const [x, y] = at(floorAt(floors, spot.at[1]), spot.at[0], spot.at[2]); picture.text(x - 3, y - 3, 'O', soft, 1) }
}

/** The floors with every name, the machine as it stands, and the way each start looks. `eyes` are numbered places with a direction. */
export function plan(file: string, level: Level, nav: Nav, title: string, machine: Machine, targets: Target[], eyes: { x: number; y: number; z: number; yaw: number }[]): void {
  const page = sheet(level, nav, title, 'blue is the machine, a ring is a target for the Ram, a line shows where a start looks, a number is a picture'), { picture, at, floors, scale } = page
  const blue = hex('#257de0'), orange = hex('#d9480f')
  const arrow = (x: number, y: number, z: number, yaw: number, metres: number, colour: Colour) => {
    const [px, py] = at(floorAt(floors, y), x, z)
    picture.line(px, py, px - Math.sin(yaw) * metres * scale, py - Math.cos(yaw) * metres * scale, colour, 1)
    return [px, py]
  }
  level.movers.forEach((mover, i) => {
    const { x, y, z, yaw } = machine.poses[i], c = Math.cos(yaw), s = Math.sin(yaw)
    for (const { min, max } of mover.solids) {
      const f = floorAt(floors, y + max[1]), corners = [[min[0], min[2]], [max[0], min[2]], [max[0], max[2]], [min[0], max[2]]].map(([a, b]) => at(f, x + c * a + s * b, z + c * b - s * a))
      corners.forEach(([a, b], k) => picture.line(a, b, ...corners[(k + 1) % 4], blue, 1))
    }
  })
  for (const t of targets) {
    const [x, y] = at(floorAt(floors, t.y - 1.3), t.x, t.z)
    for (let a = 0; a < 24; a++) picture.line(x + Math.cos(a / 12 * Math.PI) * 9, y + Math.sin(a / 12 * Math.PI) * 9, x + Math.cos((a + 1) / 12 * Math.PI) * 9, y + Math.sin((a + 1) / 12 * Math.PI) * 9, blue, 1)
  }
  for (const [name, mark] of Object.entries(level.marks)) { const [x, y] = at(floorAt(floors, mark.at[1]), mark.at[0], mark.at[2]); picture.text(x - name.length * 3, y + 9, name, soft, 1) }
  for (const s of level.spawns) arrow(...s.at, s.yaw * Math.PI / 180, 2.5, soft)
  landmarks(page, level)
  eyes.forEach((eye, i) => { const [x, y] = arrow(eye.x, eye.y, eye.z, eye.yaw, 5, orange); picture.spot(x, y, 3, orange); picture.text(x + 6, y - 16, String(i + 1), orange, 2) })
  picture.save(file)
}

/** Amount per square metre as shades of one colour. The scale is a root, so that quiet places still show. */
export function heat(file: string, level: Level, nav: Nav, title: string, unit: string, points: number[], per: number): void {
  const page = sheet(level, nav, title, '')
  const { floors, picture, at, scale } = page
  const cell = 1, [x0, , z0] = level.min
  const nx = Math.ceil((level.max[0] - x0) / cell), nz = Math.ceil((level.max[2] - z0) / cell)
  const sums = floors.map(() => new Float32Array(nx * nz))
  for (let i = 0; i < points.length; i += 3) {
    const f = floorAt(floors, points[i + 1]), ix = Math.floor((points[i] - x0) / cell), iz = Math.floor((points[i + 2] - z0) / cell)
    if (ix >= 0 && iz >= 0 && ix < nx && iz < nz) sums[f][iz * nx + ix] += per
  }
  const smooth = sums.map(sum => {
    const out = new Float32Array(nx * nz)
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      let total = 0, weight = 0
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        if (ix + i < 0 || iz + j < 0 || ix + i >= nx || iz + j >= nz) continue
        const w = Math.exp(-(i * i + j * j) / 2)
        total += sum[(iz + j) * nx + ix + i] * w; weight += w
      }
      out[iz * nx + ix] = total / weight
    }
    return out
  })
  const sorted = smooth.flatMap(s => [...s].filter(v => v > 0)).sort((a, b) => a - b)
  const most = sorted[Math.floor(sorted.length * 0.995)] || 1, least = most * 0.004
  smooth.forEach((sum, f) => sum.forEach((v, i) => {
    if (v < least) return
    const part = Math.sqrt(v / most), [x, y] = at(f, x0 + i % nx * cell, z0 + Math.floor(i / nx) * cell)
    picture.box(Math.round(x), Math.round(y), scale, scale, amount(part), 0.25 + 0.6 * Math.min(1, part * 1.6))
  }))
  landmarks(page, level)
  // Legend.
  let x = picture.text(16, 42, '0', soft, 2)
  for (let i = 0; i < 120; i++) picture.box(x + i, 42, 1, 14, amount(i / 119))
  picture.text(x + 128, 42, `${most.toPrecision(2)} ${unit} per square m, root scale`, soft, 2)
  picture.save(file)
}

/** Lines between two groups of points, for example from killer to victim. */
export function lines(file: string, level: Level, nav: Nav, title: string, legend: string, pairs: number[], colour: Colour, cover: number, ends = false): void {
  const page = sheet(level, nav, title, legend)
  for (let i = 0; i < pairs.length; i += 6) {
    const f = floorAt(page.floors, pairs[i + 1]), g = floorAt(page.floors, pairs[i + 4])
    const [x0, y0] = page.at(f, pairs[i], pairs[i + 2]), [x1, y1] = page.at(f, pairs[i + 3], pairs[i + 5])
    page.picture.line(x0, y0, x1, y1, colour, cover)
    if (ends) { const [x, y] = page.at(g, pairs[i + 3], pairs[i + 5]); page.picture.spot(x, y, 2, ends ? hex('#f47230') : edge) }
  }
  landmarks(page, level)
  page.picture.save(file)
}

export interface Unvisited { x: number; y: number; z: number; area: number; near: string }

/** Ground that one reaches from the starts without a tool. The tops of outer walls are none. */
export function onFoot(level: Level, nav: Nav): Uint8Array {
  const found = new Uint8Array(nav.size), stack: number[] = [], moving = new Nav(nav.data)
  // A start may stand on a part of the machine, wherever that is in one of the scenes.
  for (const machine of nav.data.scenes) {
    moving.follow({ machine } as Space)
    for (let n = 0; n < nav.size; n++) if (!found[n] && level.spawns.some(({ at: [x, y, z] }) => Math.hypot(moving.x[n] - x, moving.y[n] - y, moving.z[n] - z) < 1.5)) { found[n] = 1; stack.push(n) }
  }
  while (stack.length) {
    const n = stack.pop()!
    for (let k = nav.first[n]; k < nav.first[n + 1]; k++) if (nav.way[k] <= Way.kick && !found[nav.to[k]]) { found[nav.to[k]] = 1; stack.push(nav.to[k]) }
  }
  return found
}

/** Ground that nobody stood on, in lumps of some size. */
export function unvisited(level: Level, nav: Nav, records: RoundRecord[]): { share: number; lumps: Unvisited[] } {
  const seen = new Uint8Array(nav.size)
  for (const record of records) for (let i = 0; i < record.places.length; i += 3) {
    const n = nav.nodeAt(record.places[i], record.places[i + 1], record.places[i + 2])
    if (n >= 0) seen[n] = 1
  }
  const area = new Float32Array(nav.size), near = onFoot(level, nav), counts = (n: number) => nav.base[n] === STATIC && near[n]
  for (let s = 0; s < nav.owner.length; s++) if (nav.owner[s] < nav.size) area[nav.owner[s]] += nav.data.cell ** 2
  let all = 0, missed = 0
  for (let n = 0; n < nav.size; n++) if (counts(n)) { all += area[n]; if (!seen[n]) missed += area[n] }
  const taken = new Uint8Array(nav.size), lumps: Unvisited[] = []
  for (let n = 0; n < nav.size; n++) {
    if (seen[n] || taken[n] || !counts(n)) continue
    const stack = [n]; taken[n] = 1
    let sum = 0, x = 0, y = 0, z = 0
    while (stack.length) {
      const m = stack.pop()!
      sum += area[m]; x += nav.x[m] * area[m]; y += nav.y[m] * area[m]; z += nav.z[m] * area[m]
      for (let k = nav.first[m]; k < nav.first[m + 1]; k++) { const to = nav.to[k]; if (nav.way[k] === Way.walk && !seen[to] && !taken[to] && counts(to)) { taken[to] = 1; stack.push(to) } }
    }
    if (sum >= 3) lumps.push({ x: x / sum, y: y / sum, z: z / sum, area: sum, near: nearest(level, x / sum, y / sum, z / sum) })
  }
  return { share: missed / all, lumps: lumps.sort((a, b) => b.area - a.area) }
}

/** Name of the marked place that is closest. */
export function nearest(level: Level, x: number, y: number, z: number): string {
  let best = '', least = Infinity
  for (const [name, mark] of Object.entries(level.marks)) {
    const d = Math.hypot(mark.at[0] - x, (mark.at[1] - y) * 2, mark.at[2] - z)
    if (d < least) { least = d; best = name }
  }
  return best
}
