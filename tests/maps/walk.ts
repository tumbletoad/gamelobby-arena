import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'
import { availableParallelism } from 'node:os'
import type { Level, MapSim } from '../../src/map/contract.ts'
import { Space } from '../../src/sim/space.ts'
import { moveRunner } from '../../src/sim/move.ts'
import { copyRunner, createRunner, idle } from '../../src/sim/runner.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { Button } from '../../src/sim/types.ts'

// Explores a map with the real movement. From every place it finds, it tries to run, slide, jump and
// swim in all directions. No Ram, no tools. The machine stands still at the given state.

/** x, y, z, and 1 for a swimmer. */
export type Spot = [number, number, number, number]
export interface Graph { spots: Spot[]; to: number[][] }
interface Job { walk: true; map: string; state: Record<string, number> }

const CELL = 1.2, STOREY = 0.8
const key = (p: Spot) => `${Math.round(p[0] / CELL)},${Math.round(p[1] / STOREY)},${Math.round(p[2] / CELL)},${p[3]}`

export function spaceOf(map: MapSim, state: Record<string, number>): Space {
  const rules = map.rules({ settings: {}, slots: 2, level: map.level, random: () => 0 })
  Object.assign(rules.state, state)
  const space = new Space(map.level)
  rules.machine(0, space.machine)
  space.turn()
  return space
}

const fresh = createRunner(0, 0), r = createRunner(0, 0), cmd = idle(0)
const quiet = () => {}

function explore(space: Space, from: Spot): Spot[] {
  const found: Spot[] = []
  const go = (heading: number, pitch: number, first: number, then: number, least: number) => {
    copyRunner(fresh, r)
    r.alive = true
    r.x = from[0]; r.y = from[1]; r.z = from[2]
    r.water = from[3] ? 2 : 0; r.grounded = !from[3]
    cmd.yaw = Math.round(heading / 8 * ANGLE_STEPS); cmd.pitch = Math.round(pitch / 360 * ANGLE_STEPS); cmd.forward = 1
    const speed = from[3] ? 5 : 8.1, a = heading / 4 * Math.PI
    r.vx = -Math.sin(a) * speed; r.vz = -Math.cos(a) * speed
    for (let i = 0; i < 300; i++) {
      cmd.buttons = i ? then : first
      moveRunner(r, cmd, space, quiet)
      if (i >= least && (r.grounded || r.water >= 2)) { found.push([r.x, r.y, r.z, r.water >= 2 ? 1 : 0]); return }
    }
  }
  for (let h = 0; h < 8; h++) {
    if (from[3]) for (const pitch of [0, -55]) for (const rise of [0, Button.jump]) go(h, pitch, rise, rise, 30)
    else { go(h, 0, 0, 0, 20); go(h, 0, Button.jump, 0, 2); go(h, 0, Button.slide, Button.slide, 36) }
  }
  return found
}

if (!isMainThread && (workerData as Job | null)?.walk) {
  const { map, state } = workerData as Job
  const { sim } = await import(map) as { sim: MapSim }
  const space = spaceOf(sim, state)
  parentPort!.on('message', (spots: Spot[]) => parentPort!.postMessage(spots.map(p => explore(space, p))))
}

/** Everything that can be reached from the spawns. `map` is the URL of a module that exports `sim`. */
export async function walk(map: string, level: Level, state: Record<string, number>, threads = Math.min(5, availableParallelism())): Promise<Graph> {
  const spots: Spot[] = [], to: number[][] = [], ids = new Map<string, number>()
  const id = (p: Spot) => {
    const k = key(p)
    let i = ids.get(k)
    if (i === undefined) { ids.set(k, i = spots.length); spots.push(p); to.push([]) }
    return i
  }
  for (const s of level.spawns) id([s.at[0], s.at[1] + 0.02, s.at[2], 0])
  const crew = Array.from({ length: threads }, () => new Worker(fileURLToPath(import.meta.url), { workerData: { walk: true, map, state } satisfies Job }))
  let next = 0, busy = 0
  await new Promise<void>((done, fail) => {
    const free = [...crew]
    const feed = () => {
      while (free.length && next < spots.length) {
        const worker = free.pop()!, from = next, batch = spots.slice(from, from + 16)
        next += batch.length; busy++
        worker.once('message', (results: Spot[][]) => {
          results.forEach((found, i) => { to[from + i] = [...new Set(found.map(id))] })
          busy--; free.push(worker)
          if (!busy && next >= spots.length) done()
          else feed()
        })
        worker.postMessage(batch)
      }
    }
    for (const worker of crew) worker.once('error', fail)
    feed()
  })
  await Promise.all(crew.map(worker => worker.terminate()))
  return { spots, to }
}

/** Marks every place from which one of the spawns can be reached again. */
export function home(graph: Graph, spawns: number): boolean[] {
  const from: number[][] = graph.spots.map(() => [])
  graph.to.forEach((list, i) => list.forEach(j => from[j].push(i)))
  const back = graph.spots.map((_, i) => i < spawns), open = [...back.keys()].slice(0, spawns)
  while (open.length) for (const i of from[open.pop()!]) if (!back[i]) { back[i] = true; open.push(i) }
  return back
}
