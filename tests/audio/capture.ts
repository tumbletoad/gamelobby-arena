// Run on the simulation machine. Stdout is a single compressed replay for compare.mjs.
import { gzipSync } from 'node:zlib'
import { sim } from '../../maps/sluice/sim.ts'
import { createBots } from '../../src/bots/index.ts'
import { Interest } from '../../src/net/interest.ts'
import { capture } from '../../src/net/snapshot.ts'
import { locate, type SoundCue } from '../../src/net/cues.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { TICK } from '../../src/sim/tuning.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { World } from '../../src/sim/world.ts'
import { readNav } from '../../tools/play/maps.ts'

const seed = 752, teams = [0, 1, 0, 1, 0, 1, 0, 1]
const world = new World(sim, { teams, settings: {}, random: createRandom(seed) })
const nav = readNav('sluice')
if (!nav) throw Error('Sluice navigation missing')
const bots = createBots(world, { slots: teams.map((_, i) => i), skill: teams.map(() => 'hard'),
  random: createRandom(seed ^ 0x5bd1e995), nav })
const pending: GameEvent[] = [], floor = createTrace()
let events: GameEvent[] = [], cues: SoundCue[] = []
const self = world.runners[0]
const interest = new Interest(e => e.type === 'cue' ? cues.push(locate(e, self)) : events.push(e))
const frames = []
for (let i = 1; i <= 75 * TICK; i++) {
  world.step(teams.map((_, slot) => bots.command(slot)))
  pending.push(...world.events)
  if (i % 2) continue
  const s = capture(world)
  s.rtt = 48
  s.projectiles.length = 0
  interest.filter(world, self, s, pending)
  pending.length = 0
  if (i % 4) continue
  if (i > 15 * TICK) {
    const runners = s.runners.filter(r => (1 << r.slot) & s.visible).map(r => ({
      ...r, surface: world.space.ray(floor, r.x, r.y + .1, r.z, r.x, r.y - .3, r.z, Blocks.runners).solid?.surface ?? null,
    }))
    frames.push({ tick: s.tick, liveFrom: s.liveFrom, phase: s.tick < s.liveFrom ? 'countdown' : 'live',
      state: s.state, teamPoints: s.teamPoints, runners, projectiles: s.projectiles, events, cues,
      machine: structuredClone(world.space.machine) })
  }
  cues = []
  events = []
}
process.stdout.write(gzipSync(JSON.stringify({ seed, frames })).toString('base64'))
