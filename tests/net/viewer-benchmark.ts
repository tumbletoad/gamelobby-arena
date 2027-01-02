/** node tests/net/viewer-benchmark.ts [seconds]. Eight expert bots on each map: the size of a message to the viewers, and what it costs the host. */
import { readFileSync } from 'node:fs'
import { createBots } from '../../src/bots/index.ts'
import { simFor } from '../../src/map/modes.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { Broadcaster, unpack } from '../../src/net/broadcast.ts'
import { World } from '../../src/sim/world.ts'
import { createRandom } from '../../src/sim/random.ts'
import { match } from './match.ts'

const seconds = Number(process.argv[2] ?? 60)
for (const id of ['sluice', 'heliostat', 'counterweight']) for (const mode of [undefined, 'deathmatch']) {
  const { sim }: { sim: MapSim } = await import(`../../maps/${id}/sim.ts`)
  const nav = JSON.parse(readFileSync(new URL(`../../maps/${id}/generated/nav.json`, import.meta.url), 'utf8'))
  const m = { ...match(0, id), gameSettings: { bots: 8, botSkill: 'expert' } }
  const game = new ArenaAuthority(simFor(sim, mode), m, { send() {}, update() {}, finish() {} },
    (world, options) => createBots(world, { ...options, nav }))
  const w: World = game.world, other = new World(simFor(sim, mode), { teams: w.runners.map(r => r.team), settings: m.mapSettings, random: createRandom(1) })
  const out = new Broadcaster(), sizes: number[] = [], times: number[] = []
  let events = 0, reading = 0, host = 0
  for (let t = 1; t <= seconds * 120 && !w.finished; t++) {
    const before = performance.now()
    game.tick(t)
    const now = performance.now()
    host += now - before
    const bytes = out.step(w)
    times.push(performance.now() - now)
    if (!bytes) continue
    sizes.push(bytes.length)
    const start = performance.now(), read = unpack(bytes, other)
    reading += performance.now() - start
    if (!read) throw new Error('A message that nobody can read')
    events += read.events.length
  }
  sizes.sort((a, b) => a - b)
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0), n = sizes.length, writes = [...times].sort((a, b) => b - a)
  console.log(`${id} ${mode ?? 'own'}: ${Math.round(sum(sizes) / n)} bytes, 99 of 100 below ${sizes[Math.floor(n * .99)]}, largest ${sizes[n - 1]}, ${(events / n).toFixed(0)} events; host ${(host / times.length).toFixed(3)} ms a step without, viewers ${(sum(times) / times.length).toFixed(4)} ms a step, 1 in 1000 above ${writes[Math.floor(times.length / 1000)].toFixed(2)}; reading ${(reading / n).toFixed(2)} ms`)
}
