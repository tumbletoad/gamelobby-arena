import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deck } from '../../maps/counterweight/plan.ts'
import { clock, heightOf, swing, travel } from '../../maps/counterweight/sim.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import { GRID, snap } from '../../src/sim/math.ts'
import { flight } from '../../src/sim/projectiles.ts'
import { SKIN } from '../../src/sim/solids.ts'
import { TICK, move, tools } from '../../src/sim/tuning.ts'
import { course, plainRules, press, put, start } from './yard.ts'

const { radius, keep } = flight.charge, { life } = tools.charge
/** Metres over the deck of a charge that lies still. A sweep ends one skin over a surface. The rounding of both heights and the first step of a new fall are less than another one. */
const rest = 2 * SKIN
/** How high something gets that leaves a deck with `v` metres a second. Gravity in whole steps takes 0.7 grid units a step from this, the rounding gives back 0.5 at most. */
const hop = (v: number) => v * v / (2 * move.gravity)
/** Steps until it lies still again. A hop lasts 2v / g, and each one begins with `keep` of the speed before. */
const calm = (v: number) => 2 * v / move.gravity / (1 - keep) * TICK
const holds = (name: string, gap: number, most: number) => assert.ok(gap >= 0 && gap <= most, `${name}: ${gap.toFixed(4)} m above the deck, ${most.toFixed(4)} are allowed`)

/** High enough for the longest way down. */
const base = 20
/** Lays a charge on a deck that stands `height` metres over the base at a step, and looks at the gap between them after every step. Returns when it bursts, and how often it was heard. */
function ride(height: (tick: number) => number, look: (gap: number, tick: number, y: number) => void, { ceiling = 0, beside = -1 } = {}) {
  const b = new LevelBuilder()
  b.box([-20, -1, 30], [20, 0, 70])
  if (ceiling) b.box([-3, base + ceiling, 47], [3, base + ceiling + 0.3, 53])
  b.mover('deck', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([10, 0, 50], 0); b.spawn([10, 0, 55], 0)
  const world = start([-1, -1], { ...course, level: b.finish(-20), rules: options => ({ ...plainRules(options), machine(tick, out) { Object.assign(out.poses[0], { x: 0, y: base + snap(height(tick)), z: 50 }) } }) })
  put(world, 0, 10, 0, 50); put(world, 1, 10, 0, 55)
  // It has the speed of a deck that sinks already. A deck that rises carries it.
  const vy = Math.min(0, snap(height(0)) - snap(height(-1))) * TICK
  world.launch(world.runners[0], press(), 'charge', 0, 0, world.space.machine.poses[0].y + radius + SKIN, 50, 0, vy, 0)
  let heard = 0
  for (let tick = 1; tick < life + 5; tick++) {
    // Close enough to touch the charge that lies there.
    if (beside >= 0) put(world, beside, 334 / GRID, world.space.machine.poses[0].y + 4 / GRID, 50, { ride: 0 })
    world.step([])
    heard += world.events.filter(e => e.type === 'bounce').length
    const p = world.events.find(e => e.type === 'explode') ?? world.projectiles[0]
    look(p.y - world.space.machine.poses[0].y - radius, tick, p.y)
    if ('radius' in p) return { tick, heard }
  }
}
/** A deck that moves by whole grid units a step from step 5 on, and stops at once at step `until`. */
const sudden = (step: number, until = Infinity) => (tick: number) => step / GRID * Math.max(0, Math.min(tick, until) - 5)

test('a charge lies still and silent on the decks of Counterweight while they start, rise, sink and stop', () => {
  // One, two and four notches, at most 2.6, 3.3 and 3.8 m/s. One notch starts hardest, with 5.5 m/s². Gravity has 20.3, so a deck never leaves the charge behind.
  for (const notches of [1, 2, 4]) for (const team of [0, 1]) {
    const to = notches * deck.notch, takes = travel(to)
    // The start of the way, its fastest part, and its end with 20 steps of rest.
    for (const left of [0, (life - takes) >> 1, life - 20 - takes]) {
      const name = `${notches} notches, team ${team}, from step ${left}`
      assert.deepEqual(ride(tick => heightOf({ from: 0, to, left, fall: 0 }, team, tick), (gap, tick) => holds(`${name}, step ${tick}`, gap, rest)), { tick: life, heard: 0 }, name)
    }
  }
})

test('a turn of the winch in the middle of a move stops a deck at once, and a charge on it soon lies still again', () => {
  const to = 2 * deck.notch, turn = 40, up = { from: 0, to, left: turn - (travel(to) >> 1), fall: 0 }
  // As rammed() of the map sets it: the deck stands for a quarter of a second, then it goes back.
  const back = { from: snap(swing(up, turn)), to: 0, left: turn + clock.bite, fall: 0 }
  // The ease of a move is fastest in its middle, with 1.5 times its mean speed.
  const v = 1.5 * to / travel(to) * TICK
  for (const team of [0, 1]) {
    // The deck of team 0 rises and stops, and the charge just lies there. The one of team 1 sinks, and the charge on it falls on when it stops.
    const most = (tick: number) => team && tick > turn && tick <= turn + calm(v) ? hop(v) + rest : rest
    assert.equal(ride(tick => heightOf(tick > turn ? back : up, team, tick), (gap, tick) => holds(`team ${team}, step ${tick}`, gap, most(tick)))?.tick, life)
  }
})

test('a deck that starts or stops at once throws a charge no higher than its own speed does', () => {
  // Grid units a step: the raft of Sluice with 0.6 m/s, its pistons with 1.4, and the fastest deck of Counterweight with 3.9. The one with 17 never stops, there a charge once hopped higher every time.
  for (const step of [5, 12, 33, -5, -12, -33, -17]) {
    const v = Math.abs(step) / GRID * TICK, stop = step === -17 ? Infinity : 75
    const most = (tick: number) => { const since = tick - (tick > stop ? stop : 5); return step < 0 && since > 0 && since <= calm(v) ? hop(v) + rest : rest }
    assert.equal(ride(sudden(step, stop), (gap, tick) => holds(`${step} a step, step ${tick}`, gap, most(tick)))?.tick, life)
  }
})

test('somebody beside a charge on a rising deck does not push it into the deck, not even its thrower', () => {
  for (const beside of [1, 0]) assert.equal(ride(sudden(22), (gap, tick) => holds(`slot ${beside} beside it, step ${tick}`, gap, rest), { beside })?.tick, life)
})

test('a deck that presses a charge against a ceiling does not send it through', () => {
  assert.equal(ride(sudden(43), (_, tick, y) => assert.ok(y <= base + 2 - radius, `step ${tick}: ${y.toFixed(3)} m high, the ceiling is at ${base + 2}`), { ceiling: 2 })?.tick, life)
})
