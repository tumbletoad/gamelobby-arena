import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import * as TSL from 'three/tsl'
import * as THREE from 'three/webgpu'
import type { ArenaAudio } from '../../src/audio/index.ts'
import { news } from '../../src/hud/news.ts'
import type { Point } from '../../src/map/contract.ts'
import { simFor } from '../../src/map/modes.ts'
import type { ViewFrame, ViewKit } from '../../src/map/view.ts'
import { Button, type Command, type GameEvent, type Runner } from '../../src/sim/types.ts'
import { aim, ANGLE_STEPS } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { eyeHeight, fits } from '../../src/sim/move.ts'
import { Space } from '../../src/sim/space.ts'
import { World } from '../../src/sim/world.ts'
import { body, move, TICK } from '../../src/sim/tuning.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { clock, full, gears, sim, spare, tie, worth } from '../../maps/sluice/sim.ts'
import { createPanel, verdict } from '../../maps/sluice/panel.ts'
import { dropAt, drowned, followGate, gate, type GateCue } from '../../maps/sluice/gate.ts'
import { build } from '../../maps/sluice/layout.ts'
import { deep, high, piston, redLine, water } from '../../maps/sluice/plan.ts'
import { coatOf, wheelPaint, type Wheel } from '../../maps/sluice/wheels.ts'
import { createMachineSound } from '../../maps/sluice/sound/index.ts'
import { createGuide, slips, ways } from '../../maps/sluice/ways.ts'
import { Page } from '../client/page.ts'
import { degrees, press, put } from '../sim/yard.ts'
import { bareFloors } from './floors.ts'
import { home, spaceOf, walk } from './walk.ts'

const { level } = sim
const begin = (settings: Record<string, string | number> = {}, teams = [0, 1]) => {
  const world = new World(sim, { teams, settings, random: createRandom(3), countdown: 0 })
  world.step([])
  return world
}
const run = (world: World, steps: number) => { for (let i = 0; i < steps; i++) world.step([]) }
const waterOf = (world: World, id: string) => world.space.machine.water[level.water.findIndex(w => w.id === id)]
const names = (world: World) => world.events.flatMap(e => e.type === 'map' ? [e.name] : [])

/** Stands beside a wheel, looks at it and uses the Ram. */
function ramPump(world: World, slot: number, pump: number) {
  const [x, y, z] = level.marks['pump/' + pump].at
  const r = put(world, slot, x, y, z + 2.2, { ramWait: 0, grounded: true })
  const down = Math.round(-0.4 / (Math.PI * 2) * ANGLE_STEPS)
  const commands: Command[] = []
  commands[slot] = press({ yaw: 0, pitch: down, buttons: Button.ram })
  world.step(commands)
  const heard = names(world), { events } = world
  commands[slot] = press()
  world.step(commands)
  return { r, heard, events: events.concat(world.events) }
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
    const rows: string[] = []
    const k = half ? -1 : 1
    for (let i = 0; i < planes.length; i += 4) rows.push([planes[i] * k, planes[i + 1], planes[i + 2] * k, planes[i + 3]].map(v => (Math.round(v * 1e5) / 1e5 + 0).toFixed(5)).join(' '))
    return blocks + surface + rows.sort().join('|')
  }
  const same = (a: string[], b: string[], what: string) => assert.deepEqual(a.sort(), b.sort(), what)
  same(level.solids.map(s => print(s.planes, s.blocks, s.surface, false)), level.solids.map(s => print(s.planes, s.blocks, s.surface, true)), 'solids')
  const [ember, tide] = ['ember', 'tide'].map(t => level.movers.find(m => m.id === t + '/stair')!)
  same(ember.solids.map(s => print(s.planes, s.blocks, s.surface, false)), tide.solids.map(s => print(s.planes, s.blocks, s.surface, true)), 'stairs')
  const place = ([x, y, z]: Point, k: number) => [x * k + 0, y, z * k + 0].join()
  same(level.items.map(i => i.kind + place(i.at, 1)), level.items.map(i => i.kind + place(i.at, -1)), 'items')
  same(level.spawns.map(s => s.team + place(s.at, 1) + s.yaw % 360 + !!s.opening), level.spawns.map(s => 1 - s.team + place(s.at, -1) + (s.yaw + 180) % 360 + !!s.opening), 'spawns')
  same(level.free!.map(s => place(s.at, 1) + ' ' + s.yaw % 360), level.free!.map(s => place(s.at, -1) + ' ' + (s.yaw + 180) % 360), 'free')
  same(Object.values(level.marks).map(m => place(m.at, 1)), Object.values(level.marks).map(m => place(m.at, -1)), 'marks')
  const pools = (k: number) => level.water.map(w => [Math.min(w.min[0] * k, w.max[0] * k), Math.min(w.min[2] * k, w.max[2] * k), w.min[1], w.max[1]].map(v => v + 0).join())
  same(pools(1), pools(-1), 'water')
})

test('a Ram opens a closed pump, closes one of the enemy and leaves the own one alone', () => {
  const world = begin()
  assert.deepEqual(ramPump(world, 0, 0).heard, ['valve.0.ember'])
  assert.equal(world.rules.state.pump0, 0)
  assert.deepEqual(ramPump(world, 0, 0).heard, [])
  run(world, tie)
  assert.deepEqual(ramPump(world, 1, 0).heard, ['valve.0.idle'])
  assert.equal(world.rules.state.pump0, -1)
  // The first runner still stands at the wheel, so this one is called a moment later.
  assert.deepEqual(ramPump(world, 1, 0).heard, [])
  run(world, tie)
  assert.deepEqual(names(world), ['valve.0.tide'])
  assert.deepEqual(world.rules.work, [1, 2])
  assert.deepEqual(world.rules.points, [worth.wheel, 2 * worth.wheel])
})

/** Two runners at opposite sides of a wheel. Each uses the Ram at its own step. Says what everybody hears, with both who are named. */
function strikes(world: World, pump: number, at: [number, number]) {
  const [x, y, z] = level.marks['pump/' + pump].at, heard: string[] = []
  const down = Math.round(-0.4 / (Math.PI * 2) * ANGLE_STEPS), side = [{ z: 2.2, yaw: 0 }, { z: -2.2, yaw: ANGLE_STEPS / 2 }]
  const both = side.map((s, slot) => put(world, slot, x, y, z + s.z, { ramWait: 0, grounded: true }))
  for (let step = 0; step <= Math.max(...at) + 1; step++) {
    world.step(side.map((s, slot) => press({ yaw: s.yaw, pitch: down, buttons: at[slot] === step ? Button.ram : 0 })))
    for (const e of world.events) if (e.type === 'map') heard.push(`${e.name} ${e.value} ${e.slot}`)
  }
  return { heard, waits: both.map(r => r.ramWait > 0) }
}

test('two teams that strike a wheel at once hear only that, and nobody gets it', () => {
  for (const pump of [0, 1, 2]) {
    // In the same step, and with the guest as far behind as its line makes it, either way around.
    for (const [at, first] of [[[0, 0], 0], [[0, 14], 0], [[14, 0], 1], [[0, tie], 0]] as [[number, number], number][]) {
      const world = begin(), { heard, waits } = strikes(world, pump, at)
      assert.deepEqual(heard, [`tie.${pump} ${first} ${1 - first}`], 'and not of a pump that opened')
      assert.equal(world.rules.state['pump' + pump], -1)
      assert.deepEqual(waits, [true, true], 'both Rams are spent')
      assert.deepEqual(world.rules.points, [worth.wheel, worth.wheel])
      assert.ok(world.rules.announcements!.includes('tie.' + pump))
    }
    // Later it is an answer to what the other did.
    assert.deepEqual(strikes(begin(), pump, [0, tie + 1]).heard, [`valve.${pump}.ember 0 0`, `valve.${pump}.idle -1 1`])
  }
  // Two of one side at a wheel of the enemy work together: one shuts it, the other opens it.
  const world = begin({}, [0, 0, 1])
  world.rules.state.pump0 = 1
  assert.deepEqual(strikes(world, 0, [0, 3]).heard, ['valve.0.idle -1 0', 'valve.0.ember 0 1'])
})

test('an opening is called at once, or a moment later when an enemy could still undo it', () => {
  const steps = (enemy: Point, alive = true) => {
    const world = begin(), other = put(world, 1, ...enemy, { grounded: true })
    if (!alive) Object.assign(other, { alive, respawnLeft: 2 * TICK })
    let { heard } = ramPump(world, 0, 0), waited = 0
    assert.equal(other.alive, alive)
    assert.equal(world.rules.state.pump0, 0, 'the pump itself runs from the blow on')
    while (!heard.length && waited <= tie) { world.step([]); heard = names(world); waited++ }
    assert.deepEqual(heard, ['valve.0.ember'])
    return waited
  }
  assert.equal(steps([-17, high, 5]), 0)
  // One of these steps passed while the Ram was let go.
  assert.equal(steps([0, 0, -5]), tie)
  assert.equal(steps([0, 0, -5], false), 0, 'a fallen enemy undoes nothing')
})

test('a pump is heard once its opening is called, and never at a tie', () => {
  const loops = new Set<string>(), played: string[] = []
  const audio = {
    play(id: string) { played.push(id) },
    score() {}, scene: () => ({ stop() {} }),
    loop(id: string) { loops.add(id); return { update() {}, stop() { loops.delete(id) } } },
  } as unknown as ArenaAudio
  const sound = createMachineSound(audio, level, 0), state: Record<string, number> = { balance: 0, since: 0, pump0: -1, pump1: -1, pump2: -1, begun: 0, over: 0 }
  const frame = { tick: 0, time: 0, dt: 1 / 60, phase: 'live', state, machine: { poses: [], water: level.water.map(() => 0) }, eye: { x: 0, y: 2, z: 0 }, self: { x: 0, y: 0, z: 0 }, runners: [] } as unknown as ViewFrame
  const pass = (seconds: number) => { for (let t = 0; t < seconds; t += frame.dt) sound.update(frame) }
  const tell = (name: string) => sound.event({ type: 'map', name, slot: 0, x: 0, y: 1, z: 0, value: 0, tick: 0 }, frame)
  pass(0.1)
  for (let round = 0; round < 6; round++) {
    state.pump0 = 0; pass(0.12)
    assert.ok(loops.has('pump.0.idle') && !loops.has('pump.0.ember') && !loops.has('drain'), 'quiet while a second blow may still undo it')
    state.pump0 = -1; tell('tie.0'); pass(0.05)
  }
  assert.deepEqual(played, [])
  state.pump0 = 0; pass(0.1); tell('valve.0.ember'); pass(0.02)
  assert.deepEqual(played, ['valve.0.ember'])
  assert.ok(loops.has('pump.0.ember') && !loops.has('pump.0.idle'))
  // Whoever joins later was never told and hears it all the same.
  state.pump1 = 1; pass(0.6)
  assert.ok(loops.has('pump.1.tide'))
})

test('when only kills count the pumps idle at one pitch however long it takes, and the map tells no score', () => {
  const loops: { id: string; pitches: Set<number | undefined> }[] = [], heard: string[] = []
  const audio = {
    play(id: string) { heard.push(id) },
    score() { heard.push('score') }, scene: () => ({ stop() {} }),
    loop(id: string) {
      const loop = { id, pitches: new Set<number | undefined>() }
      loops.push(loop)
      return { update({ pitch }: { pitch?: number }) { loop.pitches.add(pitch) }, stop() { loops.splice(loops.indexOf(loop), 1) } }
    },
  } as unknown as ArenaAudio
  const { state } = simFor(sim, 'deathmatch').rules({ settings: {}, slots: 8, level, random: () => 0 })
  const sound = createMachineSound(audio, level, -1, true)
  const frame = { tick: 0, time: 0, dt: 1 / 60, phase: 'live', state, machine: { poses: [], water: level.water.map(() => water.middle) }, eye: { x: 0, y: 2, z: 0 }, self: { x: 0, y: 0, z: 0 }, runners: [] } as unknown as ViewFrame
  for (; frame.tick < 14 * 60 * TICK; frame.tick += TICK) sound.update(frame)
  assert.deepEqual(loops.map(loop => loop.id).sort(), ['pump.0.idle', 'pump.1.idle', 'pump.2.idle'])
  for (const { id, pitches } of loops) assert.ok(pitches.size < 2, id + ' changes its pitch')
  assert.deepEqual(heard, [])
})

test('when only kills count the water stays equal and nothing moves, for longer than a round takes', () => {
  const rules = simFor(sim, 'deathmatch').rules({ settings: {}, slots: 8, level, random: () => 0 }), { machine } = new Space(level)
  rules.machine(0, machine)
  const start = structuredClone(machine), state = structuredClone(rules.state)
  for (const side of ['ember', 'tide']) assert.equal(start.water[level.water.findIndex(w => w.id === side + '/chamber')], water.middle)
  for (let tick = 1; tick < 14 * 60 * TICK; tick += 41) {
    rules.machine(tick, machine)
    assert.deepEqual(machine, start)
  }
  assert.deepEqual(rules.state, state)
})

/** Uses the Ram from here, looking straight at the wheel. */
function reaches(world: World, pump: number, x: number, y: number, z: number): boolean {
  const { targets, state } = world.rules, t = targets[pump]
  state['pump' + pump] = -1
  const r = put(world, 0, x, y + 0.02, z, { ramWait: 0 })
  const dx = t.x - x, dz = t.z - z, dy = t.y - r.y - eyeHeight(r)
  const angle = (v: number) => (Math.round(v / (Math.PI * 2) * ANGLE_STEPS) + ANGLE_STEPS) % ANGLE_STEPS
  world.step([press({ yaw: angle(Math.atan2(-dx, -dz)), pitch: Math.round(Math.max(-89, Math.min(89, Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI)) / 360 * ANGLE_STEPS), buttons: Button.ram })])
  const done = state['pump' + pump] === 0
  state['pump' + pump] = -1
  world.step([press()])
  return done
}

test('a wheel answers from every side at its own floor, and not through the floor', () => {
  const world = begin()
  for (const pump of [0, 1, 2]) {
    const [x, y, z] = level.marks['pump/' + pump].at
    let stood = 0
    for (let i = 0; i < 24; i++) for (const far of [2.3, 3, 3.6]) {
      const a = i / 24 * Math.PI * 2, px = x + Math.sin(a) * far, pz = z + Math.cos(a) * far
      if (!fits(world.space, world.runners[0], px, y + 0.02, pz, true)) continue
      stood++
      assert.ok(reaches(world, pump, px, y, pz), `pump ${pump} from ${far} m at ${Math.round(a / Math.PI * 180)} degrees`)
    }
    assert.ok(stood > 50, `free places around pump ${pump}: ${stood}`)
    if (pump) for (const far of [2.3, 3, 3.6]) assert.ok(!reaches(world, pump, x, 1.1, z - Math.sign(z) * far))
  }
})

test('the low wheel answers from both pistons in the lower part of the stroke', () => {
  const world = begin()
  for (const name of ['piston/west', 'piston/east']) {
    const [x, , z] = level.marks[name].at, in_ = x < 0 ? 0.9 : -0.9
    for (const y of [piston.low, piston.low + 0.8]) assert.ok(reaches(world, 0, x + in_, y, z), `${name} at ${y}`)
  }
})

test('what leaves one chamber enters the other, whatever the pumps do', () => {
  const world = begin({ flow: 'fast' }), random = createRandom(11)
  const sum = () => waterOf(world, 'ember/chamber') + waterOf(world, 'tide/chamber')
  for (let i = 0; i < 40; i++) {
    ramPump(world, random() < 0.5 ? 0 : 1, Math.floor(random() * 3))
    run(world, 200)
    assert.ok(Math.abs(sum() - 2 * water.middle) < 1e-9)
    assert.equal(waterOf(world, 'ember/slot'), waterOf(world, 'ember/chamber'))
  }
})

/** Opens all pumps for one team and waits for the horn. Returns the seconds it took and what was heard. */
function flood(world: World, slot: number) {
  const heard: string[] = [], from = world.tick
  for (const pump of [0, 1, 2]) while (world.rules.state['pump' + pump] !== world.runners[slot].team) heard.push(...ramPump(world, slot, pump).heard)
  while (!heard.includes('horn') && world.tick < from + 200 * 120) { world.step([]); heard.push(...names(world)) }
  return { seconds: (world.tick - from) / 120, heard: heard.filter(name => !name.startsWith('valve')) }
}
const pause = clock.look + clock.wait

test('three pumps held flood the enemy in 80 seconds, two runners alone in 60, with warnings on the way', () => {
  assert.ok(Math.abs(flood(begin({}, [0, 1, 0]), 0).seconds - 80) < 1.5)
  const world = begin(), { seconds, heard } = flood(world, 0)
  assert.ok(Math.abs(seconds - 60) < 1.5, 'seconds: ' + seconds)
  assert.deepEqual(heard.filter(name => name !== 'surge'), ['flood', 'flood', 'flood', 'horn'])
  assert.deepEqual(world.rules.teamPoints, [1, 0])
  assert.equal(world.outcome, null)
  assert.ok(Math.abs(waterOf(world, 'tide/chamber') - redLine) < 0.01)
})

test('the last fifth of the way to the red line takes twice as long, and nothing on the way back', () => {
  const rate = (part: number, pump: number) => {
    const world = begin(), { state } = world.rules
    Object.assign(state, { balance: Math.round(part * full), since: world.tick, pump0: pump })
    run(world, 1)
    const from = waterOf(world, 'ember/chamber')
    run(world, 120)
    return Math.abs(waterOf(world, 'ember/chamber') - from)
  }
  const plain = rate(0, 1)
  assert.ok(Math.abs(rate(-0.9, 1) / plain - 0.5) < 0.02)
  assert.ok(Math.abs(rate(-0.9, 0) / plain - 1) < 0.02)
})

test('after a flood the gates open, everybody starts again and the water is equal', () => {
  const world = begin(), { state } = world.rules
  flood(world, 1)
  const wet = waterOf(world, 'ember/chamber')
  // A moment to see it. The wheels do nothing.
  assert.deepEqual(ramPump(world, 0, 0).heard, [])
  world.items[0].wait = 500
  run(world, clock.look - 2)
  assert.ok(waterOf(world, 'ember/chamber') < wet - 0.5)
  assert.deepEqual([state.pump0, state.pump1, state.pump2], [-1, -1, -1])
  assert.equal(world.live, false)
  assert.equal(world.items[0].wait, 0)
  for (const x of world.runners) assert.ok(x.alive && level.spawns.some(s => s.team === x.team && Math.hypot(s.at[0] - x.x, s.at[2] - x.z) < 0.1))
  run(world, clock.wait + 1)
  assert.equal(world.live, true)
  for (const id of ['ember/chamber', 'tide/chamber']) assert.equal(waterOf(world, id), water.middle)
  assert.deepEqual(world.rules.teamPoints, [0, 1])
  assert.deepEqual(ramPump(world, 0, 0).heard, ['valve.0.ember'])
})

test('the first side with enough floods wins the match', () => {
  for (const floods of [1, 2, 3]) {
    const world = begin({ floods, minutes: 20 })
    // The other side takes one less.
    for (let i = 0; i < 2 * floods - 1; i++) {
      assert.equal(world.outcome, null)
      flood(world, i % 2)
      if (i < 2 * floods - 2) run(world, pause + 1)
    }
    assert.deepEqual(world.outcome, { winner: 0 })
    assert.deepEqual(world.rules.teamPoints, [floods, floods - 1])
  }
})

test('the pumps speed up for both sides at the same moments of every flood', () => {
  const world = begin({ minutes: 20 }), { state } = world.rules
  for (const round of [0, 1]) {
    const from = state.begun, heard: [number, number][] = [], moved: number[] = []
    while (world.tick < from + 250 * 120) {
      // Equal again every second, with one pump open for one side and then the other.
      if ((world.tick - from) % 120 === 0) { state.balance = 0; state.since = world.tick; state.pump0 = state.pump0 === 0 ? 1 : 0 }
      world.step([])
      if ((world.tick - from) % 120 === 119) moved.push(Math.abs(waterOf(world, 'ember/chamber') - water.middle))
      for (const e of world.events) if (e.type === 'map' && e.name === 'surge') heard.push([e.value, (world.tick - from) / 120])
    }
    assert.deepEqual(heard, gears.slice(1).map((g, i) => [i + 1, g.from]))
    for (const { from: at, speed } of gears) for (const second of [at + 5, at + 6]) assert.ok(Math.abs(moved[second] / moved[5] - speed / gears[0].speed) < 1e-6, `${second} s in flood ${round}`)
    state.balance = 0; state.since = world.tick
    flood(world, 0); world.rules.teamPoints[0] = 0
    run(world, pause + 1)
  }
})

test('the water stands equally high whether it is counted in one go or in many parts', () => {
  const random = createRandom(17), names = ['pump0', 'pump1', 'pump2']
  const machine = () => ({ poses: level.movers.map(() => ({ x: 0, y: 0, z: 0, yaw: 0 })), water: level.water.map(() => 0) })
  for (let i = 0; i < 60; i++) {
    const [whole, parts] = [0, 1].map(() => sim.rules({ settings: { flow: 'fast' }, slots: 2, level, random: () => 0 }))
    whole.state.balance = Math.round((random() * 2 - 1) * full)
    for (const pump of names) whole.state[pump] = Math.floor(random() * 3) - 1
    Object.assign(parts.state, whole.state)
    const pump = names.findIndex(name => whole.state[name] >= 0), owner = whole.state[names[pump]]
    for (let tick = 0; tick < 24000; tick += 1 + Math.floor(random() * 900)) {
      // Closed and opened again in the same step, which only writes the balance down.
      for (const team of [1 - owner, owner]) if (pump >= 0) parts.rammed!(pump, { team, slot: team } as Runner, { tick, overAt: 0, runners: [], announce() {} } as unknown as World)
      const a = machine(), b = machine()
      whole.machine(tick + 300, a); parts.machine(tick + 300, b)
      assert.deepEqual(a.water, b.water)
    }
  }
})

test('the setting for the flow changes the speed', () => {
  const [slow, normal, fast] = ['slow', 'normal', 'fast'].map(flow => flood(begin({ flow }), 1).seconds)
  assert.ok(slow > normal * 1.2 && fast < normal * 0.8, `${slow}, ${normal} and ${fast}`)
})

test('at the time limit more floods win, then the drier side', () => {
  const ahead = begin()
  flood(ahead, 0)
  // The limit passes while the water runs back. The result waits for it.
  const limit = ahead.rules.state.ends = ahead.tick + 60
  while (!ahead.overAt && ahead.tick < limit + 10 * 120) { ahead.step([]); if (ahead.overAt) assert.equal(ahead.rules.state.over, 0) }
  assert.deepEqual(ahead.outcome, { winner: 0 })
  assert.deepEqual(ahead.rules.teamPoints, [1, 0])
  const dry = begin({ minutes: 1 })
  ramPump(dry, 1, 0)
  run(dry, 60 * 120 + 2)
  assert.deepEqual(dry.outcome, { winner: 1 })
  assert.deepEqual(dry.rules.teamPoints, [0, 0])
})

test('what the panel says about the end of the time is what the rules then do, also just beside equal water', () => {
  for (const part of [0, 0.004, -0.004, 0.01, -0.01, 0.0101, -0.0101, 0.3, -0.3]) for (const own of [0, 1]) {
    const world = begin({ minutes: 1 }), { state } = world.rules
    state.balance = Math.round(full * part); state.since = world.tick
    run(world, 60 * 120 - 1)
    const [line, about = -1] = verdict(waterOf(world, ['ember', 'tide'][own] + '/chamber'), own, false)
    assert.ok(!world.overAt)
    run(world, 3)
    assert.equal(about, world.outcome ? world.outcome.winner : -1, `${part}: ${line}`)
    assert.equal(about < 0, state.overtime === 1)
    assert.match(line, about < 0 ? /^The water is equal/ : about === own ? /^We are drier/ : /^They are drier/)
  }
})

test('one flood more wins on time against any water, and the panel says so', () => {
  for (const ahead of [0, 1]) for (const part of [0, 0.3, -0.3]) for (const own of [0, 1]) {
    const world = begin(), { state, teamPoints } = world.rules
    Object.assign(state, { balance: Math.round(full * part), since: world.tick, ends: world.tick + 2 }); teamPoints[ahead] = 1
    run(world, 3)
    assert.deepEqual(world.outcome, { winner: ahead })
    assert.deepEqual(verdict(waterOf(world, ['ember', 'tide'][own] + '/chamber'), own, false, teamPoints[own] - teamPoints[1 - own]), [`${ahead === own ? 'We' : 'They'} are ahead. That wins on time`, ahead])
  }
})

test('host and panel agree at every whole number of units around equal water, and both sides need equally many to win', () => {
  const rules = sim.rules({ settings: {}, slots: 4, level, random: () => 0 }), { state } = rules, tick = 1000
  const machine = { poses: level.movers.map(() => ({ x: 0, y: 0, z: 0, yaw: 0 })), water: level.water.map(() => 0) }, pools = ['ember', 'tide'].map(team => level.water.findIndex(w => w.id === team + '/chamber'))
  Object.assign(state, { since: tick, begun: tick, ends: tick })
  const least = [0, 0]
  for (let balance = -full / 50; balance <= full / 50; balance++) {
    state.balance = balance
    rules.machine(tick, machine)
    const { winner } = rules.outcome({ tick } as World)!, heights = pools.map(i => machine.water[i])
    if (spare(heights[0]) !== balance || spare(heights[1]) + balance !== 0) assert.fail(`${balance} units come back as ${heights.map(spare)}`)
    for (const own of [0, 1]) {
      const [line, about = null] = verdict(heights[own], own, false)
      if (about !== winner || line.startsWith('We') !== (winner === own)) assert.fail(`${balance} units: the host says ${winner}, side ${own} reads "${line}"`)
    }
    if (winner !== null && (!least[winner] || Math.abs(balance) < least[winner])) least[winner] = Math.abs(balance)
  }
  assert.deepEqual(least, [full / 100, full / 100])
})

/** Two against two beside the wheels, and the panel of the first runner of the side `own`. What it says stays until it is taken back. */
function besideWheels(own: number) {
  const world = begin({}, [0, 1, 0, 1]), { state } = world.rules, page = new Page(), me = own, mate = own + 2, enemy = 1 - own
  let shown = ''
  page.querySelectorAll = () => Array.from({ length: 6 }, () => new Page()) as never
  const newsLine = () => (message: string) => { shown = message; return () => { if (shown === message) shown = '' } }
  const panel = createPanel({ panel: page as never, newsLine, slot: me, team: own, level })
  // As the client does it: first what happened, then how things stand.
  const look = (events: typeof world.events) => {
    const frame = { state, machine: world.space.machine, phase: 'live', time: world.tick / TICK, tick: world.tick, teamPoints: [0, 0], self: world.runners[me] } as unknown as ViewFrame
    for (const e of events) panel.event(e, frame)
    panel.update(frame)
    return [shown, panel.prompt(0, frame)]
  }
  const ram = (slot: number, pump = 0) => look(ramPump(world, slot, pump).events)
  const wait = (steps = tie + 1) => { let last = look([]); for (let i = 0; i < steps; i++) { world.step([]); last = look(world.events) } return last }
  // Nobody stands so near that the opening is called later.
  const apart = () => world.runners.forEach((_, i) => put(world, i, level.marks['pump/1'].at[0], high, level.marks['pump/1'].at[2] + 2.2))
  /** The water stands equal, and all that was said is forgotten. */
  const even = () => { shown = ''; state.balance = 0; state.since = world.tick }
  return { world, state, me, mate, enemy, look, ram, wait, apart, even }
}

test('a line about a pump goes at once when the pump changes hands, and never contradicts the offer', () => {
  for (const own of [0, 1]) {
    const { me, mate, enemy, ram, wait, apart } = besideWheels(own)
    const shut = 'Middle is shut. Once more opens it for us', ours = 'Middle now fills their chamber'

    apart(); ram(enemy); wait(); apart()
    assert.deepEqual(ram(me), [shut, 'Open the pump'])
    assert.deepEqual(ram(mate, 1), [shut, 'Open the pump'], 'another pump changes nothing about it')
    assert.deepEqual(wait(), [shut, 'Open the pump'])
    assert.deepEqual(ram(enemy), ['', 'Close their pump'])
    wait(); ram(me); wait(); apart()
    assert.deepEqual(ram(me), [ours, null], 'the next line is not taken back with the one before')
    assert.deepEqual(wait(), [ours, null])
    assert.deepEqual(ram(enemy), ['', 'Open the pump'])

    // Both at once.
    wait(); ram(me)
    const tied = ram(enemy)
    assert.match(String(tied[0]), /^Both struck Middle at once/)
    assert.deepEqual(wait(), tied)
    assert.deepEqual(ram(mate), ['', null])
  }
})

test('whoever has not turned three wheels yet is told what to do when their side has no pump for long', () => {
  const bare = 'No pump works for us. Ram a yellow wheel', theirs = 'All pumps work for them. Ram one to close it'
  for (const own of [0, 1]) {
    const { world, state, me, mate, enemy, look, ram, wait, even } = besideWheels(own), held = () => [state.pump0, state.pump1, state.pump2]
    ram(enemy, 1)
    assert.equal(wait(5 * TICK)[0], '', 'not while everybody is on the way')
    assert.equal(wait(2 * TICK)[0], bare)
    assert.deepEqual(ram(mate, 2), ['', 'Open the pump'])

    // No wheel is all yellow while the others hold all pumps, so the call is another one, and goes when a mate shuts one.
    ram(enemy, 2); wait(); ram(enemy, 2); wait(); ram(enemy)
    assert.deepEqual(held(), [enemy, enemy, enemy])
    assert.deepEqual(wait(21 * TICK), [theirs, 'Close their pump'])
    assert.deepEqual(ram(mate, 1), ['', 'Close their pump'])

    // With all of them there is nothing to open or close, and the panel shows three arrows.
    ram(mate, 1); for (const pump of [0, 2]) { ram(mate, pump); wait(); ram(mate, pump); wait() }
    assert.deepEqual(held(), [own, own, own])
    even(); for (let i = 0; i < 21; i++) assert.deepEqual(wait(TICK), ['', null])
    ram(enemy, 1); ram(enemy); wait(); ram(enemy, 2)
    assert.deepEqual(held(), [-1, -1, -1])

    // A flood stops all pumps for a while: the call to open one goes, and none comes before they work again.
    for (let i = 0; look([])[0] !== bare; i++) { assert.ok(i < 25, 'told again'); wait(TICK) }
    state.over = world.tick
    assert.deepEqual(look([]), ['', null])
    let steps = 0
    while (state.over) { const [shown] = wait(1); steps++; if (state.over) assert.notEqual(shown, bare) }
    assert.ok(steps > 4 * TICK, `${steps} steps`)
    assert.notEqual(wait(5 * TICK)[0], bare, 'the time without a pump begins with the pumps')
    assert.equal(wait(20 * TICK)[0], bare)

    // After three wheels of their own nobody has to tell them.
    for (let i = 0; i < 3; i++) { ram(me); wait(); ram(enemy); wait() }
    assert.deepEqual(held(), [-1, -1, -1])
    even(); for (let i = 0; i < 30; i++) assert.notEqual(wait(TICK)[0], bare)
  }
})

/** A match with the panel of runner `own`, the first of their side. Words whose name fits `lose` do not arrive, and `late` brings the last of them. The pumps run as fast as they ever do. */
function listen(own: number, settings: Record<string, string | number> = {}) {
  const w = begin({ flow: 'fast', ...settings }, [0, 1, 0, 1]), { state } = w.rules, page = new Page(), plates: Record<string, { text: string; until: number }> = {}
  page.querySelectorAll = () => Array.from({ length: 6 }, () => new Page()) as never
  const panel = createPanel({ panel: page as never, slot: own, team: own, level, newsLine: () => (text, about = -1) => {
    const plate = plates[news(text, own, ['ember', 'tide'], about).side] = { text, until: w.tick + 2.8 * TICK }
    return () => { plate.until = 0 }
  } })
  const kept: GameEvent[] = [], frame = () => ({ time: w.tick / TICK, tick: w.tick, phase: w.overAt ? 'over' : 'live', state, machine: w.space.machine, teamPoints: w.rules.teamPoints, self: w.runners[own], runners: w.runners }) as unknown as ViewFrame
  const read = () => { panel.update(frame()); return Object.values(plates).filter(plate => plate.until > w.tick).map(plate => plate.text) }
  const hear = (lose = /^$/) => { for (const e of w.events) if (e.type === 'map') if (lose.test(e.name)) kept.push(e); else panel.event(e, frame()); w.events = []; return read() }
  const on = (steps: number, lose?: RegExp) => { for (let i = 0; i < steps; i++) { w.step([]); hear(lose) } return read() }
  const until = (name: string, lose?: RegExp) => { for (let i = 0; i < 9000; i++) { w.step([]); const there = names(w).includes(name); hear(lose); if (there) return } assert.fail(name) }
  const late = (name: string, value?: number) => { const e = kept.findLast(e => e.type === 'map' && e.name === name && (value === undefined || e.value === value)); assert.ok(e, name); panel.event(e, frame()); return read() }
  const clear = () => { for (const plate of Object.values(plates)) plate.until = 0 }
  const ram = (slot: number, pump: number, lose?: RegExp) => { w.rules.rammed!(pump, w.runners[slot]!, w); return hear(lose) }
  /** The chamber of `side` is this part of the way to the red line, and all that was to say about it is said. `pumps` tells who holds them. */
  const water = (side: number, part: number, pumps: number[]) => {
    Object.assign(state, { begun: w.tick - 250 * TICK, balance: (side ? 1 : -1) * Math.round(part * full), since: w.tick, pump0: pumps[0], pump1: pumps[1], pump2: pumps[2] })
    on(1); clear()
  }
  // Nobody stands at a wheel.
  w.runners.forEach((_, i) => put(w, i, level.marks['pump/1'].at[0], high, level.marks['pump/1'].at[2] + 2.2 - 12))
  return { w, state, on, until, late, clear, ram, water, read }
}
const delays = [0.3, 1, 3]

test('a warning that comes late is not read when the water has turned, or has come further', () => {
  for (const own of [0, 1]) for (const drowns of [0, 1]) for (const delay of delays) {
    // Whoever drowns reads what helps, as long as the others have a pump.
    const whose = drowns === own ? 'Our' : 'Their', then = drowns === own ? '. Close their pumps' : '', dry = 1 - drowns, one = listen(own)
    // Two pumps against one fill it. Both are shut right after the warning.
    one.water(drowns, 0.895, [dry, dry, drowns]); one.until('flood', /flood/)
    assert.deepEqual(one.late('flood', 90), [`${whose} chamber is about to flood${then}`], 'at once')
    one.ram(drowns, 0); one.ram(drowns + 2, 1)
    if (then) assert.ok(!one.read().some(line => line.endsWith(then)), 'none of theirs is left')
    one.clear(); one.on(delay * TICK); one.clear()
    assert.ok(!one.state.over)
    assert.deepEqual(one.late('flood', 90), [], `${delay} s late, and the water falls`)

    // Nothing is said twice about the way that lies behind it.
    const two = listen(own)
    two.water(drowns, 0.74, [dry, dry, dry]); two.until('flood', /flood/)
    two.water(drowns, 0.895, [-1, -1, -1])
    assert.deepEqual(two.late('flood', 75), [`${whose} chamber is nearly full`]); two.clear()
    two.water(drowns, 0.895, [dry, -1, -1]); two.until('flood')
    const said = two.read()
    assert.deepEqual(said, [`${whose} chamber is about to flood${then}`])
    assert.deepEqual(two.late('flood', 75), said)
  }
})

test('what can wait does not cut off a line before it was read', () => {
  for (const own of [0, 1]) {
    // The pumps run faster one second after somebody shut one.
    const { w, state, on, ram, water, read } = listen(own), enemy = 1 - own, shut = ['Middle is shut. Once more opens it for us'], faster = ['All pumps run faster']
    state.begun = w.tick - 59 * TICK; state.pump0 = enemy
    assert.deepEqual(ram(own, 0), shut)
    assert.deepEqual(on(2.7 * TICK), shut)
    assert.deepEqual(on(0.3 * TICK), faster)
    assert.deepEqual(on(2.8 * TICK), [], 'once')

    // The call for help would be due half a second after the warning, which asks for the same.
    const warning = ['Our chamber is nearly full. Close their pumps']
    water(own, 0.5, [enemy, enemy, enemy]); state.begun = w.tick; on(5.5 * TICK)
    state.balance = (own ? 1 : -1) * Math.round(0.7499 * full); state.since = w.tick; on(6)
    assert.deepEqual(read(), warning)
    assert.deepEqual(on(2.7 * TICK), warning)
  }
})

test('after a flood nothing is read but whose chamber it was, however late a word comes', () => {
  for (const own of [0, 1]) for (const drowns of [0, 1]) for (const floods of [1, 2]) for (const delay of delays) {
    const result = `${drowns === own ? 'Our' : 'Their'} chamber is flooded`, dry = 1 - drowns, now = `${delay} s late, ${floods === 1 ? 'the match is over' : 'the water runs back'}`
    const one = listen(own, { floods }), lose = /flood|surge|valve/
    one.water(drowns, 0.895, [dry, -1, -1]); one.until('flood', lose)
    // The pumps get faster and one more is opened, right before the end.
    one.state.begun = one.w.tick - 240 * TICK + 1; one.on(2, lose)
    one.w.runners.forEach((_, i) => { if (i % 2 !== dry) put(one.w, i, 0, high, 40) })
    one.ram(own, own === dry ? 1 : 0, lose)
    one.state.balance = (drowns ? 1 : -1) * (full - 1); one.state.since = one.w.tick; one.state.pump0 = one.state.pump1 = dry
    one.until('horn')
    assert.equal(one.w.overAt > 0, floods === 1)
    assert.deepEqual(one.read(), [result])
    one.on(delay * TICK - 1); one.clear()
    for (const name of ['flood', 'surge', own === dry ? `valve.1.${['ember', 'tide'][own]}` : 'valve.0.idle']) assert.deepEqual(one.late(name), [], `${name}, ${now}`)

    const two = listen(own, { floods })
    two.water(drowns, 0.999, [dry, dry, dry]); two.until('horn', /horn/); two.on(delay * TICK)
    assert.deepEqual(two.late('horn'), [result], now)
  }
})

test('a word about a pump that has changed hands since leaves alone what stands there', () => {
  for (const own of [0, 1]) for (const delay of delays) {
    const { on, ram, late, clear } = listen(own), enemy = 1 - own, opened = `valve.0.${['ember', 'tide'][own]}`, south = ['South now fills their chamber']
    ram(own, 0, /valve/); on(delay * TICK)
    assert.deepEqual(late(opened), ['Middle now fills their chamber'], 'still ours')
    // They shut it. Then we shut one of theirs, which they open again, and strike the third together with them, which they get in the end.
    ram(enemy, 0); on(tie + 1); clear()
    ram(own, 0, /valve/); ram(enemy, 0, /tie/); ram(enemy, 0)
    ram(enemy, 1); on(tie + 1); ram(own, 1, /valve/); ram(enemy, 1)
    on(delay * TICK); clear()
    assert.deepEqual(ram(own, 2), south)
    for (const name of [opened, 'valve.1.idle', 'tie.0']) assert.deepEqual(late(name), south, `${name}, ${delay} s late`)
  }
})

test('in overtime a word that comes late speaks of the next pump only while the water stands still', () => {
  for (const own of [0, 1]) for (const delay of delays) {
    const one = listen(own)
    one.state.begun = one.w.tick; one.state.ends = one.w.tick + 1
    one.on(1, /overtime/); assert.equal(one.state.overtime, 1)
    assert.deepEqual(one.late('overtime'), ['Overtime. The next pump decides']); one.clear()
    // Somebody opens one, and the water needs some seconds.
    one.ram(1 - own, 0); one.on(Math.min(delay, 1) * TICK); one.clear()
    assert.ok(!one.w.overAt)
    assert.deepEqual(one.late('overtime'), ['Overtime. The first side to be drier wins'], `${delay} s late`)
    one.clear()
    while (!one.w.overAt) one.on(1)
    assert.deepEqual(one.late('overtime'), [], 'decided')
  }
})

test('the paint of a wheel, the offer and the rule agree about what a Ram does, for both teams', () => {
  for (const own of [0, 1]) for (const holder of [-1, 0, 1]) for (const over of [0, 1]) {
    const world = begin(), { state } = world.rules, page = new Page()
    page.querySelectorAll = () => Array.from({ length: 6 }, () => new Page()) as never
    const panel = createPanel({ panel: page as never, newsLine: () => () => () => {}, slot: own, team: own, level })
    state.pump0 = holder
    if (over) state.over = world.tick
    const { rim, works } = coatOf(holder, own), offer = panel.prompt(0, { state } as unknown as ViewFrame)
    ramPump(world, own, 0)
    const now = state.pump0
    if (over) { assert.deepEqual([now, offer], [holder, null]); continue }
    assert.equal(works, now !== holder, 'arms are yellow where a Ram does something')
    assert.deepEqual([rim, offer], now === holder ? ['full', null] : now === own ? ['yellow', 'Open the pump'] : ['blocks', 'Close their pump'])
  }
})

test('the signs of the pumps know their floor, and those that lead to a stair do not', () => {
  const page = new Page()
  page.querySelectorAll = () => Array.from({ length: 6 }, () => new Page()) as never
  const { signs } = createPanel({ panel: page as never, newsLine: () => () => () => {}, slot: 0, team: 0, level })
  assert.deepEqual(signs.map(sign => sign.ground), [undefined, ...[0, 1, 2].map(i => level.marks['pump/' + i].at[1]), undefined])
})

test('in overtime the last seconds promise no further one', () => {
  for (const team of [0, 1]) for (const overtime of [false, true]) {
    const world = begin(), { state } = world.rules, panel = new Page(), news: string[] = []
    if (overtime) { state.ends = world.tick + 1; world.step([]) }
    assert.equal(state.overtime, Number(overtime))
    panel.querySelectorAll = () => Array.from({ length: 6 }, () => new Page()) as never
    const { update } = createPanel({ panel: panel as never, newsLine: () => message => { news.push(message); return () => {} }, slot: team, team, level })
    const look = () => update({ state, machine: world.space.machine, phase: 'live', time: world.tick / TICK, tick: world.tick, teamPoints: [0, 0], self: world.runners[team] } as unknown as ViewFrame)
    // Somebody who joins ten seconds before the end.
    world.tick = state.ends - 10 * TICK
    world.step([])
    look()
    assert.deepEqual(news.filter(line => !line.startsWith('No pump')), [overtime ? 'The first side to be drier wins, or it is a draw' : 'The water is equal. That means overtime'])
    run(world, 10 * TICK)
    assert.deepEqual([world.outcome, state.overtime], overtime ? [{ winner: null }, 1] : [null, 1])
  }
})

test('equal in everything at the time limit means overtime, which the next change decides', () => {
  const world = begin({ minutes: 1 }), heard: string[] = []
  for (let i = 0; i < 70 * 120; i++) { world.step([]); heard.push(...names(world)) }
  assert.deepEqual(heard, ['surge', 'overtime'])
  assert.equal(world.outcome, null)
  ramPump(world, 0, 1)
  while (!world.overAt && world.tick < 75 * 120) world.step([])
  assert.deepEqual(world.outcome, { winner: 0 })
})

test('overtime in which nothing changes ends as a draw after 90 seconds', () => {
  const world = begin({ minutes: 1 })
  run(world, 149 * 120)
  assert.equal(world.outcome, null)
  run(world, 2 * 120)
  assert.deepEqual(world.outcome, { winner: null })
})

test('a snapshot of the state is enough to predict the machine, also while the water runs back', () => {
  const world = begin({ flow: 'fast', minutes: 20, floods: 3 }), random = createRandom(5), { rules } = world
  let after = 0
  for (let i = 0; i < 160; i++) {
    if (world.live && !rules.state.over) ramPump(world, random() < 0.8 ? 0 : 1, Math.floor(random() * 3))
    run(world, Math.floor(random() * 500))
    rules.teamPoints.fill(0)
    const copy = sim.rules({ settings: { flow: 'fast' }, slots: 2, level, random: () => 0 })
    for (const [name, step] of Object.entries(rules.fields)) copy.state[name] = Math.round(rules.state[name] / step) * step
    assert.deepEqual(copy.state, rules.state)
    const machine = { poses: level.movers.map(() => ({ x: 0, y: 0, z: 0, yaw: 0 })), water: level.water.map(() => 0) }
    // Out of order, as a correction does it.
    for (const ahead of [90, 1, 40, 0]) copy.machine(world.tick + ahead, machine)
    assert.deepEqual(machine, world.space.machine)
    if (rules.state.over) after++
    for (let n = 0; n < 90; n++) {
      world.step([])
      if (names(world).includes('horn')) break
      copy.machine(world.tick, machine)
      assert.deepEqual(machine, world.space.machine)
    }
  }
  assert.ok(after > 3, 'looked at the way back ' + after + ' times')
})

test('every spawn looks at a way out, and holding forward leads somewhere', () => {
  for (const part of [-0.8, 0, 0.8]) for (const spawn of level.spawns) {
    const world = begin({}, [spawn.team])
    world.rules.state.balance = Math.round(part * full)
    const r = put(world, 0, spawn.at[0], spawn.at[1], spawn.at[2]), yaw = degrees(spawn.yaw)
    const eye = r.y + eyeHeight(r), a = spawn.yaw / 180 * Math.PI, hit = createTrace()
    world.space.ray(hit, r.x, eye, r.z, r.x - Math.sin(a) * 60, eye, r.z - Math.cos(a) * 60, 4)
    assert.ok(hit.t * 60 > 12, `view of ${spawn.at}: ${(hit.t * 60).toFixed(1)} m`)
    for (let i = 0; i < 240; i++) world.step([press({ yaw, forward: 1 })])
    const far = Math.hypot(r.x - spawn.at[0], r.z - spawn.at[2])
    assert.ok(far > 1.6 * move.run, `two seconds from ${spawn.at}: ${far.toFixed(1)} m`)
  }
})

test('when only kills count everybody returns in a place of its own, out of sight of the others, before a way out', () => {
  const free = level.free!, point = ([x, y, z]: Point) => ({ x, y, z }), hit = createTrace()
  assert.ok(free.length >= 16 && free.length <= 20 && free.every(spawn => spawn.team === -1))
  free.forEach(({ at, yaw }, i) => {
    const world = new World(simFor(sim, 'deathmatch'), { teams: [-1], settings: {}, random: createRandom(3), countdown: 0 }), { space } = world
    world.step([])
    for (const other of [...level.items, ...level.spawns, ...free.slice(0, i)]) assert.ok(Math.hypot(...at.map((v, k) => v - other.at[k])) > 1.4, `${at} is too close to ${other.at}`)
    for (const other of free) if (other.at !== at) assert.ok(!space.shows(point(at), point(other.at)), `from ${at} one sees who returns at ${other.at}`)
    const r = put(world, 0, ...at)
    assert.ok(fits(space, r, r.x, r.y + 0.02, r.z, true), `no room at ${at}`)
    for (let k = 0; k < 20; k++) world.step([])
    assert.ok(r.grounded && Math.hypot(r.x - at[0], r.y - at[1], r.z - at[2]) < 0.05, `no floor at ${at}`)
    const eye = r.y + eyeHeight(r), a = yaw / 180 * Math.PI
    space.ray(hit, r.x, eye, r.z, r.x - Math.sin(a) * 60, eye, r.z - Math.cos(a) * 60, Blocks.sight)
    assert.ok(hit.t * 60 > 12, `view of ${at}: ${(hit.t * 60).toFixed(1)} m`)
    for (let k = 0; k < 2 * TICK; k++) world.step([press({ yaw: degrees(yaw), forward: 1 })])
    // Nobody returns in the water, which holds everybody back.
    const far = Math.hypot(r.x - at[0], r.z - at[2])
    assert.ok(at[1] > water.middle && far > 13, `two seconds from ${at}: ${far.toFixed(1)} m`)
  })
})

test('a flood begins before the own lock house, with the hall in view and nobody close by in the picture', () => {
  for (const team of [0, 1]) for (const parts of [[0], [0, 1], [team, team, team, team, team, team, team, team]]) {
    const world = begin({}, parts), hit = createTrace()
    world.restart(480)
    for (const a of world.runners) {
      const spot = level.spawns.find(s => s.team === a.team && Math.hypot(s.at[0] - a.x, s.at[2] - a.z) < 0.1)
      assert.ok(spot?.opening, `slot ${a.slot} begins at ${a.x} ${a.z}`)
      const yaw = spot.yaw / 180 * Math.PI, ahead = (x: number, z: number) => [-Math.sin(yaw) * (x - a.x) - Math.cos(yaw) * (z - a.z), Math.cos(yaw) * (x - a.x) - Math.sin(yaw) * (z - a.z)]
      // The round window in the gable, over the pumps.
      const eye = a.y + eyeHeight(a), gable = 15.2 * Math.sign(a.x), [far, aside] = ahead(gable, 0)
      assert.ok(far > 0 && Math.abs(Math.atan2(aside, far)) < 0.7, 'the gable is in the picture')
      world.space.ray(hit, a.x, eye, a.z, gable, 15, 0, Blocks.sight)
      assert.equal(hit.t, 1, `the gable from ${spot.at}`)
      // Half the picture is 51.5 degrees wide. A shoulder with a weapon reaches 0.75 m.
      for (const b of world.runners) if (b !== a) {
        const [z, x] = ahead(b.x, b.z), away = Math.hypot(x, z)
        assert.ok(away > 1.7 && (away > 8 || Math.abs(Math.atan2(x, z)) - Math.asin(0.75 / away) > 0.9), `${[b.x, b.z]} stands in the picture of ${spot.at}`)
      }
    }
  }
})

test('nobody in the half of the enemy sees any part of a runner who returns, whatever the water does', () => {
  // The other half follows from the half turn. Eyes stand on every floor of Ember, swim, and look from the top of a jump.
  const hit = createTrace(), someone = createRunner(0, 0), grid = 0.6
  const parts = [0.15, 0.9, 1.7].flatMap(y => [[0, 0], [body.half, 0], [-body.half, 0], [0, body.half], [0, -body.half]].map(([x, z]) => [x, y, z]))
  for (const part of [-1, 0, 1]) {
    const space = spaceOf(sim, { balance: Math.round(part * full) }), eyes: Point[] = []
    for (let x = -46.4; x <= 0; x += grid) for (let z = -23; z <= 19; z += grid) for (let top = 13, n = 0; n < 6; n++) {
      space.ray(hit, x, top, z, x, -9, z, Blocks.runners)
      if (hit.t >= 1) break
      const floor = top - hit.t * (top + 9), foot = Math.max(floor, space.water(x, floor, z) - 1.3)
      for (const jump of [0, 1.1]) if (fits(space, someone, x, foot + 0.02 + jump, z, true)) eyes.push([x, foot + body.eye + jump, z])
      top = floor - 0.5
    }
    assert.ok(eyes.length > 5000, 'eyes: ' + eyes.length)
    for (const { at, team, opening } of level.spawns) if (team === 1 && !opening) for (const [px, py, pz] of parts) for (const [x, y, z] of eyes) {
      space.ray(hit, x, y, z, at[0] + px, at[1] + py, at[2] + pz, Blocks.sight)
      if (hit.t >= 1) assert.fail(`from ${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)} one sees the start at ${at}`)
    }
  }
})

test('over a side wheel one sees both shoulders of somebody on the other side, also of one who crouches', () => {
  const { space } = begin(), hit = createTrace(), shoulders = [-0.38, -0.32, 0.32, 0.38]
  for (const pump of [1, 2]) for (const far of [2, 2.5, 3]) for (let i = 0; i < 72; i++) {
    const [x, y, z] = level.marks['pump/' + pump].at, c = Math.cos(i / 36 * Math.PI), s = Math.sin(i / 36 * Math.PI)
    for (const height of [1.45, 0.78]) for (const side of shoulders) {
      space.ray(hit, x + c * far, y + body.eye, z + s * far, x - c * far - s * side, y + height, z - s * far + c * side, Blocks.sight)
      assert.ok(hit.t >= 1, `pump ${pump} from ${far} m at ${i * 5} degrees, shoulder at ${height} m`)
    }
  }
})

test('the machine never crushes or traps anybody', () => {
  // Eight runners stumble around while the water rises and runs back as fast as it can, flood after flood.
  const world = begin({ flow: 'fast', minutes: 20 }, [0, 1, 0, 1, 0, 1, 0, 1]), random = createRandom(21)
  const { state } = world.rules, stair = level.marks['ember/stair'].at
  const commands = world.runners.map(() => press({ forward: 1 }))
  let floods = 0
  for (let i = 0; i < 50000 && floods < 6; i++) {
    if (world.live && !state.over && state.pump0 === -1) { state.since = world.tick; state.pump0 = state.pump1 = state.pump2 = floods % 2 }
    // Some of them start around the raft, where it is tight, and again when it begins to sink.
    if ((world.live && i % 900 === 0) || (state.over && world.tick === state.over + 1)) for (const slot of [0, 2, 4, 6]) {
      put(world, slot, stair[0] + (random() - 0.5) * 15, deep + 0.6, (random() < 0.5 ? -1 : 1) * (2.5 + random() * 0.9) + stair[2])
    }
    commands.forEach((c, slot) => {
      if (random() < 0.02) Object.assign(c, { yaw: Math.floor(random() * ANGLE_STEPS), pitch: degrees(-40 + random() * 70), forward: random() < 0.9 ? 1 : 0, buttons: random() < 0.3 ? Button.jump : random() < 0.3 ? Button.slide : 0 })
      if (slot === 0) c.forward = 0
    })
    world.step(commands)
    for (const e of world.events) {
      if (e.type === 'map' && e.name === 'horn') { floods++; world.rules.teamPoints.fill(0) }
      if (e.type === 'death') assert.fail(`slot ${e.slot} died at ${[world.runners[e.slot].x, world.runners[e.slot].y, world.runners[e.slot].z]} by ${e.cause}, step ${i}`)
    }
  }
  assert.equal(floods, 6)
})

test('a raft that sinks carries everybody out from under it, also those who lie still in its cradle', () => {
  for (const flow of ['normal', 'fast']) {
    const world = begin({ flow }, [0, 1, 0, 1, 0, 1, 0, 1]), [x, , z] = level.marks['tide/stair'].at, raft = level.movers.findIndex(m => m.id === 'tide/stair')
    // Just above the height at which the push begins, in the last gear.
    Object.assign(world.rules.state, { balance: Math.round(full * 0.65), since: world.tick, begun: world.tick - gears.at(-1)!.from * TICK, pump0: 1, pump1: 1, pump2: 1 })
    world.step([])
    world.runners.forEach((_, i) => put(world, i, x - 6 + i * 1.7, deep - 0.4, z + (i % 4 - 1.5) * 1.3))
    const commands = world.runners.map((_, i) => press({ forward: i > 3 ? 1 : 0, yaw: degrees(i * 100), buttons: i % 2 ? Button.slide : 0 }))
    for (let i = 0; i < 20 * TICK && world.space.machine.poses[raft].y > deep + 0.46; i++) {
      world.step(commands)
      for (const e of world.events) if (e.type === 'death') assert.fail(`${flow}: slot ${e.slot} died by ${e.cause} after ${i} steps`)
    }
    for (const r of world.runners) assert.ok(Math.abs(r.z - z) > 2.8 || Math.abs(r.x - x) > 7.3 || r.y > deep + 0.4, `slot ${r.slot} is still under it`)
  }
})

test('the Storm Gate falls over the side that drowns, and hangs again before anybody runs', () => {
  const world = begin(), leaf = followGate(), heard: [GateCue, number][] = []
  world.rules.teamPoints[0] = 0
  let horn = -1
  const show = () => {
    for (const e of world.events) if (e.type === 'map' && e.name === 'horn') { leaf.horn(e.value); horn = world.tick }
    for (const cue of leaf.update({ dt: 1 / TICK, tick: world.tick, phase: world.live ? 'live' : 'over', state: {} })) heard.push([cue, (world.tick - horn) / TICK])
  }
  world.rules.state.pump0 = world.rules.state.pump1 = world.rules.state.pump2 = 1
  while (horn < 0) { world.step([]); show() }
  assert.equal(leaf.side, drowned(1))
  assert.equal(leaf.side, 0)
  const view = { dt: 1 / TICK, tick: 0, phase: 'live' as const, state: {} }
  // The match runs on while everybody looks, and stands still while they start again.
  let waited = false, live = 0
  for (let i = 0; i < pause + 5; i++) {
    world.step([])
    heard.push(...leaf.update({ ...view, tick: world.tick }).map(cue => [cue, (world.tick - horn) / TICK] as [GateCue, number]))
    waited ||= !world.live
    if (waited && world.live) { live ||= world.tick; assert.ok(leaf.drop < 1e-6, 'still down when the flood begins') }
  }
  assert.ok(live)
  assert.deepEqual(heard.map(([cue]) => cue), ['gate.fall', 'gate.hit', 'gate.rise'])
  heard.forEach(([, at], i) => assert.ok(Math.abs(at - [gate.fall, gate.hit, gate.rise][i]) < 0.03, heard[i].join(' ')))
  // It comes down in about a second, on the sill and never below it.
  assert.ok(gate.hit - gate.fall < 1.3)
  for (let t = 0; t < gate.home + 1; t += 0.01) assert.ok(dropAt(t) >= 0 && dropAt(t) <= gate.rest - gate.sill + 1e-9)
  assert.equal(dropAt(gate.hit + 1), gate.rest - gate.sill)
})

test('after the last flood the Storm Gate stays down, and who comes in during a pause sees it without its noise', () => {
  const last = followGate(), frame = { dt: 1 / 60, tick: 0, phase: 'over' as const, state: {} }, heard: GateCue[] = []
  last.horn(0)
  for (let i = 0; i < 900; i++) heard.push(...last.update(frame))
  assert.deepEqual(heard, ['gate.fall', 'gate.hit'])
  assert.equal(last.drop, gate.rest - gate.sill)

  const late = followGate(), state = { over: 1000, balance: 5 }
  let tick = 1000 + 2 * TICK
  assert.deepEqual(late.update({ dt: 1 / 60, tick, phase: 'live', state }), [])
  assert.equal(late.side, 1)
  assert.ok(late.drop > 10)
  const after: GateCue[] = []
  for (let i = 0; i < 400; i++) after.push(...late.update({ dt: 1 / 60, tick: tick += 2, phase: 'live', state }))
  assert.deepEqual(after, ['gate.rise'])
  assert.equal(late.side, -1)
})

describe('the sign for a way up', () => {
  const dry = () => false
  const at = (x: number, y: number, z: number, more: object = {}) => ({ x, y, z, yaw: 0, pitch: 0, alive: true, ...more })
  const facing = (x: number, z: number, to: number[]) => at(x, 0, z, { yaw: Math.round(((Math.atan2(x - to[0], z - to[2]) / (2 * Math.PI) + 1) % 1) * ANGLE_STEPS), pitch: degrees(12) })

  test('hangs over ways that exist', () => {
    const world = begin()
    for (const way of ways) {
      const [x, z] = way.foot
      if (way.name === 'raft') continue
      // Somebody who stands at the foot and only walks towards the end gets there.
      const [tx, tz] = way.top, r = put(world, 0, x, 0.05, z, { grounded: true })
      const commands: Command[] = []
      commands[0] = press({ yaw: Math.round(((Math.atan2(x - tx, z - tz) / (2 * Math.PI) + 1) % 1) * ANGLE_STEPS), forward: 1 })
      let up = false
      for (let i = 0; i < 4 * TICK && !up; i++) { world.step(commands); up = r.y > high - 0.1 }
      assert.ok(up, `${way.name} of ${way.side} ends at ${[r.x, r.y, r.z].map(v => v.toFixed(1))}`)
      assert.ok(way.sign.y > 2 && way.sign.y < 3.2)
    }
  })

  test('is for the pump one looks at, and gone for good after a visit', () => {
    const guide = createGuide(level), [north, south] = [1, 2].map(i => level.marks['pump/' + i].at)
    const forward = { x: 0, y: 0, z: 0 }, self = facing(13, 0, north)
    aim(self.yaw, self.pitch, forward)
    assert.ok(forward.z < 0)
    assert.equal(guide.next(self, dry)!.pump, 1)
    assert.equal(guide.next(facing(13, 0, south), dry)!.pump, 2)
    // The nearest stair is the one on that side of the hall.
    const there = guide.next(facing(13, -6, north), dry)!
    assert.deepEqual([there.way.name, there.way.side], ['stair', 1])
    // Upstairs and for the dead there is none.
    assert.equal(guide.next(at(8, high, 0), dry), null)
    assert.equal(guide.next(at(13, 0, 0, { alive: false }), dry), null)

    guide.next(at(north[0] + 2, high, north[2]), dry)
    for (const self of [facing(13, 0, north), facing(-13, 0, north)]) assert.equal(guide.next(self, dry)!.pump, 2)
    guide.next(at(south[0] + 2, high, south[2]), dry)
    assert.equal(guide.next(facing(13, 0, north), dry), null)
  })

  test('leads a swimmer out of the sea, also one who knows every pump', () => {
    const guide = createGuide(level), { min, max } = level.water.find(w => w.id === 'tide/sea')!
    for (const i of [1, 2]) { const [x, , z] = level.marks['pump/' + i].at; guide.next(at(x + 2, high, z), dry) }
    for (const side of [0, 1]) {
      const k = side ? 1 : -1, x = (min[0] + max[0]) / 2 * k, z = (min[2] + max[2]) / 2 * k
      assert.deepEqual(guide.next(at(x, -4, z), dry), { pump: -1, way: slips[side] })
      // Not for somebody on the quay, and not in a chamber, where one sees the steps.
      assert.equal(guide.next(at(x, 0, 20 * k), dry), null)
      assert.equal(guide.next(at(27 * k, -3, 0), dry), null)
      // From its foot one gets out with forward and jump.
      const world = begin(), { foot, top } = slips[side], r = put(world, 0, foot[0], -2.5, foot[1]), commands = [press({ yaw: degrees(side ? 270 : 90), forward: 1, buttons: Button.jump })]
      for (let i = 0; i < 3 * TICK && r.y < -0.05; i++) world.step(commands)
      assert.ok(r.y > -0.05 && Math.abs(r.x) <= Math.abs(top[0]), `side ${side} ends at ${[r.x, r.y, r.z].map(v => v.toFixed(1))}`)
    }
  })

  test('points at the raft only while it reaches the balcony', () => {
    const north = level.marks['pump/1'].at, self = facing(33, 0, north)
    assert.notEqual(createGuide(level).next(self, dry)!.way.name, 'raft')
    const way = createGuide(level).next(self, side => side === 1)!.way
    assert.deepEqual([way.name, way.side], ['raft', 1])
  })
})

test('the picture has a floor wherever a runner can stand', async () => {
  const files = ['world', 'moving'].map(name => fileURLToPath(new URL(`../../maps/sluice/assets/${name}.glb`, import.meta.url)))
  const bare = await bareFloors(level, spaceOf(sim, {}), files, 8.6)
  // The sea hides its own bed.
  assert.deepEqual(bare.filter(place => !place.includes('sea/bed')), [])
})

const areas = [...Object.entries(level.marks).filter(([name]) => !name.startsWith('piston') && !name.endsWith('/stair')).map(([name, m]) => [name, m.at] as const), ...level.items.map(i => ['item ' + i.kind, i.at] as const)]
// Each of these explores the whole map in its own threads.
describe('routes', { concurrency: true }, () => {
  for (const [name, part] of [['flooded', -0.8], ['equal', 0], ['drained', 0.8]] as const) {
    test(`with the chamber of Ember ${name}, everything can be reached and left again`, async () => {
      const state = { balance: Math.round(part * full) }
      const graph = await walk(new URL('../../maps/sluice/sim.ts', import.meta.url).href, level, state)
      const space = spaceOf(sim, state)
      for (const [area, [x, y, z]] of areas) {
        const swim = space.water(x, y, z) - y > 1
        const near = graph.spots.some(p => (p[0] - x) ** 2 + (p[2] - z) ** 2 < 2.6 ** 2 && Math.abs(p[1] - y) < (swim ? 4.2 : 1.3))
        assert.ok(near, area + ' cannot be reached')
      }
      assert.ok(graph.spots.some(p => p[1] > high - 0.1), 'gallery')
      const back = home(graph, level.spawns.length)
      const lost = graph.spots.filter((_, i) => !back[i]).map(p => p.map(v => v.toFixed(1)).join(' '))
      assert.deepEqual(lost, [])
    })
  }
})

test('three wheels in three states keep three paints, though the library lends everybody the same iron', async () => {
  const lent = new THREE.MeshStandardNodeMaterial(), colors = ['#ff0000', '#0000ff']
  lent.colorNode = TSL.vec4(0.05, 0.05, 0.05, 1)
  lent.roughnessNode = TSL.float(0.8)
  const kit = { THREE, TSL, team: 0, engine: { materials: { surface: async () => lent } } } as unknown as ViewKit
  const wheels = await Promise.all([6, 8, 8].map(arms => wheelPaint(kit, colors, arms, 1.3)))
  /** The numbers that the colour of a wheel really hangs on. */
  const paint = ({ material }: Wheel) => { const found: string[] = []; (material.colorNode as THREE.Node).traverse(node => { if ('isUniformNode' in node) found.push(JSON.stringify((node as THREE.UniformNode<'float', number>).value)) }); return found.join(' ') }
  const show = (...holders: number[]) => { holders.forEach((holder, i) => wheels[i].show(holder)); return wheels.map(paint) }
  const mixed = show(-1, 0, 1), alone = [-1, 0, 1].map((holder, i) => show(holder, holder, holder)[i])
  assert.deepEqual(mixed, alone, 'what one wheel shows changes nothing about another')
  assert.equal(new Set(wheels.map(wheel => wheel.material)).size, 3)
  for (const i of [0, 1, 2]) assert.equal(new Set([-1, 0, 1].map(holder => show(holder, holder, holder)[i])).size, 3, 'each state has a paint of its own')
  // Where only kills count they rest, whatever they showed before.
  const [shut, ember, tide] = [-1, 0, 1].map(holder => { const shown = show(holder, holder, holder); for (const wheel of wheels) wheel.rest(); return { shown, rest: wheels.map(paint) } })
  assert.deepEqual([ember.rest, tide.rest], [shut.rest, shut.rest])
  for (const { shown } of [shut, ember, tide]) for (const i of [0, 1, 2]) assert.notEqual(shown[i], shut.rest[i], 'a wheel at rest shows nobody and offers nothing')
})
