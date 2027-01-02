import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AuthorityOutput } from 'gamelobby-sdk'
import { simFor } from '../../src/map/modes.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { take } from '../../src/sim/hands.ts'
import { Button, Tool } from '../../src/sim/types.ts'
import { outro, tools, vitals } from '../../src/sim/tuning.ts'
import { course, degrees, press, put, start } from '../sim/yard.ts'
import { match } from './match.ts'

/** Play to one kill and read the results the lobby receives after the outro. */
function duel(x: number, distance: number, health: number) {
  const m = match(2)
  m.mapSettings.kills = 1
  const results: Parameters<AuthorityOutput['finish']>[] = []
  const game = new ArenaAuthority(simFor(course, 'deathmatch'), m, {
    send() {}, update() {}, finish(...result) { results.push(result) },
  })
  const w = game.world
  w.tick = w.liveFrom
  const bare = { shield: 0, shieldWait: vitals.wait }
  const shooter = put(w, 0, 0, 0, 0, bare)
  put(w, 1, x, 0, -distance, { ...bare, health })
  const finish = () => {
    for (let i = 0; i <= tools.charge.life + outro && !results.length; i++) game.tick(w.tick + 1)
    assert.equal(results.length, 1)
    return results[0][3]!
  }
  return { w, shooter, finish }
}

test('a kill with an outer Breaker fragment counts when the centre misses', () => {
  const { w, shooter, finish } = duel(0.6, 8, tools.breaker.damage)
  take(shooter, 'breaker')
  shooter.tool = shooter.toolNext = Tool.breaker
  w.step([press({ buttons: Button.fire })])
  assert.deepEqual(finish().p0, { kills: 1, deaths: 0, damage: tools.breaker.damage, accuracy: 100 })
})

test('fragments land, but the charge thrown with them is a separate miss', () => {
  const { w, shooter, finish } = duel(0, 3, vitals.health)
  take(shooter, 'breaker')
  shooter.tool = shooter.toolNext = Tool.breaker
  w.step([press({ buttons: Button.fire | Button.charge })])
  assert.deepEqual(finish().p0, { kills: 1, deaths: 0, damage: vitals.health, accuracy: 50 })
  assert.deepEqual([w.tally[0].shots, w.tally[0].hits], [2, 1])
})

test('a charge earns accuracy when its blast hurts an opponent', () => {
  const { w, finish } = duel(0, 5, vitals.health)
  w.step([press({ buttons: Button.charge })])
  assert.deepEqual(finish().p0, { kills: 1, deaths: 0, damage: vitals.health, accuracy: 100 })
})

test('one blast earns at most one hit and none for self damage or protected opponents', () => {
  for (const safeLeft of [0, tools.charge.life + 1]) {
    const w = start([-1, -1, -1]), shooter = put(w, 0, 0, 0, 0)
    put(w, 1, 0, 0, -3, { safeLeft })
    put(w, 2, 1, 0, -3, { safeLeft })
    w.launch(shooter, press(), 'charge', 0, 0, 0.13, -1, 0, 0, 0)
    for (let i = 0; i < tools.charge.life; i++) w.step([])
    assert.deepEqual(w.events.filter(e => e.type === 'hit').map(e => e.slot), safeLeft ? [0] : [0, 1, 2])
    assert.deepEqual([w.tally[0].shots, w.tally[0].hits], [1, safeLeft ? 0 : 1])
  }
})

test('returning a slug with the Ram earns a kill but cannot turn a missed shot into a hit', () => {
  const { w, shooter, finish } = duel(0, 8, vitals.health)
  take(shooter, 'piledriver')
  shooter.tool = shooter.toolNext = Tool.piledriver
  w.step([press({ buttons: Button.fire }), press({ buttons: Button.fire })])
  while (w.projectiles.length && w.projectiles[0].z > -5) w.step([])
  w.step([null, press({ yaw: degrees(180), buttons: Button.ram })])
  assert.deepEqual(finish().p1, { kills: 1, deaths: 0, damage: vitals.health, accuracy: 0 })
  assert.deepEqual(w.tally.map(t => [t.shots, t.hits]), [[1, 0], [1, 0]])
})
