import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TICK, vitals } from '../../src/sim/tuning.ts'
import { Button, Tool, type GameEvent } from '../../src/sim/types.ts'
import { volley } from '../../src/sim/volley.ts'
import { press, put, start } from './yard.ts'

type Hit = Extract<GameEvent, { type: 'hit' }>

test('the pieces of one blast belong to the break, in any order, however many steps they take', () => {
  let apart = 0
  for (let far = 1.5; far < 12; far += 0.1) for (const shield of [18, 54, vitals.shield]) {
    const world = start(), hits: Hit[] = []
    put(world, 0, 0, 0, 0, { owned: 31, ammo: [0, 9, 9, 9, 9], tool: Tool.breaker, toolNext: Tool.breaker }); put(world, 1, 0, 0, -far, { shield })
    for (let i = 0; i < 0.8 * TICK; i++) { world.step([press({ buttons: i ? 0 : Button.fire }), press()]); hits.push(...world.events.filter((e): e is Hit => e.type === 'hit')) }
    const at = hits.findIndex(e => e.broke)
    if (at < 0) continue
    const rest = volley(), after = hits.slice(at + 1)
    assert.equal(rest(hits[at]!), false)
    for (const e of after.reverse()) { assert.ok(rest(e), `${far} m`); apart = Math.max(apart, e.tick - hits[at]!.tick) }
  }
  assert.ok(apart > 0, 'some land in a later step')
})

test('the next shot, another tool and another rival are no rest of a break', () => {
  const hit = (more: object) => ({ type: 'hit', tick: 100, slot: 1, attacker: 0, cause: 'riveter', amount: 15, shield: false, broke: false, head: false, x: 0, y: 1, z: 0, ...more }) as Hit
  const rest = volley()
  assert.equal(rest(hit({})), false)
  rest(hit({ broke: true })); rest(hit({ slot: 2, broke: true, attacker: 3 }))
  assert.equal(rest(hit({ tick: 101 })), true, 'also after a break of somebody else')
  for (const other of [{ tick: 116 }, { cause: 'charge' }, { attacker: 3 }, { slot: 3 }, { slot: 2 }]) assert.equal(rest(hit(other)), false, JSON.stringify(other))
})
