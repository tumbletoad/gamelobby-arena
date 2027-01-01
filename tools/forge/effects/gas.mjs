// Hot gas, smoke, dust and bubbles for the sprite sheet. Everything comes from noise and from numbers that are drawn with a fixed seed.
//   node tools/heavy.mjs --light 5 -- node tools/forge/effects/gas.mjs <out folder> [name,name] [voxels along a side]
// Smoke stores how it takes light: red and green the direction, blue the openness, alpha the density.
// Hot gas stores its density in alpha and its temperature in blue. The game turns temperature into light.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import sharp from 'sharp'

const CELL = 256, THREADS = 6
const { exp, abs, min, max, hypot, floor, sin, cos, sqrt, PI, imul } = Math
const clamp = v => v < 0 ? 0 : v > 1 ? 1 : v
const smooth = (low, high, v) => { const t = clamp((v - low) / (high - low)); return t * t * (3 - 2 * t) }
const mix = (a, b, k) => a + (b - a) * k

/** Numbers from 0 to 1, always the same for a seed. */
function numbers(seed) {
  let a = imul(seed, 0x9e3779b1)
  return () => { a = a + 0x6d2b79f5 | 0; let t = imul(a ^ a >>> 15, 1 | a); t = t + imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
}

// Gradient noise, about -1 to 1. A lattice point is hashed, so nothing repeats inside a picture.
const table = new Uint8Array(512), next = numbers(77)
for (let i = 0; i < 256; i++) table[i] = i
for (let i = 255; i > 0; i--) { const j = floor(next() * (i + 1)), t = table[i]; table[i] = table[j]; table[j] = t }
table.copyWithin(256, 0, 256)
const slope = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return (h & 1 ? -u : u) + (h & 2 ? -v : v) }
function noise(x, y, z) {
  const i = floor(x), j = floor(y), k = floor(z), a = i & 255, b = j & 255, c = k & 255
  x -= i; y -= j; z -= k
  const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10), w = z * z * z * (z * (z * 6 - 15) + 10)
  const A = table[a] + b, B = table[a + 1] + b, AA = table[A & 255] + c, AB = table[A + 1 & 255] + c, BA = table[B & 255] + c, BB = table[B + 1 & 255] + c
  return mix(mix(mix(slope(table[AA & 255], x, y, z), slope(table[BA & 255], x - 1, y, z), u), mix(slope(table[AB & 255], x, y - 1, z), slope(table[BB & 255], x - 1, y - 1, z), u), v),
    mix(mix(slope(table[AA + 1 & 255], x, y, z - 1), slope(table[BA + 1 & 255], x - 1, y, z - 1), u), mix(slope(table[AB + 1 & 255], x, y - 1, z - 1), slope(table[BB + 1 & 255], x - 1, y - 1, z - 1), u), v), w)
}
/** Round lumps with sharp folds between them, small ones on large ones. */
function lumps(x, y, z, count, fall) {
  let sum = 0, size = 1
  for (let i = 0; i < count; i++) { sum += abs(noise(x, y, z)) * size; size *= fall; x = x * 2.03 + 17.1; y = y * 2.03 + 5.7; z = z * 2.03 + 9.3 }
  return sum
}
function cloud(x, y, z, count, fall) {
  let sum = 0, size = 1
  for (let i = 0; i < count; i++) { sum += noise(x, y, z) * size; size *= fall; x = x * 2.03 + 31.7; y = y * 2.03 + 11.9; z = z * 2.03 + 3.1 }
  return sum
}

/** What the eye sees of a cloud that fills a box, looking along Z. X is right and Y is up. */
function picture(n, density, thick) {
  const a = new Float32Array(n * n * n), w = new Float32Array(n * n * n), alpha = new Float32Array(n * n), step = 2 / n, at = i => (i + 0.5) / n * 2 - 1
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const row = (i * n + j) * n
    let before = 0, sum = 0
    for (let k = n - 1; k >= 0; k--) {
      const v = density(at(i), at(j), at(k)) * thick * step
      if (!(v > 1e-5)) continue
      a[row + k] = v
      const part = exp(-before) * (1 - exp(-v))
      w[row + k] = part; sum += part; before += v
    }
    alpha[i * n + j] = sum
  }
  const strides = [n * n, n, 1], lit = []
  // Light scatters on inside a cloud, so its shadows are softer than plain absorption.
  for (const [axis, back] of [[0, true], [0, false], [1, true], [1, false], [2, false]]) {
    const out = new Float32Array(n * n), s = strides[axis], [p, q] = strides.filter((_, i) => i !== axis)
    for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) {
      let sum = 0
      for (let d = 0; d < n; d++) {
        const e = b * p + c * q + (back ? d : n - 1 - d) * s
        if (a[e] === 0) continue
        sum += a[e]
        out[floor(e / n)] += w[e] * (0.72 * exp(-0.75 * sum) + 0.28 * exp(-0.16 * sum))
      }
    }
    lit.push(out)
  }
  const [left, right, low, high, front] = lit, image = new Float32Array(n * n * 4)
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const from = i * n + j, to = ((n - 1 - j) * n + i) * 4, full = max(alpha[from], 1e-4)
    image[to] = clamp(0.5 + 0.5 * (right[from] - left[from]) / full); image[to + 1] = clamp(0.5 + 0.5 * (high[from] - low[from]) / full)
    image[to + 2] = clamp((left[from] + right[from] + low[from] + high[from] + front[from] * 2) / 6 / full); image[to + 3] = clamp(alpha[from])
  }
  return enlarge(image, n)
}

/** Smooth enlargement without a halo. */
function enlarge(image, n) {
  const pass = (source, wide, tall) => {
    // Turns the picture while it goes, so two passes do both directions.
    const out = new Float32Array(tall * CELL * 4)
    for (let i = 0; i < CELL; i++) {
      const at = (i + 0.5) / CELL * wide - 0.5, low = floor(at), f = at - low, w = [(1 - f) ** 3 / 6, (3 * f ** 3 - 6 * f ** 2 + 4) / 6, (-3 * f ** 3 + 3 * f ** 2 + 3 * f + 1) / 6, f ** 3 / 6]
      for (let y = 0; y < tall; y++) for (let k = 0; k < 4; k++) { const x = min(wide - 1, max(0, low + k - 1)); for (let c = 0; c < 4; c++) out[(i * tall + y) * 4 + c] += source[(y * wide + x) * 4 + c] * w[k] }
    }
    return out
  }
  return pass(pass(image, n, n), n, CELL)
}

async function write(file, image) {
  const out = Buffer.alloc(CELL * CELL * 4), grain = numbers(1)
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    // Nothing may touch the border of its cell.
    const at = (y * CELL + x) * 4, edge = max(abs((x + 0.5) / CELL * 2 - 1), abs((y + 0.5) / CELL * 2 - 1)), k = clamp((0.99 - edge) * 14), d = (grain() - 0.5) * 0.9
    for (let c = 0; c < 4; c++) out[at + c] = Math.round(min(255, max(0, image[at + c] * (c === 3 ? k : 1) * 255 + d)))
  }
  await sharp(out, { raw: { width: CELL, height: CELL, channels: 4 } }).png({ compressionLevel: 4 }).toFile(file)
}

// ---- smoke ----

/** The body of a blast: a dense ball that boils, opens and comes apart. `t` runs from 0 to 1. */
function burst(t) {
  const wide = 0.3 + 0.33 * (1 - (1 - t) ** 2.4), s = mix(1, 0.3 / wide, 0.7), soft = 0.05 + 0.2 * t * t
  return [(x, y, z) => {
    if (x * x + y * y + z * z > 1) return 0
    x *= s * 0.9; y *= s * 0.9; z *= s * 0.9
    const a = 2.1, b = 0.075 * (0.6 + t)
    const px = x + b * noise(x * a + 3, y * a + 0.35 * t, z * a), py = y + b * noise(x * a, y * a + 40, z * a + 0.35 * t), pz = z + b * noise(x * a + 0.35 * t, y * a, z * a + 80)
    const r = hypot(px, py, pz) / s, f = 3.3
    const shape = wide - 0.36 - r + 0.62 * lumps(px * f + 5, py * f - 0.4 * t, pz * f + 9, 5, 0.56)
    if (shape < -0.02) return 0
    const body = clamp((shape + 0.02) / soft) ** 1.4
    // It comes apart from inside, not only at its edge.
    return body * smooth(-0.3, 0.2, 0.95 - 1.5 * t + 0.95 * cloud(px * 4.2 + 21, py * 4.2 - 0.5 * t, pz * 4.2, 4, 0.62))
  }, 60 * (1 - t) ** 1.2 + 9]
}

/** Dust and gas pressed out of an opening at the foot of the picture. */
function jet(t) {
  const head = 0.42 + 0.6 * (1 - (1 - t) ** 2.6), foot = -0.12 + 0.75 * smooth(0.25, 1, t)
  return [(x, y, z) => {
    const u = (y + 0.86) / 1.8
    if (u < 0 || u > 1.06) return 0
    x *= 0.6; z *= 0.6
    const wide = 0.05 + 0.3 * u ** 0.85 * (0.75 + 0.35 * t), r = hypot(x, z)
    if (r > wide * 2.1) return 0
    const f = 4.4, run = 2.6 * (1 - (1 - t) ** 2)
    const px = x + 0.1 * u * noise(x * 2.6 + 7, y * 2.6 - run, z * 2.6), pz = z + 0.1 * u * noise(x * 2.6, y * 2.6 - run, z * 2.6 + 50)
    const lump = lumps(px * f, y * f * 0.75 - run, pz * f, 5, 0.6)
    const shape = 1 - hypot(px, pz) / wide - 0.95 + 1.55 * lump * (0.55 + 0.6 * u)
    if (shape <= 0) return 0
    return clamp(shape / (0.45 + 0.7 * t)) ** 1.3 * smooth(head + 0.05, head - 0.3, u + 0.22 * (lump - 0.45)) * smooth(foot - 0.12, foot + 0.14, u + 0.2 * (lump - 0.45)) * smooth(-0.4, 0.35, 0.8 - 1.2 * t + 0.9 * cloud(px * 6, y * 5 - run, pz * 6, 3, 0.6))
  }, 34 * (1 - t) + 7]
}

/** Thin dust that hangs in the air. */
function puff(t) {
  const wide = 0.44 + 0.3 * (1 - (1 - t) ** 2), s = 0.44 / wide
  return [(x, y, z) => {
    if (x * x + y * y + z * z > 1) return 0
    const k = 0.68 * mix(1, s, 0.7)
    x *= k; y *= k * 1.12; z *= k
    const b = 0.14, px = x + b * noise(x * 1.9 + 3, y * 1.9 + 0.5 * t, z * 1.9), py = y + b * noise(x * 1.9, y * 1.9 + 40, z * 1.9), pz = z + b * noise(x * 1.9, y * 1.9, z * 1.9 + 80 + 0.5 * t)
    const r = hypot(px, py, pz) / 0.44
    const shape = 0.52 - 0.95 * r - 0.35 * t + 0.85 * cloud(px * 3.4 + 60, py * 3.4 - 0.6 * t, pz * 3.4, 6, 0.56)
    return shape <= 0 ? 0 : clamp(shape / 0.9) ** 1.3
  }, 6.5 * (1 - 0.55 * t)]
}

// ---- hot gas ----

/** Many hot grains that leave a mouth during the exposure of one picture. `ahead` is a jet from the foot of the picture upwards, otherwise the same gas seen along its way. */
function hot(seed, ahead, T) {
  const n = CELL * 2, dens = new Float64Array(n * n), heat = new Float64Array(n * n), next = numbers(seed), swing = () => sqrt(-2 * Math.log(next() + 1e-9)) * cos(next() * 6.2832)
  const lobes = ahead
    ? [[swing() * 0.03, 1, 0.06, 1], ...[-1, 1, -1, 1, -1, 1].map(side => [side * (0.08 + 0.34 * next()), 0.3 + 0.55 * next(), 0.015 + 0.03 * next(), 0.06 + 0.16 * next()])]
    : [[0, 0.5, 3, 1.2], ...Array.from({ length: 21 }, (_, i) => [(i + next() * 0.9) * 2 * PI / 21, 0.35 + 0.65 * next() ** 1.4, 0.015 + 0.05 * next(), 0.05 + 0.2 * next()])]
  const all = lobes.reduce((sum, l) => sum + l[3], 0), z = seed * 13.7
  const curl = (x, y, f, k) => { const e = 0.01, v = noise(x * f, y * f, k); return [(noise(x * f, (y + e) * f, k) - v) / (e * f), (v - noise((x + e) * f, y * f, k)) / (e * f)] }
  const splat = (x, y, w, h) => {
    const u = (x * 0.5 + 0.5) * n - 0.5, v = (0.5 - y * 0.5) * n - 0.5, i = floor(u), j = floor(v), a = u - i, b = v - j
    if (i < 0 || j < 0 || i > n - 2 || j > n - 2) return
    for (const [at, k] of [[j * n + i, (1 - a) * (1 - b)], [j * n + i + 1, a * (1 - b)], [(j + 1) * n + i, (1 - a) * b], [(j + 1) * n + i + 1, a * b]]) { dens[at] += w * k; heat[at] += w * k * h }
  }
  for (let g = 0; g < 50000; g++) {
    let pick = next() * all, l = 0
    while (l < lobes.length - 1 && (pick -= lobes[l][3]) > 0) l++
    const [way, long, wide] = lobes[l], off = swing(), angle = way + off * wide, reach = long * (1 - 0.75 * next() ** 1.3) * exp(-0.22 * off * off), left = next(), side = swing(), rise = swing()
    // Threads along the way of the gas, as an exposure of fast gas shows them.
    const thread = max(0.02, 0.5 + 2.4 * noise(angle * 11, z, 3.3) + 2 * noise(angle * 31, z, 8.1)) * max(0.05, 0.6 + 2 * noise(angle * 9, reach * 7, z + 4))
    for (let s = 0; s < 10; s++) {
      const age = T + s / 9 * 0.16 - left * 0.5
      if (age <= 0) continue
      const far = reach * (1 - exp(-3.4 * age)) / 0.967
      let x, y
      if (ahead) { x = sin(angle) * far * 1.72 + side * (0.028 + 0.05 * far); y = cos(angle) * far * 1.72 - 0.8 } else { x = cos(angle) * far * 0.92 + side * 0.028; y = sin(angle) * far * 0.92 + rise * 0.028 }
      const k = min(far, 0.8)
      for (const [f, much] of [[1.7, 0.10], [4.3, 0.05], [11, 0.016]]) { const [dx, dy] = curl(x, y, f, z + f); x += dx * much * k; y += dy * much * k }
      const w = thread / (0.12 + far)
      splat(x, y, w, exp(-0.9 * age - (ahead ? 1.5 : 2.4) * far))
    }
  }
  // Every grain is a soft ball. Three widths together keep the threads and give them a body.
  const wide = m => { const a = blur(m, n, 1), b = blur(m, n, 4), c = blur(m, n, 20); return a.map((v, i) => 0.42 * v + 0.33 * b[i] + 0.25 * c[i]) }
  const d = wide(dens), h = wide(heat), image = new Float32Array(CELL * CELL * 4)
  const unit = ahead ? 11 : 15
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    let sum = 0, warm = 0
    for (const at of [0, 1, n, n + 1]) { const i = (y * 2 * n + x * 2) + at; sum += d[i] / 4; warm += h[i] / 4 }
    const at = (y * CELL + x) * 4
    image[at] = image[at + 1] = 0.5; image[at + 2] = clamp(warm / (sum + 0.05) * 1.2); image[at + 3] = 1 - exp(-sum / unit)
  }
  return image
}
/** Three boxes in each direction come close to a bell. */
function blur(m, n, radius) {
  const r = max(1, Math.round(radius)), size = 2 * r + 1
  let from = Float64Array.from(m), to = new Float64Array(n * n)
  for (let pass = 0; pass < 6; pass++) {
    // Turns the picture each time.
    for (let y = 0; y < n; y++) { let sum = 0; for (let x = -r; x < n; x++) { if (x + r < n) sum += from[y * n + x + r]; if (x - r - 1 >= 0) sum -= from[y * n + x - r - 1]; if (x >= 0) to[x * n + y] = sum / size } }
    ;[from, to] = [to, from]
  }
  return from
}

// ---- air in water ----

/** Bubbles, flat below and round above. Clear in the middle, silver at the rim that faces the sky and dark at the other. Each is a place, a half width and a height. */
function air(bubbles) {
  const image = new Float32Array(CELL * CELL * 4), fine = 4
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    let cover = 0, lx = 0, ly = 0, open = 0
    for (let k = 0; k < fine * fine; k++) {
      const u = (x + (k % fine + 0.5) / fine) / CELL * 2 - 1, v = 1 - (y + (floor(k / fine) + 0.5) / fine) / CELL * 2
      let a = 0, nx = 0, ny = 0, o = 0
      for (const [bx, by, r, tall] of bubbles) {
        const p = (u - bx) / r, q = (v - by) / r / (v < by ? tall * 0.7 : tall), d = hypot(p, q)
        if (d >= 1) continue
        const rim = smooth(0.45, 0.95, d), shine = exp(-((p + 0.3) ** 2 + (q - 0.42) ** 2) / 0.05), here = min(1, 0.1 + 0.72 * rim ** 1.6 + 0.8 * shine) * smooth(1, 0.94, d)
        if (here <= a) continue
        a = here; nx = p * d; ny = q * d + shine * 0.5; o = 0.5 + 0.5 * shine
      }
      cover += a; lx += nx * a; ly += ny * a; open += o * a
    }
    const at = (y * CELL + x) * 4, full = max(cover, 1e-6)
    image[at] = clamp(0.5 + 0.5 * lx / full); image[at + 1] = clamp(0.5 + 0.5 * ly / full); image[at + 2] = clamp(open / full); image[at + 3] = cover / (fine * fine)
  }
  return image
}
/** A handful that travels together. None touches another. */
function froth(seed) {
  const next = numbers(seed), all = []
  for (let tries = 0; all.length < 13 && tries < 4000; tries++) {
    const r = 0.035 + 0.16 * next() ** 3, a = next() * 2 * PI, far = (0.93 - r) * sqrt(next()), one = [cos(a) * far, sin(a) * far, r, 0.72 + 0.28 * next()]
    if (all.every(b => hypot(b[0] - one[0], b[1] - one[1]) > b[2] + r + 0.03)) all.push(one)
  }
  return all
}

const count = (name, frames, make) => Array.from({ length: frames }, (_, i) => ({ file: `${name}_${String(i).padStart(2, '0')}`, name, make: () => make(i / (frames - 1)) }))
const smokes = { burst: [32, burst], jet: [24, jet], puff: [24, puff] }
const jobs = n => [
  ...Object.entries(smokes).flatMap(([name, [frames, shape]]) => count(name, frames, t => picture(n, ...shape(t)))),
  ...[5, 23, 41].flatMap((seed, i) => [0.5, 0.85, 1.35].map((T, f) => ({ file: `flame_${i}${f}`, name: 'flame', make: () => hot(seed, true, T) }))),
  { file: 'bubble', name: 'air', make: () => air([[0, -0.06, 0.88, 0.8]]) }, { file: 'froth', name: 'air', make: () => air(froth(19)) },
  ...[7, 29, 61, 83].map((seed, i) => ({ file: `flash_${i}`, name: 'flash', make: () => hot(seed, false, 0.8) })),
]
if (isMainThread) {
  const [out, names, voxels = '176', only] = process.argv.slice(2), n = Number(voxels), wanted = names && names !== 'all' ? names.split(',') : null
  mkdirSync(out, { recursive: true })
  const list = jobs(n).map((job, i) => ({ ...job, i })).filter(job => (!wanted || wanted.includes(job.name)) && (!only || only.split(',').some(end => job.file.endsWith(end)))).map(job => job.i)
  await Promise.all(Array.from({ length: min(THREADS, list.length) }, () => new Promise((done, fail) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { out, n } }), more = () => list.length ? worker.postMessage(list.shift()) : worker.terminate().then(done)
    worker.on('message', more).on('error', fail); more()
  })))
} else {
  const { out, n } = workerData, all = jobs(n)
  parentPort.on('message', async i => { const { file, make } = all[i]; await write(join(out, file + '.png'), make()); parentPort.postMessage(file) })
}
