// Which triangles of a body anybody can see. Plates cover much of the suit in every moment, and what nobody sees costs time and comes through once the mesh gets coarse.
import { cpus } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

/** Size of a point of the pictures in metres, and from how many sides each moment is looked at. Every moment has sides of its own. */
const POINT = 0.003, SIDES = 8
/** Cloth that lies closer than this to the cloth of another part, in metres, is there twice. */
const DOUBLE = 0.005

/** Marks what shows. A part has `position`, `joints`, `weights` and `index`, a moment is the list of its skin matrices. */
function look(parts, moments, first) {
  const wide = Math.ceil(2.8 / POINT), depth = new Float32Array(wide * wide), owner = new Int32Array(wide * wide), starts = []
  const bent = parts.map(p => new Float32Array(p.position.length)), flat = parts.map(p => new Float32Array(p.position.length)), seen = parts.map(p => new Uint8Array(p.index.length / 3))
  parts.reduce((sum, p) => { starts.push(sum); return sum + p.index.length / 3 }, 0)
  const count = starts.at(-1) + seen.at(-1).length, marks = new Uint8Array(count)
  moments.forEach((bones, m) => {
    const middle = [0, 0, 0]
    parts.forEach(({ position, joints, weights }, q) => {
      for (let i = 0; i < position.length / 3; i++) for (let a = 0; a < 3; a++) {
        let sum = 0
        for (let k = i * 4; k < i * 4 + 4; k++) if (weights[k]) { const e = joints[k] * 16; sum += weights[k] * (bones[e + a] * position[i * 3] + bones[e + 4 + a] * position[i * 3 + 1] + bones[e + 8 + a] * position[i * 3 + 2] + bones[e + 12 + a]) }
        bent[q][i * 3 + a] = sum
        if (!q) middle[a] += sum * 3 / position.length
      }
    })
    for (let s = 0; s < SIDES; s++) {
      const n = (first + m) * 0.618034 % 1, y = 1 - 2 * (s + n) / SIDES, r = Math.sqrt(1 - y * y), turn = s * 2.399963 + (first + m) * 1.7
      const way = [r * Math.cos(turn), y, r * Math.sin(turn)], side = [-Math.sin(turn), 0, Math.cos(turn)], up = [way[1] * side[2], way[2] * side[0] - way[0] * side[2], -way[1] * side[0]]
      depth.fill(-9); owner.fill(-1)
      parts.forEach(({ index }, q) => {
        const at = bent[q], to = flat[q]
        for (let i = 0; i < at.length; i += 3) {
          const x = at[i] - middle[0], y = at[i + 1] - middle[1], z = at[i + 2] - middle[2]
          to[i] = (x * side[0] + z * side[2]) / POINT + wide / 2; to[i + 1] = (x * up[0] + y * up[1] + z * up[2]) / POINT + wide / 2; to[i + 2] = x * way[0] + y * way[1] + z * way[2]
        }
        for (let t = 0; t < index.length; t += 3) {
          const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3, ax = to[a], ay = to[a + 1], bx = to[b], by = to[b + 1], cx = to[c], cy = to[c + 1], size = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
          // The back of a triangle is never drawn, so it covers nothing either.
          if (size <= 0) continue
          const low = Math.max(0, Math.ceil(Math.min(ay, by, cy))), high = Math.min(wide - 1, Math.max(ay, by, cy)), left = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), right = Math.min(wide - 1, Math.max(ax, bx, cx))
          for (let y = low; y <= high; y++) for (let x = left; x <= right; x++) {
            const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / size, v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / size
            if (u < 0 || v < 0 || u + v > 1) continue
            const z = u * to[a + 2] + v * to[b + 2] + (1 - u - v) * to[c + 2], o = y * wide + x
            if (z > depth[o]) { depth[o] = z; owner[o] = starts[q] + t / 3 }
          }
        }
      })
      for (let i = 0; i < owner.length; i++) if (owner[i] >= 0) marks[owner[i]] = 1
    }
  })
  return seen.map((s, q) => marks.slice(starts[q], starts[q] + s.length))
}

/** The square of the distance from a point to a triangle. All are places in lists of three numbers. */
function apart(p, i, at, a, b, c) {
  const sub = (l, u, m, v) => [l[u] - m[v], l[u + 1] - m[v + 1], l[u + 2] - m[v + 2]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], cut = v => Math.min(1, Math.max(0, v))
  const ab = sub(at, b, at, a), ac = sub(at, c, at, a), ap = sub(p, i, at, a), d = dot(ab, ab), e = dot(ab, ac), f = dot(ac, ac), g = dot(ap, ab), h = dot(ap, ac), all = d * f - e * e, v = (f * g - e * h) / all, w = (d * h - e * g) / all
  const off = (v, w) => { const r = ap.map((x, k) => x - ab[k] * v - ac[k] * w); return dot(r, r) }
  if (v >= 0 && w >= 0 && v + w <= 1) return off(v, w)
  const t = cut((g - h - e + f) / (d - 2 * e + f))
  return Math.min(off(cut(g / d), 0), off(0, cut(h / f)), off(t, 1 - t))
}
/** The sleeves of the arms begin on the suit of the body, in the same place. As edges collapse they come through each other, and the paint of the sleeve is black there. This marks what lies on it with every corner. */
function doubles(body, arms) {
  const cloth = ({ weights, index }) => Array.from({ length: index.length / 3 }, (_, t) => t * 3).filter(t => [0, 1, 2].some(k => weights[index[t + k] * 4] < 0.995)), CELL = 0.02, grid = new Map(), cell = v => Math.floor(v / CELL)
  for (const t of cloth(body)) {
    const [low, high] = [Math.min, Math.max].map((of, side) => [0, 1, 2].map(k => cell(of(...[0, 1, 2].map(j => body.position[body.index[t + j] * 3 + k])) + (side ? DOUBLE : -DOUBLE))))
    for (let x = low[0]; x <= high[0]; x++) for (let y = low[1]; y <= high[1]; y++) for (let z = low[2]; z <= high[2]; z++) { const key = [x, y, z].join(); if (grid.has(key)) grid.get(key).push(t); else grid.set(key, [t]) }
  }
  const near = i => (grid.get([0, 1, 2].map(k => cell(arms.position[i * 3 + k])).join()) ?? []).some(t => apart(arms.position, i * 3, body.position, ...[0, 1, 2].map(j => body.index[t + j] * 3)) < DOUBLE * DOUBLE), out = new Uint8Array(arms.index.length / 3)
  for (const t of cloth(arms)) if ([0, 1, 2].every(k => near(arms.index[t + k]))) out[t / 3] = 1
  return out
}

/** Tells for every triangle of every part whether it shows in any of the moments, from any side. The first part is the body, the second the arms. */
export async function showing(parts, moments, threads = Math.min(6, cpus().length)) {
  const size = Math.ceil(moments.length / threads), found = await Promise.all(Array.from({ length: threads }, (_, i) => new Promise((done, fail) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { parts, moments: moments.slice(i * size, i * size + size), first: i * size } })
    worker.on('message', done).on('error', fail)
  })))
  const shows = parts.map((_, q) => found.reduce((sum, one) => { one[q].forEach((v, t) => { sum[t] |= v }); return sum }, new Uint8Array(found[0][q].length)))
  doubles(parts[0], parts[1]).forEach((v, t) => { if (v) shows[1][t] = 0 })
  return shows
}

if (!isMainThread) parentPort.postMessage(look(workerData.parts, workerData.moments, workerData.first))
