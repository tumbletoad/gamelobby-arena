// The things in the arena, built from the real files without a renderer.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { type Mesh, MeshBasicMaterial, Texture, Vector3 } from 'three/webgpu'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { createThings, display } from '../../src/client/firstperson/things.ts'
import type { ItemKind } from '../../src/map/contract.ts'
import type { Engine } from '../../src/render/engine.ts'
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

test('A tool on the floor shows its long side to whoever walks around it', () => {
  for (const [seed, name] of tools.entries()) {
    const thing = things.item(name, seed), side = new Vector3(), middle = new Vector3(), tool = thing.root.getObjectByName('lod1')!
    thing.root.position.set(4, 1, -7)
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
  const color = (kind: ItemKind) => {
    let found = ''
    things.item(kind).root.traverse(node => { if (node.userData.tint) found = node.userData.tint.getHexString() })
    return found
  }
  assert.equal(new Set(tools.map(name => color(name))).size, tools.length)
  const supplies = new Set((['health', 'health-large', 'plate', 'charges'] as const).map(color))
  assert.equal(supplies.size, 1)
  assert.ok(!tools.some(name => supplies.has(color(name))))
})

test('A thing that was taken is gone until it returns', () => {
  const thing = things.item('breaker'), body = thing.root.children[1]!
  eye.set(0, 1.7, 2)
  thing.update(1, 0)
  assert.ok(body.visible)
  thing.update(1.1, 9)
  assert.ok(!body.visible)
  thing.update(10, 0); thing.update(11, 0)
  assert.ok(body.visible && Math.abs(body.scale.x - 1) < 0.01)
})

test('A tool grows with the distance, and only a tool', () => {
  const size = (kind: ItemKind, away: number) => { const thing = things.item(kind); eye.set(0, 1.7, away); thing.update(1, 0); thing.update(3, 0); return thing.root.children[1]!.scale.x }
  assert.ok(Math.abs(size('breaker', 3) - 1) < 0.01)
  assert.ok(size('breaker', 15) > 1.15)
  assert.ok(Math.abs(size('breaker', 40) - display.grow.by) < 0.01)
  assert.ok(Math.abs(size('health', 40) - 1) < 0.01)
})

test('Two runners at the Arcs of Sluice see each other over the Piledriver on the bridge', () => {
  const { items } = sluice.level, arcs = items.filter(i => i.kind === 'arc').map(i => i.at), [x, y, z] = items.find(i => i.kind === 'piledriver')!.at
  const point = new Vector3()
  for (const [from, to] of [arcs, [...arcs].reverse()]) {
    const thing = things.item('piledriver'), away = Math.hypot(to![0] - from![0], to![2] - from![2]), dx = (to![0] - from![0]) / away, dz = (to![2] - from![2]) / away
    thing.root.position.set(x, y, z)
    eye.set(from![0], from![1] + 1.62, from![2])
    let hidden = -Infinity, lowest = Infinity
    for (let t = 1; t < 16; t += 0.05) {
      thing.update(t, 0)
      thing.root.updateMatrixWorld(true)
      thing.root.children[1]!.traverse(node => {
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
