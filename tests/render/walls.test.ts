import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BufferAttribute, BufferGeometry, DepthTexture, DoubleSide, Group, Mesh, MeshStandardNodeMaterial, PlaneGeometry, type Object3D } from 'three/webgpu'
import { float } from 'three/tsl'
import { Walls } from '../../src/render/frame/walls.ts'

const drawn = (walls: Walls) => (walls as unknown as { scene: Object3D }).scene.children as Mesh[]
const faces = (walls: Walls) => drawn(walls).reduce((sum, { geometry }) => sum + geometry.index!.count / 3, 0)
const wall = (size: number, change: (material: MeshStandardNodeMaterial, mesh: Mesh) => void = () => {}) => {
  const material = new MeshStandardNodeMaterial(), mesh = new Mesh(new PlaneGeometry(size, size), material)
  change(material, mesh)
  return mesh
}
const collect = (...parts: Object3D[]) => {
  const still = new Group(), walls = new Walls(new DepthTexture(1, 1))
  still.add(...parts)
  still.updateMatrixWorld(true)
  walls.build(still)
  return { still, walls }
}

test('large faces are collected, with corners that are the same bit by bit', () => {
  const corners = new Float32Array([0.1, 0.2, 0.3, 5.7, 0.2, 0.3, 0.1, 9.1, 0.3, 0.1, 0.25, 0.3]), odd = new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(corners, 3)).setIndex([0, 1, 2, 0, 3, 0]), new MeshStandardNodeMaterial())
  const { walls } = collect(odd)
  assert.equal(faces(walls), 1)
  assert.deepEqual([...drawn(walls)[0]!.geometry.attributes.position!.array], [...corners.subarray(0, 9)])
})

test('nothing is collected that has holes, shows what lies behind it, or lies elsewhere than most of the world', () => {
  const { walls } = collect(
    wall(4), wall(3), wall(0.2),
    wall(4, material => { material.transparent = true }), wall(4, material => { material.side = DoubleSide }), wall(4, material => { material.maskNode = float(1).greaterThan(0) as any }),
    wall(4, material => { material.polygonOffset = true }), wall(4, (_, mesh) => { mesh.position.x = 1 }), wall(4, (_, mesh) => { mesh.visible = false })
  )
  assert.equal(faces(walls), 4)
})

test('a wall that is taken away does not stay in the depth', () => {
  const { still, walls } = collect(wall(4), wall(3)), calls: string[] = []
  const renderer = { setRenderTarget: () => {}, render: () => calls.push('render') } as any, camera = { layers: { set: () => {} } } as any
  assert.equal(walls.draw(renderer, camera), true)
  still.children[1]!.visible = false
  assert.equal(walls.draw(renderer, camera), false)
  assert.equal(calls.length, 1)
  walls.build(still)
  assert.equal(walls.draw(renderer, camera), true)
  assert.equal(faces(walls), 2)
})
