// Finishes the tools: compresses the textures, adds the clips, makes the world models and writes grips.json.
// node tools/heavy.mjs --light 8 -- node tools/forge/tools/assemble.mjs <folder of make.py> <assets/tools> [tool ...]
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile, stat, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMaterialsEmissiveStrength, KHRTextureBasisu } from '@gltf-transform/extensions'
import { NodeIO } from '@gltf-transform/core'
import { dedup, prune, quantize, reorder, simplifyPrimitive, unpartition, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import { texture } from '../pack.mjs'
import { clips } from './clips.mjs'

const NAMES = ['riveter', 'breaker', 'arc', 'piledriver', 'plumbline', 'pickups']
/** Triangles of the two world models. */
const LODS = [6000, 1500]
/**
 * How each map is stored. ETC1S has one colour and four steps of brightness for a block of pixels, which ruins a normal map. With its two directions apart,
 * one as brightness and one as opacity, it comes closer to the source than UASTC with rate-distortion does, in less than half the space.
 */
const MAPS = {
  base: { kind: 'color', etc1s: true, quality: 255 },
  normal: { kind: 'normal', etc1s: true, quality: 255, apart: true },
  orm: { kind: 'orm', size: 1024, lambda: 2.5 },
  glow: { kind: 'color', size: 512, etc1s: true, quality: 160 },
}
/** How strongly the light of hot parts shows on the body around them. The next rivet glows, its neighbours do not. */
const SPILL = { riveter: 0.3, arc: 0.7 }
/** Materials that need no texture: colour, roughness, opacity and light. */
const PLAIN = {
  glass: { color: [0.62, 0.74, 0.70, 0.16], roughness: 0.05 },
  aqua: { color: [0.16, 0.52, 0.45, 0.62], roughness: 0.06 },
  lens: { color: [0.60, 0.70, 0.78, 0.10], roughness: 0.02 },
  hot: { color: [0.10, 0.035, 0.02, 1], roughness: 0.6, glow: [1, 0.20, 0.022], strength: 5 },
  arc: { color: [0.2, 0.15, 0.3, 1], roughness: 0.5, glow: [0.50, 0.31, 1], strength: 7 },
  filament: { color: [0.2, 0.15, 0.3, 1], roughness: 0.5, glow: [0.46, 0.25, 1], strength: 5 },
  level: { color: [0.05, 0.3, 0.2, 1], roughness: 0.3, glow: [0.16, 1, 0.55], strength: 1.6 },
  pale: { color: [0.3, 0.34, 0.36, 1], roughness: 0.3, glow: [0.78, 0.92, 1], strength: 1.6 },
  fuse: { color: [0.36, 0.32, 0.26, 1], roughness: 0.4, glow: [1, 0.9, 0.74], strength: 2 },
}

/** The left hand usually holds an upright handle. Under the long sleeve of the Plumbline it lies open. This is the turn of that hand from the first case. */
const UNDER = { plumbline: [-0.2507, -0.5567, 0.6923, 0.3847] }

const [from, to, ...only] = process.argv.slice(2)
if (!to) { console.error('node tools/forge/tools/assemble.mjs <folder> <target> [tool ...]'); process.exit(2) }
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
await mkdir(to, { recursive: true })
const grips = existsSync(join(to, 'grips.json')) ? JSON.parse(await readFile(join(to, 'grips.json'), 'utf8')) : { tools: {} }

/** A normal map with x in the colour and y in the opacity. Whoever reads it finds z, because a normal has length one. */
async function apart(file, size) {
  const { data, info } = await sharp(file).removeAlpha().toColourspace('rgb16').raw({ depth: 'ushort' }).toBuffer({ resolveWithObject: true })
  const from = new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2), k = info.width / (size ?? info.width), width = info.width / k, height = info.height / k, out = new Uint16Array(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sum = [0, 0, 0]
    for (let v = 0; v < k; v++) for (let u = 0; u < k; u++) for (let c = 0; c < 3; c++) sum[c] += from[((y * k + v) * info.width + x * k + u) * 3 + c] / 32767.5 - 1
    const long = Math.hypot(...sum) || 1, [right, up] = sum.map(n => Math.round((n / long + 1) * 32767.5)), at = (y * width + x) * 4
    out[at] = out[at + 1] = out[at + 2] = right
    out[at + 3] = up
  }
  return sharp(out, { raw: { width, height, channels: 4 } }).toColourspace('rgb16').png({ compressionLevel: 1 }).toBuffer()
}

const flip = ([x, y, z]) => [x, z, -y]
const quaternion = ([axis, degrees]) => {
  const [x, y, z] = flip(axis), l = Math.hypot(x, y, z), h = degrees * Math.PI / 360, s = Math.sin(h) / l
  return [x * s, y * s, z * s, Math.cos(h)]
}

function animate(doc, buffer, nodes, name, { length, nodes: moved }) {
  const animation = doc.createAnimation(name)
  // Dense while it is fast, sparser later. Steps stay sharp through pairs of keys.
  const times = []
  for (let t = 0; t < length - 1e-6; t += t < 0.12 ? 1 / 240 : 1 / 80) times.push(t)
  times.push(length)
  for (const [id, tracks] of Object.entries(moved)) {
    const node = nodes.get(id)
    if (!node) throw new Error(`${name}: no node ${id}`)
    const rest = node.getTranslation()
    const add = (target, pathName, type, width, value) => {
      let last = null
      const keys = [], values = []
      const all = times.map(t => value(t))
      if (pathName === 'rotation') for (let i = 1; i < all.length; i++) if (all[i].reduce((s, v, k) => s + v * all[i - 1][k], 0) < 0) all[i] = all[i].map(v => -v)
      const near = (a, b, c, f) => a.every((v, k) => Math.abs(v + (c[k] - v) * f - b[k]) < (pathName === 'translation' ? 2e-5 : 4e-4))
      for (let i = 0; i < times.length; i++) {
        // Skips keys that a straight line already gives.
        if (last !== null && i < times.length - 1) {
          let straight = true
          for (let j = last + 1; j <= i && straight; j++) straight = near(all[last], all[j], all[i + 1], (times[j] - times[last]) / (times[i + 1] - times[last]))
          if (straight) continue
        }
        last = i
        keys.push(times[i])
        values.push(...all[i])
      }
      const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(keys)).setBuffer(buffer)
      const output = doc.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer)
      const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR')
      animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(target).setTargetPath(pathName).setSampler(sampler))
      if (width !== values.length / keys.length) throw new Error(`${name}.${id}.${pathName}`)
    }
    if (tracks.move) add(node, 'translation', 'VEC3', 3, t => flip(tracks.move(t)).map((v, i) => rest[i] + v / 1000))
    if (tracks.turn) add(node, 'rotation', 'VEC4', 4, t => quaternion(tracks.turn(t)))
    if (tracks.size) add(node, 'scale', 'VEC3', 3, t => { const v = tracks.size(t); return (Array.isArray(v) ? [v[0], v[2], v[1]] : [v, v, v]).map(x => Math.max(x, 1e-4)) })
    if (tracks.morph) add(node.listChildren().find(n => n.getMesh()?.listPrimitives()[0].listTargets().length) ?? node, 'weights', 'SCALAR', 1, t => [tracks.morph(t)])
  }
}

/** Joins every part in its rest place, one primitive per material, and thins it out. */
function worldModels(doc, buffer, root, name) {
  const groups = new Map()
  const visit = (node, at) => {
    const t = node.getTranslation(), here = [at[0] + t[0], at[1] + t[1], at[2] + t[2]]
    for (const p of node.getMesh()?.listPrimitives() ?? []) {
      const m = p.getMaterial()
      if (['glass', 'lens', 'filament'].includes(m.getName())) continue
      if (!groups.has(m)) groups.set(m, { position: [], normal: [], uv: [], index: [] })
      const g = groups.get(m), base = g.position.length / 3
      const pos = p.getAttribute('POSITION').getArray(), nor = p.getAttribute('NORMAL').getArray(), uv = p.getAttribute('TEXCOORD_0')?.getArray()
      for (let i = 0; i < pos.length; i += 3) g.position.push(pos[i] + here[0], pos[i + 1] + here[1], pos[i + 2] + here[2])
      for (const v of nor) g.normal.push(v)
      if (uv) for (const v of uv) g.uv.push(v); else for (let i = 0; i < pos.length / 3 * 2; i++) g.uv.push(0)
      for (const i of p.getIndices().getArray()) g.index.push(i + base)
    }
    for (const child of node.listChildren()) visit(child, here)
  }
  visit(root, [0, 0, 0])
  const total = [...groups.values()].reduce((n, g) => n + g.index.length / 3, 0), made = []
  LODS.forEach((goal, level) => {
    const mesh = doc.createMesh(`${name}.lod${level + 1}`), node = doc.createNode(`lod${level + 1}`).setMesh(mesh)
    let count = 0
    for (const [material, g] of groups) {
      const n = g.position.length / 3
      const position = new Float32Array(g.position), attributes = new Float32Array(n * 5)
      for (let i = 0; i < n; i++) { attributes.set(g.normal.slice(i * 3, i * 3 + 3), i * 5); attributes.set(g.uv.slice(i * 2, i * 2 + 2), i * 5 + 3) }
      const share = Math.max(60, Math.round(goal * g.index.length / 3 / total)) * 3
      let [index] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(g.index), position, 3, attributes, 5, [0.25, 0.25, 0.25, 0.6, 0.6], null, share, 0.06, ['Permissive', 'Prune'])
      if (index.length > share * 1.15) [index] = MeshoptSimplifier.simplifyWithAttributes(index, position, 3, attributes, 5, [0.05, 0.05, 0.05, 0.1, 0.1], null, share, 0.2, ['Permissive', 'Prune'])
      if (index.length > share * 1.3) [index] = MeshoptSimplifier.simplifySloppy(index, position, 3, null, share, 0.1)
      const [remap, unique] = MeshoptSimplifier.compactMesh(index)
      const take = (source, width) => { const out = new Float32Array(unique * width); for (let i = 0; i < n; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < width; k++) out[remap[i] * width + k] = source[i * width + k]; return out }
      const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
      mesh.addPrimitive(doc.createPrimitive().setMaterial(material).setIndices(accessor('SCALAR', unique < 65536 ? new Uint16Array(index) : index))
        .setAttribute('POSITION', accessor('VEC3', take(position, 3))).setAttribute('NORMAL', accessor('VEC3', take(g.normal, 3))).setAttribute('TEXCOORD_0', accessor('VEC2', take(g.uv, 2))))
      count += index.length / 3
    }
    made.push({ node, count })
  })
  return made
}

/** Things on the floor stand by the dozen and have one model for every distance. The flat marker keeps every edge, a coarser one shows at once. */
const thin = doc => {
  for (const thing of doc.getRoot().listScenes()[0].listChildren()) if (thing.getName() !== 'marker') thing.traverse(node => {
    for (const p of node.getMesh()?.listPrimitives() ?? []) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: 0.4, error: 0.005 })
  })
}

for (const name of only.length ? only : NAMES) {
  const source = join(from, name)
  if (!existsSync(source + '.json')) { console.log(name + ' is not baked yet'); continue }
  const info = JSON.parse(await readFile(source + '.json', 'utf8'))
  const doc = await io.read(source + '.glb'), root = doc.getRoot(), scene = root.getDefaultScene() ?? root.listScenes()[0]
  const buffer = root.listBuffers()[0]
  const nodes = new Map(root.listNodes().map(n => [n.getName(), n]))
  const glow = doc.createExtension(KHRMaterialsEmissiveStrength)

  // Materials.
  doc.createExtension(KHRTextureBasisu).setRequired(true)
  const maps = {}
  await Promise.all(Object.entries(MAPS).map(async ([map, { kind, apart: split, ...rest }]) => {
    // Things on the floor are never as close as the tool in the hands.
    const options = name === 'pickups' ? { ...rest, size: (rest.size ?? 2048) / 2 } : rest
    const file = `${source}_${map}.png`
    if (!existsSync(file)) return
    // Each step of the pipeline is slow, so finished textures are kept beside their source.
    const kept = `${source}_${map}.ktx2`
    if (!existsSync(kept) || (await stat(kept)).mtimeMs < (await stat(file)).mtimeMs) await writeFile(kept, await texture(split ? await apart(file, options.size) : file, { kind, ...options, normal: map === 'orm' ? `${source}_normal.png` : null }))
    maps[map] = doc.createTexture(`${name}_${map}`).setImage(new Uint8Array(await readFile(kept))).setMimeType('image/ktx2')
  }))
  for (const m of root.listMaterials()) {
    // Blender numbers names that it has seen before.
    m.setName(m.getName().replace(/\.\d+$/, ''))
    const plain = PLAIN[m.getName()]
    if (plain) {
      m.setBaseColorFactor(plain.color).setRoughnessFactor(plain.roughness).setMetallicFactor(0)
      if (plain.color[3] < 1) m.setAlphaMode('BLEND')
      if (plain.glow) m.setEmissiveFactor(plain.glow).setExtension('KHR_materials_emissive_strength', glow.createEmissiveStrength().setEmissiveStrength(plain.strength))
    } else {
      m.setName(name).setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(1).setMetallicFactor(1)
      m.setBaseColorTexture(maps.base).setNormalTexture(maps.normal).setMetallicRoughnessTexture(maps.orm).setOcclusionTexture(maps.orm)
      if (maps.glow) m.setEmissiveTexture(maps.glow).setEmissiveFactor(Array(3).fill(SPILL[name] ?? 0.5))
    }
  }

  // Named places as empty nodes.
  const world = new Map()
  const place = (node, at) => { const t = node.getTranslation(), p = t.map((v, i) => v + at[i]); world.set(node, p); for (const c of node.listChildren()) place(c, p) }
  for (const n of scene.listChildren()) place(n, [0, 0, 0])
  for (const [id, p] of Object.entries(info.points)) {
    const parent = nodes.get(p.node), at = world.get(parent)
    parent.addChild(doc.createNode('at_' + id).setTranslation(p.at.map((v, i) => v - at[i])))
  }

  for (const [clip, spec] of Object.entries(clips[name] ?? {})) animate(doc, buffer, nodes, clip, spec)

  let lods = []
  if (info.items) {
    const empty = nodes.get('body')
    if (empty && !empty.listChildren().length && !empty.getMesh()) empty.dispose()
    for (const n of scene.listChildren()) n.setTranslation([0, 0, 0])
  } else {
    const body = nodes.get('body').setName('hands')
    lods = worldModels(doc, buffer, body, name)
    for (const { node } of lods) scene.addChild(node)
    grips.tools[name] = {
      hold: info.hold, axes: info.axes,
      right: { at: info.points.grip_r.at, lean: 9 },
      left: { at: info.points.grip_l.at, ...(UNDER[name] && { turn: UNDER[name] }) },
      muzzle: info.points.muzzle.at,
      ...(info.points.lens && { lens: info.points.lens.at }),
      loops: Object.entries(clips[name]).filter(([, c]) => c.loop).map(([id]) => id),
    }
  }

  // Same treatment as the shared packer: floats on a fine grid for places, small integers for directions.
  const seen = new Set()
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
    if (mesh.getName().includes('.lod') || PLAIN[p.getMaterial()?.getName()]) p.setAttribute('TANGENT', null)
    for (const id of ['POSITION', 'TEXCOORD_0']) {
      const a = p.getAttribute(id), steps = id === 'POSITION' ? 16384 : 8192
      if (!a || seen.has(a)) continue
      seen.add(a)
      a.setArray(new Float32Array(a.getArray()).map(v => Math.round(v * steps) / steps))
    }
  }
  await doc.transform(dedup(), prune({ keepAttributes: true, keepLeaves: true }), weld(),
    ...info.items ? [thin, prune({ keepAttributes: true, keepLeaves: true })] : [],
    quantize({ pattern: /^(NORMAL|TANGENT)$/, quantizeNormal: 10 }), reorder({ encoder: MeshoptEncoder, target: 'size' }), unpartition())
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  const target = join(to, name + '.glb')
  await writeFile(target, await io.writeBinary(doc))
  const size = async file => existsSync(file) ? ((await stat(file)).size / 1e6).toFixed(2) : '-'
  console.log(`${name}: ${info.total} triangles, world ${lods.map(l => l.count).join(' / ') || '-'}, ${await size(target)} MB (base ${await size(source + '_base.ktx2')}, normal ${await size(source + '_normal.ktx2')}, orm ${await size(source + '_orm.ktx2')}, glow ${await size(source + '_glow.ktx2')})`)
}
await writeFile(join(to, 'grips.json'), JSON.stringify(grips, null, 1) + '\n')
process.exit(0)
