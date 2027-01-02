import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import type { Point, Spawn } from '../../src/map/contract.ts'
import { simFor } from '../../src/map/modes.ts'
import { Button, Tool, type Command } from '../../src/sim/types.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { eyeHeight, fits } from '../../src/sim/move.ts'
import { credit, energy, move, TICK, vitals } from '../../src/sim/tuning.ts'
import { World } from '../../src/sim/world.ts'
import { Prediction } from '../../src/net/predict.ts'
import { slotsFor } from '../../src/net/slots.ts'
import { match } from '../net/match.ts'
import { capture, packSnapshot, unpackSnapshot } from '../../src/net/snapshot.ts'
import { createBots } from '../../src/bots/index.ts'
import { charge, climbing, clock, drown, few, heightOf, patience, sim, topOf, travel, waterAt, wheelTime, worth } from '../../maps/counterweight/sim.ts'
import { build } from '../../maps/counterweight/layout.ts'
import { createHurry, createPanel, floodLine, news } from '../../maps/counterweight/panel.ts'
import { news as place } from '../../src/hud/news.ts'
import { Page } from '../client/page.ts'
import { createGuide, ways } from '../../maps/counterweight/ways.ts'
import { berth, bridge, crown, winch, deck, dry, head, shaft, sump, water, weight, wheel } from '../../maps/counterweight/plan.ts'
import { degrees, press, put } from '../sim/yard.ts'
import { spaceOf, walk } from './walk.ts'

const { level } = sim
const four = [0, 1, 0, 1, 0, 1, 0, 1]
const deckOf = ['ember', 'tide'].map(team => level.movers.findIndex(m => m.id === team + '/deck'))
const begin = (teams = four, settings: Record<string, string | number> = {}) => {
  const world = new World(sim, { teams, settings, random: createRandom(3), countdown: 0 })
  world.step([])
  return world
}
/** A round in which only kills count, with one runner. */
const kills = () => {
  const world = new World(simFor(sim, 'deathmatch'), { teams: [-1], settings: {}, random: createRandom(3), countdown: 0 })
  world.step([])
  return world
}
const run = (world: World, steps: number) => { for (let i = 0; i < steps; i++) world.step([]) }
const height = (world: World, team: number) => world.space.machine.poses[deckOf[team]].y
const names = (world: World) => world.events.flatMap(e => e.type === 'map' ? [e.name] : [])
const drop = (world: World, slot: number, by = -1) => world.kill(world.runners[slot], by < 0 ? null : world.runners[by], 'riveter')
/** Runs until something is announced and returns the seconds it took. */
function until(world: World, name: string, most = 200): number {
  const from = world.tick
  while (world.tick < from + most * TICK) { world.step([]); if (names(world).includes(name)) return (world.tick - from) / TICK }
  assert.fail(`no ${name} within ${most} s`)
}

/** Uses the Ram on the winch from here, looking straight at it. */
function ramWinch(world: World, slot: number, x = 2.6, y = winch, z = 0): boolean {
  const r = put(world, slot, x, y + 0.02, z, { ramWait: 0, grounded: true }), before = world.rules.work![slot]
  const dx = -x, dz = -z, dy = winch + wheel.height - r.y - eyeHeight(r)
  const angle = (v: number) => (Math.round(v / (Math.PI * 2) * ANGLE_STEPS) + ANGLE_STEPS) % ANGLE_STEPS
  const commands: Command[] = []
  commands[slot] = press({ yaw: angle(Math.atan2(-dx, -dz)), pitch: Math.round(Math.max(-89, Math.min(89, Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI)) / 360 * ANGLE_STEPS), buttons: Button.ram })
  world.step(commands)
  const done = world.rules.work![slot] > before
  commands[slot] = press()
  world.step(commands)
  return done
}

test('the generated level is the one that layout.ts describes', () => {
  const fresh = build()
  assert.equal(level.solids.length, fresh.solids.length)
  fresh.solids.forEach((s, i) => {
    assert.equal(level.solids[i].name, s.name)
    s.planes.forEach((v, k) => assert.ok(Math.abs(v - level.solids[i].planes[k]) < 1e-8, s.name))
  })
  assert.deepEqual(level.items, fresh.items)
  assert.deepEqual(level.spawns, fresh.spawns)
  assert.deepEqual(level.free, fresh.free)
})

test('both teams get the same map after half a turn', () => {
  const print = (planes: number[], blocks: number, surface: string, half: boolean) => {
    const rows: string[] = [], k = half ? -1 : 1
    for (let i = 0; i < planes.length; i += 4) rows.push([planes[i] * k, planes[i + 1], planes[i + 2] * k, planes[i + 3]].map(v => (Math.round(v * 1e5) / 1e5 + 0).toFixed(5)).join(' '))
    return blocks + surface + rows.sort().join('|')
  }
  const same = (a: string[], b: string[], what: string) => assert.deepEqual(a.sort(), b.sort(), what)
  same(level.solids.map(s => print(s.planes, s.blocks, s.surface, false)), level.solids.map(s => print(s.planes, s.blocks, s.surface, true)), 'solids')
  const [ember, tide] = deckOf.map(i => level.movers[i])
  same(ember.solids.map(s => print(s.planes, s.blocks, s.surface, false)), tide.solids.map(s => print(s.planes, s.blocks, s.surface, true)), 'decks')
  const place = ([x, y, z]: Point, k: number) => [x * k + 0, y, z * k + 0].join()
  same(level.items.map(i => i.kind + place(i.at, 1)), level.items.map(i => i.kind + place(i.at, -1)), 'items')
  same(level.spawns.map(s => s.team + place(s.at, 1) + s.yaw % 360), level.spawns.map(s => 1 - s.team + place(s.at, -1) + (s.yaw + 180) % 360), 'spawns')
  same(level.free!.map(s => place(s.at, 1) + s.yaw % 360), level.free!.map(s => place(s.at, -1) + (s.yaw + 180) % 360), 'places to return')
  same(Object.values(level.marks).map(m => place(m.at, 1)), Object.values(level.marks).map(m => place(m.at, -1)), 'marks')
})

test('the lighter side rises and the heavier one sinks as far, at every count of both', () => {
  for (const crew of [1, 2, 3, 4]) for (let ember = 1; ember <= crew; ember++) for (let tide = 1; tide <= crew; tide++) {
    if (Math.max(ember, tide) < crew) continue
    const world = begin(four.slice(0, crew * 2))
    for (let i = crew - 1; i >= ember; i--) drop(world, i * 2)
    for (let i = crew - 1; i >= tide; i--) drop(world, i * 2 + 1)
    run(world, clock.lag + travel(deck.most) + 5)
    const h = height(world, 0), what = `${ember} against ${tide} in crews of ${crew}`
    assert.ok(Math.abs(h - berth(ember, tide, crew)) < 0.002, `${what}: ${h}`)
    assert.ok(Math.abs(h + height(world, 1)) < 0.002, what)
    assert.equal(Math.sign(Math.round(h * 100)), Math.sign(tide - ember), what)
  }
  assert.deepEqual([1, 2, 3].map(n => berth(4 - n, 4, 4)), [deck.notch, deck.most, deck.most])
})

test('a counterweight goes as far down as its deck goes up, and lies level with the floor when that is all the way', () => {
  const column = level.movers.findIndex(m => m.id === 'ember/weight')
  for (let lost = 0; lost < 4; lost++) {
    const world = begin()
    for (let i = 0; i < lost; i++) drop(world, 2 + i * 2)
    run(world, clock.lag + travel(deck.most) + 5)
    const top = world.space.machine.poses[column].y
    assert.ok(Math.abs(top - (deck.most - height(world, 0))) < 0.002)
    assert.equal(Math.abs(top - winch) < 0.002, lost > 1, lost + ' behind')
  }
})

test('the higher the deck, the sooner shields return, and only at the top they charge past full', () => {
  assert.deepEqual([-deck.most, 0, deck.most].map(h => patience(h) / TICK), [charge.low, charge.level, charge.high])
  for (const lost of [0, 1, 2]) {
    const world = begin(), high = world.runners[0], low = world.runners[1]
    for (let i = 0; i < lost; i++) drop(world, 2 + i * 2)
    run(world, clock.lag + travel(deck.most) + 5)
    put(world, 0, 0, sump + 0.02, 4, { shield: 40 }); put(world, 1, 0, sump + 0.02, -4, { shield: 40 })
    const from = world.tick, back = [0, 0], { step } = world.rules
    // Hits land inside a step, before the rules have their turn.
    world.rules.step = w => { if (w.tick === from + 1) { w.hurt(high, 10, low, 'riveter', 0, 0, 0); w.hurt(low, 10, high, 'riveter', 0, 0, 0) } step(w) }
    for (let i = 0; i < 12 * TICK; i++) {
      world.step([])
      for (const slot of [0, 1]) if (!back[slot] && world.runners[slot].shield > 33) back[slot] = (world.tick - from) / TICK
    }
    for (const slot of [0, 1]) assert.ok(Math.abs(back[slot] - patience(heightOf(world.rules.state, slot, from)) / TICK) < 0.1, `${lost} behind, slot ${slot} waited ${back[slot]}`)
    assert.equal(high.shield, lost === 2 ? charge.most : vitals.shield)
    assert.equal(low.shield, vitals.shield)
  }
})

test('a deck starts to move only after everybody saw the weight drop, and never jumps', () => {
  const world = begin(), random = createRandom(9)
  let last = height(world, 0), fastest = 0, still = 0, lag = -1
  drop(world, 0)
  const from = world.tick
  for (let i = 0; i < 50 * TICK && !world.rules.state.over; i++) {
    if (i === 6 * TICK) drop(world, 2)
    if (i === 7 * TICK) drop(world, 1)
    if (i === 14 * TICK || i === 26 * TICK) ramWinch(world, 5)
    if (i === 15 * TICK) drop(world, 4)
    if (random() < 0.02) world.step([]); else world.step([])
    const h = height(world, 0), speed = Math.abs(h - last) * TICK
    if (speed && lag < 0) lag = (world.tick - from) / TICK
    if (!speed) still++
    fastest = Math.max(fastest, speed)
    last = h
  }
  assert.ok(lag >= clock.lag / TICK, 'lag ' + lag)
  assert.ok(fastest < 4, `fastest ${fastest} m/s`)
  assert.ok(still > 10 * TICK)
})

test('the winch lifts the own deck one step, until the others turn it back', () => {
  const world = begin(), settle = () => run(world, clock.bite + travel(deck.most) + 2)
  const stands = (h: number) => assert.ok(Math.abs(height(world, 0) - h) < 0.002 && Math.abs(height(world, 1) + h) < 0.002, `${height(world, 0)} for ${h}`)
  assert.ok(ramWinch(world, 0))
  assert.equal(world.rules.points[0], worth.winch)
  assert.equal(ramWinch(world, 1), false, 'not back at once')
  settle(); stands(deck.notch)
  assert.equal(ramWinch(world, 2), false, 'nobody turns it further for the same crew')
  assert.ok(ramWinch(world, 1), 'the others turn it back')
  settle(); stands(-deck.notch)
  run(world, 5 * TICK); stands(-deck.notch)
})

test('the winch counts on top of the weight, also in the middle of a move, and never past the ends', () => {
  for (const [lost, team, want] of [[1, 0, 2], [1, 1, 0], [2, 0, 2], [2, 1, 1]] as const) {
    const world = begin(), what = `${lost} behind, turned by ${team}`
    for (let i = 0; i < lost; i++) drop(world, 2 + i * 2)
    run(world, clock.lag + Math.round(travel(deck.notch * lost) / 2))
    let last = height(world, 0)
    assert.ok(last > 1 && last < deck.notch * lost - 1, 'half way at ' + last)
    assert.ok(ramWinch(world, team, team ? 2.6 : -2.6), what)
    last = height(world, 0)
    for (let i = 0; i < 2 * travel(deck.most); i++) { world.step([]); assert.ok(Math.abs(height(world, 0) - last) < 4 / TICK, 'no jump'); last = height(world, 0) }
    assert.ok(Math.abs(last - want * deck.notch) < 0.002, `${what}: ${last}`)
  }
})

test('the winch answers wherever one of its two wheels can be seen, and not through the floor', () => {
  const world = begin([0, 1]), state = world.rules.state
  let stood = 0
  for (let i = 0; i < 24; i++) for (const far of [2.2, 2.9, 3.6]) {
    const a = i / 24 * Math.PI * 2, x = Math.sin(a) * far, z = Math.cos(a) * far
    if (Math.abs(x) < 1.3 || !fits(world.space, world.runners[0], x, winch + 0.02, z, true)) continue
    stood++
    assert.ok(ramWinch(world, 0, x, winch, z), `from ${far} m at ${Math.round(a / Math.PI * 180)} degrees`)
    Object.assign(state, { lift: 0, rest: 0 })
  }
  assert.ok(stood > 40, 'free places: ' + stood)
  assert.equal(ramWinch(world, 0, 2, sump, 0), false)
})

test('the wait for a shield goes with the deck, also for whoever was hit before it moved', () => {
  const waits = [1, 0, -1].map(lift => {
    const world = begin(), { rules } = world, { state, step } = rules, r = world.runners[0]
    put(world, 0, 0, sump + 0.02, 4, { shield: 40 })
    const hit = world.tick + 1
    rules.step = w => { if (w.tick === hit) w.hurt(r, 10, w.runners[1], 'riveter', 0, 0, 0); step(w) }
    run(world, 0.5 * TICK)
    state.lift = lift
    while (r.shieldWait) { world.step([]); assert.ok(world.tick < hit + 12 * TICK) }
    const waited = (world.tick - hit) / TICK
    assert.ok(Math.abs(waited - patience(heightOf(state, 0, world.tick)) / TICK) < 0.05, `winch ${lift}: ${waited} s`)
    return waited
  })
  assert.ok(waits[0] < charge.level - 1 && Math.abs(waits[1] - charge.level) < 0.05 && waits[2] > charge.level + 1, waits.join())
})

test('after half a minute the great wheel lets go, both decks sink and the water comes, slowly at first', () => {
  const world = begin(), heard: string[] = [], { state } = world.rules
  const from = world.tick
  assert.ok(Math.abs(until(world, 'creak') - (wheelTime(4) - clock.notice) / TICK) < 0.02)
  assert.ok(Math.abs(until(world, 'drop') - clock.notice / TICK) < 0.02)
  assert.equal(world.tick - from, wheelTime(4))
  const falls = [height(world, 0)]
  for (let i = 0; i < 4; i++) { run(world, TICK / 2); falls.push(height(world, 0)); heard.push(...names(world)) }
  assert.ok(falls[0] - falls[1] < 0.15 && falls[3] - falls[4] > falls[0] - falls[1], falls.join())
  // Whoever stands in the sump sees the water for seconds before it is deep.
  const depth = (seconds: number, floor: number) => waterAt(state, state.fall + Math.round(seconds * TICK)) - floor
  let wet = 0, deep = 0
  for (let t = 0; t < 60; t += 0.1) { if (!wet && depth(t, sump) > 0) wet = t; if (!deep && depth(t, sump) > 0.9) deep = t }
  assert.ok(wet > 8 && deep - wet > 1.7, `${wet} and ${deep}`)
  // At the end one still stands on the head, and nowhere else.
  assert.ok(depth(20, head) < 0 && depth(60, head) > 0.3 && depth(60, head) < 0.5 && depth(60, winch) > 4)
  // The decks end where a jump still reaches the sump. No pit to drown in.
  for (const team of [0, 1]) assert.equal(heightOf(state, team, state.fall + 60 * TICK), -deck.most)
  assert.ok(deck.most + sump < 1.6 && -deck.most - deck.hull > shaft.bottom)
})

test('whoever is on the lowest deck when the wheel lets go still gets to the head unhurt, also a beginner', () => {
  const nav = JSON.parse(readFileSync(new URL('../../maps/counterweight/generated/nav.json', import.meta.url), 'utf8'))
  for (const [u, s] of [[24, 0], [18.2, -9], [29.8, 9], [29.8, -9]]) {
    const world = begin([0, 1]), { state } = world.rules, r = world.runners[0]
    // The other one is out of sight, and there is nothing to pick up on the way.
    world.items.length = 0
    put(world, 0, -8, head + 0.02, 3); put(world, 1, 0, sump + 0.02, 0)
    Object.assign(state, { from: -deck.most, to: -deck.most, left: world.tick, fall: world.tick })
    world.step([])
    put(world, 0, -u, height(world, 0) + 0.02, s, { yaw: degrees(270) })
    put(world, 1, 33.4, head + 0.02, 12.3)
    const bots = createBots(world, { nav, slots: [0], skill: 'easy', random: createRandom(7) }), from = world.tick
    while (r.y < head - 0.1) { world.step([bots.command(0), press()]); assert.ok(world.tick < from + 20 * TICK && r.health + r.shield === vitals.health + vitals.shield, `${r.health} left at ${[r.x, r.y, r.z]} after ${(world.tick - from) / TICK} s, from ${[u, s]}`) }
  }
})

test('the clock at the top counts to what comes next and is empty when nothing does', () => {
  const world = begin(four, { rounds: 3 }), { state, score } = world.rules, { ends } = score!
  const left = () => state[ends!] && (state[ends!] - world.tick) / TICK
  world.step([])
  assert.ok(Math.abs(left() - wheelTime(4) / TICK) < 0.05)
  for (let i = 0; i < wheelTime(4) + clock.under + clock.last; i++) { assert.ok(!left() || left() >= 0.5, 'nobody reads that time is over'); world.step([]); if (state.over) break; if (state.fall && world.tick <= state.fall + 2) assert.ok(Math.abs(left() - clock.under / TICK) < 0.05) }
  assert.equal(left(), 0)
  assert.ok(Math.abs(waterAt(state, state.fall + clock.under) - head) < 0.02, 'it ends when the head goes under')
})

test('a round nobody can win ends in the water, and draws cannot go on for ever', () => {
  const world = begin(four, { rounds: 3 }), { rules } = world
  let rounds = 0
  const spots: Point[] = [[8, head, 0], [-8, head, 0], [0, head, 8], [0, head, -8], [6.8, head, 8], [-6.8, head, -8], [10, head, 10], [-10, head, -10]]
  while (!world.overAt && world.tick < 20 * 60 * TICK) {
    world.step([])
    // Everybody waits on the head, as long as it lasts.
    if (rules.state.begun === world.tick) spots.forEach((p, slot) => put(world, slot, p[0], p[1] + 0.05, p[2]))
    if (names(world).includes('round')) {
      rounds++
      assert.equal(rules.state.winner, -1)
      assert.ok(world.tick - rules.state.begun < wheelTime(4) + clock.under + 12 * TICK)
    }
  }
  assert.equal(rounds, 7)
  assert.deepEqual(world.outcome, { winner: null })
  assert.deepEqual(rules.teamPoints, [0, 0])
})

test('the last crew standing takes the round, everybody returns, and enough rounds take the match', () => {
  for (const rounds of [3, 5, 7]) {
    const world = begin([0, 1, 0, 1], { rounds }), { rules } = world
    // The other side takes one less.
    for (let i = 0; i < 2 * rounds - 1; i++) {
      const loser = 1 - i % 2
      assert.equal(world.outcome, null)
      drop(world, loser, 1 - loser); run(world, 200)
      assert.equal(world.runners[loser].alive, false, 'nobody returns before the next round')
      drop(world, loser + 2, 1 - loser); world.step([])
      assert.ok(names(world).includes('round'))
      assert.equal(rules.teamPoints[i % 2], Math.floor(i / 2) + 1)
      if (i === 2 * rounds - 2) break
      run(world, clock.look + 2)
      assert.equal(world.live, false)
      for (const r of world.runners) assert.ok(r.alive && Math.abs((r.team ? 1 : -1) * r.x - deck.u) < deck.long && Math.abs(r.y) < 0.1, 'everybody is back on their deck')
      assert.deepEqual([height(world, 0), height(world, 1)], [0, 0])
      run(world, clock.wait)
      assert.equal(world.live, true)
    }
    assert.deepEqual(world.outcome, { winner: 0 })
    assert.deepEqual(rules.teamPoints, [rounds, rounds - 1])
  }
})

test('two last runners who take each other out in one step leave the round to nobody', () => {
  const world = begin([0, 1]), [a, b] = world.runners
  for (const [r, x] of [[a, -8], [b, 8]] as const) put(world, r.slot, x, head + 0.02, 0, { health: 5, shield: 0 })
  world.projectiles.push(...[a, b].map((r, i) => ({ id: 900 + i, kind: 'charge' as const, owner: 1 - i, seq: -1, index: 0, x: r.x, y: r.y + 0.5, z: r.z, vx: 0, vy: 0, vz: 0, age: 10000, bounces: 0, stuck: -1, ox: 0, oy: 0, oz: 0 })))
  world.step([])
  assert.deepEqual([a.alive, b.alive], [false, false])
  assert.equal(world.rules.state.winner, -1)
  assert.deepEqual(world.rules.teamPoints, [0, 0])
  assert.equal(world.outcome, null)
  run(world, clock.look + clock.wait + 3)
  assert.ok(a.alive && b.alive && world.live)
})

test('two who hit each other and drown in the same step get the same', () => {
  for (const odd of [0, 1]) {
    const world = begin([0, 1]), { state } = world.rules, [a, b] = world.runners
    Object.assign(state, { drop: world.tick + 1 })
    run(world, 2 + odd)
    for (const [r, side] of [[a, -1], [b, 1]] as const) put(world, r.slot, 14 * side, sump + 0.02, 9 * side)
    while (a.water < 2 || b.water < 2) world.step([press(), press()])
    const from = world.tick
    for (const r of [a, b]) Object.assign(r, { health: vitals.health, shield: vitals.shield })
    world.hurt(a, 1, b, 'arc', 0, 0, 0); world.hurt(b, 1, a, 'arc', 0, 0, 0)
    for (let i = 0; i < 4000 && a.alive && b.alive; i++) world.step([press(), press()])
    assert.deepEqual([a.alive, b.alive], [false, false])
    assert.deepEqual(world.events.flatMap(e => e.type === 'death' ? [[e.slot, e.attacker, e.cause]] : []).sort(), [[0, 1, 'water'], [1, 0, 'water']])
    assert.ok(world.tick - from > credit, 'the water took long after the hit, and gave no shield back')
    assert.deepEqual(world.tally.map(t => [t.kills, t.deaths, t.streak]), [[1, 1, 0], [1, 1, 0]])
    assert.deepEqual(world.rules.points, [worth.kill, worth.kill])
  }
})

// The end of a round. Whoever hides, floats, hops or hangs has the same time, and a fight is worth more than any of it.
const jump = () => press({ buttons: Button.jump })
/** Two runners from the moment when the wheel lets go, each at a place and with a way to spend the time. Returns who took the round and the seconds since. */
function flood(places: [Point, Point], ways: [Way, Way], more: [Partial<World['runners'][number]>, Partial<World['runners'][number]>] = [{}, {}]) {
  const world = begin([0, 1]), { state } = world.rules
  world.items.length = 0
  Object.assign(state, { drop: world.tick + 1 })
  world.step([])
  assert.ok(state.fall)
  places.forEach((p, slot) => put(world, slot, p[0], p[1] + 0.02, p[2], { ride: -1, ...more[slot] }))
  const ends = [0, 0]
  while (!state.over) {
    world.step(world.runners.map((r, i) => r.alive ? ways[i](world, i) : null))
    world.runners.forEach((r, i) => { if (!r.alive && !ends[i]) ends[i] = (world.tick - state.fall) / TICK })
  }
  return { winner: state.winner, ends, seconds: (world.tick - state.fall) / TICK }
}
type Way = (world: World, slot: number) => Command | null
const still: Way = () => press(), hop: Way = () => jump()
/** Goes to the bridge in time and stays there. */
const stand: Way = (world, slot) => {
  const r = world.runners[slot]
  if (world.tick === world.rules.state.fall + clock.under - TICK) put(world, slot, 2 - 4 * slot, crown + 0.02, 0)
  return press({ yaw: r.yaw })
}
const drumTop: Point = [-1.9, head + 2.6, -10.3], weightTop: Point = [-weight.u, winch + deck.most, weight.s]
const hides: Record<string, Point> = { 'the head': [-8, head, 8], 'the drum': drumTop, 'the counterweight': weightTop, 'the step on the shelf': [-deck.u, head + 1.1, -11.5], 'the step at the back': [-(shaft.rear + 0.8), head + 1.1, -12] }

test('nobody waits out the flood, wherever they are and whatever they press', () => {
  const longest = (clock.under + 11.5 * TICK) / TICK
  for (const [name, place] of Object.entries(hides)) for (const [what, way] of [['stands', still], ['holds Space', hop]] as const) {
    const { ends, winner } = flood([place, [8, head, 8]], [way, still])
    assert.ok(ends[0] > 0 && ends[0] < longest, `${what} on ${name}: ${ends[0]} s`)
    assert.ok(winner !== 0, `${what} on ${name} and wins`)
  }
  // On a tether or in the air nobody is safe either.
  const { ends } = flood([[-8, head, 8], [8, head, 8]], [(world, slot) => { Object.assign(world.runners[slot], { y: 11, vy: 0 }); return press() }, still])
  assert.ok(ends[0] < longest, `in the air: ${ends[0]} s`)
})

test('hopping at the surface is swimming, and takes as much as swimming', () => {
  for (const place of [[-deck.u, -deck.most, 1], [-14, sump, -9], [-3, sump, 5]] as Point[]) {
    const quiet = flood([place, [8, head, 8]], [still, still]), hopping = flood([place, [8, head, 8]], [hop, still])
    assert.ok(hopping.ends[0] < quiet.ends[0] + 3, `${place}: ${hopping.ends[0]} s with Space and ${quiet.ends[0]} s without`)
    assert.equal(hopping.winner, 1)
  }
  // A floor under the feet ends it, also for somebody who never lets go of Space: up the ramp, onto the bridge, and still there.
  for (const lets of [false, true]) {
    const world = begin([0, 1]), { state } = world.rules, r = world.runners[0], path = [[-14, -9], [-8, -10], [-6.3, -1], [-1, 0]]
    Object.assign(state, { drop: world.tick + 1 }); world.step([])
    put(world, 0, -14, 0.02, 0, { ride: -1 }); put(world, 1, ...drumTop, { ride: -1 })
    let swam = false
    while (!state.over && r.alive) {
      swam ||= r.water >= 2
      if (path[0] && Math.hypot(path[0][0]! - r.x, path[0][1]! - r.z) < 1.8) path.shift()
      // Once there, they push against their own speed.
      const [x, z] = path[0] ?? [r.x - r.vx, r.z - r.vz], yaw = Math.round(Math.atan2(r.x - x!, r.z - z!) * 2 ** 20 / (2 * Math.PI))
      world.step([press({ yaw, forward: swam && (path.length || Math.hypot(r.vx, r.vz) > 0.2) ? 1 : 0, buttons: swam && !(lets && !path.length) ? Button.jump : 0 }), press()])
    }
    assert.ok(swam && r.alive, `drowned on the dry bridge ${lets ? 'without' : 'with'} Space`)
    assert.equal(state.winner, 0)
  }
  // The flooded ground is no floor. Whoever pushes off from it as the water gets deep and hangs on a tether still drowns.
  for (const wait of [0, 4, 9, 20]) {
    const world = begin([0, 1]), { state } = world.rules, r = world.runners[0]
    put(world, 0, -24, 0.01, 1.3, { tool: Tool.arc, toolNext: Tool.arc, owned: 1 | 1 << Tool.arc }); r.ammo[Tool.arc] = 140
    put(world, 1, ...drumTop)
    Object.assign(state, { drop: world.tick + 1 })
    let deep = 0, hung = 0, bitten = 0
    while (!state.last && r.alive) {
      if (r.water >= 2) deep ||= world.tick
      const age = deep ? world.tick - deep : -1
      world.step([press({ pitch: degrees(85), buttons: (age >= wait ? Button.jump : 0) | (age >= 30 ? Button.alt : 0) }), press()])
      if (r.tether) hung++
      if (world.events.some(e => e.type === 'hit' && e.slot === 0)) bitten ||= world.tick - deep
    }
    assert.ok(deep && hung > 100 && bitten && bitten < 70, `space after ${wait}: deep at ${deep}, ${hung} steps on the tether, first hit after ${bitten}`)
  }
  // Whoever climbs out loses nothing more.
  const world = begin([0, 1]), { state } = world.rules, r = world.runners[0]
  Object.assign(state, { drop: world.tick + 1 }); world.step([])
  put(world, 0, -14, sump + 0.02, -9); put(world, 1, 8, head + 0.02, 8)
  while (r.health + r.shield === vitals.health + vitals.shield) world.step([press(), press()])
  assert.equal(r.shield, vitals.shield - drown)
  put(world, 0, -8, head + 0.02, 8); run(world, 2 * TICK)
  assert.equal(r.shield, vitals.shield - drown)
})

test('the browser knows shield and wait in every step as the host does, however late the news arrives, and only the return waits for its word', () => {
  // Snapshots go out every four steps. The browser returns to the one that has just arrived and runs its own commands again, up to the present.
  const every = 4, blank = 28
  for (const delay of [0, 12, 24]) {
    const world = begin([0, 1, 0, 1]), { state } = world.rules, from = world.tick, at = (seconds: number) => from + seconds * TICK
    const sent = new Map<number, Uint8Array[]>(), commands = new Map<number, Command[]>(), browsers = [0, 1].map(slot => new Prediction(sim, [0, 1, 0, 1], {}, slot))
    const seen = { sooner: 0, later: 0, refill: 0, top: 0, capped: 0, deep: 0, held: 0, equal: 0 }, unknown = [0, 0], waits = [0, 0], shields = [0, 0], back = [0, 0], left = [0, 0]
    put(world, 0, 0, sump + 0.02, 4, { shield: 40, shieldWait: 700 }); put(world, 1, 0, sump + 0.02, -4, { shield: 40, shieldWait: 300 })
    const turn = (slot: number) => world.rules.rammed!(0, world.runners[slot], world), hit = (slot: number) => world.hurt(world.runners[slot], 15, null, 'machine', 0, 0, 0)
    const { step } = world.rules
    world.rules.step = w => { if (w.tick === at(4.5)) { hit(0); hit(1) } step(w) }
    const moved = (slot: number) => { unknown[slot] = world.tick }
    // One turn at rest each, a loss on both sides, and a turn in the middle of a move, which no browser can know of. The end of the hold comes on time for all.
    const plan = new Map<number, () => void>([
      [from, () => { state.drop = at(60) }], [at(0.5), () => drop(world, 2)], [at(7), () => turn(1)], [at(10.5), () => turn(0)], [at(14), () => { assert.ok(height(world, 0) === deck.most); drop(world, 3) }],
      [at(15), () => { assert.ok(height(world, 0) < deck.most - 0.1); turn(1); moved(0); moved(1) }], [at(20), () => { state.drop = at(24) }],
      // One waits on the head for the last stand. The other one is in the sump when it fills, and climbs out.
      [at(24.5), () => { put(world, 0, 8, head + 0.02, 8); moved(0) }], [at(36), () => { put(world, 1, -8, head + 0.02, 8); moved(1) }],
    ])
    const end = () => state.last && world.tick > state.last + TICK
    while (!end()) {
      plan.get(world.tick)?.()
      assert.ok(world.tick < at(60) && world.runners[0].alive && world.runners[1].alive)
      const now = [press(), press()]
      commands.set(world.tick + 1, now)
      world.step(now)
      for (const e of world.events) if (e.type === 'hit' && e.slot < 2) unknown[e.slot] = world.tick
      if (world.tick % every === 0) sent.set(world.tick, [0, 1].map(slot => packSnapshot({ ...capture(world), epoch: 1, visible: 1 << slot }, slot, world.rules.fields)))
      const news = sent.get(world.tick - delay)
      browsers.forEach((browser, slot) => {
        const r = world.runners[slot]
        if (news) {
          browser.restore(unpackSnapshot(news[slot], slot, world, new Map())!)
          for (let t = world.tick - delay + 1; t <= world.tick; t++) browser.run(commands.get(t)![slot])
        } else if (browser.tick) browser.run(now[slot])
        const more = r.shieldWait - waits[slot], before = shields[slot]
        if (waits[slot] && !r.shieldWait) { back[slot] = world.tick; left[slot] = before }
        waits[slot] = r.shieldWait; shields[slot] = r.shield
        // A hit, and what this test marks as moved, is news. Everything else has to be known before a word of it arrives.
        if (!browser.tick || !r.alive || unknown[slot] && world.tick < unknown[slot] + blank) return
        // Only the return itself waits for the word of the host, because a hit that is still on its way would put it off.
        if (!r.shieldWait && browser.self.shieldWait) {
          assert.ok(world.tick - back[slot] < delay + every, `slot ${slot}, ${delay} steps late: the shield is back for ${world.tick - back[slot]} steps`)
          assert.deepEqual([browser.self.shieldWait, browser.self.shield], [1, left[slot]])
          seen.held++
          return
        }
        assert.deepEqual([browser.self.shieldWait, browser.self.shield], [r.shieldWait, r.shield], `slot ${slot}, ${delay} steps late, ${(world.tick - from) / TICK} s`)
        seen.equal++
        if (more < -1 && r.shieldWait) seen.sooner++
        if (more > -1 && more < 10 && r.shieldWait > 1 && !state.fall) seen.later++
        if (r.shield > before) { if (r.shield > vitals.shield) seen.top++; else seen.refill++ }
        if (before > vitals.shield && r.shield === vitals.shield) seen.capped++
        if (r.water >= 2) seen.deep++
      })
    }
    for (const [what, n] of Object.entries(seen)) assert.ok(n > (what === 'capped' || what === 'held' ? 0 : 50), `${what}: ${n} steps`)
  }
})

test('deep water leaves a whole runner nine seconds at every height of the deck, and gives no shield back', () => {
  // The own deck at the bottom, level and at the top, where shields charge past full and return after half a second.
  for (const h of [-deck.most, 0, deck.most]) for (const shield of [vitals.shield, charge.most]) for (const phase of [0, 17, 41]) {
    const world = begin([0, 1]), { state } = world.rules, r = world.runners[0]
    Object.assign(state, { from: h, to: h, drop: world.tick + 1 })
    world.step([]); run(world, phase)
    put(world, 0, -14, sump + 0.02, -9, { shield, shieldWait: 0 }); put(world, 1, 8, head + 0.02, 8)
    let into = 0, before = 0
    while (r.alive) {
      // The sump is full long before the last stand, so nothing else takes life here.
      assert.ok(!state.last)
      before = r.shield
      world.step([press(), press()])
      if (into) assert.ok(r.shield <= before && r.shieldWait > 0, `the shield came back from ${before} to ${r.shield}`)
      if (!into && r.water >= 2) into = world.tick
    }
    assert.ok(Math.abs((world.tick - into) / TICK - 9) < 0.02, `deck at ${h}, shield ${shield}: ${(world.tick - into) / TICK} s`)
  }
})

test('the browser gives no shield back in deep water either, and both do four seconds after it', () => {
  // A prediction knows the state and runs everything but the step of the rules.
  for (const predicts of [false, true]) {
    const world = begin([0, 1]), { state } = world.rules, r = world.runners[0]
    Object.assign(state, { from: deck.most, to: deck.most, drop: world.tick + 1 })
    world.step([])
    while (waterAt(state, world.tick) < sump + 1.6) world.step([])
    put(world, 0, -14, sump + 0.02, -9, { shield: 60, shieldWait: 0 }); put(world, 1, 8, head + 0.02, 8)
    if (predicts) world.rules.step = () => {}
    world.step([press(), press()])
    const got = r.shield
    assert.ok(r.water >= 2 && got < 61)
    for (let i = 0; i < 2 * TICK; i++) { world.step([i < 1.5 * TICK && i % 90 < 45 ? jump() : press(), press()]); assert.ok(r.shield <= got && r.shieldWait > 0) }
    put(world, 0, -8, head + 0.02, 8)
    const out = world.tick, left = r.shield
    while (r.shield <= left) world.step([press(), press()])
    assert.ok(Math.abs((world.tick - out) / TICK - 4) < 0.05, `${(world.tick - out) / TICK} s`)
  }
})

test('a shot passes where the picture of the winch ends, and runners meet it as wide as its foot', () => {
  const space = spaceOf(sim, {}), hit = createTrace()
  const past = (z: number, y: number, blocks: number) => space.ray(hit, -3, y, z, 3, y, z, blocks).t === 1
  for (const side of [-1, 1]) {
    for (const blocks of [Blocks.shots, Blocks.sight]) {
      assert.ok(past(side * 2.62, winch + 1.5, blocks) && past(side * 2.62, winch + 0.4, blocks))
      assert.ok(!past(side * 2.55, winch + 1.5, blocks) && !past(side * 2.62, winch + 0.2, blocks))
    }
    // Slantwise over the corner, where a square end would still be in the way.
    assert.equal(space.ray(hit, side * 2, winch + 1.5, side * 1.35, side * -0.6, winch + 1.5, side * 3.82, Blocks.shots).t, 1)
    for (const y of [0.2, 1.5, 2.8]) assert.ok(!past(side * 2.68, winch + y, Blocks.runners) && past(side * 2.72, winch + y, Blocks.runners))
  }
})

test('two who hide get nothing, and whoever took a hit falls first', () => {
  for (const [name, ways] of Object.entries({ 'both stand': [still, still], 'both hold Space': [hop, hop], 'one of each': [still, hop] }) as [string, [Way, Way]][]) {
    const { winner, ends } = flood([[-8, head, 8], [8, head, -8]], ways)
    assert.equal(winner, -1, name)
    assert.equal(ends[0], ends[1], name)
  }
  // One hit that never came back decides it, for both sides alike. More shield than others from a high deck does not.
  assert.equal(flood([[-8, head, 8], [8, head, -8]], [still, still], [{ health: vitals.health - 20 }, {}]).winner, 1)
  assert.equal(flood([[-8, head, 8], [8, head, -8]], [still, still], [{}, { health: vitals.health - 20 }]).winner, 0)
  assert.equal(flood([[-8, head, 8], [8, head, -8]], [still, still], [{ shield: charge.most }, {}]).winner, -1)
})

test('a crew that holds the bridge alone outlives everybody who does not come, also with less life', () => {
  for (const [name, place] of Object.entries(hides)) for (const way of [still, hop]) {
    const there: Point = [-place[0], place[1], -place[2]]
    assert.equal(flood([place, there], [stand, way], [{ health: 40, shield: 0 }, {}]).winner, 0, name)
    assert.equal(flood([place, there], [way, stand], [{}, { health: 40, shield: 0 }]).winner, 1, name)
  }
  // Two who both stand on it lose life as everybody does.
  const { winner, ends } = flood([[-8, head, 8], [8, head, -8]], [stand, stand])
  assert.equal(winner, -1)
  assert.ok(ends[0] < (clock.under + 11.5 * TICK) / TICK)
  assert.ok(bridge.wide < 2 && bridge.long > 5)
})

test('the top of the bridge stays dry, and only who stands there has it', () => {
  assert.ok(crown > water.full + 0.1 && dry > 4)
  const world = begin([0, 1]), { state } = world.rules, r = world.runners[0]
  Object.assign(state, { drop: world.tick + 1 })
  put(world, 1, 12, head + 0.02, 8)
  while (!state.last || waterAt(state, world.tick) < water.full) { put(world, 0, -12, head + 0.02, 8, { health: vitals.health, shield: vitals.shield }); put(world, 1, 12, head + 0.02, 8, { health: vitals.health, shield: vitals.shield }); world.step([press(), press()]) }
  for (const [x, z, hold, wet] of [[0, 0, 1, 0], [-dry + 0.1, 1.5, 1, 0], [-bridge.long, 0, 0, 1], [-7, 0, 0, 1]] as const) {
    put(world, 0, x, crown + 0.02, z); run(world, TICK / 2)
    assert.deepEqual([state.hold, r.water], [hold, wet], `at ${x} ${z}`)
  }
})

test('when the wheel lets go the counterweights sink as well', () => {
  const world = begin(), { state } = world.rules
  for (let i = 0; i < 2; i++) drop(world, 1 + i * 2)
  run(world, clock.lag + travel(deck.most) + 5)
  assert.ok(topOf(state, 0, world.tick) > 12.9)
  Object.assign(state, { drop: world.tick + 1 })
  let last = topOf(state, 0, world.tick)
  for (let i = 0; i < 14 * TICK && !state.over; i++) { world.step([]); const top = topOf(state, 0, world.tick); assert.ok(top <= last && last - top < 2 / TICK); last = top }
  assert.equal(last, winch)
})

test('a loss of the own side has a word whenever the deck really rises, with the winch in either hand', () => {
  for (const crew of [2, 3, 4]) for (const lift of [-1, 0, 1]) for (let ember = 1; ember <= crew; ember++) for (let tide = 1; tide <= crew; tide++) for (const loss of [0, 1]) {
    if ((loss ? tide : ember) === crew) continue
    const world = begin(four.slice(0, crew * 2)), { state } = world.rules, now = [ember, tide], before = [ember, tide]
    before[loss]++
    // The great wheel stays out of it.
    state.drop += 60 * TICK
    for (const team of [0, 1]) for (let i = crew - 1; i >= before[team]; i--) drop(world, i * 2 + team)
    state.lift = lift
    run(world, clock.lag + 2 * travel(deck.most) + 5)
    const from = height(world, loss)
    drop(world, (before[loss] - 1) * 2 + loss)
    run(world, clock.lag + 2 * travel(deck.most) + 5)
    const text = news(loss, now, crew, lift), h = height(world, loss), what = `${before} to ${now}, winch ${lift}, seen by ${loss}: ${text}`
    assert.ok(h > from - 0.01, what)
    assert.equal(text, h - from < 0.01 ? '' : `Our deck rises${Math.abs(h) < 0.01 ? ' to level' : Math.abs(h - deck.most) < 0.01 ? ' to the top' : ''}. Shields return sooner`, what)
  }
})

test('a round does not start without anybody on one side, waits for them, and in the end the match belongs to those who stayed', () => {
  for (const back of [true, false]) {
    const world = begin([0, 1, 0, 1]), { rules } = world, { state } = rules
    for (const slot of [1, 3]) { drop(world, slot, 0); world.leave(slot) }
    until(world, 'round')
    assert.deepEqual(rules.teamPoints, [1, 0])
    run(world, clock.look + 2)
    assert.ok(world.live && state.away && state.gone === 1 && !state.begun, 'it waits')
    assert.ok(Math.abs((state.ends - world.tick) / TICK - clock.away / TICK) < 0.1, 'the clock shows how long')
    // Whoever stays may walk around, and does not lose anything by an accident.
    drop(world, 0); run(world, 5)
    assert.ok(world.runners[0].alive && state.away)
    run(world, 10 * TICK)
    assert.equal(world.outcome, null)
    if (back) {
      world.join(3); run(world, 3)
      assert.ok(!state.away && state.gone < 0 && !world.live && world.runners[3].alive, 'one of them is enough')
      run(world, clock.wait)
      assert.ok(world.live && state.begun)
      assert.deepEqual([state.ember, state.tide], [2, 1])
    } else {
      run(world, 21 * TICK)
      assert.deepEqual(world.outcome, { winner: 0 })
      assert.deepEqual(rules.teamPoints, [1, 0])
    }
  }
})

test('a body whose player left starts no round, whether they left with the round won or during the wait', () => {
  const world = begin([0, 1]), { rules } = world, { state } = rules
  drop(world, 1, 0)
  until(world, 'round')
  world.leave(0)
  run(world, clock.look + 2)
  assert.ok(state.away && state.gone === 0 && !world.runners[0].alive && world.runners[1].alive, 'the winner left')
  run(world, 10 * TICK)
  world.leave(1); world.join(0); run(world, 3)
  assert.deepEqual([state.gone, world.runners[0].alive], [1, true], 'one came back when the other had left')
  assert.ok(state.away - world.tick > clock.away - 5, 'and waits as long as anybody')
  world.join(1); run(world, 3)
  assert.ok(!state.away && world.runners.every(r => r.alive))
})

test('whoever comes back into a round stands on their deck as it is now, and stays out once the great wheel has let go', () => {
  for (const teams of [[0, 0, 1], [0, 0, 0, 0, 1, 1, 1]]) for (const lift of [1, -1]) for (const late of [2, 5]) {
    const world = begin(teams), { state } = world.rules, back = world.runners[1]!, other = teams.indexOf(1)
    teams.forEach((team, slot) => { if (team) drop(world, slot, 0) })
    // They leave while the picture of the victory is there, and the next round begins without them.
    until(world, 'round'); world.leave(1)
    run(world, clock.look + clock.wait + 3)
    assert.ok(state.begun && !back.alive)
    assert.ok(ramWinch(world, lift > 0 ? 0 : other))
    run(world, late * TICK); world.join(1); run(world, 1)
    const what = `${teams.join('')}, winch ${lift}, ${late} s: ${[back.x, back.y, back.z].join()} on ${height(world, 0)}`
    assert.ok(Math.abs(height(world, 0)) > 0.5, what)
    assert.ok(back.alive && Math.abs(back.y - height(world, 0)) < 0.1, what)
    for (let i = 0; i < 3 * TICK; i++) { world.step([]); assert.ok(back.alive && back.y > height(world, 0) - 0.05 && back.y < height(world, 0) + 0.3, what) }

    // Nobody comes in fresh for the last stand, nor into the picture of a victory. The next round has them again.
    world.kill(back, null, 'fall'); run(world, 1); until(world, 'round'); world.leave(1)
    run(world, clock.look + clock.wait + 3); until(world, 'drop')
    world.join(1); run(world, 2 * TICK)
    assert.ok(!back.alive && back.respawnLeft > TICK, 'the flood')
    teams.forEach((team, slot) => { if (team) drop(world, slot, 0) })
    until(world, 'round'); run(world, 5)
    assert.ok(!back.alive, 'the picture')
    run(world, clock.look + 2)
    assert.ok(back.alive && Math.abs(back.y - winch) < 0.1, 'the next round')
  }
})

test('whoever comes back never starts in the body of somebody else, also not of one whose player has left', () => {
  for (const place of [-1.6, 0, 1.6]) {
    const world = new World(sim, { teams: [0, 0, 0, 1], settings: {}, random: createRandom(3) }), [first, second, third] = world.runners
    world.leave(0); run(world, 2)
    assert.ok(!first!.alive && second!.alive && third!.alive)
    world.leave(1); Object.assign(second!, { z: place }); run(world, 2)
    world.join(0); run(world, 1)
    const gaps = [second!, third!].map(r => Math.hypot(r.x - first!.x, r.z - first!.z))
    assert.ok(first!.alive && gaps.every(gap => gap > 1.4), gaps.join())
  }
})

test('whoever returns when only kills count has room, sees where to go and gets on by holding forward', () => {
  const places = level.free!, spot = ({ at: [x, y, z] }: Spawn) => ({ x, y, z })
  assert.ok(places.length >= 16)
  for (const here of places) {
    const world = kills(), { space } = world, { at, at: [x, y, z], yaw } = here, a = yaw / 180 * Math.PI, hit = createTrace()
    for (const other of [...places, ...level.items]) if (other.at !== at) assert.ok(Math.hypot(...at.map((v, i) => v - other.at[i])) >= 1.4, `${at} is beside ${other.at}`)
    const r = put(world, 0, x, y + 0.02, z), eye = r.y + eyeHeight(r)
    assert.ok(fits(space, r, r.x, r.y, r.z, true), `room at ${at}`)
    space.ray(hit, x, eye, z, x - Math.sin(a) * 60, eye, z - Math.cos(a) * 60, Blocks.sight)
    assert.ok(hit.t * 60 > 12, `view of ${at}: ${(hit.t * 60).toFixed(1)} m`)
    // Eight open a round on these places, out of sight of each other. With two others in view of each, seven taken places leave one free out of 22.
    const seen = places.filter(o => o !== here && (space.shows(spot(here), spot(o)) || space.shows(spot(o), spot(here))))
    assert.ok(seen.length <= 2, `${at} sees ${seen.map(o => o.at).join(' and ')}`)
    for (let i = 0; i < 2 * TICK; i++) world.step([press({ yaw: degrees(yaw), forward: 1 })])
    const far = Math.hypot(r.x - x, r.z - z)
    assert.ok(r.alive && far > 10, `two seconds from ${at}: ${far.toFixed(1)} m`)
  }
})

test('when only kills count the decks stay level and the dock dry for a whole match, and shields return as everywhere', () => {
  const world = kills(), { rules } = world, out = structuredClone(world.space.machine)
  // Ten minutes, the overtime after them and some more.
  for (let tick = 0; tick <= 15 * 60 * TICK; tick += TICK / 4) {
    rules.machine(tick, out)
    for (const i of deckOf) assert.equal(out.poses[i].y, winch)
    assert.equal(out.water[0], water.dry)
  }
  // Also after the step at which the great wheel would let go.
  for (const tick of [2, clock.drop, clock.drop + 1, 10 * clock.drop]) for (const shieldWait of [0, 1, vitals.wait]) {
    const r = put(world, 0, 0, sump + 0.02, 4, { shield: shieldWait ? 40 : vitals.shield, shieldWait }), before = { ...r }
    rules.affect!(r, press(), tick)
    assert.deepEqual({ ...r }, before)
  }
})

test('everybody who just walks from a start comes through the door', () => {
  for (const spawn of level.spawns) {
    const world = begin([spawn.team, 1 - spawn.team]), r = put(world, 0, spawn.at[0], spawn.at[1] + 0.02, spawn.at[2])
    for (let i = 0; i < 4 * TICK; i++) world.step([press({ yaw: degrees(spawn.yaw), forward: 1 })])
    assert.ok(Math.abs(r.x) < shaft.wall - 1 && r.y > winch - 0.1, `from ${spawn.at} to ${[r.x, r.y, r.z]}`)
  }
})

test('whoever just follows the sign gets up to the winch, and to the head when everybody climbs', () => {
  // From every start with the own deck level, low and at the bottom, from the tunnel under the winch and from the rest of the sump.
  const low: Point[] = [[0, sump, 0], [8, sump, 0], [-8, sump, 0], [14.2, sump, 7], [14.2, sump, 0], [3, sump, 12.5], [33, sump, -12], [24, sump, -12.3]]
  const starts = [0, 1, 2].flatMap(steps => level.spawns.map(s => ({ steps, at: s.at }))).concat(low.map(at => ({ steps: 0, at })))
  for (const need of ['winch', 'bridge'] as const) for (const { steps, at } of starts) {
    const world = begin([0, 1]), guide = createGuide(), floor = need === 'winch' ? winch : head
    // The machine stands still while somebody walks, and the other one is out of the way.
    world.rules.step = () => {}
    put(world, 1, 0, crown + 0.02, 0, { grounded: true })
    const own = Math.sign(at[0]) || 1, h = -[0, deck.notch, deck.most][steps]!
    // The deck of Ember rides at the height in the state, the one of Tide as far on the other side.
    Object.assign(world.rules.state, { from: own < 0 ? h : -h, to: own < 0 ? h : -h })
    world.step([])
    const r = put(world, 0, at[0], at[1] + (at[1] === 0 ? h : 0) + 0.02, at[2], { grounded: true })
    let shown = 0, slow = 0, i = 0
    for (; i < 16 * TICK; i++) {
      const sign = guide.next(r, need)
      if (sign) shown++
      if (!sign && r.grounded) break
      // Nobody who sees a wall keeps running into it, so this one steps aside and jumps with all its energy when it does not get on.
      slow = Math.hypot(r.vx, r.vz) < 2 && i > 30 ? slow + 1 : Math.max(0, slow - 0.2)
      const aside = Math.floor(slow / 60) % 2 ? 50 : slow > 20 ? -50 : 0
      const yaw = sign ? Math.atan2(-(sign.x - r.x), -(sign.z - r.z)) * 180 / Math.PI + aside : 0
      world.step([press({ yaw: degrees((yaw + 720) % 360), forward: 1, buttons: slow > 10 && r.energy >= energy.full ? Button.jump : 0 })])
    }
    const from = `${need} from ${at} with the deck at ${h}: ended at ${[r.x, r.y, r.z].map(v => v.toFixed(1))} after ${(i / TICK).toFixed(1)} s`
    assert.ok(r.alive && r.y > floor - 1.4, from)
    if (process.env.SAY) console.log(from, shown)
  }
})

test('the sign for the way up is there only for whoever stands a floor too low, and does not jump about', () => {
  const guide = createGuide(), at = (x: number, y: number, z: number, more = {}) => ({ x, y, z, alive: true, grounded: true, ...more })
  assert.equal(guide.next(at(-26, 0, 0), 'winch'), null, 'on a level deck the winch itself is the sign')
  assert.ok(guide.next(at(-26, 0, 0), 'bridge'), 'and when everybody climbs, the ramp is')
  assert.equal(guide.next(at(3, winch, 3), 'winch'), null)
  assert.equal(guide.next(at(8, head, 8), 'bridge'), null)
  assert.equal(guide.next(at(0, sump, 0, { alive: false }), 'winch'), null)
  // Two people on both sides of the middle may read different signs, one who runs to and fro does not.
  const seen = new Set(Array.from({ length: 200 }, (_, i) => guide.next(at(Math.sin(i / 5) * 2, sump, 0), 'winch')!.way))
  assert.equal(seen.size, 1)
  // In the air it stays where it was.
  const y = guide.next(at(8, sump, 0), 'winch')!.y
  assert.equal(guide.next(at(8, sump + 1, 0, { grounded: false }), 'winch')!.y, y)
  assert.equal(guide.next(at(8, sump + 0.2, 0, { grounded: false, airborne: 10 }), 'winch')!.y, y)
  // Whoever swims has the ramp at their own height before them, and the bridge once they float over the last one.
  assert.ok(guide.next(at(14.2, 1.5, -4, { grounded: false, water: 2 }), 'bridge')!.y > y)
  assert.equal(guide.next(at(14.2, head - 0.5, 0, { grounded: false, water: 2 }), 'bridge'), null)
  assert.equal(ways.length, 10)
})

test('the sign waits at the end of a ramp for whoever hops up it', () => {
  const at = (x: number, y: number, z: number, more = {}) => ({ x, y, z, alive: true, grounded: true, ...more })
  for (const k of [-1, 1]) {
    // Tide's ramp from the sump, half way up and near its side. Then a hop of a metre and a half, five metres long.
    const guide = createGuide(), half = guide.next(at(15.8 * k, sump / 2, -6.5 * k), 'winch')!
    assert.deepEqual([half.x, half.z], [14.2 * k, -2 * k])
    for (let i = 1; i <= 10; i++) {
      const hop = guide.next(at(15.8 * k, sump / 2 + 0.3 * i, (-6.5 + i / 2) * k, { grounded: false, airborne: 8 * i }), 'winch')
      assert.deepEqual([hop!.x, hop!.z], [14.2 * k, -2 * k], `${i / 2} m into the hop`)
    }
    // Whoever falls off beside it is shown the way back.
    assert.notEqual(guide.next(at(18.5 * k, sump, -6.5 * k), 'winch')!.z, -2 * k)
  }
})

/** Somebody walks straight at the sign, never jumps, and turns to it only every so many steps. Returns the seconds it took, or 0. */
function followSign(world: World, slot: number, need: 'winch' | 'bridge', every: number, seconds: number, first = (_step: number): number | null => null) {
  const r = world.runners[slot]!, guide = createGuide()
  let yaw = r.yaw
  for (let i = 0; i < seconds * TICK; i++) {
    if (need === 'winch' ? Math.hypot(r.x, r.z) < 3.4 && Math.abs(r.y) < 1 : r.grounded && r.y > crown - 0.2 && Math.hypot(r.x, r.z) < 5) return i / TICK + 0.01
    const next = guide.next(r, need), [x, z] = next ? [next.x, next.z] : guide.onto(r, need)
    if (i % every === 0) yaw = degrees(Math.atan2(r.x - x, r.z - z) * 180 / Math.PI + 360)
    const own = first(i)
    world.step(world.runners.map(o => press(o === r ? { yaw: own ?? yaw, forward: 1 } : {})))
  }
  return 0
}

test('the sign stays on the bridge for whoever turns late and runs a little past its end', () => {
  for (const k of [1, -1]) {
    const guide = createGuide(), at = (x: number, z: number) => guide.onto({ x: x * k, y: head, z: z * k }, 'bridge')
    assert.notDeepEqual(at(6.8, 5), [0, 0], 'first the end of the bridge')
    assert.deepEqual(at(6.8, 1), [0, 0], 'then its middle')
    assert.deepEqual(at(6.2, -1.6), [0, 0], 'the straight way there still leads onto it')
    assert.notDeepEqual(at(6.2, -2.4), [0, 0], 'from here it would lead down the well')
    assert.notDeepEqual(at(6.8, -1.6), [0, 0], 'nobody is sent to the middle and back in turns')
  }
})

test('at the end of the ramp the sign goes round the corner in time, never rests on the wall behind it, and never goes back', () => {
  for (const every of [12, 24, 36]) for (const slot of [0, 1]) {
    const world = begin([0, 1]), r = world.runners[slot]!, guide = createGuide(), k = slot ? 1 : -1, places: string[] = []
    put(world, slot, 14.2 * k, winch + 0.02, 2.4 * k, { grounded: true })
    let yaw = r.yaw, rests = 0
    for (let i = 0; i < 3 * TICK; i++) {
      const next = guide.next(r, 'bridge'), [x, z] = next ? [next.x, next.z] : guide.onto(r, 'bridge')
      if (r.y > 2.5 && places.at(-1) !== `${x},${z}`) places.push(`${x},${z}`)
      if (Math.abs(x) > shaft.wall && Math.hypot(r.x - x, r.z - z) < 3.2) rests++
      if (i % every === 0) yaw = degrees(Math.atan2(r.x - x, r.z - z) * 180 / Math.PI + 360)
      world.step(world.runners.map(o => press(o === r ? { yaw, forward: 1 } : {})))
    }
    assert.ok(rests / TICK <= 0.2, `${rests / TICK} s`)
    assert.equal(new Set(places).size, places.length, places.join(' > '))
    assert.ok(r.y > head - 0.1 && Math.abs(r.x) < shaft.wall)
  }
})

test('whoever walks straight at the sign and steers late still gets there: a quarter of a turn wrong at the start, and from everywhere', () => {
  for (const every of [12, 24, 36]) {
    const winch: number[] = [], bridge: number[] = []
    for (const team of [0, 1]) for (const wrong of [0, -30, 30, -60, 60, -90, 90, 180]) for (const long of [1, 2.5]) {
      const world = begin([0, 1])
      winch.push(followSign(world, team, 'winch', every, 18, i => i < long * TICK ? degrees((team ? 90 : 270) + wrong + 360) : null))
      bridge.push(followSign(world, team, 'bridge', every, 9))
    }
    assert.deepEqual([winch.filter(t => !t).length, bridge.filter(t => !t).length], [0, 0], `steering every ${every} steps`)
  }
  // On every floor of one half, and half a turn does the other one.
  const world = begin([0, 1]), lost: string[] = []
  world.rules.step = () => {}
  for (const y of [sump, winch, head]) for (let x = -34; x <= 0; x += 3.4) for (let z = -13; z <= 13; z += 3.25) for (const need of ['winch', 'bridge'] as const) {
    put(world, 1, 33.4, winch + 0.02, 0, { grounded: true }); put(world, 0, x, y + 0.02, z, { grounded: true })
    const r = world.runners[0]!
    if (!world.space.sees(x, y + 0.2, z, x, y + 1.8, z)) continue
    run(world, 2)
    if (!r.alive || !r.grounded) { r.alive = true; continue }
    if (!followSign(world, 0, need, 24, 16)) lost.push(`${need} from ${[x, y, z].map(v => v.toFixed(1))} to ${[r.x, r.y, r.z].map(v => v.toFixed(1))}`)
  }
  assert.deepEqual(lost, [])
})

test('a duel has more time, and every loss brings the wheel closer, never closer than its notice', () => {
  for (const crew of [1, 2, 3, 4]) {
    const world = begin(four.slice(0, 2 * crew))
    assert.ok(Math.abs(until(world, 'drop') - wheelTime(crew) / TICK) < 0.05, `${crew} a side`)
  }
  assert.ok(wheelTime(1) > wheelTime(2) && wheelTime(2) === wheelTime(3) && wheelTime(3) === wheelTime(4))
  const world = begin(four.slice(0, 6)), { state } = world.rules, left = () => state.drop - world.tick, before = left()
  run(world, 2 * TICK); drop(world, 0); world.step([])
  assert.ok(Math.abs(left() - (before - 2 * TICK - clock.loss)) <= 1, 'one loss')
  assert.ok(Math.abs(state.ends - state.drop) <= 1, 'the clock at the top says so in the same step')
  // From here a loss leaves the notice and no less, and is heard at once.
  run(world, left() - clock.notice - 3 * TICK); drop(world, 1); world.step([])
  assert.equal(left(), clock.notice)
  assert.ok(names(world).includes('creak'))
  // Whoever falls after the notice changes nothing.
  run(world, 2 * TICK); const last = state.drop; drop(world, 2); world.step([])
  assert.equal(state.drop, last)
})

test('the line beside the panel says at once that a loss brought the flood closer, and only then', () => {
  const world = begin(four.slice(0, 6)), { state } = world.rules, hurry = createHurry()
  const watch = (steps: number) => { let told = 0; for (let i = 0; i < steps; i++) { world.step([]); if (hurry(state, world.tick)) told++ } return told }
  assert.equal(watch(2 * TICK), 0, 'a round that goes on says nothing')
  const left = () => Math.ceil((state.ends - world.tick) / TICK), before = left()
  drop(world, 0)
  assert.equal(watch(1), 1, 'in the step of the loss')
  assert.equal(before - left(), clock.loss / TICK)
  assert.equal(floodLine(true), 'The flood comes sooner')
  assert.ok(Math.abs(watch(5 * TICK) / TICK - 2.8) < 0.05)
  until(world, 'creak'); hurry(state, world.tick); drop(world, 1)
  assert.equal(watch(TICK), 0, 'after the notice a loss changes nothing')
  // The next round begins with more time again, and that is no news.
  for (const slot of [2, 4]) drop(world, slot)
  assert.equal(watch(clock.look + clock.wait + 2 * TICK), 0)
  assert.ok(state.begun && state.round === 1)
})

test('from the warning on whoever is below the head reads to climb, whoever is up there where to be and when, and the fallen what their crew needs', () => {
  const world = begin([0, 1, 0]), { rules } = world, { state } = rules, panel = new Page()
  panel.querySelectorAll = () => [0, 1].map(() => new Page()) as never
  const view = createPanel({ panel: panel as never, team: 0, names: ['0', '1', '2'], level, newsLine: () => () => () => {} })
  const sign = () => view.signs.filter(s => !s.hidden).map(s => s.text).join()
  const read = (y: number) => {
    put(world, 0, 9, y + 0.02, y === sump ? 0 : 9, { grounded: true }); put(world, 1, 0, crown + 0.02, 0, { grounded: true }); world.step([])
    view.update({ state, machine: world.space.machine, tick: world.tick, self: world.runners[0], runners: world.runners } as never)
    return panel.querySelector('b').textContent
  }
  assert.equal(read(sump), 'Flood when time runs out')
  assert.equal(rules.score!.ends, 'ends', 'the seconds are in the clock at the top')
  run(world, state.drop - clock.notice - world.tick + TICK)
  assert.equal(read(sump), 'Climb. Flood when time runs out'); assert.equal(read(winch), 'Climb. Flood when time runs out'); assert.equal(sign(), 'Climb')
  assert.equal(read(head), 'Flood when time runs out'); assert.equal(sign(), 'Bridge', 'a line names it soon')
  while (!state.fall) world.step([])
  run(world, TICK)
  assert.equal(read(winch), 'Follow the green line up'); assert.equal(read(head), 'Be on the bridge in time'); assert.equal(sign(), 'Bridge')
  // The one who fell still has a mate.
  put(world, 2, 0, crown + 0.02, 0, { grounded: true }); drop(world, 0)
  const watch = () => { world.step([]); view.update({ state, machine: world.space.machine, tick: world.tick, self: world.runners[0], runners: world.runners } as never); return panel.querySelector('b').textContent }
  assert.equal(watch(), 'We need the bridge in time')
  while (!state.last) { put(world, 1, 9, head + 0.02, 9, { grounded: true }); put(world, 2, 9, head + 0.02, -9, { grounded: true }); watch() }
  assert.equal(watch(), 'We need the bridge')
  put(world, 1, 0, crown + 0.02, 0, { grounded: true }); watch()
  assert.equal(watch(), 'They hold the bridge')
})

test('the sign leads out of the winch floor while the flood closes its doors, also whoever steers late and turns the wrong way first', () => {
  const late = 0.2 * TICK, lost: Record<number, string[]> = {}, chosen = { up: 0, door: 0 }
  let all = 0
  for (const after of [19, 22, 24]) {
    lost[after] = []; all = 0
    for (let x = -11; x <= 11; x += 2.75) for (let z = -12.5; z <= 12.5; z += 2.5) {
      const world = begin([0, 1]), { state } = world.rules, [r, other] = world.runners
      state.fall = state.drop = world.tick - after * TICK
      // One stands on the bridge, or the round would be over with the other one.
      put(world, 1, 0, crown + 0.02, 0, { ride: -1 }); put(world, 0, 0, crown + 0.02, 1, { ride: -1 }); world.step([])
      put(world, 0, x, Math.max(winch + 0.02, Math.min(2.2, world.space.machine.water[0]! - 1.4)), z, { ride: -1, grounded: false })
      if (!fits(world.space, r!, r!.x, r!.y, r!.z, true)) continue
      const guide = createGuide(), aims: number[] = [], near: boolean[] = []
      let dry = 0, out = false
      all++
      for (let i = 0; i < 13 * TICK && r!.alive && !out; i++) {
        const next = guide.next(r!, 'bridge'), [toX, toZ] = next ? [next.x, next.z] : guide.onto(r!, 'bridge')
        if (next) chosen[next.up ? 'up' : 'door']++
        aims.push(Math.atan2(r!.x - toX, r!.z - toZ) * 180 / Math.PI + 360); near.push(r!.water >= 1 && Math.hypot(r!.x - toX, r!.z - toZ) < 0.6)
        const yaw = i < late ? aims[0]! + 90 : aims[i - late]!
        world.step(world.runners.map(o => press(o === r ? { yaw: degrees(yaw), forward: near[Math.max(0, i - late)] ? 0 : 1, buttons: r!.water >= 2 ? Button.jump : 0 } : {})))
        assert.ok(other!.alive && !state.over || !r!.alive)
        dry = r!.water >= 2 ? 0 : dry + 1
        out = r!.y > head - 0.1 && dry > 2 * move.coyote
      }
      if (!out) lost[after]!.push([x, z].join())
    }
  }
  const text = `of ${all}: ` + JSON.stringify(lost)
  assert.ok(all > 60 && chosen.up && chosen.door, text)
  assert.equal(lost[19]!.length, 0, text)
  for (const after of [22, 24]) assert.ok(lost[after]!.length <= all * 0.05, text)
})

test('the sign glides to the next corner in a sixth of a second and then stands still', () => {
  const world = begin([0, 1]), { state } = world.rules, page = new Page()
  page.querySelectorAll = () => [0, 1].map(() => new Page()) as never
  const view = createPanel({ panel: page as never, team: 0, names: ['0', '1'], level, newsLine: () => () => () => {} })
  const look = (x: number, y: number, z: number, dt: number) => {
    put(world, 0, x, y, z, { grounded: true })
    view.update({ state, machine: world.space.machine, tick: world.tick, self: world.runners[0], runners: world.runners, dt } as never)
    const { x: sx, z: sz, ground } = view.signs!.find(sign => !sign.hidden)!
    assert.equal(ground, undefined, 'it leads round the corners of the own floor, so it needs no arrow to another one')
    return [sx, sz] as const
  }
  // From the aisle the way to the winch goes through the door beside it, and from that door straight on.
  const from = look(-9.6, winch, 10, 1), steps = Array.from({ length: 12 }, () => look(-9.6, winch, 1, 1 / 60))
  assert.ok(Math.hypot(...from) > 6); assert.deepEqual(steps.at(-1), [0, 0])
  const path = [from, ...steps].map(([x, z]) => Math.hypot(x, z)), leaps = path.slice(1).map((v, i) => path[i]! - v)
  assert.ok(leaps.every(leap => leap >= 0 && leap < path[0]! / 4), leaps.map(v => v.toFixed(2)).join(' '))
  assert.ok(path[7]! > 0 && path[10] === 0)
})

test('the sign stays over a corner on the way also for somebody close by, because nothing else shows it', () => {
  const world = begin([0, 1]), { state } = world.rules, page = new Page()
  page.querySelectorAll = () => [0, 1].map(() => new Page()) as never
  const view = createPanel({ panel: page as never, team: 0, names: ['0', '1'], level, newsLine: () => () => () => {} })
  const look = (x: number, y: number, z: number) => {
    put(world, 0, x, y, z, { grounded: true })
    view.update({ state, machine: world.space.machine, tick: world.tick, self: world.runners[0], runners: world.runners, dt: 1 } as never)
    const sign = view.signs!.find(sign => !sign.hidden)!
    return { ...sign, far: Math.hypot(sign.x - x, sign.z - z) }
  }
  const door = look(-9.6, winch, 5.5), wheel = look(-4, winch, 0)
  assert.ok(door.far < 7 && door.close, `the door to the winch, ${door.far.toFixed(1)} m away`)
  assert.ok(!wheel.close && Math.hypot(wheel.x, wheel.z) < 0.1, 'the wheel itself says enough')
  Object.assign(state, { fall: world.tick, ends: world.tick + 20 * TICK })
  for (const side of [-1, 1]) {
    // At the top of the ramp with the wall ahead, at the drum, and beside the end of the bridge.
    for (const [x, z] of [[12.4, 11.2], [9, 11.4], [7.2, 4.4]] as const) {
      const sign = look(side * x, head, side * z)
      assert.equal(sign.text, 'Bridge')
      assert.ok(sign.far < 8 && sign.close, `from ${[x, z]} the next corner is ${sign.far.toFixed(1)} m away`)
    }
    const goal = look(side * 4, crown, 0)
    assert.ok(goal.text === 'Bridge' && !goal.close && Math.hypot(goal.x, goal.z) < 0.1, 'whoever is on the bridge needs no sign over it')
  }
})

test('whoever is in deep water reads "Swim", also when no picture shows the steps in which they are deep in it', () => {
  /** Somebody who starts dry in the flood and goes from `go` seconds on, with Space as soon as the feet are wet. Two panels look, one every second step and one every fifth. */
  const swim = (x: number, y: number, z: number, go: number, most: number, shots = false) => {
    const world = begin([0, 1]), { state } = world.rules, [self, rival] = world.runners
    while (!state.begun) world.step([])
    Object.assign(state, { fall: world.tick, drop: world.tick }); world.step([])
    const eyes = [2, 5].map(every => {
      const page = new Page(); page.querySelectorAll = () => [0, 1].map(() => new Page()) as never
      return { every, page, blind: 0, view: createPanel({ panel: page as never, team: 0, names: ['0', '1'], level, newsLine: () => () => () => {} }) }
    })
    put(world, 0, x, y, z, { grounded: true })
    const seen = { swam: 0, wet: 0, blind: 0, wrong: 0 }
    for (let out = 0, adrift = false; world.tick < state.fall + most * TICK && self.alive;) {
      put(world, 1, 0, crown, 0, { grounded: true }); rival.health = 100
      const goes = world.tick >= state.fall + go * TICK
      world.step([press({ yaw: degrees(Math.atan2(self.x + 4.4, self.z - 3) * 180 / Math.PI), forward: goes ? 1 : 0, buttons: self.water >= 2 || (shots || goes && self.water) && world.tick % 12 < 6 ? Button.jump : 0 })])
      if (shots && world.tick % 24 === 0) world.hurt(self, 1, rival, 'riveter', 0, 0, 0)
      // What the rules ask in every step.
      out = self.water >= 2 ? 0 : out + 1
      adrift = self.water >= 2 || adrift && (self.airborne > move.coyote + 1 || out < 2 * move.coyote)
      if (adrift) seen.swam++
      if (self.water) seen.wet++
      for (const eye of eyes) {
        for (const e of world.events) eye.view.event!(e, { state, self } as never)
        if (world.tick % eye.every) continue
        eye.view.update({ state, machine: world.space.machine, tick: world.tick, self, runners: world.runners, dt: eye.every / TICK } as never)
        const says = /^Swim/.test(eye.page.querySelector('b').textContent)
        eye.blind = adrift && !says ? eye.blind + eye.every : 0
        seen.blind = Math.max(seen.blind, eye.blind)
        if (says && !adrift) seen.wrong++
      }
    }
    return seen
  }
  for (const [x, y, z, go] of [[-3, sump, -9, 17], [-4, winch, -4, 8], [-9.6, winch, 0, 17]] as const) {
    const seen = swim(x, y, z, go, 27)
    assert.ok(seen.swam > 2 * TICK, `from ${[x, y, z]} they swim`)
    assert.ok(seen.blind < 0.2 * TICK, `from ${[x, y, z]} another line stood there for ${(seen.blind / TICK).toFixed(2)} s`)
  }
  // Somebody under fire who hops over a floor with little water on it is not swimming.
  const { swam, wet, wrong } = swim(-9, winch, 9, 99, 20.5, true)
  assert.ok(wet > TICK / 4, 'the water is over their feet at times')
  assert.deepEqual([swam, wrong], [0, 0])
})

test('news of the water that comes late sends nobody back to swimming who stands on dry ground', () => {
  const world = begin([0, 1]), { state } = world.rules, page = new Page()
  while (!state.begun) world.step([])
  Object.assign(state, { fall: world.tick, drop: world.tick }); world.step([])
  page.querySelectorAll = () => [0, 1].map(() => new Page()) as never
  const view = createPanel({ panel: page as never, team: 0, names: ['0', '1'], level, newsLine: () => () => () => {} })
  let { tick } = world
  const swims = (water: number, airborne: number, bite = 0) => {
    const self = { ...world.runners[0]!, y: head, water, airborne, grounded: !airborne }
    if (bite) view.event!({ type: 'hit', slot: 0, cause: 'water', tick: bite } as never, { state, self } as never)
    view.update({ state, machine: world.space.machine, tick: tick += 2, self, runners: world.runners, dt: 2 / TICK } as never)
    return /^Swim/.test(page.querySelector('b').textContent)
  }
  assert.ok(swims(2, 9))
  const bite = tick
  for (let i = 0; i < 3 * move.coyote; i++) swims(0, 0)
  assert.equal(swims(0, 0), false)
  assert.equal(swims(0, 0, bite), false)
  assert.equal(swims(0, 30, bite), false, 'also not in a jump from there')
  assert.equal(swims(1, 30, tick + 1), true, 'a new bite counts at the surface')
})

test('before a round a player reads what helps their crew, or what the water did to them in the last one', () => {
  const duel = 'Beat them, or climb to the bridge before the flood', crews = 'Be the last team standing. Losing teammates can lift your deck'
  const climb = 'The water took you. Climb the green ramps sooner', hold = 'The water took you. Hold the bridge with no rival on it'
  /** A match with the panel of some players, who see every step. `read` is what they read now, in the countdown. */
  const play = (teams: number[], away: number[] = []) => {
    const world = new World(sim, { teams, settings: { rounds: 9 }, random: createRandom(3), countdown: 2 * TICK }), { rules } = world, { state } = rules
    for (const slot of away) world.leave(slot)
    const screen = (slot: number) => {
      const panel = new Page()
      panel.querySelectorAll = () => [0, 1].map(() => new Page()) as never
      const view = createPanel({ panel: panel as never, team: teams[slot]!, names: teams.map(String), level, newsLine: () => () => () => {} })
      const look = () => {
        const frame = { state, machine: world.space.machine, tick: world.tick, self: world.runners[slot], runners: world.runners.filter(r => r.alive) } as never
        for (const e of world.events) view.event(e, frame)
        view.update(frame)
      }
      look()
      return { view, look }
    }
    const screens = new Map(teams.flatMap((_, slot) => away.includes(slot) ? [] : [[slot, screen(slot)] as const]))
    const on = (steps: number) => { for (let i = 0; i < steps; i++) { world.step([]); for (const s of screens.values()) s.look() } }
    on(1)
    return {
      world, state, on,
      join(slot: number) { world.join(slot); screens.set(slot, screen(slot)) },
      read: (slot: number) => { assert.equal(world.live, false, 'a countdown'); return screens.get(slot)!.view.goal },
      /** Ends the wait before a round. */
      start() { while (!state.begun) on(1) },
      /** Runs until the countdown of the next round. */
      next() { while (state.begun) on(1) },
      shoot(victim: number, by: number) { world.kill(world.runners[victim]!, world.runners[by]!, 'riveter'); on(1) },
      /** Puts somebody there again and again until `when`. */
      stay(slot: number, x: number, y: number, when: () => boolean) { while (!when()) { if (world.runners[slot]!.alive) put(world, slot, x, y + 0.02, 0, { grounded: true }); on(1) } },
    }
  }

  const one = play([0, 1])
  assert.deepEqual([one.read(0), one.read(1)], [duel, duel], 'before the first round')
  // Slot 0 stays in the sump and drowns long before the last stand.
  one.start(); one.stay(1, 0, crown, () => !one.world.runners[0]!.alive)
  assert.equal(one.state.last, 0); assert.ok(one.state.fall)
  one.next()
  assert.deepEqual([one.read(0), one.read(1)], [climb, duel])
  // Shot in the next one, so the ordinary sentence is back.
  one.start(); one.shoot(0, 1); one.next()
  assert.deepEqual([one.read(0), one.read(1)], [duel, duel])
  // The water takes both of these in the last stand. One never left the winch, the other one was up in time and let somebody else have the bridge.
  for (const [y, sentence] of [[winch, climb], [head, hold]] as const) {
    one.start()
    while (!one.state.over) {
      if (one.world.runners[0]!.alive) put(one.world, 0, 9, y + 0.02, 9, { grounded: true })
      put(one.world, 1, 0, crown + 0.02, 0, { grounded: true })
      one.on(1)
    }
    assert.ok(one.state.last, 'the last stand')
    one.next()
    assert.deepEqual([one.read(0), one.read(1)], [sentence, duel])
  }
  // Up in time, but off again before the last stand. The ramps were not what went wrong.
  one.start(); one.stay(0, 9, head, () => one.state.fall > 0 && one.world.tick > one.state.fall + TICK); put(one.world, 0, 0, sump + 0.02, 9, { grounded: true })
  one.stay(1, 0, crown, () => !one.world.runners[0]!.alive)
  assert.equal(one.state.last, 0); one.next()
  assert.deepEqual([one.read(0), one.read(1)], ['The water took you. Stay up on the tower', duel])
  // Up during the warning already, and down again before the wheel lets go.
  one.start(); one.stay(0, 9, head, () => climbing(one.state, one.world.tick) && one.world.tick > one.state.drop - TICK); assert.equal(one.state.fall, 0)
  one.stay(0, 0, sump, () => one.state.fall > 0); one.stay(1, 0, crown, () => !one.world.runners[0]!.alive)
  assert.equal(one.state.last, 0); one.next()
  assert.deepEqual([one.read(0), one.read(1)], ['The water took you. Stay up on the tower', duel])
  // Whoever lives through a round is not told about an older one.
  one.start(); one.shoot(1, 0); one.next()
  assert.deepEqual([one.read(0), one.read(1)], [duel, duel])

  const three = play([0, 1, 0, 1])
  assert.deepEqual([0, 1, 2, 3].map(three.read), [crews, crews, crews, crews])
  three.start(); three.world.leave(3); three.shoot(3, 0); three.shoot(1, 0); three.next()
  assert.deepEqual([three.read(0), three.read(1), three.read(2)], [crews, duel, crews], 'two against one')

  const late = play([0, 1, 0, 1], [2])
  assert.deepEqual([late.read(0), late.read(1)], [duel, crews])
  late.start(); late.on(3 * TICK); late.join(2); late.on(TICK); late.shoot(0, 1); if (!late.state.over && late.world.runners[2]!.alive) late.shoot(2, 1); late.next()
  assert.deepEqual([late.read(0), late.read(2)], [crews, crews], 'whoever joins in the middle')
})

test('a word that comes late says nothing that the round has overtaken, and at the end the result stands alone', () => {
  const plates: Record<string, { text: string; until: number }> = {}, world = begin(four), { rules } = world, { state } = rules, panel = new Page()
  panel.querySelectorAll = () => [0, 1].map(() => new Page()) as never
  const view = createPanel({ panel: panel as never, team: 0, names: four.map(String), level, newsLine: () => (text, about = -1, tint = '') => {
    const plate = plates[place(text, 0, ['a', 'b'], about, tint).side] = { text, until: world.tick + 2.8 * TICK }
    return () => { plate.until = 0 }
  } })
  type Word = { type: 'map'; name: string; tick: number }
  const kept: Word[] = [], frame = () => ({ state, machine: world.space.machine, tick: world.tick, self: world.runners[0], runners: world.runners }) as never
  const read = () => Object.values(plates).filter(p => p.until > world.tick).map(p => p.text).sort()
  /** Plays on. Words whose name is in `lose` do not arrive, and `late` brings one of them. */
  const on = (steps: number, lose = /^$/) => { for (let i = 0; i < steps; i++) { world.step([]); for (const e of world.events) if (e.type === 'map' && lose.test(e.name)) kept.push(e as Word); else view.event(e, frame()); view.update(frame()) } }
  const late = (name: string) => { const e = kept.findLast(e => e.name === name)!; assert.ok(e, name); view.event(e as never, frame()); view.update(frame()); return read() }
  const clear = () => { for (const plate of Object.values(plates)) plate.until = 0 }

  // We have lost two before the word of the first loss arrives.
  on(1); drop(world, 2); on(1, /^weight/)
  assert.deepEqual(late('weight.ember'), ['Our deck rises. Shields return sooner'], 'at once'); clear()
  drop(world, 4); on(1); clear()
  assert.deepEqual(late('weight.ember'), [], 'one more has fallen')
  // The last fall ends the round.
  for (const slot of [1, 3, 5, 7]) drop(world, slot); on(3, /round/); clear()
  assert.ok(state.over)
  assert.deepEqual(late('round'), ['The round is ours'])
  // The next one has begun, and nothing of the last one is of use.
  while (state.over || !state.begun) on(1); clear()
  for (const name of ['round', 'weight.ember']) assert.deepEqual(late(name), [], name + ' of the round before')
  // Another word stands there when the round ends. It goes, whichever side the result stands on.
  drop(world, 2); on(2)
  assert.deepEqual(read(), ['Our deck rises. Shields return sooner'])
  for (const slot of [0, 4, 6]) drop(world, slot); on(3)
  assert.deepEqual(read(), ['The round is theirs'])
  // Whoever is in deep water in that moment reads the result as well.
  while (state.over || !state.begun) on(1); while (!state.fall) on(1); clear()
  while (world.space.machine.water[0]! < winch) { for (const { slot } of world.runners) put(world, slot, 0, crown + 0.02, slot - 3.5, { grounded: true }); on(1) }
  put(world, 0, 0, sump + 1, 9); for (const slot of [1, 3, 5, 7]) drop(world, slot); on(3)
  assert.ok(world.runners[0]!.water >= 2)
  assert.deepEqual(read(), ['The round is ours'])
})

test('whoever comes back too late for this round reads why they wait', () => {
  const world = begin(four), { state } = world.rules, says: string[] = []
  const join = (slot: number) => {
    const panel = new Page(); panel.querySelectorAll = () => [0, 1].map(() => new Page()) as never
    const view = createPanel({ panel: panel as never, team: four[slot]!, names: four.map(String), level, newsLine: () => text => { says.push(text); return () => {} } })
    return (steps: number) => { for (let i = 0; i < steps; i++) { world.step([]); view.update({ state, machine: world.space.machine, tick: world.tick, self: world.runners[slot], runners: world.runners } as never) } return says.splice(0) }
  }
  drop(world, 2); world.leave(2); for (const slot of [1, 3, 5, 7]) drop(world, slot)
  until(world, 'round'); while (!state.begun) world.step([])
  until(world, 'drop'); world.join(2)
  const back = join(2)
  assert.deepEqual(back(2 * TICK), ['The flood has begun'], 'once')
  // Whoever fell in this round is told so by the screen of their death.
  const fell = join(0); fell(1); drop(world, 0)
  assert.deepEqual(fell(TICK), [])
  for (const slot of [4, 6]) drop(world, slot)
  back(3); assert.ok(state.over && !world.runners[2]!.alive)
  while (!world.runners[2]!.alive) assert.deepEqual(back(1), [])
})

test('nobody is ever asked for two things that exclude each other: first the winch counts, and from the warning on only the way up', () => {
  const winchOnly = /^Winch$|^Lift our deck$|leads up to the winch/, upOnly = /Climb|Swim|Follow the green|[Bb]ridge$|on the bridge|Hold the bridge|off the bridge|Take it back/
  const seen = { winch: 0, up: 0, prompt: 0, hint: 0, cut: 0, last: 0, fallen: 0 }
  for (const seed of [1, 2, 3, 4]) {
    const teams = four.slice(0, seed > 2 ? 4 : 6), world = begin(teams), { rules } = world, { state } = rules, random = createRandom(seed)
    const views = [0, 1].map(own => {
      const plates: Record<string, { text: string; until: number }> = {}, panel = new Page()
      panel.querySelectorAll = () => [0, 1].map(() => new Page()) as never
      const view = createPanel({ panel: panel as never, team: own, names: teams.map(String), level, newsLine: () => (text, about = -1, tint = '') => {
        const plate = plates[place(text, own, ['a', 'b'], about, tint).side] = { text, until: world.tick + 2.8 * TICK }
        return () => { plate.until = 0 }
      } })
      return { own, view, plates, panel }
    })
    let later = 0, turn = -1
    const { step } = rules
    // A Ram lands inside a step, before the rules have their turn.
    rules.step = w => { if (turn >= 0 && w.runners[turn].alive) rules.rammed!(0, w.runners[turn], w); turn = -1; step(w) }
    while (state.round < 5 && !world.outcome) {
      const alive = world.runners.filter(r => r.alive), someone = alive[Math.floor(random() * alive.length)]
      if (world.live && someone) {
        if (random() < 1 / ((state.round % 2 ? 50 : 7) * TICK) || world.tick === later && state.round % 2 === 0) { later = 0; drop(world, someone.slot) }
        if (random() < 1 / (3 * TICK)) turn = someone.slot
        if (random() < 1 / (4 * TICK)) {
          const y = state.fall ? head : [sump, winch, head][Math.floor(random() * 3)]!
          put(world, someone.slot, (random() - 0.5) * 6, y + 0.05, 8.6)
          // A loss a second later can bring the warning while the word about the ramp still stands.
          if (y === sump) later = world.tick + TICK
        }
      }
      world.step([])
      for (const { own, view, plates, panel } of views) {
        const frame = { state, machine: world.space.machine, phase: 'live', time: 0, tick: world.tick, targets: rules.targets, points: rules.points, teamPoints: rules.teamPoints, self: world.runners[own], runners: world.runners } as never
        const stood = plates.us?.until > world.tick && plates.us.text.startsWith('A ramp')
        for (const e of world.events) view.event(e, frame)
        view.update(frame)
        const news = Object.values(plates).filter(p => p.until > world.tick).map(p => p.text), offer = view.prompt(0, frame)
        const asks = [panel.querySelector('b').textContent, ...news, ...view.signs.filter(s => !s.hidden).map(s => s.text!), ...offer ? [offer] : []]
        const winches = asks.filter(text => winchOnly.test(text)), ups = asks.filter(text => upOnly.test(text)), up = climbing(state, world.tick)
        assert.ok(!winches.length || !ups.length, `${own}: ${asks.join(' + ')}`)
        assert.ok(!up || !winches.length, `after the warning: ${asks.join(' + ')}`)
        assert.ok(up || state.over || !ups.length, `before the warning: ${asks.join(' + ')}`)
        if (winches.length) seen.winch++
        if (ups.length) seen.up++
        if (offer) seen.prompt++
        if (news.some(text => text.startsWith('A ramp'))) seen.hint++
        if (stood && up) seen.cut++
        // Signs are for the living, and so is every order.
        if (!world.runners[own].alive && up) { seen.fallen++; assert.doesNotMatch(panel.querySelector('b').textContent, /Climb|Swim|Follow|^Be |^Get|^Onto|Take it back/) }
        if (state.last) seen.last++
      }
      // Bots go where the signs send people.
      if (world.tick % 30 === 0) for (const r of world.runners) if (r.alive && climbing(state, world.tick)) assert.ok(rules.goals(world, r).every(goal => goal.act !== 'ram' && goal.y >= head))
    }
  }
  for (const [what, n] of Object.entries(seen)) assert.ok(n > 0, `${what}: ${JSON.stringify(seen)}`)
})

test('without anybody on the other side a round goes on until the water ends it', () => {
  const world = begin([0]), from = world.tick
  assert.ok(until(world, 'round') * TICK > wheelTime(1))
  assert.ok(world.tick - from < wheelTime(1) + clock.under + 12 * TICK)
})

test('a snapshot of the state is enough to predict the machine', () => {
  const world = begin(four, { rounds: 7 }), random = createRandom(5), { rules } = world
  let seen = 0
  for (let i = 0; i < 260 && !world.overAt; i++) {
    if (world.live && !rules.state.over) {
      if (random() < 0.25) drop(world, Math.floor(random() * 8))
      if (random() < 0.3) { const slot = world.runners.findIndex(r => r.alive); if (slot >= 0) ramWinch(world, slot) }
    }
    run(world, Math.floor(random() * 300))
    const copy = sim.rules({ settings: { rounds: 7 }, slots: 8, level, random: () => 0 })
    for (const [name, step] of Object.entries(rules.fields)) copy.state[name] = Math.round(rules.state[name] / step) * step
    assert.deepEqual(copy.state, rules.state)
    const machine = { poses: level.movers.map(() => ({ x: 0, y: 0, z: 0, yaw: 0 })), water: [0] }
    // Out of order, as a correction does it.
    for (const ahead of [90, 1, 40, 0]) copy.machine(world.tick + ahead, machine)
    assert.deepEqual(machine, world.space.machine)
    const before = JSON.stringify(rules.state)
    for (let n = 0; n < 60; n++) {
      world.step([])
      if (JSON.stringify(rules.state) !== before) break
      copy.machine(world.tick, machine)
      assert.deepEqual(machine, world.space.machine)
      seen++
    }
  }
  assert.ok(seen > 5000, 'steps compared: ' + seen)
})

for (const mode of [undefined, 'team-deathmatch']) test(`${mode ?? 'Counterweight'} keeps even an eight-person crew on its own deck, including later rounds`, () => {
  for (const team of [0, 1]) for (let size = 4; size <= 8; size++) for (let other = 0; other <= 8 - size; other++) {
    const teams = [...Array(size).fill(team), ...Array(other).fill(1 - team)]
    const world = new World(simFor(sim, mode), { teams, settings: {}, random: createRandom(3) })
    for (const round of [1, 2]) {
      if (round === 1) world.step([])
      else world.restart(clock.wait)
      const original = [0, 0]
      for (const r of world.runners) {
        const what = `${size} against ${other}, round ${round}, slot ${r.slot} at ${r.x},${r.z}`
        assert.ok(r.alive && fits(world.space, r, r.x, r.y, r.z, true), what)
        assert.ok(Math.abs(r.x - (r.team ? deck.u : -deck.u)) < deck.long && Math.abs(r.z) < deck.wide, what)
        if (level.spawns.some(s => Math.hypot(s.at[0] - r.x, s.at[2] - r.z) < 0.01)) original[r.team]++
        for (const o of world.runners) if (o !== r) {
          assert.ok(Math.hypot(r.x - o.x, r.z - o.z) > 1.4, what)
          if (o.team !== r.team) assert.ok(!world.space.shows(r, o), what)
        }
      }
      assert.deepEqual([original[team], original[1 - team]], [4, other])
    }
  }
})

test('a fifth runner joining a moving deck gets a free place at its current height', () => {
  for (const team of [0, 1]) {
    const world = new World(sim, { teams: [...Array(5).fill(team), ...Array(3).fill(1 - team)], settings: {}, random: createRandom(3), countdown: 2 })
    world.leave(0); run(world, clock.lag + TICK)
    world.join(0); world.step([])
    const [back, ...others] = world.runners
    assert.ok(height(world, team) < -1 && back.alive && Math.abs(back.y - height(world, team)) < 0.1)
    assert.ok(others.every(r => Math.hypot(back.x - r.x, back.z - r.z) > 1.4))
  }
})

test('the panel shows every living runner from the countdown through the first loss and the next round', () => {
  for (const team of ['ember', 'tide']) for (const size of [5, 6, 7, 8]) {
    const m = match(size, sim.id)
    delete m.gameSettings.bots
    for (const player of m.players) player.team = team
    const slots = slotsFor(m, sim), teams = slots.map(s => s.team)
    assert.deepEqual([slots.length, slots.filter(s => s.bot).length], [8, 8 - size])
    const world = new World(sim, { teams, settings: {}, random: createRandom(3), countdown: 2 })
    const panel = Object.assign(new Page(), { innerHTML: '' })
    // Let the panel address exactly the silhouettes it drew on each deck.
    const rows: Record<string, string>[][] = []
    panel.querySelectorAll = () => panel.innerHTML.split('class="deck"').slice(1).map(text => {
      const block = new Page()
      const people = Array.from(text.matchAll(/class="one"/g), () => {
        const attributes: Record<string, string> = {}
        return { attributes, setAttribute(key: string, value: string) { attributes[key] = value } }
      })
      rows.push(people.map(p => p.attributes))
      block.querySelectorAll = () => people as never
      return block
    }) as never
    const own = size === 8 ? teams[0] : 0
    const view = createPanel({ panel: panel as never, team: own, names: slots.map(s => s.name), level, newsLine: () => () => () => {} })
    const read = () => {
      const runners = world.runners.filter(r => r.team === own)
      view.update({ state: world.rules.state, machine: world.space.machine, tick: world.tick, self: runners[0], runners } as never)
      return rows.map(row => row.filter(p => p.visibility !== 'hidden').map(p => p.class))
    }
    const expected = (lost = false) => {
      const big = Array(size).fill('one'), small = Array(8 - size).fill('one')
      if (lost) big[size - 1] = 'one out'
      return teams[0] === own ? [big, small] : [small, big]
    }
    world.step([]); assert.deepEqual(read(), expected())
    run(world, 2); assert.deepEqual(read(), expected())
    drop(world, 1); world.step([]); assert.deepEqual(read(), expected(true))
    for (const r of world.runners) if (r.team === teams[0] && r.alive) drop(world, r.slot)
    run(world, clock.look + 1)
    assert.equal(world.rules.state.round, 1)
    assert.deepEqual(read(), expected())
  }
})

test('one or two on a side start at the front of their deck, out of sight, and have cover beside them before anybody can come', () => {
  for (const [ember, tide] of [[1, 1], [2, 1], [2, 2], [3, 2], [4, 4]]) {
    const world = begin(four.filter((_, i) => i % 2 ? i >> 1 < tide : i >> 1 < ember)), small = ember <= few && tide <= few
    const starts = world.runners.map(r => [r.x, r.z] as const), at = world.runners.map(r => [r.x, r.y + eyeHeight(r), r.z] as const)
    for (const [i, r] of world.runners.entries()) {
      const what = `${ember} against ${tide}, runner ${i} at ${starts[i]}`
      assert.equal(Math.abs(r.x) < deck.u - deck.long + 1, small, what)
      assert.ok(r.team ? r.x > 0 : r.x < 0, what)
      assert.ok(!starts.some(([x, z], n) => n !== i && Math.hypot(x - r.x, z - r.z) < 1.4), `${what} has room`)
      for (const [n, o] of world.runners.entries()) if (o.team !== r.team) for (const y of [0.3, 1, 1.7]) assert.ok(!world.space.sees(...at[i]!, starts[n]![0], y, starts[n]![1]), `${what} sees ${n}`)
    }
    if (!small) continue
    // Everybody runs and hops straight at the winch, as fast as it goes. For two seconds nobody sees a start of the others.
    for (let i = 0; i < 2 * TICK; i++) {
      world.step(world.runners.map(r => press({ yaw: degrees(r.team ? 90 : 270), forward: 1, buttons: i % 40 < 3 ? Button.jump : 0 })))
      for (const r of world.runners) for (const [n, [x, z]] of starts.entries()) if (world.runners[n]!.team !== r.team) assert.ok(!world.space.sees(r.x, r.y + eyeHeight(r), r.z, x, 1, z), `a start seen after ${i / TICK} s`)
    }
    // From wherever on the floor of the winch somebody can be by then and see such a start, two and a half metres to the side are out of sight.
    for (const [n, [x, z]] of starts.entries()) for (let u = 3; u <= shaft.wall; u++) for (let s = -6; s <= 6; s++) {
      const eye = [(world.runners[n]!.team ? -1 : 1) * u, 1.62, s] as const, seen = (dz: number) => [0.3, 1, 1.7].some(y => world.space.sees(...eye, x, y, z + dz))
      if (seen(0)) assert.ok(!seen(2.5) || !seen(-2.5), `the start at ${x}, ${z} has no cover from ${eye}`)
    }
  }
})

test('few on a side meet beside the winch and on the bridge, and no goal tells where a rival is', () => {
  for (const teams of [four.slice(0, 2), four.slice(0, 4), four]) {
    // Two worlds, and in the second one the rivals of Ember stand somewhere else.
    const worlds = [begin(teams), begin(teams)], [world, twin] = worlds as [World, World], { state } = world.rules, small = teams.length <= 2 * few
    const goals = (w: World) => w.runners.map(r => w.rules.goals(w, r).map(g => ({ ...g })))
    const compare = () => {
      for (const r of twin.runners) if (r.team) put(twin, r.slot, 33.4, winch + 0.02, (r.slot - 4) / 2, { grounded: true })
      assert.ok(twin.runners.every(r => r.alive))
      assert.deepEqual(goals(world).filter((_, i) => !world.runners[i]!.team), goals(twin).filter((_, i) => !twin.runners[i]!.team))
    }
    const on = (steps: number) => { for (const w of worlds) run(w, steps) }
    on(2 * TICK); compare()
    const places = goals(world).map(list => list.find(g => g.act === 'hold')!)
    if (small) for (let i = 0; i < teams.length; i += 2) assert.deepEqual([places[i]!.x, places[i]!.y, places[i]!.z], [places[i + 1]!.x, places[i + 1]!.y, places[i + 1]!.z], 'one place for two rivals')
    on(4 * TICK); compare()
    while (!climbing(state, world.tick)) on(1)
    compare()
    for (const g of goals(world).flat()) assert.ok(g.act === 'hold' && g.y >= head)
    // Whoever is still below goes to the nearer end of the bridge, and from there onto it.
    if (small) for (const { slot, team } of world.runners.filter((_, i) => i < 2)) for (const k of [-1, 1]) {
      const goal = (x: number, y: number) => { put(world, slot, x * k, y + 0.02, 9 * k, { grounded: true }); return world.rules.goals(world, world.runners[slot]!)[0]! }
      const near = goal(8, winch), on = goal(8, head)
      assert.deepEqual([Math.sign(near.x), near.y, Math.sign(on.x), on.y], [k, head, team ? 1 : -1, crown])
    }
  }
})

test('every start looks at the winch or past it, sees no enemy, and leads somewhere', () => {
  const hit = createTrace()
  for (const spawn of level.spawns) {
    const world = begin([spawn.team]), r = put(world, 0, ...spawn.at)
    const eye = r.y + eyeHeight(r)
    for (const other of level.spawns) if (other.team !== spawn.team) for (const y of [0.3, 1, 1.7]) assert.equal(world.space.sees(r.x, eye, r.z, other.at[0], y, other.at[2]), false, `${spawn.at} sees ${other.at}`)
    for (let i = 0; i < 2 * TICK; i++) world.step([press({ yaw: degrees(spawn.yaw), forward: 1, buttons: i % 40 < 3 ? Button.jump : 0 })])
    const far = Math.hypot(r.x - spawn.at[0], r.z - spawn.at[2])
    assert.ok(far > 10, `two seconds from ${spawn.at}: ${far.toFixed(1)} m`)
  }
  const world = begin([0, 1])
  // The wheel stands in the middle of the picture for the two in the middle.
  for (const spawn of level.spawns.filter(s => Math.abs(s.at[2]) < 2)) {
    const x = Math.sign(spawn.at[0]) * 0.96
    world.space.ray(hit, spawn.at[0], 1.62, spawn.at[2], x, winch + wheel.height, 0, 4)
    assert.ok(hit.t > 0.99, `the winch from ${spawn.at}, blocked by ${hit.solid?.name}`)
  }
})

test('the machine never crushes, shakes or traps anybody', () => {
  const world = begin(four, { rounds: 7 }), random = createRandom(21), { rules } = world
  const commands = world.runners.map(() => press({ forward: 1 }))
  let rides = 0, moved = 0
  for (let i = 0; i < 90000; i++) {
    if (world.live && !rules.state.over) {
      // Weights come and go, so the decks travel all the time. The living stumble along the edges of the pits.
      if (i % 700 === 0) { rules.state.ember = 0; for (const r of world.runners) if (r.alive && random() < 0.4) drop(world, r.slot) }
      if (i % 300 === 0) for (const r of world.runners) if (r.alive) {
        const side = r.team ? 1 : -1, edge = random() < 0.5
        put(world, r.slot, side * (deck.u + (edge ? (random() < 0.5 ? -1 : 1) * (deck.long + 0.3) : (random() - 0.5) * 14)), height(world, r.team) + 0.05, edge ? (random() - 0.5) * 20 : (random() < 0.5 ? -1 : 1) * (deck.wide + 0.3), { health: vitals.health, shield: vitals.shield })
        if (!fits(world.space, r, r.x, r.y, r.z, true)) put(world, r.slot, side * (deck.u - 3), height(world, r.team) + 0.05, 0)
      }
      if (random() < 0.002) { const r = world.runners.find(r => r.alive); if (r) { rules.state.rest = 0; ramWinch(world, r.slot) } }
    }
    commands.forEach((c, slot) => {
      if (random() < 0.02) Object.assign(c, { yaw: Math.floor(random() * ANGLE_STEPS), forward: random() < 0.8 ? 1 : 0, buttons: random() < 0.2 ? Button.jump : random() < 0.2 ? Button.slide : 0 })
      if (slot < 2) Object.assign(c, { forward: 0, buttons: 0 })
    })
    const before = world.runners.map(r => ({ y: r.y, ride: r.ride, alive: r.alive })), decks = [height(world, 0), height(world, 1)]
    world.step(commands)
    for (const e of world.events) if (e.type === 'death' && e.cause === 'machine' && !rules.state.fall) assert.fail(`slot ${e.slot} was crushed at ${[world.runners[e.slot].x, world.runners[e.slot].y, world.runners[e.slot].z]}, step ${i}`)
    // Whoever stands on a deck moves exactly as far as the deck, and never leaves it.
    for (const slot of [0, 1]) {
      const r = world.runners[slot], was = before[slot]
      if (!r.alive || !was.alive || was.ride < 0 || !world.live || i % 300 < 60 || r.water) continue
      const team = deckOf.indexOf(was.ride), by = height(world, team) - decks[team]
      if (Math.abs(by) > 0.5) continue
      rides++
      if (by) moved++
      // A deck that sinks past a floor or a ramp sets down whoever leans over its edge.
      const leans = Math.abs(Math.abs(r.x) - deck.u) > deck.long || Math.abs(r.z) > deck.wide
      assert.ok(r.ride === was.ride || (leans && Math.abs(r.y - was.y) <= Math.abs(by) + 0.03), `left the deck at step ${i}, which moved ${by}, at ${[r.x, r.y, r.z, r.vy]}`)
      if (r.ride !== was.ride) continue
      assert.ok(Math.abs(r.y - was.y - by) < 0.003, `shaken by ${r.y - was.y - by} at step ${i}`)
    }
    if (world.overAt) break
  }
  assert.ok(rides > 5000 && moved > 500, `${rides} steps on a deck, ${moved} of them moving`)
})

test('whoever leans over an edge is moved aside a little, wherever a deck or a counterweight passes', () => {
  // From the lowest place to the highest and back, with somebody at every half metre around both edges.
  let pushed = 0, stood = 0
  for (const [part, half] of [['ember/deck', [deck.long, deck.wide]], ['ember/weight', [weight.half, weight.half]]] as const) for (const up of [true, false]) {
    const mover = level.movers.findIndex(m => m.id === part), rim: [number, number][] = []
    for (const lean of [0.3, 0.39]) {
      for (let s = -half[1]; s <= half[1]; s += 0.5) rim.push([half[0] + lean, s], [-half[0] - lean, s])
      for (let u = -half[0]; u <= half[0]; u += 0.5) rim.push([u, half[1] + lean], [u, -half[1] - lean])
    }
    for (const [dx, dz] of rim) {
      const world = begin([0, 1]), { state } = world.rules, far = (part === 'ember/deck') === up ? -deck.most : deck.most
      // Both off the decks, which are set to their first place at once.
      put(world, 0, 8, head + 0.02, 3); put(world, 1, 8, head + 0.02, 0)
      Object.assign(state, { from: far, to: far, ember: 4, tide: 4, crew: 4 })
      world.step([])
      Object.assign(state, { from: far, to: -far, left: world.tick + 2 })
      const pose = world.space.machine.poses[mover], r = put(world, 0, pose.x + dx, pose.y + 0.01, pose.z + dz)
      if (!fits(world.space, r, r.x, r.y, r.z, true)) continue
      stood++
      const x = r.x, z = r.z
      for (let i = 0; i < travel(2 * deck.most) + 10; i++) { state.to = -far; world.step([]) }
      assert.ok(r.alive && !state.over, `${part} ${up ? 'up' : 'down'} at ${[dx, dz]}`)
      const aside = Math.hypot(r.x - x, r.z - z)
      if (aside) pushed++
      assert.ok(aside < 0.45, `${part} at ${[dx, dz]} pushed by ${aside}`)
    }
  }
  assert.ok(stood > 200 && pushed > 0, `${stood} stood there, ${pushed} were pushed`)
})

const areas = [...Object.entries(level.marks).filter(([name]) => !name.endsWith('/deck') && !name.endsWith('/weight') && name !== 'winch').map(([name, m]) => [name, m.at] as const), ...level.items.map(i => ['item ' + i.kind, i.at] as const)]
// Each of these explores the whole map in its own threads.
describe('routes', { concurrency: true }, () => {
  for (const h of [0, 1, -1, 2, -2].map(n => berth(4, 4 + n, 4))) {
    test(`with the deck of Ember at ${h} m, everything can be reached and left again`, async () => {
      const state = { from: h, to: h }
      const graph = await walk(new URL('../../maps/counterweight/sim.ts', import.meta.url).href, level, state, 3)
      const space = spaceOf(sim, state)
      const places: (readonly [string, Point])[] = [...areas, ...deckOf.map((mover, team): [string, Point] => ['deck ' + team, [space.machine.poses[mover].x, space.machine.poses[mover].y, 4]])]
      for (const [area, [x, y, z]] of places) {
        const near = graph.spots.some(p => (p[0] - x) ** 2 + (p[2] - z) ** 2 < 2.6 ** 2 && Math.abs(p[1] - y) < 1.3)
        assert.ok(near, area + ' cannot be reached')
      }
      // Every place leads to the middle of the sump, and from there everywhere.
      const from: number[][] = graph.spots.map(() => []), middle = graph.spots.findIndex(p => Math.hypot(p[0], p[2]) < 1.2 && p[1] < sump + 0.5)
      graph.to.forEach((list, i) => list.forEach(j => from[j].push(i)))
      const closure = (next: number[][]) => {
        const seen = new Set([middle]), open = [middle]
        while (open.length) for (const i of next[open.pop()!]) if (!seen.has(i)) { seen.add(i); open.push(i) }
        return seen
      }
      const to = closure(from), out = closure(graph.to)
      const lost = graph.spots.filter((_, i) => i >= level.spawns.length && (!to.has(i) || !out.has(i))).map(p => p.map(v => v.toFixed(1)).join(' '))
      assert.deepEqual(lost, [])
    })
  }
})
void water
