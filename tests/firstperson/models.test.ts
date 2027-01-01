// Looks at the shipped models: their size, their parts, and that no movement brings them before the crosshair.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { NodeIO, type Document, type Node } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { Grips } from '../../src/client/firstperson/models.ts'
import { createMotion, type Sense } from '../../src/client/firstperson/motion.ts'
import { feel, tools as feels } from '../../src/client/firstperson/tuning.ts'
import { TICK, tools as rules } from '../../src/sim/tuning.ts'
import { toolNames } from '../../src/sim/types.ts'

const folder = new URL('../../assets/tools/', import.meta.url), deg = Math.PI / 180
const grips = JSON.parse(readFileSync(new URL('grips.json', folder), 'utf8')) as Grips
await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
const open = async (name: string) => io.readBinary(new Uint8Array(readFileSync(new URL(name + '.glb', folder))))
const node = (doc: Document, name: string) => { const found = doc.getRoot().listNodes().find(n => n.getName() === name); assert.ok(found, 'no node ' + name); return found }
const triangles = (root: Node) => { let n = 0; root.traverse(at => { for (const p of at.getMesh()?.listPrimitives() ?? []) n += p.getIndices()!.getCount() / 3 }); return n }
/** Every tenth point of a model at rest, in the frame of the tool. */
function points(root: Node): Vector3[] {
  const list: Vector3[] = []
  root.traverse(at => {
    const m = new Matrix4().fromArray(at.getWorldMatrix())
    for (const p of at.getMesh()?.listPrimitives() ?? []) {
      const a = p.getAttribute('POSITION')!, v = [0, 0, 0]
      for (let i = 0; i < a.getCount(); i += 10) list.push(new Vector3().fromArray(a.getElement(i, v)).applyMatrix4(m))
    }
  })
  return list
}

test('All art of the tools stays below 17 MB', () => {
  const bytes = readdirSync(folder).reduce((sum, file) => sum + statSync(new URL(file, folder)).size, 0)
  assert.ok(bytes < 17e6, `${bytes / 1e6} MB`)
})

/** Volume of each closed piece of a model, in cubic millimetres. A piece that is inside out has a negative one. Open sheets are left out. */
function volumes(root: Node): number[] {
  const list: number[] = []
  root.traverse(at => {
    const size = at.getWorldScale()[0]
    for (const p of at.getMesh()?.listPrimitives() ?? []) {
      const a = p.getAttribute('POSITION')!, index = p.getIndices()!, first = new Map<string, number>(), places: Vector3[] = [], same: number[] = [], v = [0, 0, 0]
      for (let i = 0; i < a.getCount(); i++) {
        const place = new Vector3().fromArray(a.getElement(i, v)).multiplyScalar(size * 1000), key = place.toArray().map(x => Math.round(x * 20)).join()
        if (!first.has(key)) first.set(key, i)
        same.push(first.get(key)!)
        places.push(place)
      }
      const root = same.map((_, i) => i), find = (i: number) => { while (root[i] !== i) i = root[i] = root[root[i]!]!; return i }, corners: number[][] = []
      for (let i = 0; i < index.getCount(); i += 3) {
        const [x, y, z] = [0, 1, 2].map(k => same[index.getScalar(i + k)]!) as [number, number, number]
        if (x === y || y === z || x === z) continue
        corners.push([x, y, z])
        root[find(y)] = find(x); root[find(z)] = find(x)
      }
      const pieces = new Map<number, { volume: number; edges: Map<string, number> }>(), n = new Vector3()
      for (const c of corners) {
        const key = find(c[0]!), piece = pieces.get(key) ?? { volume: 0, edges: new Map<string, number>() }
        pieces.set(key, piece)
        piece.volume += n.crossVectors(places[c[1]!]!, places[c[2]!]!).dot(places[c[0]!]!) / 6
        for (let k = 0; k < 3; k++) { const e = [c[k]!, c[(k + 1) % 3]!].sort((x, y) => x - y).join(); piece.edges.set(e, (piece.edges.get(e) ?? 0) + 1) }
      }
      for (const { volume, edges } of pieces.values()) if ([...edges.values()].every(count => count === 2)) list.push(volume)
    }
  })
  return list
}

for (const name of toolNames) test(`${name}: no piece is inside out`, async () => {
  const doc = await open(name)
  // Thinning may fold a crumb over in the model for afar.
  for (const [part, crumb] of [['hands', 1], ['lod1', 1], ['lod2', 200]] as const) {
    const list = volumes(node(doc, part)), wrong = list.filter(v => v < -crumb)
    if (part === 'hands') assert.ok(list.length > 10, `only ${list.length} closed pieces`)
    assert.equal(wrong.length, 0, `${part}: ${wrong.length} of ${list.length} closed pieces are inside out, ${wrong.map(v => v.toFixed(0))} mm3`)
  }
})

for (const name of toolNames) test(`${name}: parts, clips and triangles`, async () => {
  const doc = await open(name), first = triangles(node(doc, 'hands')), clips = doc.getRoot().listAnimations().map(a => a.getName())
  assert.ok(first >= 20_000 && first <= 45_000, `${first} triangles`)
  assert.ok(triangles(node(doc, 'lod1')) <= 6600 && triangles(node(doc, 'lod2')) <= 1700)
  for (const clip of ['fire', 'empty', 'raise']) assert.ok(clips.includes(clip), 'no clip ' + clip)
  for (const part of ['dial', 'trigger']) node(doc, part)
})

/** Second in a clip at which its last part comes to rest: less than 1 mm, 1.5 degrees or 3 percent from its end. */
function rests(doc: Awaited<ReturnType<typeof open>>, name: string): number {
  const clip = doc.getRoot().listAnimations().find(a => a.getName() === name)!
  return Math.max(...clip.listChannels().map(channel => {
    if (channel.getTargetNode()!.getName() === 'trigger') return 0
    const from = channel.getSampler()!, times = from.getInput()!, values = from.getOutput()!, path = channel.getTargetPath(), by = path === 'translation' ? 0.001 : path === 'rotation' ? 0.013 : 0.03, a: number[] = [], end: number[] = []
    let i = times.getCount() - 1
    values.getElement(i, end)
    const same = () => { const sign = path === 'rotation' && values.getElement(i, a).reduce((sum, v, k) => sum + v * end[k]!, 0) < 0 ? -1 : 1; return values.getElement(i, a).every((v, k) => Math.abs(v * sign - end[k]!) <= by) }
    while (i > 0 && same()) i--
    return times.getScalar(i)
  }))
}
const soon = (at: number, when: number, what: string) => assert.ok(Math.abs(at - when) <= 0.03, `${what} after ${at.toFixed(3)} s and the tool fires after ${when.toFixed(3)} s`)

for (const name of ['breaker', 'piledriver', 'plumbline'] as const) test(`${name}: the last part comes to rest when the next shot is ready`, async () => {
  const doc = await open(name), { fire, alt } = feels[toolNames.indexOf(name)]!
  for (const [clip, shot] of [['fire', fire], ['alt', alt]] as const) {
    if (!shot.lock) continue
    const rate = shot.lock / shot.wait!, wait = (clip === 'alt' ? rules.breaker.alt : rules[name]).wait / TICK
    assert.equal(shot.wait, wait)
    soon(rests(doc, clip) / rate, wait, `${clip} rests`)
    soon(shot.beats!.at(-1)!.at / rate, wait, `the hands feel ${clip}`)
  }
})

for (const [slot, name] of toolNames.entries()) test(`${name}: its parts catch when the draw is over`, async () => {
  const { down, up, lock } = feel.change
  soon(down + rests(await open(name), 'raise') * up / lock, rules.swap / TICK, 'the parts rest')
  soon(down + feels[slot]!.raise.at(-1)!.at * up / lock, rules.swap / TICK, 'the hands feel it')
})

for (const [slot, name] of toolNames.entries()) test(`${name}: the crosshair stays free through every movement`, async () => {
  const own = grips.tools[name]!, shape = points(node(await open(name), 'hands')), motion = createMotion()
  const sense: Sense = { dt: 1 / 60, yaw: 0, pitch: 0, side: 0, up: 0, ahead: 0, grounded: true, sliding: false, tool: slot, left: 0, zoom: 1, lively: true }
  const hold = new Quaternion().setFromEuler(new Euler(own.hold.pitch * deg, own.hold.yaw * deg, own.hold.roll * deg, 'YXZ')), turn = new Quaternion(), at = new Vector3(), p = new Vector3()
  motion.spawn(slot)
  let closest = Infinity
  for (let i = 0; i < 60 * 8; i++) {
    const time = i / 60
    sense.yaw += Math.sin(time * 9) * 0.2; sense.pitch = Math.sin(time * 7) * 1.2
    sense.ahead = Math.cos(time * 3) * 14; sense.side = Math.sin(time * 3) * 14; sense.up = Math.sin(time * 5) * 12
    sense.grounded = Math.sin(time * 5) > 0; sense.sliding = time % 2 > 1.5
    if (i % 48 === 0) motion.fire(i % 96 === 0)
    if (i % 70 === 0) motion.land(14)
    if (i % 211 === 0) motion.startRam()
    motion.update(sense)
    if (i % 6) continue
    const { pose } = motion
    turn.copy(hold).multiply(new Quaternion().setFromEuler(new Euler(pose.pitch, pose.yaw, pose.roll, 'YXZ')))
    at.fromArray(own.hold.at).add(p.set(pose.x, pose.y, pose.z))
    for (const point of shape) {
      p.copy(point).applyQuaternion(turn).add(at)
      if (p.z < -0.02) closest = Math.min(closest, Math.hypot(p.x, p.y) / -p.z / Math.tan(feel.view / 2))
    }
  }
  // As a part of half the height of the picture. The largest crosshair takes 0.03.
  assert.ok(closest > 0.045, `comes as close as ${closest.toFixed(3)}`)
})

for (const name of toolNames) test(`${name}: lies low and to the right in a wide picture`, async () => {
  const own = grips.tools[name]!, shape = points(node(await open(name), 'hands')), p = new Vector3()
  const turn = new Quaternion().setFromEuler(new Euler(own.hold.pitch * deg, own.hold.yaw * deg, own.hold.roll * deg, 'YXZ')), at = new Vector3().fromArray(own.hold.at)
  const flat = shape.map(q => { p.copy(q).applyQuaternion(turn).add(at); const k = -p.z * Math.tan(feel.view / 2); return [p.x / k / (16 / 9), p.y / k, p.z] as const }).filter(q => q[2] < -0.05)
  const top = Math.max(...flat.map(q => q[1])), left = flat.filter(q => q[0] < 0.2).length / flat.length
  // The highest point stays below 66% of the height. Only the front end may lie left of 60% of the width.
  assert.ok(top <= -0.32, `reaches ${((1 - top) * 50).toFixed(1)}% of the height`)
  assert.ok(left < 0.3, `${(left * 100).toFixed(0)}% lies left of 60% of the width`)
})

test('The things in the arena have their parts', async () => {
  const doc = await open('pickups')
  for (const name of ['charge', 'charge_fuse', 'health_small', 'health_large', 'shield', 'charges', 'marker', 'marker_ring']) node(doc, name)
})
