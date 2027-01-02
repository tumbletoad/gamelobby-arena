import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { sim as sluice } from '../../maps/sluice/sim.ts'
import { gate, gatePlace } from '../../maps/sluice/gate.ts'
import { sim as counterweight, clock, travel } from '../../maps/counterweight/sim.ts'
import { deck, water } from '../../maps/counterweight/plan.ts'
import { createMachineSound as tower } from '../../maps/counterweight/sound/index.ts'
import { sim as heliostat, lightAt, clock as sunClock, CONTESTED } from '../../maps/heliostat/sim.ts'
import { createMachineSound as pumpHall } from '../../maps/sluice/sound/index.ts'
import { createMachineSound as furnace } from '../../maps/heliostat/sound/index.ts'
import type { ArenaAudio, Params } from '../../src/audio/index.ts'
import type { MapSim } from '../../src/map/contract.ts'
import type { ViewFrame } from '../../src/map/view.ts'
import { World } from '../../src/sim/world.ts'
import { TICK } from '../../src/sim/tuning.ts'

const core = JSON.parse(readFileSync('assets/sound/bank.json', 'utf8'))
function fixture(map: MapSim) {
  const bank = JSON.parse(readFileSync('maps/' + map.id + '/sound/bank.json', 'utf8'))
  const active = new Map<number, string>(), events: string[] = []
  const heard = new Map<string, Params | undefined>()
  const pitch = new Map<string, number>()
  let serial = 0, lightX = NaN, lightY = NaN
  const audio: ArenaAudio = {
    ready: Promise.resolve(), state() {}, settings() {}, mute() {}, unlock() {}, dispose() {}, listener() {}, score() {},
    play(id, params) {
      assert.equal(bank[id]?.loop, false, id)
      heard.set(id, params)
      events.push(id)
    },
    scene(bits) {
      for (const { id, at } of bits) {
        assert.equal((bank[id] ?? core[id])?.bus, 'scene', id)
        for (const p of Array.isArray(at) ? at : [at]) assert.ok(Number.isFinite(p.x + p.y + p.z), id)
      }
      return { stop() {} }
    },
    loop(id, params) {
      assert.equal(bank[id]?.loop, true, id)
      const key = serial++
      active.set(key, id)
      function update(p?: Params) {
        if (p?.pitch) pitch.set(id, p.pitch)
        if (p?.position) assert.ok(Number.isFinite(p.position.x + p.position.y + p.position.z), id)
        if (p?.position && id === 'light') {
          lightX = p.position.x
          lightY = p.position.y
        }
      }
      update(params)
      return { update, stop() { active.delete(key) } }
    },
  }
  const world = new World(map, { settings: {}, teams: map.teams ? [0, 1] : [-1, -1], countdown: 0, random: () => .01 })
  world.step([])
  const { rules, space, runners } = world
  const frame: ViewFrame = { tick: world.tick, time: 0, dt: 1 / 60, phase: 'live', state: rules.state,
    targets: [], points: rules.points, teamPoints: rules.teamPoints, machine: space.machine, self: runners[0], runners }
  return { audio, world, frame, active, events, pitch, heard, lightX: () => lightX, lightY: () => lightY }
}

test('a fallen holder frees the light everywhere while its catch remains at the fall', () => {
  const { audio, frame, events, heard } = fixture(heliostat)
  const sound = furnace(audio, heliostat.level, -1)
  for (const slot of [1, 0]) {
    frame.phase = slot === 0 ? 'over' : 'live'
    sound.event({ type: 'map', name: 'down', slot, value: 5, tick: 2, x: -7, y: 1, z: 4 }, frame)
    assert.deepEqual(events.splice(0), ['down', 'down.catch'])
    assert.equal(heard.get('down')?.position, undefined)
    assert.equal(heard.get('down')?.gain, slot === 0 ? 1 : .82)
    assert.deepEqual(heard.get('down.catch')?.position, { x: -7, y: 1.6, z: 4 })
  }
  sound.dispose()
})

test('surge survives a late join and the last flood has a different horn for each side', () => {
  for (const team of [0, 1]) {
    const { audio, frame, active, events, pitch, world } = fixture(sluice)
    const sound = pumpHall(audio, sluice.level, team)
    frame.tick = frame.state.begun + 120 * 60
    sound.update(frame)
    assert.ok([...active.values()].includes('race'))
    assert.ok(pitch.get('pump.0.idle')! > 1)
    const event = { type: 'map', slot: -1, x: 0, y: 1, z: 0, value: 1, tick: frame.tick } as const
    for (const name of ['flood', 'surge', 'overtime']) sound.event({ ...event, name }, frame)
    world.rules.state.over = frame.tick
    sound.update(frame)
    assert.equal(pitch.get('pump.0.idle'), 1)
    assert.ok(![...active.values()].includes('race'))
    frame.phase = 'over'
    sound.event({ ...event, name: 'horn' }, frame)
    assert.deepEqual(events, ['flood', 'surge', 'overtime', team ? 'horn.won' : 'horn.lost'])
    sound.dispose()
    assert.equal(active.size, 0)
  }
})

test('after the horn of Sluice no late word sounds until the next flood begins', () => {
  const { audio, frame, events, world } = fixture(sluice), { state } = world.rules
  const sound = pumpHall(audio, sluice.level, 0), words = ['flood', 'surge', 'valve.0.ember']
  const tell = (names: string[]) => { for (const name of names) sound.event({ type: 'map', slot: -1, x: 0, y: 1, z: 0, value: 0, tick: frame.tick, name }, frame); return events.splice(0) }
  assert.deepEqual(tell(words), words)
  state.over = frame.tick
  assert.deepEqual(tell(['horn', ...words]), ['horn.won'])
  frame.phase = 'countdown'
  assert.deepEqual(tell(words), [])
  state.over = 0; frame.phase = 'live'
  assert.deepEqual(tell(words), words)
  sound.dispose()
})

test('only the flooded side drops a gate and the last flood never raises it', () => {
  for (const winner of [0, 1]) for (const last of [true, false]) {
    const { audio, frame, events, heard } = fixture(sluice)
    const sound = pumpHall(audio, sluice.level, 0)
    if (last) frame.phase = 'over'
    sound.event({ type: 'map', name: 'horn', value: winner, x: 0, y: 1, z: 0, slot: -1, tick: 1 }, frame)
    const times = [gate.fall, gate.hit, gate.rise]
    for (let n = 1; n <= 60 * (gate.home + 1); n++) {
      frame.tick += 2
      if (!last && n >= 60 * gate.rise) frame.phase = 'countdown'
      const before = events.length
      sound.update(frame)
      if (events.length !== before) assert.ok(Math.abs(n / 60 - times[before - 1]) <= frame.dt + 1e-6)
    }
    const names = last ? ['gate.fall', 'gate.hit'] as const : ['gate.fall', 'gate.hit', 'gate.rise'] as const
    assert.deepEqual(events.slice(1), names)
    for (const cue of names) assert.deepEqual(heard.get(cue)?.position, gatePlace(1 - winner, cue))
    sound.dispose()
  }
})

test('joining after the impact hears only the winches drawing up', () => {
  const { audio, frame, events, world } = fixture(sluice)
  const sound = pumpHall(audio, sluice.level, 0)
  Object.assign(world.rules.state, { over: 100, balance: 1 })
  frame.tick = 100 + Math.round((gate.hit + .2) * TICK)
  sound.update(frame)
  frame.phase = 'countdown'
  frame.dt = gate.rise - gate.hit
  sound.update(frame)
  assert.deepEqual(events, ['gate.rise'])
  sound.dispose()
})

test('Counterweight takes up the rope after the bite, then seats at the end of one or two notches', () => {
  const { audio, frame, active, events, world } = fixture(counterweight)
  const sound = tower(audio, counterweight.level, 0)
  for (const [i, side] of ['ember', 'tide'].entries()) {
    const left = frame.tick + clock.bite
    const from = i ? deck.notch : 0, to = i ? -deck.notch : deck.notch
    Object.assign(world.rules.state, { from, to, left, rest: frame.tick + clock.rest, lift: i ? -1 : 1 })
    sound.event({ type: 'map', name: 'brake', value: i, slot: i, x: 0, y: 1.2, z: 0, tick: frame.tick }, frame)
    const stop = left + travel(to - from)
    for (; frame.tick <= stop + 1; frame.tick++) {
      sound.update(frame)
      assert.equal([...active.values()].includes('cw.rope'), frame.tick >= left && frame.tick < stop)
    }
    assert.deepEqual(events.splice(0), ['cw.brake.' + side, 'cw.stop'])
  }
  sound.dispose()
})

test('Counterweight follows moving decks, the rising sump and every map announcement', () => {
  const { audio, frame, active, events, world } = fixture(counterweight)
  const sound = tower(audio, counterweight.level, 0)
  sound.update(frame)
  for (const [i, mover] of counterweight.level.movers.entries()) {
    if (mover.id === 'ember/deck') frame.machine.poses[i].y += .02
    if (mover.id === 'tide/deck') frame.machine.poses[i].y -= .02
  }
  sound.update(frame)
  assert.equal([...active.values()].filter(id => id === 'cw.chain').length, 2)
  Object.assign(world.rules.state, { fall: 2 })
  frame.tick = 2
  sound.update(frame)
  assert.ok(![...active.values()].includes('cw.sump'))
  frame.tick += clock.flood
  frame.machine.water[0] = water.dry
  sound.update(frame)
  assert.ok([...active.values()].includes('cw.sump'))
  for (const name of world.rules.announcements!) {
    sound.event({ type: 'map', name, slot: -1, x: 2, y: 9, z: 1, value: 0, tick: 2 }, frame)
    const expected = name === 'round' ? 'round.won' : name === 'brake' ? 'brake.ember' : name === 'bridge' ? 'bridge.ours' : name
    assert.equal(events.at(-1), 'cw.' + expected)
  }
  for (const value of [-1, 0, 1]) {
    sound.event({ type: 'map', name: 'bridge', slot: -1, x: 0, y: 5.5, z: 0, value, tick: 3 }, frame)
    assert.equal(events.at(-1), 'cw.bridge.' + ['open', 'ours', 'theirs'][value + 1])
  }
  world.rules.state.over = frame.tick
  sound.update(frame)
  assert.ok(![...active.values()].some(id => id === 'cw.chain' || id === 'cw.sump'))
  sound.dispose()
  assert.equal(active.size, 0)
})

test('Sluice follows the wheel and reverses the water only while a pump is held', () => {
  const { audio, world, frame, active, events } = fixture(sluice)
  const sound = pumpHall(audio, sluice.level, 0)
  sound.update(frame)
  assert.ok([...active.values()].includes('pump.0.idle'))
  for (const [slot, state] of [[0, 'ember'], [1, 'idle'], [1, 'tide']] as const) {
    world.runners[slot].y = 0
    // Two teams that strike at the same moment make a tie. Here one comes after the other.
    world.tick += TICK
    world.rules.rammed!(0, world.runners[slot], world)
    sound.event(world.events.at(-1)!, frame)
    sound.update(frame)
    const ids = [...active.values()]
    assert.equal(events.at(-1), 'valve.0.' + state)
    assert.ok(ids.includes('pump.0.' + state))
    assert.equal(ids.includes('drain'), state !== 'idle')
    assert.equal(ids.includes('rise'), state !== 'idle')
  }
  sound.dispose()
  assert.equal(active.size, 0)
})

test('Heliostat carries one hum down the tower and settles on the opening arrival', () => {
  const { audio, world, frame, active, pitch, lightY, heard, events } = fixture(heliostat)
  const sound = furnace(audio, heliostat.level, -1)
  const first = world.rules.state.left
  let height = Infinity
  for (const elapsed of [0, sunClock.fall / 2, sunClock.fall]) {
    frame.tick = first + elapsed
    sound.update(frame)
    assert.ok(lightY() < height)
    height = lightY()
    assert.ok(Math.abs(pitch.get('light')! - (1.14 - .14 * elapsed / sunClock.fall)) < 1e-6)
    assert.equal([...active.values()].filter(id => id === 'light').length, 1)
  }
  const event = { type: 'map', name: 'arrive', slot: -1, x: 0, y: 1, z: 0, value: 0, tick: frame.tick } as const
  sound.event(event, frame)
  assert.deepEqual(events.splice(0), ['first.light'])
  assert.equal(heard.get('first.light')?.position, undefined)
  const quiet = heard.get('first.light')?.gain
  world.rules.state.holder = CONTESTED
  sound.event(event, frame)
  assert.deepEqual(events.splice(0), ['first.light'])
  assert.ok(quiet && heard.get('first.light')!.gain! > quiet)
  world.rules.state.from = world.rules.state.to + 1
  sound.event(event, frame)
  assert.deepEqual(events, ['arrive'])
  assert.ok(heard.get('arrive')?.position)
  sound.dispose()
})

test('the last five points of Heliostat sound higher than the last ten, whatever the goal', () => {
  for (const target of [20, 60, 120]) {
    const { audio, frame, heard } = fixture(heliostat), sound = furnace(audio, heliostat.level, -1)
    const world = new World(heliostat, { settings: { target }, teams: [-1, -1], countdown: 0, random: () => .01 }), pitches: number[] = []
    for (const left of [10, 5]) {
      world.rules.points[0] = target - left; world.step([])
      sound.event(world.events.find(e => e.type === 'map' && e.name === 'last')!, frame)
      pitches.push(heard.get('last')!.pitch!)
    }
    assert.ok(pitches[1] > pitches[0], `${target}: ${pitches}`)
    sound.dispose()
  }
})

test('Heliostat keeps the source on the simulated shaft from departure through arrival', () => {
  const { audio, world, frame, active, lightX } = fixture(heliostat)
  const sound = furnace(audio, heliostat.level, -1)
  const state = world.rules.state
  state.from = 0; state.to = 1; state.left = 1
  for (const tick of [1, 142, 271, 480, 3000]) {
    frame.tick = tick
    world.rules.machine(tick, frame.machine)
    sound.update(frame)
    const where = lightAt(state, tick, { x: 0, y: 0, z: 0, above: 0, moving: false })
    assert.equal(lightX(), where.x)
    assert.equal([...active.values()].filter(id => id === 'light').length, 1)
  }
  sound.dispose()
  assert.equal(active.size, 0)
})
