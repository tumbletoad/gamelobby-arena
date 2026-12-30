// The light of smoke. The processor asks the walls of the simulation, and one soft slope goes through the answers.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LevelBuilder } from '../../src/map/build.ts'
import { Sun } from '../../src/render/effects/sun.ts'
import type { Surface } from '../../src/sim/solids.ts'
import { Blocks } from '../../src/sim/solids.ts'
import { Space } from '../../src/sim/space.ts'

/** A floor, and a roof five metres above one half of it. The sun stands straight above. */
function stand(surface: Surface = 'concrete', blocks: number = Blocks.all) {
  const b = new LevelBuilder()
  b.box([-20, -1, -20], [20, 0, 20])
  b.box([-20, 5, -20], [0, 5.2, 20], { surface, blocks })
  b.spawn([10, 0, 0], 0)
  const sun = new Sun({ x: 0, y: 1, z: 0 })
  sun.space = new Space(b.finish(-30))
  return sun
}
const near = (value: number, wanted: number, off: number, what: string) => assert.ok(Math.abs(value - wanted) <= off, `${what}: ${value.toFixed(3)} instead of ${wanted}`)

test('Smoke is bright in the open and dark under a roof', () => {
  const sun = stand()
  assert.equal(sun.at(6, 1, 0), 1)
  assert.equal(sun.at(-6, 1, 0), 0)
})

test('A grating takes half of the sun and glass nothing, whether they block sight or not', () => {
  for (const blocks of [Blocks.all, Blocks.runners | Blocks.shots]) assert.equal(stand('grate', blocks).at(-6, 1, 0), 0.5)
  for (const blocks of [Blocks.all, Blocks.runners | Blocks.shots]) assert.equal(stand('glass', blocks).at(-6, 1, 0), 1)
})

test('A trail asks one point: half light under a grating, and no answer inside a wall', () => {
  const sun = stand('grate')
  assert.equal(sun.point(-6, 1, 0), 0.5)
  assert.equal(sun.point(6, 1, 0), 1)
  assert.ok(sun.point(6, -0.5, 0) < 0)
  assert.ok(sun.asked <= 6, `${sun.asked} rays`)
})

test('A mirror that stands in the sun throws a shadow, and a window does not', () => {
  for (const [blocks, light] of [[Blocks.all, 0], [Blocks.runners | Blocks.shots, 1]] as const) {
    const b = new LevelBuilder()
    b.box([-20, -1, -20], [20, 0, 20])
    b.box([-2, 0, -4], [2, 8, -3.8], { surface: 'glass', blocks })
    b.spawn([10, 0, 0], 0)
    const sun = new Sun({ x: 0, y: 0.6, z: -0.8 })
    sun.space = new Space(b.finish(-30))
    assert.equal(sun.at(0, 1, 0), light)
  }
})

test('The edge of a roof draws no line through a blast', () => {
  const sun = stand()
  sun.burst(0, 0.7, 0, 1.3)
  let before = sun.at(-2, 0.7, 0)
  near(before, 0, 0.15, 'far under the roof')
  near(sun.at(0, 0.7, 0), 0.5, 0.1, 'at the edge')
  near(sun.at(2, 0.7, 0), 1, 0.15, 'far outside')
  for (let x = -1.9; x <= 2; x += 0.1) {
    const now = sun.at(x, 0.7, 0)
    assert.ok(now >= before - 1e-9 && now - before < 0.08, `a step of ${(now - before).toFixed(3)} at ${x.toFixed(1)}`)
    before = now
  }
})

test('Points inside the floor do not make a blast on it darker', () => {
  const sun = stand()
  sun.burst(8, 0.2, 0, 1.3)
  for (const [x, y, z] of [[8, 0.2, 0], [9, 0.1, 1], [7, 1.5, -1]] as const) assert.equal(sun.at(x, y, z), 1)
})

test('A burst asks once, and long fire at one place asks four times a second', () => {
  const sun = stand()
  sun.burst(0, 0.7, 0, 1.3)
  const asked = sun.asked
  assert.ok(asked <= 36, `${asked} rays for a blast`)
  for (let i = 0; i < 60; i++) sun.at(Math.sin(i) * 1.8, 0.7, Math.cos(i) * 0.8)
  assert.equal(sun.asked, asked)
  for (sun.time = 1; sun.time < 3; sun.time += 1 / 60) sun.at(12, 1, 3)
  assert.ok(sun.asked - asked <= 9 * 12, `${sun.asked - asked} rays in two seconds`)
})

test('Many bursts in one picture share the cost and still find the shade', () => {
  const sun = stand(), places = [[-8, 0], [8, 0], [-8, 8], [8, 8]] as const
  for (const [x, z] of places) sun.burst(x, 0.7, z, 1.3)
  assert.ok(sun.asked <= 72, `${sun.asked} rays for four`)
  const asked = sun.asked
  sun.burst(8.5, 0.7, 0.5, 1.3)
  assert.equal(sun.asked, asked, 'one beside another asks nothing')
  for (const [x, z] of places) assert.equal(sun.at(x, 0.7, z), x < 0 ? 0 : 1)
  sun.burst(0, 0.7, -8, 1.3)
  near(sun.at(0, 0.7, -8), 0.5, 0.26, 'the edge, with four points')
})

test('A question from a later moment or an earlier one gets a new answer', () => {
  const sun = stand()
  sun.time = 10; sun.at(5, 1, 0)
  const asked = sun.asked
  sun.time = 2; sun.at(5, 1, 0)
  assert.ok(sun.asked > asked)
})
