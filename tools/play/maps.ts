import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import type { MapSim } from '../../src/map/contract.ts'
import { simFor } from '../../src/map/modes.ts'
import { createBuilder, printOf, type BuildOptions, type Found, type NavReport, type Scene } from '../../src/bots/build.ts'
import { VERSION, type NavData } from '../../src/bots/nav.ts'
import { Space } from '../../src/sim/space.ts'

// Finds a map by its id and keeps its navigation data up to date.

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
/** An id with another way to play behind it, as in `sluice@deathmatch`, is the same map. */
export const plain = (id: string) => id.split('@')[0]
/** Where a map lives. The one that `tools/map.mjs new` copies is a map too. */
const folder = (id: string) => resolve(root, plain(id) === 'starter' ? 'tools/map-starter' : 'maps/' + plain(id))

export async function loadMap(id: string): Promise<MapSim> {
  if (id !== plain(id)) return simFor(await loadMap(plain(id)), id.slice(plain(id).length + 1))
  if (id === 'yard') return (await import('../../tests/sim/yard.ts')).course
  if (id === 'loft') return (await import('../../tests/bots/loft.ts')).loftMap
  const file = resolve(folder(id), 'sim.ts')
  if (!existsSync(file)) throw new Error('No map at ' + file)
  const found = await import(pathToFileURL(file).href)
  const map = found.sim ?? found.default ?? Object.values(found).find(v => typeof (v as MapSim)?.rules === 'function' && (v as MapSim).level)
  if (!map) throw new Error(file + ' exports no MapSim')
  return map
}

export const navPath = (id: string) => existsSync(resolve(folder(id), 'sim.ts')) ? resolve(folder(id), 'generated/nav.json') : resolve(root, '.audit/bots/nav', plain(id) + '.json')

export function readNav(id: string): NavData | null {
  const file = navPath(id)
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}

/** A map can export `scenes`, states of its machine in which links are tried. The nearest one counts during play. */
export async function optionsFor(id: string): Promise<BuildOptions> {
  const file = resolve(folder(id), 'sim.ts')
  return existsSync(file) ? { scenes: (await import(pathToFileURL(file).href)).scenes as Scene[] | undefined } : {}
}

interface Job { nav: true; id: string; part: number; parts: number }

/** Builds with several threads. Any number of them gives the same result. All ways to play a map share the ways of its own, with every state of its machine. */
export async function makeNav(name: string, threads = 8, log: (text: string) => void = () => {}): Promise<{ data: NavData; report: NavReport }> {
  const id = plain(name), map = await loadMap(id)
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

/** Whether the ways were tried with the machine where the scenes of the map put it now. */
function sameScenes(map: MapSim, scenes: Scene[] = [{}], old: NavData): boolean {
  return scenes.length === old.scenes.length && scenes.every((scene, i) => {
    const { machine } = new Space(map.level), live = map.rules({ settings: {}, slots: 8, level: map.level, random: () => 0.5 })
    Object.assign(live.state, scene.state)
    live.machine(scene.tick ?? 0, machine)
    const { poses, water } = old.scenes[i], near = (a: number, b: number) => Math.abs(a - b) < 1e-6
    return machine.poses.every((p, m) => near(p.x, poses[m].x) && near(p.y, poses[m].y) && near(p.z, poses[m].z) && near(p.yaw, poses[m].yaw)) &&
      machine.water.every((h, w) => near(Number.isFinite(h) ? h : -9999, water[w]))
  })
}

/** Builds the ways and writes them down. Returns them with what is wrong. */
export async function writeNav(id: string, threads = 8, log?: (text: string) => void): Promise<{ data: NavData; problems: string[] }> {
  const { data, report } = await makeNav(id, threads, log), file = navPath(id)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(data) + '\n')
  return { data, problems: report.problems }
}

/** Navigation data that fits the level and the scenes as they are now. Builds it when it is missing or old. Every way to play has the same. */
export async function ensureNav(name: string, threads = 8, log: (text: string) => void = () => {}): Promise<NavData> {
  const id = plain(name), map = await loadMap(id), old = readNav(id)
  const shaped = old?.version === VERSION && old.print === printOf(map.level)
  if (shaped && sameScenes(map, (await optionsFor(id)).scenes, old)) return old
  log(!old ? 'Building navigation.' : `The ${shaped ? 'scenes' : 'level'} changed. Building navigation again.`)
  const { data, problems } = await writeNav(id, threads, log)
  for (const problem of problems) log('PROBLEM ' + problem)
  return data
}
