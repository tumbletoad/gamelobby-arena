/** node tests/net/benchmark.ts [runs] [--check]. Time just the 120 Hz callback
 * including the snapshots due. Each link returns two new commands per snapshot.
 * The optional wall-time gates include GC and scheduling on the host. */
import assert from 'node:assert/strict'
import { sim as sluice } from '../../maps/sluice/sim.ts'
import { sim as heliostat } from '../../maps/heliostat/sim.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { packInput } from '../../src/net/commands.ts'
import { Button } from '../../src/sim/types.ts'
import { idle } from '../../src/sim/runner.ts'
import { wrapYaw } from '../../src/sim/math.ts'
import { match } from './match.ts'

function trial(map: MapSim, duration: number) {
  const m = match(8, map.id)
  let packets = 0, bytes = 0, largest = 0, airborne = 0, shots = 0, total = 0
  const times: number[] = []
  const game = new ArenaAuthority(map, m, {
    send(data, id) {
      assert.ok(id)
      packets++
      bytes += data.length
      largest = Math.max(largest, data.length)
    },
    update() {}, finish() { assert.fail('Unexpected round end') },
  })
  const warm = 720
  for (let t = 1; t <= warm + duration; t++) {
    const start = performance.now()
    game.tick(t)
    const took = performance.now() - start
    if (t > warm) {
      total += took
      times.push(took)
      airborne += game.world.projectiles.length
      shots += game.world.events.filter(e => e.type === 'fire').length
    }
    for (let i = t % 2; i < 8; i += 2) {
      const end = t + (t % 2)
      const buttons = Button.alt | (end % 141 < 2 ? Button.charge : 0)
      const commands = [end - 1, end].map(seq => ({
        ...idle(seq, wrapYaw(seq * 1057 + i * 120000), 6000, Math.max(0, t - 2)), buttons, forward: 1,
      }))
      game.input(m.players[i].id, packInput({ epoch: 1, tick: t, mask: 0xffffffff, commands }), 0)
    }
  }
  game.dispose()
  assert.equal(packets, (duration + warm) * 4)
  assert.ok(airborne > duration * 4 && shots > duration / 20 && largest < 1400)
  times.sort((a, b) => a - b)
  return { map: map.id, mean: total / duration, p99: times[Math.floor(.99 * duration)], worst: times.at(-1)!,
    shots, projectiles: airborne / duration, bytes: bytes / packets, largest }
}

const runs = Number(process.argv.slice(2).find(a => !a.startsWith('--')) ?? 5)
const trials = []
for (let i = 0; i < runs; i++) {
  for (const map of i % 2 ? [heliostat, sluice] : [sluice, heliostat]) {
    const sample = trial(map, 1200)
    trials.push(sample)
    console.log(JSON.stringify(sample))
  }
}
if (process.argv.includes('--check')) {
  assert.ok(trials.length)
  assert.ok(trials.every(s => s.mean < .6), 'Mean step reached 0.6 ms')
  assert.ok(trials.every(s => s.worst < 2), 'At least one step reached 2 ms')
}
