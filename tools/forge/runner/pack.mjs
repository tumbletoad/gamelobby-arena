// Turns the raw build into the files that ship: levels of detail, compact clips, KTX2 textures.
// node tools/heavy.mjs --light 10 -- node tools/forge/runner/pack.mjs [--no-textures | --models]
// --no-textures leaves the models in the scratch folder. --models installs them beside the textures that are there, for changes of clips and weights.
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dedup, prune, quantize, reorder, unpartition } from '@gltf-transform/functions'
import sharp from 'sharp'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { anatomyOf, load } from '../../../tests/runner/load.ts'
import { moments } from '../../../tests/runner/play.ts'
import { textures } from '../pack.mjs'
import { showing } from './showing.mjs'

// The suit that is worn is `wedge`. RUNNER=runner packs the one before it, see build.py.
const root = fileURLToPath(new URL('../../../', import.meta.url)), suit = process.env.RUNNER ?? 'wedge'
const build = root + (process.env.RUNNER_BUILD ?? '.audit/runner/build_' + suit) + '/', out = build + 'packed/runner/', home = root + (process.env.RUNNER_HOME ?? 'assets/' + suit) + '/'
// Levels that lose every face that nobody can see, in any moment of play or death. Otherwise such a face comes through the plate over it as a black patch once edges
// collapse. The points that stay move to where they fit best. The first level is the one that people know, and stays as it is.
const FINE = [false, true, true, true]
// Weight of a place in a fold against the place at rest, and weight of the light on the surface, by level.
const FOLD = [3, 4, 4, 0.3], LEAN = [0.35, 0.2, 0.2, 0.2]
// Every collapse cuts a little off what is round. The far levels grow back by about that much, in metres.
const GROW = [0, 0, 0, 0.001]
// How far around the glass, and above it up to the edge of the brow, everything stays as it is. Otherwise the sight would close from afar, or open.
const RIM = 0.006, BROW = 0.022
// Triangles of each mesh by level. The first level of the first-person arms keeps everything.
const BUDGET = { body: suit === 'runner' ? [29000, 12000, 9500, 5500] : [29000, 12400, 9800, 6500], arms: [17100, 6000, 3600, 1800], optic: [260, 260, 90, 90] }
// How much error the compression may make to save bytes. The arms fill a large part of the screen, the body never does. The folder stays below LIMIT megabytes.
const LOSS = { body: { base: 2.6, normal: 1.8, orm: 2.2 }, arms: { base: 2.6, normal: 2.2, orm: 2.2 } }, LIMIT = 15
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })

// Moments in which the body folds the most. An edge that looks free at rest may span a joint there.
const FOLDS = [['low_r', 0.25], ['low_l', 0.17], ['low_b', 0.15], ['low', 1.37], ['run_f', 0.26], ['kick_r', 0], ['kick_l', 0.2], ['win_a', 1.13]]
/** No edge may grow beyond this many times its length and so many metres more. A little stricter than tests/runner/body.test.ts, which also lets the body fall. */
const STRETCH = 2.35, SLACK = 0.034
/** Distance between the points that carry a plate, by level, and the gap at which two plates touch. */
const CARRY = [0, 0.04, 0.04, 0.4], TOUCH = 0.012

/** Gives the matrices of all joints at a moment of a clip. */
function poser(doc) {
  const skin = doc.getRoot().listSkins()[0]
  if (!skin) return null
  const joints = skin.listJoints(), inverse = skin.getInverseBindMatrices().getArray(), clips = new Map(doc.getRoot().listAnimations().map(c => [c.getName(), c]))
  const pose = (name, time) => {
    const turns = new Map(), world = new Map()
    for (const channel of clips.get(name).listChannels()) {
      const sampler = channel.getSampler(), times = sampler.getInput().getArray(), values = sampler.getOutput().getArray(), size = channel.getTargetPath() === 'rotation' ? 4 : 3
      let i = 0
      while (i < times.length - 1 && times[i + 1] <= time + 1e-4) i++
      turns.set(channel.getTargetNode().getName() + channel.getTargetPath(), Array.from(values.slice(i * size, i * size + size)))
    }
    const place = node => {
      if (!world.has(node)) {
        const at = turns.get(node.getName() + 'translation') ?? node.getTranslation(), turn = turns.get(node.getName() + 'rotation') ?? node.getRotation(), up = node.getParentNode()
        const own = new Matrix4().compose(new Vector3(...at), new Quaternion(...turn), new Vector3(...node.getScale()))
        world.set(node, up ? place(up).clone().multiply(own) : own)
      }
      return world.get(node)
    }
    return joints.map((joint, i) => place(joint).clone().multiply(new Matrix4().fromArray(inverse, i * 16)).elements)
  }
  const every = []
  for (const [name, clip] of clips) {
    const end = Math.max(...clip.listSamplers().map(s => s.getInput().getArray().at(-1))), some = name.startsWith('hold') ? 3 : 8
    for (let k = 0; k < some; k++) every.push(pose(name, end * k / (some - 1)))
  }
  return { folds: FOLDS.map(([name, time]) => pose(name, time)), every }
}

/** Points of the suit that lie under a rigid plate and carry it, and the points of the plate on them: a few at rest, and the nearest in every fold. Without them a plate floats over a joint that bends. */
function carriers(index, position, joints, weights, level, folded) {
  const reach = CARRY[level], few = level > 2
  const count = position.length / 3, parent = Int32Array.from({ length: count }, (_, i) => i), found = new Map(), find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i }
  for (let i = 0; i < count; i++) { const key = [0, 1, 2].map(a => Math.round(position[i * 3 + a] * 1e4)).join(); if (found.has(key)) parent[find(i)] = find(found.get(key)); else found.set(key, i) }
  for (let t = 0; t < index.length; t += 3) { parent[find(index[t])] = find(index[t + 1]); parent[find(index[t + 1])] = find(index[t + 2]) }
  const pieces = new Map()
  for (const i of new Set(index)) { const at = find(i); if (!pieces.has(at)) pieces.set(at, []); pieces.get(at).push(i) }
  const rigid = piece => piece.every(i => weights[i * 4] > 0.995 && joints[i * 4] === joints[piece[0] * 4]), far = (i, k, at = position) => Math.hypot(at[i * 3] - at[k * 3], at[i * 3 + 1] - at[k * 3 + 1], at[i * 3 + 2] - at[k * 3 + 2])
  const all = [...pieces.values()], soft = all.filter(p => !rigid(p)).flat(), kept = new Set()
  for (const piece of all.filter(rigid)) {
    const spread = [], under = new Set()
    for (const i of piece) if (spread.every(k => far(i, k) > reach)) spread.push(i)
    for (const i of spread) { let best = 0.04, at = -1; for (const k of soft) { const d = far(i, k); if (d < best) { best = d; at = k } } if (at >= 0) kept.add(at) }
    for (const k of soft) if (spread.some(i => far(i, k) < reach + 0.03)) under.add(k)
    // The surface between points may be what touches, so the three nearest stay. The last level only has triangles for one.
    if (under.size) for (const at of folded) {
      const list = Array.from(under, k => { let best = Infinity, on = 0; for (const i of piece) { const d = far(i, k, at); if (d < best) { best = d; on = i } } return [best, k, on] }).sort((x, y) => x[0] - y[0])
      kept.add(list[0][2])
      for (const [, k] of list.slice(0, few ? 1 : 3)) kept.add(k)
    }
  }
  // Plates on different bones that touch at rest keep the points where they do. The last level goes without.
  const plates = few ? [] : all.filter(rigid).map(some => ({ some, joint: joints[some[0] * 4], box: [0, 1, 2].map(a => { let lo = Infinity, hi = -Infinity; for (const i of some) { lo = Math.min(lo, position[i * 3 + a]); hi = Math.max(hi, position[i * 3 + a]) } return [lo, hi] }) }))
  for (const p of plates) for (const q of plates) {
    if (p.joint >= q.joint || p.box.some(([lo, hi], a) => lo > q.box[a][1] + TOUCH || hi < q.box[a][0] - TOUCH)) continue
    let best = TOUCH, pair = []
    for (const i of p.some) for (const k of q.some) { const d = far(i, k); if (d < best) { best = d; pair = [i, k] } }
    for (const i of pair) kept.add(i)
  }
  return kept
}

/** Collapses edges while keeping shading, texture seams and the shape that the body has in its deepest folds. */
function simplify(primitive, level, triangles, poses, kind, glass) {
  const get = name => primitive.getAttribute(name).getArray(), still = get('POSITION'), normal = get('NORMAL'), uv = get('TEXCOORD_0'), joints = get('JOINTS_0'), weights = get('WEIGHTS_0')
  const full = new Uint32Array(primitive.getIndices().getArray())
  if (full.length / 3 <= triangles) return
  let position = still
  const count = position.length / 3, { folds, every, all } = poses, wide = 5 + folds.length * 3, extra = new Float32Array(count * wide), spot = [0, 0, 0]
  const bend = (bones, i) => {
    spot[0] = spot[1] = spot[2] = 0
    for (let k = i * 4; k < i * 4 + 4; k++) {
      const w = weights[k]
      if (!w) continue
      const e = bones[joints[k]], x = position[i * 3], y = position[i * 3 + 1], z = position[i * 3 + 2]
      for (let a = 0; a < 3; a++) spot[a] += w * (e[a] * x + e[4 + a] * y + e[8 + a] * z + e[12 + a])
    }
    return spot
  }
  let reach = 0
  for (let a = 0; a < 3; a++) { let lo = Infinity, hi = -Infinity; for (let i = a; i < position.length; i += 3) { lo = Math.min(lo, position[i]); hi = Math.max(hi, position[i]) } reach = Math.max(reach, hi - lo) }
  for (let i = 0; i < count; i++) {
    extra.set([normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2], uv[i * 2], uv[i * 2 + 1]], i * wide)
    folds.forEach((bones, m) => bend(bones, i).forEach((v, a) => { extra[i * wide + 5 + m * 3 + a] = v / reach }))
  }
  const priority = [LEAN[level], LEAN[level], LEAN[level], 0.5, 0.5, ...Array(wide - 5).fill(FOLD[level])], locked = new Uint8Array(count)
  if (level) {
    const folded = folds.map(bones => { const at = new Float32Array(count * 3); for (let i = 0; i < count; i++) at.set(bend(bones, i), i * 3); return at })
    for (const i of carriers(full, position, joints, weights, level, folded)) locked[i] = 1
    if (kind === 'body') for (let i = 0; i < count; i++) for (let k = 0; k < glass.length && locked[i] < 2; k += 3) if (Math.abs(position[i * 3] - glass[k]) < RIM && position[i * 3 + 1] > glass[k + 1] - RIM && position[i * 3 + 1] < glass[k + 1] + BROW && Math.abs(position[i * 3 + 2] - glass[k + 2]) < 0.045) locked[i] = 2
  }
  let index = full, error = 0, torn = [], best = extra
  for (let round = 0; round < 8; round++) {
    const held = locked.map(Boolean)
    if (FINE[level]) {
      let left = 0
      position = still.slice(); best = extra.slice(); index = full.slice()
      ;[left, error] = MeshoptSimplifier.simplifyWithUpdate(index, position, 3, best, wide, priority, held, triangles * 3, 1)
      index = index.slice(0, left)
    } else [index, error] = MeshoptSimplifier.simplifyWithAttributes(full, position, 3, extra, wide, priority, held, triangles * 3, 1, level ? [] : ['Prune'])
    // Where an edge tears in some pose, the points of the full mesh stay, and it starts again.
    const edges = new Map()
    for (let t = 0; t < index.length; t += 3) for (const [p, q] of [[index[t], index[t + 1]], [index[t + 1], index[t + 2]], [index[t + 2], index[t]]]) {
      if (p < q && (weights[p * 4] < 0.995 || weights[q * 4] < 0.995 || joints[p * 4] !== joints[q * 4])) edges.set(p * count + q, [p, q])
    }
    torn = []
    const used = [...new Set([...edges.values()].flat())], at = new Float32Array(count * 3), gap = (from, p, q) => Math.hypot(from[p * 3] - from[q * 3], from[p * 3 + 1] - from[q * 3 + 1], from[p * 3 + 2] - from[q * 3 + 2])
    const bad = new Set()
    for (const bones of FINE[level] ? all : every) {
      for (const i of used) at.set(bend(bones, i), i * 3)
      for (const [key, [p, q]] of edges) if (!bad.has(key) && gap(at, p, q) > gap(position, p, q) * STRETCH + SLACK) { bad.add(key); torn.push([p, q]) }
    }
    if (!torn.length) break
    for (const [p, q] of torn) {
      const mid = [0, 1, 2].map(a => (position[p * 3 + a] + position[q * 3 + a]) / 2), r = gap(position, p, q) / 2 + 0.008
      for (let i = 0; i < count; i++) if (!locked[i] && weights[i * 4] < 0.995 && Math.hypot(position[i * 3] - mid[0], position[i * 3 + 1] - mid[1], position[i * 3 + 2] - mid[2]) < r) locked[i] = 1
    }
  }
  if (torn.length) console.log(torn.length + ' edges still tear')
  if (FINE[level]) {
    for (const i of new Set(index)) {
      const [x, y, z, u, v] = best.subarray(i * wide, i * wide + 5), long = Math.hypot(x, y, z) || 1
      normal.set([x / long, y / long, z / long], i * 3); uv.set([u, v], i * 2)
    }
    for (const [name, list] of [['POSITION', position], ['NORMAL', normal], ['TEXCOORD_0', uv]]) primitive.setAttribute(name, primitive.getAttribute(name).clone().setArray(list))
  }
  const grow = kind === 'optic' ? 0 : GROW[level]
  if (grow) { const to = Float32Array.from(position, (v, i) => v + (locked[i / 3 | 0] === 2 ? 0 : normal[i] * grow)); primitive.setAttribute('POSITION', primitive.getAttribute('POSITION').clone().setArray(to)) }
  // Keep only the vertices that are still used.
  const place = new Map(), used = []
  const compact = Array.from(index, v => { let at = place.get(v); if (at === undefined) { place.set(v, at = used.length); used.push(v) } return at })
  for (const name of primitive.listSemantics()) {
    const a = primitive.getAttribute(name), size = a.getElementSize(), from = a.getArray(), to = new from.constructor(used.length * size)
    used.forEach((v, i) => { for (let k = 0; k < size; k++) to[i * size + k] = from[v * size + k] })
    primitive.setAttribute(name, a.clone().setArray(to))
  }
  primitive.setIndices(primitive.getIndices().clone().setArray(new Uint32Array(compact)))
  return { error, kept: locked.reduce((sum, v) => sum + !!v, 0) }
}

async function pack(name, budget) {
  const doc = await io.read(build + name + '.raw.glb'), list = [], poses = budget && poser(doc)
  const glass = doc.getRoot().listMeshes().find(m => m.getName() === 'optic_0')?.listPrimitives()[0].getAttribute('POSITION').getArray()
  if (budget) {
    // Moments as the game shows them, and the clips as they are.
    const { source } = await load(name + '.raw', pathToFileURL(build)), play = [0, 2, 3, 4].flatMap(seed => [...moments(anatomyOf(source), 20, seed)].map(([, skin]) => skin)), all = play.concat(poses.every.filter((_, i) => i % 6 === 0).map(bones => Float32Array.from(bones.flat())))
    poses.all = poses.every.concat(play.map(skin => source.bones.map((_, i) => skin.subarray(i * 16, i * 16 + 16))))
    for (const [level, fine] of FINE.entries()) {
      if (!fine) continue
      const some = doc.getRoot().listMeshes().filter(m => m.getName().endsWith('_' + level)).map(m => m.listPrimitives()[0]), get = (p, key) => p.getAttribute(key).getArray()
      const shows = await showing(some.map(p => ({ position: get(p, 'POSITION'), joints: get(p, 'JOINTS_0'), weights: get(p, 'WEIGHTS_0'), index: p.getIndices().getArray() })), all)
      some.forEach((p, i) => {
        // The glass stays whole. The game draws it with a depth of its own.
        if (p.getMaterial().getName() !== 'optic') p.setIndices(p.getIndices().clone().setArray(p.getIndices().getArray().filter((_, k) => shows[i][k / 3 | 0])))
        console.log(`level ${level}: ${shows[i].reduce((sum, v) => sum + v, 0)} of ${shows[i].length} triangles show`)
      })
    }
  }
  for (const mesh of doc.getRoot().listMeshes()) {
    const [, kind, level] = /^(.*)_(\d)$/.exec(mesh.getName()) ?? []
    for (const p of mesh.listPrimitives()) {
      const { error = 0, kept = 0 } = (budget?.[kind] && simplify(p, Number(level), budget[kind][level], poses, kind, glass)) || {}
      list.push({ mesh: mesh.getName(), triangles: p.getIndices().getCount() / 3, vertices: p.getAttribute('POSITION').getCount(), error: Number(error.toFixed(4)), kept })
    }
    for (const p of mesh.listPrimitives()) {
      const grid = (key, steps) => { const a = p.getAttribute(key); a.setArray(a.getArray().map(v => Math.round(v * steps) / steps)) }
      grid('POSITION', 16384); grid('TEXCOORD_0', 8192)
    }
  }
  // Turns keep 15 bits, moves a sixteenth of a millimetre.
  for (const clip of doc.getRoot().listAnimations()) for (const channel of clip.listChannels()) {
    const output = channel.getSampler().getOutput(), values = output.getArray()
    if (channel.getTargetPath() === 'rotation') output.setArray(Int16Array.from(values, v => Math.round(v * 32767))).setNormalized(true)
    else output.setArray(values.map(v => Math.round(v * 16384) / 16384))
  }
  await doc.transform(dedup(), prune({ keepAttributes: true, keepLeaves: true }),
    quantize({ pattern: /^(NORMAL|TANGENT|WEIGHTS_0)$/, quantizeNormal: 10 }), reorder({ encoder: MeshoptEncoder, target: 'size' }), unpartition())
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  await mkdir(out, { recursive: true })
  await writeFile(out + name + '.glb', await io.writeBinary(doc))
  console.table(list)
  console.log(name, ((await stat(out + name + '.glb')).size / 1e6).toFixed(2), 'MB')
}

/** A normal map with x in the colour and y in the opacity, as the tools have theirs. In blocks it comes closer to the source than three channels do, in less than half the space. */
async function apart(file) {
  const { data, info } = await sharp(file).removeAlpha().toColourspace('rgb16').raw({ depth: 'ushort' }).toBuffer({ resolveWithObject: true })
  const from = new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2), out = new Uint16Array(info.width * info.height * 4)
  for (let i = 0, j = 0; j < out.length; i += 3, j += 4) { out[j] = out[j + 1] = out[j + 2] = from[i]; out[j + 3] = from[i + 1] }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).toColourspace('rgb16').png({ compressionLevel: 1 }).toBuffer()
}

await pack('runner', BUDGET)
await pack('arms')
const models = process.argv.includes('--models')
if (!process.argv.includes('--no-textures')) {
  const jobs = []
  if (!models) for (const sheet of ['body', 'arms']) for (const [map, kind] of [['base', 'color'], ['normal', 'normal'], ['orm', 'orm'], ['mask', 'orm']]) {
    const source = `${build}${sheet}_${map}.png`
    if (existsSync(source) && map === 'normal') jobs.push({ source: await apart(source), out: `${out}${sheet}_${map}.ktx2`, kind, etc1s: true, quality: 255 })
    else if (existsSync(source)) jobs.push({ source, out: `${out}${sheet}_${map}.ktx2`, kind, ...(LOSS[sheet][map] ? { lambda: LOSS[sheet][map] } : {}), ...(map === 'orm' ? { size: 1024, normal: `${build}${sheet}_normal.png` } : map === 'mask' ? { size: 1024 } : {}) })
  }
  if (jobs.length) await textures(jobs)
  for (const job of jobs) console.log(job.out.slice(out.length), ((await stat(job.out)).size / 1e6).toFixed(2), 'MB')
  let bytes = 0
  for (const file of await readdir(out)) bytes += (await stat(out + file)).size
  console.log('all', (bytes / 1e6).toFixed(2), 'MB', bytes > LIMIT * 1e6 ? 'TOO LARGE, limit ' + LIMIT : '')
  // The finished set moves in at once, so nobody builds with half of it. A model without its textures stays in the scratch folder.
  await mkdir(home, { recursive: true })
  const files = (await readdir(out)).filter(file => !models || file.endsWith('.glb'))
  for (const file of files) await copyFile(out + file, home + file + '.new')
  for (const file of files) await rename(home + file + '.new', home + file)
}
process.exit(0)
