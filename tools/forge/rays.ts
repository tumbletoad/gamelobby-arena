// The triangles of a map's models, and a tree that says which of them a ray meets first. For tools that compare the picture with something else.
import { readFileSync } from 'node:fs'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
export type Vec = [number, number, number]
/** `node` is the object it belongs to, `root` the part of the file, and `at` the place of that part. */
export interface Tri { q: Vec[]; mat: string; node: string; root: string; at: Vec }
await MeshoptDecoder.ready

/** Every triangle of a model file, in the space of the map. */
export function* triangles(path: string): Generator<Tri> {
  const bytes = readFileSync(path), head = bytes.readUInt32LE(12), gltf = JSON.parse(bytes.toString('utf8', 20, 20 + head)), body = bytes.subarray(28 + head)
  const views = gltf.bufferViews.map((v: any) => {
    const packed = v.extensions?.EXT_meshopt_compression
    if (!packed) return { step: v.byteStride, data: body.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength) }
    const out = new Uint8Array(packed.count * packed.byteStride)
    MeshoptDecoder.decodeGltfBuffer(out, packed.count, packed.byteStride, body.subarray(packed.byteOffset ?? 0, (packed.byteOffset ?? 0) + packed.byteLength), packed.mode, packed.filter)
    return { step: packed.byteStride, data: out }
  })
  const kinds: Record<number, [number, string, number]> = { 5120: [1, 'getInt8', 127], 5121: [1, 'getUint8', 255], 5122: [2, 'getInt16', 32767], 5123: [2, 'getUint16', 65535], 5125: [4, 'getUint32', 1], 5126: [4, 'getFloat32', 1] }
  const reader = (index: number) => {
    const a = gltf.accessors[index], { step, data } = views[a.bufferView], [size, get, most] = kinds[a.componentType], wide = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type as 'VEC3'] * size
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength) as any, k = a.normalized ? 1 / most : 1
    return { count: a.count as number, at: (i: number, c: number): number => view[get]((a.byteOffset ?? 0) + i * (step ?? wide) + c * size, true) * k }
  }
  const place = (t: number[] = [0, 0, 0], [x, y, z, w]: number[] = [0, 0, 0, 1], s: number[] = [1, 1, 1]) => (p: Vec): Vec => {
    const v = p.map((e, c) => e * s[c]), a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0])
    return [v[0] + w * a + y * c - z * b + t[0], v[1] + w * b + z * a - x * c + t[1], v[2] + w * c + x * b - y * a + t[2]]
  }
  function* visit(index: number, up: ((p: Vec) => Vec)[], root: string, at: Vec): Generator<Tri> {
    const n = gltf.nodes[index], way = [place(n.translation, n.rotation, n.scale), ...up]
    for (const child of n.children ?? []) yield* visit(child, way, root, at)
    if (n.mesh == null) return
    const many = n.extensions?.EXT_mesh_gpu_instancing?.attributes, [T, R, S] = ['TRANSLATION', 'ROTATION', 'SCALE'].map(k => many?.[k] == null ? null : reader(many[k])), copies = (T ?? R ?? S)?.count ?? 1
    for (const part of gltf.meshes[n.mesh].primitives) {
      const P = reader(part.attributes.POSITION), I = reader(part.indices), mat = gltf.materials[part.material]?.name ?? ''
      for (let one = 0; one < copies; one++) {
        const all = many ? [place(T ? [0, 1, 2].map(c => T.at(one, c)) : undefined, R ? [0, 1, 2, 3].map(c => R.at(one, c)) : undefined, S ? [0, 1, 2].map(c => S.at(one, c)) : undefined), ...way] : way
        for (let i = 0; i < I.count; i += 3) yield { q: [0, 1, 2].map(k => { const v = I.at(i + k, 0); return all.reduce((p, f) => f(p), [P.at(v, 0), P.at(v, 1), P.at(v, 2)] as Vec) }), mat, node: n.name ?? '', root, at }
      }
    }
  }
  for (const index of gltf.scenes[0].nodes) yield* visit(index, [], gltf.nodes[index].name ?? '', gltf.nodes[index].translation ?? [0, 0, 0])
}

const shared = <T extends Float32Array | Int32Array | Uint8Array>(kind: { new (b: SharedArrayBuffer): T; BYTES_PER_ELEMENT: number }, from: ArrayLike<number>) => { const out = new kind(new SharedArrayBuffer(from.length * kind.BYTES_PER_ELEMENT)); out.set(from); return out }

/** A tree of boxes over triangles in shared memory, so several threads can use one. `two` says whether a triangle shows from behind as well. */
export interface Tree { corners: Float32Array; two: Uint8Array; box: Float32Array; kids: Int32Array; order: Int32Array }
export function plant(corners: number[], both: number[]): Tree {
  const n = both.length, c = Float32Array.from(corners), mid = new Float32Array(n * 3), order = Int32Array.from({ length: n }, (_, i) => i), box: number[] = [], kids: number[] = []
  for (let i = 0; i < n * 3; i++) { const o = Math.floor(i / 3) * 9 + i % 3; mid[i] = (c[o] + c[o + 3] + c[o + 6]) / 3 }
  const make = (from: number, to: number): number => {
    const at = kids.length / 3, low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9], a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9]
    for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) {
      const o = order[i] * 9 + k, m = mid[order[i] * 3 + k]
      low[k] = Math.min(low[k], c[o], c[o + 3], c[o + 6]); high[k] = Math.max(high[k], c[o], c[o + 3], c[o + 6])
      a[k] = Math.min(a[k], m); b[k] = Math.max(b[k], m)
    }
    box.push(...low.map(v => v - 1e-4), ...high.map(v => v + 1e-4)); kids.push(-1, from, to)
    if (to - from <= 6) return at
    let axis = 0
    for (let k = 1; k < 3; k++) if (b[k] - a[k] > b[axis] - a[axis]) axis = k
    const cut = (a[axis] + b[axis]) / 2
    let i = from, j = to - 1
    while (i <= j) { if (mid[order[i] * 3 + axis] < cut) i++; else { const s = order[i]; order[i] = order[j]; order[j--] = s } }
    if (i === from || i === to) i = from + to >> 1
    const left = make(from, i), right = make(i, to)
    kids[at * 3] = 1; kids[at * 3 + 1] = left; kids[at * 3 + 2] = right
    return at
  }
  if (n) make(0, n)
  return { corners: shared(Float32Array, c), two: shared(Uint8Array, both), box: shared(Float32Array, box), kids: shared(Int32Array, kids), order: shared(Int32Array, order) }
}

const stack = new Int32Array(256)
export interface Hit { t: number; tri: number }
/** The first triangle that shows on the way, in metres along a direction of length one. With `any` it counts from behind too. The triangle `but` is left out. */
export function cast({ corners: c, two, box, kids, order }: Tree, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number, any = false, but = -1): Hit | null {
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz
  let top = kids.length ? 1 : 0, best = far, tri = -1
  stack[0] = 0
  while (top) {
    const at = stack[--top], o = at * 6
    const x0 = (box[o] - ox) * ix, x1 = (box[o + 3] - ox) * ix, y0 = (box[o + 1] - oy) * iy, y1 = (box[o + 4] - oy) * iy, z0 = (box[o + 2] - oz) * iz, z1 = (box[o + 5] - oz) * iz
    const enter = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0), leave = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))
    if (!(enter <= leave) || enter > best) continue
    if (kids[at * 3] === 1) { stack[top++] = kids[at * 3 + 1]; stack[top++] = kids[at * 3 + 2]; continue }
    for (let i = kids[at * 3 + 1]; i < kids[at * 3 + 2]; i++) {
      const t = order[i], p = t * 9
      if (t === but) continue
      const ax = c[p + 3] - c[p], ay = c[p + 4] - c[p + 1], az = c[p + 5] - c[p + 2], bx = c[p + 6] - c[p], by = c[p + 7] - c[p + 1], bz = c[p + 8] - c[p + 2]
      const hx = dy * bz - dz * by, hy = dz * bx - dx * bz, hz = dx * by - dy * bx, det = ax * hx + ay * hy + az * hz
      if (any || two[t] ? Math.abs(det) < 1e-10 : det < 1e-10) continue
      const sx = ox - c[p], sy = oy - c[p + 1], sz = oz - c[p + 2], u = (sx * hx + sy * hy + sz * hz) / det
      if (u < 0 || u > 1) continue
      const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (dx * qx + dy * qy + dz * qz) / det
      if (v < 0 || u + v > 1) continue
      const d = (bx * qx + by * qy + bz * qz) / det
      if (d > 1e-4 && d < best) { best = d; tri = t }
    }
  }
  return tri < 0 ? null : { t: best, tri }
}
