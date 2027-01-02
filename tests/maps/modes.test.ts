import assert from 'node:assert/strict'
import { test } from 'node:test'
import game from '../../game.json' with { type: 'json' }
import { modes, simFor } from '../../src/map/modes.ts'
import { maps } from '../../src/maps.ts'
import { createRandom } from '../../src/sim/random.ts'
import { TICK, body, vitals } from '../../src/sim/tuning.ts'
import { World } from '../../src/sim/world.ts'
import { playRound } from '../../tools/play/round.ts'

// The two ways to play that every map has beside its own.

/** What the lobby shows and the core falls back to, written down once more on purpose. */
const goals: Record<string, number> = { deathmatch: 15, 'team-deathmatch': 25 }, minutes = 10, overtime = 90 * TICK
/** A map to practise on has only its own way to play. */
const fought = game.maps.filter(({ id }) => !maps.get(id)!.sim.practice)
const plays = fought.flatMap(({ id, maxPlayers }) => Object.keys(modes).map(mode => ({ name: `${id} as ${mode}`, id, mode, seats: maxPlayers, sim: simFor(maps.get(id)!.sim, mode) })))
/** A round one step after its start. */
function begin({ sim, seats }: typeof plays[number], settings = {}): World {
  const world = new World(sim, { teams: Array.from({ length: seats }, (_, i) => sim.teams ? i % sim.teams : -1), settings, random: createRandom(1), countdown: 0 })
  world.step([])
  return world
}
/** `killer` takes down the next one in the list, who is an enemy with and without teams. */
const down = (world: World, killer: number) => world.rules.died!(world.runners[(killer + 1) % world.runners.length], world.runners[killer], world)

test('The lobby offers what the core can play, with the same goal', () => {
  for (const map of game.maps) {
    assert.ok(map.modeName, `${map.id} has a name for its own rules`)
    const offered = map.modes ?? []
    assert.deepEqual(offered.map(mode => mode.id), fought.includes(map) ? Object.keys(modes) : [])
    for (const mode of offered) {
      assert.equal(mode.teams.length, modes[mode.id])
      const settings = Object.fromEntries(mode.settings.map(s => [s.id, s.default]))
      assert.deepEqual(settings, { kills: goals[mode.id], minutes })
      // The lobby refuses a game with a default between two steps of its slider.
      for (const { id, default: value, min, max, step } of mode.settings) {
        assert.ok(value >= min && value <= max && (value - min) % step === 0, `${map.id} as ${mode.id}: ${value} ${id} lies on no step`)
        if (id === 'kills') assert.equal(step, 5, `${map.id} as ${mode.id}: the kills go in steps of 5`)
      }
      for (const chosen of [settings, {}]) {
        const { rules, tick } = begin(plays.find(play => play.id === map.id && play.mode === mode.id)!, chosen)
        assert.equal(rules.score!.goal, goals[mode.id])
        assert.equal(rules.state.until, tick + minutes * 60 * TICK)
      }
    }
  }
})

test('A map without another way to play is the map itself, and an unknown way is refused', () => {
  const { sim } = maps.get('sluice')!
  assert.equal(simFor(sim), sim)
  for (const mode of ['', 'race', 'toString']) assert.throws(() => simFor(sim, mode), RangeError)
})

for (const play of plays) {
  test(`${play.name}: a kill is a point, and the first to the goal wins`, () => {
    const world = begin(play, { kills: 5 }), { rules } = world, { teams } = play.sim
    rules.died!(world.runners[0], null, world)
    assert.ok([...rules.points, ...rules.teamPoints].every(points => points === 0), 'Nobody gets anything for a fall')
    for (let i = 0; i < 4; i++) down(world, 3)
    assert.equal(rules.outcome(world), null)
    down(world, teams ? 1 : 3)
    assert.equal(rules.points.reduce((a, b) => a + b), 5)
    assert.deepEqual(rules.teamPoints, teams ? [0, 5] : [])
    assert.deepEqual(rules.outcome(world), { winner: teams ? 1 : 3 })
  })

  test(`${play.name}: whoever leads when time is up wins, and equals play on for a while`, () => {
    const world = begin(play, { minutes: 3 }), { rules } = world, end = rules.state.until, at = (tick: number) => { world.tick = tick; return rules.outcome(world) }
    assert.equal(end, world.tick + 180 * TICK)
    down(world, 0)
    assert.equal(at(end - 1), null)
    assert.deepEqual(at(end), { winner: 0 })
    down(world, 1)
    assert.equal(at(end), null)
    assert.equal(at(end + overtime - 1), null)
    assert.deepEqual(at(end + overtime), { winner: null })
    down(world, 1)
    assert.deepEqual(at(end + 1), { winner: 1 })
  })

  test(`${play.name}: two who reach the goal in the same step go into overtime at once`, () => {
    const world = begin(play, { kills: 2 }), { rules } = world
    for (const killer of [0, 1, 0, 1]) down(world, killer)
    world.step([])
    const end = rules.state.until
    assert.deepEqual([world.outcome, end], [null, world.tick])
    world.step([])
    assert.equal(rules.state.until, end, 'It does not move on')
    world.tick = end + overtime - 1
    assert.equal(rules.outcome(world), null)
    world.tick++
    assert.deepEqual(rules.outcome(world), { winner: null })
    down(world, 1)
    assert.deepEqual(rules.outcome(world), { winner: 1 })
  })

  test(`${play.name}: a step looks through the scores once, and that look decides about two at the goal`, () => {
    const world = begin(play, { kills: 2 }), { rules } = world, scores = play.sim.teams ? rules.teamPoints : rules.points
    let reads = 0, points = scores[0]
    Object.defineProperty(scores, 0, { configurable: true, enumerable: true, get() { reads++; return points }, set(value: number) { points = value } })
    const count = (act: () => void) => { reads = 0; act(); return reads }, once = count(() => rules.outcome(world))
    assert.ok(once > 0, 'The outcome looks at the scores')
    assert.equal(count(() => world.step([])), once)
    for (const killer of [0, 1, 0, 1]) down(world, killer)
    assert.equal(rules.outcome(world), null)
    assert.equal(rules.state.until, world.tick, 'Time is up now')
  })

  test(`${play.name}: nobody returns in view of an enemy while another place is free`, () => {
    const world = begin(play), random = createRandom(7), { runners, space } = world
    const places = play.sim.spawns!.filter(spot => !spot.opening), stands = [...places, ...play.sim.level.items].map(({ at }) => at)
    let judged = 0
    for (let i = 0; i < 120; i++) {
      for (const r of runners) { const [x, y, z] = stands[Math.floor(random() * stands.length)]; Object.assign(r, { x, y, z, alive: true }) }
      const r = runners[i % runners.length], enemies = runners.filter(other => world.enemies(other, r))
      const open = ([x, y, z]: readonly number[]) => enemies.some(o => space.shows(o, { x, y, z }))
      // A place that only the ray to the chest finds counts as neither, for the core looks along that one no farther than 60 metres.
      const hidden = places.filter(({ at }) => !open(at) && enemies.every(o => !space.sees(at[0], at[1] + 1.5, at[2], o.x, o.y + body.eye, o.z)) && runners.every(o => o === r || Math.hypot(o.x - at[0], o.y - at[1], o.z - at[2]) > 1.5))
      r.alive = false
      world.tick += TICK
      world.spawn(r)
      if (!hidden.length) continue
      judged++
      const spot = places.find(({ at }) => Math.hypot(r.x - at[0], r.y - at[1], r.z - at[2]) < 0.1)
      assert.ok(spot, `Try ${i} is no place to return`)
      assert.ok(!open(spot.at), `Try ${i}: ${spot.at} is in view, ${hidden[0].at} is not`)
    }
    assert.ok(judged > 30, `Only ${judged} of 120 had a place out of sight`)
  })

  test(`${play.name}: the machine rests and harms nobody`, () => {
    const world = begin(play), { space, runners, rules } = world, look = () => structuredClone(space.machine), before = look()
    assert.deepEqual(rules.targets, [])
    for (const name of Object.keys(rules.state)) assert.ok(name in rules.fields, `Everybody gets state.${name}`)
    const places = runners.map(({ x, y, z }) => [x, y, z])
    for (let i = 0; i < 40 * TICK; i++) world.step([])
    assert.deepEqual(look(), before)
    for (const [i, r] of runners.entries()) {
      assert.ok(r.alive && r.health === vitals.health && r.shield === vitals.shield, `Runner ${i} is whole`)
      assert.ok(Math.hypot(r.x - places[i][0], r.y - places[i][1], r.z - places[i][2]) < 0.1, `Runner ${i} stands where they started`)
      assert.equal(r.safeLeft, 0, `Runner ${i} can be harmed`)
    }
  })

  test(`${play.name}: bots end a round, and its points are their kills`, () => {
    const { winner, seconds, tally, course, teams } = playRound({ map: play.sim, nav: maps.get(play.id)!.nav, bots: 4, skills: ['hard'], seed: 3, settings: { kills: 6 }, trace: false })
    assert.notEqual(winner, null)
    assert.ok(seconds < 240, `It took ${seconds} s`)
    for (const { kills, points } of tally) assert.equal(points, kills)
    const sides = play.sim.teams ? [0, 1].map(team => tally.reduce((sum, { kills }, i) => sum + (teams[i] === team ? kills : 0), 0)) : tally.map(({ kills }) => kills)
    assert.deepEqual(course.at(-1), sides)
    assert.ok(sides[winner!] >= 6 && sides.every((kills, i) => i === winner || kills < sides[winner!]), `${winner} wins with ${sides}`)
  })
}

test('Whoever has no opponent practises until time is up, and nobody wins', () => {
  for (const { sim } of plays) {
    const world = new World(sim, { teams: sim.teams ? [1, 1] : [-1], settings: { minutes: 3 }, random: createRandom(1), countdown: 0 }), { rules } = world
    world.step([])
    const end = rules.state.until
    world.tick = end - 1
    assert.equal(rules.outcome(world), null)
    world.tick = end
    assert.deepEqual(rules.outcome(world), { winner: null })
  }
})
