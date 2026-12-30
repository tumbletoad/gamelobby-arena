import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three/webgpu'
import { LevelBuilder } from '../../src/map/build.ts'
import type { Frame } from '../../src/net/client.ts'
import { cuts, forge, type Plate } from '../../src/render/effects/armour.ts'
import type { Kit } from '../../src/render/effects/kit.ts'
import { Runners } from '../../src/render/effects/runners.ts'
import type { SpriteLook } from '../../src/render/effects/sprites.ts'
import { bubble, froth } from '../../src/render/effects/strike.ts'
import { tumbler, type Tumbler } from '../../src/render/effects/tumble.ts'
import { Space } from '../../src/sim/space.ts'

const BLOCK = 1, air = [bubble.cells, froth.cells]

/** Somebody dies half a metre from a block, in a pool with its surface at `height`. */
function die(height: number, water: number, cause: string) {
  const b = new LevelBuilder()
  b.box([-10, -1, -10], [10, 0, 10]); b.box([BLOCK, 0, -10], [BLOCK + 1, 4, 10]); b.water('pool', [-10, 0, -10], [10, 6, 10])
  const space = new Space(b.finish(-20))
  space.machine.water[0] = height
  const plates: Tumbler[] = [], drops: { look: SpriteLook; y: number; vy: number; after: number }[] = [], shining: string[] = []
  const kit = {
    time: 1, wears: [[1, 1, 1], [1, 1, 1]], eye: new Vector3(-3, 1.6, 0), space, options: { self: 0 },
    floor: () => 0, away: () => 3, flash: () => shining.push('light'), shields: { drop() {} }, rings: { add() {} }, bits: { add: () => shining.push('bit'), spray: () => shining.push('bit') },
    armour: { take(plate: Plate) { const t = tumbler(forge(cuts[plate]).mould); plates.push(t); return t } },
    sprites: { add(look: SpriteLook, _x: number, y: number, _z: number, _vx: number, vy: number, _vz: number, _scale: number, _tint: unknown, after = 0) { drops.push({ look, y, vy, after }) }, spray(look: SpriteLook) { drops.push({ look, y: 0, vy: 0, after: 0 }) } },
  }
  const r = { slot: 1, alive: false, x: BLOCK - 0.4, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, eye: 1.62, water }
  new Runners(kit as unknown as Kit).death({ type: 'death', slot: 1, cause, vx: 6, vy: 2, vz: 0 } as never, { runners: [r], space } as unknown as Frame)
  return { plates, drops, shining }
}
const pace = (t: Tumbler) => Math.hypot(t.vx, t.vy, t.vz)

test('Under water a few plates let go without a throw, and only bubbles rise, up to the surface', () => {
  for (const [water, cause] of [[3, 'water'], [2, 'water'], [3, 'riveter']] as const) {
    const height = 3, { plates, drops, shining } = die(height, water, cause)
    assert.ok(plates.length >= 3 && plates.length <= 5, `${plates.length} plates`)
    assert.ok(plates.every(t => pace(t) < 0.8), `thrown at ${Math.max(...plates.map(pace))} m/s`)
    assert.ok(drops.length > 30 && drops.every(d => air.includes(d.look.cells) && !d.look.heat), 'nothing but bubbles')
    assert.ok(drops.some(d => d.after > 1.5) && drops.filter(d => d.after < 0.3).length > drops.length / 4, 'a gush that runs out')
    for (const { look, y, vy } of drops) {
      const t = look.life[1], went = (1 - Math.exp(-look.drag! * t)) / look.drag!, top = y + vy * went - look.fall! * (t - went) / look.drag!
      assert.ok(top < height + 0.12, `a bubble rises to ${top - height} m above the water`)
    }
    assert.deepEqual(shining, [])
  }
})

test('In the air the plates fly off, but none begins inside the block', () => {
  const { plates, drops } = die(-Infinity, 0, 'riveter')
  assert.ok(plates.length > 8 && plates.some(t => pace(t) > 3))
  assert.ok(plates.every(t => t.x < BLOCK - 0.07), `at ${Math.max(...plates.map(t => t.x))} m`)
  assert.ok(drops.every(d => !air.includes(d.look.cells)), 'sparks and soot')
})
