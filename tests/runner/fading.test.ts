// The shaders behind runners right before the eye. Two real runners with tools, put together by the loading of the game, stand at different distances. Every draw is asked for the
// numbers that it really got, in the first picture after a change. The engine has got everything ready before that, so no change makes it build or compile anything.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { during, test } from '../render/clock.ts'
import { BoxGeometry, Color, DataTexture, Mesh, type Object3D } from 'three/webgpu'
import { open } from '../render/device.ts'
import type { Assets } from '../../src/render/assets.ts'
import { flat, stopped, veiled } from '../../src/render/material/runner.ts'
import { Runners } from '../../src/render/runner/index.ts'
import { AGAIN, covers, FREE, opens, SHUT } from '../../src/render/runner/near.ts'
import { input } from './play.ts'

/** One draw: whose it is, the text of its shaders, and what its own buffer holds for the veil and for the ring around the aim. */
interface Drawn { object: Object3D; material: unknown; owner: Object3D | null; code: string; corners: string; got: number[][]; ring: number[][] }

test('a runner right before the eye gets the numbers of that runner at once, and nothing is built for it', async t => {
  const engine = await open(t, 'medium'), { renderer } = engine as any, { backend } = renderer, { device } = backend, draw = backend.draw
  // The sun reaches further than the one box of this page.
  engine.light.set({ sun: { azimuth: 30, elevation: 45, color: '#ffffff', power: 3 }, bounds: { min: [-4, -1, -4], max: [4, 3, 4] } })
  await during(engine.light.refresh())

  // The game puts the materials on the parts. Only the textures come from here.
  const sheet = async () => { const map = new DataTexture(new Uint8Array(16).fill(200), 2, 2); map.needsUpdate = true; return map }
  const load = async (path: string) => { const { buffer, byteOffset, byteLength } = await readFile(new URL('../../assets/' + path, import.meta.url)); return buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer }
  const kit = await during(Runners.load({ shared: sheet, model: (file: ArrayBuffer) => engine.assets.model(file) } as unknown as Assets, engine.materials, load))
  const steel = engine.materials.lit({ color: '#808080' }), crew = ['#ff5a36', '#2f9bff'].map((color, seed) => {
    const body = kit.create(new Color(color), seed), tool = new Mesh(new BoxGeometry(0.1, 0.1, 0.3), steel)
    tool.castShadow = true
    body.carry([tool, null, null, null, null])
    // The second one shows the ring of somebody else.
    Object.assign(body.state.veil, { light: 0.5 + seed * 0.25, ring: seed * 0.5, by: new Color('#2f9bff') })
    engine.scene.add(body.root)
    return { body, tool }
  })
  // As the game does it once everybody is there.
  await during(engine.compile())

  let drawn: Drawn[] = []
  const roots: Object3D[] = crew.map(({ body }) => body.root)
  backend.draw = function (part: any, info: unknown) {
    const { object, material } = part
    let owner = object
    while (owner && !roots.includes(owner)) owner = owner.parent
    // The value of the node itself is that of the last draw. What counts is the memory that goes to the card for this one.
    const numbers = (node: unknown): number[][] => part.getBindings().flatMap((group: any) => group.bindings).filter((one: any) => one.isNodeUniformsGroup)
      .flatMap((group: any) => group.uniforms.filter((one: any) => one.nodeUniform.node === node).map(({ offset }: any) => [...group.buffer.subarray(offset, offset + 4)]))
    if (owner) { const { fragmentShader, vertexShader } = part.getNodeBuilderState(); drawn.push({ object, material, owner, code: String(fragmentShader), corners: String(vertexShader), got: numbers(veiled), ring: numbers(stopped) }) }
    return draw.call(this, part, info)
  }
  // What the page asks of the card, and what three.js keeps. Buffers and groups of buffers may come with any picture, so contact is measured against pictures without it.
  const made = { pipelines: 0, shaders: 0, buffers: 0, groups: 0 }, asks = { createRenderPipeline: 'pipelines', createRenderPipelineAsync: 'pipelines', createShaderModule: 'shaders', createBuffer: 'buffers', createBindGroup: 'groups' } as const
  for (const [name, kind] of Object.entries(asks)) {
    const make = device[name]
    device[name] = function (...what: unknown[]) { made[kind]++; return make.apply(this, what) }
    t.after(() => { device[name] = make })
  }
  const { _pipelines: { programs, caches }, _objects: { _renderObjects: things } } = renderer, kept = () => ({ vertex: programs.vertex.size, fragment: programs.fragment.size, pipelines: caches.size, things: things.size })

  const eye = { x: 0, y: 1.62, z: 0.8 }
  /** One single picture, with both runners so far ahead of the eye. `away` stands in for the distance that chooses the level. It tells what the picture made. */
  const show = (fars: readonly number[], away = 0) => {
    drawn = []
    Object.assign(made, { pipelines: 0, shaders: 0, buffers: 0, groups: 0 })
    crew.forEach(({ body }, i) => body.update(input({ z: eye.z - fars[i]! }), 1 / 60, away, eye))
    assert.ok(engine.render({ ...eye, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 }, 1 / 60))
    return { ...made }
  }
  const { depth, tint } = kit.veils, looks = { body: kit.material.body, arms: kit.material.arms, glass: kit.material.optic, tool: crew[0]!.tool.material }
  assert.notEqual(looks.tool, steel)
  // The first two pictures after the start may still make something, and the smoothing over time takes turns with two targets.
  const usual = Array.from({ length: 4 }, () => show([1.6, 1.6])).slice(2), most = (kind: 'buffers' | 'groups') => Math.max(...usual.map(one => one[kind])), before = kept()
  console.log(`${JSON.stringify(before)} before the first contact. A picture without contact makes at most ${most('buffers')} buffers and ${most('groups')} groups`)

  // Near and far change places from one picture to the next, both are near, and both go away again. The tool of the first one is still gone a little further out.
  for (const fars of [[0.38, 1.6], [0.25, 1.6], [SHUT + AGAIN / 2, 0.25], [0.1, 0.38], [1.6, 0.1], [0.1, 0.25], [1.6, 1.6]] as const) {
    const now = show(fars), words = `at ${fars.join(' and ')} m`
    for (const kind of ['pipelines', 'shaders'] as const) assert.equal(now[kind], 0, `${words}: ${now[kind]} ${kind} are built in the middle of play`)
    for (const kind of ['buffers', 'groups'] as const) assert.ok(now[kind] <= most(kind), `${words}: ${now[kind]} ${kind} are made in the middle of play`)
    assert.deepEqual(kept(), before, `${words}: something is built in the middle of play`)
    crew.forEach(({ body }, i) => {
      const far = fars[i]!, where = `runner ${i} at ${far} m`, mine = drawn.filter(one => one.owner === body.root), of = (look: unknown) => mine.filter(one => one.material === look), { veil } = body.state
      const gone = far <= SHUT
      for (const [name, look] of Object.entries(looks)) {
        const parts = of(look), bare = name === 'tool' && far === SHUT + AGAIN / 2
        assert.equal(parts.length > 0, !gone && !bare, `${where}: the ${name} is ${parts.length ? '' : 'not '}drawn`)
        // Holes would keep the card from skipping what is hidden behind a runner, everywhere and all the time.
        for (const { code } of parts) assert.doesNotMatch(code, /\bdiscard\b/, `${where}: the ${name} has holes`)
      }
      assert.equal(of(depth).length, far < FREE ? 3 : 0, `${where}: the nearest layer`)
      assert.equal(of(tint).length, far < FREE ? 3 : 0, `${where}: the flat colour`)
      const want = [covers(Math.min(far, FREE)), opens(Math.min(far, FREE)), veil.edge, 0.5 + i * 0.25]
      const by = flat(veil.by, new Color())
      for (const { got, ring, code } of [...of(depth), ...of(tint)]) {
        assert.doesNotMatch(code, /\bdiscard\b/, `${where}: the colour has holes`)
        assert.equal(got.length, 1, `${where}: the colour does not know how near it is`)
        assert.ok([by.r, by.g, by.b, i * 0.5].every((v, k) => Math.abs(ring[0]![k]! - v) < 1e-4), `${where}: the ring got ${ring}`)
        for (const k of [0, 1, 2, 3]) assert.ok(Math.abs(got[0]![k]! - want[k]!) < 1e-4, `${where}: the colour got ${got[0]} instead of ${want}`)
      }
      // A plate has to land on the very same spot for its depth, its colour and the body itself, or the hair between them would leave holes.
      for (const { corners } of [...of(depth), ...of(tint), ...of(looks.body)]) assert.match(corners, /@invariant\s*@builtin\(\s*position\s*\)/, `${where}: the corners may land beside each other`)
      const shade = mine.filter(one => ![...Object.values(looks), depth, tint].includes(one.material as any))
      assert.equal(new Set(shade.map(one => one.object)).size, 4, `${where}: body, arms, glass and tool each throw a shadow`)
    })
    // The depth of all of them comes before any colour, so several bodies in one place are one veil.
    const order = drawn.filter(one => one.material === depth || one.material === tint).map(one => one.material === depth ? 0 : 1)
    assert.deepEqual(order, [...order].sort(), `${words}: a colour comes before a depth`)
  }
  // From one level to another, and from far away right before the eye.
  for (const [far, away] of [[1.6, 5], [0.1, 0], [1.6, 12], [0.25, 0], [1.6, 30], [0.38, 0]] as const) {
    const now = show([far, far], away), words = `at ${far} m, for a level at ${away} m`
    for (const kind of ['pipelines', 'shaders'] as const) assert.equal(now[kind], 0, `${words}: ${now[kind]} ${kind} are built in the middle of play`)
    assert.deepEqual(kept(), before, `${words}: something is built in the middle of play`)
  }
  assert.ok(backend.device === device, 'another card was asked')
})
