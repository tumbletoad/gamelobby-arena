// What must stay true about the yard. node --test maps/range/range.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { World } from '../../src/sim/world.ts'
import { createRandom } from '../../src/sim/random.ts'
import { idle } from '../../src/sim/runner.ts'
import { free } from '../../src/sim/move.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { TICK, body, countdown, energy, vitals } from '../../src/sim/tuning.ts'
import { Button, type Command, type Runner } from '../../src/sim/types.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { slotsFor } from '../../src/net/slots.ts'
import type { Controls } from '../../src/net/client.ts'
import { play } from '../../tests/net/links.ts'
import { match } from '../../tests/net/match.ts'
import { deck, perch, posts, rise, sample, samples, stones, yard } from './plan.ts'
import { back, sim } from './sim.ts'
import { place } from './targets.ts'

const players = 1
function begin(settings = {}, count = players) {
  const world = new World(sim, { teams: Array(8).fill(-1), players: count, settings, random: createRandom(1), countdown: 0 }), { runners, rules } = world
  /** As the host does it: a target gets its command from the rules. */
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * TICK; i++) { world.step(runners.map(r => r.slot < count ? idle(world.tick, r.yaw) : rules.steer!(r, world))); each?.() }
  }
  run(0.1)
  return { world, rules, runners, targets: runners.slice(count), me: runners[0], run }
}
const off = (r: Runner, [x, y, z]: readonly number[]) => Math.hypot(r.x - x, r.y - y, r.z - z)

test('the targets stand where they belong, can be hit at once, and nobody has to win', () => {
  const { world, targets, run } = begin()
  for (const [i, r] of targets.entries()) {
    assert.ok(off(r, place(posts[i]).at) < 0.1, `target ${i} is at ${r.x}, ${r.y}, ${r.z}`)
    assert.equal(r.safeLeft, 0)
    assert.equal(r.low, !!posts[i].low)
  }
  run(30)
  for (const [i, r] of targets.entries()) assert.ok(off(r, place(posts[i]).at) < 0.1)
  assert.equal(world.outcome, null)
})

test('a Ram on the wheel makes them walk their whole path, and another one brings them back', () => {
  const { world, rules, targets, me, run } = begin()
  const seen = targets.map(r => ({ west: r.x, east: r.x, north: r.z, south: r.z, top: 0 }))
  rules.rammed!(0, me, world)
  run(20, () => targets.forEach((r, i) => {
    const s = seen[i]
    s.west = Math.min(s.west, r.x); s.east = Math.max(s.east, r.x); s.north = Math.min(s.north, r.z); s.south = Math.max(s.south, r.z)
    s.top = Math.max(s.top, Math.hypot(r.vx, r.vz))
  }))
  for (const [i, { from, to, pace }] of posts.entries()) {
    const s = seen[i], far = Math.hypot(s.east - s.west, s.south - s.north), way = Math.hypot(to[0] - from[0], to[2] - from[2])
    assert.ok(far > way - 1 && far < way + 2, `target ${i} covers ${far.toFixed(1)} of ${way.toFixed(1)} m`)
    if (pace) assert.ok(s.top < pace + 1, `target ${i} walks at ${s.top.toFixed(1)} m/s`)
  }
  rules.rammed!(0, me, world)
  run(8)
  for (const [i, r] of targets.entries()) assert.ok(off(r, place(posts[i]).at) < 0.5, `target ${i} is back at its post`)
})

test('the setting of the lobby decides how they begin', () => {
  assert.equal(begin({ targets: 'walk' }).rules.state.walk, 1)
  assert.equal(begin({ targets: 'stand' }).rules.state.walk, 0)
})

test('a target has the shield and the health of a runner, falls like one and is back in less than a second', () => {
  const { world, me, targets: [r], run } = begin()
  world.hurt(r, vitals.shield + 90, me, 'riveter', 0, 0, 0)
  assert.deepEqual([r.shield, r.health], [0, vitals.health - vitals.through])
  world.hurt(r, 60, me, 'riveter', 0, 0, 0)
  assert.equal(r.alive, false)
  assert.equal(world.tally[me.slot].kills, 1)
  run(back / TICK + 0.05)
  assert.ok(r.alive && r.health === vitals.health && r.shield === vitals.shield && r.safeLeft === 0)
  assert.ok(off(r, posts[0].at) < 0.1)
})

test('a target that is left alone is whole again once its shield is back', () => {
  const { world, me, targets: [r], run } = begin()
  world.hurt(r, vitals.shield + 90, me, 'riveter', 0, 0, 0)
  run(vitals.off / TICK + vitals.shield / vitals.refill / TICK - 0.2)
  assert.equal(r.health, vitals.health - vitals.through)
  run(0.4)
  assert.deepEqual([r.shield, r.health], [vitals.shield, vitals.health])
})

test('a target that was pushed walks back, also one that fell off the deck', () => {
  const { world, me, targets, run } = begin()
  for (const r of targets) world.hurt(r, 1, me, 'ram', -13, 4, 3)
  let far = 0, low = Infinity
  run(1, () => { far = Math.max(far, off(targets[0], posts[0].at)); low = Math.min(low, targets[6].y) })
  assert.ok(far > 1 && low < 1, `the first one flew ${far.toFixed(1)} m, and the one on the deck got as low as ${low.toFixed(1)} m`)
  run(8)
  for (const [i, r] of targets.entries()) assert.ok(off(r, place(posts[i]).at) < 0.5, `target ${i} is at ${r.x}, ${r.y}, ${r.z}`)
})

test('whatever lies here is back within half a second', () => {
  const { world, me, run } = begin(), spot = world.items.findIndex(item => item.kind === 'breaker'), item = world.items[spot]
  Object.assign(me, { x: item.x, y: item.y + 0.02, z: item.z })
  run(0.05)
  assert.ok(me.owned & 2)
  me.ammo[1] = 0
  run(0.6)
  assert.ok(me.ammo[1] > 0, 'it fills up while one stands there')
  me.x += 5
  for (const [i, { kind }] of world.items.entries()) {
    // Somebody who can use all of it takes it once and goes on.
    const taker = Object.assign(me, { x: world.items[i].x, y: world.items[i].y + 0.02, z: world.items[i].z, vx: 0, vz: 0, health: 10, shield: 0, charges: 0, ammo: me.ammo.map(() => 0) })
    while (world.items[i].wait) run(1 / TICK)
    while (!world.items[i].wait) run(1 / TICK)
    taker.x += 5
    let steps = 0
    while (!world.events.some(e => e.type === 'return' && e.item === i) && steps < 1000) { run(1 / TICK); steps++ }
    assert.equal(steps, 60, kind)
  }
})

test('a target is no rival: whoever takes them down one after another gets no streak for it', () => {
  const { world, me, targets, run } = begin(), runs: number[] = []
  for (let i = 0; i < 6; i++) {
    for (const r of targets) if (r.alive) world.hurt(r, 250, me, 'riveter', 0, 0, 0)
    runs.push(...world.events.flatMap(e => e.type === 'death' ? [e.run] : []))
    run(1)
  }
  assert.ok(runs.length >= 2 * targets.length && runs.every(n => n === 1), runs.join(' '))
  assert.deepEqual([world.tally[me.slot].streak, world.tally[me.slot].best], [0, 0])
  assert.ok(slotsFor(match(2, 'range'), sim).every(s => s.bot === (s.name === 'Target')))
})

test('friends take the places of the last targets, and everybody has a start of their own', () => {
  for (let count = 1; count <= 4; count++) {
    const { runners, targets } = begin({}, count)
    assert.equal(targets.length, 8 - count)
    for (const r of runners) assert.ok(r.alive && Math.abs(r.x) < yard.east)
    for (const a of runners) for (const b of runners) if (a !== b) assert.ok(off(a, [b.x, b.y, b.z]) > 1.3)
  }
})

test('steps and shots on every sample belong to its material, and the core has their sounds', () => {
  const t = createTrace(), space = begin().world.space, x = yard.west + 1.5
  const sounds = JSON.parse(readFileSync(new URL('../../assets/sound/bank.json', import.meta.url), 'utf8')) as Record<string, unknown>
  for (const [i, surface] of samples.entries()) {
    const z = sample.first - i * sample.wide
    // The same look down as for the sound of a step.
    assert.equal(space.ray(t, x, 0.1, z, x, -0.3, z, Blocks.runners).solid?.surface, surface, `the floor of ${surface}`)
    assert.equal(space.ray(t, 0, 1.5, z, yard.west - 0.5, 1.5, z, Blocks.shots).solid?.surface, surface, `the wall of ${surface}`)
    for (const kind of ['step', 'land', 'slide', 'kick', 'impact']) assert.ok(`${kind}.${surface}` in sounds, `no sound ${kind}.${surface}`)
  }
})

/** Where somebody has to look to see the chest of somebody else. */
function aim(from: Runner, to: { x: number; y: number; z: number }) {
  const x = to.x - from.x, y = to.y + 1.2 - from.y - body.eye, z = to.z - from.z, steps = (angle: number) => Math.round(angle / (2 * Math.PI) * ANGLE_STEPS)
  return { yaw: (steps(Math.atan2(-x, -z)) + ANGLE_STEPS) % ANGLE_STEPS, pitch: steps(Math.atan2(y, Math.hypot(x, z))) }
}

test('the first shot counts, in the first step of the match and in the first step of every new life', () => {
  for (const wait of [0, 1, 2, 5]) {
    const world = new World(sim, { teams: Array(8).fill(-1), players: 1, settings: {}, random: createRandom(1), countdown: 60 }), [me, r] = world.runners
    let lives = 0, fired = -1, born = -1
    for (let i = 0; i < 60 + 4 * TICK && lives < 3; i++) {
      const shoot = world.tick >= 60 && r.alive && born >= 0 && world.tick - born >= wait && fired < born
      if (shoot) fired = world.tick
      const command: Command = { ...idle(world.tick, me.yaw), ...aim(me, r), buttons: shoot ? Button.fire : 0 }
      world.step(world.runners.map(r => r === me ? command : world.rules.steer!(r, world)))
      if (shoot) {
        assert.ok(r.shield < vitals.shield, `life ${lives}, ${wait} steps after it came`)
        lives++
        world.hurt(r, 500, me, 'riveter', 0, 0, 0)
      }
      if (r.alive && born <= fired && world.tick >= 60) born = world.tick
    }
    assert.equal(lives, 3)
  }
})

test('the first shot of a guest hits, and no target ever looks protected to them', () => {
  for (const rtt of [0, 60, 120]) {
    const victims: number[] = [], input = { yaw: 0, pitch: 0, buttons: 0 }, controls: Controls = { take: () => ({ ...input, forward: 0, right: 0, tool: -1 }) }
    let pictures = 0, lives = 0, alive = false
    play({ map: sim, paths: [{ rtt }], steps: countdown + 6 * TICK, input: () => controls, afterTick(w) { for (const e of w.events) if (e.type === 'shot' && e.slot === 0) victims.push(e.victim) }, picture(_, f) {
      const r = f.runners.find(r => r.slot === 1)
      if (r?.alive) { Object.assign(input, aim(f.self, r)); pictures++; assert.ok(!r.safeLeft, `life ${lives} at ${rtt} ms`); if (!alive) lives++ }
      alive = !!r?.alive
      // A key that is down before the start has to come up first.
      input.buttons = f.tick >= f.liveFrom ? Button.fire : 0
    } })
    assert.ok(pictures > 200 && lives > 1, `${lives} lives in ${pictures} pictures`)
    assert.equal(victims[0], 1, `the first one at ${rtt} ms`)
  }
})

test('a target takes nothing that lies here, and leaves it for the players', () => {
  const { world, targets, run } = begin(), owned = targets.map(r => [r.owned, r.charges, ...r.ammo])
  for (const item of world.items) for (const r of targets) {
    Object.assign(r, { x: item.x, y: item.y + 0.02, z: item.z, vx: 0, vy: 0, vz: 0, shield: 50 })
    run(0.02)
    assert.equal(item.wait, 0, item.kind)
  }
  assert.deepEqual(targets.map(r => [r.owned, r.charges, ...r.ammo]), owned)
})

test('a target comes back from wherever a push can take it, standing and walking', () => {
  const lost: string[] = []
  const places: [number, number, number][] = [[5, 0, -19], [5.5, 0, -22], [6, 0, -13], [8.2, 2.6, 6.2], [12, stones.height, 24], [0.5, stones.height, 24], [-12, stones.height, 24], [-13, perch.height, -14], [12, 0, 13], [12, deck.height, -20], [12, 2, -12], [3.2, 2.9, 13], [-13.5, 0, 24.5], [13.5, 0, 24.5]]
  for (let x = yard.west + 0.6; x < yard.east; x += 2.7) for (let z = yard.north + 0.6; z < yard.south; z += 2.9) places.push([x, 0, z], [x, deck.height, z])
  for (const walk of [false, true]) for (let from = 0; from < places.length; from += posts.length) {
    const { world, rules, targets, me, run } = begin({ targets: walk ? 'walk' : 'stand' })
    me.x = 13; me.z = 20
    const put = targets.map((r, i) => {
      const [x, y, z] = places[(from + i) % places.length], was = { x: r.x, y: r.y, z: r.z }
      Object.assign(r, { x, y: y + 0.02, z, vx: 0, vy: 0, vz: 0, grounded: false })
      if (!free(r, world.space)) Object.assign(r, was)
      return [x, y, z]
    })
    run(14)
    const near = targets.map(() => Infinity)
    run(walk ? 8 : 0.1, () => targets.forEach((r, i) => { const at = place(posts[i]).at; near[i] = Math.min(near[i], walk && posts[i].at[0] === 6 ? Math.abs(r.x - 6) + Math.abs(r.y - rise(r.z)) : off(r, at)) }))
    for (const [i, far] of near.entries()) if (far > (walk ? 2.2 : 0.5)) lost.push(`${walk ? 'walking' : 'standing'} ${i} from ${put[i].map(n => n.toFixed(1))}: ${far.toFixed(1)} m`)
    assert.ok(rules.state)
  }
  assert.deepEqual(lost, [])
})

test('a hot rivet stays where it was when its target goes back to its post, by itself and by the wheel', () => {
  for (const wheel of [false, true]) {
    const { world, rules, targets, me, run } = begin(), r = targets[6], left = place(posts[6]).at
    // Pushed off the deck into the room below it.
    Object.assign(r, { x: 6, y: 0.02, z: -21, vx: 0, vy: 0, vz: 0, grounded: false })
    Object.assign(me, { x: 6, y: 0, z: -18.5 })
    run(5)
    const command: Command = { ...idle(world.tick, me.yaw), ...aim(me, r), buttons: Button.alt }
    for (let i = 0; i < 40 && !world.projectiles.some(p => p.stuck === r.slot); i++) world.step(world.runners.map(o => o === me ? { ...command, seq: i, buttons: i % 20 < 10 ? Button.alt : 0 } : rules.steer!(o, world)))
    const rivet = world.projectiles.find(p => p.stuck === r.slot)
    assert.ok(rivet, 'it sticks in the target')
    if (wheel) rules.rammed!(0, me, world)
    let most = 0, back = false, was = { ...rivet }
    run(2.5, () => {
      if (world.projectiles.includes(rivet)) { most = Math.max(most, Math.hypot(rivet.x - was.x, rivet.y - was.y, rivet.z - was.z)); was = { ...rivet }; assert.ok(rivet.y < deck.height - deck.thick, `it is at ${rivet.y} m`) }
      back ||= off(r, left) < 1
    })
    assert.ok(back, 'the target is on the deck again')
    assert.ok(most < 0.3, `${most.toFixed(2)} m in one step`)
  }
})

test('the ledge takes a kick off the wall, from both sides, and no jump alone', () => {
  const { me, world, rules } = begin()
  /** Runs along the west wall, jumps so many metres before the ledge and kicks after so many steps. Answers how high one stands a second after the landing, without a key. */
  const go = (way: number, before: number, kick: number, low: boolean) => {
    const from = way < 0 ? perch.south : perch.north, yaw = Math.round((way < 0 ? 15 : 165) / 360 * ANGLE_STEPS)
    Object.assign(me, { x: -13.3, y: 0.02, z: from - way * (before + 3), vx: 0, vy: 0, vz: 0, grounded: true, kicks: 0, low: false, energy: energy.full, spent: 0 })
    let jumped = -1, landed = -1
    for (let i = 0; i < 400; i++) {
      if (jumped < 0 && (me.z - from) * -way <= before) jumped = i
      const since = jumped < 0 ? -1 : i - jumped
      const buttons = (since >= 0 && since < 8 || since >= kick && since < kick + 8 ? Button.jump : 0) | (low && since > 50 ? Button.slide : 0)
      world.step(world.runners.map(r => r === me ? { ...idle(world.tick, yaw), forward: landed < 0 ? 1 : 0, buttons } : rules.steer!(r, world)))
      if (landed < 0 && since > 20 && me.grounded) landed = i
      if (landed >= 0 && i === landed + 120) return me.y
    }
    return -1
  }
  for (const way of [-1, 1]) {
    for (const kick of [50, 54, 58]) assert.ok(Math.abs(go(way, 4, kick, false) - perch.height) < 0.05, `kick after ${kick} steps, way ${way}`)
    for (const before of [1, 2, 3, 4, 5]) for (const low of [false, true]) assert.ok(go(way, before, 1000, low) < 1, `a jump ${before} m before it, way ${way}`)
  }
})

/** The rules of the lobby itself, out of its own source beside this repository. */
interface Lobby { validRoundInfo(info: object, match: object, map: object): boolean; validResult(result: object, game: object, map: object): boolean }

test('the lobby takes what the host tells about a round, for 1 to 4 players', async () => {
  const { validRoundInfo, validResult } = await import(new URL('../../../gamelobby/shared/protocol.ts', import.meta.url).href) as Lobby
  const game = JSON.parse(readFileSync(new URL('../../game.json', import.meta.url), 'utf8')), map = game.maps.find((m: { id: string }) => m.id === 'range')
  for (let players = 1; players <= 4; players++) for (const bots of [0, 8]) {
    const m = { ...match(players, 'range'), modeId: map.modes?.[0]?.id, mapSettings: {} }, updates: [object, object?][] = []
    m.gameSettings.bots = bots
    const host = new ArenaAuthority(sim, m, { send() {}, update: (scores, teams) => updates.push([scores, teams]), finish() { assert.fail('nothing ends it') } })
    assert.equal(host.slots.length, 8, 'the targets are in the game')
    const info = { computerPlayers: host.computerPlayers, practice: host.practice }
    assert.equal(validRoundInfo(info, m, map), true, `${players} players`)
    for (let tick = 1; tick <= 240; tick++) host.tick(tick)
    assert.ok(updates.length)
    for (const [scores, teamScores] of updates) {
      assert.deepEqual(Object.keys(scores), m.players.map(p => p.id))
      assert.equal(validResult({ match: m, scores, teamScores, winner: null, ...info }, game, map), true)
    }
    host.dispose()
  }
})
