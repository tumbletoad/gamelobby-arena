// Listens to a level at build time: the spaces it has, how each of them echoes, and the ways that sound takes between them.
// Rays carry energy from wall to wall until they leave through the sky or are spent. node tools/sound/rooms.ts <map>
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Shape, surfaces } from '../../src/audio/shape.ts'
import { bands, check, edgeOf, fingerprint, limit, printOf, slots, speed, start, type Rooms } from '../../src/audio/rooms.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { Space } from '../../src/sim/space.ts'

/** Goes up when this recipe changes, so every map is heard again. */
const VERSION = 1
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
/** Energy that air takes per metre, per band, at 15 degrees and 60 percent humidity. */
const air = [.0003, .001, .006, .024]
/** Crates, pipes and rails that the shape leaves out soak up a little everywhere. */
const clutter = .03

/** Changes with everything beside the map that decides what is heard. */
const recipe = fingerprint([VERSION, surfaces, bands, edgeOf, air, clutter])

interface Probe { x: number; y: number; z: number; clear: number; space: number }

export function bake(map: MapSim): Rooms {
  const { level } = map, shape = new Shape(level), { space } = shape, line = createTrace()
  start(map, space)
  // Walls that nobody sees keep runners off the roofs and the open sea. Sound has no business there either.
  const walk = new Space(level)
  start(map, walk)
  let seed = 90127
  const random = () => { seed = Math.imul(seed, 1664525) + 1013904223 | 0; return (seed >>> 0) / 4294967296 }
  const solid = Blocks.shots | Blocks.sight
  const ray = (x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number) =>
    space.ray(line, x, y, z, x + dx * far, y + dy * far, z + dz * far, solid)

  /** Follows one ray in any direction until it leaves through the sky, is spent or met the last wall. */
  function travel(s: Probe, most: number, met: (energy: number[], x: number, y: number, z: number, nx: number, ny: number, nz: number, went: number, run: number, bounce: number) => void) {
    const u = 1 - 2 * random(), a = random() * 2 * Math.PI, q = Math.sqrt(1 - u * u), energy = bands.map(() => 1)
    let { x, y, z } = s, dx = Math.cos(a) * q, dy = u, dz = Math.sin(a) * q, went = 0
    for (let bounce = 0; bounce < most && energy[1] > 3e-6; bounce++) {
      const hit = ray(x, y, z, dx, dy, dz, 220)
      if (!hit.solid) return
      const run = hit.t * 220, { nx, ny, nz } = hit, about = surfaces[hit.solid.surface]
      went += run
      x += dx * run + nx * .01; y += dy * run + ny * .01; z += dz * run + nz * .01
      for (let b = 0; b < energy.length; b++) energy[b] *= (1 - Math.min(.95, about.soak[b] + clutter)) * Math.exp(-air[b] * run)
      met(energy, x, y, z, nx, ny, nz, went, run, bounce)
      if (random() < about.rough) {
        // Scattered around the normal.
        const v = Math.sqrt(random()), w = random() * 2 * Math.PI, c = Math.sqrt(1 - v * v), tx = Math.abs(nx) < .8 ? 1 : 0, ty = 1 - tx
        const ux = ty * nz, uy = -tx * nz, uz = tx * ny - ty * nx, m = Math.sqrt(ux * ux + uy * uy + uz * uz), i = Math.cos(w) * v / m, k = Math.sin(w) * v / m
        dx = nx * c + ux * i + (ny * uz - nz * uy) * k
        dy = ny * c + uy * i + (nz * ux - nx * uz) * k
        dz = nz * c + uz * i + (nx * uy - ny * ux) * k
      } else {
        const k = 2 * (dx * nx + dy * ny + dz * nz)
        dx -= k * nx; dy -= k * ny; dz -= k * nz
      }
    }
  }

  // ---- Places in the air that somebody can get to, spread so that narrow ones get more.
  const STEP = 1.5, around: [number, number, number][] = []
  for (let i = 0; i < 26; i++) {
    const y = 1 - 2 * (i + .5) / 26, r = Math.sqrt(1 - y * y), a = i * 2.399963
    around.push([Math.cos(a) * r, y, Math.sin(a) * r])
  }
  const sides = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
  const key = (i: number, j: number, k: number) => i + ',' + j + ',' + k
  const goes = (x: number, y: number, z: number, [i, j, k]: number[]) => walk.ray(line, x, y, z, i * STEP, j * STEP, k * STEP, Blocks.all).t === 1
  const seen = new Set<string>(), queue: [number, number, number][] = [], cells: Probe[] = []
  for (const s of [...level.spawns, ...level.free ?? []]) {
    const c: [number, number, number] = [Math.round(s.at[0] / STEP), Math.round((s.at[1] + 1.5) / STEP), Math.round(s.at[2] / STEP)]
    if (!seen.has(key(...c)) && goes(s.at[0], s.at[1] + 1.5, s.at[2], c)) { seen.add(key(...c)); queue.push(c) }
  }
  for (let n = 0; n < queue.length; n++) {
    const [i, j, k] = queue[n], x = i * STEP, y = j * STEP, z = k * STEP
    const ground = ray(x, y, z, 0, -1, 0, 60), height = ground.solid ? ground.t * 60 : 60
    // Higher up nobody moves, and sound that goes over the roofs comes from the sky anyway.
    if (height > 8) continue
    let clear = 8
    for (const [dx, dy, dz] of around) clear = Math.min(clear, ray(x, y, z, dx, dy, dz, 8).t * 8)
    if (clear > .25) cells.push({ x, y, z, clear, space: -1 })
    for (const [a, b, c] of sides) {
      const to: [number, number, number] = [i + a, j + b, k + c], name = key(...to)
      if (seen.has(name) || to.some((v, q) => v * STEP < level.min[q] || v * STEP > level.max[q])) continue
      if (!goes(x, y, z, to)) continue
      seen.add(name)
      queue.push(to)
    }
  }
  cells.sort((a, b) => b.clear - a.clear || a.x - b.x || a.y - b.y || a.z - b.z)
  // The widest places first. A new one only where no other is close enough and in view.
  const probes: Probe[] = [], gap = (p: Probe) => Math.max(2.2, Math.min(6, p.clear * 1.6))
  for (const c of cells) {
    if (!probes.some(p => Math.hypot(p.x - c.x, (p.y - c.y) * 1.2, p.z - c.z) < gap(p) && shape.open(p.x, p.y, p.z, c.x, c.y, c.z))) probes.push(c)
  }

  // ---- Who hears whom nearby.
  const n = probes.length, links: number[][] = probes.map(() => [])
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = probes[i], b = probes[j]
    if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 11 && shape.open(a.x, a.y, a.z, b.x, b.y, b.z)) { links[i].push(j); links[j].push(i) }
  }

  // ---- What a bang leaves behind in each place: an echo that is the same all over a room, and how far sound flies there from wall to wall. In dB, so a distance is one that can be heard.
  const windows = [.07, .2, 1], back = probes.map(p => {
    const sums = [0, 1e-5, 1e-5, 0, 1e-9]
    for (let r = 0; r < 110; r++) travel(p, 16, (energy, x, y, z, nx, ny, nz, went, run, bounce) => {
      if (bounce < 5) { sums[3] += Math.log2(run + .3); sums[4]++ }
      const ex = p.x - x, ey = p.y - y, ez = p.z - z, e = Math.sqrt(ex * ex + ey * ey + ez * ez), slant = (ex * nx + ey * ny + ez * nz) / e
      const w = windows.findIndex(t => (went + e) / speed < t)
      if (w > 0 && slant > 0 && shape.open(x, y, z, p.x, p.y, p.z)) sums[w] += energy[1] * slant * 4 / Math.max(9, e * e) / 110
    })
    return sums
  })
  const dB = (v: number) => 10 * Math.log10(v)
  // A few rays are a rough guess. The neighbours know the same.
  const heard = probes.map((p, i) => {
    const near = [i, ...links[i].filter(j => Math.hypot(p.x - probes[j].x, p.y - probes[j].y, p.z - probes[j].z) < 6)]
    const mean = (w: number) => near.reduce((sum, j) => sum + back[j][w], 0)
    return [dB(mean(1) / near.length), dB(mean(2) / near.length), 5 * mean(3) / mean(4)]
  })
  // Neighbours that sound the same become one space. Small ones join first, so what is left are places of some size.
  let groups = probes.map((_, i) => ({ all: [i], mean: heard[i], near: new Set(links[i]) }))
  const apart = (a: number, b: number) => Math.hypot(...groups[a].mean.map((v, w) => v - groups[b].mean[w])) / Math.sqrt(3)
  let count = n
  while (count > 1) {
    let best = Infinity, x = 0, y = 0
    for (let i = 0; i < n; i++) for (const j of groups[i].near) if (j > i) {
      const [s, t] = [groups[i].all.length, groups[j].all.length], far = apart(i, j)
      // A small place keeps its own echo, as a culvert beside a hall.
      const cost = far * Math.sqrt(s * t / (s + t)) + (Math.min(s, t) > 5 && far > 3 ? 1000 : 0)
      if (cost < best) { best = cost; x = i; y = j }
    }
    // Places without a way between them still share an echo when there are too many.
    if (best === Infinity && count > limit) { const left = groups.flatMap((g, i) => g.all.length ? [i] : []); for (const i of left) groups[i].near = new Set(left.filter(j => j !== i)); continue }
    if (best === Infinity || (best > 1000 && count <= limit)) break
    const [a, b] = [groups[x], groups[y]], w = a.all.length + b.all.length
    for (const i of b.near) { groups[i].near.delete(y); if (i !== x) { groups[i].near.add(x); a.near.add(i) } }
    a.near.delete(y)
    a.mean = a.mean.map((v, k) => (v * a.all.length + b.mean[k] * b.all.length) / w)
    a.all.push(...b.all)
    groups[y] = { all: [], mean: [], near: new Set() }
    count--
  }
  groups = groups.filter(g => g.all.length).sort((a, b) => b.all.length - a.all.length)
  groups.forEach((g, s) => { for (const i of g.all) probes[i].space = s })

  // ---- How each space answers a bang in it, as energy per second beside the direct sound at one metre.
  const spaces = groups.map(({ all }) => {
    const RAYS = 1200, hits = bands.map(() => new Float64Array(slots)), low = all.filter(i => probes[i].clear > .5), runs: number[] = []
    const pick = (list: number[]) => probes[list[Math.floor(random() * list.length)]]
    for (let r = 0; r < RAYS; r++) travel(pick(low.length ? low : all), 90, (energy, x, y, z, nx, ny, nz, went, run, bounce) => {
      runs.push(run)
      // The very first reflections come from the real walls while playing.
      if (!bounce) return
      const ear = pick(all), ex = ear.x - x, ey = ear.y - y, ez = ear.z - z, e = Math.sqrt(ex * ex + ey * ey + ez * ez)
      const slant = (ex * nx + ey * ny + ez * nz) / e
      if (slant <= 0 || !shape.open(x, y, z, ear.x, ear.y, ear.z)) return
      const slot = edgeOf.findIndex(t => t > (went + e) / speed) - 1
      // The direct sound at one metre is 1 / 4 pi of the same source, and a wall gives back slant / pi.
      if (slot >= 0) for (let b = 0; b < energy.length; b++) hits[b][slot] += energy[b] * slant * 4 / Math.max(2, e * e) / RAYS
    })
    const echo = hits.map(row => [...row].map((v, k) => Math.max(-99, Math.round(dB(v / (edgeOf[k + 1] - edgeOf[k]) + 1e-10)))))
    return { free: Math.round(runs.reduce((a, b) => a + b, 0) / Math.max(1, runs.length) * 10) / 10, echo }
  })
  const round = (v: number) => Math.round(v * 10) / 10
  return { print: printOf(map), recipe, probes: probes.map(p => [round(p.x), round(p.y), round(p.z), p.space]), links: links.map((l, i) => l.filter(j => j > i)), spaces }
}

/** Whether the text of a rooms.json is whole and belongs to this map and this tool. */
export function fresh(text: string, map: MapSim) {
  try {
    const rooms = JSON.parse(text) as Rooms
    check(rooms, map)
    return rooms.recipe === recipe
  } catch { return false }
}
const place = (id: string) => resolve(root, id === 'starter' ? 'tools/map-starter' : 'maps/' + id)
/** Listens again when something changed. Returns whether it did. */
export async function ensureRooms(id: string) {
  const { sim } = await import(pathToFileURL(resolve(place(id), 'sim.ts')).href) as { sim: MapSim }
  const file = resolve(place(id), 'generated/rooms.json')
  if (existsSync(file) && fresh(readFileSync(file, 'utf8'), sim)) return false
  writeFileSync(file, JSON.stringify(bake(sim)) + '\n')
  return true
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) for (const id of process.argv.slice(2)) {
  const start = performance.now()
  console.log(id, await ensureRooms(id) ? `heard in ${((performance.now() - start) / 1000).toFixed(1)} s` : 'is up to date')
}
