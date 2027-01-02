import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LevelBuilder } from '../../src/map/build.ts'
import { body, move, ram, tools, vitals } from '../../src/sim/tuning.ts'
import { Button, Tool, type Runner } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { course, degrees, flat, pitchDegrees, plainRules, press, put, start } from './yard.ts'

const seen = (world: World, type: string, slot?: number) => world.events.filter(e => e.type === type && (slot === undefined || e.slot === slot))
const full = (tool: number) => ({ owned: 31, ammo: [0, 12, 140, 8, 6], tool, toolNext: tool })
const facing = (slot: number, buttons: number) => press({ buttons, yaw: degrees(slot * 180) })

/** Two runners eye to eye, `z` metres apart. */
function duel(distance: number, tool = 0): [World, Runner, Runner] {
  const world = start()
  return [world, put(world, 0, 0, 0, 0, full(tool)), put(world, 1, 0, 0, -distance, full(tool))]
}

test('two shots of the same step kill both, whoever has the lower number', () => {
  for (const extra of [0, 1]) {
    const [world, a, b] = duel(10)
    for (let i = 0; i < extra; i++) world.step([press(), press({ yaw: degrees(180) })])
    for (const r of [a, b]) Object.assign(r, { health: 10, shield: 0 })
    world.step([facing(0, Button.fire), facing(1, Button.fire)])
    assert.deepEqual([a.alive, b.alive], [false, false])
    assert.deepEqual(world.tally.map(t => t.kills), [1, 1])
  }
})

test('a Ram never returns a slug that leaves in the same step', () => {
  for (const shooter of [0, 1]) {
    const [world] = duel(2.4)
    Object.assign(world.runners[shooter], full(Tool.piledriver))
    world.step([0, 1].map(slot => facing(slot, slot === shooter ? Button.fire : Button.ram)))
    assert.ok(world.projectiles.every(p => p.owner === shooter), 'shooter ' + shooter)
  }
})

test('an item goes to the nearer runner, and an exact tie does not always favour the same one', () => {
  const contest = (first: number, second: number, wait: number) => {
    const world = start()
    for (let i = 0; i < wait; i++) world.step([])
    const [a, b] = [first, second].map((x, slot) => put(world, slot, x, 0, 0))
    world.step([])
    return [a, b].findIndex(r => r.owned & (1 << Tool.piledriver))
  }
  assert.equal(contest(10.5, 9.8, 0), 1)
  assert.equal(contest(10.5, 9.8, 1), 1)
  assert.deepEqual(new Set([0, 1].map(wait => contest(10.3, 9.7, wait))), new Set([0, 1]))
})

test('a wall stops the Ram', () => {
  const world = start()
  put(world, 0, 19.4, 0, 0)
  const b = put(world, 1, 21.5, 0, 0)
  let worked = 0
  world.rules.targets = [{ id: 1, x: 21.6, y: 1.2, z: 0, radius: 0.2 }]
  world.rules.rammed = () => { worked++ }
  world.launch(b, press(), 'slug', 0, 21.4, 1.6, 0, 0, 0, 0)
  world.step([])
  world.projectiles[0].age = 20
  world.step([press({ yaw: degrees(-90), buttons: Button.ram })])
  assert.equal(seen(world, 'ram', 0).length, 1)
  assert.equal(b.shield, vitals.shield)
  assert.equal(world.projectiles[0].owner, 1)
  assert.equal(worked, 0)
  // The same thing without a wall in between.
  world.step([press()])
  put(world, 0, 23.6, 0, 0, { ramWait: 0 })
  world.step([press({ yaw: degrees(90), buttons: Button.ram })])
  assert.ok(b.shield < vitals.shield)
  assert.equal(worked, 1)
})

test('the air burst answers during the recovery, right after the shot and with the last slug', () => {
  const burst = (after: number, ammo: number) => {
    const [world, a] = duel(40, Tool.piledriver)
    a.ammo[Tool.piledriver] = ammo
    for (let i = 0; i < 90; i++) {
      world.step([press({ buttons: i === 0 ? Button.fire : i === after ? Button.alt : 0 })])
      if (seen(world, 'explode').length) return i
    }
    return -1
  }
  assert.equal(burst(41, 8), 41)
  assert.equal(burst(41, 1), 41)
  const early = burst(4, 8)
  assert.equal(early, tools.piledriver.alt.arm - 1, 'as soon as it is armed')
})

test('the last slug leaves the Piledriver in hand, holding fire takes the Riveter', () => {
  const [world, a] = duel(60, Tool.piledriver)
  a.ammo[Tool.piledriver] = 1
  for (let i = 0; i < 60; i++) world.step([press({ buttons: i === 0 ? Button.fire : 0 })])
  assert.equal(a.tool, Tool.piledriver)
  for (let i = 0; i < 30; i++) world.step([press({ buttons: Button.fire })])
  assert.equal(a.tool, Tool.riveter)
})

test('a steep tether lifts from the ground at once', () => {
  const [world, a] = duel(30, Tool.arc)
  Object.assign(a, { x: 18, z: 0 })
  let top = 0
  for (let i = 0; i < 90; i++) { world.step([press({ buttons: Button.alt, yaw: degrees(-90), pitch: pitchDegrees(65) })]); top = Math.max(top, a.y) }
  assert.ok(top > 2.5, 'height ' + top)
})

test('the Arc takes a second fire that began during its draw and is still held, once', () => {
  const pull = (from: number, to: number) => {
    const [world, a] = duel(30, Tool.riveter)
    a.owned |= 1 << Tool.arc; a.ammo[Tool.arc] = tools.arc.ammo
    Object.assign(a, { x: 18, z: 0 })
    let on = 0
    const at: number[] = []
    for (let i = 0; i < 90; i++) {
      world.step([press({ tool: Tool.arc, buttons: i >= from && i < to ? Button.alt : 0, yaw: degrees(-90), pitch: pitchDegrees(65) })])
      for (const e of world.events) if (e.type === 'tether' && e.slot === 0 && e.on) { on++; at.push(i) }
    }
    return { on, first: at[0] }
  }
  // A first press on the Riveter would fire its second shot, so it begins with the draw.
  for (const from of [1, 2, 15, 29]) assert.deepEqual(pull(from, 90), { on: 1, first: tools.swap }, `pressed at step ${from}`)
  for (const from of [30, 31, 45]) assert.deepEqual(pull(from, 90), { on: 1, first: from }, `pressed at step ${from}`)
  assert.equal(pull(5, 20).on, 0, 'let go before the draw ends')
})

test('nobody lands under water', () => {
  const world = start()
  put(world, 0, 35, 0, -25)
  let landings = 0
  for (let i = 0; i < 240; i++) { world.step([press({ buttons: i % 60 < 30 ? Button.slide : Button.jump })]); landings += seen(world, 'land', 0).length }
  assert.equal(landings, 0)
})

test('a jump tapped just before the landing still counts, a tap long before does not', () => {
  const taps = (before: number) => {
    const world = start()
    const r = put(world, 0, 0, 1.2, 40, { jumped: true, airborne: 60, grounded: false })
    let landing = 0
    while (!r.grounded) { world.step([press()]); landing++ }
    put(world, 0, 0, 1.2, 40, { jumped: true, airborne: 60, grounded: false })
    let jumps = 0
    for (let i = 1; i < landing + 20; i++) { world.step([press({ buttons: i === landing - before ? Button.jump : 0 })]); jumps += seen(world, 'jump', 0).length }
    return { jumps, up: r.y > 0.3 }
  }
  for (const before of [2, 6, 11]) assert.deepEqual(taps(before), { jumps: 1, up: true }, before + ' steps')
  assert.deepEqual(taps(20), { jumps: 0, up: false })
})

test('the eye sinks in about a tenth of a second and rises a little slower, without a jump', () => {
  const world = start()
  const r = put(world, 0, 0, 0, 40)
  world.step([press()])
  assert.equal(r.eye, body.eye)
  for (const [buttons, end, most] of [[Button.slide, body.eyeLow, 14], [0, body.eye, 20]] as const) {
    let last = r.eye, settled = 0
    for (let i = 1; i <= 60; i++) {
      world.step([press({ buttons })])
      assert.ok(Math.abs(r.eye - last) < 0.14, 'step of ' + Math.abs(r.eye - last))
      last = r.eye
      if (!settled && Math.abs(r.eye - end) < 0.1) settled = i
    }
    assert.equal(r.eye, end)
    assert.ok(settled <= most, 'settled after ' + settled)
  }
})

test('ramps of any slope and direction are climbed without a stop', () => {
  for (let i = 0; i < 40; i++) {
    const rise = 1.1 + (i % 10) * 0.367, turn = i * 0.37
    const b = new LevelBuilder()
    b.box([-60, -1, -60], [60, 0, 60])
    const x = Math.sin(turn), z = Math.cos(turn)
    b.ramp([-x * 5, 0, -z * 5], [x * 5, rise, z * 5], 6, 0.5)
    b.spawn([0, 0, 30], 0)
    const world = start([-1], { ...course, level: b.finish(-20), rules: options => ({ ...plainRules(options), machine() {} }) })
    const r = put(world, 0, -x * 8, 0, -z * 8)
    let slowest = 99
    for (let s = 0; s < 220 && r.x * x + r.z * z < 4; s++) {
      world.step([press({ forward: 1, yaw: degrees(turn * 180 / Math.PI + 180) })])
      if (s > 40) slowest = Math.min(slowest, flat(r))
    }
    assert.ok(slowest > move.run * 0.78 && r.y > rise * 0.75, `rise ${rise.toFixed(2)}, turn ${turn.toFixed(2)}: ${slowest.toFixed(1)} m/s, height ${r.y.toFixed(2)}`)
  }
})

test('the Ram is the same for a runner on either side', () => {
  const [world, a, b] = duel(2)
  world.step([facing(0, Button.ram), facing(1, Button.ram)])
  assert.equal(a.shield, vitals.shield - ram.damage)
  assert.equal(b.shield, a.shield)
  assert.ok(Math.abs(a.vz + b.vz) < 0.02)
})

test('every fall tells once how hard it ended', () => {
  for (let height = 1; height <= 6; height += 0.37) {
    const world = start()
    put(world, 0, 0, height, 0, { grounded: false })
    const landings: number[] = []
    for (let i = 0; i < 150; i++) { world.step([]); for (const e of world.events) if (e.type === 'land') landings.push(e.speed) }
    const expected = Math.sqrt(2 * move.gravity * height)
    assert.equal(landings.length, 1, `${height} m`)
    assert.ok(Math.abs(landings[0] - expected) < 0.4, `${height} m: ${landings[0]} instead of ${expected}`)
  }
})
