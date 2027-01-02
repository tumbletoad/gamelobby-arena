import type { Level, MapSim, Pose, Rules } from '../map/contract.ts'
import { ANGLE_STEPS, cos, sin } from '../sim/math.ts'
import { equip, idle } from '../sim/runner.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import type { Space } from '../sim/space.ts'
import { body, energy, kick, leap, move, ram, slide, stance, swim, tools } from '../sim/tuning.ts'
import { Button, Tool, type Command, type Runner } from '../sim/types.ts'
import { World } from '../sim/world.ts'
import { LINK_BYTES, MOVER, NODE_BYTES, Nav, SOME, STATIC, VERSION, WATER, Way, around, halves, pack, type NavData } from './nav.ts'
import { Pilot, RUN_UP, createDrive, keysFor, type Leg } from './pilot.ts'

// Makes navigation data at build time. Nothing here is guessed from shapes: every walk, drop and
// jump is tried with the real movement code, and kept when it works.

/** One setting of the machine to try links in. `state` goes into the rules, `tick` is the time. */
export interface Scene { state?: Record<string, number>; tick?: number }

export interface BuildOptions {
  scenes?: Scene[]
  /** Settings passed to the rules. */
  settings?: Record<string, string | number | boolean>
  cell?: number
  log?(text: string): void
}

export interface NavReport {
  samples: number; nodes: number; links: Record<string, number>
  /** Spawns, items and targets that cannot be reached from some spawn, per scene. */
  problems: string[]
  /** Worth knowing, but expected. */
  notes: string[]
  seconds: number
}

const angle = (x: number, z: number) => Math.atan2(-x, -z)
const steps = (radians: number) => ((Math.round(radians / (Math.PI * 2) * ANGLE_STEPS) % ANGLE_STEPS) + ANGLE_STEPS) % ANGLE_STEPS

export function printOf(level: Level): string {
  const text = JSON.stringify([VERSION, level.solids.map(s => [s.planes, s.blocks]), level.movers.map(m => m.solids.map(s => s.planes)),
    level.water, level.spawns, level.items, body, move, energy, kick, stance, slide, swim, ram, tools.piledriver.speed, tools.arc.alt])
  let a = 2166136261, b = 5381
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) + c | 0 }
  return (a >>> 0).toString(16) + (b >>> 0).toString(16)
}

/** A world with one runner in which the machine stands still. */
export class Bench {
  readonly world: World
  readonly space: Space
  readonly r: Runner
  readonly live: Rules
  private readonly cmd: Command = idle(0)

  constructor(map: MapSim, scene: Scene, settings: BuildOptions['settings'], bare = false) {
    const level: Level = { ...map.level, items: [], spawns: [{ at: [0, 0, 0], yaw: 0, team: -1 }], floor: -1e6, ...(bare && { movers: [], water: [] }) }
    const live = this.live = map.rules({ settings: settings ?? {}, slots: 8, level: map.level, random: () => 0.5 })
    Object.assign(live.state, scene.state)
    const tick = scene.tick ?? 0
    let set = false
    const still: MapSim = {
      ...map, level,
      rules: () => ({
        state: {}, fields: {}, points: [0], teamPoints: [], targets: [],
        // The poses stay as they were set once.
        machine: (_, out) => { if (!bare && !set) live.machine(tick, out); set = true },
        affect: (r, c) => { if (!bare) live.affect?.(r, c, tick) },
        step() {}, outcome: () => null, goals: () => [],
      }),
    }
    this.world = new World(still, { teams: [-1], settings: {}, random: () => 0.5, countdown: 0 })
    this.space = this.world.space
    this.r = this.world.runners[0]
    this.world.step([])
  }

  place(x: number, y: number, z: number, vx = 0, vz = 0): Runner {
    const { r } = this
    equip(r)
    r.safeLeft = 1e6
    r.x = x; r.y = y; r.z = z; r.vx = vx; r.vz = vz
    r.grounded = true
    this.world.projectiles.length = 0
    return r
  }

  step(yaw: number, pitch: number, forward: number, buttons: number, right = 0): void {
    const { cmd } = this
    cmd.yaw = yaw; cmd.pitch = pitch; cmd.forward = forward; cmd.right = right; cmd.buttons = buttons; cmd.view = this.world.tick
    this.world.step([cmd])
  }

  fits(x: number, y: number, z: number, tall: boolean): boolean {
    const h = (tall ? body.tall : body.low) / 2
    return !this.space.sweep(probe, x, y + h, z, x, y + h, z, body.half, h, body.half, Blocks.runners).inside
  }

  /** Hits of a box that falls through a column, from the top down. `visit` gets the height of the soles. */
  column(x: number, z: number, top: number, bottom: number, tall: boolean, visit: (y: number, mover: number) => void): void {
    const h = (tall ? body.tall : body.low) / 2
    for (let y = top; y > bottom;) {
      const t = this.space.sweep(probe, x, y + h, z, x, bottom + h, z, body.half, h, body.half, Blocks.runners)
      if (t.inside) { y -= 0.3; continue }
      if (t.t === 1) return
      const foot = y + (bottom - y) * t.t
      if (t.ny >= move.floor) visit(foot, t.mover)
      y = foot - 0.3
    }
  }
}
const probe = createTrace()

/** Speed along the link when it needs a run-up and when not, speed across, metres beside. */
const STARTS = [[0.94, 0.86, 0, 0.22], [0.81, 0.74, 0.3, -0.22], [0.81, 0.74, -0.3, 0.22], [0.25, 0.25, 0.74, 0.3], [0.25, 0.25, -0.74, -0.3]].map(([fast, slow, across, beside]) => [fast * move.run, slow * move.run, across * move.run, beside])
/** Feet over the floor at the top of a jump, and how much higher a wall kick, the Ram and a slug bring them. */
const TOP = leap.height, KICKED = kick.height * (energy.least + (1 - energy.least) / 2), RAMMED = 2.9, SLUGGED = 6.3

const KEYS = { forward: 0, right: 0 }

const stats = { tries: 0, steps: 0 }

/** A leg as it is tried. `low`: something hangs over this walk, so the body stays down. `blown`: B is in the air of a vent, and whoever comes there goes up. */
type Try = Leg & { low?: boolean; blown?: boolean }

/** Crosses a leg with a perfect hand. Returns the seconds it took, or -1. */
function cross(bench: Bench, leg: Try, drive: ReturnType<typeof createDrive>, pilot: Pilot, vx: number, vz: number, sx = 0, sz = 0, left = energy.full): number {
  Object.assign(pilot.leg, leg)
  pilot.begin()
  const r = bench.place(leg.ax + sx, leg.ay, leg.az + sz, vx, vz)
  r.energy = left
  // Bots come to a jump with their eyes on it. Without this the view of the try before would be left over.
  const kicks = leg.way === Way.kick
  r.yaw = steps(angle((kicks ? leg.px : leg.bx) - leg.ax, (kicks ? leg.pz : leg.bz) - leg.az)); r.low = !!leg.low
  if (leg.way === Way.slug) { r.owned |= 1 << Tool.piledriver; r.ammo[3] = 8; r.tool = r.toolNext = Tool.piledriver }
  if (leg.way === Way.tether) { r.owned |= 1 << Tool.arc; r.ammo[2] = 140; r.tool = r.toolNext = Tool.arc }
  let pitch = 0
  stats.tries++
  for (let i = 0; i < 720; i++) {
    stats.steps++
    const result = pilot.step(r, bench.space, drive, pitch)
    if (result === 1 || (leg.blown && !r.grounded && r.vy > 0 && r.y > leg.by - 0.5 && Math.hypot(leg.bx - r.x, leg.bz - r.z) < 0.75)) return i / 120
    if (result === -1) return -1
    let yaw = drive.x || drive.z ? angle(drive.x, drive.z) : r.yaw / ANGLE_STEPS * Math.PI * 2
    let forward = drive.x || drive.z ? 1 : 0
    // Braking keeps the eyes on the landing.
    if (pilot.phase > 0 && !r.grounded && drive.x * (leg.bx - r.x) + drive.z * (leg.bz - r.z) < 0) { yaw += Math.PI; forward = -1 }
    if (!Number.isNaN(drive.yaw)) { if (drive.x || drive.z) forward = Math.cos(drive.yaw - yaw) > 0.3 ? 1 : 0; yaw = drive.yaw }
    pitch = Number.isNaN(drive.pitch) ? 0 : drive.pitch
    KEYS.forward = forward; KEYS.right = 0
    if (!Number.isNaN(drive.turn)) { yaw = drive.turn; if (forward) keysFor(drive.x, drive.z, yaw, false, KEYS) }
    bench.step(steps(yaw), Math.round(pitch / (Math.PI * 2) * ANGLE_STEPS), KEYS.forward, drive.buttons | (leg.low ? Button.slide : 0), KEYS.right)
    if (!r.alive) return -1
  }
  return -1
}

interface Twins {
  /** What the other half does to z. */
  across: 1 | -1
  /** Index of the same direction on the other side, for each in `around`. */
  heading: number[]
  scenes: number[]; movers: number[]; water: number[]; /** Turns a place on a part, once it has changed sides, into the same place on its twin. */ angle: number[]
}

/** Which scene, moving part and water is which on the other side. Null when the two halves are not the same. */
function findTwins(benches: Bench[], level: Level): Twins | null {
  if (!level.spawns.some(s => s.team === 1)) return null
  const across = halves(level), mirrored = across > 0
  const same = (a: number, b: number) => Math.abs(a - b) < 0.02
  const water = level.water.map(a => level.water.findIndex(b => a.min.every((_, i) => i === 1 ? same(a.min[1], b.min[1]) && same(a.max[1], b.max[1]) : i === 2 && mirrored ? same(a.min[2], b.min[2]) && same(a.max[2], b.max[2]) : same(a.min[i], -b.max[i]) && same(a.max[i], -b.min[i]))))
  if (water.includes(-1)) return null
  const extent = (scene: number, m: number) => {
    const pose = benches[scene].space.machine.poses[m], c = cos(pose.yaw), s = sin(pose.yaw), out = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    for (const { min, max } of level.movers[m].solids) for (const x of [min[0], max[0]]) for (const z of [min[2], max[2]]) for (const y of [min[1], max[1]])
      [pose.x + c * x + s * z, pose.y + y, pose.z + c * z - s * x].forEach((v, i) => { out[i] = Math.min(out[i], v); out[i + 3] = Math.max(out[i + 3], v) })
    return out
  }
  let movers = level.movers.map(() => level.movers.map((_, i) => i))
  const scenes = benches.map((bench, from) => benches.findIndex((other, to) => {
    if (!water.every((w, i) => { const a = bench.space.machine.water[i], b = other.space.machine.water[w]; return a === b || same(a, b) })) return false
    const found = movers.map((list, m) => { const [x0, y0, z0, x1, y1, z1] = extent(from, m); return list.filter(k => [-x1, y0, mirrored ? z0 : -z1, -x0, y1, mirrored ? z1 : -z0].every((v, i) => same(v, extent(to, k)[i]))) })
    if (found.some(list => !list.length)) return false
    movers = found
    return true
  }))
  if (scenes.includes(-1)) return null
  const angle = movers.map(([to], m) => -across * benches[0].space.machine.poses[m].yaw - benches[scenes[0]].space.machine.poses[to].yaw)
  const heading = around.map(([dx, dz]) => around.findIndex(([x, z]) => x === -dx && z === dz * across))
  return { across, heading, scenes, movers: movers.map(list => list[0]), water, angle }
}

interface Spot { x: number; y: number; z: number; base: number; scenes: number; low: boolean; name?: string }
interface Edge { to: number; way: number; need: number; risk: number; /** 1 when it needs all the energy. */ full: number; scenes: number; time: number; at: number; point?: [number, number, number] }

/** What one search found: the node, and a link that starts there. */
export type Found = [number, Edge][]
export interface Builder {
  /** The searches, in order. Each part can run in its own thread. */
  stages: string[]
  explore(stage: number, part: number, parts: number): Found
  /** Every thread takes in the results of all parts before the next stage. */
  merge(stage: number, found: Found): void
  finish(): { data: NavData; report: NavReport }
  /** Tries and simulated steps so far. */
  stats: { tries: number; steps: number }
}

export function buildNav(map: MapSim, options: BuildOptions = {}): { data: NavData; report: NavReport } {
  const builder = createBuilder(map, options)
  builder.stages.forEach((_, stage) => builder.merge(stage, builder.explore(stage, 0, 1)))
  return builder.finish()
}

export function createBuilder(map: MapSim, options: BuildOptions = {}): Builder {
  const began = performance.now()
  const log = options.log ?? (() => {})
  const since = () => ((performance.now() - began) / 1000).toFixed(1) + ' s'
  const { level } = map
  const cell = options.cell ?? 0.5
  const scenes = options.scenes?.length ? options.scenes : [{}]
  if (scenes.length > 8) throw new Error('At most 8 scenes')
  const every = (1 << scenes.length) - 1
  const bare = new Bench(map, scenes[0], options.settings, true)
  const benches = scenes.map(scene => new Bench(map, scene, options.settings))

  // Samples.
  const x0 = Math.floor(level.min[0]) + cell / 2, z0 = Math.floor(level.min[2]) + cell / 2
  const nx = Math.ceil((level.max[0] - x0) / cell) + 1, nz = Math.ceil((level.max[2] - z0) / cell) + 1
  const top = level.max[1] + 1, bottom = Math.max(level.floor, level.min[1] - 2)
  const y0 = Math.floor(bottom) - 1
  const counts = new Uint8Array(nx * nz)
  const heights: number[] = [], columns: number[] = []
  const lowness: number[] = []
  for (let c = 0; c < nx * nz; c++) {
    const x = x0 + c % nx * cell, z = z0 + Math.floor(c / nx) * cell
    const found: { y: number; low: number }[] = []
    bare.column(x, z, top, bottom, true, y => { if (!found.some(f => Math.abs(f.y - y) < 0.05)) found.push({ y, low: 0 }) })
    bare.column(x, z, top, bottom, false, y => { if (!found.some(f => Math.abs(f.y - y) < 0.05)) found.push({ y, low: 1 }) })
    found.sort((a, b) => a.y - b.y)
    counts[c] = found.length
    for (const f of found) { heights.push(Math.round((f.y - y0) * 128) / 128 + y0); columns.push(c); lowness.push(f.low) }
  }
  const samples = heights.length
  const start = new Uint32Array(nx * nz + 1)
  for (let i = 0; i < counts.length; i++) start[i + 1] = start[i] + counts[i]
  const px = (s: number) => x0 + columns[s] % nx * cell, pz = (s: number) => z0 + Math.floor(columns[s] / nx) * cell
  log(`${samples} samples in ${nx} x ${nz} columns, ${since()}`)

  // Which neighbours can be walked to.
  const open = new Uint8Array(samples), drop = new Uint8Array(samples)
  const nextTo = (s: number, d: number, slack: number): number => {
    const ix = columns[s] % nx + around[d][0], iz = Math.floor(columns[s] / nx) + around[d][1]
    if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) return -1
    const c = iz * nx + ix
    let best = -1, least = slack
    for (let i = start[c]; i < start[c + 1]; i++) { const h = Math.abs(heights[i] - heights[s]); if (h < least) { least = h; best = i } }
    return best
  }
  for (let s = 0; s < samples; s++) for (let d = 0; d < 8; d++) {
    const [dx, dz] = around[d], size = Math.sqrt(dx * dx + dz * dz), far = cell * size
    const x = px(s), y = heights[s], z = pz(s)
    const n = nextTo(s, d, 0.75)
    const tall = !lowness[s] && (n < 0 || !lowness[n]), h = (tall ? body.tall : body.low) / 2
    if (n >= 0 && Math.abs(heights[n] - y) < 0.01) {
      const t = bare.space.sweep(probe, x, y + h + 0.02, z, x + dx * cell, y + h + 0.02, z + dz * cell, body.half, h, body.half, Blocks.runners)
      if (t.t === 1 && !t.inside) { open[s] |= 1 << d; continue }
    }
    // Plain walls and plain edges need no try.
    const higher = bare.space.sweep(probe, x, y + h + 0.5, z, x + dx * cell, y + h + 0.5, z + dz * cell, body.half, h - 0.02, body.half, Blocks.runners)
    if (higher.t < 1 && !higher.inside) continue
    if (n < 0) {
      const level = bare.space.sweep(probe, x, y + h + 0.02, z, x + dx * cell, y + h + 0.02, z + dz * cell, body.half, h, body.half, Blocks.runners)
      if (level.t === 1 && !level.inside) { drop[s] |= 1 << d; continue }
    }
    const speed = tall ? move.run : slide.crawl
    const r = bare.place(x, y + 0.004, z, dx / size * speed, dz / size * speed)
    r.low = !tall
    const yaw = steps(angle(dx, dz))
    let went = 0
    for (let i = 0; i < 60 && went < far; i++) {
      bare.step(yaw, 0, 1, tall ? 0 : Button.slide)
      const now = ((r.x - x) * dx + (r.z - z) * dz) / size
      if (now <= went + 0.001 && i > 2) break
      went = now
    }
    if (went < far - 0.02) continue
    if (n >= 0 && r.grounded && Math.abs(r.y - heights[n]) < 0.3) open[s] |= 1 << d
    else if (r.y < y - 0.05 || !r.grounded) drop[s] |= 1 << d
  }
  // A level for two teams is the same on both sides, after half a turn or as a mirror image. Then every node and link
  // is made for both sides at once, so that no team gets the better ways.
  const twinSample = new Int32Array(samples).fill(-1)
  const twins = findTwins(benches, level), across = twins?.across ?? -1
  let lonely = 0
  if (twins) for (let s = 0; s < samples; s++) {
    const ix = Math.round((-px(s) - x0) / cell), iz = Math.round((pz(s) * across - z0) / cell)
    // The rim of the grid has nothing across from it. That is no difference.
    if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) continue
    for (let i = start[iz * nx + ix]; i < start[iz * nx + ix + 1]; i++) if (Math.abs(heights[i] - heights[s]) < 0.02) twinSample[s] = i
    if (twinSample[s] < 0) lonely++
  }
  const paired = twins !== null && lonely < samples * 0.02
  if (paired) for (let s = 0; s < samples; s++) {
    const t = twinSample[s], { heading } = twins!
    if (t < 0) { open[s] = drop[s] = 0; continue }
    if (t < s) continue
    let there = 0, falls = 0
    for (let d = 0; d < 8; d++) { if (open[t] & 1 << heading[d]) there |= 1 << d; if (drop[t] & 1 << heading[d]) falls |= 1 << d }
    open[s] &= there; drop[s] |= falls & ~open[s]
    open[t] = drop[t] = 0
    for (let d = 0; d < 8; d++) { if (open[s] & 1 << d) open[t] |= 1 << heading[d]; if (drop[s] & 1 << d) drop[t] |= 1 << heading[d] }
  }
  const otherBits = (bits: number) => { let out = 0; if (twins) twins.scenes.forEach((to, from) => { if (bits & 1 << from) out |= 1 << to }); return out }
  /** The node on the other side, for each node. Its own number when there is none. */
  const twin: number[] = []
  const firstOf = (i: number) => twin[i] >= i
  const otherEdge = (e: Edge): Edge => ({ ...e, to: twin[e.to], scenes: otherBits(e.scenes), ...(e.point && { point: [-e.point[0], e.point[1], e.point[2] * across] as [number, number, number] }) })
  log(`Walks between samples${paired ? ', the same from both sides' : ''}, ${since()}`)

  // Nodes. A temporary Nav without nodes answers straight walks.
  const encodeGrid = (owner: Uint16Array) => ({
    version: VERSION, print: printOf(level), cell, x: x0, y: y0, z: z0, nx, nz,
    counts: pack(counts), heights: pack(new Uint8Array(Uint16Array.from(heights, v => Math.round((v - y0) * 128)).buffer)),
    open: pack(open), drop: pack(drop), owner: pack(new Uint8Array(owner.buffer)),
  })
  const none = new Uint16Array(samples).fill(0x7fff)
  const grid = new Nav({ ...encodeGrid(none), scenes: [], nodes: '', degree: '', links: '', points: [] })
  const spots: Spot[] = []
  const owner = new Int32Array(samples).fill(-1)
  const ownerFar = new Float32Array(samples).fill(Infinity)
  const straight = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) =>
    grid.direct(ax, ay, az, bx, by, bz) && grid.direct(bx, by, bz, ax, ay, az)

  // Distance to the nearest wall or edge, in cells.
  const room = new Int16Array(samples).fill(-1)
  let ring: number[] = []
  for (let s = 0; s < samples; s++) if (open[s] !== 255) { room[s] = 0; ring.push(s) }
  while (ring.length) {
    const next: number[] = []
    for (const s of ring) for (let d = 0; d < 8; d++) {
      if (!(open[s] & 1 << d)) continue
      const n = nextTo(s, d, 0.75)
      if (n >= 0 && room[n] < 0) { room[n] = room[s] + 1; next.push(n) }
    }
    ring = next
  }

  const claim = (index: number, radius: number) => {
    const spot = spots[index], reach = Math.ceil(radius / cell)
    const cx = Math.round((spot.x - x0) / cell), cz = Math.round((spot.z - z0) / cell)
    for (let iz = Math.max(0, cz - reach); iz <= Math.min(nz - 1, cz + reach); iz++) for (let ix = Math.max(0, cx - reach); ix <= Math.min(nx - 1, cx + reach); ix++) {
      const c = iz * nx + ix, dx = x0 + ix * cell - spot.x, dz = z0 + iz * cell - spot.z
      const far = Math.sqrt(dx * dx + dz * dz)
      if (far > radius) continue
      for (let s = start[c]; s < start[c + 1]; s++) {
        const cost = far + Math.abs(heights[s] - spot.y) * 0.5
        if (cost >= ownerFar[s] || Math.abs(heights[s] - spot.y) > radius) continue
        if (far > 0.01 && !straight(spot.x, spot.y, spot.z, px(s), heights[s], pz(s))) continue
        owner[s] = index; ownerFar[s] = cost
      }
    }
  }
  const nodeAt = (s: number, name?: string) => {
    const index = spots.length
    for (const at of paired ? [s, twinSample[s]] : [s]) {
      spots.push({ x: px(at), y: heights[at], z: pz(at), base: STATIC, scenes: every, low: !!lowness[at], ...(at === s && { name }) })
      claim(spots.length - 1, Math.min(3.2, 1.7 + room[at] * cell * 0.35))
    }
    twin.push(...paired ? [index + 1, index] : [index])
    return index
  }
  const problems: string[] = [], notes: string[] = []
  const wanted: { name: string; node: number }[] = []
  const must = (name: string, x: number, y: number, z: number) => {
    const s = grid.near(x, y, z, 0.7, 2)
    if (s < 0) {
      // It may rest on a moving part.
      wanted.push({ name, node: -1 })
      return
    }
    const taken = spots.findIndex(p => p.base === STATIC && Math.abs(p.x - px(s)) < 0.01 && Math.abs(p.z - pz(s)) < 0.01 && Math.abs(p.y - heights[s]) < 0.01)
    wanted.push({ name, node: taken >= 0 ? taken : nodeAt(s, name) })
  }
  level.spawns.forEach((p, i) => must('spawn ' + i, ...p.at))
  level.items.forEach((p, i) => must('item ' + i + ' ' + p.kind, ...p.at))
  const order = Array.from({ length: samples }, (_, i) => i).sort((a, b) => room[b] - room[a] || a - b)
  // Tiny islands such as the tops of posts are not worth knowing.
  const island = new Int32Array(samples).fill(-1), islandSize: number[] = []
  for (let s = 0; s < samples; s++) {
    if (island[s] >= 0) continue
    const id = islandSize.length
    let size = 0
    const stack = [s]; island[s] = id
    while (stack.length) {
      const at = stack.pop()!
      size++
      for (let d = 0; d < 8; d++) if (open[at] & 1 << d) { const n = nextTo(at, d, 0.75); if (n >= 0 && island[n] < 0) { island[n] = id; stack.push(n) } }
    }
    islandSize.push(size)
  }
  for (const s of order) if (owner[s] < 0 && !(paired && twinSample[s] < 0) && islandSize[island[s]] >= 5) nodeAt(s)
  log(`${spots.length} nodes, ${since()}`)

  // Walking links. Where two regions touch but their nodes do not see each other, a node is added.
  let edges: Edge[][] = []
  const near = new Map<string, number[]>()
  const bin = (x: number, z: number) => Math.floor(x / 4) + ':' + Math.floor(z / 4)
  const around4 = (x: number, z: number, radius: number): number[] => {
    const list: number[] = [], r = Math.ceil(radius / 4), cx = Math.floor(x / 4), cz = Math.floor(z / 4)
    for (let i = cx - r; i <= cx + r; i++) for (let k = cz - r; k <= cz + r; k++) { const more = near.get(i + ':' + k); if (more) list.push(...more) }
    return list
  }
  const fileAll = () => { near.clear(); spots.forEach((p, i) => { const key = bin(p.x, p.z); const list = near.get(key); if (list) list.push(i); else near.set(key, [i]) }) }
  const walkTime = (a: Spot, b: Spot) => {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
    return Math.sqrt(dx * dx + dy * dy + dz * dz) / (a.low || b.low ? slide.crawl : move.run)
  }
  const link = () => {
    fileAll()
    edges = []
    spots.forEach((a, i) => {
      if (!firstOf(i)) { edges[i] = edges[twin[i]].map(otherEdge); return }
      const list: Edge[] = []
      const candidates = around4(a.x, a.z, 5.5).filter(k => k !== i && spots[k].base === STATIC && Math.abs(spots[k].x - a.x) + Math.abs(spots[k].z - a.z) < 8)
        .map(k => ({ k, time: walkTime(a, spots[k]) })).sort((p, q) => p.time - q.time || p.k - q.k)
      for (const { k, time } of candidates) {
        const b = spots[k]
        if (time * move.run > 6) continue
        // Two shorter links along the same way serve as well.
        if (list.some(e => e.time + walkTime(spots[e.to], b) < time * 1.03)) continue
        if (grid.direct(a.x, a.y, a.z, b.x, b.y, b.z)) list.push({ to: k, way: Way.walk, need: 0, risk: 0, full: 0, scenes: every, time, at: 0 })
      }
      edges[i] = list
    })
  }
  const hops = (from: number, to: number, limit: number): boolean => {
    let ringOf = [from]
    const seen = new Set(ringOf)
    for (let i = 0; i < limit; i++) {
      const next: number[] = []
      for (const n of ringOf) for (const e of edges[n]) { if (e.to === to) return true; if (!seen.has(e.to)) { seen.add(e.to); next.push(e.to) } }
      ringOf = next
    }
    return false
  }
  for (let round = 0; round < 6; round++) {
    link()
    const missing = new Map<string, number>()
    for (let s = 0; s < samples; s++) for (let d = 0; d < 8; d++) {
      if (!(open[s] & 1 << d) || owner[s] < 0) continue
      const n = nextTo(s, d, 0.75)
      if (n < 0 || owner[n] < 0 || owner[n] === owner[s]) continue
      const key = owner[s] + '>' + owner[n]
      if (!missing.has(key)) missing.set(key, s)
    }
    let added = 0
    for (const [key, s] of missing) {
      const [a, b] = key.split('>').map(Number)
      if (hops(a, b, 3)) continue
      if (spots.some(p => p.base === STATIC && Math.abs(p.x - px(s)) < 0.01 && Math.abs(p.z - pz(s)) < 0.01 && Math.abs(p.y - heights[s]) < 0.01)) continue
      nodeAt(s); added++
    }
    if (!added) break
  }
  const fixedNodes = spots.length
  log(`${fixedNodes} nodes and ${edges.reduce((sum, e) => sum + e.length, 0)} walks, ${since()}`)

  // Places on moving parts and on water.
  const local = (pose: Pose, x: number, y: number, z: number) => {
    const c = cos(pose.yaw), s = sin(pose.yaw), dx = x - pose.x, dz = z - pose.z
    return { x: c * dx - s * dz, y: y - pose.y, z: s * dx + c * dz }
  }
  const placed = (spot: Spot, scene: number) => {
    const { poses, water } = benches[scene].space.machine
    if (spot.base === STATIC) return spot
    if (spot.base >= WATER) return { x: spot.x, y: water[spot.base - WATER] + spot.y, z: spot.z }
    const pose = poses[spot.base - MOVER], c = cos(pose.yaw), s = sin(pose.yaw)
    return { x: pose.x + c * spot.x + s * spot.z, y: pose.y + spot.y, z: pose.z + c * spot.z - s * spot.x }
  }
  /** Adds a node on something that moves, and its twin. */
  const nodeOn = (spot: Spot) => {
    const index = spots.length
    spots.push(spot)
    if (!paired) { twin.push(index); return }
    let { x, z, base } = spot
    x = -x; z *= across
    if (base >= WATER) base = WATER + twins!.water[base - WATER]
    else {
      const m = base - MOVER, to = twins!.movers[m], a = twins!.angle[m], c = cos(a), s = sin(a)
      ;[x, z] = [c * x + s * z, c * z - s * x]
      base = MOVER + to
    }
    if (base === spot.base && Math.abs(x - spot.x) + Math.abs(z - spot.z) < 0.3) { twin.push(index); return }
    spots.push({ ...spot, x, z, base })
    twin.push(index + 1, index)
  }
  level.movers.forEach((mover, m) => {
    if (paired && twins!.movers[m] < m) return
    let ux = 0, uz = 0
    for (const s of mover.solids) { ux = Math.max(ux, Math.abs(s.min[0]), Math.abs(s.max[0])); uz = Math.max(uz, Math.abs(s.min[2]), Math.abs(s.max[2])) }
    const far = Math.sqrt(ux * ux + uz * uz)
    benches.forEach((bench, scene) => {
      const pose = bench.space.machine.poses[m]
      for (let x = pose.x - far; x <= pose.x + far; x += 0.8) for (let z = pose.z - far; z <= pose.z + far; z += 0.8) {
        bench.column(x, z, top, bottom, true, (y, on) => {
          if (on !== m) return
          const p = local(pose, x, y, z)
          if (spots.some(s => s.base === MOVER + m && Math.abs(s.x - p.x) < 1.4 && Math.abs(s.z - p.z) < 1.4 && Math.abs(s.y - p.y) < 0.3)) return
          nodeOn({ ...p, base: MOVER + m, scenes: 0, low: false })
        })
      }
      for (const s of spots) if (s.base === MOVER + m) { const p = placed(s, scene); if (bench.fits(p.x, p.y + 0.02, p.z, true)) s.scenes |= 1 << scene }
    })
  })
  level.water.forEach((box, w) => {
    if (paired && twins!.water[w] < w) return
    for (let x = box.min[0] + 0.8; x < box.max[0]; x += 2.4) for (let z = box.min[2] + 0.8; z < box.max[2]; z += 2.4) {
      const spot: Spot = { x, y: -1.05, z, base: WATER + w, scenes: 0, low: false }
      benches.forEach((bench, scene) => {
        const y = bench.space.machine.water[w] + spot.y
        if (!Number.isFinite(y) || y < box.min[1]) return
        if (bench.space.water(x, y, z) > y && bench.fits(x, y, z, true) && bench.fits(x, y + 0.5, z, true)) spot.scenes |= 1 << scene
      })
      if (spot.scenes) nodeOn(spot)
    }
  })
  const sameScenes = () => { if (paired) spots.forEach((s, i) => { if (!firstOf(i)) s.scenes = otherBits(spots[twin[i]].scenes) }) }
  sameScenes()
  for (let i = fixedNodes; i < spots.length; i++) edges.push([])
  if (spots.length > 0x7ffe) throw new Error('Too many nodes')
  for (const w of wanted) if (w.node < 0) {
    // Items and spawns on a moving part.
    const [kind, index] = w.name.split(' ')
    const at = kind === 'spawn' ? level.spawns[+index].at : level.items[+index].at
    let least = 2
    for (let i = fixedNodes; i < spots.length; i++) {
      const p = placed(spots[i], 0), far = Math.hypot(p.x - at[0], p.y - at[1], p.z - at[2])
      if (far < least) { least = far; w.node = i }
    }
    if (w.node < 0) problems.push(w.name + ' is not on standable ground')
  }
  if (spots.length > fixedNodes) log(`${spots.length - fixedNodes} nodes on moving parts and water, ${since()}`)

  // What the machine can change. Links there are tried in every scene.
  const zones: { min: number[]; max: number[] }[] = []
  level.water.forEach((box, w) => {
    const surfaces = benches.map(b => Math.max(box.min[1], b.space.machine.water[w])), low = Math.min(...surfaces), high = Math.max(...surfaces)
    if (high - low > 0.05) zones.push({ min: [box.min[0], low - 2, box.min[2]], max: [box.max[0], high, box.max[2]] })
  })
  level.movers.forEach((mover, m) => {
    const poses = benches.map(b => b.space.machine.poses[m])
    if (poses.every(p => Math.abs(p.x - poses[0].x) + Math.abs(p.y - poses[0].y) + Math.abs(p.z - poses[0].z) + Math.abs(p.yaw - poses[0].yaw) < 0.01)) return
    for (const pose of poses) {
      const c = cos(pose.yaw), s = sin(pose.yaw)
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
      for (const solid of mover.solids) for (const x of [solid.min[0], solid.max[0]]) for (const z of [solid.min[2], solid.max[2]]) {
        const wx = pose.x + c * x + s * z, wz = pose.z + c * z - s * x
        min[0] = Math.min(min[0], wx); max[0] = Math.max(max[0], wx); min[2] = Math.min(min[2], wz); max[2] = Math.max(max[2], wz)
        min[1] = Math.min(min[1], pose.y + solid.min[1]); max[1] = Math.max(max[1], pose.y + solid.max[1])
      }
      zones.push({ min, max })
    }
  })
  const changes = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => meets(zones, a, b)
  const still: typeof zones = []
  benches.slice(0, 1).forEach(bench => {
    level.movers.forEach((mover, m) => {
      const pose = bench.space.machine.poses[m]
      let far = 0, low = Infinity, high = -Infinity
      for (const solid of mover.solids) { for (const x of [solid.min[0], solid.max[0]]) for (const z of [solid.min[2], solid.max[2]]) far = Math.max(far, Math.hypot(x, z)); low = Math.min(low, solid.min[1]); high = Math.max(high, solid.max[1]) }
      still.push({ min: [pose.x - far, pose.y + low, pose.z - far], max: [pose.x + far, pose.y + high, pose.z + far] })
    })
    level.water.forEach((box, w) => { if (bench.space.machine.water[w] > box.min[1]) still.push({ min: [...box.min], max: [box.max[0], bench.space.machine.water[w], box.max[2]] }) })
  })
  const meets = (list: typeof zones, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => list.some(({ min, max }) =>
    Math.min(a.x, b.x) - 0.9 < max[0] && Math.max(a.x, b.x) + 0.9 > min[0] && Math.min(a.z, b.z) - 0.9 < max[2] && Math.max(a.z, b.z) + 0.9 > min[2] &&
    Math.min(a.y, b.y) - 1 < max[1] && Math.max(a.y, b.y) + 3 > min[1])
  const touched = (a: Spot, b: Spot) => meets(zones, a, b) || meets(still, a, b)

  const pilot = new Pilot(), drive = createDrive()
  const legOf = (way: number, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, at = 0, p?: [number, number, number]): Leg =>
    ({ way, ax: a.x, ay: a.y + 0.01, az: a.z, bx: b.x, by: b.y, bz: b.z, at, px: p?.[0] ?? 0, py: p?.[1] ?? 0, pz: p?.[2] ?? 0, energy: 0 })

  // A place deep under water does not count. The surface above it does. Nor does one inside a moving part.
  const drowned = (p: { x: number; y: number; z: number }, scene: number) => benches[scene].space.water(p.x, p.y, p.z) > p.y + 1.25
  if (level.water.length + level.movers.length) for (let i = 0; i < fixedNodes; i++) benches.forEach((bench, scene) => {
    const p = spots[i]
    if (drowned(p, scene) || !bench.fits(p.x, p.y + 0.02, p.z, !p.low)) p.scenes &= ~(1 << scene)
  })

  sameScenes()

  // Places where the machine pushes, such as vents.
  const gusty = spots.map(spot => {
    let any = 0
    benches.forEach((bench, scene) => {
      if (!bench.live.affect || !(spot.scenes & 1 << scene)) return
      const p = placed(spot, scene)
      for (const lift of [0, 1.2]) {
        const r = bench.place(p.x, p.y + lift, p.z)
        if (lift) r.grounded = false
        const vy = r.vy, vx = r.vx, vz = r.vz
        bench.live.affect(r, idle(0), scenes[scene].tick ?? 0)
        if (Math.abs(r.vy - vy) + Math.abs(r.vx - vx) + Math.abs(r.vz - vz) > 0.05) any |= 1 << scene
      }
    })
    return any
  })
  const windy = spots.map((a, i) => gusty[i] !== 0 || (gusty.some(Boolean) && spots.some((b, k) => gusty[k] && Math.abs(a.x - b.x) + Math.abs(a.z - b.z) < 4 && Math.abs(a.y - b.y) < 1.5)))

  /** Seconds for a walk, or -1. Nobody starts exactly on the spot, so it has to work from a little beside it as well. Below something low only the line itself counts. */
  const stroll = (i: number, k: number, scene: number): number => {
    const a = spots[i], b = spots[k], bench = benches[scene], low = a.low || b.low, leg: Try = { ...legOf(Way.walk, a, b), low, blown: (gusty[k] & 1 << scene) > 0 }
    const dx = b.x - a.x, dz = b.z - a.z, size = Math.sqrt(dx * dx + dz * dz) || 1
    const time = cross(bench, leg, drive, pilot, 0, 0)
    if (time < 0) return -1
    for (const side of low ? [] : [-0.3, 0.3]) {
      const x = -dz / size * side, z = dx / size * side
      if (beside(bench, a.x, a.y, a.z, x, z) && cross(bench, leg, drive, pilot, 0, 0, x, z) < 0) return -1
    }
    return time
  }
  /** Whether one can stand a little beside a place. */
  function beside(bench: Bench, ax: number, ay: number, az: number, x: number, z: number): boolean {
    const s = grid.sample(ax + x, ay, az + z)
    return s >= 0 && Math.abs(heights[s] - ay) <= 0.3 && bench.fits(ax + x, ay + 0.02, az + z, true)
  }
  let shaky = 0

  // Every walk is tried, and in every scene where a moving part or water can block it. A part that stands still blocks as well.
  const solidParts = level.movers.length + level.water.length > 0
  for (let i = 0; i < fixedNodes; i++) edges[i] = !firstOf(i) ? edges[twin[i]].map(otherEdge) : edges[i].filter(e => {
    const a = spots[i], b = spots[e.to]
    if (!solidParts || !touched(a, b)) {
      if (stroll(i, e.to, 0) >= 0) return true
      shaky++
      return false
    }
    e.scenes = 0
    let time = 0, count = 0
    benches.forEach((bench, scene) => {
      if (!(a.scenes & b.scenes & 1 << scene) || !bench.fits(a.x, a.y + 0.02, a.z, !a.low)) return
      const t = stroll(i, e.to, scene)
      if (t >= 0) { e.scenes |= 1 << scene; time += t; count++ }
    })
    if (count) e.time = Math.max(e.time, time / count)
    return e.scenes > 0
  })

  log(`${shaky} walks do not hold, ${since()}`)

  // Falls, jumps, kicks, rams and slugs.
  const flight = (vy: number, dy: number) => { const over = vy * vy - 2 * move.gravity * dy; return over < 0 ? -1 : (vy + Math.sqrt(over)) / move.gravity }
  /** Seconds to walk from one node to everything near it. */
  const cost = new Float32Array(spots.length)
  const reachable = (from: number, limit: number, scene: number): number[] => {
    const touched: number[] = [from]
    cost[from] = 0
    const queue = [from]
    while (queue.length) {
      let best = 0
      for (let i = 1; i < queue.length; i++) if (cost[queue[i]] < cost[queue[best]]) best = i
      const n = queue.splice(best, 1)[0]
      for (const e of edges[n]) {
        if (scene >= 0 && !(e.scenes & 1 << scene)) continue
        const t = cost[n] + e.time + (e.way === Way.walk ? 0 : 0.1)
        if (t >= limit || t >= cost[e.to]) continue
        if (cost[e.to] === Infinity) touched.push(e.to)
        cost[e.to] = t
        if (!queue.includes(e.to)) queue.push(e.to)
      }
    }
    return touched
  }
  cost.fill(Infinity)

  /** Tries one way in one scene from several starts. `fixed` when A does not move and is no water. */
  const attempt = (bench: Bench, leg: Leg, fixed: boolean, slowest: number, again = false): { time: number; need: number; risk: number; full: number } | null => {
    const dx = leg.bx - leg.ax, dz = leg.bz - leg.az, size = Math.hypot(dx, dz) || 1
    const ux = dx / size, uz = dz / size
    const running = cross(bench, leg, drive, pilot, ux * move.run, uz * move.run)
    if (running < 0) return null
    let rest = cross(bench, leg, drive, pilot, 0, 0)
    let risk = 0
    // Whoever jumped a moment ago has less to jump with. Whether that is enough here as well.
    const tired = (along: number, across = 0, aside = 0) => cross(bench, leg, drive, pilot, ux * along - uz * across, uz * along + ux * across, -uz * aside, ux * aside, SOME) >= 0
    const done = (more = true) => ({ time: rest >= 0 ? rest : running, need: rest >= 0 ? 0 : 1, risk, full: leg.way < Way.jump || leg.way === Way.tether || (more && tired(move.run) && (rest < 0 || tired(0))) ? 0 : 1 })
    if (again) return done()
    if (fixed && leg.way >= Way.jump && leg.way !== Way.kick) {
      // Nobody stands exactly on the spot.
      for (const side of [-0.3, 0.3]) if (rest >= 0 && beside(bench, leg.ax, leg.ay, leg.az, -uz * side, ux * side) && cross(bench, leg, drive, pilot, 0, 0, -uz * side, ux * side) < 0) rest = -1
      // Needs speed, so it needs room for a run-up.
      if (rest < 0 && !RUN_UP.some(back => grid.direct(leg.ax, leg.ay, leg.az, leg.ax - ux * back, leg.ay, leg.az - uz * back))) return null
    }
    if ((rest >= 0 ? rest : running) > slowest) return null
    // Starts as they happen: too slow, a little across, a little beside.
    let some = true
    for (const [fast, slow, across, side] of STARTS) {
      const along = rest >= 0 ? slow : fast, aside = !fixed || beside(bench, leg.ax, leg.ay, leg.az, -uz * side, ux * side) ? side : 0
      if (cross(bench, leg, drive, pilot, ux * along - uz * across, uz * along + ux * across, -uz * aside, ux * aside) < 0) { if (++risk > 2) return null }
      else some &&= leg.way >= Way.jump && tired(along, across, aside)
    }
    return done(some)
  }

  /** A quick look along the flight. Most hopeless jumps end here instead of in a full try. */
  const clear = (bench: Bench, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, at: number, vy: number, boost = 0): boolean => {
    const dx = b.x - a.x, dz = b.z - a.z, far = Math.hypot(dx, dz) || 1
    const ux = dx / far, uz = dz / far, speed = move.run * 1.04 + boost
    let d = Math.min(at, far), y = a.y, v = vy
    for (let i = 0; i < 40; i++) {
      const nd = Math.min(far, d + speed * 0.08), ny = y + v * 0.08 - move.gravity * 0.0032
      v -= move.gravity * 0.08
      if (v < 0 && ny < b.y - move.ledge && nd < far - 0.9) return false
      const t = bench.space.sweep(probe, a.x + ux * d, y + 1.2, a.z + uz * d, a.x + ux * nd, ny + 1.2, a.z + uz * nd, 0.3, 0.5, 0.3, Blocks.runners)
      if (t.t < 1 && !t.inside) return far - (d + (nd - d) * t.t) < 1.2
      d = nd; y = ny
      if (v < 0 && y <= b.y + 0.3 && d >= far - 0.9) return true
      if (v < 0 && y < b.y - 1) return false
    }
    return true
  }

  const added: Edge[][] = spots.map(() => [])
  const explore = (ways: number[], part: number, parts: number): Found => {
    const mine = spots.map((_, i) => i).filter(firstOf)
    for (let turnOf = part; turnOf < mine.length; turnOf += parts) {
      const i = mine[turnOf], spot = spots[i]
      if (spot.low) continue
      const moving = spot.base !== STATIC
      const wide = windy[i]
      const range = wide ? 16 : 15
      const perScene = moving || wide || zones.length > 0
      for (let scene = 0; scene < (perScene ? scenes.length : 1); scene++) {
        if (!(spot.scenes & 1 << scene)) continue
        const bench = benches[scene]
        const a = placed(spot, scene)
        if (perScene && !bench.fits(a.x, a.y + 0.02, a.z, true)) continue
        const seen = reachable(i, 3.5, perScene ? scene : -1)
        const swims = spot.base >= WATER
        const order = around4Dynamic(a, range, scene).map(k => { const p = placed(spots[k], scene); return { k, far: Math.hypot(p.x - a.x, p.z - a.z) + Math.abs(p.y - a.y) * 0.5 } })
          .filter(c => c.far <= range + 6).sort((p, q) => p.far - q.far || p.k - q.k)
        for (const { k } of order) {
          const other = spots[k]
          if (k === i || other.low || !(other.scenes & 1 << scene)) continue
          const b = placed(other, scene)
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, far = Math.hypot(dx, dz)
          if (far > range || far < 0.4) continue
          const dynamic = perScene && (moving || other.base !== STATIC || wide || changes(a, b))
          // Fixed surroundings need one try, not one per scene.
          if (!dynamic && scene > 0) continue
          const already = added[i].find(e => e.to === k)
          if (already && dynamic) {
            if (already.scenes & 1 << scene) continue
            const again = attempt(bench, legOf(already.way, a, b, already.at, already.point), !moving, Infinity, true)
            if (again) { already.scenes |= 1 << scene; already.time = Math.max(already.time, again.time); already.need = Math.max(already.need, again.need); already.full = Math.max(already.full, again.full) }
            if (again) continue
          }
          const straightTime = far / move.run
          const known = cost[k]
          const water = swims || other.base >= WATER
          let made: Edge | null = null
          const keep = (way: number, at: number, extra: number, p?: [number, number, number]) => {
            if (made && way !== made.way) return
            const got = attempt(bench, legOf(way, a, b, at, p), !moving, known * 0.72 - 0.25 - extra)
            if (!got || (made && got.time + got.risk * 0.2 >= made.time + made.risk * 0.2)) return
            made = { to: k, way, need: got.need, risk: got.risk, full: got.full, scenes: dynamic ? 1 << scene : every, time: got.time, at, point: p }
          }
          if (straightTime > known * 0.72 - 0.25) continue
          for (const way of ways) {
            if (made) break
            if (way === Way.walk) { if ((moving || other.base !== STATIC) && Math.abs(dy) < 1.4 && far < (water ? 6 : 4)) keep(way, 0, 0); continue }
            // Where the walk towards B ends.
            const reach = spot.base === STATIC ? grid.walk(a.x, a.y, a.z, b.x, b.z) : null
            const edge = reach ? reach.whole ? far : reach.far : Math.min(far, 1.5)
            const endedBy = reach?.end ?? 'drop'
            if (edge > 3.4 && !wide) continue
            if (way === Way.fall) {
              if (dy > 0.1 && !wide) continue
              if (wide ? far > 14 : (far - edge - 1.2) > move.run * flight(0, Math.min(0, dy)) + 0.4 || !clear(bench, a, b, edge, 0)) continue
              keep(way, 0, 0)
              continue
            }
            if (swims) continue
            if (way === Way.jump) {
              if (wide ? dy > 12 : dy > TOP + move.ledge) continue
              const t = flight(move.jump, Math.min(dy, TOP))
              if (!wide && far - edge - 1.2 > move.run * 1.05 * t) continue
              // An obstacle needs a start from further back than a gap.
              for (const back of endedBy === 'drop' ? [0.2, 0.7] : [0.5, 1.1, 1.9]) {
                const at = Math.max(0, edge - back)
                if ((!made || at !== (made as Edge).at) && (wide || clear(bench, a, b, at, move.jump))) keep(way, at, 0.1)
                if (back > 0 && at === 0) break
              }
              continue
            }
            if (way === Way.kick) {
              if (dy > TOP + KICKED + move.ledge || dy < -2 || far > 10) continue
              const ux = dx / far, uz = dz / far
              for (const f of [0.35, 0.65, 0.95]) for (const side of [1, -1]) {
                const sx = a.x + dx * f, sz = a.z + dz * f, wx = -uz * side, wz = ux * side
                const t = bench.space.sweep(probe, sx, Math.max(a.y, b.y) + 0.6, sz, sx + wx * 2.6, Math.max(a.y, b.y) + 0.6, sz + wz * 2.6, 0.3, 0.3, 0.3, Blocks.runners)
                if (t.t === 1 || t.inside || Math.abs(t.ny) > 0.3) continue
                const at = 2.6 * t.t + 0.3
                keep(way, Math.max(0, edge - 0.4), 0.3, [sx + wx * at, a.y, sz + wz * at])
              }
              continue
            }
            const lift = TOP + move.ledge + (way === Way.ram ? RAMMED : SLUGGED)
            if (dy > lift || (dy < TOP && far - edge < 6.5)) continue
            // A slug costs health, so it is for places that nothing else reaches quickly.
            if (way === Way.slug && (known < 3 || (dy < TOP + 2 && far - edge < 10))) continue
            const t = flight(Math.sqrt(2 * move.gravity * lift), dy)
            if (t < 0 || far - edge - 1.2 > move.run * t * 1.05) continue
            for (const back of endedBy === 'drop' ? [0.3] : [1.2, 2.4]) {
              const at = Math.max(0, edge - back)
              if (clear(bench, a, b, at, Math.sqrt(2 * move.gravity * lift))) keep(way, at, way === Way.ram ? 0.5 : 1.2)
            }
          }
          if (!made) continue
          added[i].push(made)
          // Everything around the landing is now near as well.
          const landing = made as Edge
          if (landing.time < cost[k]) { if (cost[k] === Infinity) seen.push(k); cost[k] = landing.time }
          for (const e of edges[k]) if (e.way === Way.walk && landing.time + e.time < cost[e.to]) {
            if (cost[e.to] === Infinity) seen.push(e.to)
            cost[e.to] = landing.time + e.time
          }
        }
        for (const n of seen) cost[n] = Infinity
      }
    }
    const found = added.flatMap((list, i) => list.map((e): [number, Edge] => [i, e]))
    for (const list of added) list.length = 0
    return found
  }
  const around4Dynamic = (a: { x: number; z: number }, radius: number, scene: number): number[] => {
    const list = around4(a.x, a.z, radius).filter(k => spots[k].base === STATIC)
    for (let k = fixedNodes; k < spots.length; k++) { const p = placed(spots[k], scene); if (Math.abs(p.x - a.x) < radius && Math.abs(p.z - a.z) < radius) list.push(k) }
    return list
  }
  /** Whether links that hold in at least these scenes already lead from A to B within a time. */
  const near2 = new Float32Array(spots.length).fill(Infinity)
  const leads = (from: number, to: number, limit: number, scenes: number): boolean => {
    const touched = [from], queue = [from]
    near2[from] = 0
    let found = false
    while (queue.length && !found) {
      let best = 0
      for (let i = 1; i < queue.length; i++) if (near2[queue[i]] < near2[queue[best]]) best = i
      const n = queue[best]
      queue[best] = queue[queue.length - 1]; queue.pop()
      if (n === to) { found = true; break }
      for (const e of edges[n]) {
        if ((e.scenes & scenes) !== scenes) continue
        const t = near2[n] + e.time + (e.way === Way.walk ? 0 : 0.15 + e.risk * 0.3 + (e.way >= Way.ram ? 0.8 : 0))
        if (t > limit || t >= near2[e.to]) continue
        if (near2[e.to] === Infinity) { touched.push(e.to); queue.push(e.to) }
        else if (!queue.includes(e.to)) queue.push(e.to)
        near2[e.to] = t
      }
    }
    for (const n of touched) near2[n] = Infinity
    return found
  }
  /** Takes links from the quickest on, and leaves out those that a chain of others nearly matches. */
  const merge = (slack: number) => {
    const all = added.flatMap((list, from) => firstOf(from) ? list.map(e => ({ from, e })) : [])
      .sort((a, b) => a.e.time + a.e.risk * 0.3 - b.e.time - b.e.risk * 0.3 || a.from - b.from || a.e.to - b.e.to)
    for (const { from, e } of all) if (!leads(from, e.to, e.time * 1.2 + slack, e.scenes & spots[from].scenes & spots[e.to].scenes)) {
      edges[from].push(e)
      if (twin[from] !== from) edges[twin[from]].push(otherEdge(e))
    }
    for (const list of added) list.length = 0
  }
  fileAll()
  const plan: { name: string; ways: number[]; slack: number }[] = [
    { name: 'Falls and jumps', ways: [Way.walk, Way.fall, Way.jump], slack: 0.25 },
    { name: 'Wall kicks', ways: [Way.kick], slack: 0.3 },
    { name: 'Ram jumps', ways: [Way.ram], slack: 0.4 },
    { name: 'Slug jumps', ways: [Way.slug], slack: 0.5 },
  ]
  return {
    stats,
    stages: plan.map(p => p.name),
    explore: (stage, part, parts) => explore(plan[stage].ways, part, parts),
    merge(stage, found) {
      for (const [i, edge] of [...found].sort((a, b) => a[0] - b[0])) added[i].push(edge)
      merge(plan[stage].slack)
      log(`${plan[stage].name}, ${since()}`)
    },
    finish,
  }

  function finish(): { data: NavData; report: NavReport } {
  // Only what can be reached from a spawn without special tools stays.
  const keep = new Uint8Array(spots.length)
  const flood = (from: number[], scene: number, strict: boolean): Uint8Array => {
    const seen = new Uint8Array(spots.length), stack = [...from]
    for (const n of from) seen[n] = 1
    while (stack.length) for (const e of edges[stack.pop()!]) {
      if (seen[e.to] || (scene >= 0 && !(e.scenes & 1 << scene)) || (strict && e.way >= Way.slug)) continue
      seen[e.to] = 1; stack.push(e.to)
    }
    return seen
  }
  const into: { from: number; e: Edge }[][] = spots.map(() => [])
  edges.forEach((list, from) => { for (const e of list) into[e.to].push({ from, e }) })
  const spawns = wanted.filter(w => w.name.startsWith('spawn') && w.node >= 0).map(w => w.node)
  flood(spawns, -1, false).forEach((v, i) => { keep[i] = v })
  // Beginners take no risks. Tell what stays out of their reach.
  const plain = new Uint8Array(spots.length), steps = [...spawns]
  for (const n of spawns) plain[n] = 1
  while (steps.length) for (const e of edges[steps.pop()!]) if (!plain[e.to] && e.risk < 2 && e.need < 2 && e.way < Way.kick) { plain[e.to] = 1; steps.push(e.to) }
  const hard = wanted.filter(w => w.node >= 0 && keep[w.node] && !plain[w.node]).map(w => w.name)
  if (hard.length) notes.push(`Out of reach without risk: ${hard.join(', ')}`)
  scenes.forEach((_, scene) => {
    // Everywhere a bot can come, it must be able to leave for everything that matters.
    const from = flood(spawns, scene, true)
    const targets = benches[scene].live.targets.map(t => ({ name: 'target ' + t.id, node: nearTarget(t, scene) }))
    const home = spawns.find(n => from[n])
    if (home === undefined) { problems.push(`No spawn can be used, scene ${scene}`); return }
    const back = new Uint8Array(spots.length), stack = [home]
    back[home] = 1
    while (stack.length) for (const { from: n, e } of into[stack.pop()!]) if (!back[n] && e.scenes & 1 << scene && e.way < Way.slug) { back[n] = 1; stack.push(n) }
    for (const { name, node } of [...wanted, ...targets]) {
      if (node < 0) { if (name.startsWith('target')) problems.push(`${name} cannot be rammed from any place, scene ${scene}`); continue }
      if (!(spots[node].scenes & 1 << scene)) { notes.push(`${name} is under water or inside a moving part, scene ${scene}`); continue }
      if (!from[node]) problems.push(`${name} cannot be reached from the spawns, scene ${scene}`)
      else if (!back[node]) problems.push(`${name} has no way out, scene ${scene}`)
    }
    // A ledge that one can only leave over the edge costs a life. A pit without a way out is worse.
    const lost = spots.map((_, i) => i).filter(i => from[i] && !back[i]), brink = lost.filter(i => overEdge(placed(spots[i], scene), scene))
    const doomed = new Uint8Array(spots.length), queue = [...brink]
    for (const i of brink) doomed[i] = 1
    while (queue.length) for (const { from: n, e } of into[queue.pop()!]) if (!doomed[n] && e.scenes & 1 << scene) { doomed[n] = 1; queue.push(n) }
    for (const [list, traps, text] of [[problems, lost.filter(i => !doomed[i]), 'have no way out'], [notes, lost.filter(i => doomed[i]), 'can only be left by a deadly fall']] as const)
      if (traps.length) list.push(`${traps.length} places ${text}, scene ${scene}: ` + traps.slice(0, 6).map(i => { const p = placed(spots[i], scene); return `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}${spots[i].base ? spots[i].base >= WATER ? ' water' : ' mover' : ''})` }).join(' '))
  })
  /** Whether one can step off here into nothing. */
  function overEdge(p: { x: number; y: number; z: number }, scene: number): boolean {
    const { space } = benches[scene], hit = createTrace()
    for (let i = 0; i < 16; i++) for (const far of [1.5, 3]) {
      const x = p.x + Math.cos(i * Math.PI / 8) * far, z = p.z + Math.sin(i * Math.PI / 8) * far
      if (grid.sample(x, p.y, z) < 0 && space.sweep(hit, p.x, p.y + 1.5, p.z, x, p.y + 1.5, z, 0.4, 0.9, 0.4, Blocks.runners).t === 1 &&
        space.sweep(hit, x, p.y + 1.5, z, x, level.floor, z, 0.4, 0.9, 0.4, Blocks.runners).t === 1) return true
    }
    return false
  }
  function nearTarget(t: { x: number; y: number; z: number; radius: number }, scene: number): number {
    let best = -1, least = ram.grip + t.radius - 0.3
    spots.forEach((s, i) => {
      if (!(s.scenes & 1 << scene)) return
      const p = placed(s, scene), far = Math.hypot(p.x - t.x, p.y + body.eye - t.y, p.z - t.z)
      // The Ram works through the housing of a target, but not through a wall in front of it.
      const near = Math.min(1, (t.radius + 0.6) / far)
      if (far < least && benches[scene].space.sees(p.x, p.y + body.eye, p.z, t.x + (p.x - t.x) * near, t.y + (p.y + body.eye - t.y) * near, t.z + (p.z - t.z) * near)) { least = far; best = i }
    })
    return best
  }

  // Write it down.
  const index = new Int32Array(spots.length).fill(-1)
  let size = 0
  spots.forEach((_, i) => { if (keep[i]) index[i] = size++ })
  const nodes = new DataView(new ArrayBuffer(size * NODE_BYTES))
  const degree = new Uint8Array(size)
  const list: Edge[] = [], points: number[] = []
  const links: Record<string, number> = {}
  spots.forEach((p, i) => {
    if (!keep[i]) return
    const o = index[i] * NODE_BYTES
    nodes.setInt16(o, Math.round(p.x * 64), true); nodes.setInt16(o + 2, Math.round(p.y * 64), true); nodes.setInt16(o + 4, Math.round(p.z * 64), true)
    nodes.setUint8(o + 6, p.base); nodes.setUint8(o + 7, p.scenes)
    const mine = edges[i].filter(e => keep[e.to]).slice(0, 255)
    degree[index[i]] = mine.length
    for (const e of mine) {
      list.push(e)
      const name = ['walk', 'fall', 'jump', 'kick', 'ram', 'slug', 'tether'][e.way]
      links[name] = (links[name] ?? 0) + 1
      if (e.way === Way.kick || e.way === Way.tether) points.push(...e.point!.map(v => Math.round(v * 100) / 100))
    }
  })
  const out = new DataView(new ArrayBuffer(list.length * LINK_BYTES))
  list.forEach((e, i) => {
    const o = i * LINK_BYTES
    out.setUint16(o, index[e.to], true)
    out.setUint8(o + 2, e.way | e.need << 3 | e.risk << 5 | e.full << 7)
    out.setUint8(o + 3, e.scenes)
    out.setUint16(o + 4, Math.min(65535, Math.round(e.time * 1000)), true)
    out.setUint16(o + 6, Math.round(e.at * 1000), true)
  })
  const gusts: number[] = []
  if (gusty.some(Boolean)) for (let s = 0; s < samples; s++) if (benches.some((bench, scene) => {
    const r = bench.place(px(s), heights[s], pz(s)), vy = r.vy
    bench.live.affect?.(r, idle(0), scenes[scene].tick ?? 0)
    return r.vy > vy + 0.05
  })) gusts.push(s)
  const owners = new Uint16Array(samples)
  for (let s = 0; s < samples; s++) owners[s] = (owner[s] >= 0 && keep[owner[s]] ? index[owner[s]] : 0x7fff) | lowness[s] << 15
  const data: NavData = {
    ...encodeGrid(owners),
    scenes: benches.map(b => ({
      poses: b.space.machine.poses.map(p => ({ ...p })),
      water: b.space.machine.water.map(h => Number.isFinite(h) ? h : -9999),
    })),
    nodes: pack(new Uint8Array(nodes.buffer)), degree: pack(degree), links: pack(new Uint8Array(out.buffer)), points,
    ...(gusts.length > 0 && { gusts }),
  }
  const seconds = (performance.now() - began) / 1000
  log(`${size} nodes, ${list.length} links kept, ${since()}`)
  return { data, report: { samples, nodes: size, links, problems, notes, seconds } }
  }
}
