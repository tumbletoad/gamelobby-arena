import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { Nav } from '../../src/bots/nav.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Button, type Runner } from '../../src/sim/types.ts'
import { Course, Player, hands, speedOf } from './hand.ts'
import { loadMap, readNav } from './maps.ts'
import { seen } from './runner.ts'

// Runs straight ahead from everywhere in every direction, and tells where the ground does not let one pass
// although nothing is in the way, where speed gets lost, and where somebody hangs in the air.
//
//   node tools/play/snags.ts --map sluice --runs 60000 [--trace]

/** Keeps one direction, as people do who look at something else. */
class Ahead extends Player {
  yaw = 0
  /** Steps at which the jump button goes down and up again. */
  from = 1e9; until = 1e9
  think(_: Runner, t: number) { const { want } = this; want.yaw = this.yaw; want.forward = 1; want.buttons = t >= this.from && t < this.until ? Button.jump : 0 }
}

type Kind = 'stops' | 'slows' | 'hangs' | 'landing'
interface Snag { kind: Kind; x: number; y: number; z: number; yaw: number; before: number; after: number; /** How the run began, to repeat it. */ run: Run }
interface Run { x: number; y: number; z: number; yaw: number; from: number; until: number }

async function hunt(id: string, runs: number, seed: number): Promise<{ snags: Snag[]; metres: number }> {
  const map = await loadMap(id), nav = new Nav(readNav(id)!), course = new Course(map), { space } = course.world
  course.world.rules.affect = undefined
  nav.follow(space)
  const random = createRandom(seed), player = new Ahead(), snags: Snag[] = []
  let metres = 0
  for (let i = 0; i < runs; i++) {
    const s = Math.floor(random() * nav.height.length)
    if (nav.owner[s] >= nav.size || nav.low[s]) continue
    const column = nav.columnOf(s), { data } = nav
    const x = data.x + (column % data.nx) * data.cell + (random() - 0.5) * 0.4, z = data.z + Math.floor(column / data.nx) * data.cell + (random() - 0.5) * 0.4, y = nav.height[s]
    // Headings that run along walls and grids matter as much as the others.
    const turn = random() < 0.4 ? Math.floor(random() * 8) * Math.PI / 4 + (random() - 0.5) * 0.12 : random() * Math.PI * 2
    const ux = -Math.sin(turn), uz = -Math.cos(turn), mode = random()
    player.yaw = turn; player.from = mode < 0.5 ? 1e9 : Math.floor(random() * 60); player.until = mode < 0.75 ? player.from + 5 : 1e9
    let last = 0, slowFor = 0, still = 0, done = false, fell = 0, airX = 0, feet = 0
    const start = { x, y: y + 0.02, z, yaw: turn * 180 / Math.PI, speed: 8 }
    course.run(player, hands.exact, 1, start, () => done, 1.6, (r, events, t) => {
      const v = speedOf(r), ahead = r.vx * ux + r.vz * uz
      metres += v / 120
      if (r.water || r.ride >= 0) { done = true; return }
      const note = (kind: Kind, before: number) => { snags.push({ kind, x: r.x, y: r.y, z: r.z, yaw: turn, before, after: ahead, run: { x, y: start.y, z, yaw: turn, from: player.from, until: player.until } }); done = true }
      // Free on the grid of the navigation for another metre and more, seen from a little behind and beside.
      const free = () => [0, 0.2, -0.2].every(side => {
        const bx = r.x - ux * 0.3 + uz * side, bz = r.z - uz * 0.3 - ux * side
        return nav.walk(bx, r.y, bz, bx + ux * 1.9, bz + uz * 1.9).far > 1.7 && seen(space, bx, r.y, bz, bx + ux * 1.9, bz + uz * 1.9).t > 0.95
      })
      if (!r.grounded) {
        // Who holds the jump key under a low ceiling stands, although the feet leave the floor in every step.
        still = Math.abs(r.vy) < 0.3 && !events.some(e => e.type === 'jump') ? still + 1 : 0
        if (still > 40) note('hangs', 0)
        fell = r.vy; airX = ahead; feet = 0
      } else {
        still = 0; feet++
        if (fell < -2 && events.some(e => e.type === 'land') && airX > 6 && ahead < airX * 0.8 && free()) note('landing', airX)
        fell = 0
        if (t > 20 && ahead < 1) { if (++slowFor > 12 && !done && free()) note('stops', last) } else {
          slowFor = 0
          if (feet > 8 && last > 7 && ahead < 5.5 && !done && free()) note('slows', last)
        }
        last = feet > 8 ? Math.max(ahead, last * 0.97) : 0
      }
    })
  }
  return { snags, metres }
}

/** The steps around a snag, one line each. */
async function again(id: string, snag: Snag): Promise<string[]> {
  const course = new Course(await loadMap(id)), player = new Ahead(), { run } = snag, lines: string[] = []
  course.world.rules.affect = undefined
  Object.assign(player, { yaw: run.yaw, from: run.from, until: run.until })
  let at = -1
  course.run(player, hands.exact, 1, { ...run, yaw: run.yaw * 180 / Math.PI, speed: 8 }, () => at >= 0 && lines.length > at + 5, 1.7, (r, events) => {
    lines.push(`${r.x.toFixed(3)}, ${r.y.toFixed(3)}, ${r.z.toFixed(3)} moves ${r.vx.toFixed(2)}, ${r.vy.toFixed(2)}, ${r.vz.toFixed(2)} ${r.grounded ? 'on the floor' : 'in the air'} ${events.map(e => e.type).join(' ')}`)
    if (at < 0 && Math.hypot(r.x - snag.x, r.z - snag.z) < 0.02 && Math.abs(r.y - snag.y) < 0.02) at = lines.length
  })
  return lines.slice(Math.max(0, at - 5), at + 3)
}

if (!isMainThread && (workerData as { snags?: boolean } | null)?.snags) {
  const { id, runs, seed } = workerData as { id: string; runs: number; seed: number }
  parentPort!.postMessage(await hunt(id, runs, seed))
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { map: { type: 'string' }, runs: { type: 'string', default: '30000' }, seed: { type: 'string', default: '1' }, threads: { type: 'string', default: '6' }, top: { type: 'string', default: '12' }, trace: { type: 'boolean', default: false } } })
  if (!values.map) { console.log('node tools/play/snags.ts --map <id>[,<id>] [--runs 30000] [--seed 1] [--threads 6]'); process.exit(2) }
  const threads = Number(values.threads)
  for (const id of values.map.split(',')) {
    const parts = await Promise.all(Array.from({ length: threads }, (_, i) => new Promise<{ snags: Snag[]; metres: number }>((done, fail) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { snags: true, id, runs: Math.ceil(Number(values.runs) / threads), seed: Number(values.seed) * 1000 + i } })
      w.on('message', done); w.on('error', fail)
    })))
    const all = parts.flatMap(p => p.snags), km = parts.reduce((sum, p) => sum + p.metres, 0) / 1000, { level } = await loadMap(id)
    console.log(`\n${id}: ${km.toFixed(0)} km run straight ahead`)
    for (const kind of ['hangs', 'stops', 'slows', 'landing'] as const) {
      const mine = all.filter(s => s.kind === kind), groups: Snag[][] = []
      for (const s of mine) { const g = groups.find(g => Math.hypot(g[0].x - s.x, (g[0].y - s.y) * 2, g[0].z - s.z) < 1); if (g) g.push(s); else groups.push([s]) }
      console.log(`  ${{ hangs: 'hangs in the air', stops: 'stops with a free way', slows: 'loses speed on a free way', landing: 'loses speed at a landing' }[kind]}: ${mine.length}, ${(mine.length / km).toFixed(2)} per km, at ${groups.length} places`)
      for (const g of groups.sort((a, b) => b.length - a.length).slice(0, Number(values.top))) {
        const s = g[0], near = level.solids.filter(o => s.x > o.min[0] - 0.55 && s.x < o.max[0] + 0.55 && s.z > o.min[2] - 0.55 && s.z < o.max[2] + 0.55 && s.y + 1.8 > o.min[1] && s.y < o.max[1] + 0.05 && o.max[1] > s.y + 0.02).map(o => (o as { name?: string }).name ?? '?')
        console.log(`    ${String(g.length).padStart(4)} at ${[s.x, s.y, s.z].map(v => v.toFixed(2)).join(', ')} heading ${(s.yaw * 180 / Math.PI).toFixed(0)}°, ${s.before.toFixed(1)} to ${s.after.toFixed(1)} m/s, beside ${[...new Set(near)].slice(0, 4).join(', ') || 'nothing'}`)
        if (values.trace) for (const line of await again(id, s)) console.log('           ' + line)
      }
    }
  }
}
