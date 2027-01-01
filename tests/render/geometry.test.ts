import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three/webgpu'
import { facesOf } from '../../src/render/material/greybox.ts'
import { readProbes, writeProbes, type ProbeGrid } from '../../src/render/light/volume.ts'
import { inTurns } from '../../src/render/awake.ts'
import { merge, merging } from '../../src/render/merge.ts'
import type { Solid } from '../../src/sim/solids.ts'

const box = (planes: number[] = []): Solid => ({
  planes: [...planes, 1, 0, 0, 2, -1, 0, 0, 0, 0, 1, 0, 3, 0, -1, 0, 0, 0, 0, 1, 4, 0, 0, -1, 0], faces: 6 + planes.length / 4, min: [0, 0, 0], max: [2, 3, 4], surface: 'concrete', blocks: 7
})
const area = (points: readonly (readonly number[])[]) => {
  const sum = [0, 0, 0]
  for (let i = 2; i < points.length; i++) {
    const a = points[0]!.map((v, k) => points[i - 1]![k]! - v), b = points[0]!.map((v, k) => points[i]![k]! - v)
    for (let k = 0; k < 3; k++) sum[k]! += (a[(k + 1) % 3]! * b[(k + 2) % 3]! - a[(k + 2) % 3]! * b[(k + 1) % 3]!) / 2
  }
  return sum
}

test('a brush becomes closed faces that point outward', () => {
  const s = Math.SQRT1_2
  for (const [solid, faces] of [[box(), 6], [box([s, s, 0, 4 * s]), 7]] as const) {
    const all = facesOf(solid)
    assert.equal(all.length, faces)
    const total = [0, 0, 0]
    for (const { normal, points } of all) {
      const own = area(points)
      assert.ok(own.reduce((sum, v, k) => sum + v * normal[k]!, 0) > 0, 'winding follows the normal')
      own.forEach((v, k) => { total[k]! += v })
    }
    // The areas of a closed body cancel out.
    for (const v of total) assert.ok(Math.abs(v) < 1e-6)
  }
})

test('a probe file keeps its content and refuses damage', () => {
  const grid: ProbeGrid = { size: [2, 3, 4], origin: [-1, 0.5, 2], spacing: [1.5, 1, 2], data: Uint16Array.from({ length: 2 * 3 * 4 * 12 }, (_, i) => i) }
  const file = writeProbes(grid)
  assert.deepEqual(readProbes(file), grid)
  assert.throws(() => readProbes(file.slice(0, -2)))
  assert.throws(() => readProbes(new ArrayBuffer(64)))
})

test('merging keeps every triangle in its place and leaves other materials alone', () => {
  const root = new Group(), a = new MeshBasicMaterial(), b = new MeshBasicMaterial()
  for (let i = 0; i < 10; i++) {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), i % 5 ? a : b)
    mesh.position.set(i * 2, 0, 0)
    if (i === 3) mesh.scale.x = -1
    const holder = new Group()
    holder.position.y = 1
    root.add(holder.add(mesh))
  }
  const box = new Box3().setFromObject(root)
  merge(root, 1000)
  const meshes: Mesh[] = []
  root.traverse(object => { if (object instanceof Mesh) meshes.push(object) })
  assert.equal(meshes.length, 2)
  assert.equal(meshes.reduce((sum, { geometry }) => sum + geometry.index!.count, 0), 360)
  assert.deepEqual(new Box3().setFromObject(root), box)
  // Every triangle still faces the way its normal points, also in the mirrored box.
  const p = [new Vector3(), new Vector3(), new Vector3()], n = new Vector3()
  for (const { geometry } of meshes) for (let i = 0; i < geometry.index!.count; i += 3) {
    p.forEach((point, k) => point.fromBufferAttribute(geometry.getAttribute('position'), geometry.index!.getX(i + k)))
    n.fromBufferAttribute(geometry.getAttribute('normal'), geometry.index!.getX(i))
    assert.ok(p[1]!.sub(p[0]!).cross(p[2]!.sub(p[0]!)).dot(n) > 0)
  }
})

test('a large mesh is cut into blocks that hold every triangle once', () => {
  const root = new Group(), material = new MeshBasicMaterial(), plane = new PlaneGeometry(80, 40, 200, 100)
  root.add(new Mesh(plane, material))
  merge(root)
  const meshes = root.children as Mesh[], seen = new Set<string>()
  assert.ok(meshes.length > 2)
  for (const { geometry } of meshes) {
    const index = geometry.index!, position = geometry.getAttribute('position'), point = new Vector3()
    assert.equal(position, meshes[0]!.geometry.getAttribute('position'), 'all blocks read the same corners')
    assert.ok(index.count / 3 <= 16_000)
    for (let i = 0; i < index.count; i += 3) seen.add([0, 1, 2].map(k => index.getX(i + k)).join())
    for (let i = 0; i < index.count; i++) assert.ok(geometry.boundingSphere!.distanceToPoint(point.fromBufferAttribute(position, index.getX(i))) < 1e-3)
  }
  assert.equal(seen.size, 40_000)
})

test('joining in turns gives the same meshes and leaves the page its turns', async t => {
  const place = () => {
    const root = new Group(), material = new MeshBasicMaterial({ name: 'stone' })
    for (let i = 0; i < 40; i++) {
      const mesh = new Mesh(new PlaneGeometry(10, 10, 60, 60), material)
      mesh.position.set(i % 8 * 10, 0, Math.floor(i / 8) * 10)
      root.add(mesh)
    }
    return root
  }
  const numbers = (root: Group) => (root.children as Mesh[]).map(({ name, geometry }) => [name, ...Object.values(geometry.attributes).map(({ array }) => array), geometry.index!.array])
  const once = place(), slowly = place()
  merge(once)
  let turns = 0, going = true
  const page = () => { turns++; if (going) setImmediate(page) }
  setImmediate(page)
  // Every step takes five milliseconds, on a clock that knows nothing of this computer.
  let now = 0, steps = 0
  t.mock.method(performance, 'now', () => now)
  try { await inTurns(function* () { for (const step of merging(slowly)) { now += 5; steps++; yield step } }()) } finally { going = false }
  // It works for 30 ms at a time.
  assert.ok(steps > 40 && turns > steps / 10, `the page had ${turns} turns in ${steps} steps`)
  assert.ok(once.children.length > 2)
  assert.deepEqual(numbers(slowly), numbers(once))
})
