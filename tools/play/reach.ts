import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { Bench } from '../../src/bots/build.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { move, slide } from '../../src/sim/tuning.ts'
import { Button } from '../../src/sim/types.ts'
import { loadMap, optionsFor } from './maps.ts'

// Where a runner can come on a map, with the real movement: from every place that was reached it runs, slides, jumps and kicks
// in all directions, until nothing new turns up.
//
//   node tools/play/reach.ts --map sluice --out now.json
//   node tools/play/reach.ts --map sluice --out now.json --against before.json   tells the places that are new, and how one gets there
//   --from 1.8       one jump also begins this many metres above a place, as from the head of a friend
//   --ram            with the Ram
//   --scene 2        another state of the machine

/** One way to leave a place: speed at the start, steps until the key ahead comes up, and what the hand does on the way. */
interface Leave { name: string; speed: number; ahead: number; jump?: boolean; low?: boolean; kick?: boolean; ram?: boolean }
const RUN = move.run, SLIDE = move.run + slide.push, LONG = 999
const moves: Leave[] = [
  { name: 'run', speed: RUN, ahead: LONG },
  { name: 'jump', speed: RUN, ahead: LONG, jump: true }, { name: 'jump', speed: RUN, ahead: 50, jump: true }, { name: 'jump', speed: 0, ahead: LONG, jump: true },
  { name: 'jump, low', speed: RUN, ahead: LONG, jump: true, low: true }, { name: 'jump, low', speed: 0, ahead: LONG, jump: true, low: true },
  { name: 'slide jump', speed: SLIDE, ahead: LONG, jump: true },
  { name: 'kick', speed: RUN, ahead: LONG, jump: true, kick: true },
]
const rams: Leave[] = [{ name: 'Ram', speed: RUN, ahead: LONG, jump: true, ram: true, low: true }, { name: 'Ram', speed: 0, ahead: LONG, jump: true, ram: true, low: true }]
const WAYS = 16, STEPS = 420

interface Place { x: number; y: number; z: number; /** How one came here, and from where. */ by: string; from: [number, number, number] | null }
interface Ask { places: Place[]; high: number }
const key = (x: number, y: number, z: number) => `${Math.floor(x)},${Math.round(y * 2)},${Math.floor(z)}`

/** Every place that one move from here comes to rest on. `high`: how far over the place it begins. */
async function worker({ id, scene, ram }: { id: string; scene: number; ram: boolean }) {
  const map = await loadMap(id), bench = new Bench(map, (await optionsFor(id)).scenes?.[scene] ?? {}, undefined), all = ram ? [...moves, ...rams] : moves
  const { floor } = map.level
  parentPort!.on('message', ({ places, high }: Ask) => {
    const found = new Map<string, Place>()
    for (const p of places) for (const way of all) {
      if (high && !way.jump) continue
      if (high && !bench.fits(p.x, p.y + high, p.z, true)) break
      for (let turn = 0; turn < WAYS; turn++) {
        const yaw = turn * ANGLE_STEPS / WAYS, a = turn * Math.PI * 2 / WAYS, r = bench.place(p.x, p.y + high, p.z, -Math.sin(a) * way.speed, -Math.cos(a) * way.speed)
        r.low = false; r.held = 0
        let feet = 0
        for (let i = 0; i < STEPS; i++) {
          let buttons = way.jump && i < 6 ? Button.jump : 0
          if (way.low && i > 24 && !r.grounded) buttons |= Button.slide
          if (way.kick && i > 30 && i % 10 < 3) buttons |= Button.jump
          if (way.ram && i >= 4 && i < 8) buttons |= Button.ram
          bench.step(yaw, way.ram && i < 10 ? -Math.floor(ANGLE_STEPS * 0.245) : 0, i < way.ahead ? 1 : 0, buttons)
          if (!r.alive || r.y < floor) break
          if (!r.grounded) { feet = 0; continue }
          if (i < 10 && way.jump) continue
          const k = key(r.x, r.y, r.z)
          if (!found.has(k) && bench.fits(r.x, r.y + 0.02, r.z, true)) found.set(k, { x: r.x, y: r.y, z: r.z, by: way.name, from: [p.x, p.y, p.z] })
          // After a landing a few steps on the floor are enough, the run itself asks from there again.
          if (++feet > (way.jump ? 12 : 40)) break
        }
      }
    }
    parentPort!.postMessage([...found.values()])
  })
}

async function main() {
  const { values } = parseArgs({ options: { map: { type: 'string' }, out: { type: 'string' }, against: { type: 'string' }, from: { type: 'string', default: '0' }, ram: { type: 'boolean', default: false }, scene: { type: 'string', default: '0' }, threads: { type: 'string', default: '8' } } })
  if (!values.map) { console.error('node tools/play/reach.ts --map <id> [--out now.json] [--against before.json] [--from 1.8] [--ram] [--scene 0]'); process.exit(2) }
  const map = await loadMap(values.map), crew = Array.from({ length: Number(values.threads) }, () => new Worker(fileURLToPath(import.meta.url), { workerData: { reach: true, id: values.map, scene: Number(values.scene), ram: values.ram } }))
  for (const w of crew) w.once('error', e => { throw e })
  const reached = new Map<string, Place>()
  const explore = async (wave: Place[], high: number) => {
    const fresh: Place[] = []
    // Small parts, so that no thread waits for another.
    const parts = Array.from({ length: Math.ceil(wave.length / 8) }, (_, i) => wave.slice(i * 8, i * 8 + 8))
    await Promise.all(crew.map(async w => {
      for (let part = parts.shift(); part; part = parts.shift()) {
        const answer = new Promise<Place[]>(done => { w.once('message', done) })
        w.postMessage({ places: part, high } satisfies Ask)
        for (const p of await answer) { const k = key(p.x, p.y, p.z); if (!reached.has(k)) { reached.set(k, p); fresh.push(p) } }
      }
    }))
    return fresh
  }
  const flood = async (wave: Place[]) => { while (wave.length) wave = await explore(wave, 0) }
  const began = performance.now(), spawns = [...map.level.spawns, ...(map.overflow ?? [])].map(({ at: [x, y, z] }): Place => ({ x, y, z, by: 'start', from: null }))
  for (const p of spawns) reached.set(key(p.x, p.y, p.z), p)
  await flood(spawns)
  const alone = reached.size, high = Number(values.from)
  if (high) { const fresh = await explore([...reached.values()], high); for (const p of fresh) p.by += ` from ${high} m up`; await flood(fresh) }
  for (const w of crew) void w.terminate()
  console.log(`${values.map}: ${alone} square metres of floor${high ? `, ${reached.size - alone} more from ${high} m up` : ''}, ${((performance.now() - began) / 1000).toFixed(0)} s`)
  const list = [...reached.values()]
  if (values.out) writeFileSync(values.out, JSON.stringify(list.map(p => ({ ...p, x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), from: p.from?.map(v => +v.toFixed(2)) }))))
  if (!values.against) return

  // New places that touch make one spot. A place counts as known when the old list has one beside it at the same height.
  const old = JSON.parse(readFileSync(values.against, 'utf8')) as Place[], known = new Set(old.flatMap(p => [-1, 0, 1].flatMap(i => [-1, 0, 1].flatMap(k => [-1, 0, 1].map(h => `${Math.floor(p.x) + i},${Math.round(p.y * 2) + h},${Math.floor(p.z) + k}`)))))
  const rest = new Map(list.filter(p => !known.has(key(p.x, p.y, p.z))).map(p => [key(p.x, p.y, p.z), p])), spots: Place[][] = []
  for (const [k, p] of rest) {
    rest.delete(k)
    const spot = [p]
    for (const q of spot) for (const [n, o] of rest) if (Math.abs(o.x - q.x) < 2.1 && Math.abs(o.z - q.z) < 2.1 && Math.abs(o.y - q.y) < 1.1) { rest.delete(n); spot.push(o) }
    spots.push(spot)
  }
  const bench = new Bench(map, (await optionsFor(values.map)).scenes?.[Number(values.scene)] ?? {}, undefined), t = createTrace()
  console.log(`${spots.length} new spots`)
  for (const spot of spots.sort((a, b) => b.length - a.length)) {
    const names = new Set(spot.map(p => bench.space.sweep(t, p.x, p.y + 0.9, p.z, p.x, p.y + 0.3, p.z, 0.4, 0.9, 0.4, Blocks.runners).solid?.name ?? '?')), mid = (k: 'x' | 'y' | 'z') => (spot.reduce((sum, p) => sum + p[k], 0) / spot.length).toFixed(1)
    const into = spot.find(p => p.from && known.has(key(...p.from))) ?? spot[0]
    console.log(`  ${String(spot.length).padStart(4)} m2 at (${mid('x')}, ${mid('y')}, ${mid('z')}) on ${[...names].slice(0, 4).join(', ')}; ${into.by} from (${into.from?.map(v => v.toFixed(1)).join(', ')}) to (${[into.x, into.y, into.z].map(v => v.toFixed(1)).join(', ')})`)
  }
}

if (isMainThread) await main()
else if (workerData?.reach) void worker(workerData)
