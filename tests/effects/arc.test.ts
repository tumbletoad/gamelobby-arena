import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Vector3 } from 'three/webgpu'
import type { Frame } from '../../src/net/client.ts'
import type { Kit } from '../../src/render/effects/kit.ts'
import { Ring } from '../../src/render/effects/ring.ts'
import { Shots } from '../../src/render/effects/shots.ts'
import type { SpriteLook } from '../../src/render/effects/sprites.ts'
import { ANGLE } from '../../src/sim/math.ts'
import type { Trace } from '../../src/sim/solids.ts'
import { Tool, type GameEvent } from '../../src/sim/types.ts'

/** Metres to a wall in front, and how fast somebody turns, in radians per second. */
const WALL = 8, TURN = 6

test('Whatever burns at the end of the Arc is where the beam ends, in every picture of a fast turn', () => {
  const sprites = new Ring(256, 8), sparks: { time: number; at: number[] }[] = []
  let star = -1
  const kit = {
    time: 1, wears: [[1, 1, 1]], options: { self: 0, muzzle: (_: number, out: Vector3) => out.set(0.2, 1.4, -0.5) },
    sprites: {
      pool: sprites,
      add(look: SpriteLook, x: number, y: number, z: number) { const i = sprites.take(9); if (look.life[1] === 0.045) star = i; sprites.data.set([x, y, z], i * sprites.stride); return i },
      spray(_: SpriteLook, count: number, x: number, y: number, z: number) { for (let i = 0; i < count; i++) sparks.push({ time: kit.time, at: [x, y, z] }) },
    },
    bolts: { add() {} }, ribbons: { move() {} }, flash: () => ({ move() {} }),
  }
  const runner = { slot: 0, tool: Tool.arc as number, alive: true, x: 0, y: 0, z: 0, eye: 1.62, yaw: 0, pitch: 0, tether: false }
  const space = { ray(out: Trace, _x: number, _y: number, z: number, _tx: number, _ty: number, tz: number) { Object.assign(out, { t: Math.min(1, (-WALL - z) / (tz - z)), nx: 0, ny: 0, nz: 1, inside: false }) } }
  const shots = new Shots(kit as unknown as Kit), frame = { runners: [runner], space } as unknown as Frame
  const rate = 144, frames = 40
  for (let i = 0; i < frames; i++) {
    kit.time = 1 + i / rate
    const yaw = (i / frames - 0.5) * frames / rate * TURN
    runner.yaw = yaw / ANGLE
    if (i % 6 === 0) shots.shot({ type: 'shot', slot: 0, tool: Tool.arc, x: 0, y: 1.62, z: 0, tx: 0, ty: 1.62, tz: -WALL, nx: 0, ny: 0, nz: 1, victim: -1, surface: 'iron' } as unknown as Extract<GameEvent, { type: 'shot' }>)
    shots.update(frame)
    const end = -Math.tan(yaw) * WALL, at = [...sprites.data.slice(star * sprites.stride, star * sprites.stride + 3)]
    assert.ok(Math.hypot(at[0]! - end, at[2]! + WALL) < 0.08, `picture ${i}: the needles are at ${at[0]!.toFixed(2)}, the beam ends at ${end.toFixed(2)}`)
    for (const spark of sparks.filter(one => one.time === kit.time)) assert.ok(Math.abs(spark.at[0]! - end) < 0.05, `picture ${i}: a spark starts elsewhere`)
  }
  assert.ok(Math.abs(sparks.length - frames / rate * 90) < 4, `${sparks.length} sparks`)
  assert.ok(new Set(sparks.map(({ time }) => time)).size > frames / 2, 'they fly in bursts')
  // Whoever changes tools takes the beam along at once.
  const before = sparks.length + sprites.data[star * sprites.stride]!
  runner.tool = Tool.breaker
  kit.time += 1 / rate; runner.yaw = 0
  shots.update(frame)
  assert.equal(sparks.length + sprites.data[star * sprites.stride]!, before)
})
