import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LevelBuilder } from '../../src/map/build.ts'
import { flight } from '../../src/sim/projectiles.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { tools } from '../../src/sim/tuning.ts'
import { Button } from '../../src/sim/types.ts'
import { course, pitchDegrees, plainRules, press, put, start } from './yard.ts'

type Box = [[number, number, number], [number, number, number]]
interface Case { name: string; z: number; pitch: number; y?: number; stands?: number; ground?: number; boxes?: Box[] }

/** Both stand still while the only charge flies, on a floor with a few boxes. */
function path({ z, pitch, y = 0, stands = 0, boxes = [] }: Case) {
  const b = new LevelBuilder()
  b.box([-20, -1, -20], [20, 0, 20])
  for (const [from, to] of boxes) b.box(from, to)
  b.spawn([0, 0, 0], 0); b.spawn([0, 0, 8], 0)
  const world = start([-1, -1], { ...course, level: b.finish(-20), rules: options => ({ ...plainRules(options), machine() {} }) }), trace = createTrace(), f = flight.charge.radius
  const heights: number[] = []
  let met = -1, burst = 0, solid = 0, nothing = 0
  for (let i = 0; i < tools.charge.life + 5 && !burst; i++) {
    put(world, 0, 0, y, 0); put(world, 1, 0, stands, z)
    world.step([press({ pitch: pitchDegrees(pitch), buttons: i ? 0 : Button.charge }), press()])
    if (world.events.some(e => e.type === 'explode')) burst = i
    const g = f + 0.03
    for (const e of world.events) if (e.type === 'bounce' && !world.space.sweep(trace, e.x, e.y, e.z, e.x, e.y, e.z, g, g, g, Blocks.shots).inside) nothing++
    const p = world.projectiles[0]
    if (!p) continue
    if (met < 0 && !p.bounces && Math.hypot(p.vx, p.vz) < tools.charge.speed / 2) met = i
    if (world.space.sweep(trace, p.x, p.y, p.z, p.x, p.y, p.z, f, f, f, Blocks.shots).inside) solid++
    heights.push(p.y)
  }
  return { met, burst, solid, nothing, heights }
}

test('a charge drops off somebody who stands still, through no solid, and bursts in time', () => {
  const cases: Case[] = [
    { name: 'chest', z: -4, pitch: -12 },
    { name: 'head', z: -4, pitch: -5 },
    { name: 'point blank', z: -0.7, pitch: 0 },
    { name: 'inside them', z: -0.1, pitch: 0 },
    { name: 'on top of the head', z: -3, pitch: -54, y: 4 },
    { name: 'straight down on the head', z: 0, pitch: -89, y: 4 },
    { name: 'over a step before them', z: -4, pitch: -14, ground: 0.4, boxes: [[[-2, 0, -3.7], [2, 0.4, -3]]] },
    { name: 'they stand on a ledge', z: -4, pitch: 0, stands: 0.4, ground: 0.4, boxes: [[[-2, 0, -6], [2, 0.4, -3.9]]] },
    { name: 'close below a ceiling', z: -4, pitch: -3, boxes: [[[-2, 1.95, -6], [2, 2.2, -1]]] },
    { name: 'a wall at their back', z: -4, pitch: -5, boxes: [[[-2, 0, -5], [2, 4, -4.4]]] },
    ...[0, 0.04, 0.08, 0.12, 0.16].map(m => ({ name: `a beam ${m} m further, just behind the head`, z: -4 - m, pitch: -2.5, boxes: [[[-2, 1.85, -6], [2, 3, -3.9 - m]]] as Box[] })),
  ]
  const wrong: string[] = []
  for (const c of cases) {
    const { met, burst, solid, nothing, heights } = path(c), low = Math.min(...heights.slice(met, met + 90))
    if (met < 0) wrong.push(`${c.name}: it does not meet them`)
    else if (low > (c.ground ?? 0) + 0.2) wrong.push(`${c.name}: met at ${heights[met].toFixed(2)} m and never below ${low.toFixed(2)} m`)
    if (solid) wrong.push(`${c.name}: ${solid} steps inside a solid`)
    if (nothing) wrong.push(`${c.name}: bounces off nothing`)
    if (burst !== tools.charge.life - 1) wrong.push(`${c.name}: bursts in step ${burst}`)
  }
  assert.deepEqual(wrong, [])
})
