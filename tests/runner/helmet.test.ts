// Shots from every side at the drawn armour. What the picture shows at the aim decides what a hit should count as.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RunnerRig } from '../../src/render/runner/index.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { drawn, helmetAt, meetRunner } from '../../src/sim/shapes.ts'
import { Button, type Runner } from '../../src/sim/types.ts'
import { pitchDegrees, press, put, start } from '../sim/yard.ts'
import { anatomy, BODY, CELL, crown, draw, HELMET, REST, seen, SIZE, worn } from './view.ts'

type Keys = (i: number, left: number, way: number) => { forward?: number; right?: number; buttons?: number }
const low = (on: boolean) => on ? Button.slide : 0, jump = (left: number, from: number) => left <= from && left > from - 5 ? Button.jump : 0
/** What the keys are in step `i` with so many steps left, and whether it goes left or right. */
const moves: Record<string, Keys> = {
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

/** Plays a move and gives the runner, standing at the middle, with the armour as the picture shows it. */
function pose(keys: Keys, random: () => number) {
  const world = start(), r = put(world, 0, 26, 0, 40), rig = new RunnerRig(anatomy), matrices = new Float32Array(anatomy.bones.count * 16)
  const pitch = pitchDegrees((random() + random() - 1) * 70), steps = 100 + Math.floor(random() * 60), way = random() < 0.5 ? 1 : -1
  r.tool = Math.floor(random() * 5)
  for (let i = 0; i <= steps; i++) {
    world.step([press({ ...keys(i, steps - i, way), pitch })])
    for (const e of world.events) if (e.slot === 0) { if (e.type === 'jump') rig.jump(); if (e.type === 'land') rig.land(e.speed) }
    if ((steps - i) % 2 === 0) rig.update({ ...r, yaw: r.yaw * ANGLE, pitch: r.pitch * ANGLE }, 1 / 60)
  }
  rig.skin(matrices)
  return { who: { ...r, x: 0, y: 0, z: 0 } as Runner, bodies: worn(matrices) }
}

test('a shot counts as the head where the picture shows the helmet, and nowhere else', () => {
  const random = createRandom(4711), met = { t: 2, head: false }, all = { helmet: 0, right: 0, body: 0, wrong: 0, arm: 0, armWrong: 0, past: 0 }
  for (const [name, keys] of Object.entries(moves)) {
    const one = { helmet: 0, right: 0, body: 0, wrong: 0, arm: 0, armWrong: 0, past: 0 }
    for (let n = 0; n < 24; n++) {
      const { who, bodies } = pose(keys, random)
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
  assert.ok(all.right / all.helmet >= 0.95, `${say(all)}`)
  // The aim is two of a hundred. Other samples give 1.9 to 2.2, because a band of a centimetre around the helmet is that much already.
  assert.ok(all.wrong / all.body <= 0.022, `${say(all)}`)
  assert.ok(all.armWrong / all.arm <= 0.03, `${say(all)}`)
})
const say = (o: { helmet: number; right: number; body: number; wrong: number; arm: number; armWrong: number; past: number }) => `helmet counts as the head ${(100 * o.right / o.helmet).toFixed(1)} %, past it ${(100 * o.past / o.helmet).toFixed(1)} %, chest and shoulders do ${(100 * o.wrong / o.body).toFixed(2)} %, upper arms ${(100 * o.armWrong / o.arm).toFixed(1)} %`

test('the drawn helmet reaches up as far as the damage numbers take for granted', () => {
  const random = createRandom(77), middle = { x: 0, y: 0, z: 0 }
  for (const [name, keys] of Object.entries(moves)) for (let n = 0; n < 24; n++) {
    const { who, bodies } = pose(keys, random), more = crown(bodies) - helmetAt(who, middle).y - drawn
    assert.ok(more > -0.01, `${name}: ${more} m above it`)
  }
})

test('a level shot from the side at somebody low meets the shoulder before the head', () => {
  const random = createRandom(5), met = { t: 2, head: false }, { who } = pose(moves.low, random)
  Object.assign(who, { yaw: 0, pitch: 0 })
  for (const side of [-6, 6]) for (const behind of [0.06, 0.08, 0.1, 0.12]) assert.ok(meetRunner(side, 0.74, behind, -side * 2, 0, 0, who, 0, met) && !met.head, `${behind} m behind the middle, from ${side}`)
})
