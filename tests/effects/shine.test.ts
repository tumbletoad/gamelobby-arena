import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DataUtils, Vector3 } from 'three/webgpu'
import { LevelBuilder } from '../../src/map/build.ts'
import type { Frame } from '../../src/net/client.ts'
import { Kit } from '../../src/render/effects/kit.ts'
import { Mouths, type Shining } from '../../src/render/effects/mouths.ts'
import type { View } from '../../src/render/engine.ts'
import { Volume } from '../../src/render/light/volume.ts'
import { createTrace } from '../../src/sim/solids.ts'
import { Space } from '../../src/sim/space.ts'

const riveter: Shining = { color: '#ffffff', day: [0.4, 4, 0], dark: [1.7, 8, 0] }, slug: Shining = { color: '#ffffff', day: [1.3, 6, 0.08], dark: [7, 11, 0.26] }

/** Two rooms of 12 m side by side with a closed wall between them at x = 0, and a door at z = 5 to 6 if wished. The own seat stands in the left one. */
function stand({ level = 0.02, door = false } = {}) {
  const b = new LevelBuilder()
  b.box([-13, -1, -7], [13, 0, 7]); b.box([-13, 4, -7], [13, 5, 7])
  b.box([-13, 0, -7], [-12, 4, 7]); b.box([12, 0, -7], [13, 4, 7]); b.box([-13, 0, -7], [13, 4, -6]); b.box([-13, 0, 6], [13, 4, 7])
  b.box([-0.2, 0, -6], [0.2, 4, door ? 4 : 6])
  const lights: { at: Vector3; power: number; radius: number; life: number; on: boolean }[] = [], tips = [[-6, 1.5, 0], [6, 1.5, 0]]
  const kit = Object.assign(Object.create(Kit.prototype) as object, {
    time: 1, wears: [[1, 1, 1], [1, 1, 1]], eye: new Vector3(-6, 1.6, 0.5), space: new Space(b.finish(-30)), trace: createTrace(), calm: { quiet: false },
    air: { light: { volume: { level: () => level }, picture: { exposure: 1 } } },
    options: { self: 0, muzzle: (slot: number, out: Vector3) => out.fromArray(tips[slot]!) },
    flash(x: number, y: number, z: number, _: string, power: number, radius: number, life: number) {
      const one = { at: new Vector3(x, y, z), power, radius, life, on: true }
      lights.push(one)
      return { move: (at: Vector3) => { one.at.copy(at) }, dim: (value: number) => { one.power = value }, end: () => { one.on = false } }
    },
  }) as unknown as Kit
  const runners = [0, 1].map(slot => ({ slot, alive: true, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0 })), view = { yaw: 0, pitch: 0 } as View
  const mouths = new Mouths(kit), frame = { runners } as unknown as Frame
  return { kit, mouths, runners, tips, lights, fire(slot: number, look: Shining, fast = false) { mouths.open(slot, frame); if (fast) mouths.glow(slot, 1, look); else mouths.light(slot, 1, look) }, draw(time: number) { kit.time = time; mouths.update(frame, view) } }
}

/** Fires the Riveter for a second and tells how bright its light is in each picture. */
function burst(set: ReturnType<typeof stand>, rate = 144, after = 1.5) {
  const seen: number[] = []
  let next = 0
  for (let i = 0; i < rate * (1 + after); i++) {
    const time = i / rate
    set.kit.time = 1 + time
    if (time >= next && time < 1) { set.fire(0, riveter, true); next += 2 / 15 }
    set.draw(1 + time)
    seen.push(set.lights[0]!.on ? set.lights[0]!.power : 0)
  }
  return seen
}

test('The Riveter has one light that breathes softly and goes out', () => {
  for (const rate of [60, 144, 240]) {
    const set = stand(), seen = burst(set, rate), steady = seen.slice(Math.round(rate * 0.4), Math.round(rate * 0.95)), most = Math.max(...steady), least = Math.min(...steady)
    assert.equal(set.lights.length, 1, 'more than one light')
    assert.ok(least / most > 0.55 && least / most < 0.85, `at ${rate} pictures/s it swings from ${least} to ${most}`)
    assert.ok(Math.max(...seen) <= riveter.dark[0], 'brighter than its power')
    assert.equal(seen.at(-1), 0, 'it stays on')
    assert.ok(!set.lights[0]!.on)
  }
})

test('A light is as strong as a dark room needs, and by day as before', () => {
  const night = stand(), day = stand({ level: 0.4 })
  night.fire(0, slug); day.fire(0, slug)
  assert.deepEqual([night.lights[0]!.power, night.lights[0]!.radius, night.lights[0]!.life], [...slug.dark])
  assert.deepEqual([day.lights[0]!.power, day.lights[0]!.radius, day.lights[0]!.life], [...slug.day])
})

test('A wall right ahead gets no more light than one at 0.9 m', () => {
  const set = stand()
  set.tips[0] = [-6, 1.5, -5.6]
  set.fire(0, slug)
  const { at, power } = set.lights[0]!, far = at.z + 6
  assert.ok(far > 0.15 && far < 0.25, `the light stands ${far} m before the wall`)
  assert.ok(Math.abs(power / (far * far + 0.05) - slug.dark[0] / (0.9 * 0.9 + 0.05)) < 0.2, `${power}`)
})

test('No light shines through a closed wall, but through a door it does', () => {
  const closed = stand(), open = stand({ door: true })
  for (const set of [closed, open]) { set.tips[1] = [2, 1.5, 5]; set.fire(1, slug); set.fire(1, riveter, true) }
  assert.equal(closed.lights.length, 0)
  assert.equal(open.lights.length, 2)
})

test('A runner who dies takes the light along', () => {
  const set = stand()
  set.fire(0, riveter, true); set.draw(1.01)
  set.runners[0]!.alive = false
  set.draw(1.02)
  assert.ok(!set.lights[0]!.on)
})

test('The processor reads the nearest probe', () => {
  const volume = new Volume(), size: [number, number, number] = [2, 3, 2], data = new Uint16Array(12 * 12)
  assert.equal(volume.level(0, 0, 0), Infinity)
  for (let c = 0; c < 3; c++) for (let i = 0; i < 12; i++) data[(c * 12 + i) * 4] = DataUtils.toHalfFloat(i / 4)
  volume.set({ size, origin: [10, 0, -4], spacing: [2, 1, 4], data })
  for (let z = 0; z < 2; z++) for (let y = 0; y < 3; y++) for (let x = 0; x < 2; x++) {
    assert.ok(Math.abs(volume.level(10 + x * 2 + 0.6, y - 0.4, -4 + z * 4 + 1.5) - ((z * 3 + y) * 2 + x) / 4) < 1e-3)
  }
  assert.ok(Math.abs(volume.level(-99, -99, -99)) < 1e-6)
})
