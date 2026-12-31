import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { BoxGeometry, Color, DataTexture, InstancedMesh, Matrix4, Mesh, RenderObjectRefreshType, RenderTarget, type BufferAttribute, type Object3D } from 'three/webgpu'
import { float, texture, uv } from 'three/tsl'
import { open } from './device.ts'
import { previousModel } from '../../src/render/frame/motion.ts'

const ALL = RenderObjectRefreshType.FULL

/**
 * The real engine with things that are drawn picture by picture. Whatever is spared in one of them is worked out again after it, and nothing may differ.
 * That also notes where each thing stood, so `judge` is off where this is what counts.
 */
async function stage(t: TestContext, judge = true) {
  const engine = await open('medium')
  t.after(() => engine.dispose())
  const { renderer } = engine as any, nodes = renderer._nodes, own = nodes.needsRefresh as (part: any) => number
  const told = new Map<Object3D, number[]>(), before = new Map<Object3D, number[]>(), parts = new Map<Object3D, any>()
  let spared: any[] = []
  nodes.needsRefresh = function (part: any) {
    const kind = own.call(this, part)
    if (kind !== ALL) spared.push(part)
    if (part.material.isMeshStandardNodeMaterial) { told.set(part.object, [...told.get(part.object) ?? [], kind]); parts.set(part.object, part) }
    return kind
  }
  const { updateForRender } = nodes
  nodes.updateForRender = function (part: any) { updateForRender.call(this, part); if (part.material.isMeshStandardNodeMaterial) before.set(part.object, [...previousModel.value.elements]) }
  const view = { x: 0, y: 1, z: 6, yaw: 0, pitch: 0, roll: 0, fov: 90 } as any
  const thing = (look: object = {}) => {
    const mesh = new Mesh(new BoxGeometry(), Object.assign(engine.materials.lit({ color: '#808080' }), look) as any)
    mesh.castShadow = true
    engine.scene.add(mesh)
    return mesh
  }
  /** Draws pictures and answers for each whether this thing was written. */
  const show = (thing: Object3D, pictures = 1) => Array.from({ length: pictures }, () => {
    told.clear(); before.clear(); spared = []
    engine.render(view, 1 / 60)
    if (judge) for (const part of spared) {
      nodes.updateForRender.call(nodes, part)
      for (const { bindings } of part.getBindings()) for (const binding of bindings) {
        const { texture } = binding, where = `${part.material.name || part.material.type}: ${binding.name} was left as it was`
        if (binding.isSampledTexture) assert.ok(texture === binding.textureNode.value && renderer._textures.get(texture).version === texture.version, where)
        else if (binding.isNodeUniformsGroup && !binding.groupNode.shared) assert.equal(binding.update(), false, where)
      }
    }
    return (told.get(thing) ?? []).some(kind => kind === ALL)
  })
  /** The textures that the card has for this thing. */
  const held = (thing: Object3D): unknown[] => parts.get(thing).getBindings().flatMap((group: any) => group.bindings).filter((binding: any) => binding.isSampledTexture)
    .map(({ texture }: any) => texture).filter((texture: any) => texture && renderer._textures.has(texture) && renderer._textures.get(texture).version === texture.version)
  return { engine, renderer, thing, show, held, before, spared: () => spared }
}
const paint = () => { const map = new DataTexture(new Uint8Array(16).fill(200), 2, 2); map.needsUpdate = true; return map }
const rests = (list: boolean[]) => assert.deepEqual(list, list.map(() => false))

test('what stands still is written until the smoothing knows that, and not again', async t => {
  const { thing, show, spared } = await stage(t), box = thing()
  assert.deepEqual(show(box, 6), [true, true, true, true, false, false])
  assert.ok(spared().some(part => part.object === box && part.material !== box.material), 'its shadow is written again')
})

test('a thing that begins to move is seen to come from where it stood', async t => {
  const { thing, show, before } = await stage(t, false)
  // The first thing of a program brings the numbers for all, so the one that counts comes second.
  const other = thing(), box = thing()
  box.material = other.material
  show(box, 12)
  box.position.x = 2
  assert.deepEqual(show(box), [true])
  assert.equal(before.get(box)![12], 0)
  assert.deepEqual(show(box, 5), [true, true, true, false, false])
  // Out of sight and elsewhere meanwhile, it has no past.
  box.visible = false
  show(box, 3)
  box.position.x = 1
  box.visible = true
  assert.deepEqual(show(box), [true])
  assert.equal(before.get(box)![12], 1)
})

test('many at once rest as well, until one of them moves', async t => {
  const { engine, thing, show } = await stage(t), many = new InstancedMesh(new BoxGeometry(), thing().material, 40)
  for (let i = 0; i < many.count; i++) many.setMatrixAt(i, new Matrix4().setPosition(i / 10 - 2, 0, 0))
  engine.scene.add(many)
  assert.deepEqual(show(many, 6), [true, true, true, true, false, false])
  many.setMatrixAt(3, new Matrix4().setPosition(0, 1, 0))
  many.instanceMatrix.needsUpdate = true
  assert.deepEqual(show(many, 6), [true, true, true, true, false, false])
})

test('another look or shape is written at once', async t => {
  const { engine, thing, show } = await stage(t), box = thing({ map: paint() }), material = box.material as any
  show(box, 8)
  for (const [name, change] of Object.entries({
    colour: () => material.color.set('#ff0000'),
    'another colour': () => { material.color = new Color('#00ff00') },
    roughness: () => { material.roughness = 0.3 },
    picture: () => { material.map = paint() },
    'content of a picture': () => { material.map.needsUpdate = true },
    'place of a picture': () => { material.map.offset.x = 0.25 },
    corners: () => { (box.geometry.attributes.position as BufferAttribute).needsUpdate = true },
    shape: () => { box.geometry = new BoxGeometry(2, 2, 2) },
    size: () => engine.resize(80, 60),
  })) {
    change()
    assert.deepEqual(show(box), [true], name)
    show(box, 4)
    rests(show(box, 2))
  }
})

test('a picture that was disposed and is used again comes back on every thing', async t => {
  const { renderer, thing, show, held } = await stage(t, false), map = paint(), first = thing({ map }), second = thing()
  second.material = first.material
  show(second, 8)
  map.dispose()
  assert.deepEqual(show(second), [true])
  for (const box of [first, second]) assert.ok(held(box).includes(map))
  rests(show(second, 2))
  // A target that is drawn into again after it was given back has the same pictures, too.
  const target = new RenderTarget(4, 4)
  ;(first.material as any).map = target.texture
  renderer.initRenderTarget(target)
  show(second, 8)
  target.dispose()
  assert.deepEqual(show(second), [true])
  for (const box of [first, second]) assert.ok(held(box).includes(target.texture))
})

test('a picture that is chosen anew for each thing or picture is asked for every time', async t => {
  type Pick = () => DataTexture
  const ways: Record<string, (map: DataTexture, pick: Pick) => any> = {
    'for each thing': (map, pick) => (texture(map) as any).onObjectUpdate(pick),
    'for each picture': (map, pick) => (texture(map) as any).onRenderUpdate(pick),
    'by a node that reads it at a place': (map, pick) => (texture(map).sample(uv()) as any).onObjectUpdate(pick),
    'by a node that reads one of its sizes': (map, pick) => (texture(map).level(float(0)) as any).onRenderUpdate(pick),
    'by the second of two nodes that read it': (map, pick) => { const base = texture(map) as any; return base.sample(uv()).add(base.level(float(0)).onObjectUpdate(pick)) }
  }
  for (const [way, node] of Object.entries(ways)) {
    const { thing, show, held } = await stage(t, false), [one, other] = [paint(), paint()]
    let now = one
    const first = thing({ colorNode: node(one, () => now).rgb }), second = thing()
    second.material = first.material
    show(second, 8)
    now = other
    show(second)
    for (const box of [first, second]) assert.ok(held(box).includes(other) && !held(box).includes(one), way)
  }
})
