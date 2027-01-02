// The camera of somebody who only watches: how it flies, where it may go, and whom it goes along with.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createDrone, DroneInput } from '../../src/client/drone.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import type { Level, MapSim } from '../../src/map/contract.ts'
import type { Frame } from '../../src/net/client.ts'
import { deck } from '../../maps/counterweight/plan.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { body, tools } from '../../src/sim/tuning.ts'
import { Button, Tool } from '../../src/sim/types.ts'
import { degrees, put, start } from '../sim/yard.ts'

const game = JSON.parse(readFileSync(new URL('../../game.json', import.meta.url), 'utf8'))
const defaults = Object.fromEntries(game.localSettings.map((s: { id: string; default: unknown }) => [s.id, s.default]))

/** A viewer over the plain course, 60 pictures a second. */
function flight({ world = start([-1, -1, -1]), rate = 60, settings = {}, level = world.space.level as Level, at = { x: 0, y: 5, z: 50, yaw: 0 } } = {}) {
  const preferences = readPreferences({ ...defaults, ...settings }), input = new DroneInput(preferences), drone = createDrone(level, input, at)
  const { view } = drone
  let now = 0
  function run(seconds = 1 / rate) {
    for (let i = 0; i < Math.max(1, Math.round(seconds * rate)); i++) {
      now += 1000 / rate
      drone.update({ dt: 1 / rate, runners: world.runners, space: world.space } as unknown as Frame, now, preferences)
    }
  }
  const key = (code: string, down: boolean) => input.press(now, code, down)
  return {
    world, drone, view, input, run, key, turn: (x: number, y: number) => input.turn(now, x, y),
    hold(code: string, seconds: number) { key(code, true); run(seconds); key(code, false) },
    tap(code: string) { key(code, true); key(code, false); run() },
    place: () => [view.x, view.y, view.z], get now() { return now },
  }
}
const apart = (a: number[], b: number[]) => Math.hypot(...a.map((n, i) => n - b[i]))

test('It starts and stops softly, and goes the same way at every frame rate', () => {
  const half: number[] = []
  const ends = [30, 60, 144, 240].map(rate => {
    const f = flight({ rate }), { z } = f.view
    f.key('KeyW', true); f.run(1 / 30)
    const first = Math.hypot(f.drone.velocity.x, f.drone.velocity.z)
    assert.ok(first > 0.5 && first < 4, `${first} m/s at once`)
    f.run(0.5 - 1 / 30)
    assert.ok(Math.abs(Math.hypot(f.drone.velocity.x, f.drone.velocity.y, f.drone.velocity.z) - 9) < 0.4)
    half.push(f.view.z)
    f.key('KeyW', false); f.run(0.1)
    assert.ok(f.drone.velocity.z < -1, 'glides on')
    f.run(0.9)
    assert.ok(Math.abs(f.drone.velocity.z) < 0.05 && f.view.z < z - 3)
    return f.place()
  })
  for (const z of half) assert.ok(Math.abs(z - half[0]) < 0.02, String(half))
  for (const end of ends) assert.ok(apart(end, ends[0]) < 0.02, String(ends))
})

test('Forward goes where one looks, to the side stays level, and jump and slide go straight up and down', () => {
  const f = flight()
  f.turn(-90 / 0.022 / defaults.sensitivity, 0); f.hold('KeyW', 1); f.run(1)
  assert.ok(f.view.x < -5 && Math.abs(f.view.z - 50) < 0.1, String(f.place()))
  const side = f.place()
  f.hold('KeyD', 1); f.run(1)
  assert.ok(Math.abs(f.view.y - side[1]) < 0.01 && f.view.z < side[2] - 5)
  const high = f.place()
  f.hold('Space', 0.5); f.run(1)
  assert.ok(f.view.y > high[1] + 3 && apart([f.view.x, 0, f.view.z], [high[0], 0, high[2]]) < 0.02)
  const top = f.view.y
  f.hold('ShiftLeft', 0.3); f.run(1)
  assert.ok(f.view.y < top - 2)
  const one = flight(), two = flight()
  one.hold('KeyD', 1); two.key('KeyD', true); two.hold('Space', 1)
  assert.ok(Math.abs(apart(one.place(), flight().place()) - apart(two.place(), flight().place())) < 0.1, 'two keys are not faster than one')
})

test('The wheel makes it faster and slower between two ends, and not while it goes along with somebody', () => {
  const f = flight()
  assert.equal(f.drone.speed, 9)
  f.tap('WheelUp'); assert.ok(f.drone.speed > 11)
  for (let i = 0; i < 30; i++) f.tap('WheelUp')
  assert.equal(f.drone.speed, 60)
  for (let i = 0; i < 60; i++) f.tap('WheelDown')
  assert.equal(f.drone.speed, 1.5)
  f.tap('Digit1'); f.tap('WheelUp')
  assert.equal(f.drone.speed, 1.5)
})

/** Inside a map there is a floor under everything, but for these places: over the cliff of Heliostat, as long as one cannot look under its yard, and in the shaft of Counterweight, whose decks move. */
const open: Record<string, (x: number, y: number, z: number) => boolean> = {
  heliostat: (_, y) => y > -2.01,
  counterweight: (x, y, z) => y > -7.01 && Math.abs(x) < 35.2 && Math.abs(z) < 14,
}
test('However wild the flight, on no map does it see one from behind its walls or from under the ground', async () => {
  for (const id of ['sluice', 'heliostat', 'counterweight']) {
    const { sim } = await import(`../../maps/${id}/sim.ts`) as { sim: MapSim }
    const world = start(Array(8).fill(-1), sim), { level, } = world.space, hit = createTrace()
    let seed = 5, met = 0
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
    for (const { at: [x, y, z] } of [...level.spawns, ...level.free ?? []]) {
      const f = flight({ world, level, at: { x, y: y + body.eye, z, yaw: 0 }, rate: 20 })
      for (let i = 0; i < 20; i++) f.key('WheelUp', true)
      for (let i = 0; i < 25; i++) {
        f.turn(random() * 20000, (random() - 0.5) * 8000)
        const code = ['KeyW', 'KeyW', 'KeyW', 'ShiftLeft', 'Space', 'KeyA'][Math.floor(random() * 6)]
        f.key(code, true)
        for (let n = 0; n < 12; n++) {
          const from = f.place()
          f.run()
          const [x, y, z] = f.place()
          world.space.sweep(hit, x, y, z, x, y, z, 0, 0, 0, Blocks.all)
          assert.ok(!hit.inside || hit.mover >= 0, `${id}: in ${hit.solid?.name} at ${f.place()}`)
          assert.ok(world.space.sweep(hit, x, y, z, x, -99, z, 0.14, 0.14, 0.14, Blocks.all).t < 1 || open[id]?.(x, y, z), `${id}: out at ${f.place()}`)
          if (apart(from, f.place()) < 2.5) met++
        }
        f.key(code, false)
      }
    }
    assert.ok(met > 200, `${id}: ${met} times at a wall`)
  }
})

test('It begins over the first place of a map, higher than a deck lifts the heads of those who stand there', async () => {
  const { sim } = await import('../../maps/counterweight/sim.ts'), world = start(Array(8).fill(-1), sim), { level } = world.space, { at: [x, y, z] } = level.spawns[0]
  const { view } = flight({ world, level, at: { x, y: y + body.eye, z, yaw: 0 } })
  assert.ok(view.y > y + deck.most + body.tall, String(view.y))
  // Under a roof it begins as high as there is room.
  const low = flight({ at: { x: -35, y: body.eye - 0.5, z: 5, yaw: 0 } })
  assert.ok(low.view.y < 1.3 && low.view.y > 1.1, String(low.view.y))
})

test('It slides along a wall without losing the way beside it, and passes what the machine moves', () => {
  const f = flight({ at: { x: 18, y: 1, z: 20, yaw: -Math.PI / 4 } })
  f.hold('KeyW', 2)
  assert.ok(f.view.x < 20 && f.view.x > 19.5 && f.view.z < 10, String(f.place()))
  const lift = flight({ at: { x: 0, y: -1.3, z: 54, yaw: 0 } })
  lift.world.step([])
  // The lift stands at 50 in the way, and its top is no floor to the camera.
  lift.hold('ShiftLeft', 1)
  lift.hold('KeyW', 1)
  assert.ok(lift.view.z < 48, String(lift.place()))
})

test('A click goes along with whoever is nearest the middle, then to the next and back, past the dead, and reaches everybody on a map for twelve', () => {
  const world = start(Array(12).fill(-1)), f = flight({ world })
  world.runners.forEach((_, i) => put(world, i, i * 2 - 12, 0, 20))
  f.run(); f.turn(-15 / 0.022 / defaults.sensitivity, 0); f.run()
  f.tap('Mouse0')
  assert.equal(f.drone.watching, 2)
  const seen = [2]
  world.runners[5].alive = false
  for (let i = 0; i < 11; i++) { f.tap('Mouse0'); seen.push(f.drone.watching) }
  assert.deepEqual(seen, [2, 3, 4, 6, 7, 8, 9, 10, 11, 0, 1, 2])
  f.tap('Mouse2'); f.tap('Mouse2'); f.tap('Mouse2')
  assert.equal(f.drone.watching, 11)
  f.tap('Digit6')
  assert.equal(f.drone.watching, 5, 'a number also picks somebody who is down')
  for (const r of world.runners) r.alive = false
  f.tap('Mouse0')
  assert.equal(f.drone.watching, 5)
})

test('Through the eyes it is the picture of that runner, also through the sight, and jump changes to behind and back', () => {
  const f = flight(), { world, drone, view } = f, r = put(world, 1, 5, 0, 40, { yaw: degrees(120), pitch: 30000 })
  f.tap('Digit2')
  assert.deepEqual(f.place(), [r.x, r.y + r.eye, r.z])
  assert.ok(Math.abs(view.yaw - r.yaw * ANGLE) < 1e-9 && Math.abs(view.pitch - r.pitch * ANGLE) < 1e-9)
  const frame = { runners: world.runners } as unknown as Frame
  assert.equal(drone.eyes(frame), 1)
  f.tap('Space'); f.run(0.5)
  assert.equal(drone.eyes(frame), -1)
  assert.equal(drone.watching, 1)
  const away = apart(f.place(), [r.x, r.y + r.eye, r.z])
  assert.ok(away > 2.5 && away < 3.6, String(away))
  f.tap('Space')
  assert.equal(drone.eyes(frame), 1)
  Object.assign(r, { tool: Tool.plumbline, held: Button.alt }); f.run(0.3)
  assert.ok(view.zoom > tools.plumbline.alt.zoom - 0.01)
  f.tap('Space'); f.run(0.3)
  assert.ok(view.zoom < 1.01, 'but not from behind')
  f.tap('Space')
  r.alive = false; f.run(1)
  assert.equal(drone.eyes(frame), -1, 'nobody looks through the eyes of the dead')
  assert.ok(apart(f.place(), [r.x, r.y + r.eye, r.z]) > 1)
})

test('Behind a runner no wall comes between, and the picture never jumps back out', () => {
  const f = flight(), r = put(f.world, 0, 19.3, 0, 0, { yaw: degrees(-90) })
  // Looks away from the wall behind them.
  r.yaw = degrees(90)
  f.tap('Digit1'); f.tap('Space'); f.run(1)
  assert.ok(f.view.x < 20, String(f.place()))
  const near = apart(f.place(), [r.x, r.y + r.eye, r.z])
  assert.ok(near < 1.2, String(near))
  r.x = 10
  f.run()
  const next = apart(f.place(), [r.x, r.y + r.eye, r.z])
  assert.ok(next < near + 0.4, `${near} to ${next}`)
  f.run(2)
  assert.ok(apart(f.place(), [r.x, r.y + r.eye, r.z]) > 2.8)
})

test('A newly pressed key lets go where the picture is, and one that is still held does not', () => {
  const f = flight(), r = put(f.world, 1, 5, 0, 40, { yaw: degrees(120), pitch: 30000, vx: 8 })
  f.key('KeyW', true); f.run(0.2)
  f.tap('Digit2'); f.run(0.3)
  assert.equal(f.drone.watching, 1, 'the key for flying was down before')
  f.key('KeyW', false); f.run(0.1)
  assert.equal(f.drone.watching, 1)
  f.key('KeyW', true); f.run()
  assert.equal(f.drone.watching, -1)
  assert.ok(apart(f.place(), [r.x, r.y + r.eye, r.z]) < 0.1)
  assert.ok(Math.abs(f.view.yaw - r.yaw * ANGLE) < 0.01 && Math.abs(f.view.pitch - r.pitch * ANGLE) < 0.01, 'and looks the same way')
})

test('What the mouse did while it went along with somebody does not turn the free camera', () => {
  const f = flight(), r = put(f.world, 1, 5, 0, 40, { yaw: degrees(120) })
  f.tap('Digit2'); f.turn(5000, 900); f.run(0.2); f.turn(5000, 900)
  f.key('KeyA', true); f.run()
  assert.ok(Math.abs(f.view.yaw - r.yaw * ANGLE) < 0.01, `${f.view.yaw} and not ${r.yaw * ANGLE}`)
})

test('Flying has the keys that the player has set, and a number or H that stands for something in the settings keeps to that', () => {
  const settings = { forward: 'KeyH', jump: 'Digit3', tool3: 'KeyO' }, f = flight({ settings })
  assert.ok(f.input.uses('KeyH') && f.input.uses('Digit4') && !f.input.uses('Digit9'))
  f.hold('KeyH', 0.5)
  assert.ok(f.view.z < 48 && !f.input.clean)
  const { y } = f.view
  f.hold('Digit3', 0.5)
  assert.ok(f.view.y > y + 2 && f.drone.watching === -1)
  f.tap('Digit2')
  assert.equal(f.drone.watching, 1)
  const plain = flight()
  plain.tap('KeyH'); assert.equal(plain.input.clean, true)
  plain.tap('KeyH'); assert.equal(plain.input.clean, false)
  plain.tap('Digit8'); assert.equal(plain.drone.watching, -1, 'there are three')
})
