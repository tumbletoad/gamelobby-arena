import { strict as assert } from 'node:assert'
import { existsSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { createScene, type Bit } from '../../src/audio/scene.ts'
import { Shape } from '../../src/audio/shape.ts'
import type { Machine, MapSim } from '../../src/map/contract.ts'
import type { Vec } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'

test('single sounds come from their places, never in the same rhythm and only nearby', () => {
  const heard: { id: string; t: number; x: number }[] = [], places = [{ x: 0, y: 0, z: 0 }, { x: 8, y: 0, z: 0 }, { x: 300, y: 0, z: 0 }]
  let t = 0
  const machine: Machine = { poses: [], water: [0] }
  const scene = createScene({ play: (id, params) => { heard.push({ id, t, x: params!.position!.x }) } }, [
    { id: 'drop', at: places, every: [1, 9] }, { id: 'far', at: places[2], every: [1, 2] }, { id: 'valve', at: places[0], every: [1, 2], when: now => now.water[0] === 0 },
  ], () => machine, createRandom(5))
  for (; t < 400; t += 1 / 60) { machine.water[0] = t < 100 ? 0 : 1; scene.update({ x: 2, y: 1.6, z: 0 }, 1 / 60) }
  const drops = heard.filter(h => h.id === 'drop'), pauses = drops.slice(1).map((h, i) => h.t - drops[i].t)
  assert.ok(drops.length > 60 && pauses.every(p => p > .9 && p < 9.1))
  assert.ok(new Set(pauses.map(p => p.toFixed(1))).size > 25)
  assert.ok(drops.every((h, i) => h.x < 100 && (i === 0 || h.x !== drops[i - 1].x)))
  assert.ok(!heard.some(h => h.id === 'far') && heard.some(h => h.id === 'valve') && !heard.some(h => h.id === 'valve' && h.t > 103))
})

test('a long frame does not set off everything at once', () => {
  let count = 0
  const scene = createScene({ play() { count++ } }, Array.from({ length: 20 }, () => ({ id: 'drop', at: { x: 0, y: 0, z: 0 }, every: [5, 9] as const })), undefined, createRandom(3))
  scene.update({ x: 0, y: 0, z: 0 }, 60)
  assert.ok(count < 4)
})

test('the only place in reach sounds again and again', () => {
  const heard: number[] = []
  const scene = createScene({ play: (_, params) => { heard.push(params!.position!.x) } }, [{ id: 'drop', at: [{ x: 0, y: 0, z: 0 }, { x: 90, y: 0, z: 0 }], every: [1, 2] }], undefined, createRandom(5))
  for (let t = 0; t < 60; t += 1 / 60) scene.update({ x: 2, y: 1.6, z: 0 }, 1 / 60)
  assert.ok(heard.length > 30 && heard.every(x => x === 0))
})

for (const id of readdirSync('maps').filter(id => existsSync(`maps/${id}/sound/index.ts`))) test(`on ${id} nothing sounds from inside a wall, a floor or a machine`, async () => {
  const { sim } = await import(`../../maps/${id}/sim.ts`) as { sim: MapSim }, { createMachineSound } = await import(`../../maps/${id}/sound/index.ts`)
  const shape = new Shape(sim.level), quiet = { update() {}, stop() {} }, inside: string[] = []
  const free = (p: Vec) => [-1, 1].every(s => [[s, 0, 0], [0, s, 0], [0, 0, s]].every(([x, y, z]) => shape.open(p.x, p.y, p.z, p.x + .05 * x, p.y + .05 * y, p.z + .05 * z)))
  let count = 0
  createMachineSound({ play() {}, loop: () => quiet, score() {}, scene(bits: readonly Bit[]) {
    for (const bit of bits) for (const p of Array.isArray(bit.at) ? bit.at as Vec[] : [bit.at as Vec]) { count++; if (!free(p)) inside.push(`${bit.id} at ${p.x}, ${p.y}, ${p.z}`) }
    return quiet
  } }, sim.level, 0)
  assert.ok(count)
  assert.deepEqual(inside, [])
})
