import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { ArenaAudio, Bit } from '../../src/audio/index.ts'
import type { Machine, Point } from '../../src/map/contract.ts'
import { simFor } from '../../src/map/modes.ts'
import type { ViewFrame } from '../../src/map/view.ts'
import type { Runner } from '../../src/sim/types.ts'
import { Button } from '../../src/sim/types.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { fits } from '../../src/sim/move.ts'
import { createRandom } from '../../src/sim/random.ts'
import { copyRunner, createRunner, idle } from '../../src/sim/runner.ts'
import { createTrace } from '../../src/sim/solids.ts'
import { Space } from '../../src/sim/space.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { World } from '../../src/sim/world.ts'
import { CONTESTED, NOBODY, clock, courses, facing, landing, landings, lightAt, scenes, sim, worth } from '../../maps/heliostat/sim.ts'
import { build } from '../../maps/heliostat/layout.ts'
import { lines } from '../../maps/heliostat/gleam.ts'
import { staying } from '../../maps/heliostat/light.ts'
import { light, mirrors, pane, shutter, stationNames, stations, top, upper, vents, ways, type StationName } from '../../maps/heliostat/plan.ts'
import { createMachineSound } from '../../maps/heliostat/sound/index.ts'
import { press, put } from '../sim/yard.ts'
import { home, spaceOf, walk } from './walk.ts'

const { level } = sim
const places = stationNames.map(name => stations[name])
const id = (name: StationName) => stationNames.indexOf(name)
const angle = (radians: number) => ((Math.round(radians / (Math.PI * 2) * ANGLE_STEPS) % ANGLE_STEPS) + ANGLE_STEPS) % ANGLE_STEPS
const towards = (dx: number, dz: number) => angle(Math.atan2(-dx, -dz))

const begin = (slots = 2, settings: Record<string, number> = {}, seed = 3) => {
  const world = new World(sim, { teams: Array(slots).fill(-1), settings, random: createRandom(seed), countdown: 0 })
  world.step([]); world.step([])
  return world
}
const names = (world: World) => world.events.flatMap(e => e.type === 'map' ? [e.name] : [])
/** Steps on and collects what the machine says. */
const run = (world: World, seconds: number, each?: () => void) => {
  const heard: string[] = []
  for (let i = 0; i < Math.round(seconds * TICK); i++) { each?.(); world.step([]); heard.push(...names(world)) }
  return heard
}
/** Steps on until something is so. Fails when that takes too long. */
const until = (world: World, seconds: number, what: string, done: () => boolean, each: () => void = () => {}) => {
  const last = world.tick + seconds * TICK
  while (!done()) {
    assert.ok(world.tick < last && !world.overAt, `${what} within ${seconds} s, ${world.overAt ? 'the round is over' : 'time is up'}`)
    world.step([]); each()
  }
}
/** Puts the light to rest at a station for a long time. */
const rest = (world: World, name: StationName) => {
  const { state } = world.rules, at = id(name)
  Object.assign(state, { from: at, to: at, left: -100000, next: -1, called: 0, go: world.tick + 100000 })
  stationNames.forEach((_, i) => { state['shut' + i] = i === at ? 1 : 0; state['turn' + i] = -100000; state['wheel' + i] = 0 })
}
/** In the light of a station, or `off` metres to the west of its middle. */
const stand = (world: World, slot: number, name: StationName, off = 0) => {
  const [x, y, z] = off ? stations[name].at : stations[name].stand ?? stations[name].at
  return put(world, slot, x - off, y + 0.02, z, { grounded: true })
}
const kill = (world: World, victim: number, killer: number) => { Object.assign(world.runners[victim], { safeLeft: 0, shield: 0 }); world.hurt(world.runners[victim], 1000, world.runners[killer], 'riveter', 0, 0, 0) }
const ram = (world: World, slot: number, name: StationName) => {
  const { wheel: { at: [x, y, z], face } } = stations[name], a = face * Math.PI / 180, dx = -Math.sin(a) * 2.2, dz = -Math.cos(a) * 2.2
  put(world, slot, x + dx, 0.02, z + dz, { ramWait: 0, grounded: true })
  const commands = []
  commands[slot] = press({ yaw: towards(-dx, -dz), pitch: angle(Math.atan2(y - 1.62, 2.2)) - ANGLE_STEPS, buttons: Button.ram })
  world.step(commands)
  const heard = names(world)
  commands[slot] = press()
  world.step(commands)
  return heard
}

test('the generated level is the one that layout.ts describes', () => {
  const fresh = build()
  assert.deepEqual(level.solids.map(s => s.name), fresh.solids.map(s => s.name))
  fresh.solids.forEach((s, i) => s.planes.forEach((v, k) => assert.ok(Math.abs(v - level.solids[i].planes[k]) < 1e-8, s.name)))
  assert.deepEqual(level.items, fresh.items)
  assert.deepEqual(level.spawns, fresh.spawns)
  assert.deepEqual(level.movers.map(m => m.id), fresh.movers.map(m => m.id))
})

describe('the light', () => {
  test('gives a point each second to whoever is alone in it, and nothing to two', () => {
    const world = begin()
    rest(world, 'dish')
    put(world, 1, 20, 0, 14)
    run(world, 5, () => stand(world, 0, 'dish'))
    assert.deepEqual(world.rules.points, [5, 0])
    assert.deepEqual(world.rules.work, [5, 0])
    assert.equal(world.rules.state.holder, 0)
    const heard = run(world, 5, () => { stand(world, 0, 'dish'); stand(world, 1, 'dish', 2) })
    assert.deepEqual(world.rules.points, [5, 0])
    assert.deepEqual(heard, ['contest'])
    assert.equal(world.rules.state.holder, CONTESTED)
    run(world, 1, () => { put(world, 0, 20, 0, 14); put(world, 1, 18, 0, 14) })
    assert.equal(world.rules.state.holder, NOBODY)
  })

  test('ends exactly at the edge of its circle and between its floors', () => {
    const world = begin(1)
    for (const name of stationNames) {
      rest(world, name)
      const [x, y, z] = stations[name].at, above = name === 'throat' ? light.throat : light.above
      const holds = (dx: number, dy: number) => { put(world, 0, x + dx, y + dy, z); return world.rules.goals(world, world.runners[0]) && (world.rules.step(world), world.rules.state.holder === 0) }
      assert.ok(holds(light.radius - 0.01, 0.1), name)
      assert.ok(!holds(light.radius + 0.01, 0.1), name)
      assert.ok(holds(0, above - 0.1) && !holds(0, above + 0.1), name)
      assert.ok(!holds(0, -light.below - 0.1), name)
    }
  })

  test('keeps a started second for later', () => {
    const world = begin()
    rest(world, 'dish')
    for (let i = 0; i < 4; i++) for (const slot of [0, 1]) run(world, 0.5, () => { stand(world, slot, 'dish'); put(world, 1 - slot, 20, 0, 14) })
    assert.deepEqual(world.rules.points, [2, 2])
  })

  test('gives five for its holder, and nothing for anybody else', () => {
    /** Who falls, with slot 0 as the holder, `seconds` after `what` has started to happen. */
    const down = (victim: number, killer: number, seconds: number, what: (world: World) => void) => {
      const world = begin(3)
      rest(world, 'lip')
      const away = () => { put(world, 1, 0, 0, 12); put(world, 2, -4, 0, 12) }
      run(world, 0.5, () => { stand(world, 0, 'lip'); away() })
      assert.equal(world.rules.state.who, 0)
      run(world, seconds, () => { stand(world, 0, 'lip'); away(); what(world) })
      world.rules.points.fill(0)
      kill(world, victim, killer)
      return world.rules.points
    }
    const still = () => {}, out = (world: World) => put(world, 0, 0, 0, -9)
    assert.deepEqual(down(0, 1, 0.1, still), [0, worth.holder, 0], 'from outside')
    assert.deepEqual(down(0, 1, 2, world => stand(world, 1, 'lip', 2)), [0, worth.holder, 0], 'by somebody who came in')
    assert.deepEqual(down(1, 0, 2, world => stand(world, 1, 'lip', 2)), [0, 0, 0], 'the one who came in')
    assert.deepEqual(down(2, 1, 0.1, still), [0, 0, 0], 'far from the light')
    assert.deepEqual(down(0, 1, clock.grace / TICK - 0.1, out), [0, worth.holder, 0], 'a step over the edge')
    assert.deepEqual(down(0, 1, clock.grace / TICK + 0.1, out), [0, 0, 0], 'gone')
    assert.deepEqual(down(0, 1, 0.1, world => { out(world); stand(world, 2, 'lip') }), [0, 0, 0], 'somebody else has it')
  })

  test('gives a fall to whoever hit last, for five seconds', () => {
    const fall = (hit: boolean, wait: number) => {
      const world = begin()
      rest(world, 'lip')
      run(world, 0.1, () => { put(world, 0, 0, 0, 12); stand(world, 1, 'lip') })
      stand(world, 0, 'lip', 1.6)
      const victim = stand(world, 1, 'lip')
      world.step([press({ yaw: towards(1, 0), buttons: hit ? Button.ram : 0 })])
      assert.equal(world.events.some(e => e.type === 'hit'), hit)
      run(world, wait, () => { put(world, 0, 0, 0, 12); put(world, 1, -4, 0, 12) })
      world.rules.points.fill(0)
      put(world, 1, 33, -20, 3)
      world.step([])
      assert.ok(!victim.alive)
      return world.rules.points
    }
    assert.deepEqual(fall(true, 1), [worth.holder, 0])
    assert.deepEqual(fall(true, 4.9), [worth.holder, 0])
    assert.deepEqual(fall(true, 5.1), [0, 0])
    assert.deepEqual(fall(false, 0), [0, 0])
  })

  /** Slot 1 holds the Lip. `stick` shoots a hot rivet into them, in the light or at a place outside. Nobody else is near unless somebody puts them there. */
  const lip = () => {
    const world = begin(3), victim = world.runners[1], far = (slot: number) => put(world, slot, slot * 2, 0, 12)
    rest(world, 'lip')
    run(world, 0.1, () => { far(0); far(2); stand(world, 1, 'lip') })
    assert.equal(world.rules.state.who, 1)
    const stick = (by: number, held: boolean) => {
      const place = () => { if (held) { stand(world, 1, 'lip'); stand(world, by, 'lip', 6) } else { put(world, 1, 0, 0, 0, { grounded: true }); put(world, by, -6, 0, 0, { grounded: true }) } }
      place()
      const commands = []
      commands[by] = press({ yaw: towards(1, 0), buttons: Button.alt })
      world.step(commands)
      for (let i = 0; i < 40 && world.projectiles[0]?.stuck !== 1; i++) { place(); world.step([]) }
      assert.deepEqual([world.projectiles[0]?.stuck, world.rules.state.who === 1], [1, held])
    }
    const leave = (steps: number) => { for (let i = 0; i < steps; i++) { far(0); far(2); put(world, 1, 0, 0, 0, { grounded: true }); world.step([]) } }
    const falls = () => {
      world.rules.points.fill(0)
      put(world, 1, 33, -20, 3)
      world.step([])
      assert.ok(!victim.alive)
      return { points: world.rules.points, by: world.tally.findIndex(t => t.kills) }
    }
    return { world, victim, stick, leave, falls }
  }

  test('a hot rivet in its holder is worth five when they fall', () => {
    const held = lip()
    held.stick(0, true); held.leave(120)
    assert.deepEqual(held.falls(), { points: [worth.holder, 0, 0], by: 0 })
  })

  test('a hot rivet in somebody who held it once and has recovered since is worth nothing', () => {
    const after = lip()
    stand(after.world, 1, 'lip'); stand(after.world, 0, 'lip', 6)
    after.world.step([press({ yaw: towards(1, 0), buttons: Button.fire })])
    assert.ok(after.world.events.some(e => e.type === 'hit' && e.slot === 1 && e.attacker === 0))
    after.leave(760); after.stick(2, false)
    assert.deepEqual(after.falls(), { points: [0, 0, 0], by: 2 })
  })

  test('only the newest touch of whoever gets the kill says whether it was the holder', () => {
    const touch = (x: ReturnType<typeof lip>, by: number) => x.world.hurt(x.victim, 5, x.world.runners[by], 'riveter', 0, 0, 0)
    for (const [late, by, points] of [[2, 2, [0, 0, 0]], [0, 0, [0, 0, 0]], [-1, 0, [worth.holder, 0, 0]]] as const) {
      const x = lip()
      touch(x, 0); x.leave(120)
      if (late >= 0) touch(x, late)
      assert.deepEqual(x.falls(), { points, by }, `outside the light ${late} touched them last`)
    }
    // Touched outside, they came back into the light and fell as its holder.
    const back = lip()
    back.leave(120); touch(back, 2)
    for (let i = 0; i < 12; i++) { stand(back.world, 1, 'lip'); back.world.step([]) }
    assert.equal(back.world.rules.state.who, 1)
    assert.deepEqual(back.falls(), { points: [0, 0, worth.holder], by: 2 })
    // The own blast after it is no other than the fall.
    const own = lip()
    touch(own, 0); own.leave(120); own.world.rules.points.fill(0)
    Object.assign(own.victim, { health: 1, shield: 0 })
    own.world.hurt(own.victim, 50, own.victim, 'charge', 0, 0, 0)
    assert.deepEqual([own.victim.alive, own.world.rules.points], [false, [worth.holder, 0, 0]])
  })

  test('returns the Ram three times as fast', () => {
    const wait = (name: StationName | null) => {
      const world = begin(1)
      rest(world, 'dish')
      const r = put(world, 0, 0, 0, 12, { grounded: true })
      if (name) stand(world, 0, name)
      r.ramWait = 300
      const from = world.tick
      until(world, 5, 'the Ram is back', () => r.ramWait === 0)
      return world.tick - from
    }
    assert.equal(wait(null), 300)
    assert.equal(wait('dish'), 100)
  })
})

describe('the opening', () => {
  test('begins at a station that every start is near to, with the light high above until Go', () => {
    const seen = new Set<StationName>(), at = { x: 0, y: 0, z: 0, above: 0, moving: false }
    for (let seed = 1; seed <= 20; seed++) {
      const world = new World(sim, { teams: [-1, -1], settings: {}, random: createRandom(seed), countdown: 60 }), { state } = world.rules
      seen.add(stationNames[state.to])
      run(world, 0.5)
      const [, floor] = places[state.to].at, high = lightAt(state, world.tick, at).y
      assert.ok(high > floor + 25)
      run(world, 1)
      assert.ok(at.y - lightAt(state, world.tick, at).y > 1, 'it comes down')
      run(world, clock.fall / TICK)
      assert.equal(lightAt(state, world.tick, at).y, floor)
      assert.ok(!at.moving && state.go - world.tick > clock.rest[0], 'and rests as long as anywhere')
    }
    assert.deepEqual([...seen].sort(), [...landings].sort())
  })

  test('harms nobody before the light lands, not even those who attack, and nobody holds it', () => {
    const world = begin(), { state } = world.rules, name = stationNames[state.to], full = world.runners.map(r => r.health + r.shield)
    const duel = () => {
      stand(world, 0, name); stand(world, 1, name, 2)
      world.step([press({ yaw: towards(-1, 0), buttons: Button.fire }), press({ yaw: towards(1, 0), buttons: Button.fire })])
    }
    while (landing(state, world.tick + 1) > 0) {
      duel()
      assert.deepEqual(world.runners.map(r => r.health + r.shield), full)
      assert.equal(state.holder, NOBODY)
    }
    for (let i = 0; i < TICK; i++) duel()
    assert.equal(state.holder, CONTESTED)
    assert.ok(world.runners.every((r, i) => r.health + r.shield < full[i]))
  })

  test('leaves nothing dangerous behind and lets nobody call the light away', () => {
    const world = begin(), { state } = world.rules, name = stationNames[state.to], other = landings.find(l => l !== name)!
    until(world, 9, 'one second before', () => landing(state, world.tick) === TICK)
    assert.deepEqual(ram(world, 0, other), [])
    assert.equal(state.next, -1)
    const victim = stand(world, 1, name, 2), thrower = stand(world, 0, name)
    for (const kind of ['rivet', 'charge'] as const) for (let i = 0; i < 4; i++) world.launch(thrower, press(), kind, 0, victim.x, victim.y + 0.3, victim.z, 0, 0, 0)
    until(world, 2, 'the light lands', () => !landing(state, world.tick), () => stand(world, 1, name, 2))
    const full = victim.health + victim.shield
    run(world, 2)
    assert.equal(victim.health + victim.shield, full)
    assert.deepEqual(ram(world, 0, other), ['call'])
  })
})

describe('its journey', () => {
  test('is announced well ahead, starts on time, takes its course and visits every station', () => {
    const world = begin(1, { target: 100000, minutes: 60 }), { state } = world.rules
    const visits = stationNames.map(() => 0), at = { x: 0, y: 0, z: 0, above: 0, moving: false }
    let next = -1, told = 0, arrived = 0, trips = 0, x = NaN, y = NaN, z = NaN
    until(world, 40 * 45, '40 journeys', () => trips >= 40, () => {
      const { tick } = world
      lightAt(state, tick, at)
      if (!Number.isNaN(x)) assert.ok(Math.hypot(at.x - x, at.y - y, at.z - z) < light.speed * 1.35 / TICK, 'the light never jumps')
      x = at.x; y = at.y; z = at.z
      for (const e of world.events) if (e.type === 'map') {
        if (e.name === 'next') {
          next = e.value; told = tick
          assert.notEqual(next, state.to)
          const [short, long] = clock.rest
          if (arrived) assert.ok(tick - arrived >= short - clock.notice - 1 && tick - arrived <= long - clock.notice + 1, `rested ${(tick - arrived) / TICK} s`)
        } else if (e.name === 'travel') {
          assert.equal(e.value, next)
          assert.equal(tick - told, clock.notice)
          assert.ok(at.moving)
        } else if (e.name === 'arrive') {
          arrived = tick; trips++; visits[e.value]++
          const place = places[e.value].at
          assert.ok(Math.hypot(at.x - place[0], at.y - place[1], at.z - place[2]) < 1e-9 && !at.moving)
        }
      }
    })
    for (const n of visits) assert.ok(n >= 6 && n <= 10, `visits ${visits}`)
  })

  test('is counted by the gauges on the walls, which stand at zero when it leaves and tell nobody earlier', () => {
    const { from, to } = { from: id('dish'), to: id('lip') }, come = courses[from][to].steps, state = { from, to, left: 0, next: -1, go: 0 }
    for (const [stay, called] of [[clock.rest[0], clock.notice], [clock.rest[1], clock.notice], [clock.stay, clock.call]]) {
      Object.assign(state, { go: come + stay, next: -1 })
      let share = 0, last = 1
      for (let tick = come - 60; tick < state.go; tick += 2) {
        if (tick >= state.go - called) state.next = id('kiln')
        share = staying(share, state, tick, 2 / TICK)
        if (tick < come) assert.equal(share, 0)
        else assert.ok(share <= last && last - share < 0.02, `${share} after ${last}`)
        // The same in every stay until the next station is known.
        if (tick >= come && state.next < 0) assert.equal(share, 1 - (tick - come) / clock.rest[1])
        if (tick >= come) last = share
      }
      assert.ok(last < 0.02, `${last} is left`)
      assert.equal(staying(last, state, state.go, 2 / TICK), 0)
    }
  })

  test('shows on the gauges also when the next station is known before it lands, and to whoever joins later', () => {
    const from = id('dish'), to = id('lip'), come = courses[from][to].steps, state = { from, to, left: 0, next: id('kiln'), go: come + clock.stay }, right = (tick: number) => (state.go - tick) / clock.stay
    for (const join of [come - 200, come + 1, come + clock.stay / 2, state.go - 40]) {
      let share = 0
      for (let tick = join; tick < state.go; tick += 2) {
        share = staying(share, state, tick, 2 / TICK)
        assert.ok(Math.abs(share - (tick < come ? 0 : right(tick))) < 0.01, `${share} at ${tick - come} of ${clock.stay} steps, joined at ${join - come}`)
      }
    }
  })

  test('is known to a browser that only has the state from before the start', () => {
    const world = begin(1, { target: 100000 }), { rules } = world
    until(world, 30, 'the next station is known', () => rules.state.next >= 0)
    run(world, 1)
    const copy = sim.rules({ settings: {}, slots: 1, level, random: () => 0.9 })
    Object.assign(copy.state, JSON.parse(JSON.stringify(rules.state)))
    const machine = (): Machine => ({ poses: level.movers.map(() => ({ x: 0, y: 0, z: 0, yaw: 0 })), water: [] })
    const [a, b] = [machine(), machine()], here = createRunner(0, -1), there = createRunner(0, -1), cmd = idle(0)
    for (let i = 0; i < 16 * TICK; i++) {
      world.step([])
      rules.machine(world.tick, a); copy.machine(world.tick, b)
      assert.deepEqual(b, a, `after ${i} steps`)
      if (i % 40) continue
      for (const [x, y, z] of [...places.map(p => p.at), ...Object.values(vents).map((v): Point => [v.x, v.low + 1, v.z])]) {
        Object.assign(here, { x, y: y + 0.5, z, vx: 3, vy: -1, vz: 2, ramWait: 200 }); copyRunner(here, there)
        rules.affect!(here, cmd, world.tick); copy.affect!(there, cmd, world.tick)
        assert.deepEqual(there, here)
      }
    }
  })

  test('uses angles that are right without the functions of the engine', () => {
    for (let i = 0; i < 720; i++) {
      const a = i / 360 * Math.PI, x = Math.sin(a) * 7, z = Math.cos(a) * 7
      const d = Math.abs(facing(x, z) - Math.atan2(-x, -z)) % (Math.PI * 2)
      assert.ok(Math.min(d, Math.PI * 2 - d) < 1e-6, `${x} ${z}`)
    }
  })
})

describe('a wheel', () => {
  test('calls the light, and no other wheel answers until it leaves', () => {
    const world = begin(1), { state } = world.rules
    rest(world, 'throat')
    state.go = world.tick + 100000
    assert.deepEqual(ram(world, 0, 'lip'), ['call'])
    assert.equal(state.next, id('lip'))
    assert.deepEqual(world.rules.work, [0])
    assert.deepEqual(ram(world, 0, 'dish'), [])
    const heard = run(world, clock.call / TICK - 0.1)
    assert.deepEqual(heard, [])
    assert.deepEqual(run(world, 0.2), ['travel'])
    assert.equal(state.to, id('lip'))
    // The wheel of the station it left rests.
    assert.deepEqual(ram(world, 0, 'throat'), [])
    assert.deepEqual(ram(world, 0, 'lip'), [])
    run(world, clock.wheel / TICK)
    state.go = world.tick + 100000; state.next = -1; state.called = 0
    assert.deepEqual(ram(world, 0, 'throat'), ['call'])
  })

  test('never sends the light away before it has stayed for a while', () => {
    const world = begin(1), { state } = world.rules
    rest(world, 'kiln')
    ram(world, 0, 'crown')
    const arrival = state.go + courses[id('kiln')][id('crown')].steps
    until(world, 30, 'the light arrives', () => world.tick >= arrival + 10)
    ram(world, 0, 'dish')
    assert.equal(state.go, arrival + clock.stay)
  })

  test('answers from every open side', () => {
    for (const name of stationNames) {
      const world = begin(1), { wheel } = stations[name], a = wheel.face * Math.PI / 180
      let stood = 0
      for (let i = -3; i <= 3; i++) for (const far of [1.6, 2.4, 3.2]) {
        const b = a + i * 0.35, x = wheel.at[0] - Math.sin(b) * far, z = wheel.at[2] - Math.cos(b) * far
        rest(world, name === 'throat' ? 'dish' : 'throat')
        if (!fits(world.space, world.runners[0], x, 0.02, z, true)) continue
        stood++
        put(world, 0, x, 0.02, z, { ramWait: 0 })
        world.step([press({ yaw: towards(wheel.at[0] - x, wheel.at[2] - z), pitch: angle(Math.atan2(wheel.at[1] - 1.64, far)) - ANGLE_STEPS, buttons: Button.ram })])
        assert.equal(world.rules.state.next, id(name), `${name} from ${far} m at ${i * 20} degrees`)
        world.step([press()])
      }
      assert.ok(stood >= 14, `${name}: ${stood} free places`)
    }
  })
})

describe('the round', () => {
  test('ends for the first with enough points, and warns before', () => {
    const world = begin(2, { target: 20 })
    rest(world, 'crown')
    const heard: [string, number][] = []
    for (let i = 0; i < 30 * TICK && !world.overAt; i++) { stand(world, 1, 'crown'); put(world, 0, 0, 0, 12); world.step([]); for (const e of world.events) if (e.type === 'map') heard.push([e.name, e.value]) }
    assert.deepEqual(world.outcome, { winner: 1 })
    assert.deepEqual(world.rules.points, [0, 20])
    assert.deepEqual(heard, [['last', 10], ['last', 15]])
  })

  test('ends for the leader when time is up', () => {
    const world = begin(2, { minutes: 1 })
    world.rules.points[1] = 4
    const heard = run(world, 61)
    assert.deepEqual(world.outcome, { winner: 1 })
    assert.equal(world.overAt, world.rules.state.end)
    assert.ok(heard.includes('time') && !heard.includes('overtime'))
  })

  test('goes on after a tie until somebody leads alone, and ends in a draw when nobody does', () => {
    const world = begin(3, { minutes: 1 })
    world.rules.points[0] = world.rules.points[2] = 4
    assert.ok(run(world, 61).includes('overtime'))
    assert.equal(world.outcome, null)
    rest(world, 'crown')
    put(world, 0, 0, 0, 12); put(world, 2, -4, 0, 12); stand(world, 1, 'crown')
    // A point for whoever is behind both decides nothing.
    run(world, 1.5)
    assert.ok(world.rules.points[1] > 0)
    assert.equal(world.outcome, null)
    kill(world, 1, 2)
    world.step([])
    assert.deepEqual(world.outcome, { winner: 2 })

    const quiet = begin(2, { minutes: 1 })
    run(quiet, 60 + clock.overtime / TICK - 0.5)
    assert.equal(quiet.overAt, 0)
    run(quiet, 1)
    assert.deepEqual(quiet.outcome, { winner: null })
  })
})

describe('the vents', () => {
  /** Flies from a place towards another one and returns where the runner lands. */
  const fly = (from: Point, to: Point, speed: number) => {
    const world = begin(1)
    rest(world, 'dish')
    const dx = to[0] - from[0], dz = to[2] - from[2], far = Math.hypot(dx, dz)
    const r = put(world, 0, from[0], from[1] + 0.02, from[2], { vx: dx / far * speed, vz: dz / far * speed, grounded: true })
    let high = -99
    for (let i = 0; i < 5 * TICK && r.alive; i++) {
      const x = to[0] - r.x, z = to[2] - r.z, near = Math.hypot(x, z)
      world.step([press({ yaw: towards(x, z), forward: near > 0.4 ? 1 : 0 })])
      high = Math.max(high, r.y)
      if (i > 30 && near < 0.6 && r.grounded) break
    }
    return { r, high }
  }
  const cases: [string, Point, Point, number][] = [
    ['draught to the Crown', [10.5, 0, 12.6], [11, top, 18.6], 0],
    ['draught to the gallery', [10.5, 0, 12.6], [4.4, top, 11], 0],
    ['bellows to the roof', [18.4, 0, -8.5], [15.4, upper, -8.5], 0],
    ['sigh to the Field', [-25.2, 0, 14.3], [-25, upper, 19], 0],
    ['sigh to the ledge', [-25.2, 0, 14.3], [-29.6, upper, 14.3], 0],
    ['breath southwards', [26.9, 0, -14], [26.9, 0, -4], 8],
    ['breath northwards', [26.9, 0, -5.6], [26.9, 0, -15], 8],
  ]
  for (const [name, from, to, speed] of cases) test(name, () => {
    const { r } = fly(from, to, speed)
    assert.ok(r.alive && r.grounded && Math.abs(r.y - to[1]) < 0.1, `${name}: ${r.x.toFixed(1)} ${r.y.toFixed(1)} ${r.z.toFixed(1)}`)
  })

  test('the draught carries somebody onto the Crown who steers as late as at the top', () => {
    for (const from of [-2, 0, 1]) for (const off of [-1, 0, 1]) for (const turn of [-0.35, 0, 0.35]) {
      const { x, z } = vents.draught, world = begin(1)
      const r = put(world, 0, x + off, 0.02, z + from, { vz: from < -1 ? 8 : 0, grounded: true })
      let t = 0
      do world.step([press({ yaw: angle(Math.PI + turn), forward: t > 0.7 * TICK ? 1 : 0 })])
      while (++t < 4 * TICK && !(t > 60 && r.grounded))
      assert.ok(r.y > top - 0.1 && r.z > 14, `from ${off} ${from}, turned ${turn}: ${r.x.toFixed(1)} ${r.y.toFixed(1)} ${r.z.toFixed(1)}`)
    }
  })

  test('carry to the same height however one enters', () => {
    const heights: number[] = []
    for (let i = 0; i < 8; i++) for (const speed of [0, 8, 14]) {
      const a = i / 8 * Math.PI * 2, { x, z } = vents.draught, world = begin(1)
      const r = put(world, 0, x + Math.sin(a) * 1.5, 0.02, z + Math.cos(a) * 1.5, { vx: -Math.sin(a) * speed, vz: -Math.cos(a) * speed, grounded: true })
      let high = 0
      for (let t = 0; t < 2 * TICK; t++) { world.step([]); high = Math.max(high, r.y) }
      if (high > 5) heights.push(high)
    }
    assert.ok(heights.length >= 16, `${heights.length} of 24 rode the draught`)
    assert.ok(Math.max(...heights) - Math.min(...heights) < 0.15, `${Math.min(...heights)} to ${Math.max(...heights)}`)
  })
})

describe('the frames', () => {
  const frames = [...mirrors.map((at, i) => ({ name: 'mirror ' + i, at, half: pane.half, high: pane.high })),
    ...stationNames.flatMap(name => stations[name].shutters.map((at, i) => ({ name: `shutter ${name} ${i}`, at, half: shutter.half, high: shutter.high })))]

  test('leave room for a body between their circle and everything that stands', () => {
    const still = new Space({ ...level, movers: [] }), t = createTrace()
    for (const { name, at: [x, y, z], half, high } of frames) for (let i = 0; i < 64; i++) for (const h of [0.3, 1.2, high - 0.1]) {
      const c = Math.cos(i / 32 * Math.PI), s = Math.sin(i / 32 * Math.PI)
      still.ray(t, x + c * half, y + h, z + s * half, x + c * (half + 1), y + h, z + s * (half + 1), 1)
      assert.ok(t.t === 1 && !t.inside, `${name} is too near to ${t.solid?.name}`)
    }
    frames.forEach((a, i) => frames.slice(0, i).forEach(b => {
      if (Math.abs(a.at[1] - b.at[1]) < 3) assert.ok(Math.hypot(a.at[0] - b.at[0], a.at[2] - b.at[2]) - a.half - b.half >= 1, `${a.name} and ${b.name}`)
    }))
  })

  test('never trap or crush anybody, on every journey', () => {
    const random = createRandom(5), free = createRunner(0, -1)
    let stood = 0
    for (const from of stationNames) for (const to of stationNames) {
      if (from === to) continue
      const world = begin(8), { state } = world.rules
      rest(world, from)
      Object.assign(state, { next: id(to), go: world.tick + clock.shutter + 60 })
      state['shut' + id(to)] = 1; state['turn' + id(to)] = world.tick + 30
      world.step([])
      // Close to the frames. Every second one leans against it all the time.
      const people: { r: Runner; at: Point }[] = []
      for (let tries = 0; people.length < 8 && tries < 400; tries++) {
        const { at, half } = frames[Math.floor(random() * frames.length)], a = random() * Math.PI * 2, far = 0.3 + random() * (half + 0.4)
        const x = at[0] + Math.cos(a) * far, z = at[2] + Math.sin(a) * far
        if (!fits(world.space, free, x, at[1] + 0.02, z, true) || people.some(p => Math.hypot(p.r.x - x, p.r.z - z) < 1)) continue
        people.push({ r: put(world, people.length, x, at[1] + 0.02, z, { grounded: true }), at })
      }
      stood += people.length
      for (let i = 0; i < courses[id(from)][id(to)].steps + clock.settle + clock.shutter + 90; i++) {
        world.step(people.map(({ r, at }, k) => k % 2 ? press({ yaw: towards(at[0] - r.x, at[2] - r.z), forward: 1 }) : null))
        for (const e of world.events) assert.ok(e.type !== 'death' || e.cause !== 'machine', `from ${from} to ${to}: ${e.slot}`)
      }
      for (const { r } of people) if (r.alive && r.grounded) {
        const ways = Array.from({ length: 16 }, (_, i) => i / 8 * Math.PI).filter(a => fits(world.space, r, r.x + Math.cos(a) * 0.5, r.y + 0.05, r.z + Math.sin(a) * 0.5, false))
        assert.ok(ways.length >= 3, `a way out at ${r.x.toFixed(1)} ${r.y.toFixed(1)} ${r.z.toFixed(1)}, from ${from} to ${to}`)
      }
    }
    assert.ok(stood > 150)
  })
})

describe('the place', () => {
  test('has free spawns and items for every place of the light, away from the frames', () => {
    for (const { state } of scenes) {
      const space = spaceOf(sim, state), t = createTrace()
      for (const { at: [x, y, z] } of [...level.spawns, ...level.items]) {
        assert.ok(!space.sweep(t, x, y + 0.96, z, x, y + 0.96, z, 0.5, 0.9, 0.5, 1).inside, `${x} ${y} ${z} in ${t.solid?.name}`)
        assert.ok(space.sweep(t, x, y + 0.96, z, x, y - 0.3, z, 0.4, 0.9, 0.4, 1).t < 1, `${x} ${y} ${z} floats`)
      }
    }
    for (const { at } of level.spawns) for (const [x, y, z] of mirrors) assert.ok(Math.abs(at[1] - y) > 3 || Math.hypot(at[0] - x, at[2] - z) > pane.half + 0.8, `spawn ${at}`)
  })

  test('lets the bots stand in the light and look down into it', () => {
    for (const [i, { state }] of scenes.entries()) {
      const space = spaceOf(sim, state), r = createRunner(0, -1), { at, stand, perches } = places[i], spot = stand ?? at
      assert.ok(fits(space, r, spot[0], spot[1] + 0.02, spot[2], true) && Math.hypot(spot[0] - at[0], spot[2] - at[2]) < light.radius - 1, stationNames[i])
      for (const [x, y, z] of perches) {
        assert.ok(fits(space, r, x, y + 0.02, z, true), `${stationNames[i]} ${x} ${y} ${z}`)
        // At least one of nine places in the circle.
        const seen = Array.from({ length: 9 }, (_, k) => k ? [Math.cos(k / 4 * Math.PI) * 3, Math.sin(k / 4 * Math.PI) * 3] : [0, 0]).filter(([dx, dz]) => space.sees(x, y + 1.62, z, at[0] + dx, at[1] + 1.4, at[2] + dz))
        assert.ok(seen.length >= 3, `${stationNames[i]} from ${x} ${y} ${z}: ${seen.length} of 9`)
      }
    }
  })

  test('starts everybody with a long first look, wherever the light is', () => {
    const t = createTrace()
    for (const name of stationNames) {
      const world = begin()
      rest(world, name)
      for (const { at: [x, y, z], yaw } of level.spawns) for (const turn of [-5, 0, 5]) {
        const a = (yaw + turn) * Math.PI / 180, look = (up: number, far: number) => { world.space.ray(t, x, y + up, z, x - Math.sin(a) * far, y + up, z - Math.cos(a) * far, 1); return t.t * far }
        assert.ok(look(1.62, 12) === 12, `${look(1.62, 12).toFixed(1)} m from ${[x, y, z]} with the light at the ${name}`)
        assert.ok(look(0.5, 3) === 3, `something low stands before ${[x, y, z]}`)
      }
    }
  })

  test('lets nobody who only holds forward at their start run into the drop', () => {
    for (const { at: [x, y, z], yaw } of [...level.spawns, ...level.free ?? []]) {
      const world = begin(1)
      rest(world, 'throat')
      const r = put(world, 0, x, y + 0.02, z, { grounded: true })
      // Forward for a second and a half, and then as long as a fall needs to show. The Dish is the lowest floor, and some starts lead down on purpose.
      for (let i = 0; i < 3 * TICK; i++) {
        world.step([press({ yaw: angle(yaw * Math.PI / 180), forward: i < 1.5 * TICK ? 1 : 0 })])
        assert.ok(r.alive && r.y > stations.dish.at[1] - 0.1, `whoever starts at ${[x, y, z]} and yaw ${yaw} falls beside the arena`)
      }
    }
  })

  test('shows every runner at their start a row of brass that leads to the light', () => {
    const rows = lines(), t = createTrace(), space = spaceOf(sim, scenes[id('dish')].state)
    // Every row leads to every station, and the way is never shorter than the crow's flight.
    for (const { from, to, ways } of rows) for (const [i, [start, end]] of ways.entries()) {
      const goal = stations[stationNames[i]].at, far = (p: Point) => Math.hypot(p[0] - goal[0], p[1] - goal[1], p[2] - goal[2])
      assert.ok(Number.isFinite(start) && start > far(from) - 0.01 && end > far(to) - 0.01, `${from} to the ${stationNames[i]}`)
    }
    for (const { points } of ways) for (const [i, to] of points.slice(1).entries()) {
      const from = points[i], far = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]), steep = Math.abs(to[1] - from[1]) > 0.5
      for (let s = 0.2; s < far - 0.2; s += 0.25) {
        const [x, y, z] = from.map((v, c) => v + (to[c] - v) * s / far)
        space.ray(t, x, y + 1, z, x, y - 1, z, 1)
        // Beside the balcony a hand's breadth is open, too narrow for a foot.
        if (t.t === 1 && Math.abs(x - 8.8) < 0.4) continue
        assert.ok(Math.abs(1 - t.t * 2) < 0.06, `the floor of a row at ${[x, y, z]}`)
        const up = steep ? 1.55 : 1.35
        space.sweep(t, x, y + up, z, x, y + up + 0.01, z, 0.4, 0.85, 0.4, 1)
        assert.ok(!t.inside || t.solid?.name === 'shutter/pane', `${t.solid?.name} stands on a row at ${[x, y, z]}`)
      }
    }
    // Within twelve metres before their feet.
    for (const { at: [x, y, z], yaw } of level.spawns) {
      const ahead = [-Math.sin(yaw * Math.PI / 180), -Math.cos(yaw * Math.PI / 180)]
      const seen = rows.some(({ from, to, length }) => Array.from({ length: Math.ceil(length) }, (_, s) => from.map((v, c) => v + (to[c] - v) * (s + 0.5) / Math.ceil(length))).some(([px, py, pz]) => {
        const dx = px - x, dz = pz - z, far = Math.hypot(dx, dz)
        return far > 2 && far < 14 && dx * ahead[0] + dz * ahead[1] > far * 0.7 && space.sees(x, y + 1.62, z, px, py + 0.05, pz)
      }))
      assert.ok(seen, `nothing from ${[x, y, z]}`)
    }
  })

  for (const name of ['throat', 'crown'] as const) test(`can be walked everywhere without vents or Ram and has no dead end, light at the ${name}`, async () => {
    const graph = await walk(new URL('../../maps/heliostat/sim.ts', import.meta.url).href, level, scenes[id(name)].state)
    const near = ([x, y, z]: Point, far: number) => graph.spots.filter(p => Math.hypot(p[0] - x, p[2] - z) < far && Math.abs(p[1] - y) < 0.6).length
    for (const spot of level.items) assert.ok(near(spot.at, 1.5), `${spot.kind} at ${spot.at}`)
    for (const [i, { at, stand, wheel, perches }] of places.entries()) {
      assert.ok(near(stand ?? at, 2) >= 2, stationNames[i])
      assert.ok(near([wheel.at[0], 0, wheel.at[2]], 3) >= 2, `wheel of ${stationNames[i]}`)
      for (const p of perches) assert.ok(near(p, 1.8), `perch of ${stationNames[i]} at ${p}`)
    }
    const back = home(graph, level.spawns.length), lost = graph.spots.filter((p, i) => !back[i] && p[1] > -3)
    assert.deepEqual(lost.map(p => p.map(v => v.toFixed(1)).join(' ')), [])
  })
})

describe('the machine at rest', () => {
  /** A round in which only kills count, one step after its start. */
  const start = (slots = 2, seed = 3) => {
    const world = new World(simFor(sim, 'deathmatch'), { teams: Array(slots).fill(-1), settings: {}, random: createRandom(seed), countdown: 0 })
    world.step([])
    return world
  }

  test('has the light in the Throat in every match, landed long ago, and every frame turned to it', () => {
    const { poses } = spaceOf(sim, scenes[id('throat')].state).machine, at = { x: 0, y: 0, z: 0, above: 0, moving: false }
    for (let seed = 1; seed <= 20; seed++) {
      const { space, rules: { state } } = start(2, seed)
      assert.deepEqual(space.machine.poses, poses)
      for (const tick of [0, 1, 20 * 60 * TICK]) {
        assert.equal(landing(state, tick), 0)
        lightAt(state, tick, at)
        assert.deepEqual(at, { x: 1, y: 0, z: 1, above: light.throat, moving: false })
        assert.equal(staying(0, state, tick, 1 / 60), 0)
      }
    }
  })

  test('protects nobody and returns no Ram faster, in the light and out of it', () => {
    for (const inside of [false, true]) {
      const world = start(1), r = put(world, 0, 0, 0, 12, { grounded: true })
      if (inside) stand(world, 0, 'throat')
      r.ramWait = 300
      const from = world.tick
      until(world, 5, 'the Ram is back', () => r.ramWait === 0, () => assert.equal(r.safeLeft, 0))
      assert.equal(world.tick - from, 300)
    }
  })

  test('lets the vents carry as in the own way of the map', () => {
    const ride = (world: World, [x, y, z]: Point) => {
      const r = put(world, 0, x, y, z, { grounded: false })
      return Array.from({ length: 2 * TICK }, () => { world.step([]); return [r.x, r.y, r.z] })
    }
    for (const { x, z, low } of Object.values(vents)) {
      const from: Point = [x, low + 0.5, z], way = ride(start(1), from)
      assert.deepEqual(way, ride(begin(1), from))
      assert.ok(Math.max(...way.map(([, y]) => y)) > low + 2)
    }
  })

  test('is heard as the wind, the vents and hot metal, without the light and without a score', () => {
    const { space, rules, runners, tick } = start(), heard: string[] = []
    const audio = { scene(bits: Bit[]) { heard.push(...bits.map(bit => bit.id)); return { stop() {} } }, score() { assert.fail('The core tells the score') }, loop(name: string) { heard.push(name); return { update() {}, stop() {} } } } as unknown as ArenaAudio
    const sound = createMachineSound(audio, level, -1, true)
    for (let i = 0; i < 3; i++) sound.update({ tick: tick + i, dt: 1 / 60, phase: 'live', state: rules.state, machine: space.machine, points: rules.points, self: runners[0] } as unknown as ViewFrame)
    assert.deepEqual(heard.sort(), ['grit', 'gust', 'gust', 'pop', ...Object.keys(vents).map(() => 'thermal'), 'tick'])
  })
})
