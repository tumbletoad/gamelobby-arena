// Shots from every side at the drawn armour. What the picture shows at the aim decides what a hit should count as.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RunnerRig } from '../../src/render/runner/index.ts'
import { spin } from '../../src/render/runner/pose.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { helmetAt, meetRunner } from '../../src/sim/shapes.ts'
import { Button, type Runner } from '../../src/sim/types.ts'
import { degrees, pitchDegrees, press, put, start } from '../sim/yard.ts'
import { anatomy, BODY, CELL, draw, HELMET, REST, seen, SIZE, worn } from './view.ts'

type Keys = (i: number, left: number, way: number) => { forward?: number; right?: number; buttons?: number }
const low = (on: boolean) => on ? Button.slide : 0, jump = (left: number, from: number) => left <= from && left > from - 5 ? Button.jump : 0
/** What the keys are in step `i` with so many steps left, and whether it goes left or right. */
const land: Record<string, Keys> = {
  standing: () => ({}),
  running: () => ({ forward: 1 }),
  strafing: (_, __, way) => ({ right: way }),
  'running askew': (_, __, way) => ({ forward: 1, right: way }),
  'running backwards': () => ({ forward: -1 }),
  low: () => ({ buttons: low(true) }),
  'low and walking': () => ({ forward: 1, buttons: low(true) }),
  'low and aside': (_, __, way) => ({ right: way, buttons: low(true) }),
  sliding: (_, left) => ({ forward: 1, buttons: low(left < 40) }),
  'jumping ahead': (_, left) => ({ forward: 1, buttons: jump(left, 70) }),
  'jumping up': (_, left) => ({ buttons: jump(left, 50) }),
  'low in a jump': (_, left) => ({ forward: 1, buttons: jump(left, 60) | low(left < 30) }),
  'tapping low': (i, _, way) => ({ right: way, buttons: low(i % 36 < 18) }),
}
/** The same in the pool, with the place where it begins and, for some, how far up it looks. The water is three metres deep. */
const water: Record<string, { from: [number, number, number]; pitch?: [number, number]; keys: Keys }> = {
  treading: { from: [35, 0.9, -25], keys: () => ({}) },
  'at the surface': { from: [35, 1.4, -25], keys: i => ({ buttons: i % 50 < 12 ? Button.jump : 0 }) },
  'looking up': { from: [35, 0.9, -25], pitch: [30, 80], keys: () => ({}) },
  'looking down': { from: [35, 0.9, -25], pitch: [-80, -30], keys: () => ({}) },
  'swimming level': { from: [35, 0.9, -21.5], pitch: [-12, 12], keys: () => ({ forward: 1 }) },
  'swimming askew': { from: [35, 0.9, -21.5], pitch: [-12, 12], keys: (_, __, way) => ({ forward: 1, right: way }) },
  'swimming backwards': { from: [35, 0.9, -28], keys: () => ({ forward: -1 }) },
  diving: { from: [35, 1.3, -22], pitch: [-80, -35], keys: (_, left) => ({ forward: left < 50 ? 1 : 0 }) },
  'coming up': { from: [35, 0.1, -22], pitch: [30, 70], keys: (_, left) => ({ forward: left < 50 ? 1 : 0 }) },
  'low on the bottom': { from: [35, 0.3, -25], keys: () => ({ buttons: low(true) }) },
  'swimming low': { from: [35, 0.9, -21.5], pitch: [-30, 50], keys: () => ({ forward: 1, buttons: low(true) }) },
  'low for a moment': { from: [35, 0.6, -25], keys: i => ({ buttons: low(i % 36 < 18) }) },
  'falling in': { from: [35, 4.5, -23], keys: () => ({ forward: 1 }) },
  'walking in': { from: [35, 0, -17.5], keys: () => ({ forward: 1 }) },
  'sliding in': { from: [35, 0, -14.5], keys: i => ({ forward: 1, buttons: low(i > 20) }) },
  // Some are still in the water, some in the air over the edge and some on the floor.
  'swimming out': { from: [35, 0.3, -27.5], keys: i => ({ forward: i > 50 ? 1 : 0 }) },
}

/** Plays a move and gives the runner, standing at the middle, with the armour as the picture shows it. */
function pose(keys: Keys, random: () => number, [x, y, z] = [26, 0, 40], [down, up] = [0, 0]) {
  const world = start(), r = put(world, 0, x, y, z), rig = new RunnerRig(anatomy), matrices = new Float32Array(anatomy.bones.count * 16)
  const pitch = pitchDegrees(up > down ? down + random() * (up - down) : (random() + random() - 1) * 70), steps = 100 + Math.floor(random() * 60), way = random() < 0.5 ? 1 : -1
  r.tool = Math.floor(random() * 5)
  for (let i = 0; i <= steps; i++) {
    world.step([press({ ...keys(i, steps - i, way), pitch })])
    for (const e of world.events) if (e.slot === 0) { if (e.type === 'jump') rig.jump(); if (e.type === 'land') rig.land(e.speed) }
    if ((steps - i) % 2 === 0) rig.update({ ...r, yaw: r.yaw * ANGLE, pitch: r.pitch * ANGLE }, 1 / 60)
  }
  rig.skin(matrices)
  return { who: { ...r, x: 0, y: 0, z: 0 } as Runner, bodies: worn(matrices) }
}

for (const seed of [4711, 12027]) for (const [where, moves] of [['on land and in the air', Object.entries(land).map(([name, keys]) => [name, { keys, from: undefined, pitch: undefined }] as const)], ['in the water', Object.entries(water)]] as const) test(`a shot counts as the head where the picture shows the helmet, and nowhere else, ${where}, sample ${seed}`, () => {
  const random = createRandom(seed), met = { t: 2, head: false }, all = { helmet: 0, right: 0, body: 0, wrong: 0, arm: 0, armWrong: 0, past: 0 }
  for (const [name, { keys, from, pitch }] of moves) {
    const one = { helmet: 0, right: 0, body: 0, wrong: 0, arm: 0, armWrong: 0, past: 0 }
    for (let n = 0; n < 24; n++) {
      const { who, bodies } = pose(keys, random, from, pitch)
      for (let k = 0; k < 3; k++) {
        // From all around, mostly level, and up to 36 degrees from above or below.
        const yaw = random() * 2 * Math.PI, down = (random() + random() - 1) * Math.PI / 5, s = Math.sin(yaw), c = Math.cos(yaw), e = Math.sin(down), f = Math.cos(down)
        const d = [-s * f, -e, -c * f], u = [c, 0, -s], v = [-s * e, f, -c * e]
        draw(bodies, d, u, v)
        for (let q = 0; q < seen.length; q++) if (seen[q] && seen[q] !== REST) {
          const a = (q % SIZE - SIZE / 2) * CELL, b = (Math.floor(q / SIZE) - SIZE / 2) * CELL
          const hit = meetRunner(a * u[0] + b * v[0] - d[0] * 6, 1 + b * v[1] - d[1] * 6, a * u[2] + b * v[2] - d[2] * 6, d[0] * 12, d[1] * 12, d[2] * 12, who, 0, met), head = hit && met.head
          if (seen[q] === HELMET) { one.helmet++; if (head) one.right++; if (!hit) one.past++ } else if (seen[q] === BODY) { one.body++; if (head) one.wrong++ } else { one.arm++; if (head) one.armWrong++ }
        }
      }
    }
    for (const k of Object.keys(all) as (keyof typeof all)[]) all[k] += one[k]
    console.log(name.padEnd(18), say(one))
  }
  console.log('all'.padEnd(18), say(all))
  assert.ok(all.helmet > 40000 && all.body > 200000, 'enough shots')
  // Chance moves these. Twelve samples gave 94.8 to 95.5 of a hundred on land and 94.8 to 95.3 in the water.
  assert.ok(all.right / all.helmet >= 0.945, `${say(all)}`)
  // The aim is two of a hundred, and a band of a centimetre around the helmet is that much already. The same samples gave 2.0 to 2.3 on land and 1.8 to 1.9 in the water.
  assert.ok(all.wrong / all.body <= 0.024, `${say(all)}`)
  assert.ok(all.armWrong / all.arm <= 0.03, `${say(all)}`)
})
const say = (o: { helmet: number; right: number; body: number; wrong: number; arm: number; armWrong: number; past: number }) => `helmet counts as the head ${(100 * o.right / o.helmet).toFixed(1)} %, past it ${(100 * o.past / o.helmet).toFixed(1)} %, chest and shoulders do ${(100 * o.wrong / o.body).toFixed(2)} %, upper arms ${(100 * o.armWrong / o.arm).toFixed(1)} %`

test('whom a Ram lifts out of a slide is hit where the picture shows the helmet', () => {
  for (const pitch of [0, 45, 89]) {
    const world = start(), r = put(world, 0, 0, 0, 50), other = put(world, 1, 0, 0, 20), rig = new RunnerRig(anatomy), head = anatomy.bones.names.indexOf('head'), up = new Float64Array(3), middle = { x: 0, y: 0, z: 0 }
    let met = 0
    for (let i = 0; i < 80; i++) {
      if (i === 76) Object.assign(other, { x: r.x, z: r.z - 1.8 })
      world.step([press({ forward: 1, buttons: low(i > 60), pitch: pitchDegrees(pitch) }), press({ yaw: degrees(180), pitch: pitchDegrees(-10), buttons: i === 76 ? Button.ram : 0 })])
      rig.update({ ...r, yaw: 0, pitch: r.pitch * ANGLE }, 1 / 120)
      if (r.grounded || !r.sliding) continue
      // For one step they are off the floor and still slide. The middle of the helmet is 77 mm over the joint of the head.
      met++
      helmetAt(r, middle); spin(up, 0, rig.turn, head * 4, 0, 0.077, 0, rig.at[head * 3], rig.at[head * 3 + 1], rig.at[head * 3 + 2])
      const off = Math.hypot(up[0]! + r.x - middle.x, up[1]! + r.y - middle.y, up[2]! + r.z - middle.z)
      assert.ok(off < 0.05, `${(off * 100).toFixed(1)} cm, looking ${pitch} degrees up`)
    }
    assert.ok(met, 'the Ram lifted somebody who slides')
  }
})

test('a level shot from the side at somebody low meets the shoulder before the head', () => {
  const random = createRandom(5), met = { t: 2, head: false }, { who } = pose(land.low, random)
  Object.assign(who, { yaw: 0, pitch: 0 })
  for (const side of [-6, 6]) for (const behind of [0.06, 0.08, 0.1, 0.12]) assert.ok(meetRunner(side, 0.74, behind, -side * 2, 0, 0, who, 0, met) && !met.head, `${behind} m behind the middle, from ${side}`)
})
