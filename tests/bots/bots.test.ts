import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import game from '../../game.json' with { type: 'json' }
import { buildNav, printOf } from '../../src/bots/build.ts'
import { Hand, turnTo } from '../../src/bots/hand.ts'
import { createBots, type Skill } from '../../src/bots/index.ts'
import type { Bot, Crew } from '../../src/bots/bot.ts'
import { MOVER, Nav, STATIC, VERSION, Way, halves } from '../../src/bots/nav.ts'
import { LOOK, Senses, Watch } from '../../src/bots/senses.ts'
import { abilities } from '../../src/bots/skill.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { createRandom } from '../../src/sim/random.ts'
import { eyeHeight } from '../../src/sim/move.ts'
import { TICK, body, tools } from '../../src/sim/tuning.ts'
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
        Object.assign(r, { owned: 1, health: 100, shield: 100 }); r.ammo.fill(50); foe.health = foe.shield = 100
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
        me.health = far.health = close.health = 100; me.vx = me.vz = 0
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
        Object.assign(foe, { health: 100, shield: 100 })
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

test('a rival who ducks behind a crate between two looks is not seen to duck', () => {
  const world = start(), [me, rival] = world.runners, watch = new Watch(world), senses = new Senses(watch, me, abilities.expert, () => 0.5), known = senses.contacts[1]
  put(world, 0, -18, 0.01, -12); put(world, 1, -18, 0.01, -20.45)
  let hidden = 0
  while (world.tick < 95) {
    const ducks = world.tick >= 65 && world.tick < 70
    world.step([idle(world), { ...idle(world), buttons: ducks ? Button.slide : 0, right: ducks ? 1 : 0 }])
    watch.step(); senses.step(0, 0)
    if (ducks) { assert.ok(rival.low && !world.space.shows(me, rival)); hidden++ }
    if (world.tick < 65) continue
    assert.ok(known.visible && known.noticed, 'both looks reach')
    assert.equal(known.low, false, `step ${world.tick}`)
  }
  assert.equal(hidden, 5)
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
        seen: all.map(({ r, senses }) => senses.contacts[o.slot].visible && [0.55, 0.85, 1.15, 1.6].some(up => world.space.sees(r.x, r.y + eyeHeight(r), r.z, o.x, o.y + up, o.z))) }))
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
  const all: number[] = [], empty: MapSim = { ...loftMap, rules: options => ({ ...loftMap.rules(options), goals: () => [] }) }, { items } = loftMap.level
  for (const skill of skills) for (let seed = 1; seed <= 3; seed++) {
    const world = new World(empty, { teams: [-1, -1], settings: {}, random: createRandom(seed), countdown: 1 }), [me] = world.runners
    const crew = createBots(world, { slots: [0], skill, random: createRandom(seed + 50), nav }), far = (x: number, z: number) => Math.hypot(x - me.x, z - me.z), where = `${skill}, seed ${seed}`
    // Whoever has everything needs nothing that lies there. The other one stands outside, except for a single shot.
    const step = (x = 60, z = 60, buttons = 0) => {
      Object.assign(me, { health: 100, shield: 150 }); for (const k of ['breaker', 'arc', 'piledriver', 'plumbline'] as const) { me.owned |= 1 << Tool[k]; me.ammo[Tool[k]] = tools[k].ammo }
      put(world, 1, x, 0.01, z, { health: 100, grounded: true }); world.step([crew.command(0), { ...idle(world), buttons }])
    }
    // How long each place was out of its sight at most.
    const last = items.map(() => 0), gaps = items.map(() => 0)
    for (let i = 0; i < 60 * TICK; i++) {
      step()
      items.forEach(({ at: [x, y, z] }, n) => {
        const ahead = Math.abs(turnTo(crew.bots.get(0)!.hand.yaw, Math.atan2(me.x - x, me.z - z))) < 0.8 || far(x, z) < 2
        if (ahead && world.space.sees(me.x, me.y + eyeHeight(me), me.z, x, y + 0.6, z)) last[n] = i
        gaps[n] = Math.max(gaps[n], i - last[n])
      })
    }
    assert.ok(Math.max(...gaps) < 45 * TICK, `${where}: a place out of sight for ${Math.max(...gaps) / TICK} s`)
    all.push(...gaps)
    while (me.y > 1) step()
    const [x, z] = [[-16, -12], [16, 12], [-16, 12], [16, -12]].filter(([x, z]) => far(x, z) < 20).sort((a, b) => far(b[0], b[1]) - far(a[0], a[1]))[0], from = far(x, z)
    step(x, z); step(x, z, Button.fire); step(x, z)
    let nearest = Infinity, furthest = 0
    for (let i = 0; i < 14 * TICK && nearest > 4; i++) { step(); nearest = Math.min(nearest, far(x, z)) }
    assert.ok(nearest <= 4, `${where}: heard a shot ${from.toFixed(1)} m away and came no nearer than ${nearest.toFixed(1)} m`)
    for (let i = 0; i < 10 * TICK; i++) { step(); furthest = Math.max(furthest, far(x, z)) }
    assert.ok(furthest > 8, `${where}: stays where nobody is`)
  }
  const mean = all.reduce((a, b) => a + b, 0) / all.length / TICK
  assert.ok(mean < 12.5, `places are out of sight for up to ${mean.toFixed(1)} s, a walk without a plan takes about 14 s`)
})

test('among many nobody goes looking for rivals, so a map may take a breath between its goals', () => {
  const empty: MapSim = { ...loftMap, rules: options => ({ ...loftMap.rules(options), goals: () => [] }) }
  const looks = (count: number) => {
    const world = new World(empty, { teams: Array(count).fill(-1), settings: {}, random: createRandom(3), countdown: 1 }), crew = createBots(world, { slots: world.runners.map(r => r.slot), skill: 'regular', random: createRandom(53), nav })
    let n = 0
    for (let i = 0; i < 40 * TICK; i++) {
      world.step(world.runners.map((_, slot) => crew.command(slot)))
      for (const bot of crew.bots.values()) { const { plan } = bot as unknown as { plan: { kind: string; index: number } }; if (plan.kind === 'roam' && plan.index >= 0) n++ }
    }
    return n
  }
  assert.ok(looks(2) > 0, 'two look for each other')
  assert.equal(looks(3), 0, 'three meet anyway')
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
      put(world, 1, rival ? -8 : 60, 0.01, rival ? 6 : 60, { health: 100, shield: 100, grounded: true }); Object.assign(me, { health: 100, shield: 100 })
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
      const hold = ({ world: { runners: [, r] }, n }: typeof twins[0]) => Object.assign(r, { x: places.x[n], y: places.y[n], z: places.z[n], vx: 0, vy: 0, vz: 0, health: 100 })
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
