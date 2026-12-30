import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { sim as sluice } from '../../maps/sluice/sim.ts'
import { sim as counterweight } from '../../maps/counterweight/sim.ts'
import { createMachineSound as tower } from '../../maps/counterweight/sound/index.ts'
import { sim as heliostat, lightAt } from '../../maps/heliostat/sim.ts'
import { createMachineSound as pumpHall } from '../../maps/sluice/sound/index.ts'
import { createMachineSound as furnace } from '../../maps/heliostat/sound/index.ts'
import type { ArenaAudio, Params } from '../../src/audio/index.ts'
import type { MapSim } from '../../src/map/contract.ts'
import type { ViewFrame } from '../../src/map/view.ts'
import { World } from '../../src/sim/world.ts'

function fixture(map: MapSim) {
  const bank = JSON.parse(readFileSync('maps/' + map.id + '/sound/bank.json', 'utf8'))
  const active = new Map<number, string>(), events: string[] = []
  const heard = new Map<string, Params | undefined>()
  const pitch = new Map<string, number>()
  let serial = 0, lightX = NaN
  const audio: ArenaAudio = {
    ready: Promise.resolve(), state() {}, settings() {}, unlock() {}, dispose() {}, listener() {}, room() {}, score() {},
    play(id, params) {
      assert.equal(bank[id]?.loop, false, id)
      heard.set(id, params)
      events.push(id)
    },
    loop(id, params) {
      assert.equal(bank[id]?.loop, true, id)
      const key = serial++
      active.set(key, id)
      function update(p?: Params) {
        if (p?.pitch) pitch.set(id, p.pitch)
        if (p?.position) assert.ok(Number.isFinite(p.position.x + p.position.y + p.position.z), id)
        if (p?.position && id === 'light') lightX = p.position.x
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
  return { audio, world, frame, active, events, pitch, heard, lightX: () => lightX }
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

test('Counterweight follows moving decks, the brake, the rising sump and every map announcement', () => {
  const { audio, frame, active, events, world } = fixture(counterweight)
  const sound = tower(audio, counterweight.level, 0)
  sound.update(frame)
  for (const [i, mover] of counterweight.level.movers.entries()) {
    if (mover.id === 'ember/deck') frame.machine.poses[i].y += .02
    if (mover.id === 'tide/deck') frame.machine.poses[i].y -= .02
  }
  sound.update(frame)
  assert.equal([...active.values()].filter(id => id === 'cw.chain').length, 2)
  Object.assign(world.rules.state, { grip: 1, held: 20 })
  frame.tick = 2
  sound.update(frame)
  assert.ok(![...active.values()].includes('cw.chain'))
  Object.assign(world.rules.state, { grip: 0, fall: 2 })
  sound.update(frame)
  assert.ok([...active.values()].includes('cw.sump'))
  for (const name of world.rules.announcements!) {
    sound.event({ type: 'map', name, slot: -1, x: 2, y: 9, z: 1, value: 0, tick: 2 }, frame)
    assert.equal(events.at(-1), name === 'round' ? 'cw.round.won' : 'cw.' + name)
  }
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
