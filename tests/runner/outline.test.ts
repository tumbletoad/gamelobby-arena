// The few places that tell where the drawn figure ends reach as far as the armour does, whatever the runner does and however coarse the level that the picture shows.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRunner } from '../../src/sim/runner.ts'
import type { Frame } from '../../src/net/client.ts'
import type { View } from '../../src/render/engine.ts'
import { Outline } from '../../src/render/runner/outline.ts'
import { bodies } from './crew.ts'
import { anatomyOf, bend, load } from './load.ts'
import { boneOf, corners, ends, hidden, ways } from './outline.ts'
import { moments } from './play.ts'

const { source, shapes } = await load('runner'), anatomy = anatomyOf(source)
const levels = [0, 1, 2, 3].map(n => ['body', 'arms'].map(kind => shapes.find(s => s.name === `${kind}_${n}`)!))
/** What a model has of a mesh, from plain numbers. */
const geometry = (name: string) => {
  const { at, joints, weights } = levels[0]!.find(s => s.name === name)!, four = (list: ArrayLike<number>) => ({ getComponent: (i: number, k: number) => list[i * 4 + k]! })
  return { attributes: { position: { getX: (i: number) => at[i * 3]!, getY: (i: number) => at[i * 3 + 1]!, getZ: (i: number) => at[i * 3 + 2]! }, skinIndex: four(joints), skinWeight: four(weights) } } as never
}
const outline = new Outline(anatomy.bones, geometry)
/** Metres that a level may lie inside the places: no more than two points of the picture where that level is shown. */
const BEYOND = [0.0001, 0.008, 0.016, 0.02]

test('The places miss no more than 9 mm of the helmet and 2.5 cm of anything else, in all levels and in moments that did not choose them', () => {
  let seen = 0, helmet = 0, rest = 0
  const beyond = [0, 0, 0, 0]
  for (const [name, matrices] of moments(anatomy, 53, 1)) {
    const { far } = ends([outline.place(matrices, 0, 0, 0, 0)])
    levels.forEach((level, n) => {
      const all = ends(level.map(s => bend(s, matrices)))
      for (let w = 0; w < ways.length; w++) {
        const miss = all.far[w]! - far[w]!, head = boneOf(level[all.list[w]!]!, all.who[w]!) === anatomy.head
        seen++
        if (head) helmet = Math.max(helmet, miss); else rest = Math.max(rest, miss)
        beyond[n] = Math.max(beyond[n]!, -miss)
        assert.ok(miss <= (head ? 0.009 : 0.025), `${name}: ${miss * 1000} mm of level ${n} ${head ? 'at the helmet' : ''} towards ${ways[w]}`)
        assert.ok(-miss <= BEYOND[n]!, `${name}: ${-miss * 1000} mm beyond level ${n} towards ${ways[w]}`)
      }
    })
  }
  assert.ok(seen > 150000 && helmet > 0.002 && rest > 0.005, `${seen} ${helmet} ${rest} ${beyond}`)
})

test('No corner between two edges shows more than 6 cm of armour without one of the places, in moments and corners that did not choose them', () => {
  let seen = 0, most = 0
  for (const [name, matrices] of moments(anatomy, 311, 2)) {
    const at = Float32Array.from(levels[0]!.flatMap(s => [...bend(s, matrices)])), places = outline.place(matrices, 0, 0, 0, 0)
    for (const corner of corners(2, seen * 0.381)) {
      const { far } = hidden(at, places, corner)
      seen++; most = Math.max(most, far)
      assert.ok(far <= 0.06, `${name}: ${far * 1000} mm past the edges ${corner}`)
    }
  }
  assert.ok(seen > 9000 && most > 0.03, `${seen} ${most}`)
})

test('The first places lie inside the armour, so whoever sees one of them sees armour', () => {
  let seen = 0
  for (const [name, matrices] of moments(anatomy, 47, 2)) {
    const places = outline.place(matrices, 0, 0, 0, 0), bent = levels[0]!.map(s => bend(s, matrices))
    for (let p = 0; p < 3; p++) for (let w = 0; w < ways.length; w += 25) {
      const way = ways[w]!, [x, y, z] = [places[p * 3]!, places[p * 3 + 1]!, places[p * 3 + 2]!]
      seen++
      assert.ok(bent.some((at, n) => meets(at, levels[0]![n]!.index, x, y, z, way)), `${name}: place ${p} is open towards ${way}`)
    }
  }
  assert.ok(seen > 2000, String(seen))
})
/** True when a look from a place in some way meets a triangle. */
function meets(at: Float32Array, index: Uint32Array, x: number, y: number, z: number, [dx, dy, dz]: readonly [number, number, number]) {
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t]! * 3, b = index[t + 1]! * 3, c = index[t + 2]! * 3
    const ux = at[b]! - at[a]!, uy = at[b + 1]! - at[a + 1]!, uz = at[b + 2]! - at[a + 2]!, vx = at[c]! - at[a]!, vy = at[c + 1]! - at[a + 1]!, vz = at[c + 2]! - at[a + 2]!
    const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx, det = ux * px + uy * py + uz * pz
    if (Math.abs(det) < 1e-14) continue
    const sx = x - at[a]!, sy = y - at[a + 1]!, sz = z - at[a + 2]!, u = (sx * px + sy * py + sz * pz) / det
    if (u < 0 || u > 1) continue
    const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = (dx * qx + dy * qy + dz * qz) / det
    if (v >= 0 && u + v <= 1 && (vx * qx + vy * qy + vz * qz) / det > 0) return true
  }
  return false
}

test('A body in the world has its places on its armour, wherever it stands and however it is turned', async () => {
  const crew = await bodies(2), runners = [0, 1].map(i => Object.assign(createRunner(i, -1), { alive: true, grounded: true })), view = { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, fov: 1.7, zoom: 1 } as View
  assert.equal(crew.outline(1), null, 'nothing before the first picture')
  for (const [x, y, z, yaw] of [[3, 1, -8, 0], [-5, -2, 7, 20000], [12, 4, 9, 45000]] as const) {
    Object.assign(runners[1]!, { x, y, z, yaw })
    crew.update({ self: runners[0], runners, projectiles: [], dt: 1 / 60, time: 10 + x, tick: 1200, liveFrom: 0, phase: 'live', outcome: null, space: { water: () => -Infinity, sweep: (out: object) => Object.assign(out, { t: 1, inside: false }), sees: () => true, level: { floor: -50, min: [0, 0, 0] } } } as unknown as Frame, view)
    const places = crew.outline(1)!, { at } = crew.armour(1)
    for (let i = 9; i < places.length; i += 3) {
      let miss = 9
      for (let k = 0; k < at.length; k += 3) miss = Math.min(miss, Math.abs(at[k]! - places[i]!) + Math.abs(at[k + 1]! - places[i + 1]!) + Math.abs(at[k + 2]! - places[i + 2]!))
      assert.ok(miss < 1e-4, `place ${i / 3} is ${miss} away from the armour at ${x}`)
    }
  }
  crew.update({ self: runners[0], runners: [runners[0]], projectiles: [], dt: 1 / 60, time: 30, tick: 3600, liveFrom: 0, phase: 'live', outcome: null, space: { water: () => -Infinity } } as unknown as Frame, view)
  assert.equal(crew.outline(1), null, 'and none of somebody whom the picture does not have')
})
