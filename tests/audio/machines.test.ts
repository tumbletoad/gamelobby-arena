import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { sim as sluice } from '../../maps/sluice/sim.ts'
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
  let serial = 0, lightX = NaN
  const audio: ArenaAudio = {
    ready: Promise.resolve(), state() {}, settings() {}, unlock() {}, dispose() {}, listener() {}, room() {}, score() {},
    play(id) {
      assert.equal(bank[id]?.loop, false, id)
      events.push(id)
    },
    loop(id, params) {
      assert.equal(bank[id]?.loop, true, id)
      const key = serial++
      active.set(key, id)
      function update(p?: Params) {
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
  return { audio, world, frame, active, events, lightX: () => lightX }
}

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
