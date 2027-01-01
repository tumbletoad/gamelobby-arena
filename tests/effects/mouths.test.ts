import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Vector3 } from 'three/webgpu'
import type { Frame } from '../../src/net/client.ts'
import type { Kit } from '../../src/render/effects/kit.ts'
import { CLING, Mouths } from '../../src/render/effects/mouths.ts'
import { Ring } from '../../src/render/effects/ring.ts'
import type { SpriteLook } from '../../src/render/effects/sprites.ts'
import type { View } from '../../src/render/engine.ts'
import { ANGLE } from '../../src/sim/math.ts'
import type { Trace } from '../../src/sim/solids.ts'

const look = { cells: [0, 1], life: [0.3, 0.3], size: [1, 1], drag: 4 } as unknown as SpriteLook
const near = (a: readonly number[], b: readonly number[], what: string) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 1e-4, `${what}: ${a} is not ${b}`))

/** Two runners with a tool. Slot 0 is the own seat. */
function stand() {
  const sprites = new Ring(16, 8), rings = new Ring(16, 6), tips = [[0, 1.5, 0], [5, 1.5, 0]], lights: Vector3[] = []
  const kit = {
    time: 1, wears: [[1, 1, 1], [1, 1, 1]], space: { ray: (out: Trace) => Object.assign(out, { t: 1, inside: false }) }, room: () => 4, dark: () => 0,
    options: { self: 0, muzzle: (slot: number, out: Vector3) => out.fromArray(tips[slot]!) },
    sprites: { pool: sprites, add(l: SpriteLook) { const i = sprites.take(9), at = i * sprites.stride; sprites.data[at + 3] = kit.time; sprites.data[at + 7] = l.life[0]; sprites.data[at + 10] = l.drag!; return i } },
    rings: { pool: rings, add: () => rings.take(9) },
    flash: () => ({ move: (at: Vector3) => { lights[0] = at.clone() } }),
  }
  const runners = [0, 1].map(slot => ({ slot, alive: true, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0 })), view = { yaw: 0, pitch: 0 }
  const mouths = new Mouths(kit as unknown as Kit), frame = { runners } as unknown as Frame
  return { kit, mouths, frame, runners, view, tips, lights, sprites, rings, draw: (time: number) => { kit.time = time; mouths.update(frame, view as View) } }
}
const place = (ring: Ring, i = 0) => [...ring.data.slice(i * ring.stride, i * ring.stride + 3)]

test('What belongs to a mouth stays on it while its runner steps and turns', () => {
  for (const slot of [0, 1]) {
    const { mouths, frame, runners, view, tips, lights, sprites, rings, draw } = stand()
    mouths.open(slot, frame)
    mouths.sprite(slot, look, [0.1, 0, 0], [2, 0, 0])
    mouths.ring(slot, 0.3, 0, 1, 0.3, 0.1, [1, 1, 1])
    mouths.light(slot, 1, { color: '#fff', day: [1, 4, 0.3], dark: [1, 4, 0.3] })
    for (let i = 0; i < 12; i++) {
      // The body of the own seat follows a step later than its eyes, so only the view counts there.
      const yaw = i * 0.1, x = Math.sin(yaw), z = Math.cos(yaw)
      if (slot === 0) view.yaw = yaw; else runners[1]!.yaw = yaw / ANGLE
      tips[slot] = [i * 0.13, 1.5 + i * 0.01, -i * 0.05]
      draw(1 + i / 60)
      const [mx, my, mz] = tips[slot]! as [number, number, number]
      near(place(sprites), [mx - x * 0.1, my, mz - z * 0.1], 'flash')
      near([...sprites.data.slice(4, 7)], [-x * 2, 0, -z * 2], 'its way')
      near(place(rings), [mx - x * 0.3, my, mz - z * 0.3], 'ring')
      near([...rings.data.slice(4, 7)], [-x, 0, -z], 'the direction it faces')
      near(lights[0]!.toArray(), [mx - x, my, mz - z], 'light')
    }
  }
})

test('Smoke lets go without a jump and drifts on with its runner', () => {
  const { mouths, frame, runners, tips, sprites, draw } = stand(), v = 8
  runners[0]!.vx = v
  mouths.open(0, frame)
  mouths.sprite(0, look, [0, 0, 0], [0, 0, 0], 1, CLING)
  // Where the card draws it: first place, first speed, and a drag that eats the speed.
  const drawn = (age: number) => { const d = sprites.data; return d[0]! + d[4]! * (1 - Math.exp(-4 * age)) / 4 }
  let last = 0
  for (let i = 0; i <= 12; i++) {
    const age = i / 120
    tips[0] = [v * age, 1.5, 0]
    draw(1 + age)
    const x = drawn(age)
    if (i) assert.ok(x - last > 0.5 * v / 120 && x - last < 1.01 * v / 120, `step ${i} is ${x - last}`)
    last = x
  }
  assert.ok(last < v * 0.1, 'smoke falls behind the mouth')
})

test('A ring ends where its runner died', () => {
  const { mouths, frame, runners, tips, rings, draw } = stand()
  mouths.open(1, frame)
  mouths.ring(1, 0, 0, 1, 0.3, 0.1, [1, 1, 1])
  runners[1]!.alive = false
  tips[1] = [0, 0, 0]
  draw(1.02)
  near(place(rings), [5, 1.5, 0], 'ring')
})
