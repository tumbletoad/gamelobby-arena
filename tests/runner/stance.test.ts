// Who goes low or comes up again is hit where others see them, in every picture on the way, also in the air.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RunnerRig } from '../../src/render/runner/index.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { lay, meetRunner } from '../../src/sim/shapes.ts'
import { move } from '../../src/sim/tuning.ts'
import { Button } from '../../src/sim/types.ts'
import { press, put, start } from '../sim/yard.ts'
import { anatomy, CELL, draw, HELMET, seen, SIZE, worn } from './view.ts'

const between = (i: number, from: number, to: number) => i >= from && i < to
type Keys = (i: number) => { forward?: number; right?: number; buttons?: number }
const low = (on: boolean) => on ? Button.slide : 0, jump = (on: boolean) => on ? Button.jump : 0
const moves: Record<string, Keys> = {
  'low and up in a stand': i => ({ buttons: low(between(i, 60, 120)) }),
  'a tap in a stand': i => ({ buttons: low(between(i, 60, 72)) }),
  'low taps without an end': i => ({ buttons: low(i % 18 < 9) }),
  'low taps while strafing': i => ({ right: i % 60 < 30 ? 1 : -1, buttons: low(i % 18 < 9) }),
  'a slide': i => ({ forward: 1, buttons: low(between(i, 60, 170)) }),
  'a jump in a stand, low on the way': i => ({ buttons: jump(between(i, 60, 70)) | low(between(i, 80, 260)) }),
  'a jump on the run, low for a moment': i => ({ forward: 1, buttons: jump(between(i, 60, 70)) | low(between(i, 90, 130)) }),
  'a jump on the run into a slide': i => ({ forward: 1, buttons: jump(between(i, 60, 70)) | low(between(i, 130, 260)) }),
  'a jump out of a slide': i => ({ forward: 1, buttons: jump(between(i, 110, 118)) | low(between(i, 60, 150)) }),
  'jumps and low taps at once': i => ({ right: i % 80 < 40 ? 1 : -1, buttons: jump(i % 40 < 20) | low(i % 24 < 12) }),
}

/** Every picture of a move: whether a level shot from the side at the middle of the drawn helmet meets anything, and the head, and whether the helmet is what one sees there. */
function pictures(keys: Keys) {
  const world = start(), r = put(world, 0, 26, 0, 56), rig = new RunnerRig(anatomy), met = { t: 2, head: false }, matrices = new Float32Array(anatomy.bones.count * 16), out: { i: number; off: number; hit: boolean; head: boolean; helmet: boolean; feet: number }[] = []
  const h = anatomy.head, { at, turn } = rig as unknown as { at: Float64Array; turn: Float64Array }
  for (let i = 0; i < 300; i++) {
    world.step([press(keys(i))])
    for (const e of world.events) if (e.slot === 0) { if (e.type === 'jump') rig.jump(); if (e.type === 'land') rig.land(e.speed) }
    if (i % 2) continue
    rig.update({ ...r, yaw: r.yaw * ANGLE, pitch: r.pitch * ANGLE }, 1 / 60)
    // The middle of the helmet is 77 mm over the joint of the head.
    const [x, y, z, w] = turn.subarray(h * 4, h * 4 + 4), hy = at[h * 3 + 1] + 0.077 * (1 - 2 * (x * x + z * z)), hz = at[h * 3 + 2] + 0.154 * (y * z + x * w), who = { ...r, x: 0, y: 0, z: 0 }
    const hit = meetRunner(-5, hy, hz, 10, 0, 0, who, 0, met), p = lay(r.eye, 0, r.grounded ? Math.min(1, Math.hypot(r.vx, r.vz) / move.run) : 0, r.grounded ? 0 : 1, r.sliding ? 1 : 0)
    rig.skin(matrices)
    draw(worn(matrices), [1, 0, 0], [0, 0, 1], [0, 1, 0])
    const seenThere = seen[Math.round((hy - 1) / CELL + SIZE / 2) * SIZE + Math.round(hz / CELL + SIZE / 2)]
    out.push({ i, off: Math.hypot(hy - r.eye - p[1], hz + p[0]), hit, head: met.head, helmet: seenThere === HELMET, feet: Math.min(at[anatomy.toe[0] * 3 + 1], at[anatomy.toe[1] * 3 + 1]) })
  }
  return out
}

for (const [name, keys] of Object.entries(moves)) test(`${name}: a level shot at the drawn helmet meets the head`, () => {
  const all = pictures(keys).slice(5), worst = all.reduce((a, b) => a.off > b.off ? a : b), shown = all.filter(p => p.helmet), wrong = shown.filter(p => !p.head).length
  console.log(name.padEnd(40), `seen ${shown.length} of ${all.length}, not the head ${wrong}, worst ${(worst.off * 1000).toFixed(0)} mm at ${worst.i}, lowest toe ${(Math.min(...all.map(p => p.feet)) * 1000).toFixed(0)}`)
  assert.equal(all.filter(p => !p.hit).length, 0, 'a picture is past the body')
  assert.ok(shown.length > 50, `the helmet shows in ${shown.length} pictures`)
  // After a take-off, a landing and the start of a slide the drawn body is on its way for a few pictures.
  assert.ok(wrong <= (/jump|slide/.test(name) ? 6 : 0), `${wrong} pictures of the helmet count as the trunk`)
})
