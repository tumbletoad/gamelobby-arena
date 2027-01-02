import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRandom } from '../../src/sim/random.ts'
import { TICK, countdown, vitals } from '../../src/sim/tuning.ts'
import { Button, toolNames } from '../../src/sim/types.ts'
import { course, degrees, put } from '../sim/yard.ts'
import { play } from './links.ts'

// Two stand before each other and shoot with every tool in both ways, with any shield and any health, one of them on a bad line.
for (const loss of [0, 0.15]) test(`the score of everybody is the sum of the hits they were told of, at ${100 * loss} % loss`, () => {
  const random = createRandom(31), told = [0, 0], causes = new Set<string>(), part = TICK * 0.8, rounds = toolNames.length * 2 * 3
  let round = -1, live = false, spare = 0
  const { world, last } = play({
    map: course, steps: countdown + part * rounds + TICK, paths: [{ rtt: 0 }, { rtt: 110, jitter: 20, loss, duplicate: loss }],
    input: slot => ({ take: () => ({ yaw: slot ? degrees(180) : 0, pitch: 0, forward: 0, right: 0, tool: -1, buttons: !live ? 0 : (round + slot) % 2 ? Button.alt : Button.fire }) }) as never,
    afterTick(w) {
      const now = Math.floor((w.tick - countdown) / part)
      if (now >= rounds) live = false
      else if (now > round) {
        round = now; live = true
        const tool = Math.floor(round / 2) % toolNames.length
        for (const slot of [0, 1]) put(w, slot, 0, 0, slot ? -6 : 0, { owned: 31, ammo: [0, 9, 99, 9, 9], tool, toolNext: tool, toolWait: 0, shield: Math.floor(random() * 2 * (vitals.shield + 1)) / 2, health: 1 + Math.floor(random() * vitals.health) })
      }
    },
    picture(slot, f) {
      for (const e of f.events) if (e.type === 'hit' && e.attacker === slot && e.slot !== slot) { told[slot] += e.amount - (e.spare ?? 0); spare += e.spare ?? 0; causes.add(e.cause) }
    },
  })
  assert.ok(toolNames.every(name => causes.has(name)), [...causes].join())
  assert.ok(spare > 0 && told.every(sum => sum > 300), told.join())
  for (const slot of [0, 1]) {
    assert.equal(told[slot], world.tally[slot]!.damage, 'seat ' + slot)
    assert.equal(last[slot]!.tally[slot]!.damage, Math.round(told[slot]!), 'the table of seat ' + slot)
  }
})
