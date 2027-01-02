import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Color, Vector3 } from 'three/webgpu'
import { LevelBuilder } from '../../src/map/build.ts'
import type { Frame } from '../../src/net/client.ts'
import { Calm, SOFT, WEAK } from '../../src/render/effects/calm.ts'
import type { Kit } from '../../src/render/effects/kit.ts'
import { Runners } from '../../src/render/effects/runners.ts'
import { flare, relax, runnerState, strike } from '../../src/render/material/runner.ts'
import { crazing } from '../../src/render/material/strain.ts'
import { Space } from '../../src/sim/space.ts'

const at = (x: number, y: number) => new Vector3(x, y, 0)
const held = (state: ReturnType<typeof runnerState>) => state.strains.filter(one => one.power)

test('Hits at one place add up, and up to four places each keep their own', () => {
  const state = runnerState(new Color())
  for (let i = 0; i < 3; i++) strike(state, at(-0.3, 1.2), 9)
  assert.equal(held(state).length, 1)
  const { power } = held(state)[0]!
  held(state)[0]!.age = 0.5
  for (const y of [0.4, 0.9, 1.6]) strike(state, at(0.3, y), 15)
  assert.deepEqual(held(state).map(one => one.age), [0.5, 0, 0, 0])
  assert.ok(power > held(state)[1]!.power)
})

test('A fifth place takes over from the nearest and from what that one took, so no other part springs back', () => {
  const state = runnerState(new Color())
  for (const y of [0.1, 0.6, 1.1, 1.6]) strike(state, at(0, y), 60)
  strike(state, at(0, 1.35 + 0.01), 9)
  assert.deepEqual(held(state).map(one => Math.round(one.at.y * 100) / 100), [0.1, 0.6, 1.1, 1.36])
  assert.equal(held(state)[3]!.power, 1)
  relax(state)
  assert.deepEqual(held(state), [])
})

test('The picture of the lines goes on over its edges, and has thin lines with much room between them', () => {
  const { data, width } = crazing().image as unknown as { data: Uint8Array; width: number }
  for (const channel of [0, 1]) {
    const far = (x: number, y: number) => data[((y + width) % width * width + (x + width) % width) * 2 + channel]!
    let steps = 0, drawn = 0
    for (let i = 0; i < width; i++) steps = Math.max(steps, Math.abs(far(i, 0) - far(i, -1)), Math.abs(far(0, i) - far(-1, i)))
    for (let i = channel; i < data.length; i += 2) if (!data[i]) drawn++
    assert.ok(steps <= Math.ceil(Math.SQRT2 * 255 / width / 0.07) + 1, `a step of ${steps} at the edge`)
    assert.ok(drawn / width / width > 0.02 && drawn / width / width < 0.15, `${drawn} points of a line`)
  }
})

test('The white of a break is in the first picture at any rate, and gone within a twentieth of a second', () => {
  for (const rate of [30, 48, 60, 90, 144, 240, 500]) {
    let pictures = 0
    for (; flare(pictures / rate) > 0; pictures++);
    assert.equal(flare(0), 1)
    assert.ok(pictures / rate <= 0.05, `${pictures} pictures at ${rate} a second`)
  }
})

test('Shields that break right after each other light up once, and one elsewhere or later does so as well', () => {
  const space = new Space(new LevelBuilder().finish(-20)), eye = new Vector3(0, 1.6, 10), told: [number, number][] = []
  const kit = { time: 1, wears: [0, 1, 2, 3], eye, space, calm: new Calm(eye), options: { self: 0, flare: (slot: number, strength: number) => told.push([slot, strength]) },
    floor: () => 0, away: () => 9, bits: { add() {} }, sprites: { add() {}, spray() {} } }
  const runners = [1, 2, 3].map(slot => ({ slot, alive: true, x: slot === 3 ? 0 : slot, y: 0, z: slot === 3 ? 30 : 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, eye: 1.62, water: 0 }))
  const effects = new Runners(kit as unknown as Kit), frame = { runners, space } as unknown as Frame
  const breaks = (slot: number, time: number) => { kit.time = time; effects.shieldBreak(slot, frame); return told.pop() }
  assert.deepEqual([breaks(1, 1), breaks(2, 1)], [[1, 1], [2, 1]], 'of the same moment')
  assert.deepEqual(breaks(2, 1.2), [2, WEAK])
  assert.deepEqual(breaks(3, 1.25), [3, 1], 'behind the eye')
  assert.deepEqual(breaks(1, 2.5), [1, 1])
  kit.calm.quiet = true
  assert.deepEqual(breaks(1, 4), [1, SOFT])
})

test('Neither the hit that breaks a shield nor the rest of its blast looks like a wound, and the next shot does', () => {
  let drawn = 0
  const draw = { add() { drawn++ }, spray() { drawn++ } }, eye = new Vector3(0, 1.6, 10)
  const kit = { time: 1, wears: [0, 1].map(() => new Color()), eye, options: { self: 0 }, floor: () => 0, away: () => 9, bits: draw, sprites: draw, rings: draw }
  const effects = new Runners(kit as unknown as Kit), frame = { runners: [{ slot: 1, alive: true, x: 0, y: 0, z: 0, eye: 1.62, water: 0 }] } as unknown as Frame
  const shown = (more: { broke?: boolean; rest?: true } = {}) => {
    drawn = 0
    effects.hit({ type: 'hit', tick: 100, slot: 1, attacker: 0, cause: 'breaker', amount: 12, shield: false, broke: false, head: false, x: 0, y: 1, z: 0.4, ...more }, frame)
    return drawn > 0
  }
  // In this order and the other way round.
  for (const order of [[{}, { broke: true }, { rest: true }], [{ rest: true }, { broke: true }, {}]] as const) for (const more of order) assert.equal(shown(more), !('broke' in more || 'rest' in more), JSON.stringify(more))
})
