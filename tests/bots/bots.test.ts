import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import game from '../../game.json' with { type: 'json' }
import { buildNav, printOf } from '../../src/bots/build.ts'
import { Pilot, createDrive } from '../../src/bots/pilot.ts'
import { Routes } from '../../src/bots/routes.ts'
import { Hand, turnTo } from '../../src/bots/hand.ts'
import { createBots, type Skill } from '../../src/bots/index.ts'
import type { Bot, Crew } from '../../src/bots/bot.ts'
import { MOVER, Nav, SOME, STATIC, VERSION, Way, halves } from '../../src/bots/nav.ts'
import { LOOK, Senses, Watch } from '../../src/bots/senses.ts'
import { abilities } from '../../src/bots/skill.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { simFor } from '../../src/map/modes.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { eyeHeight, fits } from '../../src/sim/move.ts'
import { TICK, body, energy, tools, vitals } from '../../src/sim/tuning.ts'
import { Button, Tool, type Command, type Projectile, type Runner } from '../../src/sim/types.ts'
import { World } from '../../src/sim/world.ts'
import { loadMap, navPath, readNav } from '../../tools/play/maps.ts'
import { playBack, playRound } from '../../tools/play/round.ts'
import { put, start } from '../sim/yard.ts'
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
  return { world, bot, crew, step(safeLeft = 0) { hold(at[0] * c + at[1] * s, at[1] * c - at[0] * s, safeLeft); world.step([crew.command(0), idle(world)]) } }
}

test('everything in the test arena can be reached from everywhere', () => {
  assert.deepEqual(report.problems, [])
})

/** A hall for two teams with a ledge, a ramp and a high deck on each side. The second half is the first in a mirror or turned around. */
function hall(across: 1 | -1): MapSim {
  const b = new LevelBuilder(), box = (x: number[], y: number[], z: number[], s: number) => {
    const xs = x.map(v => v * s).sort((p, q) => p - q), zs = z.map(v => s < 0 ? v * across : v).sort((p, q) => p - q)
    return b.box([xs[0], y[0], zs[0]], [xs[1], y[1], zs[1]])
  }
  b.box([-14, -1, -10], [14, 0, 10])
  for (const s of [1, -1]) {
    const z = (v: number) => s < 0 ? v * across : v
    box([14, 15], [0, 8], [-10, 10], s); box([0, 14], [0, 8], [10, 11], s); box([0, 14], [0, 8], [-11, -10], s)
    box([8, 14], [2.6, 3], [-10, -5], s); box([3, 5], [0, 1.2], [4, 7], s)
    b.ramp([12.5 * s, 0, z(5)], [12.5 * s, 3, z(-5)], 2.6, 0.4)
    // Spawns that fit a mirror as well as a turn, so they do not tell which one it is.
    for (const at of [-7, 7]) b.spawn([10 * s, 0, at], 0, s < 0 ? 0 : 1)
  }
  b.mover('deck', () => b.box([-2, 3.6, -2], [2, 4, 2]))
  return { id: 'hall', teams: 2, level: b.finish(-10), rules: () => ({ state: {}, fields: {}, points: Array(8).fill(0), teamPoints: [0, 0], targets: [], machine(_, out) { Object.assign(out.poses[0], { x: 0, y: 0, z: 0, yaw: 0 }) }, step() {}, died() {}, outcome: () => null, goals: () => [] }) }
}

const halls = ([1, -1] as const).map(across => { const map = hall(across); return { across, map, ways: new Nav(buildNav(map).data) } })

/** An open floor with a thick wall and a thin one, each open at one end, and a block of eight metres with a closed room in its middle, from -9.5 to -6.5. Nothing lies there and nothing is asked. */
const rooms = (() => {
  const b = new LevelBuilder(), from = halls[0].map
  b.box([-18, -1, -12], [18, 0, 12])
  for (const s of [-1, 1]) { b.box([18 * s, 0, -12], [19 * s, 8, 12]); b.box([-18, 0, 12 * s], [18, 8, 13 * s]); b.box([-12, 0, 1.5 * s], [-4, 6, 4 * s]); b.box([-8 + 1.5 * s, 0, -1.5], [-8 + 4 * s, 6, 1.5]) }
  b.box([-12, 6, -4], [-4, 6.5, 4]); b.box([0, 0, -12], [3, 6, 6]); b.box([9, 0, -12], [9.4, 6, 2])
  for (const [x, z] of [[-15, -8], [-15, 8], [6, 0], [14, -6]]) b.spawn([x, 0, z], 0)
  const map: MapSim = { id: 'rooms', teams: 0, level: b.finish(-10), rules: options => ({ ...from.rules(options), machine() {} }) }
  return { map, ways: new Nav(buildNav(map).data) }
})()

/** Two floors with a ramp between them, a wall that stands on the upper one alone, so one can walk below it, and a crate that is a moving part. */
const storeys = (() => {
  const b = new LevelBuilder(), from = halls[0].map
  b.box([-12, -1, -8], [10, 0, 8]); b.box([-13, 0, -8], [-12, 10, 8]); b.box([10, 0, -8], [11, 10, 8])
  for (const s of [-1, 1]) b.box([-12, 0, 8 * s], [10, 10, 9 * s])
  b.box([2, 2.6, -8], [10, 3, 8]); b.ramp([-8, 0, 6], [2, 3, 6], 2.6, 0.4); b.box([2, 3, -8], [5, 10, 2])
  for (const [x, z] of [[-10.5, -6.5], [-1.5, -4.5], [-10.5, 2], [6, 0]]) b.spawn([x, 0, z], 0)
  b.mover('crate', () => b.box([-6, 0, -6], [-3, 3, -3]))
  const map: MapSim = { id: 'storeys', teams: 0, level: b.finish(-10), rules: options => from.rules(options) }
  return { map, ways: new Nav(buildNav(map).data) }
})()

test('both teams get the same ways, in a mirrored hall as in a turned one', () => {
  for (const { across, map, ways } of halls) {
    const links = new Set<string>()
    assert.equal(halves(map.level), across)
    const name = (n: number, s: number) => [ways.x[n] * s, ways.y[n], ways.z[n] * (s < 0 ? across : 1)].map(v => (v + 0).toFixed(2)).join()
    for (let k = 0; k < ways.count; k++) links.add(`${name(ways.from[k], 1)} > ${name(ways.to[k], 1)} ${ways.way[k]}`)
    const alone = Array.from({ length: ways.count }, (_, k) => `${name(ways.from[k], -1)} > ${name(ways.to[k], -1)} ${ways.way[k]}`).filter(link => !links.has(link))
    assert.ok(ways.count > 100, `${ways.count} links`)
    assert.deepEqual(alone, [])
  }
})

test('whoever stands on a moving part is there, and whoever is below it is not', () => {
  const { map, ways } = halls[0]
  ways.follow(new World(map, { teams: [0, 1], settings: {}, random: createRandom(1), countdown: 1 }).space)
  assert.equal(ways.base[ways.nodeAt(0.4, 4.2, 0.4)], MOVER)
  assert.equal(ways.base[ways.nodeAt(0.4, 0.2, 0.4)], STATIC)
  // Nor does a jump below it count.
  assert.equal(ways.base[ways.nodeAt(0.4, 2.6, 0.4)], STATIC)
})

/** A hall with a goal at its far end, and on the way there a stair of four blocks, each so much higher than the one before. */
function stair(up: number): MapSim {
  const b = new LevelBuilder(), from = halls[0].map
  const near = up ? 24 : -30
  b.box([near, -1, -3], [50, 0, 3]); b.box([near - 1, 0, -3], [near, 14, 3]); b.box([50, 0, -3], [51, 14, 3])
  for (const s of [-1, 1]) b.box([near, 0, Math.min(3 * s, 4 * s)], [50, 14, Math.max(3 * s, 4 * s)])
  if (up) for (let i = 1; i <= 4; i++) b.box([34 + i * 2, 0, -3], [i === 4 ? 50 : 36 + i * 2, up * i, 3])
  b.spawn([near + 3, 0, 0], 270)
  return { id: 'stair', teams: 0, level: b.finish(-10), rules: options => ({ ...from.rules(options), machine() {}, outcome: () => null, goals: () => [{ x: 46, y: up * 4, z: 0, radius: 1.5, value: 9, act: 'hold', urgent: true }] }) }
}

test('a bot waits for the energy that a jump needs, and the ways count that', () => {
  const map = stair(1.8), { data } = buildNav(map), ways = new Nav(data), low = new Nav(buildNav(stair(0.8)).data)
  const jumps = (nav: Nav, up: number) => Array.from({ length: nav.count }, (_, k) => k).filter(k => nav.way[k] === Way.jump && Math.abs(nav.y[nav.to[k]] - nav.y[nav.from[k]] - up) < 0.1)
  const high = jumps(ways, 1.8), small = jumps(low, 0.8)
  assert.ok(high.length > 10 && high.every(k => ways.energyOf(k) === energy.full), 'a jump of 1.8 m needs all of it')
  assert.ok(small.some(k => low.energyOf(k) === SOME), 'a jump of 0.8 m does not')
  assert.ok(SOME <= energy.full / 2, 'a full jump leaves enough for one that does not need all')
  const failed = { regular: 0, hard: 0 }
  for (const skill of ['regular', 'hard'] as const) for (let seed = 1; seed <= 6; seed++) {
    const world = new World(map, { teams: [-1], settings: {}, random: createRandom(seed), countdown: 1 }), [me] = world.runners
    const crew = createBots(world, { slots: [0], skill, random: createRandom(seed + 9), nav: data })
    let t = 0
    while (!(me.grounded && me.y > 7.1) && ++t < 14 * TICK) world.step([crew.command(0)])
    assert.ok(t < 14 * TICK, `${skill}, seed ${seed}: still at ${me.y.toFixed(1)} m`)
    failed[skill] += crew.bots.get(0)!.failed.reduce((a, b) => a + b, 0)
  }
  assert.ok(failed.regular + failed.hard <= 5, `${failed.regular} and ${failed.hard} jumps failed in 48`)
  // The same ways without a wait, three times over on the way up.
  const space = new World(map, { teams: [-1], settings: {}, random: createRandom(1), countdown: 1 }).space, blind = new Nav(data)
  blind.full.fill(0)
  const [real, hasty] = [ways, blind].map(nav => { const routes = new Routes(nav, space), goal = nav.nodeAt(46, 7.2, 0, space); routes.to(goal, 0, 0); routes.work(1e6); return routes.to(goal, 0, 0)!.dist[nav.nodeAt(30, 0, 0, space)] })
  assert.ok(real - hasty > 1 && real - hasty < 4.5, `${real.toFixed(1)} s, and ${hasty.toFixed(1)} s without the waits`)
})

test('whoever follows a way and comes to a jump too soon after the last one takes a new run for it', () => {
  const map = stair(1.8), tries = [0, energy.full].map(wanted => {
    const world = new World(map, { teams: [-1], settings: {}, random: createRandom(1), countdown: 1 }), [me] = world.runners, pilot = new Pilot(), drive = createDrive()
    for (let i = 0; i < 5; i++) world.step([idle(world)])
    put(world, 0, 33.5, 0, 0, { vx: 7, energy: energy.full / 2, spent: energy.wait / 2 })
    Object.assign(pilot.leg, { way: Way.jump, ax: 33.5, ay: 0, az: 0, bx: 36.8, by: 1.8, bz: 0, at: 1.5, energy: wanted })
    pilot.begin()
    let end = 0, t = 0
    while (!end && ++t < 5 * TICK) { end = pilot.step(me, world.space, drive, 0); const ahead = drive.x > 0.3 ? 1 : drive.x < -0.3 ? -1 : 0; world.step([{ ...idle(world), yaw: ANGLE_STEPS * 0.75, forward: ahead, buttons: drive.buttons }]) }
    return { end, height: me.y }
  })
  assert.deepEqual(tries.map(t => t.end), [-1, 1], JSON.stringify(tries))
})

test('whoever pushes against a high step jumps once it has the energy, and at a low one at once', () => {
  const world = new World(stair(1.8), { teams: [-1], settings: {}, random: createRandom(1), countdown: 1 }), [me] = world.runners
  const bot = createBots(world, { slots: [0], skill: 'hard', random: createRandom(1), nav: null }).bots.get(0)! as unknown as { buttons: number; targetY: number; wishX: number; climb(far: number): void }
  const jumps = (up: number, left: number) => {
    Object.assign(me, { grounded: true, vx: 0, vz: 0, y: 0, energy: left }); Object.assign(bot, { buttons: 0, targetY: up, wishX: 1 })
    for (let i = 0; i < 30; i++) bot.climb(1)
    return bot.buttons === Button.jump
  }
  assert.deepEqual([jumps(1.5, energy.full), jumps(1.5, energy.full / 2), jumps(0.7, energy.full / 2)], [true, false, true])
})

test('a bot that hops along waits for a hop worth the name', () => {
  const map = stair(0), { data } = buildNav(map), left: number[] = []
  for (let seed = 1; seed <= 6; seed++) {
    const world = new World(map, { teams: [-1], settings: {}, random: createRandom(seed), countdown: 1 }), [me] = world.runners
    const crew = createBots(world, { slots: [0], skill: 'expert', random: createRandom(seed + 9), nav: data })
    for (let t = 0; t < 5 * TICK; t++) { const { energy: had, spent } = me; world.step([crew.command(0)]); if (me.spent > spent) left.push(had) }
  }
  assert.ok(left.length > 20 && Math.min(...left) > energy.full / 2, `${left.length} hops, the weakest with ${Math.min(...left)} of ${energy.full}`)
})

test('better bots react sooner, and none faster than a person', () => {
  const middle = skills.map(skill => {
    const times: number[] = []
    for (let seed = 1; seed <= 45; seed++) {
      const { world, step } = meeting(field(false), skill, seed, [0, -12])
      const begin = world.tick
      let at = 0
      while (!at && world.tick - begin < 3 * TICK) { step(); if (world.events.some(e => e.type === 'fire' && e.slot === 0)) at = (world.tick - begin) / TICK }
      times.push(at || 3)
    }
    assert.ok(Math.min(...times) >= 0.13, `${skill} fired after ${Math.min(...times)} s`)
    return times.sort((a, b) => a - b)[22]
  })
  assert.ok(middle[0] < 2.6, `easy needs ${middle[0]} s`)
  for (let i = 1; i < 4; i++) assert.ok(middle[i] <= middle[i - 1] + 0.02, `median reaction ${middle.map(v => v.toFixed(2)).join(', ')}`)
})

test('an easy bot starts to fire late and in short bursts, the others keep the trigger down', () => {
  const { startle, bursts: [long, rest] } = abilities.easy
  assert.ok(startle > 0 && long > 0 && rest > 0)
  // For every skill: from the first time before the gun to the first shot, and the longest and the shortest pull of the trigger, in seconds.
  const [easy, ...others] = skills.map(skill => {
    const late: number[] = [], pulls: number[] = [], breaks: number[] = []
    for (let seed = 1; seed <= 8; seed++) {
      const { world, bot, step } = meeting(field(false), skill, seed, [0, -9]), [r, foe] = world.runners
      let before = 0, first = 0, down = 0, up = 0
      for (let i = 1; i <= 7 * TICK; i++) {
        // Both stay whole, and the riveter is all there is.
        Object.assign(r, { owned: 1, health: vitals.health, shield: vitals.shield }); r.ammo.fill(50); foe.health = vitals.health; foe.shield = vitals.shield
        step()
        const dx = foe.x - r.x, dz = foe.z - r.z
        if (!before && bot.senses.contacts[1].noticed && Math.abs(turnTo(Math.atan2(-dx, -dz), bot.hand.yaw)) < 0.05) before = i
        if (r.held & Button.fire) { if (!first) first = i; else if (up) breaks.push(up / TICK); down++; up = 0 } else if (first) { if (down) pulls.push(down / TICK); down = 0; up++ }
      }
      late.push((first - before) / TICK)
    }
    const middle = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1]
    return { late: middle(late), pull: Math.max(0, ...pulls), rest: middle(breaks) ?? 0, pulls: pulls.length }
  })
  assert.ok(easy.late >= startle * 0.6, `first shot ${easy.late} s after they were before the gun`)
  assert.ok(easy.pull <= long * 1.3 + 0.1, `fired for ${easy.pull} s`)
  assert.ok(easy.rest >= rest * 0.6 && easy.pulls >= 8, `${easy.pulls} bursts with breaks of ${easy.rest} s`)
  for (const other of others) assert.ok(other.late < easy.late && (other.pull > easy.pull || !other.pulls), JSON.stringify({ easy, other }))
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
      foe.health = vitals.health; foe.shield = vitals.shield
      for (const e of world.events) {
        if (e.type === 'throw' && !thrown) { thrown = true; threw++ }
        if (e.type === 'explode' && e.kind === 'charge') off.push(Math.hypot(e.x - foe.x, e.y - 0.9, e.z - foe.z))
      }
    }
  }
  assert.ok(threw >= 4, `threw in ${threw} of 6 fights`)
  assert.ok(off.sort((a, b) => a - b)[off.length >> 1] < 3.5, `bursts ${off.map(v => v.toFixed(1)).join(', ')} m from them`)
})

test('nobody turns away from somebody close to throw a charge at somebody else', () => {
  const thrown = (near: boolean) => {
    let count = 0
    for (let seed = 1; seed <= 6; seed++) {
      const world = new World(field(false), { teams: [-1, -1, -1], settings: {}, random: createRandom(seed), countdown: 0 }), [me, far, close] = world.runners
      const crew = createBots(world, { slots: [0], skill: 'hard', random: createRandom(seed + 9), nav: null }), bot = crew.bots.get(0)!
      put(world, 0, 0, 0, 0); bot.hand.set(0, 0)
      for (let i = 0; i < 8 * TICK; i++) {
        // One stays in one place far ahead. The other one, if there, is beside the way to them.
        put(world, 1, me.x, 0, me.z - 13)
        if (near) put(world, 2, me.x + 3, 0, me.z - 4); else if (close.alive) world.kill(close, null, 'fall')
        me.health = vitals.health; far.health = close.health = 1000; me.vx = me.vz = 0
        world.step([crew.command(0), idle(world), idle(world)])
        for (const e of world.events) if (e.type === 'throw' && e.slot === 0) count++
      }
    }
    return count
  }
  const alone = thrown(false)
  assert.ok(alone >= 4, `threw ${alone} times at one alone`)
  assert.equal(thrown(true), 0)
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

test('on every skill a bot takes the tool that is made for the distance', () => {
  for (const skill of skills) for (const [tool, far] of [[Tool.arc, 8], [Tool.piledriver, 10], [Tool.plumbline, 25]]) {
    let taken = 0
    for (let seed = 1; seed <= 5; seed++) {
      const { world, bot, step } = meeting(field(false), skill, seed, [0, -far]), [r, foe] = world.runners
      const ready = () => r.tool === tool && bot.senses.contacts[1].visible
      for (let i = 0; i < 2.5 * TICK && !ready(); i++) {
        Object.assign(r, { owned: 1 | 1 << tool }); r.ammo.fill(5)
        Object.assign(foe, { health: vitals.health, shield: vitals.shield })
        step()
      }
      taken += +ready()
    }
    assert.ok(taken >= 4, `${skill}: tool ${tool} at ${far} m in ${taken} of 5`)
  }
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

test('the eyes of a bot do not give away somebody whom it neither saw nor heard', () => {
  for (const skill of skills) for (let seed = 1; seed <= 3; seed++) {
    // The same six seconds twice. Only the silent one behind the wall stands somewhere else.
    const [a, b] = [[0, -9], [25, -20]].map(at => meeting(field(true), skill, seed, at as [number, number], false))
    for (let i = 0; i < 6 * TICK; i++) {
      a.step(); b.step()
      assert.deepEqual([a.bot.hand.yaw, a.bot.hand.pitch], [b.bot.hand.yaw, b.bot.hand.pitch], `${skill}, seed ${seed}, step ${i}`)
    }
  }
})

test('whoever falls after a glimpse is forgotten, and the next life behind a wall draws no eye', () => {
  /** An expert has somebody quiet in view for three looks, not long enough to notice. That one falls, or a new round begins, and stands behind the wall in the east. */
  const course = (seed: number, z: number, round: boolean) => {
    const world = start(), crew = createBots(world, { slots: [0], skill: 'expert', random: createRandom(seed), nav: null }), rival = world.runners[1]
    const place = (x: number, z: number) => { put(world, 0, -6, 0, 3); if (rival.alive) put(world, 1, x, 0, z) }
    const step = (x: number, z: number) => { place(x, z); world.step([crew.command(0), idle(world)]); place(x, z) }
    step(25, 3)
    const bot = crew.bots.get(0)!, c = bot.senses.contacts[1], views: number[][] = []
    bot.hand.set(0, 0)
    for (let i = 0; i < TICK && c.notice < 0.5; i++) step(-6, -2)
    assert.ok(c.visible && c.notice > 0.5 && !c.noticed, `a glimpse: ${c.notice}`)
    if (round) { world.step([crew.command(0), idle(world)]); world.restart(1); place(25, z) } else world.kill(rival, null, 'fall')
    for (let i = 0, back = 0; back < TICK; i++) {
      step(25, z)
      if (rival.alive) { back++; assert.ok(!world.space.shows(world.runners[0], rival)) }
      assert.ok(!c.visible && c.notice === 0, `still in mind ${i} steps later`)
      views.push([bot.hand.yaw, bot.hand.pitch])
    }
    return views
  }
  for (const round of [false, true]) for (let seed = 1; seed <= 6; seed++) assert.deepEqual(course(seed, 3, round), course(seed, -25, round), `seed ${seed}`)
})

test('a hit tells a bot that crouches behind a crate nothing about who stands on the other side', () => {
  const world = start(), [me, rival] = world.runners, senses = new Senses(new Watch(world), me, abilities.expert, () => 0.5), known = senses.contacts[1]
  const hit = (low: boolean) => {
    put(world, 0, -18, 0.01, -15.5, { low, eye: low ? body.eyeLow : body.eye }); put(world, 1, -18, 0.01, -24)
    world.tick += 10
    world.events = [{ type: 'hit', slot: 0, attacker: 1, tick: world.tick, cause: 'riveter', amount: 20, shield: true, broke: false, head: false, x: me.x, y: me.y, z: me.z }]
    senses.forget(); senses.step(Math.PI, 0)
    return known.tick
  }
  assert.equal(hit(true), -Infinity)
  assert.ok(rival.alive && hit(false) > 0, 'standing, it sees over the crate')
})

test('a bot reads the shield of a rival from its cracks, and what it guesses of the body from its own hits', () => {
  const world = start([-1, -1, -1]), [me, rival, third] = world.runners, watch = new Watch(world), senses = new Senses(watch, me, abilities.expert, () => 0.5), known = senses.contacts[1]
  const wait = (steps: number) => { for (let i = 0; i < steps; i++) { world.step([idle(world), idle(world), idle(world)]); watch.step(); senses.step(0, 0) } }
  const hit = (amount: number, by: typeof me) => { world.step([idle(world), idle(world), idle(world)]); world.hurt(rival, amount, by, 'plumbline', 0, 0, 0); watch.step(); senses.step(0, 0) }
  put(world, 0, -18, 0.01, -12); put(world, 1, -18, 0.01, -20.45); put(world, 2, -18, 0.01, -8)
  wait(120)
  assert.ok(known.visible && known.noticed)
  // More than a whole shield looks whole. After a hit that would take all of a usual one there is half a shield before a whole body.
  rival.shield = vitals.shield + vitals.plate
  hit(vitals.shield, me); wait(LOOK)
  assert.equal(rival.shield, 60)
  assert.ok(Math.abs(senses.shield(known) - 60) <= 10 && senses.left(known) === senses.shield(known) + vitals.health, String(senses.left(known)))
  // What somebody else takes off shows as well, at the next look.
  hit(70, third); wait(LOOK)
  assert.deepEqual([rival.shield, senses.shield(known), senses.left(known)], [0, 0, vitals.health])
  hit(20, me)
  assert.deepEqual([senses.shield(known), senses.left(known)], [0, vitals.health - 20])
  rival.health = vitals.health
  wait(vitals.off + 2 * TICK + 10)
  assert.ok(rival.shield === vitals.shield && senses.shield(known) === vitals.shield)
})

test('between two looks a bot learns nothing of a shield that is behind cover by then', () => {
  // `hides`: the rival steps behind the wall in the step after the look.
  const course = (hides: boolean, blow: (world: World, rival: Runner, me: Runner, third: Runner) => void) => {
    const world = start([-1, -1, -1]), [me, rival, third] = world.runners, watch = new Watch(world), senses = new Senses(watch, me, abilities.expert, () => 0.5), known = senses.contacts[1]
    const step = (z: number, x = 26) => { world.step([idle(world), idle(world), idle(world)]); put(world, 0, 22.5, 0.01, 0); put(world, 1, x, 0.01, z); put(world, 2, -18, 0.01, 0); return () => { watch.step(); senses.step(0, 0) } }
    let looks = 0
    for (let i = 0; i < 120 || (world.tick + 1) % LOOK; i++) step(-8)()
    assert.ok(known.visible && known.noticed && senses.shield(known) === vitals.shield)
    const at = hides ? 18 : 26
    step(-8, at)()
    const then = step(-8, at)
    assert.equal(world.space.shows(me, rival), !hides)
    blow(world, rival, me, third)
    then()
    const now = [senses.shield(known), senses.left(known)], real = rival.shield
    for (; looks < LOOK; looks++) step(-8, at)()
    return { now, real, later: senses.shield(known), broke: known.brokeAt > 0 }
  }
  const other = course(true, (world, rival, _, third) => world.hurt(rival, 65, third, 'riveter', 0, 0, 0))
  assert.deepEqual([other.real, other.now, other.later], [vitals.shield - 65, [vitals.shield, vitals.shield + vitals.health], vitals.shield], 'hidden')
  const seen = course(false, (world, rival, _, third) => world.hurt(rival, 65, third, 'riveter', 0, 0, 0))
  assert.ok(Math.abs(seen.later - 55) <= 10, `in sight the next look shows it: ${seen.later}`)
  // That somebody else broke it shows only in sight as well.
  const broken = (world: World, rival: Runner, _: Runner, third: Runner) => world.hurt(rival, vitals.shield, third, 'riveter', 0, 0, 0)
  assert.deepEqual([course(true, broken).broke, course(false, broken).broke], [false, true])
  // The own break is known anywhere, but what went on into the body shows only on somebody in sight.
  const blow = (world: World, rival: Runner, me: Runner) => { rival.shield = 30; world.hurt(rival, 50, me, 'riveter', 0, 0, 0) }
  assert.deepEqual(course(true, blow).now, [0, vitals.health])
  assert.deepEqual(course(false, blow).now, [0, vitals.health - 20])
})

test('a corner that hides the head and the chest hides what happens to a shield', () => {
  // From the end of the wall in the east past it to somebody far off. A little further and only a shoulder is in the open.
  for (const [z, seen] of [[21, true], [19.75, false]] as const) {
    const world = start([-1, -1, -1]), [me, rival, third] = world.runners, watch = new Watch(world), senses = new Senses(watch, me, abilities.expert, () => 0.5), known = senses.contacts[1]
    const yaw = Math.atan2(38, -38)
    const step = (at: number, blow = () => {}) => { world.step([idle(world), idle(world), idle(world)]); put(world, 0, 31, 0.01, at); put(world, 1, -7, 0.01, 58); put(world, 2, -18, 0.01, 0); blow(); watch.step(); senses.step(yaw, 0) }
    for (let i = 0; i < 360 || (world.tick + 1) % LOOK; i++) step(21)
    assert.ok(known.visible && known.noticed)
    step(z, () => { assert.ok(world.space.shows(me, rival)); world.hurt(rival, vitals.shield, third, 'riveter', 0, 0, 0) })
    assert.equal(known.brokeAt > 0, seen, `a break by others at ${z}`)
    // So does how much of the own hit went on into the body.
    Object.assign(rival, { shield: 30, health: vitals.health })
    step(21); step(z, () => world.hurt(rival, 50, me, 'riveter', 0, 0, 0))
    assert.equal(known.dealt, seen ? 20 : 0, `the own hit at ${z}`)
  }
})

test('a rival who ducks for a moment between two looks is not seen to duck', () => {
  const world = start(), [me, rival] = world.runners, watch = new Watch(world), senses = new Senses(watch, me, abilities.expert, () => 0.5), known = senses.contacts[1]
  put(world, 0, -18, 0.01, -12); put(world, 1, -18, 0.01, -20.45)
  let short = 0
  while (world.tick < 95) {
    const ducks = world.tick >= 65 && world.tick < 70
    world.step([idle(world), { ...idle(world), buttons: ducks ? Button.slide : 0, right: ducks ? 1 : 0 }])
    watch.step(); senses.step(0, 0)
    if (ducks) { assert.ok(rival.low); short++ }
    if (world.tick < 65) continue
    assert.ok(known.visible && known.noticed, 'both looks reach')
    assert.equal(known.low, false, `step ${world.tick}`)
  }
  assert.equal(short, 5)
})

test('whoever stands large in the picture is noticed soon, and never at once', () => {
  for (const skill of skills) {
    const notice = (far: number) => {
      const world = new World(field(false), { teams: [-1, -1], settings: {}, random: createRandom(1), countdown: 1 }), watch = new Watch(world), senses = new Senses(watch, world.runners[0], abilities[skill], () => 0.5)
      for (let i = 0; i < 3 * TICK; i++) {
        world.step([idle(world), idle(world)]); put(world, 0, 0, 0.01, 10); put(world, 1, 0, 0.01, 10 - far)
        watch.step(); senses.step(0, 0)
        if (senses.contacts[1].noticed) return (i + 1) / TICK
      }
      return Infinity
    }
    const near = notice(1.5), far = notice(14)
    assert.ok(near < 0.35 && near < far && near > 0.09, `${skill}: noticed after ${near.toFixed(2)} s at 1.5 m, ${far.toFixed(2)} s at 14 m`)
  }
})

/** Seconds until a bot has somebody before its eyes who fires one shot behind its back, or who runs past it at arm's length. */
function turns(skill: Skill, seed: number, past: boolean): number {
  const { world, bot, crew } = meeting(field(false), skill, seed, [0, 30]), [me, rival] = world.runners, yaw = bot.hand.yaw, c = Math.cos(yaw), s = Math.sin(yaw), contact = bot.senses.contacts[1]
  const at = (right: number, back: number, v: number) => Object.assign(rival, { x: me.x + right * c + back * s, y: 0, z: me.z - right * s + back * c, vx: v * s, vy: 0, vz: v * c, safeLeft: 1000 })
  let left = -1
  for (let i = 0; i < 4 * TICK; i++) {
    // Ahead until it is noticed, then past the shoulder, and it stays 4 m behind. The other one is there from the start.
    if (past && left < 0) at(0.9, -2.5, 0)
    else at(past ? 0.9 : 0, past ? Math.min(4, -2.5 + (i - left) / TICK * 9) : 4, past && (i - left) / TICK * 9 < 6.5 ? 9 : 0)
    world.step([crew.command(0), { ...idle(world), buttons: !past && i === 6 ? Button.fire : 0 }])
    if (left < 0 && (past ? contact.noticed : true)) left = i
    if (left >= 0 && i - left > 0.35 * TICK && contact.visible && contact.noticed) return (i - left) / TICK
  }
  return Infinity
}

test('a bot turns to a sound close behind it, and after somebody who runs past it, as fast as people of its level do', () => {
  const most: Record<Skill, [number, number]> = { easy: [2.9, 2.7], regular: [1.9, 1.7], hard: [1.4, 1.2], expert: [1, 0.8] }
  for (const skill of skills) for (const past of [false, true]) {
    const list = [1, 2, 3, 4, 5, 6].map(seed => turns(skill, seed, past)).sort((a, b) => a - b), where = `${skill}, ${past ? 'runs past' : 'sound'}: ${list.map(v => v.toFixed(2)).join(' ')} s`
    assert.ok(list[3] < most[skill][+past], where)
    // Hearing takes its time, and so does the turn.
    if (!past) assert.ok(list[0] > 0.3, where)
  }
})

test('what a bot knows of the place of others comes from its eyes, its ears, a friend or a hit from the open', async () => {
  const from = { eye: 0, ear: 0, hit: 0, friend: 0 }
  const follow = (map: MapSim, data: typeof nav, bots: number, seconds: number) => {
    const teams = Array.from({ length: bots }, (_, i) => map.teams ? i % map.teams : -1), world = new World(map, { teams, settings: {}, random: createRandom(11), countdown: 1 })
    const crew = createBots(world, { slots: teams.map((_, i) => i), skill: teams.map((_, i) => skills[(i >> 1) % 4]), random: createRandom(12), nav: data }), { runners } = world
    const all = [...crew.bots.values()], { watch } = (all[0] as unknown as { crew: Crew }).crew
    // Only the senses may ask where an opponent is. Whoever else does it while a bot thinks is caught here.
    let thinks: Runner | null = null
    for (const r of runners) for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'low', 'grounded', 'eye'] as const) {
      let value: unknown = r[key]
      Object.defineProperty(r, key, { set(v) { value = v }, get() { if (thinks && world.enemies(thinks, r)) assert.fail(`${map.id}: ${key} of an opponent is read outside the senses`); return value } })
    }
    const freely = <T extends { step(...args: never[]): void }>(o: T) => { const step = o.step.bind(o); o.step = (...args: never[]) => { const was = thinks; thinks = null; step(...args); thinks = was } }
    freely(watch); for (const bot of all) freely(bot.senses)

    const past: { x: number; y: number; z: number; vx: number; vy: number; vz: number; low: boolean; grounded: boolean; seen: boolean[] }[][] = [], sounds: typeof watch.sounds = [], known = all.map(b => b.senses.contacts.map(c => ({ x: c.x, y: c.y, z: c.z })))
    const near = (a: number, b: number, far: number) => Math.abs(a - b) <= far + 0.001
    for (let now = 0; now < seconds * TICK; now++) {
      const commands = all.map(bot => { thinks = bot.r; const command = crew.command(bot.r.slot); thinks = null; return command })
      sounds.push(...watch.sounds); while (sounds.length && sounds[0].tick < world.tick - 1.5 * TICK) sounds.shift()
      past[now] = runners.map(o => ({ x: Math.fround(o.x), y: Math.fround(o.y), z: Math.fround(o.z), vx: Math.fround(o.vx), vy: Math.fround(o.vy), vz: Math.fround(o.vz), low: o.low, grounded: o.grounded,
        // Checked for whoever says to see them.
        seen: all.map(({ r, senses }) => senses.contacts[o.slot].visible && [0.7, 1].some(part => world.space.sees(r.x, r.y + eyeHeight(r), r.z, o.x, o.y + o.eye * part, o.z))) }))
      const was = (slot: number, back: number) => past[Math.max(0, now - back)][slot]
      all.forEach((bot: Bot, i) => bot.senses.contacts.forEach((c, slot) => {
        const me = bot.r, o = runners[slot], old = known[i][slot]
        if (!me.alive || !world.enemies(me, o)) return
        const where = `${map.id}, step ${now}, ${me.slot} of ${slot}`
        if (!o.alive) assert.ok(!c.visible && c.notice === 0 && c.tick === -Infinity, `${where}: remembers the fallen`)
        // The last look is five steps old at most.
        if (c.visible) assert.ok([0, 1, 2, 3, 4, 5].some(k => { const p = was(slot, k); return p.seen[me.slot] && near(p.x, c.seenX, 0) && near(p.z, c.seenZ, 0) }), `${where}: the glimpse is from no look`)
        if (c.x === old.x && c.y === old.y && c.z === old.z) return
        Object.assign(old, { x: c.x, y: c.y, z: c.z })
        const at = (p: { x: number; y: number; z: number }, far: number) => near(p.x, c.x, far) && near(p.y, c.y, 0) && near(p.z, c.z, far)
        if (c.visible && c.noticed) {
          // On the line between two looks that both saw them, with the posture of the first, and no older than the hand of this level is late.
          const looked = Array.from({ length: Math.round(abilities[skills[(i >> 1) % 4]].lag * TICK) + LOOK }, (_, k) => k).some(k => {
            const p = was(slot, k), q = was(slot, Math.max(0, k - LOOK)), way = (key: 'x' | 'y' | 'z' | 'vx' | 'vz', on: number) => near(p[key] + (q[key] - p[key]) * on / LOOK, c[key], 0)
            return p.seen[me.slot] && p.low === c.low && p.grounded === c.grounded && [0, 1, 2, 3, 4, 5].some(on => (!on || k >= LOOK && q.seen[me.slot]) && way('x', on) && way('y', on) && way('z', on) && way('vx', on) && way('vz', on))
          })
          assert.ok(looked, `${where}: follows somebody out of sight`); from.eye++
        } else if (world.events.some(e => e.type === 'hit' && e.slot === me.slot && e.attacker === slot) && world.space.shows(me, o) && at(o, c.blur)) from.hit++
        else if (sounds.some(s => s.slot === slot && s.tick === c.tick && at(s, c.blur))) from.ear++
        else {
          assert.ok(all.some(mate => mate !== bot && mate.r.team === me.team && me.team >= 0 && at(mate.senses.contacts[slot], 2)), `${where}: nobody told the place`); from.friend++
        }
      }))
      world.step(commands)
    }
  }
  follow(loftMap, nav, 4, 20)
  for (const id of ['heliostat', 'sluice', 'counterweight']) follow(await loadMap(id), readNav(id)!, 6, id === 'counterweight' ? 45 : 15)
  // Two alone, for a map may send them elsewhere than a full match.
  for (const id of ['heliostat', 'sluice', 'counterweight']) follow(await loadMap(id), readNav(id)!, 2, id === 'counterweight' ? 45 : 15)
  assert.ok(Math.min(from.eye, from.ear, from.hit, from.friend) > 5, JSON.stringify(from))
})

test('where a map asks for nothing a bot goes to what it heard, and otherwise past one place after the other', () => {
  const all: number[] = [], rare: string[] = [], most = 45 * TICK, empty: MapSim = { ...loftMap, rules: options => ({ ...loftMap.rules(options), goals: () => [] }) }, { items } = loftMap.level
  for (const rivals of [1, 3]) for (const skill of skills) for (let seed = 1; seed <= 3; seed++) {
    const world = new World(empty, { teams: Array(rivals + 1).fill(-1), settings: {}, random: createRandom(seed), countdown: 1 }), [me] = world.runners
    const crew = createBots(world, { slots: [0], skill, random: createRandom(seed + 50), nav }), bot = crew.bots.get(0)!, far = (x: number, z: number) => Math.hypot(x - me.x, z - me.z), where = `${rivals} rivals, ${skill}, seed ${seed}`
    // Whoever has everything needs nothing that lies there. The others stand outside, except for a single shot of one of them.
    const step = (x = 60, z = 60, buttons = 0) => {
      Object.assign(me, { health: vitals.health, shield: vitals.shield + vitals.plate }); for (const k of ['breaker', 'arc', 'piledriver', 'plumbline'] as const) { me.owned |= 1 << Tool[k]; me.ammo[Tool[k]] = tools[k].ammo }
      for (let slot = 1; slot <= rivals; slot++) put(world, slot, slot > 1 ? 60 + slot * 3 : x, 0.01, slot > 1 ? 60 : z, { health: vitals.health, grounded: true })
      world.step(world.runners.map((_, slot) => slot === 0 ? { ...crew.command(0) } : { ...idle(world), buttons: slot === 1 ? buttons : 0 }))
    }
    // How long each place was out of its sight at most. Among many a bot looks for nothing else only after eight seconds without anybody.
    const begin = rivals > 1 ? 8 * TICK : 0, last = items.map(() => begin), gaps = items.map(() => 0)
    let looks = 0
    for (let i = 0; i < begin + 60 * TICK; i++) {
      step()
      if (i < begin) continue
      if (bot.plan.kind === 'roam' && bot.plan.index >= 0) looks++
      items.forEach(({ at: [x, y, z] }, n) => {
        const ahead = Math.abs(turnTo(bot.hand.yaw, Math.atan2(me.x - x, me.z - z))) < 0.8 || far(x, z) < 2
        if (ahead && world.space.sees(me.x, me.y + eyeHeight(me), me.z, x, y + 0.6, z)) last[n] = i
        gaps[n] = Math.max(gaps[n], i - last[n])
      })
    }
    if (Math.max(...gaps) >= most) rare.push(`${where}: a place out of sight for ${(Math.max(...gaps) / TICK).toFixed(0)} s`)
    assert.ok(rivals === 1 || looks > 30 * TICK, `${where}: looks for somebody for only ${looks / TICK} of 60 s`)
    if (rivals === 1) all.push(...gaps)
    // Some places can only be seen from below, so it comes down as often.
    for (let i = 0; i < most && me.y > 1; i++) step()
    assert.ok(me.y <= 1, `${where}: stays upstairs, its plan is ${JSON.stringify(bot.plan)}`)
    const [x, z] = [[-16, -12], [16, 12], [-16, 12], [16, -12]].filter(([x, z]) => far(x, z) < 20).sort((a, b) => far(b[0], b[1]) - far(a[0], a[1]))[0], from = far(x, z)
    step(x, z); step(x, z, Button.fire); step(x, z)
    // Ears are off by a part of the distance, up to so much to both sides. It goes to the place they tell, until it sees that nobody is there.
    let nearest = Infinity, furthest = 0, off = Infinity
    for (let i = 0; i < 14 * TICK && nearest > 4; i++) {
      step()
      const { index, x: hx, z: hz } = bot.plan
      if (index === 1001) { off = Math.hypot(hx - x, hz - z); nearest = Math.min(nearest, far(hx, hz)) }
    }
    assert.ok(off < Math.SQRT2 * (0.6 + 0.2 * from), `${where}: looks ${off.toFixed(1)} m beside the place of the shot, ${from.toFixed(1)} m away`)
    assert.ok(nearest <= 4, `${where}: heard a shot ${from.toFixed(1)} m away and came no nearer than ${nearest.toFixed(1)} m`)
    for (let i = 0; i < 10 * TICK; i++) { step(); furthest = Math.max(furthest, far(x, z)) }
    assert.ok(furthest > 8, `${where}: stays where nobody is`)
  }
  const mean = all.reduce((a, b) => a + b, 0) / all.length / TICK
  assert.ok(rare.length <= 1, rare.join('\n'))
  assert.ok(mean < 12.5, `places are out of sight for up to ${mean.toFixed(1)} s, a walk without a plan takes about 14 s`)
})

test('among many nobody goes looking for rivals while a map takes a breath between its goals, but everybody does where it never asks for anything', () => {
  const looks = (count: number, asks: boolean) => {
    const map: MapSim = { ...loftMap, rules: options => { const rules = loftMap.rules(options); return { ...rules, goals: (world, r) => asks && world.tick < 3 * TICK ? rules.goals(world, r) : [] } } }
    const world = new World(map, { teams: Array(count).fill(-1), settings: {}, random: createRandom(3), countdown: 1 }), crew = createBots(world, { slots: world.runners.map(r => r.slot), skill: 'regular', random: createRandom(53), nav })
    let n = 0, astray = 0
    for (let i = 0; i < 40 * TICK; i++) {
      world.step(world.runners.map((_, slot) => crew.command(slot)))
      for (const { plan, senses } of crew.bots.values()) {
        if (plan.kind === 'roam' && plan.index >= 0) n++
        if (plan.kind === 'fight' && senses.contacts.some(c => c.slot !== plan.index && c.x === plan.x && c.z === plan.z)) astray++
      }
    }
    return { n, astray }
  }
  assert.ok(looks(2, true).n > 0, 'two look for each other')
  assert.equal(looks(3, true).n, 0, 'three meet anyway')
  const { n, astray } = looks(6, false)
  assert.ok(n > 0, 'nothing but the others to play for, and nobody looks for them')
  assert.equal(astray, 0, 'steps in which a fight goes to somebody else than the one it names')
  // A shot in the air as in a shaft, where the floor below is as near as one gets, or on the floor. Whoever was there and found nobody forgets it.
  // In the same step it has somewhere else to go, also when nothing is worth a walk, and it really leaves.
  for (const skill of skills) for (let seed = 1; seed <= 3; seed++) for (const [from, shot] of [[[0, 8], [0, -5, 3]], [[0, 0], [0, -6]]] as [Spot, Spot][]) {
    const at: Record<number, Spot> = { 0: from }, { world, crew, step } = among([-1, -1, -1, -1], [], skill, [0], seed, at), [me] = world.runners
    for (let i = 0; i < TICK; i++) step([0])
    at[1] = shot
    step([0]); step([0], { 1: { buttons: Button.fire } }); step([0])
    delete at[0]; delete at[1]
    const bot = crew.bots.get(0)!, sign = bot.senses.contacts[1], goes = () => (bot.plan.kind === 'roam' && bot.plan.index === 1001) || (bot.plan.kind === 'fight' && bot.plan.index === 1)
    let heard = false, went = false, forgot = false
    for (let i = 0; i < 10 * TICK && !forgot; i++) { went = goes(); step([0]); heard ||= sign.tick > 0; forgot = heard && sign.tick === -Infinity }
    const { plan } = bot, { foe } = bot as unknown as { foe: { slot: number } | null }, off = () => Math.hypot(me.x - sign.x, me.z - sign.z)
    const where = `${skill}, seed ${seed}, a shot heard at ${[sign.x, sign.y, sign.z].map(v => v.toFixed(1)).join()}, ${off().toFixed(1)} m away`, then = `its plan is ${JSON.stringify(plan)}`
    assert.ok(forgot, `${where}: ${heard ? 'still knows of it after 10 s' : 'does not hear it'}, ${then}`)
    assert.ok(went && sign.y > (shot[2] ?? 0) - 0.5, `${where}: was not on the way there, ${then}`)
    assert.ok(!foe && plan.node >= 0 && Math.hypot(plan.x - sign.x, plan.z - sign.z) > 3, `${where}: has nowhere else to go, its rival is ${foe?.slot}, ${then}`)
    let furthest = 0
    for (let i = 0; i < 3 * TICK; i++) { step([0]); assert.ok(!goes(), `${where}: goes there again after ${(i / TICK).toFixed(2)} s`); furthest = Math.max(furthest, off()) }
    assert.ok(furthest > 4, `${where}: was no further than ${furthest.toFixed(1)} m away within 3 s, ${then}`)
  }
})

test('what was heard inside a wall counts for the nearest place from which it can have come', () => {
  // The crate of the last map stands where the net knows of it, and then three metres further on.
  for (const [{ map, ways }, shift] of [[{ map: loftMap, ways: new Nav(nav) }, 0], [rooms, 0], [storeys, 0], [storeys, 3]] as const) {
    const { data, start, height, owner, size, low, base } = ways, { space, runners: [me] } = new World(map, { teams: [-1, -1], settings: {}, random: createRandom(1), countdown: 1 }), { min, max } = map.level, random = createRandom(9)
    for (const pose of space.machine.poses) pose.x = shift
    ways.follow(space)
    // Whether one can stand there as things are now, looked at with the rules that move a runner.
    const holds = (i: number, x: number, z: number) => owner[i] < size && (ways.nodeScenes[owner[i]] & ways.bit) > 0 && space.water(x, height[i], z) <= height[i] + 1.25 && fits(space, me, x, height[i] + 0.02, z, !low[i])
    // The middle of a column can be free while a body has no room at the very point, up to a quarter of a metre beside it. On a ramp the ground there is a little higher or lower.
    const lands = (i: number, x: number, z: number) => fits(space, me, x, height[i] + 0.3, z, !low[i]) && !fits(space, me, x, height[i] - 0.3, z, !low[i])
    const middle = (c: number): [number, number] => [data.x + c % data.nx * data.cell, data.z + Math.floor(c / data.nx) * data.cell]
    // Upright places at first, and without one of them those where one must stay low. Every column of the map is looked at.
    const nearest = (x: number, y: number, z: number, most: number, kind: number) => {
      let least = Infinity
      for (let c = 0; c < data.nx * data.nz; c++) for (let i = start[c]; i < start[c + 1]; i++) {
        const [cx, cz] = middle(c), dy = height[i] - y, far = Math.hypot(cx - x, dy, cz - z)
        if (low[i] === kind && Math.abs(cx - x) <= most && Math.abs(cz - z) <= most && dy < 0.55 && dy > -1.6 && far < least && holds(i, cx, cz)) least = far
      }
      return least
    }
    let moved = 0, taken = 0
    for (let i = 0; i < 400; i++) {
      const x = min[0] + random() * (max[0] - min[0]), z = min[2] + random() * (max[2] - min[2]), y = i % 4 ? 0 : map === loftMap ? 4 : 3, blur = 0.6 + random() * 5, where = `${map.id}, crate ${shift}, ${[x, y, z, blur].map(v => v.toFixed(2)).join()}`
      const at = ways.standing(x, y, z, blur, space), own = ways.sample(x, y, z), known = own >= 0 && owner[own] < size, here = known && height[own] > y - 1.6
      // Whoever can stand right there is heard right there.
      const [cx, cz] = middle(ways.column(x, z))
      if (here && holds(own, cx, cz)) { assert.deepEqual(at, lands(own, x, z) ? null : { x: cx, y: height[own], z: cz }, `${where}: there is room in the middle of its column`); continue }
      if (here) taken++
      const upright = nearest(x, y, z, blur + data.cell, 0), left = upright < Infinity ? upright : nearest(x, y, z, blur + data.cell, 1)
      if (!at) {
        const below = known && !here && space.sees(x, y + 0.3, z, x, height[own] + 0.3, z), rides = [...base.keys()].some(n => base[n] !== STATIC && ways.y[n] <= y + 0.6 && Math.hypot(ways.x[n] - x, (ways.y[n] - y) * 1.5, ways.z[n] - z) < 2.5) && space.sees(x, y + 0.3, z, x, y + 1.5, z)
        assert.ok(left === Infinity || below || rides, `${where}: stays, and there is a place ${left.toFixed(2)} m away`)
        continue
      }
      moved++
      const s = ways.sample(at.x, at.y, at.z), far = Math.hypot(at.x - x, at.y - y, at.z - z)
      assert.ok(s >= 0 && height[s] === at.y && holds(s, at.x, at.z), `${where}: moved to ${[at.x, at.y, at.z].join()}, where nobody can stand`)
      assert.ok(Math.abs(far - left) < 0.01, `${where}: moved ${far.toFixed(2)} m to ${[at.x, at.y, at.z].join()}, and the nearest place is ${left.toFixed(2)} m away`)
    }
    assert.ok(moved > 15 && (!shift || taken > 0), `${map.id}, crate ${shift}: only ${moved} of 400 places were moved, ${taken} of them out of the crate`)
  }
})

test('beside an edge what was heard counts for the middle of its column, and on a ramp for that very point', () => {
  const { map, ways } = storeys, { space, runners: [me] } = new World(map, { teams: [-1, -1], settings: {}, random: createRandom(1), countdown: 1 })
  // The crate ends at 0.2. The column from 0.5 to 1 has room in its middle, and at 0.52 a body would stick in the crate.
  for (const pose of space.machine.poses) pose.x = 3.2
  ways.follow(space)
  assert.deepEqual([fits(space, me, 0.52, 0.02, -4.4, true), fits(space, me, 0.75, 0.02, -4.25, true)], [false, true])
  const at = ways.standing(0.52, 0, -4.4, 3, space)
  assert.ok(at && at.x === 0.75 && at.z === -4.25 && Math.abs(at.y) < 0.02, `beside the crate: ${JSON.stringify(at)}`)
  assert.equal(ways.standing(0.7, 0, -4.4, 3, space), null, 'beside the crate, where there is room')
  // One column of the ramp. Further up a body stands higher than in the middle, so at the height of the middle it would stick in the ramp.
  const middle = ways.height[ways.sample(-2.75, 1.7, 6)]
  assert.deepEqual([-2.95, -2.75, -2.55].map(x => fits(space, me, x, middle + 0.02, 6, true)), [true, true, false])
  for (const x of [-2.95, -2.75, -2.55]) assert.equal(ways.standing(x, 1.7, 6, 3, space), null, `on the ramp at ${x}`)
})

test('among many a turn, a jump, a push or a look around is no reason to give up what lies behind a wall, but standing there is', () => {
  // One look after the other, 0.2 s apart: metres a second, metres from the first place, and whether it is in the air, stops to look around or is away from the node.
  type Look = [speed: number, x: number, how?: 'air' | 'stops' | 'away']
  const slow: Look = [0, 0], cases: [name: string, looks: Look[], gives: number, why?: string][] = [
    ['brakes for one turn', [[6, 0], [0.3, 1], [6, 1.5], [0.3, 2.5], [6, 3]], -1],
    ['stands still', [[6, 0], [0.3, 1], [0, 1.03]], 2, 'stood'],
    ['jumps up and down', [slow, [0, 0, 'air'], slow, [0, 0, 'air'], slow], -1],
    ['still comes closer, slowly', [[0.4, 0], [0.4, 0.08], [0.4, 0.16], [0.4, 0.24]], -1],
    ['stops to look around, and goes on', [[6, 0], [0, 1, 'stops'], [0, 1, 'stops'], [0, 1, 'stops'], [0, 1], [3, 1.4]], -1],
    ['stops to look around, and stands', [[0, 0, 'stops'], [0, 0, 'stops'], slow, slow], 3, 'stood'],
    ['leaves the node and comes back', [slow, [0, 0, 'away'], slow, slow], 3, 'stood'],
    ['runs about there for two seconds', Array.from({ length: 12 }, (_, i): Look => [6, i % 2]), 10, 'two seconds'],
  ]
  const { crew } = among([-1, -1, -1, -1], [], 'regular', [0], 1, {}, 0, rooms), bot = crew.bots.get(0)!, sign = bot.senses.contacts[1], { r } = bot
  Object.assign(bot.plan, { kind: 'roam', index: 1001, since: 0 })
  cases.forEach(([name, looks, gives, why], k) => {
    const first = (k + 1) * 1000
    sign.tick = first - 200
    const said = looks.map(([speed, x, how], i) => {
      const now = first + i * 24
      Object.assign(r, { x, z: 0, vx: speed, vz: 0, grounded: how !== 'air' })
      bot['pauseUntil'] = how === 'stops' ? now + 1 : 0
      const one = bot['givesUp'](sign, how !== 'away', now), reason = bot.peek.why
      // It is asked twice in one step.
      assert.equal(bot['givesUp'](sign, how !== 'away', now), one, `${name}: another answer in the same step`)
      return one && reason
    })
    assert.equal(said.findIndex(Boolean), gives, `${name}: ${said.join()}`)
    if (why) assert.equal(said[gives], why, name)
  })
})

test('whoever gets no nearer, pushes, stands or goes round does something else, and in the air nobody is near to anything', () => {
  // One look after the other: the second, the seconds left to the goal, and whether it is in the air or swims. `gives` is the look at which a watch helps, or -1 for never.
  type Look = [second: number, left: number, how?: 'air' | 'swims']
  interface Case { name: string; looks: Look[]; gives: number; /** From one look to the next. */ metres?: number; pushes?: boolean }
  const still = (how?: 'air'): Look[] => [[1, 3, how], [2, 2.5, how], [2.9, 2, how], [3.1, 1.5, how]]
  const round = (how?: 'air'): Look[] => Array.from({ length: 26 }, (_, i): Look => [(i + 1) / 4, 9 - i / 5, how])
  const cases: Case[] = [
    // In the air beside the ramp it once seemed nearer than it was. Five seconds later it was stopped on the floor above, with a free way before it.
    { name: 'falls past the edge of a ramp and comes up again', looks: [[0.8, 2.94], [1.41, 1.84, 'air'], [2, 3.77], [3.2, 2.55], [5.3, 2.55], [6.2, 1.7], [6.43, 1.7, 'air'], [6.6, 1.4], [8, 0.9]], gives: -1 },
    { name: 'is in the air when the time is over, and lands no nearer', looks: [[0.5, 1.84], [5.6, 1.84, 'air'], [5.8, 1.84]], gives: 2 },
    { name: 'goes round and hops, and is nearer in the air only', looks: [[0.5, 1.84], [2, 1.2, 'air'], [3, 1.84], [4, 1.2, 'air'], [5.4, 1.2, 'air'], [5.6, 1.84]], gives: 5 },
    { name: 'goes round between two places that are a little nearer', looks: [[0.5, 1.84], [2, 1.8], [3.5, 1.7], [5, 1.8], [5.6, 1.7]], gives: 4 },
    { name: 'swims and gets no nearer', looks: [[0.5, 1.84], [3, 1.5, 'swims'], [6, 1.4, 'swims'], [8.1, 1.4, 'swims']], gives: 3 },
    { name: 'has no way at all', looks: [[1, Infinity], [3, Infinity], [4.9, Infinity], [5.1, Infinity]], gives: 3 },
    { name: 'pushes against something', looks: [[0.8, 3], [1.6, 2.5]], gives: 1, metres: 0, pushes: true },
    { name: 'pushes against something and hops', looks: [[0.8, 3, 'air'], [1.6, 2.5, 'air']], gives: 1, metres: 0, pushes: true },
    { name: 'stands in one place', looks: still(), gives: 3, metres: 0 },
    { name: 'hops in one place', looks: still('air'), gives: 3, metres: 0 },
    { name: 'goes round in one place for six seconds', looks: round(), gives: 23, metres: 2 },
    { name: 'hangs in the air and goes round in one place for six seconds', looks: round('air'), gives: 23, metres: 2 },
  ]
  const { crew } = among([-1, -1, -1, -1], [], 'regular', [0], 1, {}, 0, rooms), bot = crew.bots.get(0)!, { r } = bot, { size } = rooms.ways, node = rooms.ways.nodeAt(-15, 0.2, -8), wrong: string[] = []
  cases.forEach(({ name, looks, gives, metres = 8, pushes = false }, k) => {
    const first = (k + 1) * 3600
    /** Far from the goal, in one of two places in turn. The watch looks at the way that is left from wherever it is. */
    const look = (now: number, left: number, how: Look[2], other: boolean) => {
      Object.assign(r, { x: 6, y: 0, z: other ? metres : 0, grounded: !how, water: how === 'swims' ? 2 : 0 })
      Object.assign(bot, { field: { dist: new Float32Array(size).fill(left), next: new Int32Array(size).fill(-1) } })
      bot['unstick'](now)
    }
    Object.assign(bot.plan, { kind: 'roam', index: 1001, node, x: -15, y: 0, z: -8, radius: 2, act: 'reach' })
    Object.assign(bot, { many: true, foe: null, link: -1, wishX: pushes ? 1 : 0, wishZ: 0, escapeUntil: 0, nearestFor: -2, spotX: 99, stuckX: 6, stuckZ: 0, stuckAt: first, stuckCount: 0, stuckCounts: 0 })
    bot['trail'].length = 0
    look(first, looks[0][1], undefined, false)
    const helped = looks.findIndex(([second, left, how], i) => { look(first + Math.round(second * TICK), left, how, i % 2 === 0); return bot.stuckCounts > 0 })
    if (helped !== gives) wrong.push(`${name}: helped at look ${helped}, not at ${gives}`)
  })
  assert.equal(wrong.length, 0, `${wrong.length} cases\n${wrong.join('\n')}`)
})

test('among many whoever gave up a run-up still looks down for the next push off the ground', () => {
  for (const skill of skills.slice(1)) for (let seed = 1; seed <= 3; seed++) {
    const at: Record<number, Spot> = { 0: [-15, -8] }, { world, crew, step } = among([-1, -1, -1, -1], [], skill, [0], seed, at, 0, rooms), bot = crew.bots.get(0)!, { nav: net } = bot['crew'].routes!, where = `${skill}, seed ${seed}: `
    step([0])
    // Two walks over the open floor become ways with the Ram. The first needs a run and has room for it, the second goes from standing.
    const walks = Array.from({ length: net.count }, (_, k) => k).filter(k => net.way[k] === Way.walk && net.base[net.from[k]] === STATIC && net.base[net.to[k]] === STATIC)
    const run = walks.find(k => {
      const a = net.from[k], b = net.to[k], x = net.x[a], y = net.y[a], z = net.z[a], dx = net.x[b] - x, dz = net.z[b] - z, far = Math.hypot(dx, dz)
      return far > 1 && net.direct(x, y, z, x - dx / far * 1.6, y, z - dz / far * 1.6)
    })!, next = walks.find(k => net.from[k] !== net.from[run] && Math.hypot(net.x[net.to[k]] - net.x[net.from[k]], net.z[net.to[k]] - net.z[net.from[k]]) > 1)!
    net.way[run] = net.way[next] = Way.ram; net.need[run] = 1; net.need[next] = 0
    Object.assign(bot, { many: true, foe: null, link: -1, coming: -1 })
    /** Steps that it stands at the start of a way until it goes, or -1 when it gives that way up. */
    const stands = (k: number) => {
      const a = net.from[k]
      at[0] = [net.x[a], net.z[a], net.y[a] + 0.01]
      for (let i = 0; i < 3 * TICK; i++) {
        step([])
        bot['lower'] = -1
        if (bot['ready'](k, world.tick)) return i
        if (bot['blocked'].has(k)) return -1
        bot['lookAndUse']()
      }
      return NaN
    }
    assert.equal(stands(run), -1, `${where}does not give up a run-up that it cannot take`)
    assert.ok(bot['runBack'], `${where}was not on its way back when it gave up`)
    const waits = stands(next)
    assert.ok(waits >= 0, `${where}the view stays up at the next one, so it gives that up as well`)
  }
})

test('among many whoever heard something comes, looks and goes on, also when it lies inside a wall or cannot be seen', () => {
  // How far off the ears are is up to chance, so what was heard is put there by hand. `right` tells whether the place it went to is right, and what it saw when it let go: the place, metres to it, a free line from the eye.
  interface Scene { name: string; place: typeof rooms; from: Spot; heard: [x: number, y: number, z: number, blur: number]; fixed?: boolean; right(x: number, y: number, z: number, by: number, sees: boolean): boolean }
  const same = (ax: number, ay: number, az: number) => (x: number, y: number, z: number, by: number, sees: boolean) => x === ax && y === ay && z === az && by <= 3 && sees
  const scenes: Scene[] = [
    { name: 'inside a thick wall', place: rooms, from: [-2, 0], heard: [2.2, 0, -1, 3], right: (x, _, z, by, sees) => x > 3.3 && Math.hypot(x - 2.2, z + 1) < 2 && by <= 3 && sees },
    // Nearer than any other ground is that of a closed room.
    { name: 'near the middle of a thick block', place: rooms, from: [-15, 0], heard: [-7, 0, 0.2, 4.5], right: (x, _, z, by, sees) => x > -3.7 && Math.hypot(x + 7, z - 0.2) < 4 && by <= 3 && sees },
    // The way there leads along the wall, less than three metres from it.
    { name: 'behind a thin wall', place: rooms, from: [6, -11], heard: [10.4, 0, -1, 3], right: same(10.4, 0, -1) },
    { name: 'in the open', place: rooms, from: [6, -11], heard: [6, 0, 8, 3], right: same(6, 0, 8) },
    // As in a shaft. The floor below is as near as one gets.
    { name: 'high above the floor', place: rooms, from: [-15, -6], heard: [-15, 3, 8, 3], right: (x, y, z, by) => x === -15 && y === 3 && z === 8 && by <= 4.7 },
    // There is a floor below, and nobody falls through a wall. So it was somebody beside the wall, upstairs.
    { name: 'in a wall above a passage', place: storeys, from: [-10.5, 2], heard: [3.2, 3, -3, 3], right: (x, y, z, by, sees) => x > 5.3 && Math.abs(y - 3) < 0.1 && Math.hypot(x - 3.2, z + 3) < 3 && by <= 3 && sees },
    // The floor is there, and just now a moving part stands on it. The net does not know which side of it is seen from where.
    { name: 'inside a crate that moves', place: storeys, from: [-10.5, 2], heard: [-3.6, 0, -4.5, 3], right: (x, y, z, by) => Math.max(Math.abs(x + 4.5), Math.abs(z + 4.5)) > 1.85 && Math.abs(y) < 0.1 && by <= 4.7 },
    // As if no better place had been found: it stays inside the wall and nobody ever sees it.
    { name: 'where nobody can look', place: rooms, from: [6, 9], heard: [0.9, 0, -2, 3], fixed: true, right: (x, _, z, by) => x === 0.9 && z === -2 && by <= 5.5 },
  ]
  const wrong: string[] = []
  for (const { name, place, from, heard: [x, y, z, blur], fixed, right } of scenes) for (const skill of skills) for (let seed = 1; seed <= 3; seed++) for (const told of seed === 1 ? [true, false] : [true]) {
    const at: Record<number, Spot> = { 0: from }, { world, crew, step } = among([-1, -1, -1, -1], [], skill, [0], seed, at, 0, place), [me] = world.runners
    const bot = crew.bots.get(0)!, sign = bot.senses.contacts[1], goes = () => (bot.plan.kind === 'roam' && bot.plan.index === 1001) || (bot.plan.kind === 'fight' && bot.plan.index === 1)
    let early = 0, plans = 0, again = 0, gone = -1, end = '', still = 0, rest = 0, off = 0, furthest = 0, back = Infinity
    for (let i = 0; i < TICK; i++) { step([0]); if (goes()) early++ }
    delete at[0]
    if (told) Object.assign(sign, { x, y, z, blur, tick: world.tick })
    if (told && fixed) Object.assign(bot.settledContacts ?? [], { 1: { tick: world.tick, x, z, heard: { x, y, z } } })
    // Fourteen seconds to let go, and after that three whole seconds, however late it was.
    for (let i = 0; gone < 0 ? i < 14 * TICK : i <= gone + 3 * TICK; i++) {
      const was = { x: me.x, z: me.z, eye: me.y + me.eye }
      step([0])
      if (goes()) { if (gone < 0) plans++; else again++ }
      if (!told) continue
      // Whoever has arrived where it goes to afterwards may stand there, for this map has nothing else to do.
      still = plans && me.grounded && Math.hypot(me.vx, me.vz) < 0.5 && (gone < 0 || Math.hypot(bot.plan.x - me.x, bot.plan.z - me.z) > 2.5) ? still + 1 : 0
      rest = Math.max(rest, still / TICK)
      off = Math.hypot(sign.x - me.x, sign.z - me.z)
      if (gone >= 0) { furthest = Math.max(furthest, off); if (furthest > 4) back = Math.min(back, off) }
      if (gone >= 0 || sign.tick !== -Infinity) continue
      gone = i
      const by = Math.hypot(sign.x - was.x, sign.z - was.z), sees = world.space.sees(was.x, was.eye, was.z, sign.x, sign.y + 0.6, sign.z)
      if (!right(sign.x, sign.y, sign.z, by, sees)) end = `lets go after ${(i / TICK).toFixed(1)} s, ${by.toFixed(1)} m from ${[sign.x, sign.y, sign.z].map(v => v.toFixed(2)).join()}, which it ${sees ? 'sees' : 'does not see'}`
    }
    // Some levels stop now and then to look around. Nobody else stands about for a second.
    const most = 1 + abilities[skill].pauses[1] * 1.5, heard = bot.settledContacts?.[1]?.heard
    // Without a sound there is no plan for anybody at any time, and that is counted by name, not by what the bot says to have heard.
    const why = early || (!told && plans) ? `${early + plans} steps with a plan for somebody of whom it knows nothing` : !told ? '' : !plans ? 'never goes there' : gone < 0 ? 'still knows of it after 14 s' : end ? end : again ? `goes there again for ${again} steps` :
      furthest <= 4 ? `is no further than ${furthest.toFixed(1)} m away three seconds later` : back < 3 ? `leaves and is ${back.toFixed(1)} m from it again` : rest > most ? `stands still for ${rest.toFixed(1)} s` :
      bot.settledContacts && (heard?.x !== x || heard.y !== y || heard.z !== z) ? `no longer knows where it was heard: ${JSON.stringify(heard)}` : ''
    if (why) wrong.push(`${name}, ${skill}, seed ${seed}${told ? '' : ', nothing heard'}: ${why}`)
  }
  assert.equal(wrong.length, 0, `${wrong.length} cases\n${wrong.join('\n')}`)
})

test('after its ears only what a bot heard moves it, never the true place of the shot', () => {
  for (const skill of skills) for (let seed = 1; seed <= 3; seed++) {
    // Somebody shoots where the bot cannot see it, and the error of the ears is made so that the shot sounds as from x, z. How far off its ears may be is the same for both.
    const play = (place: Spot, x: number, z: number) => {
      const at: Record<number, Spot> = { 0: [-15, -6] }, { world, crew, step } = among([-1, -1, -1, -1], [], skill, [0], seed, at, 0, rooms), [me] = world.runners, { senses } = crew.bots.get(0)!
      const sign = senses.contacts[1], listen = senses.step.bind(senses), way: number[] = []
      let heard = false
      senses.step = (yaw, pitch) => { listen(yaw, pitch); if (!heard && sign.tick > 0) { heard = true; Object.assign(sign, { x, y: 0, z, blur: 4 }) } }
      for (let i = 0; i < TICK; i++) step([0])
      at[1] = place
      step([0]); step([0], { 1: { buttons: Button.fire } }); step([0])
      delete at[0]; delete at[1]
      for (let i = 0; i < 8 * TICK; i++) { step([0]); way.push(me.x, me.y, me.z, me.yaw, me.pitch) }
      assert.ok(heard, `${skill}, seed ${seed}: does not hear the shot at ${place.join()}`)
      return way
    }
    // In the closed room or behind the thick wall, and both sound as from inside the block. Then the first once more, but it sounds as from the open.
    const way = play([-8, 0], -5, 1), apart = (other: number[]) => Math.floor(way.findIndex((v, i) => v !== other[i]) / 5)
    assert.equal(apart(play([5, -8], -5, 1)), -1, `${skill}, seed ${seed}: the true place of the shot changes what it does`)
    assert.ok(apart(play([-8, 0], -15, 8)) >= 0, `${skill}, seed ${seed}: what it heard changes nothing`)
  }
})

test('what lies in the middle of the places where lives begin is the middle of the map for bots, in every way to play', () => {
  // Both sides begin in the west. Where only kills count everybody returns in the east, and teams open in the west all the same.
  const b = new LevelBuilder()
  b.box([-20, -1, -6], [20, 0, 6])
  for (const s of [-1, 1]) { b.box([Math.min(20 * s, 21 * s), 0, -6], [Math.max(20 * s, 21 * s), 8, 6]); b.box([-20, 0, Math.min(6 * s, 7 * s)], [20, 8, Math.max(6 * s, 7 * s)]) }
  b.spawn([-18, 0, -3], 270, 0); b.spawn([-18, 0, 3], 270, 1)
  b.free([13, 0, -3], 90); b.free([13, 0, 3], 90); b.free([18, 0, 0], 90)
  for (const x of [-15, 0, 15]) b.item('plate', [x, 0, 0])
  const map: MapSim = { id: 'long floor', teams: 2, level: b.finish(-10), rules: options => ({ ...halls[0].map.rules(options), machine() {} }) }, { data: nav } = buildNav(map)
  /** Which of the three things weighs most when a bot looks for somebody. */
  const middle = (mode?: string) => {
    const sim = simFor(map, mode), world = new World(sim, { teams: sim.teams ? [0, 1] : [-1, -1], settings: {}, random: createRandom(1), countdown: 1 })
    const crew = createBots(world, { slots: [0], skill: 'hard', random: createRandom(2), nav })
    world.step([crew.command(0)])
    const shares = crew.bots.get(0)!['crew'].places.map(place => place.share)
    assert.equal(shares.length, 3)
    return shares.indexOf(Math.max(...shares))
  }
  assert.deepEqual([middle(), middle('deathmatch'), middle('team-deathmatch')], [0, 2, 1])
})

test('a duel leaves what was heard where it was', () => {
  for (const skill of skills) {
    const at: Record<number, Spot> = { 0: [-2, 0] }, { world, crew, step } = among([-1, -1], [], skill, [0], 1, at, 0, rooms), sign = crew.bots.get(0)!.senses.contacts[1]
    for (let i = 0; i < TICK; i++) step([0])
    Object.assign(sign, { x: 2.2, y: 0, z: -1, blur: 3, tick: world.tick })
    for (let i = 0; i < 6 * TICK; i++) step([0])
    assert.ok(sign.x === 2.2 && sign.z === -1 && sign.tick > 0, `${skill}: ${JSON.stringify(sign)}`)
  }
})

/** Where somebody stands: x, z, and the height if it is not the floor. */
type Spot = [x: number, z: number, y?: number]
/** The first hall, or another place, with nothing to do in it but what lies there. Whoever has a place in `at` is held there, and whoever has neither a place nor a turn in `mine` stands outside. Nobody falls or has a charge. */
function among(teams: number[], items: MapSim['level']['items'], skill: Skill, slots: number[], seed: number, at: Record<number, Spot>, countdown = 0, place: { map: MapSim; ways: Nav } = halls[0]) {
  const { map, ways } = place, world = new World({ ...map, teams: Math.max(...teams) + 1, level: { ...map.level, items } }, { teams, settings: {}, random: createRandom(seed), countdown })
  const crew = createBots(world, { slots, skill, random: createRandom(seed + 50), nav: ways.data })
  return { world, crew, step(mine: number[], acts: Record<number, Partial<Command>> = {}) {
    for (const { slot } of world.runners) { const [x, z, y = 0.01]: Spot = at[slot] ?? [60 + slot * 3, 60]; if (at[slot] || !mine.includes(slot)) put(world, slot, x, y, z, { grounded: true }) }
    for (const r of world.runners) Object.assign(r, { health: vitals.health, shield: vitals.shield, charges: 0 })
    world.step(world.runners.map(({ slot }) => mine.includes(slot) ? { ...crew.command(slot) } : { ...idle(world), ...acts[slot] }))
  } }
}

test('among many whoever knows of somebody much nearer to a tool takes another one', () => {
  const items = [-6, 6].map(x => ({ kind: 'breaker' as const, at: [x, 0, -3] as [number, number, number] }))
  for (const skill of skills) for (let seed = 1; seed <= 3; seed++) {
    // The first tool it takes. For two seconds before anybody may move it looks at both places, so it knows who stands there before it sets out.
    const takes = (beside = -1) => {
      const { world, crew, step } = among([-1, -1, -1], items, skill, [0], seed, beside < 0 ? {} : { 1: [items[beside].at[0], -4.6] }, 2 * TICK), bot = crew.bots.get(0)!, rival = bot.senses.contacts[1]
      put(world, 0, 0, 0.01, 8)
      for (let i = 0; i < 2 * TICK; i++) { step([0]); bot.hand.set(0, 0) }
      assert.equal(rival.visible && rival.noticed, beside >= 0, `${skill}, seed ${seed}: whether it knows of somebody at the start`)
      let first = -1
      for (let i = 0; i < 6 * TICK && first < 0; i++) { step([0]); for (const e of world.events) if (e.type === 'pickup' && e.slot === 0) first = e.item }
      return { first, plan: JSON.stringify(bot.plan) }
    }
    const { first: tool, plan } = takes()
    assert.ok(tool >= 0, `${skill}, seed ${seed}: takes no tool with nobody there, its plan is ${plan}`)
    const then = takes(tool)
    assert.equal(then.first, 1 - tool, `${skill}, seed ${seed}: somebody stands beside tool ${tool}, its plan is ${then.plan}`)
  }
})

test('two friends who look for somebody do not look in one place', () => {
  const map: MapSim = { ...loftMap, teams: 2, rules: options => ({ ...loftMap.rules(options), goals: () => [] }) }
  let both = 0, same = 0
  const by: Record<string, [both: number, same: number]> = {}
  for (const skill of skills) for (let seed = 1; seed <= 3; seed++) {
    const mine = by[skill] ??= [0, 0]
    const world = new World(map, { teams: [0, 0, 1, 1, 1], settings: {}, random: createRandom(seed), countdown: 0 }), crew = createBots(world, { slots: [0, 1], skill, random: createRandom(seed + 50), nav })
    for (const slot of [0, 1]) put(world, slot, slot, 0.01, 0)
    for (let i = 0; i < 40 * TICK; i++) {
      for (const slot of [0, 1]) { const r = world.runners[slot]; Object.assign(r, { health: vitals.health, shield: vitals.shield + vitals.plate, charges: tools.charge.most }); for (const k of ['breaker', 'arc', 'piledriver', 'plumbline'] as const) { r.owned |= 1 << Tool[k]; r.ammo[Tool[k]] = tools[k].ammo } }
      for (const slot of [2, 3, 4]) put(world, slot, 60 + slot * 3, 0.01, 60, { health: vitals.health, grounded: true })
      world.step(world.runners.map(({ slot }) => slot < 2 ? { ...crew.command(slot) } : idle(world)))
      const [a, b] = [0, 1].map(slot => crew.bots.get(slot)!.plan)
      if (a.kind !== 'roam' || b.kind !== 'roam' || a.index < 0 || b.index < 0) continue
      both++; mine[0]++; if (a.index === b.index) { same++; mine[1]++ }
    }
  }
  assert.ok(both > 60 * TICK, `they look for somebody for only ${(both / TICK).toFixed(0)} s, steps by skill ${JSON.stringify(by)}`)
  assert.ok(same < both * 0.25, `both go to the same place for ${(same / both * 100).toFixed(0)}% of the time, steps by skill ${JSON.stringify(by)}`)
})

test('a beginner starts late for what the map begins to ask for, keeps moving until then, and lets go of it under fire', () => {
  const bare = hall(1), ways = buildNav(bare).data, open = 5 * TICK, middle = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1]
  const play = (skill: Skill, seed: number, { urgent = false, rival = false, hit = false, loft = false }) => {
    const plain = loft ? loftMap : bare, [x, z] = loft ? [12, -8] : [-4, -8]
    const map: MapSim = { ...plain, rules: options => ({ ...plain.rules(options), outcome: () => null, goals: world => world.tick < open ? [] : [{ x, y: 0, z, radius: 2, value: 5, act: 'hold', urgent }] }) }
    const world = new World(map, { teams: [0, 1], settings: {}, random: createRandom(seed), countdown: 1 }), [me] = world.runners
    const crew = createBots(world, { slots: [0], skill, random: createRandom(seed + 50), nav: loft ? nav : ways }), bot = crew.bots.get(0)!
    put(world, 0, loft ? -12 : 8, 0, loft ? 12 : 8)
    let begun = 0, goes = 0, still = 0, stood = 0
    for (let i = 0; i < 20 * TICK; i++) {
      // The other one is outside, or stands in the open and never falls.
      put(world, 1, rival ? -8 : 60, 0.01, rival ? 6 : 60, { health: vitals.health, shield: vitals.shield, grounded: true }); Object.assign(me, { health: vitals.health, shield: vitals.shield })
      if (hit) bot.senses.contacts[1].hurtAt = world.tick
      world.step([crew.command(0), idle(world)])
      if (world.tick < open) continue
      if (bot.plan.kind === 'goal') { begun ||= world.tick; goes++ }
      if (!begun) { still = Math.hypot(me.vx, me.vz) < 0.5 ? still + 1 : 0; stood = Math.max(stood, still) }
    }
    return { late: ((begun || Infinity) - open) / TICK, goes, stood: stood / TICK }
  }
  const seeds = Array.from({ length: 9 }, (_, i) => i + 1), late = (skill: Skill, urgent = false) => seeds.map(seed => play(skill, seed, { urgent }).late)
  const [easy, regular, hard] = (['easy', 'regular', 'hard'] as const).map(skill => late(skill)), where = `easy ${easy.map(v => v.toFixed(1)).join(' ')}, regular ${regular.map(v => v.toFixed(1)).join(' ')}, hard ${hard.map(v => v.toFixed(1)).join(' ')} s`
  assert.ok(Math.min(...easy) >= abilities.easy.starts[0] && Math.max(...easy) < 9 && middle(easy) > middle(regular) + 1 && Math.max(...hard) < 0.5, where)
  assert.ok(Math.max(...late('easy', true)) < 2.5, 'waits although it is urgent')
  // Where there is something else to do it does that.
  for (const seed of seeds) { const { stood } = play('easy', seed, { loft: true }); assert.ok(stood < 2.5, `seed ${seed}: stands about for ${stood} s`) }
  const [calm, hit] = [false, true].map(hit => seeds.reduce((sum, seed) => sum + play('easy', seed, { rival: true, hit }).goes, 0) / seeds.length / TICK)
  assert.ok(hit < calm * 0.8, `goes there for ${calm.toFixed(1)} s with somebody in view, and for ${hit.toFixed(1)} s under fire`)
})

test('what is urgent is tried again soon after it failed, and nobody walks off in the meantime', () => {
  const goal = { x: 17, y: 4, z: -12, radius: 1.5, value: 9, act: 'hold' as const, urgent: true }
  const rising: MapSim = { ...loftMap, rules: options => ({ ...loftMap.rules(options), goals: () => [goal] }) }, places = new Nav(nav)
  for (const skill of skills) for (let seed = 1; seed <= 4; seed++) {
    const world = new World(rising, { teams: [-1], settings: {}, random: createRandom(seed), countdown: 1 }), [me] = world.runners
    const crew = createBots(world, { slots: [0], skill, random: createRandom(seed + 50), nav }), bot = () => crew.bots.get(0)! as unknown as { given: Map<number, number> }
    const step = () => world.step([crew.command(0)]), left = () => Math.hypot(goal.x - me.x, goal.z - me.z) + 2 * Math.abs(goal.y - me.y)
    for (let i = 0; i < TICK; i++) step()
    // As after a way that did not work out.
    bot().given.set(places.nodeAt(goal.x, goal.y + 0.2, goal.z), world.tick + 12 * TICK)
    let taken = 0
    while (left() > 2.5 && taken < 12 * TICK) { step(); taken++ }
    assert.ok(taken < 10 * TICK, `${skill}, seed ${seed}: ${left().toFixed(1)} m away after ${taken / TICK} s`)
  }
})

test('whoever looks for a rival decides the same, wherever that one stands unseen and silent', async () => {
  for (const id of ['heliostat', 'sluice', 'counterweight']) {
    const map = await loadMap(id), data = readNav(id)!, places = new Nav(data)
    let compared = 0, moved = 0
    for (const skill of ['easy', 'expert'] as const) for (let seed = 1; seed <= 4; seed++) {
      const random = createRandom(seed + 90)
      const twins = [0, 1].map(() => {
        const world = new World(map, { teams: map.teams ? [0, 1] : [-1, -1], settings: {}, random: createRandom(seed), countdown: 1 })
        return { world, crew: createBots(world, { slots: [0], skill, random: createRandom(seed + 50), nav: data }), n: -1 }
      })
      const [{ world }] = twins, me = world.runners[0]
      // Two places far apart, neither beside something that would be taken.
      for (const [i, twin] of twins.entries()) while (twin.n < 0) {
        const n = Math.floor(random() * places.size), x = places.x[n], y = places.y[n], z = places.z[n], other = twins[0].n
        if (places.base[n] !== STATIC || world.items.some(o => Math.hypot(o.x - x, o.z - z) < 2) || Math.hypot(x - me.x, z - me.z) < 14 || world.space.sees(me.x, me.y + 1.6, me.z, x, y + 1.2, z)) continue
        if (!i || Math.hypot(places.x[other] - x, places.z[other] - z) > 14) twin.n = n
      }
      const hold = ({ world: { runners: [, r] }, n }: typeof twins[0]) => Object.assign(r, { x: places.x[n], y: places.y[n], z: places.z[n], vx: 0, vy: 0, vz: 0, health: vitals.health })
      // Until the flood is near, for the water takes somebody in the cellar and everybody reads that.
      for (let i = 0; i < 17 * TICK; i++) {
        const [a, b] = twins.map(twin => { hold(twin); const command = twin.crew.command(0); return { ...command } })
        if (twins.some(twin => twin.crew.bots.get(0)!.senses.contacts[1].visible)) break
        assert.deepEqual(a, b, `${id}, ${skill}, seed ${seed}, step ${i}`)
        for (const twin of twins) twin.world.step([a, idle(twin.world)])
        compared++; if (a.forward || a.right) moved++
      }
    }
    assert.ok(compared > 20 * TICK && moved > compared / 2, `${id}: ${compared} steps, ${moved} of them on the way`)
  }
})

test('whoever watches a bot sees where it goes, not a wall', () => {
  let looked = 0, faced = 0
  for (const skill of ['regular', 'hard'] as const) for (const seed of [21, 22, 23]) {
    const r = playRound({ map: loftMap, nav, bots: 4, skills: [skill], seed, settings: {}, trace: false })
    looked += r.looked; faced += r.faced
    assert.deepEqual(r.stares.filter(s => s.seconds > 1.5), [], `${skill}, seed ${seed}`)
  }
  assert.ok(looked > 200 && faced < looked * 0.07, `a wall fills the picture in ${(faced / looked * 100).toFixed(1)}% of ${looked.toFixed(0)} s`)
})

test('a look around is one motion that ends softly', () => {
  for (const turn of [0.3, 1.5, -3]) {
    const hand = new Hand(abilities.hard, createRandom(1))
    let before = 0, over = 0, time = 0
    for (let i = 0; i < 3 * TICK; i++) {
      const { yaw } = hand
      hand.drift(turn, 0.2)
      const step = hand.yaw - yaw
      assert.ok(hand.speed * TICK <= 5 + 1e-9 && Math.abs(step - before) * TICK < 2.6, `from ${before * TICK} to ${step * TICK} radians a second`)
      before = step
      over = Math.max(over, turnTo(turn, hand.yaw) * Math.sign(turn))
      if (Math.abs(turnTo(turn, hand.yaw)) > 0.05) time = i / TICK
    }
    assert.ok(over < 0.01 && time < 1.3, `${over} too far, there after ${time} s`)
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
    assert.deepEqual([...r.stays.filter(s => s.seconds > 8), ...r.circles], [])
    assert.ok(r.kills.length > 20, `only ${r.kills.length} kills`)
  }
})

test('a vent that throws a bot up does not keep it', async () => {
  const map = await loadMap('heliostat'), nav = readNav('heliostat')
  // Alone below the hood of the Bellows, which is open to one side only. These four once needed 7 to 10 seconds.
  for (const seed of [8, 9, 61, 112]) {
    const world = new World(map, { teams: [-1, -1], settings: {}, random: createRandom(seed), countdown: 1 })
    const crew = createBots(world, { slots: [0], skill: skills[seed % 4], random: createRandom(seed + 9), nav }), r = world.runners[0]
    world.step([crew.command(0), idle(world)])
    Object.assign(r, { x: 18.4 + (seed % 3 - 1) * 0.6, y: 0.5, z: -8.5 + (seed % 5 - 2) * 0.3, vx: 0, vy: 0, vz: 0 })
    let ticks = 0
    while (ticks < 7 * TICK && Math.hypot(r.x - 18.4, r.z + 8.5) <= 3) { world.step([crew.command(0), idle(world)]); ticks++ }
    assert.ok(ticks < 7 * TICK, `seed ${seed} is still in the shaft after 7 s`)
  }
  // The round in which one was caught there for 20 seconds.
  const caught = playRound({ map, nav, bots: 6, skills: ['regular'], seed: 3, settings: {}, trace: false })
  assert.deepEqual([...caught.stays, ...caught.circles].filter(({ at }) => Math.hypot(at[0] - 18.4, at[2] + 8.5) < 6), [])
})

test('whoever looks elsewhere on the way beside an edge does not slip off it', async () => {
  // From the Plumbline of Heliostat the way back runs along the deep. With the eyes to the side the keys lead a little outwards.
  const map = await loadMap('heliostat'), data = readNav('heliostat')!, fell: string[] = []
  for (const yaw of [4.9, 5.2]) for (let seed = 1; seed <= 40; seed++) {
    const world = new World(map, { teams: [-1], settings: {}, random: createRandom(seed), countdown: 0 }), crew = createBots(world, { slots: [0], skill: skills[seed % 4], random: createRandom(seed + 40), nav: data })
    for (let i = 0; i < 8; i++) world.step([crew.command(0)])
    put(world, 0, 27.3, 0.01, -16.6, { vx: -4.6 - seed % 3, vz: 3 + seed % 4 * 0.5 }); crew.bots.get(0)!.hand.set(yaw, 0)
    for (let i = 0; i < 1.5 * TICK; i++) { world.step([crew.command(0)]); if (world.runners[0].y < -1) { fell.push(`${seed} at ${yaw}`); break } }
  }
  assert.deepEqual(fell, [])
})

test('a drop over the deep is steered straight, also when the one before it needed a look aside', async () => {
  // On Heliostat from the upper floor down to the balcony with the Plumbline, over a gap.
  const map = await loadMap('heliostat'), data = readNav('heliostat')!, deep: string[] = []
  for (const aside of [1, -1]) for (let seed = 1; seed <= 24; seed++) {
    const world = new World(map, { teams: [-1], settings: {}, random: createRandom(seed), countdown: 0 }), crew = createBots(world, { slots: [0], skill: skills[seed % 4], random: createRandom(seed + 40), nav: data })
    const [me] = world.runners, bot = crew.bots.get(0)!, { nav } = bot['crew'].routes!
    const drop = nav.way.findIndex((way, k) => way === Way.fall && Math.hypot(nav.x[nav.from[k]] - 16.75, nav.z[nav.from[k]] + 19.25) < 0.3 && nav.y[nav.from[k]] > 4 && Math.hypot(nav.x[nav.to[k]] - 24.25, nav.z[nav.to[k]] + 16.75) < 0.3)
    assert.ok(drop >= 0)
    for (let i = 0; i < 8; i++) world.step([crew.command(0)])
    put(world, 0, 16.8, 4.53, -19.6); bot['aside'] = aside; bot['board'](drop)
    let flew = false
    for (let i = 0; i < 3 * TICK && !(flew && me.grounded) && me.y > -2; i++) { world.step([crew.command(0)]); flew ||= !me.grounded && me.y < 4 }
    if (me.y < -0.5) deep.push(`${seed} ${aside}`)
    assert.ok(flew, `it did not drop, seed ${seed}`)
  }
  assert.deepEqual(deep, [])
})

test('in the last stand nobody hops or runs off the bridge without being hit', async () => {
  const map = await loadMap('counterweight'), nav = readNav('counterweight')!
  let falls = 0, rounds = 0
  for (let seed = 1; seed <= 6; seed++) {
    const world = new World(map, { teams: [0, 1], settings: { rounds: 5 }, random: createRandom(seed), countdown: 1 }), { state } = world.rules
    const crew = createBots(world, { slots: [0, 1], skill: 'easy', random: createRandom(seed + 50), nav }), stood = [-1000, -1000], hit = [-1000, -1000]
    for (let i = 0, round = 0; i < 200 * TICK && round < 3; i++) {
      world.step([crew.command(0), crew.command(1)])
      if (state.over === world.tick) { round++; rounds++ }
      for (const e of world.events) if (e.type === 'hit') hit[e.slot] = world.tick
      for (const r of world.runners) {
        if (!r.alive || !state.fall || state.over) { stood[r.slot] = -1000; continue }
        if (r.grounded && r.y > 4.4) stood[r.slot] = world.tick
        // From the top to the water below it, within a second and a half.
        else if (r.y < 3.6 && world.tick - stood[r.slot] < 1.5 * TICK) { if (stood[r.slot] - hit[r.slot] > 0.5 * TICK) falls++; stood[r.slot] = -1000 }
      }
    }
  }
  assert.ok(rounds >= 12 && falls <= 8, `${falls} falls in ${rounds} rounds`)
})

test('one who knows the map may be at the first light before it counts, a beginner never is', async () => {
  const map = await loadMap('heliostat'), nav = readNav('heliostat')
  const comes = (skill: Skill) => Array.from({ length: 12 }, (_, seed) => {
    const world = new World(map, { teams: Array(5).fill(-1), settings: {}, random: createRandom(seed), countdown: 1 })
    const crew = createBots(world, { slots: [0, 1, 2, 3, 4], skill, random: createRandom(seed + 9), nav })
    for (let i = 0; i < 6.5 * TICK; i++) world.step(world.runners.map(r => crew.command(r.slot)))
    const [light] = world.goals(world.runners[0])
    assert.equal(light.act, 'reach', 'the light has not landed yet')
    return [...crew.bots.values()].filter(b => b.plan.kind === 'goal' && Math.hypot(b.r.x - light.x, b.r.z - light.z) < 5).length
  })
  const experts = comes('expert')
  assert.ok(Math.max(...experts) === 1 && experts.filter(n => n).length >= 5 && experts.includes(0), experts.join())
  assert.equal(Math.max(...comes('easy')), 0)
})

test('what flies behind a wall is not known, and a charge there is only heard', () => {
  /** For many bots at z the steps from the start and from the first bounce until they react to a thing, if they do. */
  const reactions = (wall: boolean, z: number, thing: Partial<Projectile>) => Array.from({ length: 48 }, (_, seed) => {
    const { world, bot, step } = meeting(field(wall), 'expert', seed, [30, -30], false)
    Object.assign(world.runners[0], { z }); bot.hand.set(0, 0)
    world.projectiles.push({ id: 1, kind: 'slug', owner: 1, seq: -1, index: 0, x: 0, y: 1.2, z: -22, vx: 0, vy: 0, vz: 38, age: 0, bounces: 0, stuck: -1, ox: 0, oy: 0, oz: 0, ...thing })
    let bounced = 0
    for (let i = 1; i < TICK; i++) {
      const { dodgeUntil, returning } = bot as unknown as { dodgeUntil: number; returning: unknown }
      if (returning || dodgeUntil > world.tick) return { after: i, heard: i - bounced }
      step()
      if (!bounced && world.events.some(e => e.type === 'bounce')) bounced = i
    }
    return null
  }).filter(reaction => reaction !== null)
  const open = reactions(false, 0, {}).length
  assert.ok(open >= 20, `${open} of 48 react in the open`)
  assert.deepEqual(reactions(true, 0, {}), [], 'nobody sees through a wall')
  // It falls to the floor just behind the wall. No reaction before the ear had its time.
  const ears = reactions(true, -3.6, { kind: 'charge', y: 0.8, z: -6.2, vy: -4, vz: 0 })
  assert.ok(ears.length >= 6, `${ears.length} of 48 hear it`)
  assert.ok(ears.every(({ after, heard }) => heard < after && heard > 0.12 * TICK), JSON.stringify(ears))
})

test('nobody fires before the light of Heliostat has landed', async () => {
  const map = await loadMap('heliostat'), nav = readNav('heliostat')
  for (let seed = 1; seed <= 4; seed++) {
    const world = new World(map, { teams: Array(6).fill(-1), settings: {}, random: createRandom(seed), countdown: 1 })
    const crew = createBots(world, { slots: [0, 1, 2, 3, 4, 5], skill: 'hard', random: createRandom(seed + 77), nav }), fired: string[] = []
    for (let i = 0; i < 12 * TICK && (i < 2 || world.goals(world.runners[0])[0].act === 'reach'); i++) {
      // Everybody has everything, so that nothing but the rule keeps them.
      for (const r of world.runners) { r.owned = 31; r.ammo.fill(9) }
      world.step(world.runners.map(r => crew.command(r.slot)))
      for (const e of world.events) if (e.type === 'fire' || e.type === 'throw') fired.push(`${e.type} of ${e.slot} at step ${world.tick}`)
    }
    assert.ok(world.tick > 6 * TICK)
    assert.deepEqual(fired, [])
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
