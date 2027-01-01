// A body right before the eye turns into a flat colour and then into a thin veil, with a ring around the aim while it stops the shots. Nothing else of it changes: not its place, its tool or its shadow.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { MeshoptDecoder } from 'meshoptimizer'
import { BoxGeometry, Color, DstAlphaFactor, EqualDepth, Group, LessEqualDepth, Mesh, MeshBasicMaterial, Object3D, OneFactor, OneMinusDstAlphaFactor, Vector3, ZeroFactor, type NodeMaterial } from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Model } from '../../src/render/assets.ts'
import { coats, flat, paint, REDDEST } from '../../src/render/material/runner.ts'
import { RUNNER, Runners } from '../../src/render/runner/index.ts'
import { AGAIN, away, brightness, covers, EARLY, FREE, FRIEND, grows, INSIDE, opens, RIVAL, shines, SHUT, SOON, stops, type Point } from '../../src/render/runner/near.ts'
import { aim, ANGLE, ANGLE_STEPS, PITCH_LIMIT } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { tools } from '../../src/sim/tuning.ts'
import { Tool, type Projectile } from '../../src/sim/types.ts'
import { start } from '../sim/yard.ts'
import { anatomyOf, load } from './load.ts'
import { input } from './play.ts'

const { source } = await load('runner'), anatomy = anatomyOf(source), DT = 1 / 60
const file = await readFile(process.env.RUNNER_SET ? process.env.RUNNER_SET + '/runner.glb' : new URL(`../../assets/${RUNNER}/runner.glb`, import.meta.url)), plain = new MeshBasicMaterial()
const model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '')
const nobody = { at: new Float64Array(anatomy.bones.count * 3), anatomy }
/** An eye so far from the axis of a runner at the origin, on one side, so high over the soles. */
const eye = (far: number, way: number, high = 1.62): Point => ({ x: Math.sin(way) * far, y: high, z: Math.cos(way) * far })
const close = (a: number, b: number, what = '') => assert.ok(Math.abs(a - b) < 1e-9, `${what} ${a}, not ${b}`)

test('from 0.44 m on a living body looks as ever, and closer it changes without a jump', () => {
  for (const tall of [1.62, 0.82]) for (const high of [0, 0.5, 0.82, 1.62, 1.8]) for (let way = 0; way < 6; way++) {
    const r = input({ eye: tall }), at = (far: number, high = tall) => away(r, nobody, eye(far, way, high), DT, 0)
    for (const far of [FREE + 1e-9, 1, 3, 30]) assert.equal(at(far, high), FREE)
    for (const far of [0, 0.1, 0.43]) close(at(far), far)
  }
  // Whoever stands on somebody's head looks at nothing of them from close by.
  assert.equal(away(input(), nobody, eye(0, 0, 1.821 + FREE), DT, 0), FREE)
  assert.equal(away(input(), nobody, null, DT, 0), FREE)
  // Somebody whom shots pass shuts and opens earlier.
  for (const early of [0, EARLY / 2, EARLY]) {
    assert.deepEqual([FREE, SHUT + early, INSIDE + early, 0].flatMap(far => [covers(far, early), opens(far, early)]), [0, 0, 1, 0, 1, 1, 1, 1])
    for (let far = 0; far < 0.6; far += 0.001) {
      for (const part of [covers, opens]) { const more = part(far, early) - part(far + 0.001, early); assert.ok(more >= 0 && more < (early ? 0.022 : 0.013), `${more} at ${far} m`) }
      // The body behind the colour goes and comes back where nobody can see it.
      if (opens(far, early)) assert.equal(covers(far, early), 1, `at ${far} m the body is gone, and the colour does not cover all of it`)
      assert.ok(covers(far, early) >= covers(far) && opens(far, early) >= opens(far))
    }
  }
})

test('the dead change where they lie, and never at once', () => {
  let r = input({ alive: false }), far = FREE
  const at = new Float64Array(nobody.at.length), lie = (bone: number, x: number) => { at[bone * 3] = x; at[bone * 3 + 1] = 0.15 }
  lie(anatomy.pelvis, 0); lie(anatomy.head, 0.8); for (const foot of anatomy.foot) lie(foot, -0.9)
  const next = (e: Point) => { const now = away(r, { at, anatomy }, e, DT, far), step = Math.abs(now - far); far = now; assert.ok(step <= 0.05 + 1e-9, `${step}`) }
  const settled = (e: Point) => { for (let i = 0; i < 30; i++) next(e); return Number(far.toFixed(9)) }
  // Over the head, over the shins, and where they stood a moment ago.
  assert.equal(settled({ x: 0.8, y: 0.4, z: 0 }), 0.25)
  assert.equal(settled({ x: 0, y: 1.62, z: 0 }), FREE)
  assert.equal(settled({ x: -0.8, y: 0.4, z: 0 }), 0.25)
  // The same body turned by a quarter lies along z.
  r = input({ alive: false, yaw: Math.PI / 2 })
  assert.equal(settled({ x: -0.8, y: 0.4, z: 0 }), FREE)
  assert.equal(settled({ x: 0, y: 0.4, z: -0.8 }), 0.25)
  // Whoever is seen for the first time has no way behind them.
  close(away(r, { at, anatomy }, { x: 0, y: 0.4, z: -0.8 }, DT, null), 0.25)
})

test('the light of the veil is that of the place at once, goes along with it, never goes out and never jumps', () => {
  close(shines(0), 0.04); close(shines(0.3), 0.3); close(shines(50), 0.5); close(shines(Infinity), 0.17)
  let last = shines(0)
  for (let i = 0; i < 120; i++) { const now = shines(50, DT, last); assert.ok(now > last && now - last < 0.05, `${now - last}`); last = now }
  assert.ok(last > 0.49)
})

test('a few looks into the picture tell how bright the place behind a body is', () => {
  const { space } = start(), asked: number[][] = [], look = { x: 0, y: 1.62, z: 0, yaw: 0.3, pitch: 0, fov: 1.8, zoom: 1 }
  const light = (level: number, up: number) => ({ volume: { level: (...at: number[]) => { asked.push(at); return level } }, towardsSun: { x: 0, y: up, z: 0 }, color: { value: { r: 3, g: 3, b: 3 } } })
  // A floor in the sun, the same one in the shade, and the open sky.
  close(brightness({ ...look, pitch: -1.2 }, space, light(1, 1)), 0.3 * (1 + 3 / Math.PI))
  assert.equal(asked.length, 7)
  // It is asked right above the floor.
  assert.ok(asked.every(([, y]) => y! > 0.15 && y! < 0.25), JSON.stringify(asked))
  close(brightness({ ...look, pitch: -1.2 }, space, light(1, -1)), 0.3)
  close(brightness({ ...look, pitch: 1.2 }, space, light(1, 1)), 1)
  assert.equal(brightness(look, space, light(Infinity, 1)), Infinity)
})

test('the flat colour of every coat is equally bright, and none is a deep red', () => {
  const light = ({ r, g, b }: Color) => 0.2126 * r + 0.7152 * g + 0.0722 * b, red = ({ r, g, b }: Color) => r / (r + g + b), held: string[] = []
  for (const hex of coats.keys()) {
    const color = new Color(hex), worn = paint(color, new Color()), plain = flat(color, new Color()), name = color.getHexString()
    close(light(plain), 1, name)
    assert.ok(red(plain) <= REDDEST + 1e-9, `${name} ${red(plain)}`)
    // Whatever has less red keeps its own hue.
    if (red(worn) <= REDDEST) for (const c of ['r', 'g', 'b'] as const) close(plain[c], worn[c] / light(worn), name)
    else { close(red(plain), REDDEST, name); held.push(name); assert.ok(plain.r > plain.g && plain.r > plain.b) }
    // The paint on the armour is not touched, and neither is the colour itself.
    assert.equal(color.getHex(), hex)
  }
  assert.ok(held.includes('ff5a36') && held.includes('e0603a') && !held.includes('2f9bff'), held.join())
})

/** The slot that a shot of the first one meets first, by the rules of the game on a stand-in for the world, so nobody is hurt. -1 is nobody. */
function victim(world: ReturnType<typeof start>, tool: number, yaw: number, pitch: number): number {
  let found = -1
  const still = Object.assign(Object.create(world), { tally: world.runners.map(() => ({ shots: 0 })), emit: () => ({ victim: -1 }), burst() {}, hurt(who: { slot: number }) { if (found < 0) found = who.slot } }), to = { x: 0, y: 0, z: 0 }
  aim(yaw, pitch, to)
  still.line(world.runners[0]!, { view: world.tick }, tool, to.x, to.y, to.z)
  return found
}

test('whoever stops the aim is the one whom the shot itself would hit', () => {
  const world = start([-1, -1, -1]), [me, ...others] = world.runners, random = createRandom(11), more = createRandom(12), told = { hit: 0, second: 0, through: 0, inside: 0 }
  for (let i = 0; i < 6000; i++) {
    const teams = random() < 0.3, low = random() < 0.3, tool = random() < 0.5 ? Tool.riveter : Tool.arc
    Object.assign(me!, { x: 0, y: 0, z: 0, low, eye: low ? 0.82 : 1.62, team: teams ? 0 : -1, alive: true, tool, safeLeft: 0 })
    for (const r of others) {
      const way = random() * 2 * Math.PI, far = random() * (FREE - 0.01), high = (random() - 0.5) * 0.5, down = random() < 0.3
      Object.assign(r, { x: Math.sin(way) * far, y: high, z: Math.cos(way) * far, low: down, eye: down ? 0.82 : 1.62, team: teams ? Math.floor(random() * 2) : -1, alive: random() < 0.9, safeLeft: random() < 0.1 ? 1 : 0 })
    }
    const near = others.filter(r => away(input({ x: r.x, y: r.y, z: r.z, eye: r.eye }), nobody, { x: 0, y: me!.eye, z: 0 }, DT, null) < FREE)
    // Whoever is further away than that keeps out of it.
    for (const r of others) if (!near.includes(r)) r.alive = false
    const yaw = Math.floor(random() * ANGLE_STEPS), pitch = Math.floor((random() * 2 - 1) * PITCH_LIMIT * (random() < 0.5 ? 0.2 : 1))
    // Something that is shot at may lie in between.
    world.projectiles.length = 0
    if (more() < 0.3) world.projectiles.push({ kind: more() < 0.5 ? 'rivet' : 'charge', age: Math.floor(more() * 2 * tools.riveter.alt.fuse), x: more() - 0.5, y: me!.eye + more() - 0.5, z: more() - 0.5 } as Projectile)
    const view = { x: 0, y: me!.eye, z: 0, yaw: yaw * ANGLE, pitch: pitch * ANGLE }, who = stops(me!, view, near, world), wanted = victim(world, tool, yaw, pitch)
    assert.equal(who?.slot ?? -1, wanted, `case ${i}: ${JSON.stringify([me, ...near].map(r => [r!.slot, r!.x, r!.y, r!.z, r!.low, r!.team, r!.alive, r!.safeLeft]))}, aim ${yaw} ${pitch}, tool ${tool}`)
    if (who) told.hit++; else if (near.length) told.through++
    if (who === others[1] && near.length > 1) told.second++
    if (who && Math.hypot(who.x, who.z) < 0.16) told.inside++
    // One goes through everybody, the others spread or take their time, and nobody shoots who is dead.
    for (const other of [Tool.plumbline, Tool.breaker, Tool.piledriver]) assert.equal(stops({ ...me!, tool: other }, view, near, world), null)
    assert.equal(stops({ ...me!, alive: false }, view, near, world), null)
  }
  // All kinds of places have to be among them, or this says nothing.
  assert.ok(Object.values(told).every(n => n > 200), JSON.stringify(told))
})

test('straight ahead a rival stops the aim, and exactly inside, behind, as a friend, dead or protected not', () => {
  const world = start([-1, -1, -1]), [me, one, two] = world.runners, ahead = { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0 }
  Object.assign(me!, { x: 0, y: 0, z: 0, low: false, eye: 1.62, alive: true, tool: Tool.riveter })
  const at = (r: typeof one, far: number, more = {}) => Object.assign(r!, { x: 0, y: 0, z: -far, low: false, eye: 1.62, team: -1, alive: true, safeLeft: 0 }, more), who = () => stops(me!, ahead, [one!, two!], world)?.slot ?? -1
  at(two, -30)
  for (const far of [0.1, 0.19, 0.29, 0.43]) { at(one, far); assert.equal(who(), 1, `${far} m ahead`) }
  for (const far of [0, -0.1, -0.29]) { at(one, far); assert.equal(who(), -1, `${far} m ahead`) }
  at(one, 0.29, { alive: false }); assert.equal(who(), -1)
  at(one, 0.29, { safeLeft: 1 }); assert.equal(who(), -1)
  // A friend stands before a rival. The shot passes the first and meets the second.
  me!.team = 0
  at(one, 0.1, { team: 0 }); assert.equal(who(), -1)
  at(two, 0.29, { team: 1 }); assert.equal(who(), 2)
})

test('a hot rivet or a charge before a rival takes the shot, and a spot that the picture cannot show says nothing', () => {
  const world = start([-1, -1]), [me, one] = world.runners, ahead = { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0 }, hot = tools.riveter.alt.fuse
  Object.assign(me!, { x: 0, y: 0, z: 0, low: false, eye: 1.62, alive: true, safeLeft: 0 })
  const who = (tool: number, far: number, kind: Projectile['kind'], age: number, z: number) => {
    Object.assign(one!, { x: 0, y: 0, z: -far, low: false, eye: 1.62, alive: true, safeLeft: 0 }); me!.tool = tool
    world.projectiles.length = 0; world.projectiles.push({ kind, age, x: 0, y: 1.62, z } as Projectile)
    const slot = stops(me!, ahead, [one!], world)?.slot ?? -1
    assert.equal(slot, victim(world, tool, 0, 0), `${kind} of ${age} steps at ${z} m, a rival at ${far} m, tool ${tool}`)
    return slot
  }
  assert.deepEqual([who(Tool.riveter, 0.29, 'charge', 0, -0.1), who(Tool.riveter, 0.29, 'rivet', hot, -0.1)], [-1, -1])
  // The Arc goes past both. A cold rivet and a shard are nothing to shoot at, one behind the eye is not met, and a rival around the eye comes first.
  assert.deepEqual([who(Tool.arc, 0.29, 'charge', 0, -0.1), who(Tool.riveter, 0.29, 'rivet', hot - 1, -0.1), who(Tool.riveter, 0.29, 'fragment', 50, -0.1), who(Tool.riveter, 0.29, 'charge', 0, 0.1), who(Tool.riveter, 0.1, 'charge', 0, -0.1)], [1, 1, 1, 1, 1])
  world.projectiles.length = 0
  Object.assign(one!, { z: -0.29 })
  // The picture is seen from somewhere else than the shot leaves, and something stands between that place and the spot.
  const asked: number[][] = [], space = Object.assign(Object.create(world.space), { sees: (...way: number[]) => { asked.push(way); return false } }), aside = { ...ahead, x: 0.2, y: 1.7 }
  assert.equal(stops(me!, aside, [one!], { space: world.space, projectiles: [] }), one)
  assert.equal(stops(me!, aside, [one!], { space, projectiles: [] }), null)
  assert.deepEqual(asked[0]!.slice(0, 5), [0.2, 1.7, 0, 0, 1.62])
  assert.ok(asked[0]![5]! < -0.1 && asked[0]![5]! > -0.29, `${asked[0]}`)
})

// Only the loading of the textures is left out.
const kit: Runners = new (Runners as any)(model as unknown as Model, { body: plain, arms: plain, optic: plain })
/** Somebody with two tools, each with a mesh and a muzzle. The first is in the hand until the runner changes to the second. */
function armed(seed = 0) {
  const body = kit.create(new Color('#ff5a36'), seed), tools = [0, 1].map(i => {
    const tool = new Group(), mesh = new Mesh(new BoxGeometry(0.1, 0.1, 0.3), plain), muzzle = new Object3D()
    mesh.name = 'tool_' + i; mesh.castShadow = true; muzzle.name = 'muzzle'; muzzle.position.set(0.01, 0.05, -0.3 - i * 0.2)
    // One of them is on a second layer too, which it has to keep.
    if (i) mesh.layers.enable(5)
    return tool.add(mesh, muzzle)
  })
  body.carry([...tools, null, null, null])
  return { body, tools }
}
type Armed = ReturnType<typeof armed>
/** The meshes that a camera with these layers would draw. */
function drawn({ body }: Armed, layers: number, shadow = false): Mesh[] {
  const found: Mesh[] = []
  body.root.traverseVisible(o => { const mesh = o as Mesh; if (mesh.isMesh && mesh.layers.mask & layers && (!shadow || mesh.castShadow)) found.push(mesh) })
  return found
}
const PICTURE = 1, SUN = 1 | 4
/** What the picture shows, in words. */
function shows(one: Armed): string {
  const got = { body: 0, tool: 0, depth: 0, tint: 0 }
  for (const { name, material } of drawn(one, PICTURE)) got[material === kit.veils.depth ? 'depth' : material === kit.veils.tint ? 'tint' : name.startsWith('tool') ? 'tool' : 'body']++
  return Object.entries(got).filter(([, n]) => n).map(([what, n]) => `${what} ${n}`).join(', ')
}
/** When a card gets the meshes of one of the two passes. A smaller number comes first. */
const order = (one: Armed, what: 'depth' | 'tint') => drawn(one, PICTURE).filter(({ material }) => material === kit.veils[what]).map(mesh => mesh.renderOrder)

test('with an eye beside it a body, its tool and its shadow stay where they are', () => {
  const [seen, free] = [armed(), armed()], held = new Set<string>()
  for (let i = 0; i < 80; i++) {
    const r = input({ x: i * 0.1, vx: 6, yaw: i * 0.05, tool: i < 40 ? 0 : 1 }), out = [seen, free].map(one => {
      const { body, tools } = one
      body.update(r, DT, 0.3, one === seen ? { x: r.x + 0.3, y: 1.62, z: 0 } : null)
      body.root.updateMatrixWorld(true)
      // One tool is in the hand, and shots leave it at its own muzzle.
      const [tool, ...more] = tools.filter(tool => tool.visible), at = body.muzzle(new Vector3())
      assert.equal(more.length, 0)
      assert.ok(tool!.matrixWorld.equals(body.hand.matrixWorld))
      assert.ok(at.distanceTo(tool!.getObjectByName('muzzle')!.getWorldPosition(new Vector3())) < 1e-5)
      held.add(tool!.children[0]!.name)
      const shadow = drawn(one, SUN, true).map(mesh => [mesh.name || mesh.geometry.uuid, ...mesh.matrixWorld.elements])
      assert.equal(shadow.length, 4, 'body, arms, glass and tool each throw a shadow')
      return [body.root.matrixWorld.elements, body.hand.matrixWorld.elements, at.toArray(), body.point('back', new Vector3()).toArray(), [...(body as any).skeleton.next], shadow, body.state.edge, body.state.lift]
    })
    assert.deepEqual(out[0], out[1])
    assert.deepEqual([shows(seen), shows(free)], ['depth 3, tint 3', 'body 3, tool 1'])
  }
  assert.deepEqual([...held], ['tool_0', 'tool_1'])
})

test('on the way in and out the picture has the body, its colour or its veil, and the tool comes back a little later', () => {
  const one = armed(), { body, tools } = one, masks = () => tools.map(tool => tool.children[0]!.layers.mask), before = masks()
  const at = (far: number) => { body.update(input({ tool: 1 }), DT, 0, eye(far, 1)); return shows(one) }
  const steps = Array.from({ length: 60 }, (_, i) => (60 - i) / 100 + 0.005)
  let last = FREE
  for (const far of [...steps, ...[...steps].reverse()]) {
    const inwards = far < last, { cover, open } = (at(far), body.state.veil), where = `${far.toFixed(3)} m, ${inwards ? 'in' : 'out'}`
    last = far
    close(cover, covers(Math.min(far, FREE)), where); close(open, opens(Math.min(far, FREE)), where)
    const tool = far > SHUT + AGAIN || far > SHUT && inwards
    assert.equal(shows(one), far > FREE ? 'body 3, tool 1' : far > SHUT ? `body 3, ${tool ? 'tool 1, ' : ''}depth 3, tint 3` : 'depth 3, tint 3', where)
  }
  assert.deepEqual(masks(), before)
  // Right where the colour covers all of it the body and its tool are already gone, as nobody can see that.
  body.update(input({ tool: 1 }), DT, 0, eye(SHUT, 0))
  assert.deepEqual([body.state.veil.cover, body.state.veil.open, shows(one)], [1, 0, 'depth 3, tint 3'])
  // Far away and without an eye there is never anything of it, whatever was before.
  at(0.1); body.update(input({ tool: 1 }), DT, 0)
  assert.equal(shows(one), 'body 3, tool 1')
  // Another set of tools does not take over that the last one was hidden.
  at(0.1); body.carry([...tools, null, null, null])
  assert.deepEqual(masks(), before)
  at(0.1); assert.equal(shows(one), 'depth 3, tint 3')
})

test('a rival shows more than a friend or the dead, and gets there slowly', () => {
  const { body } = armed(), { state } = body, step = 1.7 * DT + 1e-9
  let last = FRIEND
  const go = (pictures: number, far: number) => {
    for (let i = 0; i < pictures; i++) {
      body.update(input(), DT, 0, eye(far, 1))
      const { edge, cover } = state.veil
      if (cover) assert.ok(Math.abs(edge - last) <= step, `${edge} after ${last}`)
      last = edge
    }
    return last
  }
  go(1, 1)
  close(last, FRIEND)
  // Somebody who runs past, in four pictures. Then somebody who stays.
  assert.ok(go(4, 0.1) < 0.34)
  close(go(10, 0.1), RIVAL)
  state.friend = true
  close(go(10, 0.1), FRIEND)
  state.friend = false
  close(go(10, 0.1), RIVAL)
  go(1, 1)
  close(last, FRIEND)
  close(grows(RIVAL, true, 1), FRIEND); close(grows(FRIEND, false, 1), RIVAL)
  assert.ok(RIVAL > FRIEND && RIVAL < 0.5 && FRIEND > 0.1)
})

test('somebody whom shots pass opens earlier, and who dies at a touch gets there without a jump', () => {
  const mate = armed(), { state } = mate.body, at = (far: number, dt = DT, more = {}) => { mate.body.update(input(more), dt, 0, eye(far, 1)); return shows(mate) }
  state.friend = true
  at(1)
  assert.equal(at(SHUT + EARLY + 0.005), 'body 3, tool 1, depth 3, tint 3')
  assert.equal(at(SHUT + EARLY - 0.005), 'depth 3, tint 3')
  at(INSIDE + EARLY); close(state.veil.open, 1)
  // Of two in the very same place the rival counts: the last depth stays, and the first colour.
  const rival = armed()
  rival.body.update(input(), DT, 0, eye(0.1, 1))
  assert.ok(Math.max(...order(rival, 'tint')) < Math.min(...order(mate, 'tint')))
  assert.ok(Math.max(...order(mate, 'depth')) < Math.min(...order(rival, 'depth')) && Math.max(...order(rival, 'depth')) < Math.min(...order(rival, 'tint')))
  // A rival at 0.33 m dies there, or changes sides. That takes SOON.
  state.friend = false; state.fresh = true; at(0.33)
  let last = state.veil.cover
  state.friend = true
  for (let i = 0; i < Math.ceil(SOON / DT) + 1; i++) { at(0.33); assert.ok(state.veil.cover >= last && state.veil.cover - last < 0.3); last = state.veil.cover }
  assert.equal(last, 1)
})

test('a new life, other eyes and a long absence take over nothing of the last touch', () => {
  const one = armed(), { body } = one, { state } = body, dead = input({ alive: false })
  for (let i = 0; i < 20; i++) body.update(input(), DT, 0, eye(0.1, 1))
  close(state.veil.edge, RIVAL)
  state.fresh = true
  body.update(input(), DT, 0, eye(0.1, 1))
  assert.ok(state.veil.edge < FRIEND + 0.03 && !state.fresh)
  // The tool that was hidden there is back at once, where it otherwise waits until its runner is further away.
  assert.equal(shows(one), 'depth 3, tint 3')
  state.fresh = true
  body.update(input(), DT, 0, eye(SHUT + AGAIN / 2, 1))
  assert.equal(shows(one), 'body 3, tool 1, depth 3, tint 3')
  // Somebody dead who is seen for the first time is as near as they are, and does not come from far away in steps.
  state.fresh = true
  body.update(dead, DT, 0, eye(0.1, 1))
  const far = away(dead, body.rig, eye(0.1, 1), DT, null)
  assert.ok(far < SHUT, `${far}`)
  close(state.veil.open, opens(far, EARLY))
})

test('at every point the nearest plate is coloured once, with its own strength, and nothing else, whoever stands there and however close', () => {
  const { depth, tint } = kit.veils, SHARES = [0.22, 0.42, 0.3], bodies = SHARES.map((_, slot) => armed(slot))
  const passes: Record<number, (now: number, there: number) => boolean> = { [LessEqualDepth]: (now, there) => now <= there, [EqualDepth]: (now, there) => now === there }
  const part: Record<number, (alpha: number) => number> = { [ZeroFactor]: () => 0, [OneFactor]: () => 1, [DstAlphaFactor]: alpha => alpha, [OneMinusDstAlphaFactor]: alpha => 1 - alpha }
  // A shift would let a plate through that is not the nearest, or one behind a wall.
  assert.ok(!depth.polygonOffset && !tint.polygonOffset && depth.depthTest && tint.depthTest && depth.transparent && tint.transparent)
  /** What a card makes of one point, by the numbers of both materials: how much of what was there is left, and how much is there of the colour of each plate. A smaller number is nearer. `turns` has the order of the bodies in both passes. */
  const point = (plates: readonly number[], wall: number, alpha: number, turns: Record<'depth' | 'tint', readonly number[]>) => {
    let there = wall, left = 1, shares = plates.map(() => 0)
    const draw = (material: NodeMaterial, i: number, own: number) => {
      const now = plates[i]!
      if (!passes[material.depthFunc]!(now, there)) return
      if (material.depthWrite) there = now
      const adds = part[material.blendSrc]!(alpha), keeps = part[material.blendDst]!(alpha)
      left *= keeps; shares = shares.map((share, k) => share * keeps + (k === i ? adds : 0))
      alpha = own * part[material.blendSrcAlpha!]!(alpha) + alpha * part[material.blendDstAlpha!]!(alpha)
    }
    for (const i of turns.depth) draw(depth, i, SHARES[i]!)
    for (const i of turns.tint) draw(tint, i, 1)
    return { left, shares }
  }
  // Up to four steps apart, in the very same place, or behind every wall.
  const places = [100, 101, 102, 103, 104, 9999]
  // Each of the three is a rival or somebody whom shots pass.
  for (let friends = 0; friends < 8; friends++) {
    const friend = (i: number) => friends >> i & 1
    for (const [i, { body }] of bodies.entries()) { body.state.friend = !!friend(i); body.update(input(), DT, 0, eye(0.1, 1)) }
    const turn = (what: 'depth' | 'tint') => {
      const at = bodies.map(one => order(one, what))
      // The three meshes of a body come together, and no two bodies at the same time.
      assert.ok(at.every(own => own.length === 3 && new Set(own).size === 1) && new Set(at.flat()).size === 3, JSON.stringify(at))
      return [0, 1, 2].sort((a, b) => at[a]![0]! - at[b]![0]!)
    }
    const turns = { depth: turn('depth'), tint: turn('tint') }
    // The mark in the alpha may be anything before: 0 for a still wall, more for a runner.
    for (const before of [0, 0.8, 1]) for (const wall of [9000, 104, 102, 101, 100, 99]) for (const a of places) for (const b of places) for (const c of places) {
      const plates = [a, b, c], { left, shares } = point(plates, wall, before, turns), nearest = Math.min(...plates), found = shares.flatMap((share, i) => share ? [i] : [])
      const words = `plates ${plates}, wall ${wall}, ${before} before, friends ${friends}: ${left} left, ${shares}`
      if (nearest > wall) { assert.deepEqual([left, found], [1, []], words); continue }
      // Of several in one place a rival counts first, and then the lower slot.
      const wins = [0, 1, 2].filter(i => plates[i] === nearest).sort((i, k) => friend(i) - friend(k) || i - k)[0]!
      assert.deepEqual(found, [wins], words)
      close(left, 1 - SHARES[wins]!, words); close(shares[wins]!, SHARES[wins]!, words)
    }
  }
})

test('what all bodies of a kit share ends with the kit, and only once', () => {
  const other: Runners = new (Runners as any)(model as unknown as Model, { body: plain, arms: plain, optic: plain }), ended: string[] = [], bodies = [0, 1].map(seed => other.create(new Color('#ff5a36'), seed))
  for (const veil of Object.values(other.veils)) veil.addEventListener('dispose', () => { ended.push(veil.name) })
  for (const body of bodies) body.dispose()
  assert.deepEqual(ended, [])
  other.dispose()
  assert.deepEqual(ended.sort(), ['runner veil', 'runner veil depth'])
})
