import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import type { MapSim } from '../../src/map/contract.ts'
import { createBuilder, printOf, type BuildOptions, type Found, type NavReport, type Scene } from '../../src/bots/build.ts'
import { VERSION, type NavData } from '../../src/bots/nav.ts'

// Finds a map by its id and keeps its navigation data up to date.

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

export async function loadMap(id: string): Promise<MapSim> {
  if (id === 'yard') return (await import('../../tests/sim/yard.ts')).course
  if (id === 'loft') return (await import('../../tests/bots/loft.ts')).loftMap
  const file = resolve(root, 'maps', id, 'sim.ts')
  if (!existsSync(file)) throw new Error('No map at ' + file)
  const found = await import(pathToFileURL(file).href)
  const map = found.sim ?? found.default ?? Object.values(found).find(v => typeof (v as MapSim)?.rules === 'function' && (v as MapSim).level)
  if (!map) throw new Error(file + ' exports no MapSim')
  return map
}

export const navPath = (id: string) => existsSync(resolve(root, 'maps', id, 'sim.ts')) ? resolve(root, 'maps', id, 'generated/nav.json') : resolve(root, '.audit/bots/nav', id + '.json')

export function readNav(id: string): NavData | null {
  const file = navPath(id)
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}

/** A map can export `scenes`, states of its machine in which links are tried. The nearest one counts during play. */
export async function optionsFor(id: string): Promise<BuildOptions> {
  if (!existsSync(resolve(root, 'maps', id, 'sim.ts'))) return {}
  const found = await import(pathToFileURL(resolve(root, 'maps', id, 'sim.ts')).href)
  if (found.scenes) return { scenes: found.scenes as Scene[] }
  // Sluice: the water at its start, half way and nearly at the red line, for both sides.
  if (id === 'sluice') return { scenes: [0, -0.5, 0.5, -0.9, 0.9].map(part => ({ state: { balance: Math.round(found.full * part) } })) }
  return {}
}

interface Job { nav: true; id: string; part: number; parts: number }

/** Builds with several threads. Any number of them gives the same result. */
export async function makeNav(id: string, threads = 8, log: (text: string) => void = () => {}): Promise<{ data: NavData; report: NavReport }> {
  const map = await loadMap(id)
  const builder = createBuilder(map, { ...await optionsFor(id), log })
  const crew = Array.from({ length: Math.max(1, threads) - 1 }, (_, i) =>
    new Worker(fileURLToPath(import.meta.url), { workerData: { nav: true, id, part: i + 1, parts: threads } satisfies Job }))
  try {
    for (let stage = 0; stage < builder.stages.length; stage++) {
      const others = crew.map(w => new Promise<Found>((done, fail) => { w.once('message', done); w.once('error', fail) }))
      for (const w of crew) w.postMessage({ explore: stage })
      // Let the threads start before this one gets busy.
      await new Promise(go => setImmediate(go))
      const found = [builder.explore(stage, 0, crew.length + 1), ...await Promise.all(others)].flat()
      for (const w of crew) w.postMessage({ merge: stage, found })
      builder.merge(stage, found)
    }
  } finally { await Promise.all(crew.map(w => w.terminate())) }
  return builder.finish()
}

if (!isMainThread && (workerData as Job | null)?.nav) {
  const { id, part, parts } = workerData as Job
  const ready = (async () => createBuilder(await loadMap(id), await optionsFor(id)))()
  // Messages wait in order until the preparation is done.
  let queue: Promise<void> = Promise.resolve()
  parentPort!.on('message', (m: { explore?: number; merge?: number; found?: Found }) => {
    queue = queue.then(async () => {
      const builder = await ready
      if (m.explore !== undefined) parentPort!.postMessage(builder.explore(m.explore, part, parts))
      else builder.merge(m.merge!, m.found!)
    })
  })
}

/** Navigation data that fits the level as it is now. Builds it when it is missing or old. */
export async function ensureNav(id: string, threads = 8, log: (text: string) => void = () => {}): Promise<NavData> {
  const map = await loadMap(id)
  const old = readNav(id)
  if (old && old.version === VERSION && old.print === printOf(map.level)) return old
  log(old ? 'The level changed. Building navigation again.' : 'Building navigation.')
  const { data, report } = await makeNav(id, threads, log)
  for (const problem of report.problems) log('PROBLEM ' + problem)
  const file = navPath(id)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(data) + '\n')
  return data
}
