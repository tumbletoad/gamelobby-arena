import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Button, Tool, type Runner } from '../../src/sim/types.ts'
import { fits } from '../../src/sim/move.ts'
import { Space } from '../../src/sim/space.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { createRandom } from '../../src/sim/random.ts'
import { body, energy, kick, leap, move, rise, slide, stance, swim } from '../../src/sim/tuning.ts'
import { sim as counterweight } from '../../maps/counterweight/sim.ts'
import { sim as sluice } from '../../maps/sluice/sim.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { Point } from '../../src/map/contract.ts'
import { World } from '../../src/sim/world.ts'
import { course, degrees, flat, pitchDegrees, plainRules, press, put, start } from './yard.ts'

const near = (actual: number, expected: number, slack: number, what: string) =>
  assert.ok(Math.abs(actual - expected) <= slack, `${what}: ${actual.toFixed(3)}, expected ${expected} ± ${slack}`)

test('running begins with a little weight, reaches full speed within a quarter second and stops quickly', () => {
  const world = start(), r = put(world, 0, 0, 0, 0), after = (steps: number, forward = 1) => { for (let i = 0; i < steps; i++) world.step([press({ forward })]); return flat(r) }
  near(after(6) / move.run, 0.36, 0.08, 'share of the speed after 0.05 s')
  assert.ok(after(24) > move.run * 0.95, 'speed after 0.25 s: ' + flat(r))
  near(after(60), move.run, 0.01, 'top speed')
  const z = r.z
  assert.equal(after(60, 0), 0)
  assert.ok(z - r.z < 1, 'stopping distance ' + (z - r.z))
})

test('a jump is as high and as long as its two numbers say', () => {
  const world = start(), r = put(world, 0, 0, 0, 10)
  let top = 0, steps = 0
  for (let i = 0; i < 180; i++) { world.step([press({ buttons: i < 12 ? Button.jump : 0 })]); top = Math.max(top, r.y); if (!r.grounded) steps++ }
  near(top, leap.height, 0.04, 'height'); near(steps / 120, leap.seconds, 0.03, 'seconds')
})

/** A box to jump on, `high` metres high and up to z = 0. Runners begin in front of it. */
const block = (high: number) => {
  const b = new LevelBuilder()
  b.box([-20, -1, -20], [20, 0, 20])
  b.box([-3, 0, -6], [3, high, 0])
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([0, 0, 9], 0)
  return start([-1], { id: 'crate', teams: 0, level: b.finish(-30), rules: plainRules })
}

test('one press is one jump, also for a button that stays down on a crate, and a second press beside it is no kick', () => {
  for (const high of [0.8, 1.1, 1.5]) {
    const w = block(high), r = put(w, 0, 0, 0, 3)
    let jumps = 0
    for (let i = 0; i < 300; i++) { w.step([press({ forward: i < 90 ? 1 : 0, buttons: i >= 15 ? Button.jump : 0 })]); jumps += w.events.filter(e => e.type === 'jump').length }
    assert.equal(jumps, 1); near(r.y, high, 0.01, 'stands on the crate')
    for (let second = 20; second < 60; second += 4) {
      const v = block(high), q = put(v, 0, 0, 0, 3)
      for (let i = 0; i < 75; i++) {
        v.step([press({ forward: 1, buttons: i >= 15 && i < 18 || i >= second && i < second + 3 ? Button.jump : 0 })])
        assert.ok(!v.events.some(e => e.type === 'kick'), `a kick off a crate of ${high} m, second press after ${second} steps`)
      }
      assert.ok(q.y > high - 0.01)
    }
  }
})

test('a press shortly before a landing jumps at once, also after a jump, and an early one does not', () => {
  /** Falls onto the floor and presses `early` steps before the first one that finds it. Returns how many steps later it jumps. */
  const fall = (early: number, landing = Infinity, jumped = false): number => {
    const world = start(), r = put(world, 0, 0, 3, 0, { airborne: 60, jumped })
    for (let i = 1; i < 400; i++) {
      world.step([press({ buttons: i === landing - early ? Button.jump : 0 })])
      if (landing === Infinity && r.grounded) return i
      if (i >= landing && world.events.some(e => e.type === 'jump')) return i - landing
    }
    return -1
  }
  const landing = fall(0)
  assert.deepEqual([move.buffer + 1, move.buffer, 11, 1].map(early => fall(early, landing)), [-1, 0, 0, 0])
  assert.deepEqual([move.buffer + 1, move.buffer, 5, 1].map(early => fall(early, landing, true)), [-1, 0, 0, 0], 'after a jump')
})

/** A runner beside a wall on the right, with a floor and nothing else. Each step gets its keys. Tells of every takeoff how high and how far from the wall the flight came. */
const along = (build: (b: LevelBuilder) => void, at: object, seconds: number, keys: (r: Runner, i: number, kicks: number) => object) => {
  const b = new LevelBuilder()
  b.box([-60, -1, -300], [60, 0, 60]); build(b)
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2])); b.spawn([40, 0, 40], 0)
  const world = start([-1], { id: 'wall', teams: 0, level: b.finish(-30), rules: plainRules }), r = put(world, 0, 1.55, 0, 0, at)
  const tops: number[] = [], ticks: number[] = []
  let quick = 0, kicks = 0, far = 0
  for (let i = 0; i < seconds * 120; i++) {
    world.step([press(keys(r, i, kicks))])
    for (const e of world.events) { if (e.type === 'jump') tops.push(0); if (e.type === 'kick') kicks++; if (e.type === 'jump' || e.type === 'kick') ticks.push(i) }
    if (tops.length) tops[tops.length - 1] = Math.max(tops.at(-1)!, r.y)
    quick = Math.max(quick, flat(r)); far = Math.max(far, 1.6 - r.x)
  }
  return { r, tops, ticks, quick, kicks, far }
}
/** Presses Jump as often as a finger can. */
const taps = (i: number) => i % 8 < 4 ? Button.jump : 0
const wall = (b: LevelBuilder) => { b.box([2, 0, -300], [3, 30, 40]) }

test('a jump costs half of what is left of the energy, and gets its height from what there was', () => {
  const world = start(), r = put(world, 0, 0, 0, 10), tops: number[] = [], left: number[] = []
  for (let n = 0; n < 4; n++) {
    let top = 0
    world.step([press({ buttons: Button.jump })]); left.push(r.energy)
    while (!r.grounded) { world.step([press()]); top = Math.max(top, r.y) }
    tops.push(top)
    // The next one comes before anything has come back.
    r.energy = left[n]
  }
  assert.deepEqual(left, [120, 60, 30, 15])
  for (const [n, part] of [1, 0.6, 0.4, 0.3].entries()) near(tops[n], leap.height * part, 0.04, `height of jump ${n + 1}`)
  Object.assign(r, { energy: 0, spent: 0 })
  world.step([press({ buttons: Button.jump })])
  let top = 0
  while (!r.grounded) { world.step([press()]); top = Math.max(top, r.y) }
  near(top, leap.height * 0.2, 0.03, 'height without energy')
})

test('the energy rests for half a second after a jump and is full again 1.5 to 2.5 seconds after it, the less there was the later', () => {
  const world = start(), r = put(world, 0, 0, 0, 10), seen: number[] = []
  for (let i = 0; i <= 240; i++) { world.step([press({ buttons: i === 0 ? Button.jump : 0 })]); seen.push(r.energy) }
  assert.deepEqual([0, 60, 61, 120, 179, 180, 240].map(i => seen[i]), [120, 120, 121, 180, 239, 240, 240])
  for (const [energy, full] of [[240, 180], [120, 240], [60, 270], [0, 300]] as const) {
    Object.assign(r, { energy, spent: 0 })
    let steps = 0
    world.step([press({ buttons: Button.jump })])
    while (r.energy < 240) { world.step([press()]); steps++ }
    assert.equal(steps, full, `from ${energy}`)
  }
  world.kill(r, null, 'fall')
  while (!r.alive) world.step([press()])
  assert.deepEqual([r.energy, r.spent], [240, 0], 'a new life begins rested')
})

test('two takeoffs are a quarter second apart, a press just before that waits, and a refused one costs nothing', () => {
  /** Jumps under a ceiling that sends one back at once, and presses again after so many steps. When the second jump came. */
  const again = (after: number) => {
    const b = new LevelBuilder()
    b.box([-20, -1, -20], [20, 0, 20]); b.box([-20, 1.9, -20], [20, 3, 20])
    b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2])); b.spawn([0, 0, 9], 0)
    const world = start([-1], { id: 'low', teams: 0, level: b.finish(-30), rules: plainRules }), r = put(world, 0, 0, 0, 0)
    for (let i = 0; i < 90; i++) {
      world.step([press({ buttons: i === 0 || i === after ? Button.jump : 0 })])
      if (i && world.events.some(e => e.type === 'jump')) return i
    }
    assert.ok(r.grounded && r.energy >= 120 + 89 - 60, 'the press that came to nothing cost nothing')
    return -1
  }
  assert.deepEqual([14, 16, 25, 29, 30, 31, 50].map(again), [-1, 30, 30, 30, 30, 31, 50])
  // Over an edge, and beside a wall right after the jump.
  const { ticks } = along(wall, {}, 1, (_, i) => ({ buttons: i === 0 || i === 20 ? Button.jump : 0 }))
  assert.deepEqual(ticks, [0, 30], 'a kick that was pressed a little early')
  assert.deepEqual(along(wall, {}, 0.8, (_, i) => ({ buttons: i === 0 || i === 10 ? Button.jump : 0 })).ticks, [0], 'one that was pressed much too early')
})

test('jumping and kicking along one wall loses height each time and gives no speed', () => {
  for (const [way, keys] of [
    ['ahead', () => ({})], ['a little into it', () => ({ yaw: degrees(-12) })], ['half into it', () => ({ yaw: degrees(-45) })], ['with the strafe key as well', () => ({ right: 1 })],
    ['with the strafe key alone', () => ({ yaw: degrees(2), forward: 0, right: 1 })],
  ] as [string, () => object][]) {
    const { tops, quick, far, ticks } = along(wall, { vz: -move.run }, 8, (_, i) => ({ forward: 1, buttons: taps(i), ...keys() }))
    assert.ok(tops.length > 6 && tops[0] < 2.45, `${way}: first ${tops[0]} m`)
    assert.ok(Math.max(...tops.slice(4)) < 1.2 && Math.max(...tops.slice(8)) < 0.85, `${way}: ${tops.map(t => t.toFixed(2))}`)
    assert.ok(quick < move.run + 0.05, `${way}: ${quick} m/s`)
    assert.ok(far > 1.5, `${way}: ${far} m from the wall`)
    assert.ok(ticks.every((t, i) => !i || t - ticks[i - 1] >= 30), `${way}: takeoffs at ${ticks}`)
  }
  // Jumps off the floor only, leaning on the wall. The keys alone gave up to 13 m/s here.
  for (const more of [{ forward: 1, yaw: degrees(-45) }, { forward: 1, right: 1 }, { right: 1, yaw: degrees(2) }]) {
    const { quick } = along(wall, { vz: -move.run }, 8, r => ({ ...more, buttons: r.grounded && !(r.held & Button.jump) ? Button.jump : 0 }))
    assert.ok(quick < move.run + 0.05, `leaning with ${JSON.stringify(more)}: ${quick} m/s`)
  }
})

test('nobody climbs in a corner, round a pillar or by going low', () => {
  const corner = (b: LevelBuilder) => { b.box([2, 0, -20], [3, 30, 20]); b.box([-20, 0, -3], [3, 30, -2]) }, pillar = (b: LevelBuilder) => { b.box([2, 0, -0.6], [3.2, 30, 0.6]) }
  for (const [name, build, keys] of [
    ['corner, from wall to wall', corner, (_, __, kicks) => ({ yaw: kicks % 2 ? 0 : degrees(-90) })], ['corner, straight into it', corner, () => ({ yaw: degrees(-45) })],
    ['pillar', pillar, r => ({ yaw: degrees(Math.atan2(r.x - 2.6, r.z) * 180 / Math.PI + 20) })],
  ] as [string, (b: LevelBuilder) => void, (r: Runner, i: number, kicks: number) => object][]) for (const low of [0, Button.slide]) {
    const { tops, kicks } = along(build, { z: 0 }, 8, (r, i, kicks) => ({ forward: 1, buttons: taps(i) | (r.grounded ? 0 : low), ...keys(r, i, kicks) }))
    assert.ok(kicks > 3, `${name}: ${kicks} kicks`)
    // The first flight has the most of everything: a jump and three kicks.
    assert.ok(tops[0] < (low ? 3.5 : 3) && Math.max(...tops.slice(3)) < tops[0] * 0.6, `${name}, ${low ? 'low' : 'tall'}: ${tops.map(t => t.toFixed(2))}`)
  }
})

test('a kick pushes clearly away from the wall, and steering back to it begins softly', () => {
  const { r, far, kicks } = along(wall, { vz: -move.run }, 0.75, (_, i) => ({ forward: 1, yaw: degrees(-60), buttons: i === 0 || i === 30 ? Button.jump : 0 }))
  assert.equal(kicks, 1)
  assert.ok(far > 2 && r.x < 0, `${far} m from the wall, now at ${r.x}`)
  const away = (yaw: number) => { const w = start(), q = put(w, 0, 19.5, 3, 0, { airborne: 60 }); w.step([press({ buttons: Button.jump })]); const vx = q.vx; for (let i = 0; i < 30; i++) w.step([press({ forward: 1, yaw: degrees(yaw) })]); return q.vx / vx }
  assert.ok(away(-90) > 0.9, `back to the wall: ${away(-90)} of the push is left after a quarter second`)
  assert.ok(away(90) >= 1, 'away from it')
})

test('a jump can be steered, a quarter less in its first half second than later', () => {
  const turn = (spent: number) => { const world = start(), r = put(world, 0, 0, 4, 40, { vz: -move.run, airborne: 60, jumped: true, spent }); for (let i = 0; i < 60; i++) world.step([press({ forward: 1, yaw: degrees(45) })]); return -r.x }
  near(turn(60) / turn(0), 0.78, 0.05, 'metres to the side')
})

test('a well timed jump keeps nearly all of its speed, a landing without one falls back to a run', () => {
  const hop = (tap: boolean) => {
    const world = start(), r = put(world, 0, 10, 0, 40, { vz: -11 })
    for (let i = 0; i < 200; i++) world.step([press({ forward: 1, buttons: i < 4 || tap && !r.grounded && r.vy < 0 && r.y < 0.3 && !(r.held & Button.jump) ? Button.jump : 0 })])
    return flat(r)
  }
  assert.ok(hop(true) > 10, 'timed ' + hop(true))
  near(hop(false), move.run, 0.05, 'not timed')
})

test('the landing of a jump costs a fifth of what is above a run, and a step off an edge costs nothing', () => {
  for (const [jumped, left] of [[true, 1 - move.landing], [false, 1]] as const) {
    const world = start(), r = put(world, 0, 10, 0.3, 40, { vz: -11, airborne: 60, jumped }), before = 11 - move.run
    // A jump in the same step keeps the floor from braking.
    let landed = false
    for (let i = 0; i < 60 && !landed; i++) { world.step([press({ forward: 1, buttons: r.y < 0.1 ? Button.jump : 0 })]); landed = world.events.some(e => e.type === 'land') }
    assert.ok(landed && !r.grounded, 'it landed and jumped')
    near(flat(r) - move.run, before * left, 0.05, jumped ? 'a jump' : 'an edge')
  }
})

test('a kick after a step off an edge costs the same at the landing as a kick after a jump', () => {
  const lands = (jumped: boolean) => {
    const world = pool(2), r = put(world, 0, -1.55, 6, -10, { vz: -12, airborne: 60, jumped })
    world.step([press({ buttons: Button.jump })])
    assert.ok(world.events.some(e => e.type === 'kick') && flat(r) > 11, 'kicks at speed')
    Object.assign(r, { x: 5, y: 3.3, z: 15, vy: -1 })
    for (let i = 0; i < 120 && !r.grounded; i++) world.step([press({ forward: 1 })])
    assert.ok(r.grounded); return flat(r)
  }
  near(lands(false), lands(true), 0.001, 'speed after the landing')
})

test('turning with a strafe key gains speed, standing still in the air does not', () => {
  const world = start()
  const r = put(world, 0, 10, 0, 50)
  for (let i = 0; i < 60; i++) world.step([press({ forward: 1 })])
  let yaw = 0, way = 1
  for (let i = 0; i < 360; i++) {
    yaw += way
    world.step([press({ yaw: degrees(yaw), right: -way, buttons: (r.grounded || r.vy < 0 && r.y < 0.3) && !(r.held & Button.jump) ? Button.jump : 0 })])
    if (world.events.some(e => e.type === 'jump')) way = -way
  }
  assert.ok(flat(r) > 8.7 && flat(r) <= move.hardLimit, 'strafed speed ' + flat(r))
})

test('holding forward bends an air path towards the view without losing speed', () => {
  const world = start()
  const r = put(world, 0, 0, 3, 0, { vz: -12, vy: 6 })
  for (let i = 0; i < 60; i++) world.step([press({ yaw: degrees(i * 0.75), forward: 1 })])
  assert.ok(r.vx < -5, 'turned left, vx ' + r.vx)
  assert.ok(flat(r) > 11.5, 'speed kept ' + flat(r))
})

test('a slide carries further than running into a stop and fits under a low roof', () => {
  const world = start()
  const r = put(world, 0, -35, 0, 13)
  for (let i = 0; i < 36; i++) world.step([press({ forward: 1 })])
  for (let i = 0; i < 280; i++) world.step([press({ forward: 1, buttons: Button.slide })])
  assert.ok(r.z < 0, 'passed under the roof, z ' + r.z)
  assert.ok(flat(r) > 3.4, 'still quick ' + flat(r))
})

test('height makes a slide faster, and stairs give as much as a slope', () => {
  const down = (stairs: boolean) => {
    const b = new LevelBuilder()
    b.box([-20, -1, -60], [20, 0, 20])
    b.box([-4, 0, 0], [4, 4, 12])
    if (stairs) for (let i = 1; i < 23; i++) b.box([-4, 0, -i * 0.35], [4, 4 - i * 4 / 23, (1 - i) * 0.35]); else b.ramp([0, 0, -8], [0, 4, 0], 8, 0.5)
    b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
    b.spawn([0, 4, 9], 0)
    const w = start([-1], { id: 'way down', teams: 0, level: b.finish(-30), rules: plainRules }), r = put(w, 0, 0, 4, 8)
    let top = 0
    for (let i = 0; i < 320; i++) { w.step([press({ forward: 1, buttons: r.z < 1 ? Button.slide : 0 })]); top = Math.max(top, flat(r)) }
    return top
  }
  const world = start(), r = put(world, 0, 0, 0, 40)
  let level = 0
  for (let i = 0; i < 200; i++) { world.step([press({ forward: 1, buttons: i > 40 ? Button.slide : 0 })]); level = Math.max(level, flat(r)) }
  near(level, move.run + slide.push, 0.1, 'on the flat')
  near(down(true), 12.5, 0.5, 'down stairs'); near(down(false), 12.5, 0.5, 'down a slope')
})

test('a slide on the flat ends within 15 m from a run or from the push, and speed from elsewhere carries it further', () => {
  for (const [speed, least, most] of [[move.run, 11, 15], [slide.pushLimit, 11, 15], [13, 17, 21], [17, 24, 30]] as const) {
    const world = start(), r = put(world, 0, 10, 0, 55, { vz: -speed })
    for (let i = 0; i < 5 || r.sliding; i++) world.step([press({ forward: 1, buttons: Button.slide })])
    assert.ok(55 - r.z > least && 55 - r.z < most, `${55 - r.z} m from ${speed} m/s`)
  }
})

test('a fall lands once, also when the Arc lifts the feet in the same step', () => {
  const fall = (tether: boolean) => {
    const world = start(), lands: number[] = []
    const r = put(world, 0, 10, 0.02, 40, { vx: 4, vy: -11, grounded: false, airborne: 60, low: true, eye: body.eyeLow, tool: Tool.arc, tether, tetherX: 20, tetherY: 7, tetherZ: 29, held: Button.slide | (tether ? Button.alt : 0) })
    r.owned |= 1 << Tool.arc; r.toolNext = Tool.arc; r.ammo[Tool.arc] = 50
    for (let i = 0; i < 4; i++) { world.step([press({ buttons: Button.slide | (tether ? Button.alt : 0) })]); for (const e of world.events) if (e.type === 'land') lands.push(e.speed) }
    return { lands: lands.length, tether: r.tether }
  }
  assert.deepEqual(fall(false), { lands: 1, tether: false })
  assert.deepEqual(fall(true), { lands: 1, tether: true })
})

test('a second slide right after the first gets no push', () => {
  const world = start(), r = put(world, 0, 0, 0, 50), pushes: number[] = []
  let was = 0
  for (let i = 0; i < 600; i++) {
    world.step([press({ forward: 1, buttons: i > 40 && i % 70 < 35 ? Button.slide : 0 })])
    if (flat(r) > was + 1) pushes.push(i)
    was = flat(r)
  }
  assert.ok(pushes.length >= 2 && pushes.every((at, i) => !i || at - pushes[i - 1] >= slide.rest), 'pushes at ' + pushes)
})

test('low in the air draws the feet up by half a metre and leaves the view where it was', () => {
  const tall = start(), low = start(), a = put(tall, 0, 0, 0, 40), b = put(low, 0, 0, 0, 40)
  let feet = 0
  for (let i = 0; i < 95; i++) {
    tall.step([press({ buttons: i < 6 ? Button.jump : 0 })]); low.step([press({ buttons: (i < 6 ? Button.jump : 0) | (i > 20 && i < 70 ? Button.slide : 0) })])
    near(b.y + b.eye, a.y + a.eye, 0.005, 'eyes in step ' + i)
    feet = Math.max(feet, b.y - a.y)
  }
  near(feet, stance.tuck, 0.005, 'the feet come higher')
})

/** Jumps at a crate with so much energy and goes low for a while. Whether one stands on it in the end, and never left it again. */
const climbs = (high: number, left: number, low: number, until: number, speed = 0) => {
  const w = block(high), r = put(w, 0, 0, 0, speed ? 2.4 : 0.8, { vz: -speed, energy: left })
  let on = false
  for (let i = 0; i < 200; i++) {
    w.step([press({ forward: on ? 0 : 1, buttons: (i >= 2 && i < 10 ? Button.jump : 0) | (i - 2 >= low && i - 2 < until ? Button.slide : 0) })])
    const stands = r.grounded && Math.abs(r.y - high) < 0.03
    if (on && !stands) return false
    on ||= stands
  }
  return on
}

test('low on the way takes a crate that is half a metre higher, with any energy, early and late', () => {
  for (const speed of [0, move.run]) for (const [left, jump] of [[240, 2.2], [120, 1.5], [60, 1.1]]) {
    assert.ok(climbs(jump, left, 999, 999, speed) && !climbs(jump + 0.2, left, 999, 999, speed), `a jump alone takes ${jump} m with ${left}`)
    // With the jump, soon after it and near its top. Let go as soon as the crate is reached, or later.
    for (const low of left > 200 ? [0, 10, 30, 50] : left > 100 ? [0, 10, 30, 40] : [0, 10, 25, 35]) for (const until of [95, 200]) assert.ok(climbs(jump + 0.45, left, low, until, speed), `${jump + 0.45} m with ${left}, low from step ${low} to ${until}, ${speed} m/s`)
  }
})

test('a jump out of a crouch lifts the feet as high as one with the legs drawn up, and no less when it lets go', () => {
  const top = (low: number, until: number) => { const w = start(), r = put(w, 0, 0, 0, 40); let top = 0; for (let i = 0; i < 160; i++) { w.step([press({ buttons: (i >= 40 && i < 46 ? Button.jump : 0) | (i >= low && i < until ? Button.slide : 0) })]); top = Math.max(top, r.y) } return top }
  const jump = top(999, 999)
  for (const low of [0, 35, 40, 60]) near(top(low, 999), jump + stance.tuck, 0.03, 'low from step ' + low)
  near(top(0, 46), jump, 0.03, 'let go with the jump')
})

test('whoever let go of low beside or above a crate is not thrown off it', () => {
  // Wherever somebody gets up by going low for a moment, they stay up. Letting go too early is no worse than a jump alone.
  for (const high of [1.8, 2.2]) for (let until = 4; until < 110; until += 3) assert.ok(climbs(high, 240, 0, until) && climbs(high, 240, 20, until), `${high} m, low until step ${until}`)
  let up = 0
  for (let until = 20; until < 110; until++) {
    const w = block(2.6), r = put(w, 0, 0, 0, 0.8)
    let on = false
    for (let i = 0; i < 200; i++) { w.step([press({ forward: on ? 0 : 1, buttons: (i < 6 ? Button.jump : 0) | (i >= 20 && i < until ? Button.slide : 0) })]); if (r.grounded && r.y > 2.5) on = true; else assert.ok(!on, `fell off again, low until step ${until}`) }
    if (on) up++
  }
  assert.ok(up > 40, up + ' times up')
})

test('whoever stood up a moment ago can still draw the legs up in a jump', () => {
  const world = start(), r = put(world, 0, 0, 0, 40)
  let low = 0
  for (let i = 0; i < 80; i++) { world.step([press({ buttons: i < 3 || i > 34 ? Button.slide : i >= 30 ? Button.jump : 0 })]); if (i === 36) low = Number(r.low) }
  assert.equal(low, 1)
})

test('low cannot be tapped faster than twice a second', () => {
  const world = start(), r = put(world, 0, 0, 0, 40)
  let times = 0, was = false
  for (let i = 0; i < 360; i++) { world.step([press({ buttons: i % 16 < 8 ? Button.slide : 0 })]); if (r.low && !was) times++; was = r.low }
  assert.ok(times <= 6, times + ' times in 3 s')
})

test('standing up waits for room', () => {
  const world = start()
  const r = put(world, 0, -35, 0, 5, { low: true })
  world.step([press()])
  assert.equal(r.low, true)
  r.z = 20
  world.step([press()])
  assert.equal(r.low, false)
})

test('a wall kick turns around and rises, and never works twice on the same wall', () => {
  const world = start()
  const r = put(world, 0, 19.5, 2, 0, { vx: 6, vz: -5, airborne: 60 })
  world.step([press({ buttons: Button.jump })])
  assert.ok(r.vx < -4, 'away from the wall ' + r.vx)
  assert.ok(r.vy > rise(kick.height) - 0.2)
  assert.ok(flat(r) < Math.hypot(6, 5) + 0.05, 'a kick turns the speed and adds none')
  assert.ok(r.vz < -4.8, 'speed along the wall stays')
  world.step([press()])
  Object.assign(r, { x: 19.5, vx: 3 })
  world.step([press({ buttons: Button.jump })])
  assert.ok(r.vx > 0 || Math.abs(r.vx) < 1, 'second kick on the same wall is refused')
})

test('two facing walls can be climbed three kicks high', () => {
  const world = start()
  const r = put(world, 0, 18.5, 0, -37)
  let kicks = 0, held = 0, top = 0
  for (let i = 0; i < 300; i++) {
    const toggle = i % 12 < 6 ? Button.jump : 0
    held = toggle
    // Drift towards whichever wall is next.
    world.step([press({ buttons: held, right: kicks % 2 ? -1 : 1 })])
    kicks += world.events.filter(e => e.type === 'kick').length
    top = Math.max(top, r.y)
    if (kicks && world.events.some(e => e.type === 'land' && e.slot === 0)) break
  }
  assert.equal(kicks, 3)
  assert.ok(top > 2.2, 'height ' + top)
})

test('kerbs and stairs are walked, a crate needs a jump, a ledge just missed is taken', () => {
  const world = start()
  const r = put(world, 0, -8, 0, -10)
  for (let i = 0; i < 115; i++) world.step([press({ forward: 1 })])
  assert.ok(r.z < -15.9, 'over the kerb ' + r.z)
  put(world, 0, 42, 0, 8, { yaw: 0 })
  let slowest = 99
  for (let i = 0; i < 120; i++) { world.step([press({ forward: 1, yaw: degrees(180) })]); if (i > 30) slowest = Math.min(slowest, flat(r)) }
  near(r.y, 1.08, 0.02, 'top of the stairs')
  assert.ok(slowest > move.run * 0.8, 'stairs do not stop a runner ' + slowest)
  put(world, 0, -18, 0, -10)
  for (let i = 0; i < 90; i++) world.step([press({ forward: 1 })])
  assert.ok(r.z > -15.7, 'crate stops a walk')
  put(world, 0, -28, 0, -12)
  for (let i = 0; i < 120; i++) world.step([press({ forward: 1, buttons: i > 10 && i < 40 ? Button.jump : 0 })])
  assert.ok(r.y > 1.55 || r.z < -20, `ledge of 1.6 m taken with a jump, y ${r.y} z ${r.z}`)
})

test('whoever runs at a wall at an angle goes on along it', () => {
  for (const [turn, least] of [[-20, 0.99], [-45, 0.99], [-65, 0.95], [-80, 0.3], [-90, 0]]) {
    const world = start(), r = put(world, 0, 18, 0, 20), yaw = degrees(turn)
    for (let i = 0; i < 150; i++) world.step([press({ yaw, forward: 1 })])
    assert.ok(Math.abs(r.x - 19.6) < 0.02 && flat(r) >= move.run * least && flat(r) < move.run * 1.01, `${-turn} degrees: ${flat(r)} m/s at ${r.x}`)
  }
})

test('a ramp is climbed at full speed and a jump on it goes higher', () => {
  const world = start()
  const r = put(world, 0, 0, 0, 14)
  let top = 0
  for (let i = 0; i < 260; i++) { world.step([press({ forward: 1, yaw: degrees(180) })]); top = Math.max(top, r.y) }
  near(r.y, 4, 0.3, 'on the deck')
  assert.ok(top < 4.4, 'running does not launch from the crest ' + top)
  put(world, 0, 0, 0, 14)
  top = 0
  for (let i = 0; i < 260; i++) { world.step([press({ forward: 1, yaw: degrees(180), buttons: r.z > 26 && r.z < 27.5 ? Button.jump : 0 })]); top = Math.max(top, r.y) }
  assert.ok(top > 5, 'jump near the crest ' + top)
})

test('ramming the floor gives a high jump, ramming a wall turns speed around', () => {
  const world = start()
  const r = put(world, 0, 5, 0, 5)
  let top = 0
  for (let i = 0; i < 200; i++) {
    world.step([press({ pitch: pitchDegrees(-85), buttons: i === 0 ? Button.jump : i === 3 ? Button.ram : 0 })])
    top = Math.max(top, r.y)
  }
  assert.ok(top > 3.8 && top < 5.6, 'ram jump height ' + top)
  const w = start()
  const q = put(w, 0, 18.5, 0, 0, { vx: 8 })
  w.step([press({ yaw: degrees(-90), buttons: Button.ram })])
  assert.ok(q.vx < 2, 'pushed off the wall ' + q.vx)
})

test('a lift carries whoever stands on it', () => {
  const world = start()
  const r = put(world, 0, 0.5, 0.01, 50.5)
  for (let i = 0; i < 120; i++) { world.rules.state.lift = i / 60; world.step([press()]) }
  near(r.y, world.rules.state.lift, 0.03, 'height on the lift')
  assert.equal(r.grounded, true)
})

// Found by a bot that hung on Sluice for 48 seconds.
test('nobody hangs in the air beside a sill that shares its front with a pier', () => {
  const b = new LevelBuilder()
  b.box([-60, 4.1, 0], [0, 4.5, 40], { name: 'floor' })
  b.box([-32, 3.4, 12.5], [-31, 9.1, 13.2], { name: 'pier' })
  b.box([-34.5, 3.4, 12.5], [-32, 5.3, 13.2], { name: 'sill' })
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([-10, 4.5, 30], 0)
  b.spawn([-20, 4.5, 30], 0)
  const map = { id: 'sill', teams: 0, level: b.finish(-20), rules: plainRules }
  for (let x = -32.45; x < -31.95; x += 0.05) for (const turn of [0, 7, -7, 17]) for (const y of [5.6, 6.1]) {
    const world = start([-1, -1], map), r = put(world, 0, x, y, 14.3, { grounded: false, jumped: true, airborne: 70 })
    for (let i = 0; i < 200 && !r.grounded; i++) world.step([press({ forward: 1, yaw: degrees(turn) }), press()])
    assert.ok(r.grounded, `hangs at ${r.x}, ${r.y}, ${r.z} with view ${turn}`)
  }
})

test('a jump takes a ledge of up to 2.2 m, also by somebody who already leans on the wall', () => {
  for (const high of [1.3, 1.7, 2.2]) {
    const w = block(high)
    for (const far of [0.41, 0.6, 1]) {
      const r = put(w, 0, 0, 0, far)
      for (let i = 0; i < 150; i++) w.step([press({ forward: 1, buttons: i >= 20 && i < 26 ? Button.jump : 0 })])
      near(r.y, high, 0.05, `the feet after a jump at ${high} m from ${far} m away`)
    }
  }
})

test('a runner keeps their speed on the way down across the seams between the slopes of a bowl', () => {
  const b = new LevelBuilder()
  const ring = (i: number, r: number, y: number): Point => [Math.cos(i * Math.PI / 8) * r, y, Math.sin(i * Math.PI / 8) * r]
  b.box([-20, -3, -20], [20, -2, 20])
  for (let i = 0; i < 16; i++) b.hull([i, i + 1].flatMap(n => [ring(n, 5, -2), ring(n, 9, 0), ring(n, 9, -2.5), ring(n, 5, -2.5)]))
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([0, -2, 0], 0)
  const w = start([-1], { id: 'bowl', teams: 0, level: b.finish(-20), rules: plainRules })
  for (let place = 0; place < 360; place += 7) for (const across of [-50, -30, 30, 50]) {
    // From the rim down, not straight to the middle.
    const at = place * Math.PI / 180, yaw = 90 - place + across, h = yaw * Math.PI / 180
    const r = put(w, 0, Math.cos(at) * 8.4, -0.2, Math.sin(at) * 8.4, { vx: -Math.sin(h) * 8, vz: -Math.cos(h) * 8 })
    let before = 0, feet = 0
    for (let i = 0; i < 60; i++) {
      w.step([press({ forward: 1, yaw: degrees(yaw) })])
      feet = r.grounded ? feet + 1 : 0
      const now = flat(r), out = Math.hypot(r.x, r.z)
      if (feet > 6 && out < 8.5 && out > 5.6) assert.ok(now > before * 0.75, `from ${before.toFixed(1)} to ${now.toFixed(1)} m/s in one step at ${r.x}, ${r.y}, ${r.z}`)
      before = now
    }
  }
})

test('water slows, floats and lets a runner out at the edge', () => {
  const world = start()
  const r = put(world, 0, 35, 1, -25)
  for (let i = 0; i < 240; i++) world.step([press({ buttons: Button.jump })])
  assert.ok(r.y > 1.2 && r.y < 3.2, 'swims near the surface ' + r.y)
  assert.ok(r.water >= 1)
})

/** A pool whose surface is at 3 m, as deep as `deep` says for each place along it. A wall stands on its left. */
const pool = (deep: number, slope = 0) => {
  const b = new LevelBuilder(), floor = 3 - deep
  b.box([-20, -9, -300], [60, -8, 20])
  if (slope) b.ramp([0, floor - slope, -60], [0, floor, 0], 20, 2)
  else b.box([-20, -8, -300], [60, floor, 0])
  b.box([-20, -8, 0], [60, 3.1, 20]); b.box([-3, -8, -300], [-2, 9, 0])
  b.water('pool', [-20, -8, -300], [60, 6, 0])
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2])); b.spawn([0, 3.1, 9], 0)
  return start([-1], { id: 'pool', teams: 0, level: b.finish(-30), rules: plainRules })
}

test('no way of swimming is faster than swimming, on the floor, along a wall, on a slope, while turning or leaping', () => {
  const ways: [string, (i: number) => object][] = [
    ['ahead', () => ({})], ['low', () => ({ buttons: Button.slide })], ['looking down', () => ({ pitch: pitchDegrees(-45) })],
    ['low into the wall', () => ({ yaw: degrees(45), buttons: Button.slide })], ['leaping', () => ({ buttons: Button.jump })], ['leaping low', () => ({ buttons: Button.jump | Button.slide })],
    ['turning', i => ({ yaw: degrees(i) })], ['turning with a strafe key', i => ({ forward: 0, right: 1, yaw: degrees(-i * 0.9) })],
    ['leaping and turning', i => ({ forward: 0, right: 1, yaw: degrees(-i * 1.2), buttons: Button.jump })], ['low and up the slope', () => ({ yaw: degrees(180), buttons: Button.slide })],
  ]
  for (const [deep, slope] of [[0.9, 0], [1.4, 0], [5, 0], [1.5, 6]]) for (const [way, keys] of ways) {
    const world = pool(deep, slope), r = put(world, 0, -1.5, 3 - deep - (slope ? 5.5 : 0) + 0.02, slope ? -55 : -40, { vz: -swim.speed })
    let quick = 0
    for (let i = 0; i < 480; i++) {
      world.step([press({ forward: 1, ...keys(i) })])
      // A run through shallow water is no swimming, and a leap also goes up. What one brought in has faded after two seconds.
      if (i > 240 && (r.water >= 2 || r.airborne > 50000)) quick = Math.max(quick, r.water === 3 && r.vy <= 0 ? Math.hypot(r.vx, r.vy, r.vz) : flat(r))
    }
    assert.ok((deep < 1 || quick > swim.speed * 0.7) && quick < swim.speed + 0.15, `${way} in ${deep} m of water: ${quick.toFixed(2)} m/s`)
  }
})

/** Nobody swims faster over the ground than this, averaged over three seconds of the way that they covered. A little more than `swim.speed`, because a ramp under water turns some of the way down into way ahead. */
const most3 = 5.5
/** Follows the way over the ground. `mean` is the fastest three seconds in one piece. */
const walked = () => {
  let trail = [0], mean = 0
  return {
    get mean() { return mean },
    step(way: number, counts: boolean) {
      if (!counts) { trail = [0]; return }
      trail.push(trail.at(-1)! + way)
      if (trail.length > 360) mean = Math.max(mean, (trail.at(-1)! - trail.at(-361)!) / 3)
    },
  }
}

test('no rhythm of jumps makes a swimmer faster over the ground, whichever way they look', () => {
  for (const [place, deep, slope, from, yaw] of [['in deep water', 5, 0, -5, 0], ['up a slope', 1.5, 6, -58, 180], ['down a slope', 1.4, 6, -2, 0]] as const) {
    let most = { mean: 0, peak: 0, what: '' }, far = ''
    for (let pitch = -60; pitch <= 60; pitch += 20) for (const hold of [2, 6, 15, 30]) for (const every of [20, 60, 120, 240]) for (const buttons of [0, Button.slide]) {
      if (hold >= every) continue
      const world = pool(deep, slope), r = put(world, 0, 5, slope && !yaw ? 1.7 : 1, from)
      const way = walked()
      let peak = 0
      for (let i = 0; i < 600; i++) {
        const { x, z } = r
        world.step([press({ forward: 1, yaw: degrees(yaw), pitch: pitchDegrees(pitch), buttons: buttons | (i % every < hold ? Button.jump : 0) })])
        // Since the last floor they only swam and leapt.
        const swam = r.airborne > 50000
        if (swam) peak = Math.max(peak, flat(r))
        way.step(Math.hypot(r.x - x, r.z - z), swam && i >= 120)
      }
      const what = `pitch ${pitch}, ${hold} of ${every} steps${buttons ? ', low' : ''}`
      if (way.mean > most.mean) { most.mean = way.mean; far = what }
      if (peak > most.peak) Object.assign(most, { peak, what })
    }
    console.log(`${place}: ${most.mean.toFixed(2)} m/s over three seconds, ${far}, and ${most.peak.toFixed(2)} at most, ${most.what}`)
    assert.ok(most.peak > 5 && most.peak < swim.speed + 0.02, `${place}: ${most.peak.toFixed(2)} m/s, ${most.what}`)
    assert.ok(most.mean > 5 && most.mean < most3, `${place}: ${most.mean.toFixed(2)} m/s over three seconds, ${far}`)
  }
  // Low and looking down along a ramp of the flooded Counterweight.
  const world = new World(counterweight, { teams: [0, 1], settings: {}, random: createRandom(3), countdown: 0 })
  world.step([]); world.rules.state.fall = world.tick - 6000; world.step([])
  const r = put(world, 0, -14, 3.21, -8, { airborne: 100, ride: -1, vz: swim.speed }), way = walked()
  for (let i = 0; i < 420; i++) { const { x, z } = r; world.step([press({ forward: 1, yaw: degrees(180), pitch: pitchDegrees(-60), buttons: Button.slide })]); way.step(Math.hypot(r.x - x, r.z - z), r.water === 3) }
  assert.ok(way.mean > swim.speed && way.mean < most3, `down a ramp: ${way.mean.toFixed(2)} m/s over three seconds`)
})

test('no kick, leap or turn beside a wall, in a corner or in a channel makes a swimmer faster over the ground', () => {
  const ways: [string, (i: number, turn: number) => object][] = [
    ['ahead', () => ({})], ['with a strafe key', (_, turn) => ({ forward: 0, right: 1, yaw: degrees(90 - turn) })], ['ahead with both strafe keys in turn', i => ({ right: i % 100 < 50 ? 1 : -1 })],
    ['to and from the wall', (i, turn) => ({ yaw: degrees(i % 100 < 50 ? turn : -turn) })], ['low now and then', i => ({ slide: i % 120 < 60 })], ['looking up', () => ({ pitch: pitchDegrees(40) })],
  ]
  let all = 0
  // A little deeper than where somebody stands, and on both sides of where the head goes under.
  for (const deep of [1.1, 1.3, 1.6, 1.75, 3]) {
    const b = new LevelBuilder(), y = 3 - deep, wall = (x: number, z: number, x1: number, z1: number) => b.box([x, y, z], [x1, 8, z1])
    b.box([-60, y - 1, -60], [60, y, 60]); wall(0, -60, 1, 20); wall(-20, -61, 0, -60); wall(20, -60, 21, 20); wall(22, -60, 23, 20); wall(30, -60, 31, 20); wall(33.2, -60, 34, 20)
    b.water('pool', [-60, -5, -60], [60, 6, 60]); b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2])); b.spawn([-50, 5, 50], 0)
    const world = start([-1], { id: 'walls', teams: 0, level: b.finish(-30), rules: plainRules })
    for (const [place, x, z] of [['a wall', -0.45, 0], ['a corner', -0.5, -59.4], ['a channel of 1 m', 21.5, 0], ['a channel of 2.2 m', 32.1, 0]] as const) {
      let peak = 0, kicks = 0, what = ''
      for (const turn of [0, 15, 30, 45, 60, 75, 90]) for (const every of [20, 31, 59, 120, 240]) for (const [way, keys] of ways) {
        const r = put(world, 0, x, y + 0.05, z, { airborne: 0, kicks: 0, spent: 0, energy: energy.full, eye: body.eye, low: false, water: 0, hop: 0, jumped: false })
        for (let i = 0; i < 300; i++) {
          const { slide, ...more } = keys(i, -turn) as { slide?: boolean }
          world.step([press({ forward: 1, yaw: degrees(-turn), ...more, buttons: (i % every < 2 ? Button.jump : 0) | (slide ? Button.slide : 0) })])
          for (const e of world.events) if (e.type === 'kick') kicks++
          if (flat(r) > peak) { peak = flat(r); what = `${way}, ${turn} degrees to the wall, a press every ${every} steps, in ${deep} m` }
        }
      }
      all += kicks
      assert.ok(peak > 5 && peak < swim.speed + 0.02, `${place}: ${peak.toFixed(2)} m/s ${what}`)
    }
  }
  assert.ok(all > 1000, `${all} kicks`)
})

test('speed that somebody brings into the water fades within about two seconds, and not at once', () => {
  for (const [way, keys] of [['low', { buttons: Button.slide }], ['ahead', {}], ['leaping', { buttons: Button.jump }]] as const) {
    const world = pool(5), r = put(world, 0, 0, 3.12, 1, { vz: -10.4, grounded: true }), speeds: number[] = []
    for (let i = 0; i < 420; i++) { world.step([press({ forward: 1, ...keys })]); if (r.water || speeds.length) speeds.push(flat(r)) }
    assert.ok(speeds[30] > 6.5, `${way}: ${speeds[30]} m/s after a quarter second`)
    assert.ok(speeds[240] < swim.speed + 0.1, `${way}: ${speeds[240]} m/s after two seconds`)
  }
})

test('no quick change of keys and view makes a swimmer faster, over the ground or up and down', () => {
  const world = pool(9), random = createRandom(4)
  let over = 0, all = 0
  for (let n = 0; n < 300; n++) {
    const r = put(world, 0, 20, -5.9 + random() * 7, -150, { airborne: 0, low: false, eye: body.eye, water: 0 })
    let keys = {}, left = 0, yaw = 0, turn = 0
    for (let i = 0; i < 600; i++) {
      if (left-- <= 0) {
        left = 2 + random() * 60; turn = (random() - 0.5) * 6
        keys = { forward: random() < 0.8 ? 1 : 0, right: Math.floor(random() * 3) - 1, pitch: pitchDegrees((random() * 2 - 1) * 89), buttons: (random() < 0.5 ? Button.jump : 0) | (random() < 0.4 ? Button.slide : 0) }
      }
      world.step([press({ ...keys, yaw: degrees(yaw += turn) })])
      if (i < 60 || r.airborne < 50000) continue
      over = Math.max(over, flat(r))
      if (r.water === 3) all = Math.max(all, Math.hypot(r.vx, r.vy, r.vz))
    }
  }
  console.log(`${over.toFixed(2)} m/s over the ground, ${all.toFixed(2)} in every direction together`)
  // Space lifts a swimmer on top of the stroke, and a fall after a leap adds its own.
  assert.ok(over > 5 && over < swim.speed + 0.02 && all < 8.5, `${over.toFixed(2)} m/s over the ground, ${all.toFixed(2)} in every direction together`)
})

/** Somebody who runs and slides into the sea from a quay, over a floor as deep as `deep` or one that falls away, and holds Space from a step on. Gives their speed after every step. */
function dive(random: () => number, world: World) {
  const high = random() < 0.5 ? 0 : random() * 6, way = { vx: (random() - 0.5) * 6, vz: -4 - random() * 10 }, pitch = pitchDegrees((random() + random() - 1) * 60), turn = random() < 0.5 ? 0 : (random() - 0.5) * 0.6
  const low = random() < 0.5 ? 0 : 1 + Math.floor(random() * 60), hold = random() < 0.5 ? 400 : 4 + Math.floor(random() * 40)
  return (space: number, steps: number, each: (r: Runner, before: { grounded: boolean; water: number; speed: number }) => void) => {
    const r = put(world, 0, 20, 3.1 + high, 1, { ...way, vy: 0, grounded: !high, airborne: 0, kicks: 0, spent: 0, energy: energy.full, eye: body.eye, low: false, sliding: false, water: 0, hop: 0, jumped: false, landRest: 0, lowRest: 0, slideRest: 0, held: 0 })
    let jumps = 0
    for (let i = 0; i < steps; i++) {
      const before = { grounded: r.grounded, water: r.water, speed: flat(r) }
      world.step([press({ forward: 1, yaw: degrees(360 + turn * i), pitch, buttons: (low && i >= low ? Button.slide : 0) | (i >= space && i < space + hold ? Button.jump : 0) })])
      jumps += world.events.filter(e => e.type === 'jump').length
      each(r, before)
    }
    return { speed: flat(r), jumps }
  }
}

test('no speed goes at once on the way into the water, in it and out of it, and the moment of a leap does not decide how much is left', () => {
  const random = createRandom(9), places = [[5, 0], [1.5, 6], [2.2, 4]].map(([deep, slope]) => ({ deep, world: pool(deep!, slope) }))
  let loss = 0, where = '', leaps = 0, uneven = 0, most = 0
  for (let n = 0; n < 600; n++) {
    const { deep, world } = places[n % 3]!, play = dive(random, world), moment = 20 + Math.floor(random() * 90)
    let was: { speed: number; jumps: number } | undefined
    for (let space = moment - 12; space <= moment + 12; space++) {
      const now = play(space, moment + 72, (r, before) => {
        // A floor brakes on its own.
        if (before.grounded || r.grounded || before.water < 2 && r.airborne < 50000) return
        const part = 1 - flat(r) / before.speed
        if (part > loss) { loss = part; where = `${before.speed.toFixed(2)} to ${flat(r).toFixed(2)} m/s in ${deep} m, play ${n}` }
      })
      // A jump off the floor just before the water is another move than a leap out of it.
      if (was && !was.jumps && !now.jumps) {
        const apart = Math.abs(now.speed - was.speed)
        leaps++; most = Math.max(most, apart)
        if (apart > 0.3) uneven++
        assert.ok(apart < 0.7, `play ${n} in ${deep} m, Space from ${space}: ${was.speed.toFixed(2)} and ${now.speed.toFixed(2)} m/s`)
      }
      was = now
    }
  }
  console.log(`the most that one step takes: ${(loss * 100).toFixed(2)} %, ${where}. One step of Space makes ${most.toFixed(2)} m/s at most, and more than 0.3 in ${uneven} of ${leaps}`)
  // Water takes 1.8 % in a step from whoever swims, and 0.4 % from whoever is faster.
  assert.ok(loss < 0.02, `${(loss * 100).toFixed(1)} %, ${where}`)
  assert.ok(leaps > 10000 && uneven < leaps / 500, `${uneven} of ${leaps}`)
})

test('a slide into the sea of Sluice and a leap at once keep the speed, whenever Space comes', () => {
  // Down the ramp the water holds them from step 118 on. Before it Space is a jump off the ramp.
  for (const [place, x, z, shift, first, last] of [['the ramp', -36, -23, 34, 118, 130], ['the quay', -38, -4, 30, 80, 104]] as const) {
    let left: number | undefined
    for (let space = first; space <= last; space++) {
      const world = new World(sluice, { teams: [0, 1], settings: {}, random: createRandom(3), countdown: 0 })
      world.step([])
      const r = put(world, 0, x, 0, z)
      let was = 0
      for (let i = 0; i < space + 60; i++) {
        world.step([press({ forward: 1, yaw: degrees(270), buttons: (i >= shift ? Button.slide : 0) | (i >= space ? Button.jump : 0) })])
        assert.ok(i < 60 || flat(r) > was * 0.98, `${place}, Space from ${space}: ${was.toFixed(2)} to ${flat(r).toFixed(2)} m/s in step ${i}`)
        was = flat(r)
      }
      assert.ok(was > 7 && Math.abs(was - (left ?? was)) < 0.3, `${place}, Space from ${space}: ${was.toFixed(2)} m/s, and ${left?.toFixed(2)} a step earlier`)
      left = was
    }
  }
})

test('a swimmer dives and rises as before the limit, from a standstill and while swimming ahead, whichever way they look', () => {
  const b = new LevelBuilder()
  b.box([-60, -61, -60], [60, -60, 60]); b.water('sea', [-60, -60, -60], [60, 0, 60]); b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2])); b.spawn([0, -30, 0], 0)
  const world = start([-1], { id: 'sea', teams: 0, level: b.finish(-90), rules: plainRules }), looks = [0, 30, 60, -30, -60]
  // Metres up in a second, measured before swimming had a limit over the ground. The first row is with the button alone, the others ahead and looking level, up and down.
  for (const [what, buttons, still, ahead, looking, lookingAhead] of [
    ['no button', 0, -0.19, -0.36, [-0.29, 2.20, 4.05, -2.61, -4.24], [-0.65, 0.36, 2.52, -1.36, -2.92]],
    ['Space', Button.jump, 5.04, 4.99, [5.04, 5.16, 5.20, 4.84, 4.45], [5.01, 5.05, 5.13, 4.83, 4.49]],
    ['Shift', Button.slide, -4.78, -4.95, [-3.54, -2.61, -0.82, -4.24, -4.69], [-2.01, -1.36, -0.61, -2.92, -3.98]],
  ] as const) for (const swims of [false, true]) for (const [i, before] of [swims ? ahead : still, ...(swims ? lookingAhead : looking)].entries()) {
    const r = put(world, 0, 0, -30, 0), name = `${swims ? 'swims ahead, ' : ''}${what}${i ? `, ahead, looks ${looks[i - 1]} degrees up` : ''}`
    if (swims) for (let n = 0; n < 90; n++) world.step([press({ forward: 1 })])
    const from = r.y
    for (let n = 0; n < 120; n++) { world.step([press({ forward: i ? 1 : 0, pitch: pitchDegrees(i ? looks[i - 1]! : 0), buttons })]); assert.ok(flat(r) < swim.speed + 0.01, name) }
    const way = (r.y - from) * Math.sign(before), size = Math.abs(before), slack = Math.max(0.1, size * 0.2)
    // Whoever already swims ahead gets no faster that way, so more of the stroke goes up or down than before.
    assert.ok(way > size - slack && way < size + (swims && i ? Math.max(slack, 1) : slack), `${name}: ${(r.y - from).toFixed(2)} m, before ${before}`)
  }
})

test('one step earlier or later for Shift or another view makes little difference to a swimmer', () => {
  const random = createRandom(12), worlds = [3, 5, 9].map(deep => ({ deep, world: pool(deep) }))
  // Every one is looked at 60 steps after its own key.
  let pairs = 0, uneven = 0, most = 0
  for (let n = 0; n < 600; n++) {
    const { deep, world } = worlds[n % 3]!, moment = Math.floor(random() * 90), hold = random() < 0.3 ? 6 + Math.floor(random() * 30) : 999, vz = random() < 0.4 ? -5 - random() * 6 : 0
    const y = 3.1 - deep + random() * (deep - 1.5), before = { forward: 1, pitch: pitchDegrees(random() < 0.5 ? 0 : (random() * 2 - 1) * 60), buttons: random() < 0.25 ? Button.jump : 0 }
    const after = { ...before, ...n % 4 === 0 ? {} : { pitch: pitchDegrees((random() * 2 - 1) * 85) }, ...n % 4 === 2 ? { yaw: degrees(random() * 360) } : {}, buttons: before.buttons | (n % 4 === 1 || n % 4 === 2 ? 0 : Button.slide) }
    let was: { speed: number } | undefined
    for (let at = moment; at < moment + 12; at++) {
      const r = put(world, 0, 20, y, -60, { vz, airborne: 100, held: 0, kicks: 0, spent: 0, energy: energy.full, eye: body.eye, low: false, lowRest: 0, water: 0, hop: 0, jumped: false })
      let swims = true
      for (let i = 0; i < at + 60; i++) { world.step([press(i >= at && i < at + hold ? after : before)]); if (r.grounded) swims = false }
      const now = { speed: flat(r) }
      if (was && swims) { const apart = Math.abs(now.speed - was.speed); pairs++; most = Math.max(most, apart); if (apart > 0.3) uneven++ }
      was = swims ? now : undefined
    }
  }
  console.log(`one step makes ${most.toFixed(2)} m/s at most, and more than 0.3 in ${uneven} of ${pairs} pairs`)
  // Before swimming had a limit over the ground it was 2.52 m/s at most, and 28 pairs.
  assert.ok(pairs > 6000 && most < 1.2 && uneven < 25, `${most.toFixed(2)} m/s, ${uneven} of ${pairs}`)
  // Somebody who sets off ahead and then dives.
  const speeds = Array.from({ length: 30 }, (_, shift) => {
    const r = put(worlds[2]!.world, 0, 20, 0, -60, { airborne: 100, held: 0, eye: body.eye, low: false, lowRest: 0, water: 0 })
    for (let i = 0; i < 63; i++) worlds[2]!.world.step([press({ forward: 1, buttons: i >= shift ? Button.slide : 0 })])
    return flat(r)
  })
  for (let i = 1; i < 30; i++) near(speeds[i]!, speeds[i - 1]!, 0.1, `Shift from step ${i}`)
})

test('a long flight makes nobody a swimmer', () => {
  const world = start(), r = put(world, 0, 10, 500, 0, { airborne: 59990, vz: -9 })
  for (let i = 0; i < 60; i++) world.step([press({ forward: 1 })])
  assert.ok(!r.grounded && flat(r) > 8.9, `${flat(r).toFixed(2)} m/s`)
})

test('feet that drop off a kerb tell it, so the picture can follow gently', () => {
  const world = start(), r = put(world, 0, -8, 0.4, -18), drops: number[] = []
  for (let i = 0; i < 60; i++) {
    world.step([press({ forward: 1, yaw: degrees(180) })])
    for (const e of world.events) if (e.type === 'step') drops.push(e.rise)
  }
  assert.ok(r.y < 0.02)
  assert.equal(drops.length, 1)
  near(drops[0], -0.4, 0.02, 'height of the drop')
})

test('under a ceiling that comes down a runner ducks, stands up again as soon as there is room, and is crushed only when a duck is not enough', () => {
  const world = start(), { state } = world.rules, r = put(world, 0, 0, 0, 50), other = put(world, 1, 10, 0, 50), eyes: number[] = [], key: number[] = []
  let changes = 0
  /** The second runner stands in the open and ducks with the key in the same steps. */
  const under = (height: number) => {
    const before = r.low
    state.lift = height + 0.25
    world.step([press(), press({ buttons: height < 1.8 ? Button.slide : 0 })])
    if (r.low !== before) changes++
    eyes.push(r.eye); key.push(other.eye)
  }
  for (let height = 1.99; height > 1.1; height -= 0.02) under(height)
  assert.ok(r.alive && r.low, 'ducks')
  near(Math.hypot(r.x, r.z - 50), 0, 0.01, 'stays where it is')
  for (let height = 1.11; height < 2; height += 0.02) under(height)
  for (let i = 0; i < 40; i++) under(2)
  assert.ok(!r.low, 'stands without a key')
  assert.equal(changes, 2)
  assert.equal(r.eye, body.eye)
  assert.deepEqual(eyes, key, 'the eye goes down and up as with the key')
  for (let height = 1.99; height > 0.8; height -= 0.02) under(height)
  assert.ok(!r.alive)
})

test('standing still and stepping agree on whether a turned part holds a runner, also at its far corner', () => {
  // When they do not, the way out sees a free runner, the step sees a stuck one, and nobody moves until the part turns again.
  const b = new LevelBuilder(), random = createRandom(5), t = createTrace(), h = body.tall / 2
  b.mover('door', () => b.box([-2.5, 0, -0.1], [2.5, 3, 0.1]))
  b.spawn([0, 0, 9], 0)
  const space = new Space(b.finish(-20)), [pose] = space.machine.poses
  let inside = 0
  for (let i = 0; i < 20000; i++) {
    pose.yaw = random() * Math.PI * 2
    // Around the end of the door.
    const x = Math.cos(pose.yaw) * 2.5 + random() * 1.4 - 0.7, z = -Math.sin(pose.yaw) * 2.5 + random() * 1.4 - 0.7
    const held = (dx: number, dz: number) => space.sweep(t, x, h, z, x + dx, h, z + dz, body.half, h, body.half, Blocks.runners).inside
    const still = held(0, 0)
    if (still) inside++
    for (const [dx, dz] of [[0.07, 0], [-0.07, 0], [0, 0.07], [0, -0.07]]) assert.equal(held(dx, dz), still, `at ${x}, ${z}, turned ${pose.yaw}`)
  }
  assert.ok(inside > 2000)
})

test('ten thousand random steps never leave a runner inside the level', () => {
  const random = createRandom(99)
  const world = start([-1, -1, -1, -1])
  const commands = world.runners.map(() => press())
  let worst = 0
  for (let i = 0; i < 10000; i++) {
    for (const [slot, c] of commands.entries()) {
      if (random() < 0.05) Object.assign(c, { forward: Math.floor(random() * 3) - 1, right: Math.floor(random() * 3) - 1, buttons: Math.floor(random() * 64) & ~Button.fire, tool: Math.floor(random() * 6) - 1 })
      c.yaw = degrees(c.yaw / 2912.7 + (random() - 0.5) * 20); c.pitch = pitchDegrees((random() - 0.5) * 170); c.seq = i; c.view = world.tick
      if (i % 2000 === 0) put(world, slot, random() * 60 - 30, 9, random() * 60 - 30)
    }
    world.step(commands)
    for (const r of world.runners) {
      if (!r.alive) continue
      // Places are rounded, so feet can be less than a millimetre in a slope.
      if (!fits(world.space, r, r.x, r.y, r.z, false) && !fits(world.space, r, r.x, r.y + 0.002, r.z, false)) worst++
      assert.ok(Number.isFinite(r.x + r.y + r.z + r.vx + r.vy + r.vz))
      assert.ok(flat(r) < 45, 'speed ' + flat(r))
    }
  }
  assert.equal(worst, 0)
  assert.equal(course.level.solids.length > 10, true)
})
