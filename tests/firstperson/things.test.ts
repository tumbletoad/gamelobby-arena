// The things in the arena, built from the real files without a renderer.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { InstancedMesh, Matrix4, type Mesh, MeshBasicMaterial, type Object3D, Texture, Vector3 } from 'three/webgpu'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { createThings, display } from '../../src/client/firstperson/things.ts'
import type { ItemKind } from '../../src/map/contract.ts'
import type { Engine } from '../../src/render/engine.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { sim as counterweight } from '../../maps/counterweight/sim.ts'
import { sim as heliostat } from '../../maps/heliostat/sim.ts'
import { sim as sluice } from '../../maps/sluice/sim.ts'

const tools = Object.keys(display.tool) as (keyof typeof display.tool)[]
const file = (path: string) => readFileSync(new URL('../../assets/' + path, import.meta.url))
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), eye = new Vector3()
loader.register(() => ({ name: 'KHR_texture_basisu', loadTexture: () => Promise.resolve(new Texture()) }) as any)
const engine = {
  light: { air: { eye: { value: eye } } },
  assets: { data: async () => JSON.parse(file('tools/grips.json').toString()), model: (data: ArrayBuffer) => loader.parseAsync(data, '') },
  materials: { adopt() {}, glass: () => new MeshBasicMaterial({ transparent: true }), lit: () => new MeshBasicMaterial() },
} as unknown as Engine
const things = await createThings(engine, async path => { const data = file(path); return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer })

/** One thing alone. `left` counts seconds. */
function one(kind: ItemKind, seed = 0, at: [number, number, number] = [0, 0, 0]) {
  const { root, update } = things.lay([{ kind, at, seed }])
  return { root, body: () => root.getObjectByName(kind)!.children[0]!, update: (time: number, left: number) => update(time, [{ wait: left * TICK }]) }
}
const drawn = (root: Object3D) => { const found: InstancedMesh[] = []; root.traverse(node => { if (node instanceof InstancedMesh) found.push(node) }); return found }
const ringOf = (root: Object3D) => drawn(root).find(mesh => mesh.geometry.attributes.gauge)!
const slotOf = (mesh: InstancedMesh, i: number) => { const at = new Matrix4(); mesh.getMatrixAt(i, at); return at }

test('A tool on the floor shows its long side to whoever walks around it', () => {
  for (const [seed, name] of tools.entries()) {
    const thing = one(name, seed, [4, 1, -7]), side = new Vector3(), middle = new Vector3(), tool = thing.root.getObjectByName('lod1')!
    let least = 1
    for (let t = 0; t < 20; t += 1 / 60) {
      // Somebody runs around it at full speed, 5 m away.
      eye.set(4 + Math.sin(t * 1.62) * 5, 2.6, -7 + Math.cos(t * 1.62) * 5)
      thing.update(100 + t, 0)
      thing.root.updateMatrixWorld(true)
      side.setFromMatrixColumn(tool.matrixWorld, 0).normalize()
      middle.set(eye.x - 4, 0, eye.z + 7).normalize()
      least = Math.min(least, Math.abs(side.dot(middle)))
    }
    assert.ok(least > 0.6, `${name}: at worst ${(least * 100).toFixed(0)}% of its length shows`)
  }
})

test('Each tool has its own colour on the floor, and supplies share one', () => {
  const color = (kind: ItemKind) => { const { gauge } = ringOf(one(kind).root).geometry.attributes; return [gauge!.getX(0), gauge!.getY(0), gauge!.getZ(0)].join() }
  assert.equal(new Set(tools.map(name => color(name))).size, tools.length)
  const supplies = new Set((['health', 'health-large', 'plate', 'charges'] as const).map(color))
  assert.equal(supplies.size, 1)
  assert.ok(!tools.some(name => supplies.has(color(name))))
})

test('A thing that was taken is gone until it returns', () => {
  const thing = one('breaker'), body = thing.body()
  eye.set(0, 1.7, 2)
  thing.update(1, 0)
  assert.ok(body.visible)
  thing.update(1.1, 9)
  assert.ok(!body.visible)
  thing.update(10, 0); thing.update(11, 0)
  assert.ok(body.visible && Math.abs(body.scale.x - 1) < 0.01)
})

test('Supplies that were taken shrink to nothing where they come up again, and only theirs', () => {
  const at: [number, number, number][] = [[3, 1, 2], [-6, 0, 9]], { root, update } = things.lay(at.map(at => ({ kind: 'health', at }))), parts = drawn(root).filter(mesh => !mesh.frustumCulled)
  assert.equal(parts.length, 3)
  const size = (i: number) => parts.map(mesh => slotOf(mesh, i).getMaxScaleOnAxis()), height = (i: number) => new Vector3().setFromMatrixPosition(slotOf(parts[0]!, i)).y - at[i]![1]
  update(1, [{ wait: 0 }, { wait: 0 }]); update(2, [{ wait: 0 }, { wait: 0 }])
  for (const i of [0, 1]) for (const s of size(i)) assert.ok(Math.abs(s - 1) < 1e-5)
  update(2.1, [{ wait: 9 }, { wait: 0 }])
  assert.ok(size(0).every(s => s < 2e-4) && size(1).every(s => Math.abs(s - 1) < 1e-5))
  const low = height(0)
  update(9, [{ wait: 0 }, { wait: -1 }])
  assert.ok(Math.abs(height(0) - low) < display.float + 0.01, 'it comes up where it waited')
  update(10, [{ wait: 0 }, { wait: 0 }])
  assert.ok(size(0).every(s => Math.abs(s - 1) < 1e-5))
})

test('What keeps its place is written once, and what moves once per picture', () => {
  const items = sluice.level.items, { root, update } = things.lay(items), all = drawn(root), ring = ringOf(root), { gauge } = ring.geometry.attributes, waits = items.map(() => ({ wait: 0 }))
  const versions = () => all.map(mesh => mesh.instanceMatrix.version), fill = (i: number) => gauge!.getW(i), before = versions(), first = (gauge as any).version
  for (let i = 1; i <= 10; i++) update(i / 60, waits)
  assert.deepEqual(versions(), all.map((mesh, i) => before[i]! + (mesh.frustumCulled ? 0 : 10)))
  assert.equal((gauge as any).version, first, 'nothing was taken')
  waits[3]!.wait = 60
  update(1, waits); update(1, waits)
  assert.equal((gauge as any).version, first + 1)
  assert.ok(fill(3) < 1 && fill(2) === 2)
  waits[3]!.wait = -1
  update(2, waits)
  assert.ok(fill(3) < 1, 'nobody knows, so it keeps its look')
})

test('However much lies on a map, equal parts are one draw, and the plates one for each quarter of the map', () => {
  for (const { id, level: { items } } of [sluice, heliostat, counterweight]) {
    const { root } = things.lay(items), all = drawn(root), kinds = new Set(items.map(item => item.kind).filter(kind => !(kind in display.tool)))
    const parts = { health: 3, 'health-large': 3, plate: 2, charges: 2 } as Record<string, number>
    assert.equal(all.length, 5 + [...kinds].reduce((sum, kind) => sum + parts[kind]!, 0), id)
    const plates = all.filter(mesh => mesh.name.startsWith('markerbody')), spots = plates.flatMap(mesh => Array.from({ length: mesh.count }, (_, i) => new Vector3().setFromMatrixPosition(slotOf(mesh, i))))
    assert.equal(plates.length, 4)
    assert.equal(spots.length, items.length)
    for (const { at } of items) assert.equal(spots.filter(spot => spot.distanceTo(new Vector3(...at)) < 1e-4).length, 1, `${id}: one plate under each thing`)
    assert.ok([...plates, ringOf(root)].every(mesh => !mesh.castShadow && mesh.frustumCulled), 'plates and rings throw no shadow and are left out of sight')
  }
})

test('A tool grows with the distance, and only a tool', () => {
  const size = (kind: ItemKind, away: number) => {
    const thing = one(kind)
    eye.set(0, 1.7, away); thing.update(1, 0); thing.update(3, 0)
    return kind in display.tool ? thing.body().scale.x : slotOf(drawn(thing.root).find(mesh => !mesh.frustumCulled)!, 0).getMaxScaleOnAxis()
  }
  assert.ok(Math.abs(size('breaker', 3) - 1) < 0.01)
  assert.ok(size('breaker', 15) > 1.15)
  assert.ok(Math.abs(size('breaker', 40) - display.grow.by) < 0.01)
  assert.ok(Math.abs(size('health', 40) - 1) < 0.01)
})

test('Two runners at the Arcs of Sluice see each other over the Piledriver on the bridge', () => {
  const { items } = sluice.level, arcs = items.filter(i => i.kind === 'arc').map(i => i.at), [x, y, z] = items.find(i => i.kind === 'piledriver')!.at
  const point = new Vector3()
  for (const [from, to] of [arcs, [...arcs].reverse()]) {
    const thing = one('piledriver', 0, [x, y, z]), away = Math.hypot(to![0] - from![0], to![2] - from![2]), dx = (to![0] - from![0]) / away, dz = (to![2] - from![2]) / away
    eye.set(from![0], from![1] + 1.62, from![2])
    let hidden = -Infinity, lowest = Infinity
    for (let t = 1; t < 16; t += 0.05) {
      thing.update(t, 0)
      thing.root.updateMatrixWorld(true)
      thing.body().traverse(node => {
        const spots = (node as Mesh).geometry?.attributes.position
        for (let i = 0; spots && i < spots.count; i += 3) {
          point.fromBufferAttribute(spots, i).applyMatrix4(node.matrixWorld)
          lowest = Math.min(lowest, point.y - y)
          point.sub(eye)
          // Where the line past this point meets the runner on the other side.
          hidden = Math.max(hidden, 1.62 + point.y * away / (point.x * dx + point.z * dz))
        }
      })
    }
    assert.ok(hidden < 0.5, `it hides the other one up to ${hidden.toFixed(2)} m`)
    assert.ok(lowest > 0.1, `it floats ${lowest.toFixed(2)} m over the floor`)
  }
})
