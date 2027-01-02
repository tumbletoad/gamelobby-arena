// The camera of somebody who only watches: how it flies, where it may go, and whom it goes along with.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createDrone, DroneInput } from '../../src/client/drone.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import type { Level, MapSim } from '../../src/map/contract.ts'
import { Broadcaster } from '../../src/net/broadcast.ts'
import type { Frame } from '../../src/net/client.ts'
import { createViewer } from '../../src/net/viewer.ts'
import { deck } from '../../maps/counterweight/plan.ts'
import { great } from '../../maps/heliostat/layout.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, createTrace, SolidSet } from '../../src/sim/solids.ts'
import { body, TICK, tools } from '../../src/sim/tuning.ts'
import { Button, Tool, type Command } from '../../src/sim/types.ts'
import { match } from '../net/match.ts'
import type { World } from '../../src/sim/world.ts'
import { course, degrees, press, put, start } from '../sim/yard.ts'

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

/** The real borders. In Heliostat: the face of the west cliff, the south wall, the limit over the drop, the curve of the great mirror, and north of it only as far as one cannot see its back. */
const border: Record<string, (x: number, y: number, z: number) => boolean> = {
  sluice: (x, _, z) => Math.abs(x) < 46.6 && Math.abs(z) < 29,
  heliostat: (x, y, z) => x > -31.5 && x < 35 && z < 31 && y > -2.01 && y < 20 && (Math.hypot(x - great.x, z - great.z) < great.face || x > 20 && z > -26),
  counterweight: (x, y, z) => y > -7.01 && Math.abs(x) < 35.2 && Math.abs(z) < 14,
}
/** Within them there is a floor under everything, but for these places: over the drop of Heliostat and in the shaft of Counterweight, whose decks move. */
const open: Record<string, (x: number) => boolean> = { heliostat: x => x > 21.4, counterweight: () => true }
const maps = await Promise.all(['sluice', 'heliostat', 'counterweight'].map(async id => ({ id, sim: (await import(`../../maps/${id}/sim.ts`)).sim as MapSim })))

/** All places that the camera can get to on a grid of a quarter of a metre, as water would run from where runners begin. A gap that is narrower than that is for the wild flights below. */
function flood({ solids, limits = [], spawns, items, min, max }: Level, reach: (x: number, y: number, z: number, floor: boolean) => void) {
  const step = 0.25, low = [min[0], Math.min(...[...spawns, ...items].map(({ at }) => at[1])) - 2, min[2]], n = [max[0], 26, max[2]].map((v, i) => Math.floor((v - low[i]) / step) + 1)
  const row = n[0], sheet = row * n[2], full = new Uint8Array(sheet * n[1]), real = new Uint8Array(full.length), ground = new Uint8Array(sheet), seen = new Uint8Array(full.length)
  const fill = (out: Uint8Array, { planes, min, max }: Level['solids'][number], room: number) => {
    const [a, b] = [min, max].map((end, high) => end.map((v, i) => Math.max(0, Math.min(n[i] - 1, high ? Math.floor((v + room - low[i]) / step) : Math.ceil((v - room - low[i]) / step)))))
    for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) next: for (let x = a[0]; x <= b[0]; x++) {
      const px = low[0] + x * step, py = low[1] + y * step, pz = low[2] + z * step
      for (let i = 0; i < planes.length; i += 4) {
        const nx = planes[i], ny = planes[i + 1], nz = planes[i + 2]
        if (nx * px + ny * py + nz * pz > planes[i + 3] + room * (Math.abs(nx) + Math.abs(ny) + Math.abs(nz))) continue next
      }
      out[x + row * z + sheet * y] = 1
    }
  }
  for (const s of [...solids, ...limits]) fill(full, s, 0.15)
  for (const s of solids) if (s.blocks !== Blocks.runners) {
    fill(real, s, 0.15)
    // Also what lies deeper than the camera goes.
    if (s.min[1] < low[1]) for (let z = 0; z < n[2]; z++) for (let x = 0; x < row; x++) if (!ground[x + row * z]) ground[x + row * z] = +(low[0] + x * step > s.min[0] && low[0] + x * step < s.max[0] && low[2] + z * step > s.min[2] && low[2] + z * step < s.max[2])
  }
  const queue: number[] = spawns.map(({ at }) => { const [x, y, z] = at.map((v, i) => Math.round((v + (i === 1 ? body.eye : 0) - low[i]) / step)); return x + row * z + sheet * y })
  const floor = Uint8Array.from({ length: full.length }, () => 0)
  for (let i = 0; i < full.length; i++) floor[i] = +(real[i] || (i < sheet ? ground[i] : floor[i - sheet]))
  for (const i of queue) seen[i] = 1
  for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
    const x = i % row, z = Math.floor(i / row) % n[2], y = Math.floor(i / sheet)
    reach(low[0] + x * step, low[1] + y * step, low[2] + z * step, !!floor[i])
    const go = (free: boolean, to: number) => { if (free && !full[to] && !seen[to]) { seen[to] = 1; queue.push(to) } }
    go(x > 0, i - 1); go(x < row - 1, i + 1); go(z > 0, i - row); go(z < n[2] - 1, i + row); go(y > 0, i - sheet); go(y < n[1] - 1, i + sheet)
  }
}
test('No way leads the camera out of a map, and without its limits Heliostat would have some', () => {
  for (const { id, sim: { level } } of maps) {
    let places = 0
    flood(level, (x, y, z, floor) => {
      places++
      if (!border[id](x, y, z) || !floor && !open[id]?.(x)) assert.fail(`${id}: out at ${[x, y, z]}`)
    })
    assert.ok(places > 1e6, `${id}: ${places}`)
  }
  let out = 0
  const [, { sim: { level } }] = maps
  flood({ ...level, limits: [] }, (x, y, z) => { if (!border.heliostat(x, y, z)) out++ })
  assert.ok(out > 1e5, String(out))
})

test('The way around the great mirror of Heliostat is shut, by hand and for whoever goes along with somebody who falls there', () => {
  const [, { sim }] = maps, world = start([-1], sim), { level } = world.space, [x, y, z] = level.spawns[0].at
  const way = (level: Level) => {
    const f = flight({ world, level, at: { x, y: y + body.eye, z, yaw: 0 } })
    f.turn(0, -0.4 * 180 / Math.PI / 0.022 / defaults.sensitivity)
    const go = (code: string, there: () => boolean) => { f.key(code, true); for (let i = 0; i < 600 && !there(); i++) f.run(); f.key(code, false); f.run(0.8) }
    go('Space', () => f.view.y > 18.5); go('KeyD', () => f.view.x > 27); go('KeyW', () => f.view.z < -33.2)
    go('ShiftLeft', () => f.view.y < 16.5); go('KeyA', () => f.view.x < -35.5); go('KeyS', () => f.view.z > -12)
    return f
  }
  const before = way({ ...level, limits: [] })
  assert.ok(before.view.x < -35.5 && before.view.z > -13, `the way out was there: ${before.place()}`)
  assert.ok(border.heliostat(...way(level).place() as [number, number, number]), String(way(level).place()))
  const f = flight({ world, level, at: { x, y: y + body.eye, z, yaw: 0 } })
  put(world, 0, 30, -1, -30)
  f.tap('Digit1'); f.hold('KeyW', 0.05)
  assert.equal(f.drone.watching, -1)
  assert.ok(border.heliostat(...f.place() as [number, number, number]) && apart(f.place(), [30, 0.6, -30]) < 5, `as near as it gets inside: ${f.place()}`)
})

test('However wild the flight, on no map does it see one from behind its walls or from under the ground', () => {
  for (const { id, sim } of maps) {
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
          assert.ok(world.space.sweep(hit, x, y, z, x, -99, z, 0.14, 0.14, 0.14, Blocks.all).t < 1 || open[id]?.(x), `${id}: nothing under ${f.place()}`)
          assert.ok(border[id](x, y, z), `${id}: out at ${f.place()}`)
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

test('Nothing brings it into a solid, or it would come out on the other side', () => {
  // A sweep takes a way of less than a millionth of a metre into a surface for one along it.
  const f = flight({ rate: 20 }), face = 17 - 0.15
  for (let i = 0; i < 20; i++) f.key('WheelUp', true)
  f.run()
  Object.assign(f.view, { x: face - 3e-7, y: 3, z: -37 }); f.drone.velocity.x = 1.4e-5
  f.run(); f.hold('KeyD', 1)
  assert.ok(f.view.x < face, `through the thin wall to ${f.view.x}`)
  // On a stair the eyes are higher than the head for a moment, here in a roof.
  const low = flight(), r = put(low.world, 0, -35, -0.6, 5)
  low.tap('Digit1')
  low.drone.event({ type: 'step', slot: 0, rise: -0.6 } as never); low.run()
  assert.ok(low.view.y > 1.3)
  low.hold('KeyA', 0.05); low.hold('Space', 1)
  assert.equal(low.drone.watching, -1)
  assert.ok(low.view.y < 1.2 && Math.abs(low.view.x - r.x) < 2, `through the roof to ${low.place()}`)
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

/** What a viewer sees who goes along with a runner over the wire, and how high the eyes of that runner really were at each step. */
function along({ at, yaw, rate, behind, hand }: { at: [number, number, number]; yaw: number; rate: number; behind?: boolean; hand(step: number): Partial<Command> }) {
  const world = start(), r = put(world, 0, ...at), host = new Broadcaster(), viewer = createViewer({ map: course, match: match(2) })
  const preferences = readPreferences(defaults), input = new DroneInput(preferences), drone = createDrone(course.level, input, { x: 0, y: 3, z: 0, yaw: 0 })
  const truth: number[] = [], seen: { y: number; tick: number }[] = []
  input.press(0, 'Digit1', true)
  for (let t = 1, n = 0, asked = false; t <= 1.5 * TICK; t++) {
    world.step([press({ yaw: degrees(yaw), ...hand(t) }), null])
    truth[t] = r.y + r.eye
    const bytes = host.step(world)
    if (bytes) viewer.receive(bytes, t * 1000 / TICK)
    for (; n * TICK / rate <= t; n++) {
      const now = n * 1000 / rate, frame = viewer.frame(now, undefined as never)
      if (!frame) continue
      for (const e of frame.events) drone.event(e)
      const { y } = drone.update(frame, now, preferences)
      if (behind && !asked) { asked = true; input.press(now, 'Space', true) } else seen.push({ y, tick: frame.tick })
    }
  }
  return { seen, truth }
}

test('On a stair the picture of whoever goes along only rises or only sinks, and softly, at every frame rate', () => {
  for (const rate of [60, 120, 144]) for (const behind of [false, true]) for (const [z, yaw, way] of [[5, 180, 1], [16, 0, -1]]) {
    const { seen } = along({ at: [42, way < 0 ? 1.08 : 0, z], yaw, rate, behind, hand: () => ({ forward: 1 }) })
    const steps = seen.slice(1).map(({ y }, i) => (y - seen[i].y) * way), what = `${rate} ${behind ? 'behind' : 'eyes'} ${way}`
    assert.ok((seen.at(-1)!.y - seen[0].y) * way > 1, what)
    assert.ok(Math.min(...steps) > -0.002, `${what}: back by ${Math.min(...steps)}`)
    // A stair of 18 cm would otherwise come in one picture.
    assert.ok(Math.max(...steps) < 0.09, `${what}: at once ${Math.max(...steps)}`)
  }
})

test('Through a slide and a jump the picture is where the eyes of that runner were', () => {
  const hand = (t: number) => ({ forward: 1, buttons: t > 40 && t < 90 ? Button.slide : t > 125 && t < 130 ? Button.jump : 0 })
  for (const rate of [60, 144]) {
    const { seen, truth } = along({ at: [0, 0, 50], yaw: 0, rate, hand })
    const heights = seen.map(({ y, tick }) => {
      const a = Math.max(2, Math.floor(tick / 2) * 2), b = Math.min(truth.length - 1, a + 2), right = truth[a] + (truth[b] - truth[a]) * (tick - a) / 2
      assert.ok(Math.abs(y - right) < 0.003, `${y} and not ${right} at ${tick}`)
      return y
    })
    assert.ok(Math.min(...heights) < body.eyeLow + 0.01 && Math.max(...heights) > body.eye + 0.2, `${Math.min(...heights)} to ${Math.max(...heights)}`)
  }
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

test('From behind, a low roof and a look at the sky do not push the picture into the body', () => {
  const f = flight(), r = put(f.world, 0, -35, 0, 2, { eye: body.eyeLow, low: true })
  const far = () => apart(f.place(), [r.x, r.y + r.eye, r.z])
  f.tap('Digit1'); f.tap('Space'); f.run(1)
  assert.ok(far() > 3 && f.view.y < 1.3 - 0.1, `${far()} at ${f.place()}`)
  Object.assign(r, { x: 5, z: 40, eye: body.eye, low: false, pitch: degrees(60) }); f.run(1)
  assert.ok(far() > 2 && f.view.y > 0.1, `${far()} at ${f.place()}`)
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

test('Any key for flying that goes down after the choice lets go, however short, whatever else is held and at every frame rate', () => {
  for (const rate of [20, 60, 144]) for (const behind of [false, true]) {
    const going = () => { const f = flight({ rate }); put(f.world, 1, 5, 0, 40); return f }, along = (f: ReturnType<typeof flight>, pick = 'Digit2') => { f.tap(pick); if (behind) f.tap('Space'); f.run(0.1); assert.ok(f.drone.watching >= 0) }
    const over = going()
    over.key('KeyW', true); over.run(0.2); along(over); over.key('KeyD', true); over.key('KeyW', false); over.run()
    assert.equal(over.drone.watching, -1, 'another key while the first is still down')
    const against = going()
    against.key('KeyW', true); against.run(0.2); along(against, 'Mouse0'); against.key('KeyS', true); against.run()
    assert.equal(against.drone.watching, -1, 'the opposite key')
    const short = going()
    along(short); short.tap('KeyA')
    assert.equal(short.drone.watching, -1, 'down and up within one picture')
    const both = going()
    both.key('KeyW', true); both.tap('Digit2')
    assert.equal(both.drone.watching, 1, 'the key came before the choice, in the same picture')
  }
})

test('What is pressed after the moment of a late picture counts in the next one, all of it and in its order', () => {
  for (const rate of [20, 60, 144]) for (const settings of [{}, { fire: 'KeyF', right: 'KeyL' }]) {
    const f = flight({ rate, settings }), [click, right] = 'fire' in settings ? ['KeyF', 'KeyL'] : ['Mouse0', 'KeyD']
    put(f.world, 1, 5, 0, 40); put(f.world, 2, -5, 0, 40)
    // The picture after this one begins at a moment that is over already when these come.
    const late = (...codes: string[]) => { for (const [i, code] of codes.entries()) f.input.press(f.now + 1000 / rate + 1 + i, code, true); f.run() }
    f.tap('Digit2'); f.run(0.1)
    late(click, right)
    assert.equal(f.drone.watching, 1, 'nothing of it yet')
    f.run()
    assert.equal(f.drone.watching, -1, 'the key for flying came last')
    f.key(click, false); f.key(right, false); f.tap('Digit2'); f.run(0.1)
    late(right, click); f.run()
    assert.equal(f.drone.watching, 2, 'the click came last')
  }
})

test('Several keys do the same in one picture as in two, each after the one before', () => {
  const ways: [name: string, keys: string[], end: (string | number)[]][] = [
    ['the next one after the one picked', ['Digit2', 'Mouse0'], [2, 9]],
    ['the wheel changes nothing along with somebody', ['Digit2', 'WheelUp', 'KeyD'], [-1, 9]],
    ['and something after that', ['Digit2', 'KeyD', 'WheelUp'], [-1, 11.25]],
    ['up in flight, and then through the eyes', ['Space', 'Digit2'], ['eyes', 9]],
    ['behind, and the next one from behind', ['Digit2', 'Space', 'Mouse0'], ['behind', 9]],
    ['off and along again', ['Digit2', 'KeyD', 'Digit3'], ['eyes', 9]],
  ]
  for (const [name, keys, end] of ways) for (const rate of [5, 20, 60, 144]) {
    const f = flight({ rate })
    put(f.world, 1, 5, 0, 40, { yaw: degrees(90) }); put(f.world, 2, -5, 0, 40, { yaw: degrees(200) })
    for (const [i, code] of keys.entries()) { f.input.press(101 + i * 25, code, true); f.input.press(108 + i * 25, code, false) }
    f.run(0.4)
    const { watching } = f.drone, seen = f.drone.eyes({ runners: f.world.runners } as unknown as Frame) >= 0
    assert.deepEqual([typeof end[0] === 'number' ? watching : watching >= 0 && (seen ? 'eyes' : 'behind'), f.drone.speed], end, `${name}, ${rate} pictures`)
  }
})

test('Whoever lets go right after a click flies on from the one they clicked to, and the mouse turns them from there', () => {
  const ends = [5, 20, 60, 144].map(rate => {
    const f = flight({ rate }), r = put(f.world, 2, -5, 0, 40, { yaw: degrees(200) })
    put(f.world, 1, 5, 0, 40)
    f.input.press(20, 'Digit2', true); f.input.press(101, 'Mouse0', true); f.input.turn(110, 900, 0); f.input.press(126, 'KeyD', true); f.input.press(127, 'KeyD', false); f.input.turn(140, 300, 0)
    f.run(0.4)
    assert.equal(f.drone.watching, -1)
    assert.ok(apart(f.place(), [r.x, r.y + r.eye, r.z]) < 0.6, `${f.place()} at ${rate}`)
    return (f.view.yaw - r.yaw * ANGLE) * 180 / Math.PI
  })
  for (const end of ends) assert.ok(Math.abs(end + 300 * 0.022 * defaults.sensitivity) < 0.05, String(ends))
})

test('A turn of the mouse that comes before older keys keeps none of them back from the others', () => {
  const f = flight({ rate: 60 })
  put(f.world, 1, 5, 0, 40); put(f.world, 2, -5, 0, 40)
  f.tap('Digit2'); f.run(0.1)
  const { now } = f
  f.input.turn(now + 20, 5, 0); f.input.press(now + 13, 'Mouse0', true); f.input.press(now + 16, 'KeyD', true)
  f.run()
  assert.equal(f.drone.watching, 1, 'all of them wait for the turn')
  f.run()
  assert.equal(f.drone.watching, -1, 'the click and then the key')
})

test('A key counts for as long as it was down, and keys at the same moment keep their order', () => {
  for (const settings of [{}, { fire: 'KeyF' }]) {
    const click = 'fire' in settings ? 'KeyF' : 'Mouse0', far = [10, 20, 60, 144].map(rate => {
      const f = flight({ rate, settings })
      put(f.world, 1, 0, 0, 23); put(f.world, 2, 3, 0, 23)
      for (let i = 0; i < 12; i++) f.input.press(5, 'WheelUp', true)
      f.input.press(101, 'KeyD', true); f.input.press(149, 'KeyD', false)
      f.run(0.4)
      const { x } = f.view
      f.input.press(501, click, true); f.run(0.4)
      assert.equal(f.drone.watching, 2, `${rate} pictures`)
      return x
    })
    for (const x of far) assert.ok(x > 2.4 && Math.abs(x - far[0]) < 0.02, String(far))
  }
  for (const apart of [0, 1]) {
    const f = flight({ rate: 10 })
    put(f.world, 1, 5, 0, 40, { yaw: degrees(90) }); const r = put(f.world, 2, -5, 0, 40, { yaw: degrees(200) })
    f.input.press(10, 'Digit2', true); f.input.press(80, 'Mouse0', true); f.input.press(80 + apart, 'KeyD', true); f.input.turn(80 + 2 * apart, 300, 0)
    f.run()
    assert.ok(Math.abs(f.view.yaw - r.yaw * ANGLE + 300 * 0.022 * defaults.sensitivity * Math.PI / 180) < 0.001, `${f.view.yaw} from ${r.yaw * ANGLE}`)
  }
})

test('Whatever the hand does ends at the same place at every frame rate', () => {
  const codes = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'Digit1', 'Digit2', 'Digit3', 'Mouse0', 'Mouse2', 'WheelUp', 'WheelDown']
  for (let seed = 1; seed <= 40; seed++) {
    const ends = [12, 20, 60, 144].map(rate => {
      const random = createRandom(seed), f = flight({ rate })
      put(f.world, 0, 12, 0, 20, { yaw: degrees(60) }); put(f.world, 1, 5, 0, 40, { yaw: degrees(90) }); put(f.world, 2, -5, 0, 40, { yaw: degrees(200) })
      const hand: [number, () => void][] = []
      for (let at = 20; at < 1900; at += random() * 60) {
        const now = at, code = codes[Math.floor(random() * codes.length)], up = at + random() * 120, dx = (random() - 0.5) * 60
        hand.push([now, () => f.input.press(now, code, true)], [up, () => f.input.press(up, code, false)], [now, () => f.input.turn(now, dx, dx / 3)])
      }
      hand.sort((a, b) => a[0] - b[0])
      for (const [, does] of hand) does()
      f.run(3)
      return { watching: f.drone.watching, speed: f.drone.speed, at: f.place(), yaw: f.view.yaw }
    })
    for (const end of ends) {
      assert.deepEqual([end.watching, end.speed], [ends[3].watching, ends[3].speed], `hand ${seed}`)
      assert.ok(apart(end.at, ends[3].at) < 0.15 && Math.abs(Math.sin((end.yaw - ends[3].yaw) / 2)) < 0.001, `hand ${seed}: ${JSON.stringify(ends)}`)
    }
  }
})

test('Without a picture no key picks anybody or empties the screen', () => {
  const f = flight()
  put(f.world, 1, 5, 0, 40)
  f.input.blind = true
  f.tap('Digit2'); f.tap('KeyH'); f.tap('WheelUp')
  f.input.blind = false
  f.run()
  assert.deepEqual([f.drone.watching, f.input.clean, f.drone.speed], [-1, false, 9])
})

test('When the mouse goes, nothing that was pressed just before picks a runner or changes the speed', () => {
  const f = flight(), { speed } = f.drone
  put(f.world, 1, 5, 0, 40)
  f.key('Digit2', true); f.key('WheelUp', true); f.key('KeyD', true); f.input.release(); f.run()
  assert.deepEqual([f.drone.watching, f.drone.speed, f.view.x], [-1, speed, 0])
})

test('To leave a runner never takes more than some looks around, also where no way leads back into the map', () => {
  const [, { sim }, { sim: counterweight }] = maps
  for (const [what, map, at, steps, hand] of [
    ['far down beside Heliostat', sim, [24.5, 0.004, -16.2], 228, (i: number) => ({ forward: 1, yaw: degrees(i < 145 ? 0 : 120), buttons: i === 46 ? Button.jump : 0 })],
    ['in the middle of Counterweight', counterweight, [8, 0.004, 0], 1, () => ({})],
  ] as const) {
    const world = start(map.teams ? [0, 1] : [-1, -1], map), f = flight({ world, level: world.space.level, at: { x: at[0], y: 3, z: at[2], yaw: 0 } })
    put(world, 0, ...at as [number, number, number])
    for (let i = 0; i < steps; i++) world.step([press(hand(i)), null])
    f.tap('Digit1')
    const sweep = SolidSet.prototype.sweep
    let looks = 0
    SolidSet.prototype.sweep = function (this: SolidSet, ...all: Parameters<typeof sweep>) { looks++; return sweep.apply(this, all) }
    try { f.key('KeyD', true); f.run() } finally { SolidSet.prototype.sweep = sweep }
    assert.equal(f.drone.watching, -1)
    assert.ok(looks > 100 && looks < 9000, `${what}: ${looks}`)
  }
})

test('Whoever goes along with a runner over the edge of Heliostat flies on inside the map, from every step of the fall', () => {
  const [, { sim }] = maps
  for (const behind of [false, true]) for (const leave of [60, 130, 170, 210, 250, 290]) {
    const world = start([-1, -1], sim), { level } = world.space, f = flight({ world, level, at: { x: 0, y: 3, z: 0, yaw: 0 }, rate: 120 })
    put(world, 0, 26.8, 0.01, -16.2, { yaw: degrees(180) })
    f.tap('Digit1')
    if (behind) f.tap('Space')
    let out = false
    for (let i = 0; i < leave; i++) {
      world.step([press({ forward: -1, yaw: degrees(180), buttons: i >= 40 ? Button.jump : 0 }), null])
      f.run()
      out ||= !border.heliostat(...f.place() as [number, number, number])
    }
    const last = f.place()
    f.key('KeyD', true); f.run()
    assert.equal(f.drone.watching, -1)
    assert.ok(border.heliostat(...f.place() as [number, number, number]), `out at ${f.place()} after ${leave} steps`)
    if (!out) assert.ok(apart(f.place(), last) < 0.5, `${f.place()} and not ${last}`)
    f.key('KeyD', false)
    const from = f.place()
    for (const code of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space']) f.hold(code, 0.5)
    assert.ok(apart(f.place(), from) > 1, `stays at ${from}`)
    assert.ok(border.heliostat(...f.place() as [number, number, number]), String(f.place()))
  }
})

test('Whoever is picked in the air, after a fall or in a new life is left where the picture is, on a deck and over a vent', () => {
  const [{ sim: sluice }, { sim: heliostat }, { sim: counterweight }] = maps, jump = (i: number) => i < 4 ? { buttons: Button.jump } : {}
  const ways: [string, MapSim, { at?: [number, number, number]; hand?: typeof jump; kill?: number; pick(world: World, step: number): boolean }][] = [
    ['a jump on a deck', counterweight, { hand: jump, pick: (_, step) => step === 40 }],
    ['a fall on a deck that went on', counterweight, { hand: jump, kill: 54, pick: (_, step) => step === 140 }],
    ['a ride on the draught', heliostat, { at: [10.5, 0, 12.6], pick: ({ runners: [r] }) => r.y > 7 }],
    ['a new life', sluice, { kill: 60, pick: ({ runners: [r] }, step) => step > 61 && r.alive }],
  ]
  for (const [what, sim, { at, hand, kill, pick }] of ways) for (const rate of [20, 60, 144]) for (const behind of [false, true]) {
    const world = start(sim.teams ? [0, 1] : [-1, -1], sim), [r, rival] = world.runners, f = flight({ world, level: world.space.level, rate, at: { x: -r.x, y: 3, z: -r.z, yaw: 0 } })
    const until = (step: number) => { for (; f.now * 0.12 <= step;) f.run() }
    if (behind) { f.tap('Digit1'); f.tap('Space'); f.hold('KeyD', 0.1); until(0) }
    for (let i = 0; i < 120; i++) world.step([null, null])
    if (at) put(world, 0, ...at)
    const first = f.now * 0.12
    let step = 0
    for (; !pick(world, step) && step < 900; step++) {
      world.step([press(hand?.(step)), null])
      if (step === kill) world.kill(r, rival, 'riveter')
      until(first + step)
    }
    assert.ok(step < 900 && !r.grounded, `${what}: nobody in the air`)
    f.tap('Digit1')
    const last = f.place(), far = apart(last, [r.x, r.y + r.eye, r.z])
    f.key('KeyD', true); f.run()
    assert.equal(f.drone.watching, -1)
    assert.ok(far < 6 && apart(f.place(), last) < 0.3, `${what} at ${rate}${behind ? ' from behind' : ''}: from ${last} to ${f.place()}`)
  }
})

/** What the page of a viewer shows of a round, over the real messages. `draws` says in which steps it is in sight. Keys `pick` and `leave` come with the first picture from that step on, or `leave` with the picture of that number. */
function shown(id: string, { rate, behind, hears = 0, draws = () => true, pick, leave, leaveAt = -1, steps, play }: {
  rate: number; behind: boolean; hears?: number; draws?(step: number): boolean; pick: number; leave?: number; leaveAt?: number; steps: number; play(world: World, step: number): Partial<Command>
}) {
  const { sim } = maps.find(m => m.id === id)!, viewer = createViewer({ map: sim, match: match(2, id) }), world = start(viewer.slots.map(s => s.team), sim), host = new Broadcaster()
  const preferences = readPreferences(defaults), input = new DroneInput(preferences), [spawn] = sim.level.spawns, drone = createDrone(sim.level, input, { x: spawn.at[0], y: spawn.at[1] + body.eye, z: spawn.at[2], yaw: 0 })
  const pictures: { at: number[]; alive: boolean; watching: number }[] = []
  for (let t = 1, n = 0, picked = false, turned = !behind, left = false; t <= steps; t++) {
    world.step([press(play(world, t)), null])
    const bytes = host.step(world)
    if (bytes && t >= hears) viewer.receive(bytes, t * 1000 / TICK)
    for (; n * TICK / rate <= t; n++) {
      const now = n * 1000 / rate, frame = draws(t) ? viewer.frame(now, undefined as never) : undefined
      if (!frame) continue
      const tap = (code: string) => { input.press(now, code, true); return () => input.press(now, code, false) }
      let up = () => {}
      if (!picked && t >= pick) { picked = true; up = tap('Digit1') }
      else if (picked && !turned) { turned = true; up = tap('Space') }
      else if (picked && !left && (leaveAt >= 0 ? pictures.length === leaveAt : t >= leave!)) { left = true; up = tap('KeyD') }
      for (const e of frame.events) drone.event(e)
      const { x, y, z } = drone.update(frame, now, preferences)
      up()
      pictures.push({ at: [x, y, z], alive: frame.runners[0].alive, watching: drone.watching })
    }
  }
  const gone = pictures.findIndex((p, i) => i > 0 && p.watching < 0 && pictures[i - 1].watching === 0)
  return { pictures, gone, jump: gone > 0 ? apart(pictures[gone].at, pictures[gone - 1].at) : NaN }
}

test('Whoever comes late or back to a ride on the draught of Heliostat is left where the picture is', () => {
  for (const rate of [20, 60, 144]) for (const behind of [false, true]) for (const [what, how] of Object.entries({ late: { hears: 360 }, back: { draws: (t: number) => t < 200 || t >= 360 }, always: {} })) {
    const { jump } = shown('heliostat', { rate, behind, ...how, pick: 420, leave: 540, steps: 560, play(world, t) { if (t === 240) put(world, 0, 10.5, 0, 12.6); return {} } })
    assert.ok(jump < 0.4, `${what} at ${rate}${behind ? ' from behind' : ''}: ${jump} m`)
  }
})

test('Around a new life one is left where the last picture was, in whatever picture the key comes', () => {
  for (const rate of [20, 60]) for (const behind of [false, true]) {
    const round = { rate, behind, pick: 30, steps: 420, play(world: World, t: number) { if (t === 20) put(world, 0, 38.4, 0, 18.1); if (t === 90) world.kill(world.runners[0], null, 'fall'); return {} } }
    const { pictures } = shown('sluice', { ...round, leave: 1e6 }), first = pictures.findIndex((p, i) => p.alive && !pictures[i - 1]?.alive && i > 40 * rate / 60)
    assert.ok(first > 0 && apart(pictures[first].at, pictures[first - 1].at) > 10, 'another place')
    for (let more = -2; more <= 2; more++) {
      const { jump } = shown('sluice', { ...round, leaveAt: first + more })
      assert.ok(jump < 0.4, `${more} pictures after it at ${rate}${behind ? ' from behind' : ''}: ${jump} m`)
    }
  }
})

test('Whoever missed a whole life sees the one who fell in the next like somebody who just came', () => {
  for (const behind of [false, true]) {
    const round = { rate: 60, behind, pick: 1010, leave: 1100, steps: 1120, play(world: World, t: number) {
      if (t === 100 || t === 961) world.kill(world.runners[0], null, 'fall')
      if (t === 500) world.restart(0)
      return t > 600 ? { forward: -1 } : {}
    } }
    const back = shown('counterweight', { ...round, draws: t => t < 200 || t > 1000 }), fresh = shown('counterweight', { ...round, draws: t => t > 1000 }), old = back.pictures.length - fresh.pictures.length
    assert.ok(old > 50 && fresh.gone > 0 && !fresh.pictures[fresh.gone - 1].alive)
    fresh.pictures.forEach(({ at, watching }, i) => { if (watching === 0 || i >= fresh.gone) assert.ok(apart(at, back.pictures[i + old].at) < 0.01, `picture ${i}: ${back.pictures[i + old].at} and not ${at}`) })
  }
})

test('Somebody who falls on a deck of Counterweight is never seen from inside the iron, wherever the deck goes', () => {
  const [, , { sim }] = maps, hit = createTrace()
  for (const fast of [144, 60]) for (const behind of [false, true]) {
    const world = start([0, 0, 1, 1], sim), { space } = world, f = flight({ world, level: space.level, rate: fast })
    f.tap('Digit1')
    if (behind) f.tap('Space')
    let least = Infinity, most = -Infinity
    for (let i = 0, n = 0; i < 2400; i++) {
      world.step([null, null, null, null])
      if (i === 600) world.kill(world.runners[0], world.runners[2], 'riveter')
      for (; n * 120 / fast <= i; n++) {
        f.run()
        const [x, y, z] = f.place()
        space.sweep(hit, x, y, z, x, y, z, 0.1, 0.1, 0.1, Blocks.all)
        assert.ok(!hit.inside, `in ${hit.solid?.name} at step ${i}, ${f.place()}`)
        if (i > 600 && !world.runners[0].alive) { least = Math.min(least, y); most = Math.max(most, y) }
      }
    }
    assert.ok(most - least > 2, `the deck moved, and the picture only from ${least} to ${most}`)
  }
})

test('What comes down on somebody who fell lifts the picture over itself and lets it down again', () => {
  const f = flight({ rate: 120 }), { world } = f, { space } = world, hit = createTrace(), r = put(world, 0, 0, 0, 50)
  Object.assign(world.rules.state, { lift: 3 }); world.step([])
  f.tap('Digit1'); world.kill(r, null, 'machine'); r.respawnLeft = 1e6; f.run(2)
  const was = f.view.y
  let most = 0
  for (let i = -200; i <= 200; i++) {
    Object.assign(world.rules.state, { lift: 0.5 + Math.abs(i) / 80 })
    world.step([]); f.run()
    const [x, y, z] = f.place()
    assert.ok(!space.sweep(hit, x, y, z, x, y, z, 0.1, 0.1, 0.1, Blocks.all).inside, `in ${hit.solid?.name} with the lift at ${world.rules.state.lift}`)
    most = Math.max(most, y)
    // It lies under the picture and not around it.
    if (i === -120) assert.ok(y > world.rules.state.lift + 1, `${y} with the lift at ${world.rules.state.lift}`)
  }
  assert.ok(most > was + 0.3 && Math.abs(f.view.y - was) < 0.3, `${most}, then ${f.view.y} and before ${was}`)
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
  plain.tap('KeyH')
  plain.input.configure(readPreferences({ ...defaults, tool3: 'KeyH' })); assert.equal(plain.input.clean, true, 'a tool does nothing here, so H still works')
  plain.key('KeyH', true); plain.key('KeyH', true); plain.key('KeyH', true)
  plain.input.configure(readPreferences({ ...defaults, forward: 'KeyH' })); assert.equal(plain.input.clean, false, 'no key would bring the screen back')
  plain.run(); assert.equal(plain.input.clean, false, 'not by a press from before either')
})
