import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TICK, vitals } from '../../src/sim/tuning.ts'
import { Button, Tool, type Cause, type GameEvent } from '../../src/sim/types.ts'
import { press, put, start } from './yard.ts'

type Hit = Extract<GameEvent, { type: 'hit' }>

test('the host marks the pieces of one blast after the break, however many steps they take', () => {
  let apart = 0
  for (let far = 1.5; far < 12; far += 0.1) for (const shield of [18, 54, vitals.shield]) {
    const world = start(), hits: Hit[] = []
    put(world, 0, 0, 0, 0, { owned: 31, ammo: [0, 9, 9, 9, 9], tool: Tool.breaker, toolNext: Tool.breaker }); put(world, 1, 0, 0, -far, { shield })
    for (let i = 0; i < 0.8 * TICK; i++) { world.step([press({ buttons: i ? 0 : Button.fire }), press()]); hits.push(...world.events.filter((e): e is Hit => e.type === 'hit')) }
    const at = hits.findIndex(e => e.broke)
    assert.deepEqual(hits.map(e => !!e.rest), hits.map((_, i) => at >= 0 && i > at), `${far} m`)
    if (at >= 0) for (const e of hits.slice(at + 1)) apart = Math.max(apart, e.tick - hits[at]!.tick)
  }
  assert.ok(apart > 0, 'some land in a later step')
})

test('the next shot, another tool, another rival and another player are no rest of a break', () => {
  const after = (steps: number, more: { by?: number; slot?: number; cause?: Cause } = {}) => {
    const world = start([-1, -1, -1, -1]), { by = 0, slot = 1, cause = 'breaker' } = more
    for (const r of world.runners) put(world, r.slot, r.slot * 8 - 30, 0, 20, { shield: r.slot === 1 ? 10 : 0 })
    world.hurt(world.runners[1], 12, world.runners[0], 'breaker', 0, 0, 0)
    for (let i = 0; i < steps; i++) world.step([])
    world.events = []
    world.hurt(world.runners[slot], 5, world.runners[by], cause, 0, 0, 0)
    return !!(world.events.find(e => e.type === 'hit') as Hit).rest
  }
  assert.deepEqual([after(0), after(11), after(12), after(0, { cause: 'riveter' }), after(0, { by: 2 }), after(0, { slot: 3 })], [true, true, false, false, false, false])
})
