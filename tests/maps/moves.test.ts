// The movement where the maps are tight: under pipes, on the edges of blocks.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import game from '../../game.json' with { type: 'json' }
import { simFor } from '../../src/map/modes.ts'
import { maps } from '../../src/maps.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { body, energy, move, slide } from '../../src/sim/tuning.ts'
import { Button, type Runner } from '../../src/sim/types.ts'
import { World } from '../../src/sim/world.ts'
import { degrees, flat, pitchDegrees, press, put } from '../sim/yard.ts'

const trace = createTrace()
/** A runner on a shipped map that plays without clocks, and nobody else. */
function on(id: string, x: number, y: number, z: number) {
  const world = new World(simFor(maps.get(id)!.sim, 'deathmatch'), { teams: [-1, -1], settings: {}, random: createRandom(1), countdown: 0 })
  world.step([])
  put(world, 1, 0, -500, 0).alive = false
  return { world, r: put(world, 0, x, y, z) }
}
const inside = (w: World, r: Runner) => w.space.ray(trace, r.x, r.y + r.eye, r.z, r.x, r.y + r.eye + 1e-4, r.z).inside
/** How far the floor or the ceiling reaches into the body, as high as its picture and its hit area are. */
const room = (w: World, r: Runner) => { const h = (r.eye + body.crown) / 2; return !w.space.sweep(trace, r.x, r.y + h, r.z, r.x, r.y + h, r.z, body.half - 0.01, h - 0.01, body.half - 0.01, Blocks.runners).inside }

test('a slide under a pipe takes the eye along, so nothing leaves from inside the pipe', () => {
  for (const use of [Button.fire, Button.ram, Button.charge]) {
    const { world, r } = on('sluice', -20, 0.004, 15), other = put(world, 1, -26, 0, 15)
    let slid = -1, used = false, high = 2
    for (let i = 0; i < 260; i++) {
      if (slid < 0 && r.x < -23.54) slid = i
      if (r.x < -23.9 && r.x > -24.7) high = Math.min(high, r.eye)
      const now = slid >= 0 && i === slid + 5
      world.step([press({ yaw: degrees(90), forward: 1, buttons: (slid >= 0 ? Button.slide : 0) | (now ? use : 0), view: world.tick }), press()])
      assert.ok(!inside(world, r), `the eye is in a solid at ${[r.x, r.y + r.eye, r.z]}`)
      assert.ok(room(world, r), `the body is in a solid at ${[r.x, r.y, r.z]} with the eye at ${r.eye}`)
      if (now) {
        used = true
        const sees = world.space.sees(r.x, r.y + r.eye, r.z, other.x, other.y + 1.2, other.z), hit = world.events.some(e => e.type === 'hit')
        assert.ok(!hit || sees, 'a hit on somebody who is out of sight')
      }
    }
    assert.ok(used && high < 1.2, `the slide went under the pipe, with the eye at ${high}`)
  }
})

test('whoever lets go of low under a pipe stays low until there is room', () => {
  const { world, r } = on('sluice', -23.58, 0.004, 15)
  for (let i = 0; i < 70; i++) world.step([press({ yaw: degrees(90), buttons: Button.slide })])
  let under = 0, out = 0
  for (let i = 0; i < 240; i++) {
    world.step([press({ yaw: degrees(90), forward: 1 })])
    const over = world.space.ray(trace, r.x, r.y + 0.5, r.z, r.x, r.y + body.tall, r.z).t < 1
    if (over) { under++; assert.ok(flat(r) <= slide.crawl + 0.01, `${flat(r)} m/s under the pipe`) } else if (under && r.eye === body.eye) out++
  }
  assert.ok(under > 20, 'it went under the pipe')
  assert.ok(out > 20, 'it stands again behind the pipe')
})

/** Over the front edge of the Dish block on Heliostat, with these presses of Jump. The steps of the jumps, and every speed. */
function block(z: number, presses: number[]) {
  const { world, r } = on('heliostat', -12, 0.02, z), jumps: number[] = [], speeds: number[] = []
  for (let i = 0; i < 200; i++) {
    world.step([press({ forward: 1, buttons: presses.includes(i) ? Button.jump : 0 })])
    if (world.events.some(e => e.type === 'jump')) jumps.push(i)
    speeds.push(flat(r))
  }
  return { jumps, speeds }
}

test('at an edge a landing keeps no jump waiting, and a press just before it is kept', () => {
  // It lands in step 129.
  for (const again of [116, 126, 129, 130, 134, 141]) assert.deepEqual(block(-15.3, [30, again]).jumps, [30, Math.max(129, again)], `pressed again at ${again}`)
})

test('a landing on a block gives no speed', () => {
  const { jumps, speeds } = block(-14.4, [30, 126])
  assert.equal(jumps.length, 2)
  assert.ok(Math.max(...speeds.slice(30)) <= move.run + 0.01, `${Math.max(...speeds.slice(30))} m/s`)
})

test('going low around a landing leaves it one landing, and a kept press still jumps', () => {
  for (const id of ['sluice', 'counterweight']) for (let low = 112; low < 134; low++) {
    const start = id === 'sluice' ? [-20, 0.004, 15] as const : [-30.2, 0.004, 7] as const, yaw = id === 'sluice' ? 270 : 0
    const { world, r } = on(id, start[0], start[1], start[2]), lands: number[] = [], jumps: number[] = []
    for (let i = 0, last = 0; i < 200; i++) {
      const touched = lands.length > 0 && jumps.length < 2
      world.step([press({ yaw: degrees(yaw), forward: 1, buttons: (i === 2 || i === 119 ? Button.jump : 0) | (i >= low ? Button.slide : 0) })])
      for (const e of world.events) if (e.type === 'jump') jumps.push(i); else if (e.type === 'land') lands.push(i)
      if (touched && jumps.length < 2) assert.ok(r.y <= last, `${id}, low from ${low}: the feet leave the floor in step ${i}`)
      last = r.y
    }
    assert.equal(lands.length, 1, `${id}, low from ${low}: landings ${lands}`)
    // The press waits for the floor. Who goes low much earlier lands too late for it.
    if (low >= 118) { assert.equal(jumps.length, 2, `${id}, low from ${low}`); assert.ok(jumps[1] - lands[0] <= 1 && jumps[1] >= lands[0], `${id}, low from ${low}: lands in step ${lands[0]}, jumps in ${jumps[1]}`) }
  }
})

for (const { id } of game.maps) test(`random play on ${id}: no early takeoff, no eye in a solid, no run under a low ceiling, no speed from a landing`, () => {
  const random = createRandom(959), world = new World(simFor(maps.get(id)!.sim, 'deathmatch'), { teams: Array(8).fill(-1), settings: {}, random: createRandom(3), countdown: 0 })
  const commands = world.runners.map(() => press()), count = { jumps: 0, grace: 0, early: 0, inside: 0, tight: 0, upright: 0, landings: 0, faster: 0 }, blocked = world.runners.map(() => false), last = world.runners.map(() => -99)
  for (let i = 0; i < 18000; i++) {
    for (const c of commands) {
      if (random() < 0.05) Object.assign(c, { forward: random() < 0.75 ? 1 : 0, right: Math.floor(random() * 3) - 1, buttons: (random() < 0.4 ? Button.slide : 0) | (random() < 0.5 ? Button.jump : 0) | (random() < 0.1 ? Button.ram : 0) })
      c.yaw = degrees(c.yaw / 2912.7 + (random() - 0.5) * 16); c.pitch = pitchDegrees((random() - 0.5) * 120); c.seq = i; c.view = world.tick
    }
    const from = world.runners.map(({ x, y, z }) => ({ x, y, z })), stood = world.runners.map(r => r.grounded), speed = world.runners.map(flat)
    world.step(commands)
    for (const e of world.events) {
      if (e.type === 'jump') { count.jumps++; if (!stood[e.slot]) count.grace++ }
      if (e.type === 'jump' || e.type === 'kick') { if (i - last[e.slot] < energy.again) count.early++; last[e.slot] = i }
      if (e.type === 'spawn') last[e.slot] = -99
    }
    for (const r of world.runners) {
      if (!r.alive) continue
      if (inside(world, r)) count.inside++
      if (!room(world, r)) count.tight++
      // A slope may turn a fall ahead, also its foot.
      const level = ({ x, y, z }: { x: number; y: number; z: number }) => world.space.sweep(trace, x, y + 0.5, z, x, y + 0.4, z, body.half, 0.5, body.half, Blocks.runners).ny > 0.999
      if (r.grounded && !stood[r.slot] && !r.low && level(r) && level(from[r.slot]) && !world.events.some(e => e.slot === r.slot && e.type === 'ram')) {
        count.landings++
        // A step of steering can add a little.
        if (flat(r) > Math.max(speed[r.slot], move.run) + 0.15) count.faster++
      }
      // Coming up where there is no room for it, for longer than the step that finds out. A wall that the body only touches is no roof.
      const up = (tall: number) => world.space.sweep(trace, r.x, r.y + tall / 2, r.z, r.x, r.y + tall / 2, r.z, body.half - 0.01, tall / 2, body.half - 0.01, Blocks.runners).inside
      const still = r.grounded && !r.low && r.eye < body.eye && up(body.tall)
      if (still && blocked[r.slot] && up(r.eye + body.crown + 0.05)) count.upright++
      blocked[r.slot] = still
    }
  }
  console.log(id, JSON.stringify(count))
  assert.ok(count.jumps > 200 && count.grace > 3 && count.landings > 100)
  assert.deepEqual(count, { ...count, early: 0, inside: 0, tight: 0, upright: 0, faster: 0 })
})
