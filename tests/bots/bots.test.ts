import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import game from '../../game.json' with { type: 'json' }
import { buildNav, printOf } from '../../src/bots/build.ts'
import { createBots, type Skill } from '../../src/bots/index.ts'
import { VERSION } from '../../src/bots/nav.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { createRandom } from '../../src/sim/random.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { Button, type Command } from '../../src/sim/types.ts'
import { World } from '../../src/sim/world.ts'
import { loadMap, navPath, readNav } from '../../tools/play/maps.ts'
import { playBack, playRound } from '../../tools/play/round.ts'
import { loftMap } from './loft.ts'

const { data: nav, report } = buildNav(loftMap)
const skills: Skill[] = ['easy', 'regular', 'hard', 'expert']
const idle = (world: World): Command => ({ seq: 0, yaw: 0, pitch: 0, forward: 0, right: 0, buttons: 0, tool: -1, view: world.tick })

/** Open ground with one wall across it, or without. */
function field(wall: boolean): MapSim {
  const b = new LevelBuilder()
  b.box([-40, -1, -40], [40, 0, 40])
  for (const s of [-1, 1]) { b.box([Math.min(40 * s, 41 * s), 0, -40], [Math.max(40 * s, 41 * s), 12, 40]); b.box([-40, 0, Math.min(40 * s, 41 * s)], [40, 12, Math.max(40 * s, 41 * s)]) }
  if (wall) b.box([-40, 0, -5.5], [40, 12, -5])
  b.spawn([0, 0, 0], 0); b.spawn([30, 0, 30], 0)
  const level = b.finish(-10)
  return { id: 'field', teams: 0, level, rules: () => ({ state: {}, fields: {}, points: [0, 0], teamPoints: [], targets: [], machine() {}, step() {}, died() {}, outcome: () => null, goals: () => [] }) }
}

/** A bot at the middle, and somebody without a mind at a place metres to the right and behind, as the bot looks or on the map. */
function meeting(map: MapSim, skill: Skill, seed: number, at: [number, number], seen = true) {
  const world = new World(map, { teams: [-1, -1], settings: {}, random: createRandom(seed), countdown: 1 })
  const crew = createBots(world, { slots: [0], skill, random: createRandom(seed + 50), nav: null })
  const hold = (x: number, z: number, safeLeft = 0) => { const r = world.runners[1]; Object.assign(r, { x, y: 0, z, vx: 0, vy: 0, vz: 0, safeLeft }) }
  for (let i = 0; i < 30; i++) { hold(39, 39); world.step([crew.command(0), idle(world)]) }
  const bot = crew.bots.get(0)!, c = seen ? Math.cos(bot.hand.yaw) : 1, s = seen ? Math.sin(bot.hand.yaw) : 0
  Object.assign(world.runners[0], { x: 0, y: 0, z: 0, vx: 0, vz: 0, safeLeft: 0 })
  return { world, bot, step(safeLeft = 0) { hold(at[0] * c + at[1] * s, at[1] * c - at[0] * s, safeLeft); world.step([crew.command(0), idle(world)]) } }
}

test('everything in the test arena can be reached from everywhere', () => {
  assert.deepEqual(report.problems, [])
})

test('better bots react sooner, and none faster than a person', () => {
  const middle = skills.map(skill => {
    const times: number[] = []
    for (let seed = 1; seed <= 15; seed++) {
      const { world, step } = meeting(field(false), skill, seed, [0, -12])
      const begin = world.tick
      let at = 0
      while (!at && world.tick - begin < 3 * TICK) { step(); if (world.events.some(e => e.type === 'fire' && e.slot === 0)) at = (world.tick - begin) / TICK }
      times.push(at || 3)
    }
    assert.ok(Math.min(...times) >= 0.13, `${skill} fired after ${Math.min(...times)} s`)
    return times.sort((a, b) => a - b)[7]
  })
  assert.ok(middle[0] < 1.6, `easy needs ${middle[0]} s`)
  for (let i = 1; i < 4; i++) assert.ok(middle[i] <= middle[i - 1] + 0.02, `median reaction ${middle.map(v => v.toFixed(2)).join(', ')}`)
})

test('a bot shoots again after its own death, and not at somebody who is protected', () => {
  for (const skill of skills) {
    const { world, step } = meeting(field(false), skill, 4, [0, -12]), r = world.runners[0], { yaw } = r
    const fires = (limit: number) => { for (let i = 0; i < limit; i++) { step(); if (world.events.some(e => e.type === 'fire' && e.slot === 0)) return true } return false }
    assert.ok(fires(4 * TICK), skill + ' never fired')
    // It falls with the trigger down.
    world.kill(r, null, 'fall')
    while (!r.alive) step()
    // It looks at the other one again. This is not about searching.
    Object.assign(r, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw })
    assert.ok(fires(6 * TICK), skill + ' never fired again')
    for (let i = 0; i < 3 * TICK; i++) {
      step(60)
      assert.ok(i < 20 || !world.events.some(e => e.type === 'fire' && e.slot === 0), skill + ' shot at a protected runner')
    }
  }
})

test('whoever stays in one place gets a charge', () => {
  let threw = 0
  const off: number[] = []
  for (let seed = 1; seed <= 6; seed++) {
    const { world, step } = meeting(field(false), 'hard', seed, [0, -13]), foe = world.runners[1]
    let thrown = false
    for (let i = 0; i < 9 * TICK; i++) {
      step()
      foe.health = foe.shield = 100
      for (const e of world.events) {
        if (e.type === 'throw' && !thrown) { thrown = true; threw++ }
        if (e.type === 'explode' && e.kind === 'charge') off.push(Math.hypot(e.x - foe.x, e.y - 0.9, e.z - foe.z))
      }
    }
  }
  assert.ok(threw >= 4, `threw in ${threw} of 6 fights`)
  assert.ok(off.sort((a, b) => a - b)[off.length >> 1] < 3.5, `bursts ${off.map(v => v.toFixed(1)).join(', ')} m from them`)
})

test('a bot follows a target that moves', () => {
  // The target goes once round the ring, 5 metres from its middle.
  const target = { id: 0, x: 0, y: 1.2, z: 5, radius: 0.6 }, hits: { x: number; z: number }[] = []
  const map: MapSim = { ...loftMap, rules: options => ({
    ...loftMap.rules(options), targets: [target], outcome: () => null,
    step(world: World) { const a = world.tick / TICK * 0.15; target.x = Math.sin(a) * 5; target.z = Math.cos(a) * 5 },
    rammed() { hits.push({ x: target.x, z: target.z }) },
    goals: () => [{ x: target.x, y: target.y, z: target.z, radius: 1.6, value: 6, act: 'ram' as const }],
  }) }
  const world = new World(map, { teams: [-1], settings: {}, random: createRandom(4), countdown: 1 })
  const crew = createBots(world, { slots: [0], skill: 'hard', random: createRandom(5), nav })
  for (let i = 0; i < 45 * TICK; i++) world.step([crew.command(0)])
  const far = hits.filter(h => Math.hypot(h.x, h.z - 5) > 4).length
  assert.ok(far >= 5, `${hits.length} hits, ${far} of them after it had moved on`)
})

test('a silent runner behind a wall stays unknown', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const { world, bot, step } = meeting(field(true), 'expert', seed, [0, -9], false)
    for (let i = 0; i < 6 * TICK; i++) {
      step()
      assert.ok(!bot.senses.contacts[1].visible, 'saw through the wall')
      assert.ok(!world.events.some(e => e.type === 'fire'), 'fired at a wall')
    }
  }
})

test('the view turns like a hand, never in a jump', () => {
  let most = 0
  const last = new Map<number, number>(), born = new Map<number, number>()
  playRound({ map: loftMap, nav, bots: 6, skills: ['expert'], seed: 3, settings: { score: 15 }, trace: false, watch(world, crew) {
    for (const [slot, bot] of crew.bots) {
      const before = last.get(slot)
      // A new life looks where the spawn looks.
      if (world.events.some(e => e.type === 'spawn' && e.slot === slot)) born.set(slot, world.tick)
      if (before !== undefined && bot.r.alive && world.tick - (born.get(slot) ?? 0) > 1) most = Math.max(most, Math.abs(bot.hand.yaw - before))
      last.set(slot, bot.hand.yaw)
    }
  } })
  // 25 degrees in one step are 3000 degrees per second, about the fastest flick of a hand.
  assert.ok(most < 25 / 180 * Math.PI, `turned ${(most * 180 / Math.PI).toFixed(1)} degrees in one step`)
})

test('an expert beats a beginner clearly and still can lose a life to a regular player', () => {
  const duel = (other: Skill, seeds: number) => {
    let kills = 0, deaths = 0
    for (let seed = 1; seed <= seeds; seed++) {
      const { tally } = playRound({ map: loftMap, nav, bots: 2, skills: ['expert', other], seed, settings: { score: 25 }, trace: false })
      kills += tally[0].kills; deaths += tally[1].kills
    }
    return { kills, deaths }
  }
  const beginner = duel('easy', 5), regular = duel('regular', 5)
  assert.ok(beginner.kills >= 5 * beginner.deaths && regular.kills > 2 * regular.deaths, JSON.stringify({ beginner, regular }))
  assert.ok(regular.deaths > 0, 'the expert never lost a fight')
})

test('bots keep going: nobody stays in one place without a reason', () => {
  for (const seed of [11, 12, 13]) {
    const r = playRound({ map: loftMap, nav, bots: 6, skills: ['regular'], seed, settings: {}, trace: false })
    assert.deepEqual(r.stays.filter(s => s.seconds > 8), [])
    assert.ok(r.kills.length > 20, `only ${r.kills.length} kills`)
  }
})

test('fingers hold their keys, and not everybody starts on the same step', () => {
  const held: number[] = [], starts = new Set<number>(), keys = new Map<number, { ahead: number; right: number; at: number }>()
  let live = 0
  playRound({
    map: loftMap, nav, bots: 6, skills: ['hard'], seed: 4, settings: { score: 12 }, trace: false,
    watch(world, crew) {
      if (!world.live) return
      live ||= world.tick
      for (const [slot, bot] of crew.bots) {
        const r = bot.r, c = bot.cmd, was = keys.get(slot)
        if (!r.alive) { keys.delete(slot); continue }
        if (was && was.ahead === c.forward && was.right === c.right) continue
        if (!was && c.forward === 0 && c.right === 0) continue
        if (!was) { if (world.tick < live + TICK) starts.add(world.tick) } else held.push(world.tick - was.at)
        keys.set(slot, { ahead: c.forward, right: c.right, at: world.tick })
      }
    },
  })
  assert.ok(starts.size >= 3, `only ${starts.size} different first steps`)
  const short = held.filter(ticks => ticks < 0.05 * TICK).length / held.length
  assert.ok(held.length > 200 && short < 0.08, `${(short * 100).toFixed(0)}% of the presses are shorter than a finger can do`)
})

test('a replay ends exactly like the round it came from', () => {
  const options = { map: loftMap, nav, bots: 4, skills: ['hard' as Skill], seed: 5, settings: { score: 8 }, trace: true }
  const a = playRound(options), b = playRound(options)
  assert.equal(a.end, b.end, 'the same seed gave another round')
  let shots = 0
  playBack(loftMap, a.replay!, world => { shots += world.events.filter(e => e.type === 'fire').length })
  assert.ok(shots > 50)
  assert.throws(() => playBack(loftMap, { ...a.replay!, end: 'x' }), /another state/)
})

test('without navigation bots still walk and fight', () => {
  const world = new World(field(false), { teams: [-1, -1], settings: {}, random: createRandom(2), countdown: 1 })
  const crew = createBots(world, { slots: [0, 1], skill: 'hard', random: createRandom(3), nav: null })
  let fired = 0
  for (let i = 0; i < 40 * TICK && fired < 20; i++) { world.step([crew.command(0), crew.command(1)]); fired += world.events.filter(e => e.type === 'fire').length }
  assert.ok(fired >= 20, `fired ${fired} times`)
  assert.equal(Button.fire, 4)
})

for (const { id } of game.maps) test(`the navigation data of ${id} belongs to its level`, async () => {
  assert.ok(existsSync(navPath(id)), 'run: node tools/play/nav.ts --map ' + id)
  const data = readNav(id)!, map = await loadMap(id)
  assert.equal(data.version, VERSION)
  assert.equal(data.print, printOf(map.level), 'the level changed, run: node tools/play/nav.ts --map ' + id)
})
