// The hands on the tool, the muzzle on the aim, and nothing through the Ram, in the extremes of play and with all five tools, at 60 steps a second.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { RunnerRig, type RunnerInput } from '../../src/render/runner/index.ts'
import { anatomyOf, load, pieces, type Shape } from './load.ts'
import { input } from './play.ts'

const { source, shapes } = await load('runner'), anatomy = anatomyOf(source), { bones } = anatomy, rad = Math.PI / 180, SPEED = 8.1
const file = (name: string) => fileURLToPath(new URL('../../assets/tools/' + name, import.meta.url))
const grips = JSON.parse(readFileSync(file('grips.json'), 'utf8')).tools as Record<string, { left: { at: number[] } }>, names = ['riveter', 'breaker', 'arc', 'piledriver', 'plumbline']

// Shapes ------------------------------------------------------------------------------------------------------------
type Way = (x: number, y: number, z: number) => number[]
interface Ball { mid: number[]; far: number; points: number[] }
/** Points in groups of about 5 cm, each with the ball around it, and the ball around them all. */
interface Cloud { whole: Ball; groups: Ball[] }
function cloud(points: number[]): Cloud {
  const cells = new Map<string, number[]>()
  for (let i = 0; i < points.length; i += 3) { const key = [0, 1, 2].map(k => Math.floor(points[i + k] / 0.05)).join(); if (!cells.has(key)) cells.set(key, []); cells.get(key)!.push(points[i], points[i + 1], points[i + 2]) }
  return { whole: ball(points), groups: [...cells.values()].map(ball) }
}
function ball(points: number[]): Ball {
  const mid = [0, 1, 2].map(k => points.reduce((sum, v, i) => i % 3 === k ? sum + v : sum, 0) / points.length * 3)
  let far = 0
  for (let i = 0; i < points.length; i += 3) far = Math.max(far, Math.hypot(points[i] - mid[0], points[i + 1] - mid[1], points[i + 2] - mid[2]))
  return { mid, far, points }
}
/** The tool as others see it close by, with its handle at the origin and its muzzle ahead. */
async function toolCloud(name: string) {
  await MeshoptDecoder.ready
  const root = (await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(file(name + '.glb'))).getRoot()
  const node = root.listNodes().find(n => n.getName() === 'lod1')!, m = node.getWorldMatrix(), out: number[] = [], v: number[] = []
  for (const part of node.getMesh()!.listPrimitives()) { const at = part.getAttribute('POSITION')!; for (let i = 0; i < at.getCount(); i++) { at.getElement(i, v); for (let k = 0; k < 3; k++) out.push(m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]) } }
  return cloud(out)
}

/** A rigid plate, asked for the depth of points in it. */
class Plate {
  readonly bone: number
  readonly name: string
  readonly points: Cloud
  private readonly low = [9, 9, 9]
  private readonly high = [-9, -9, -9]
  private readonly faces: number[][] = []
  private readonly flat: Float64Array
  constructor(shape: Shape, list: number[]) {
    const own = new Set(list), mid = [0, 0, 0]
    for (const i of list) for (let k = 0; k < 3; k++) { const v = shape.at[i * 3 + k]; this.low[k] = Math.min(this.low[k], v); this.high[k] = Math.max(this.high[k], v); mid[k] += v / list.length }
    this.bone = shape.joints[list[0] * 4]
    this.name = `${bones.names[this.bone]} at ${mid.map(v => v.toFixed(2)).join(', ')}`
    this.points = cloud(list.flatMap(i => [...shape.at.subarray(i * 3, i * 3 + 3)]))
    for (let i = 0; i < shape.index.length; i += 3) if (own.has(shape.index[i])) this.faces.push([0, 1, 2].flatMap(k => [...shape.at.subarray(shape.index[i + k] * 3, shape.index[i + k] * 3 + 3)]))
    this.flat = Float64Array.from(this.faces.flat())
  }
  /** Share of edges without a neighbour. Where a plate lies on another one it has no faces. */
  open() {
    const edges = new Set<string>(), key = (f: number[], k: number) => f.slice(k * 3, k * 3 + 3).map(v => v.toFixed(5)).join()
    for (const f of this.faces) for (let k = 0; k < 3; k++) edges.add(key(f, k) + '|' + key(f, (k + 1) % 3))
    return [...edges].filter(e => !edges.has(e.split('|').reverse().join('|'))).length / edges.size
  }
  /** Metres that the deepest point of a cloud lies inside, where that is more than `deep`. `m` holds the skin matrices, `way` brings the cloud into the frame of the body. */
  deepest(m: Float32Array, { whole, groups }: Cloud, way: Way, deep: number) {
    const o = this.bone * 16, { low, high } = this
    // No point lies deeper in the plate than in the box around it.
    const box = (p: number[]) => Math.min(p[0] - low[0], high[0] - p[0], p[1] - low[1], high[1] - p[1], p[2] - low[2], high[2] - p[2])
    const home = (p: number[]) => { const x = p[0] - m[o + 12], y = p[1] - m[o + 13], z = p[2] - m[o + 14]; return [m[o] * x + m[o + 1] * y + m[o + 2] * z, m[o + 4] * x + m[o + 5] * y + m[o + 6] * z, m[o + 8] * x + m[o + 9] * y + m[o + 10] * z] }
    const beyond = ({ mid, far }: Ball) => box(home(way(mid[0], mid[1], mid[2]))) + far <= deep
    if (beyond(whole)) return 0
    for (const group of groups) {
      if (beyond(group)) continue
      const { points } = group
      for (let i = 0; i < points.length; i += 3) {
        const p = home(way(points[i], points[i + 1], points[i + 2]))
        // Three rays leave out most of what is outside, quickly.
        if (box(p) > deep && [0, 1, 2].some(axis => this.crosses(p, axis)) && this.around(p) > 0.6) deep = Math.max(deep, Math.min(...this.faces.map(f => apart(p, f))))
      }
    }
    return deep
  }
  /** Whether a ray along an axis meets an odd number of faces. */
  private crosses(p: number[], axis: number) {
    const { flat } = this, u = (axis + 1) % 3, v = (axis + 2) % 3, pu = p[u], pv = p[v]
    let odd = false
    for (let i = 0; i < flat.length; i += 9) {
      const au = flat[i + u] - pu, av = flat[i + v] - pv, bu = flat[i + 3 + u] - pu, bv = flat[i + 3 + v] - pv, cu = flat[i + 6 + u] - pu, cv = flat[i + 6 + v] - pv
      const a = bu * cv - bv * cu, b = cu * av - cv * au, c = au * bv - av * bu
      if ((a >= 0) !== (b >= 0) || (b >= 0) !== (c >= 0)) continue
      if ((a * flat[i + axis] + b * flat[i + 3 + axis] + c * flat[i + 6 + axis]) / (a + b + c) > p[axis]) odd = !odd
    }
    return odd
  }
  /** Share of the full sphere that the plate covers as seen from a point: 1 inside, 0 outside. */
  private around([x, y, z]: number[]) {
    let sum = 0
    for (const f of this.faces) {
      const ax = f[0] - x, ay = f[1] - y, az = f[2] - z, bx = f[3] - x, by = f[4] - y, bz = f[5] - z, cx = f[6] - x, cy = f[7] - y, cz = f[8] - z, a = Math.hypot(ax, ay, az), b = Math.hypot(bx, by, bz), c = Math.hypot(cx, cy, cz)
      sum += 2 * Math.atan2(ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx), a * b * c + (ax * bx + ay * by + az * bz) * c + (bx * cx + by * cy + bz * cz) * a + (cx * ax + cy * ay + cz * az) * b)
    }
    return Math.abs(sum) / (4 * Math.PI)
  }
}
/** Distance of a point from a triangle. */
function apart(p: number[], f: number[]) {
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], ab = [f[3] - f[0], f[4] - f[1], f[5] - f[2]], ac = [f[6] - f[0], f[7] - f[1], f[8] - f[2]], ap = [p[0] - f[0], p[1] - f[1], p[2] - f[2]]
  const d1 = dot(ab, ap), d2 = dot(ac, ap), aa = dot(ab, ab), bb = dot(ab, ac), cc = dot(ac, ac), den = aa * cc - bb * bb || 1, u = (d1 * cc - d2 * bb) / den, v = (d2 * aa - d1 * bb) / den
  const at = (u: number, v: number) => Math.hypot(ap[0] - u * ab[0] - v * ac[0], ap[1] - u * ab[1] - v * ac[1], ap[2] - u * ab[2] - v * ac[2]), part = (a: number) => Math.min(1, Math.max(0, a)), last = part((d2 - bb - d1 + aa) / (aa - 2 * bb + cc || 1))
  return u >= 0 && v >= 0 && u + v <= 1 ? at(u, v) : Math.min(at(part(d1 / (aa || 1)), 0), at(0, part(d2 / (cc || 1))), at(1 - last, last))
}

// Scenes ------------------------------------------------------------------------------------------------------------
interface Extreme { name: string; start?: Partial<RunnerInput>; /** Changes the state before each frame. */ play(r: RunnerInput, t: number, rig: RunnerRig): void }
const toward = (r: RunnerInput, vx: number, vz: number) => { r.vx += (vx - r.vx) * 0.16; r.vz += (vz - r.vz) * 0.16 }
const slide = (r: RunnerInput, t: number) => { r.sliding = t > 0.15 && t < 0.9; r.eye += ((r.sliding ? 0.82 : 1.62) - r.eye) * 0.16 }
const leap = (): Extreme['play'] => { let up = false; return (r, t, rig) => {
  if (t < 0.1) up = false
  else if (!up) { up = true; rig.jump(); r.grounded = false; r.vy = 7.2 }
  if (r.grounded) return
  r.vy -= 20.3 / 60; r.y = Math.max(0, r.y + r.vy / 60)
  if (r.y === 0) { rig.land(-r.vy); r.vy = 0; r.grounded = true }
} }
const extremes: Extreme[] = [
  { name: 'strafe to ahead', start: { vx: SPEED }, play: (r, t) => toward(r, t < 0.3 ? SPEED : 0, t < 0.3 ? 0 : -SPEED) },
  { name: 'strafe left to ahead', start: { vx: -SPEED }, play: (r, t) => toward(r, t < 0.3 ? -SPEED : 0, t < 0.3 ? 0 : -SPEED) },
  { name: 'strafe to the other side', start: { vx: SPEED }, play: (r, t) => toward(r, t < 0.3 ? SPEED : -SPEED, 0) },
  { name: 'ahead to back', start: { vz: -SPEED }, play: (r, t) => toward(r, 0, t < 0.3 ? -SPEED : SPEED) },
  { name: 'turn right', play: (r, t) => { r.yaw = -Math.PI * Math.min(1, Math.max(0, (t - 0.1) / 0.3)) } },
  { name: 'turn left', play: (r, t) => { r.yaw = Math.PI * Math.min(1, Math.max(0, (t - 0.1) / 0.3)) } },
  { name: 'slide', start: { vz: -11 }, play: slide },
  { name: 'slide and shoot', start: { vz: -11 }, play: (r, t, rig) => { slide(r, t); (rig as unknown as { busy: number }).busy = 0.6 } },
  { name: 'jump and land', start: { vz: -SPEED }, play: leap() },
  { name: 'jump and land on the spot', play: leap() },
]

const place = new Float64Array(3), turn = new Float64Array(4), palm = new Float64Array(3), spare = new Float64Array(4), skins = new Float32Array(bones.count * 16)
const spin = (q: ArrayLike<number>, x: number, y: number, z: number) => { const a = 2 * (q[1] * z - q[2] * y), b = 2 * (q[2] * x - q[0] * z), c = 2 * (q[0] * y - q[1] * x); return [x + q[3] * a + q[1] * c - q[2] * b, y + q[3] * b + q[2] * a - q[0] * c, z + q[3] * c + q[0] * b - q[1] * a] }
/** Every extreme with every tool, looking 50 degrees down, level and 50 up. `t` is the time in it. */
function* moments() {
  for (const { name, start, play } of extremes) for (const [tool, id] of names.entries()) for (const pitch of [-50, 0, 50]) {
    const rig = new RunnerRig(anatomy), r = input({ ...start, tool, pitch: pitch * rad })
    for (let i = 0; i < 40; i++) { r.x += r.vx / 60; r.z += r.vz / 60; rig.update(r, 1 / 60) }
    for (let i = 0; i < 80; i++) {
      play(r, i / 60, rig); r.x += r.vx / 60; r.z += r.vz / 60; rig.update(r, 1 / 60)
      rig.socket('grip_r', place, turn)
      yield { rig, i, t: i / 60, scene: name, tool, id, pitch, at: `${id}, ${name}, ${pitch} degrees at ${(i / 60).toFixed(2)} s` }
    }
  }
}
class Worst { value = 0; at = ''; see(value: number, at: string) { if (value > this.value) { this.value = value; this.at = at } } }
class Deepest extends Worst { into(plate: Plate, points: Cloud, way: Way, at: string) { this.see(plate.deepest(skins, points, way, this.value / 1000) * 1000, `${at}: ${plate.name}`) } }

test('both hands stay on the tool and the muzzle on the aim, in every change of way', () => {
  const calm = new Worst(), turning = new Worst(), left = new Worst(), level = new Worst(), wrist = new Worst()
  for (const { rig, t, scene, id, pitch, at } of moments()) {
    const ahead = spin(turn, 0, 0, -1), off = Math.acos(Math.min(1, ahead[1] * Math.sin(pitch * rad) - ahead[2] * Math.cos(pitch * rad))) / rad
    // The tool comes a little after a fast turn, and is back 0.25 s after it.
    ;(scene.startsWith('turn') && t < 0.65 ? turning : calm).see(off, at)
    // The tool hangs in the right hand. The left one is free in a slide, unless the tool is in use.
    if ((rig as unknown as { armLeft: number }).armLeft < 0.02) {
      const grip = spin(turn, ...grips[id].left.at as [number, number, number])
      rig.socket('grip_l', palm, spare)
      const gap = Math.hypot(...grip.map((v, k) => v + place[k] - palm[k])) * 1000
      left.see(gap, at); if (pitch === 0) level.see(gap, at)
    }
    for (const hand of [bones.id('handR'), bones.id('handL')]) {
      const arm = bones.parent[hand], end = spin(rig.turn.subarray(arm * 4, arm * 4 + 4), bones.offset[hand * 3], bones.offset[hand * 3 + 1], bones.offset[hand * 3 + 2])
      wrist.see(Math.hypot(...end.map((v, k) => v + rig.at[arm * 3 + k] - rig.at[hand * 3 + k])) * 1000, at)
    }
  }
  console.log(`muzzle off the aim: at most ${calm.value.toFixed(1)} degrees (${calm.at}), in a turn of 180 degrees in 0.3 s ${turning.value.toFixed(1)} (${turning.at})`)
  console.log(`left hand off its grip: at most ${level.value.toFixed(0)} mm level (${level.at}), ${left.value.toFixed(0)} mm (${left.at}). Wrists off their arms: ${wrist.value.toFixed(1)} mm`)
  assert.ok(calm.value < 1, calm.at); assert.ok(turning.value < 8, turning.at)
  assert.ok(level.value < 20, level.at); assert.ok(left.value < 80, left.at); assert.ok(wrist.value < 1, wrist.at)
})

test('no tool stands in the Ram or in a plate, and the Ram stands in no plate', async () => {
  const tools = await Promise.all(names.map(toolCloud))
  // Only plates that are closed can tell what is inside.
  const plates = shapes.filter(s => /^(body|arms)_0/.test(s.name)).flatMap(s => pieces(s).filter(p => p.length > 15 && p.every(i => s.weights[i * 4] > 0.999)).map(p => new Plate(s, p))).filter(p => !/^(hand|index|middle|ring|thumb)/.test(bones.names[p.bone]) && p.open() < 0.03)
  const ram = plates.filter(p => bones.names[p.bone] === 'ramhead'), others = plates.filter(p => !/^ram|^fore.*L$/.test(bones.names[p.bone])), inRam = new Deepest(), inPlate = new Deepest(), ramIn = new Deepest()
  assert.equal(ram.length, 1); assert.ok(others.length > 20, `${others.length} plates`)
  for (const { rig, i, tool, at } of moments()) {
    if (i % 5) continue
    rig.skin(skins)
    const held: Way = (x, y, z) => { const p = spin(turn, x, y, z); return [p[0] + place[0], p[1] + place[1], p[2] + place[2]] }, o = ram[0].bone * 16
    const struck: Way = (x, y, z) => [0, 1, 2].map(k => skins[o + k] * x + skins[o + 4 + k] * y + skins[o + 8 + k] * z + skins[o + 12 + k])
    inRam.into(ram[0], tools[tool], held, at)
    for (const plate of others) { inPlate.into(plate, tools[tool], held, at); ramIn.into(plate, ram[0].points, struck, at) }
  }
  console.log(`deepest of a tool in the Ram: ${inRam.value.toFixed(0)} mm (${inRam.at}), in a plate: ${inPlate.value.toFixed(0)} mm (${inPlate.at}), of the Ram in a plate: ${ramIn.value.toFixed(0)} mm (${ramIn.at})`)
  assert.ok(inRam.value < 18, inRam.at)
  // The end of the long tools rests under the shoulder plate.
  assert.ok(inPlate.value < 28, inPlate.at); assert.ok(ramIn.value < 18, ramIn.at)
})
