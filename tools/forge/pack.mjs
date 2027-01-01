// Turns raw exports into shipping files.
//   node tools/forge/pack.mjs texture <in.png|exr> <out.ktx2> [--kind color|normal|orm|mask|hdr] [--size N] [--normal n.png] [--lambda x] [--etc1s]
//   node tools/forge/pack.mjs set <prefix> <out prefix> [--size N]       <prefix>_base.png, _normal.png, _orm.png, _mask.png to KTX2
//   node tools/forge/pack.mjs jobs <jobs.json>                          a list of { source, out, kind, ... }
//                                                                       kind hdr takes an .exr, or raw half floats with width and height
//   node tools/forge/pack.mjs thin <folder of a bake> <out folder>      its light once more, without the room that no face shows
//   node tools/forge/pack.mjs glb <in.glb> <out.glb> [--textures embed|none] [--max-size N] [--instance]
//   node tools/forge/pack.mjs cube <out.ktx2> <+x.exr> <-x.exr> <+y.exr> <-y.exr> <+z.exr> <-z.exr>
//   node tools/forge/pack.mjs report <file or folder> ...
import { readFile, writeFile, readdir, stat, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { zstdCompressSync, zstdDecompressSync, constants as zlib } from 'node:zlib'
import { availableParallelism } from 'node:os'

// What each kind of image needs. lambda trades size for error in UASTC blocks.
const KINDS = {
  color: { srgb: true, lambda: 1.5 },
  normal: { normal: true, lambda: 0.75 },
  orm: { lambda: 1.5 },
  mask: { lambda: 2 },
  hdr: { hdr: true }
}

let module_
async function basis() {
  if (!module_) {
    // The package only exports its wrapper. The encoder itself has the switches we need.
    const wrapper = import.meta.resolve('ktx2-encoder')
    const load = (await import(new URL('../basis/basis_encoder.js', wrapper).href)).default
    module_ = await load({ print() {}, printErr() {} })
    module_.initializeBasis()
  }
  return module_
}

/** Linear float pixels of an image file, tightly packed RGBA. */
async function pixels(file, { srgb, size }) {
  const { default: sharp } = await import('sharp')
  const image = typeof file === 'string' ? sharp(file, { limitInputPixels: false }) : sharp(file)
  const { data, info } = await image.ensureAlpha().toColourspace('rgb16').raw({ depth: 'ushort' }).toBuffer({ resolveWithObject: true })
  const source = new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2)
  let out = new Float32Array(source.length)
  for (let i = 0; i < source.length; i++) {
    const v = source[i] / 65535
    out[i] = srgb && i % 4 !== 3 ? (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) : v
  }
  let level = { width: info.width, height: info.height, data: out }
  while (size && Math.max(level.width, level.height) > size) level = half(level)
  return level
}

/** Halves an image. Edges wrap, because nearly every texture here tiles. */
function half({ width, height, data }) {
  const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1), out = new Float32Array(w * h * 4)
  const sx = width > 1 ? 1 : 0, sy = height > 1 ? 1 : 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
    const a = (y * 2 * width + x * 2) * 4 + c
    out[(y * w + x) * 4 + c] = (data[a] + data[a + sx * 4] + data[a + sy * width * 4] + data[a + (sy * width + sx) * 4]) / 4
  }
  return { width: w, height: h, data: out }
}

/** All levels of a texture. Normals lose length as they are averaged. That lost length becomes roughness, so distant metal does not sparkle. */
function chain(first, kind, normals) {
  const levels = [first]
  while (levels.at(-1).width > 4 || levels.at(-1).height > 4) levels.push(half(levels.at(-1)))
  if (kind.normal) return levels.map(({ width, height, data }) => {
    const out = new Float32Array(data.length)
    for (let i = 0; i < data.length; i += 4) {
      const x = data[i] * 2 - 1, y = data[i + 1] * 2 - 1, z = data[i + 2] * 2 - 1, l = Math.hypot(x, y, z) || 1
      out[i] = x / l * 0.5 + 0.5; out[i + 1] = y / l * 0.5 + 0.5; out[i + 2] = z / l * 0.5 + 0.5; out[i + 3] = 1
    }
    return { width, height, data: out }
  })
  if (normals) {
    let n = normals
    while (n.width > first.width) n = half(n)
    for (let k = 0; k < levels.length; k++, n = half(n)) {
      const { data, width } = levels[k]
      if (n.width !== width) break
      for (let i = 0; i < data.length; i += 4) {
        const r = Math.min(1, Math.hypot(n.data[i] * 2 - 1, n.data[i + 1] * 2 - 1, n.data[i + 2] * 2 - 1))
        const alpha = data[i + 1] ** 2, spread = Math.min(0.18, 0.5 * (1 - r) / Math.max(r, 0.2))
        data[i + 1] = Math.min(1, Math.sqrt(Math.sqrt(alpha * alpha + spread)))
      }
    }
  }
  return levels
}

/**
 * ETC1S keeps five bits per channel for a block of 4 x 4 pixels, which turns soft pale colours into yellow and blue clouds.
 * A little noise per block, below what the eye sees, makes the average right again.
 */
function dither(bytes, width, height, amount = 4) {
  let seed = 1
  const random = () => (seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0, (seed >>> 0) / 2 ** 32)
  for (let y = 0; y < height; y += 4) for (let x = 0; x < width; x += 4) for (let c = 0; c < 3; c++) {
    const shift = (random() + random() - 1) * amount
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const at = ((y + j) * width + x + i) * 4 + c
      bytes[at] = Math.max(0, Math.min(255, Math.round(bytes[at] + shift)))
    }
  }
  return bytes
}

/** Float level to 8 bit RGBA. */
function quantized({ data }, kind) {
  const bytes = new Uint8Array(data.length)
  for (let i = 0; i < bytes.length; i++) {
    let v = Math.min(1, Math.max(0, data[i]))
    if (kind.srgb && i % 4 !== 3) v = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
    bytes[i] = Math.round(v * 255)
  }
  return bytes
}

/** One image, or one strip of it, to a bare KTX2 file. */
function encodeStrip(m, { bytes, width, height, kind: name, options }) {
  const kind = KINDS[name]
  const e = new m.BasisEncoder()
  try {
    e.setCreateKTX2File(true)
    e.setKTX2UASTCSupercompression(false)
    e.setUASTC(!options.etc1s)
    e.setMipGen(!!options.etc1s)
    if (kind.srgb) e.setSRGBPreset(); else if (kind.normal) e.setNormalMapPreset(); else e.setLinearPreset()
    e.setPerceptual(!!kind.srgb && !options.etc1s)
    e.setKTX2AndBasisSRGBTransferFunc(!!kind.srgb)
    if (options.etc1s) {
      e.setQualityLevel(options.quality ?? 200)
      e.setETC1SCompressionLevel(2)
      e.setMipWrapping(true)
    } else {
      e.setPackUASTCFlags(2)
      const lambda = options.lambda ?? kind.lambda
      if (lambda > 0) { e.setRDOUASTC(true); e.setRDOUASTCQualityScalar(lambda); e.setRDOUASTCDictSize(4096) }
    }
    e.setSliceSourceImage(0, bytes, width, height, 0)
    const out = new Uint8Array(width * height * 4 + 65536)
    const length = e.encode(out)
    if (!length) throw new Error('Encoding failed')
    return out.slice(0, length)
  } finally { e.delete() }
}

/** An EXR file, or half float RGBA pixels when a width is given. */
function encodeHdr(m, file, width = 0, height = 0) {
  const e = new m.BasisEncoder()
  try {
    e.setCreateKTX2File(true)
    e.setKTX2UASTCSupercompression(false)
    e.setHDR(true)
    e.setUASTCHDRQualityLevel(2)
    e.setMipGen(false)
    if (!e.setSliceSourceImageHDR(0, file, width, height, width ? 0 : 3, false, 1)) throw new Error('The encoder cannot read this HDR image')
    const out = new Uint8Array(24 * 1024 * 1024)
    const length = e.encode(out)
    if (!length) throw new Error('Encoding failed')
    return out.slice(0, length)
  } finally { e.delete() }
}

/** How every level is packed. */
const squeeze = raw => new Uint8Array(zstdCompressSync(raw, { params: { [zlib.ZSTD_c_compressionLevel]: 21, [zlib.ZSTD_c_windowLog]: 24 } }))

/** Joins bare files into one KTX2. Each level is a list of files whose blocks follow each other: strips of an image or faces of a cube. */
export async function assemble(levels, { width, height, faces = 1 } = {}) {
  const { read, write, KHR_SUPERCOMPRESSION_ZSTD } = await import('ktx-parse')
  const first = read(levels[0][0])
  first.faceCount = faces
  if (width) { first.pixelWidth = width; first.pixelHeight = height }
  first.levels = levels.map(files => {
    const parts = files.map(f => read(f).levels[0].levelData)
    const raw = Buffer.concat(parts)
    return {
      levelData: squeeze(raw),
      uncompressedByteLength: raw.length
    }
  })
  first.levelCount = levels.length
  first.supercompressionScheme = KHR_SUPERCOMPRESSION_ZSTD
  first.globalData = null
  first.keyValue = { KTXwriter: 'arena forge' }
  return write(first)
}

/**
 * Empties the room in a packed light that no face shows, see unread.ts. `model` is the world.glb whose part `node` wears it. Every needed block keeps all its bits, for nothing is encoded again.
 * The light has to stay the same at every place that the faces cover, and 1.5 texels around. So the finished file is decoded like the old one, and every texel is compared that the filter weighs there. This is the check that counts, at every bake.
 */
export async function thin(file, { model, node }) {
  const { read, write, KHR_SUPERCOMPRESSION_ZSTD, VK_FORMAT_ASTC_4x4_SFLOAT_BLOCK_EXT } = await import('ktx-parse'), { fill, needed, places, wrong } = await import('./unread.ts'), { decode } = await import('./sight.ts')
  const light = read(file), { pixelWidth: width, pixelHeight: height, levels } = light
  if (levels.length !== 1 || light.faceCount !== 1 || light.vkFormat !== VK_FORMAT_ASTC_4x4_SFLOAT_BLOCK_EXT || light.supercompressionScheme !== KHR_SUPERCOMPRESSION_ZSTD) throw new Error('Only a packed light of one level can be thinned')
  const faces = await places(model, node), need = needed(faces, width, height), blocks = zstdDecompressSync(levels[0].levelData), free = fill(blocks, need)
  light.levels = [{ levelData: squeeze(blocks), uncompressedByteLength: blocks.length }]
  const thinned = write(light), [before, after] = await decode([file, thinned]), lost = wrong(before.px, after.px, faces, width, height)
  if (lost.length) throw new Error(`${node} would have other light than before in ${lost.length} texels on or beside its faces, the first one is ${lost[0].x} ${lost[0].y}. Nothing is written`)
  return { file: thinned, blocks: need.length, free }
}

// Encoding is slow and splits well, so strips of images go to a pool of workers.
const pool = { idle: [], size: 0, queue: [], limit: Math.min(10, Math.max(1, availableParallelism() >> 1)) }
function work(task) {
  return new Promise((resolve, reject) => { pool.queue.push({ task, resolve, reject }); next() })
}
function next() {
  if (!pool.queue.length) return
  let worker = pool.idle.pop()
  if (!worker) {
    if (pool.size >= pool.limit) return
    pool.size++
    worker = new Worker(fileURLToPath(import.meta.url), { workerData: { forge: true } })
    worker.on('message', ({ file, error }) => {
      const { resolve, reject } = worker.job
      worker.job = null
      worker.unref()
      pool.idle.push(worker)
      error ? reject(new Error(error)) : resolve(file)
      next()
    })
    worker.on('error', error => { pool.size--; worker.job?.reject(error); next() })
  }
  worker.job = pool.queue.shift()
  worker.ref()
  worker.postMessage(worker.job.task)
}

/** Encodes one image to KTX2 bytes. `source` is a path or a PNG buffer. A light with the `model` and the `node` that wear it comes without the room that no face shows. */
export async function texture(source, { kind = 'color', size = 0, normal = null, ...options } = {}) {
  const k = KINDS[kind]
  if (!k) throw new Error('Unknown kind ' + kind)
  if (k.hdr) {
    const data = typeof source === 'string' ? await readFile(source) : source, { width, height, model, node } = options
    if (!width) return assemble([[await work({ hdr: data })]])
    if (data.length !== width * height * 8) throw new Error('Raw HDR images hold four half floats per pixel')
    const strips = [], rows = 64
    for (let y = 0; y < height; y += rows) strips.push(work({ hdr: data.slice(y * width * 8, Math.min(y + rows, height) * width * 8), width, height: Math.min(rows, height - y) }))
    const light = await assemble([await Promise.all(strips)], { width, height })
    return model ? (await thin(light, { model, node })).file : light
  }
  const first = await pixels(source, { srgb: k.srgb, size })
  const { width, height } = first
  if (width % 4 || height % 4) throw new Error(`${width}x${height}: sides must be multiples of four`)
  if (options.etc1s) return work({ bytes: k.srgb ? dither(quantized(first, k), width, height) : quantized(first, k), width, height, kind, options })
  const levels = chain(first, k, normal ? await pixels(normal, {}) : null)
  return assemble(await Promise.all(levels.map(level => {
    const bytes = quantized(level, k), rows = Math.max(4, Math.min(level.height, Math.ceil(131072 / level.width / 4) * 4)), strips = []
    for (let y = 0; y < level.height; y += rows) {
      const height = Math.min(rows, level.height - y), at = y * level.width * 4
      strips.push(work({ bytes: bytes.slice(at, at + height * level.width * 4), width: level.width, height, kind, options }))
    }
    return Promise.all(strips)
  })), { width, height })
}

/** An HDR cube from linear EXR faces, ordered +X -X +Y -Y +Z -Z, for each level. */
export async function cube(levels) {
  return assemble(await Promise.all(levels.map(faces => Promise.all(faces.map(async f => work({ hdr: await readFile(f) }))))), { faces: 6 })
}

/** Writes texture jobs, four at a time to limit memory. Each job is { source, out, ...options }. */
export async function textures(jobs) {
  const queue = [...jobs]
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let job; (job = queue.shift());) {
      const { source, out, ...options } = job
      await mkdir(dirname(out), { recursive: true })
      await writeFile(out, await texture(source, options))
    }
  }))
}

/** The maps of one material. Roughness learns from the normal map. */
export function setJobs(prefix, out, options = {}) {
  const { base: _b, normal: _n, orm: _o, height: _h, mask: _m, ...common } = options
  const jobs = [], normal = existsSync(prefix + '_normal.png') ? prefix + '_normal.png' : null
  for (const [map, kind] of [['base', 'color'], ['normal', 'normal'], ['orm', 'orm'], ['height', 'mask'], ['mask', 'mask']]) {
    const source = `${prefix}_${map}.png`
    if (!existsSync(source)) continue
    jobs.push({ source, out: `${out}_${map}.ktx2`, kind, ...(kind === 'orm' && normal ? { normal } : {}), ...common, ...options[map] })
  }
  return jobs
}

/** Compresses a GLB. Positions and texture coordinates stay floats on a fine grid, so nodes keep plain transforms. */
export async function glb(source, target, { textures: mode = 'none', maxSize = 0, instance: repeats = false, grid: steps = 8192 } = {}) {
  const { NodeIO } = await import('@gltf-transform/core')
  const { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } = await import('@gltf-transform/extensions')
  const { dedup, prune, weld, reorder, quantize, unpartition, instance } = await import('@gltf-transform/functions')
  const { MeshoptEncoder, MeshoptDecoder } = await import('meshoptimizer')
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready])
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
  const doc = await io.read(source)
  const root = doc.getRoot()
  if (mode === 'none') {
    for (const t of root.listTextures()) t.dispose()
    // Blender works in metres. The engine counts repeats of the shared surface.
    const surfaces = JSON.parse(await readFile(new URL('surfaces/surfaces.json', import.meta.url), 'utf8'))
    for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
      const uv = p.getAttribute('TEXCOORD_0'), material = p.getMaterial()
      // A material with a name of its own says which surface it was made from.
      const spec = surfaces[material?.getExtras().surface ?? material?.getName()]
      if (spec?.plain) p.setAttribute('COLOR_0', null)                  // the marks are for surfaces, a plain material would be tinted by them
      if (!uv || !spec) continue
      const [w, h] = spec.size ?? [spec.tile ?? 1, spec.tile ?? 1]
      p.setAttribute('TEXCOORD_0', uv.clone().setArray(uv.getArray().map((v, i) => i % 2 ? 1 - (1 - v) / h : v / w)))
    }
  } else {
    const kinds = new Map(), pairs = new Map()
    for (const m of root.listMaterials()) {
      const n = m.getNormalTexture(), orm = m.getMetallicRoughnessTexture()
      for (const t of [m.getBaseColorTexture(), m.getEmissiveTexture()]) if (t) kinds.set(t, 'color')
      if (n) kinds.set(n, 'normal')
      for (const t of [orm, m.getOcclusionTexture()]) if (t) kinds.set(t, 'orm')
      if (n && orm) pairs.set(orm, Buffer.from(n.getImage()))
    }
    const list = [...kinds].filter(([t]) => t.getMimeType() !== 'image/ktx2')
    const packed = await Promise.all(list.map(([t, kind]) => texture(Buffer.from(t.getImage()), { kind, size: maxSize, normal: pairs.get(t) ?? null })))
    list.forEach(([t], i) => t.setImage(packed[i]).setMimeType('image/ktx2'))
    if (list.length) doc.createExtension(KHRTextureBasisu).setRequired(true)
  }
  const round = (accessor, steps) => {
    const array = accessor?.getArray()
    if (array instanceof Float32Array) accessor.setArray(array.map(v => Math.round(v * steps) / steps))
  }
  const seen = new Set()
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
    for (const name of p.listSemantics()) {
      const a = p.getAttribute(name)
      if (seen.has(a)) continue
      seen.add(a)
      if (name === 'POSITION') round(a, steps)
      if (name === 'TEXCOORD_0') round(a, steps / 2)
    }
    for (const t of p.listTargets()) round(t.getAttribute('POSITION'), steps)
  }
  // Materials without images look the same and differ only in their name, which the engine needs.
  const names = () => new Set(root.listMeshes().flatMap(m => m.listPrimitives().map(p => p.getMaterial()?.getName())))
  const wanted = names()
  await doc.transform(
    dedup({ keepUniqueNames: true }), ...(repeats ? [instance({ min: 2 })] : []), prune({ keepAttributes: true, keepLeaves: true }),
    quantize({ pattern: /^(NORMAL|TANGENT|COLOR_\d+|TEXCOORD_1|JOINTS_0|WEIGHTS_0)$/, quantizeNormal: 10, quantizeTexcoord: 16, quantizeColor: 8 }), weld(),
    reorder({ encoder: MeshoptEncoder, target: 'size' }), unpartition()
  )
  const kept = names(), lost = [...wanted].filter(n => !kept.has(n))
  if (lost.length) throw new Error('Materials got lost: ' + lost.join(', '))
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, await io.writeBinary(doc))
  let triangles = 0
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) triangles += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3
  return { triangles, bytes: (await stat(target)).size }
}

export async function report(paths) {
  const rows = []
  const visit = async path => {
    const s = await stat(path)
    if (s.isDirectory()) for (const f of (await readdir(path)).sort()) await visit(join(path, f))
    else rows.push({ path: path.replaceAll('\\', '/'), bytes: s.size, ...(extname(path) === '.ktx2' ? await describe(path) : {}) })
  }
  for (const p of paths) await visit(p)
  return rows
}
async function describe(path) {
  const { read } = await import('ktx-parse')
  const k = read(await readFile(path))
  return { note: `${k.pixelWidth}x${k.pixelHeight}${k.faceCount > 1 ? ' cube' : ''}, ${k.levels.length} levels` }
}

function parse(args) {
  const rest = [], options = {}
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('--')) { rest.push(args[i]); continue }
    const key = args[i].slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())
    options[key] = args[i + 1] === undefined || args[i + 1].startsWith('--') ? true : isNaN(args[i + 1]) ? args[++i] : Number(args[++i])
  }
  return [rest, options]
}

if (!isMainThread && workerData?.forge) {
  const m = await basis()
  parentPort.on('message', task => {
    try { parentPort.postMessage({ file: task.hdr ? encodeHdr(m, new Uint8Array(task.hdr), task.width, task.height) : encodeStrip(m, task) }) }
    catch (error) { parentPort.postMessage({ error: error.message }) }
  })
} else if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [[command, ...paths], options] = parse(process.argv.slice(2))
  if (command === 'texture') {
    await mkdir(dirname(paths[1]), { recursive: true })
    if (extname(paths[0]) === '.exr') options.kind = 'hdr'
    await writeFile(paths[1], await texture(paths[0], options))
    console.log(`${paths[1]} ${((await stat(paths[1])).size / 1e6).toFixed(2)} MB`)
  } else if (command === 'set') {
    const jobs = setJobs(paths[0], paths[1], options)
    if (!jobs.length) throw new Error('No images at ' + paths[0] + '_*.png')
    await textures(jobs)
    for (const j of jobs) console.log(`${j.out} ${((await stat(j.out)).size / 1e6).toFixed(2)} MB`)
  } else if (command === 'jobs') {
    await textures(JSON.parse(await readFile(paths[0], 'utf8')))
  } else if (command === 'thin') {
    const [folder, out] = paths, { maps } = JSON.parse(await readFile(join(folder, 'light.json'), 'utf8'))
    if (!out || resolve(out) === resolve(folder)) throw new Error('The thinned light needs a folder of its own')
    const { SPARE, bound } = await import('./unread.ts')
    bound(join(folder, 'world.glb'), maps)
    await mkdir(out, { recursive: true })
    for (const { file, node } of maps) {
      const before = await readFile(join(folder, file)), { file: after, blocks, free } = await thin(before, { model: join(folder, 'world.glb'), node })
      await writeFile(join(out, file), after)
      console.log(`${file} ${free} of ${blocks} blocks are free, ${before.length} bytes become ${after.length}, ${before.length - after.length} less. The light is the same wherever a face lies and ${SPARE} texels around`)
    }
  } else if (command === 'cube') {
    await writeFile(paths[0], await cube([paths.slice(1, 7)]))
  } else if (command === 'glb') {
    const r = await glb(paths[0], paths[1], options)
    console.log(`${basename(paths[1])} ${Math.round(r.triangles)} triangles, ${(r.bytes / 1e6).toFixed(3)} MB`)
  } else if (command === 'report') {
    const rows = await report(paths)
    for (const r of rows) console.log(`${(r.bytes / 1e6).toFixed(3).padStart(8)} MB  ${r.path}${r.note ? '  ' + r.note : ''}`)
    console.log(`${(rows.reduce((n, r) => n + r.bytes, 0) / 1e6).toFixed(3).padStart(8)} MB  total of ${rows.length} files`)
  } else {
    console.error((await readFile(fileURLToPath(import.meta.url), 'utf8')).split('\n').slice(0, 10).join('\n'))
    process.exit(2)
  }
}
