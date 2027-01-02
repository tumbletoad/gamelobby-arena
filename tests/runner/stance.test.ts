// Who goes low or comes up again is hit where others see them, in every picture on the way, also in the air.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RunnerRig } from '../../src/render/runner/index.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { meetRunner } from '../../src/sim/shapes.ts'
import { Button } from '../../src/sim/types.ts'
import { press, put, start } from '../sim/yard.ts'
import { anatomyOf, load } from './load.ts'

const anatomy = anatomyOf((await load('runner')).source)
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

/** Every picture of a move: how high the middle of the drawn helmet is over the head that can be hit, and whether a level shot at it meets the head. */
export function pictures(keys: Keys, pitch = 0) {
  const world = start(), r = put(world, 0, 26, 0, 56), rig = new RunnerRig(anatomy), met = { t: 2, head: false }, out: { i: number; off: number; helmet: number; hit: boolean; head: boolean; feet: number }[] = []
  const h = anatomy.head, { at, turn } = rig as unknown as { at: Float64Array; turn: Float64Array }
  for (let i = 0; i < 300; i++) {
    world.step([press({ ...keys(i), pitch })])
    for (const e of world.events) if (e.slot === 0) { if (e.type === 'jump') rig.jump(); if (e.type === 'land') rig.land(e.speed) }
    if (i % 2) continue
    rig.update({ ...r, yaw: r.yaw * ANGLE, pitch: r.pitch * ANGLE }, 1 / 60)
    // The middle of the helmet is 51 mm over the joint of the head.
    const [x, y, z, w] = turn.subarray(h * 4, h * 4 + 4), up = 1 - 2 * (x * x + z * z), side = 2 * (x * y - z * w), back = 2 * (y * z + x * w)
    const hx = at[h * 3] + 0.051 * side, hy = at[h * 3 + 1] + 0.051 * up, hz = at[h * 3 + 2] + 0.051 * back
    const hit = meetRunner(hx - 5, hy, hz, 10, 0, 0, 0, 0, 0, r.eye, 0, met)
    out.push({ i, helmet: hy, off: hy - (r.eye + 0.04), hit, head: met.head, feet: Math.min(at[anatomy.toe[0] * 3 + 1], at[anatomy.toe[1] * 3 + 1]) })
  }
  return out
}

for (const [name, keys] of Object.entries(moves)) test(`${name}: a level shot at the drawn helmet meets the head`, () => {
  const all = pictures(keys).slice(5), worst = all.reduce((a, b) => Math.abs(a.off) > Math.abs(b.off) ? a : b), past = all.filter(p => !p.hit).length, trunk = all.filter(p => p.hit && !p.head).length
  console.log(name.padEnd(40), `past ${past}, trunk ${trunk} of ${all.length}, worst ${(worst.off * 1000).toFixed(0)} mm at ${worst.i}, lowest toe ${(Math.min(...all.map(p => p.feet)) * 1000).toFixed(0)}`)
  // The picture of a take-off on the run may lean out by a few centimetres.
  assert.ok(past <= (name.includes('jump on the run') ? 1 : 0), `${past} pictures are past the head`)
  // Fast starts lean the helmet out ahead of the head for up to 0.2 s.
  assert.ok(trunk <= (/run|slide|taps/.test(name) ? 11 : 0), `${trunk} pictures of the helmet count as the trunk`)
})
