// Bones as plain numbers: clips, blending, limbs and skin matrices. Nothing here allocates while the game runs.
// Axes are those of the game: x right, y up, -z ahead. Quaternions are x, y, z, w.

export type Numbers = Float32Array | Float64Array

export interface BoneSource { name: string; parent: number; position: readonly number[]; rotation: readonly number[] }
export interface TrackSource { bone: string; kind: 'turn' | 'move'; values: ArrayLike<number> }
export interface ClipSource { name: string; times: ArrayLike<number>; tracks: TrackSource[] }
export interface SocketSource { name: string; bone: string; position: readonly number[]; rotation: readonly number[] }
export interface RigSource { bones: BoneSource[]; clips: ClipSource[]; sockets: SocketSource[] }

export const clamp = (v: number, lo: number, hi: number) => v < lo ? lo : v > hi ? hi : v
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
/** Share of the way to go in `dt` for something that covers 63% of it in `time`. */
export const ease = (dt: number, time: number) => time <= 0 ? 1 : 1 - Math.exp(-dt / time)
export const wrap = (a: number) => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI }

export function turnTo(o: Numbers, i: number, x: number, y: number, z: number, w: number) { o[i] = x; o[i + 1] = y; o[i + 2] = z; o[i + 3] = w }
export function copy4(o: Numbers, i: number, a: Numbers, j: number) { o[i] = a[j]; o[i + 1] = a[j + 1]; o[i + 2] = a[j + 2]; o[i + 3] = a[j + 3] }

/** o = a * b. o may be a or b. */
export function mul(o: Numbers, i: number, a: Numbers, j: number, b: Numbers, k: number) {
  const ax = a[j], ay = a[j + 1], az = a[j + 2], aw = a[j + 3], bx = b[k], by = b[k + 1], bz = b[k + 2], bw = b[k + 3]
  o[i] = aw * bx + ax * bw + ay * bz - az * by
  o[i + 1] = aw * by - ax * bz + ay * bw + az * bx
  o[i + 2] = aw * bz + ax * by - ay * bx + az * bw
  o[i + 3] = aw * bw - ax * bx - ay * by - az * bz
}
/** o = inverse(a) * b. */
export function mulInv(o: Numbers, i: number, a: Numbers, j: number, b: Numbers, k: number) {
  const ax = -a[j], ay = -a[j + 1], az = -a[j + 2], aw = a[j + 3], bx = b[k], by = b[k + 1], bz = b[k + 2], bw = b[k + 3]
  o[i] = aw * bx + ax * bw + ay * bz - az * by
  o[i + 1] = aw * by - ax * bz + ay * bw + az * bx
  o[i + 2] = aw * bz + ax * by - ay * bx + az * bw
  o[i + 3] = aw * bw - ax * bx - ay * by - az * bz
}
/** o = q applied to (x, y, z), plus (px, py, pz). */
export function spin(o: Numbers, i: number, q: Numbers, j: number, x: number, y: number, z: number, px = 0, py = 0, pz = 0) {
  const qx = q[j], qy = q[j + 1], qz = q[j + 2], qw = q[j + 3]
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x)
  o[i] = x + qw * tx + qy * tz - qz * ty + px
  o[i + 1] = y + qw * ty + qz * tx - qx * tz + py
  o[i + 2] = z + qw * tz + qx * ty - qy * tx + pz
}
/** o = a moved by t toward b along the short way, normalised. */
export function mix4(o: Numbers, i: number, a: Numbers, j: number, b: Numbers, k: number, t: number) {
  const s = a[j] * b[k] + a[j + 1] * b[k + 1] + a[j + 2] * b[k + 2] + a[j + 3] * b[k + 3] < 0 ? -t : t, r = 1 - t
  const x = a[j] * r + b[k] * s, y = a[j + 1] * r + b[k + 1] * s, z = a[j + 2] * r + b[k + 2] * s, w = a[j + 3] * r + b[k + 3] * s
  const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w)
  o[i] = x * l; o[i + 1] = y * l; o[i + 2] = z * l; o[i + 3] = w * l
}
export function normal4(o: Numbers, i: number) {
  const l = 1 / (Math.hypot(o[i], o[i + 1], o[i + 2], o[i + 3]) || 1)
  o[i] *= l; o[i + 1] *= l; o[i + 2] *= l; o[i + 3] *= l
}
/** Turn about an axis of length one. */
export function about(o: Numbers, i: number, x: number, y: number, z: number, angle: number) {
  const s = Math.sin(angle / 2)
  o[i] = x * s; o[i + 1] = y * s; o[i + 2] = z * s; o[i + 3] = Math.cos(angle / 2)
}
/** Lean ahead by -x, to the right by z, turn left by y. Applied as turn * lean. */
export function lean(o: Numbers, i: number, ahead: number, right: number, left: number) {
  const a = ahead / 2, b = -right / 2, c = left / 2
  const sx = Math.sin(a), cx = Math.cos(a), sz = Math.sin(b), cz = Math.cos(b), sy = Math.sin(c), cy = Math.cos(c)
  const x = sx * cz, y = -sx * sz, z = cx * sz, w = cx * cz
  o[i] = cy * x + sy * z; o[i + 1] = cy * y + sy * w; o[i + 2] = cy * z - sy * x; o[i + 3] = cy * w - sy * y
}
/** A share of a rotation. */
export function part4(o: Numbers, i: number, q: Numbers, j: number, share: number) {
  let x = q[j], y = q[j + 1], z = q[j + 2], w = q[j + 3]
  if (w < 0) { x = -x; y = -y; z = -z; w = -w }
  const s = Math.sqrt(x * x + y * y + z * z)
  if (s < 1e-6) return turnTo(o, i, 0, 0, 0, 1)
  const a = Math.atan2(s, w) * share, k = Math.sin(a) / s
  o[i] = x * k; o[i + 1] = y * k; o[i + 2] = z * k; o[i + 3] = Math.cos(a)
}
/** The turn with columns (x, y, z), three directions at right angles. */
export function fromAxes(o: Numbers, i: number, xx: number, xy: number, xz: number, yx: number, yy: number, yz: number, zx: number, zy: number, zz: number) {
  const t = xx + yy + zz
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; turnTo(o, i, (yz - zy) / s, (zx - xz) / s, (xy - yx) / s, s / 4) }
  else if (xx > yy && xx > zz) { const s = Math.sqrt(1 + xx - yy - zz) * 2; turnTo(o, i, s / 4, (yx + xy) / s, (zx + xz) / s, (yz - zy) / s) }
  else if (yy > zz) { const s = Math.sqrt(1 + yy - xx - zz) * 2; turnTo(o, i, (yx + xy) / s, s / 4, (zy + yz) / s, (zx - xz) / s) }
  else { const s = Math.sqrt(1 + zz - xx - yy) * 2; turnTo(o, i, (zx + xz) / s, (zy + yz) / s, s / 4, (xy - yx) / s) }
}

export interface Clip { name: string; frames: number; seconds: number; /** Frames per second. */ rate: number; turns: Float32Array; /** Place of the pelvis. */ hips: Float32Array; /** How far the head of the Ram is out. */ ram: Float32Array }

/** The fixed part of a rig, shared by all runners. */
export class Bones {
  readonly names: string[]
  readonly count: number
  readonly parent: Int16Array
  /** Place in the parent, turn in the parent, and the same in the model at rest. */
  readonly offset: Float32Array
  readonly turn: Float32Array
  readonly restAt: Float32Array
  readonly restTurn: Float32Array
  readonly clips = new Map<string, Clip>()
  readonly sockets: Map<string, { bone: number; at: Float32Array; turn: Float32Array }>
  private readonly ids: Map<string, number>

  constructor(source: RigSource) {
    const n = this.count = source.bones.length
    this.names = source.bones.map(b => b.name)
    this.ids = new Map(this.names.map((name, i) => [name, i]))
    this.parent = Int16Array.from(source.bones, b => b.parent)
    this.offset = Float32Array.from(source.bones.flatMap(b => b.position))
    this.turn = Float32Array.from(source.bones.flatMap(b => b.rotation))
    this.restAt = new Float32Array(n * 3)
    this.restTurn = new Float32Array(n * 4)
    chain(this, this.turn, this.offset, 0, this.restAt, this.restTurn)
    this.sockets = new Map(source.sockets.map(s => [s.name, { bone: this.id(s.bone), at: Float32Array.from(s.position), turn: Float32Array.from(s.rotation) }]))
    for (const clip of source.clips) this.clips.set(clip.name, this.bake(clip))
  }

  id(name: string): number {
    const i = this.ids.get(name)
    if (i === undefined) throw new Error('The runner has no bone ' + name)
    return i
  }
  clip(name: string): Clip {
    const c = this.clips.get(name)
    if (!c) throw new Error('The runner has no clip ' + name)
    return c
  }

  /** Spreads a clip over all bones, so a frame can be read without searching. */
  private bake({ name, times, tracks }: ClipSource): Clip {
    const n = this.count, frames = times.length, turns = new Float32Array(frames * n * 4), hips = new Float32Array(frames * 3), ram = new Float32Array(frames)
    const pelvis = this.ids.get('pelvis') ?? -1, hammer = this.ids.get('ramhead') ?? -1
    for (let f = 0; f < frames; f++) {
      turns.set(this.turn, f * n * 4)
      if (pelvis >= 0) hips.set(this.offset.subarray(pelvis * 3, pelvis * 3 + 3), f * 3)
    }
    for (const { bone, kind, values } of tracks) {
      const b = this.ids.get(bone), one = values.length === (kind === 'turn' ? 4 : 3)
      if (b === undefined) continue
      for (let f = 0; f < frames; f++) {
        const from = one ? 0 : f
        if (kind === 'turn') {
          const at = (f * n + b) * 4
          for (let k = 0; k < 4; k++) turns[at + k] = values[from * 4 + k]
          normal4(turns, at)
          // Neighbouring frames, and different clips, stay on the same side of the sphere.
          const near = f ? turns : this.turn, j = f ? at - n * 4 : b * 4
          if (near[j] * turns[at] + near[j + 1] * turns[at + 1] + near[j + 2] * turns[at + 2] + near[j + 3] * turns[at + 3] < 0) for (let k = 0; k < 4; k++) turns[at + k] *= -1
        } else if (b === pelvis) for (let k = 0; k < 3; k++) hips[f * 3 + k] = values[from * 3 + k]
        else if (b === hammer) ram[f] = Math.hypot(values[from * 3] - this.offset[b * 3], values[from * 3 + 1] - this.offset[b * 3 + 1], values[from * 3 + 2] - this.offset[b * 3 + 2])
      }
    }
    const seconds = Number(times[frames - 1]) - Number(times[0]) || 1
    return { name, frames, seconds, rate: (frames - 1) / seconds, turns, hips, ram }
  }
}

/** Places and turns of all bones in the model, from turns in the parent. */
export function chain(bones: Bones, turns: Numbers, hipsOrOffset: Numbers, ram: number, at: Numbers, turn: Numbers, from = 0) {
  const { parent, offset, count } = bones, own = hipsOrOffset === offset
  for (let b = from; b < count; b++) {
    const p = parent[b], i = b * 3, j = b * 4
    if (p < 0) {
      at[i] = offset[i]; at[i + 1] = offset[i + 1]; at[i + 2] = offset[i + 2]
      copy4(turn, j, turns, j)
      continue
    }
    const pi = p * 3
    if (b === 1 && !own) { at[i] = hipsOrOffset[0]; at[i + 1] = hipsOrOffset[1]; at[i + 2] = hipsOrOffset[2] }
    else spin(at, i, turn, p * 4, offset[i], offset[i + 1], offset[i + 2], at[pi], at[pi + 1], at[pi + 2])
    mul(turn, j, turn, p * 4, turns, j)
  }
  if (ram) {
    const b = bones.names.indexOf('ramhead')
    push(at, turn, b, ram)
  }
}
/** Moves a bone out along its own length. */
export function push(at: Numbers, turn: Numbers, b: number, far: number) {
  const o = scratch
  // Working z is up in the frame of a limb, which is y here. Limbs run against it.
  spin(o, 0, turn, b * 4, 0, -far, 0)
  at[b * 3] += o[0]; at[b * 3 + 1] += o[1]; at[b * 3 + 2] += o[2]
}
const scratch = new Float64Array(8)

/** A pose that is being mixed from clips. Weights add up while reading and are taken out by `done`. */
export class Mix {
  readonly turns: Float64Array
  readonly hips = new Float64Array(3)
  ram = 0
  weight = 0
  private readonly bones: Bones

  constructor(bones: Bones) { this.bones = bones; this.turns = new Float64Array(bones.count * 4) }

  clear() { this.turns.fill(0); this.hips.fill(0); this.ram = this.weight = 0 }

  /** Adds a clip at `phase` of its length, 0 to 1. */
  add(clip: Clip, phase: number, weight: number) {
    if (weight <= 0) return
    const n = this.bones.count * 4, x = clamp(phase, 0, 1) * (clip.frames - 1), f = Math.min(Math.floor(x), Math.max(0, clip.frames - 2)), t = x - f
    const { turns, hips } = clip, a = f * n, b = clip.frames > 1 ? a + n : a, o = this.turns, u = (1 - t) * weight, v = t * weight
    for (let i = 0; i < n; i += 4) {
      const x = turns[a + i] * u + turns[b + i] * v, y = turns[a + i + 1] * u + turns[b + i + 1] * v, z = turns[a + i + 2] * u + turns[b + i + 2] * v, w = turns[a + i + 3] * u + turns[b + i + 3] * v
      if (o[i] * x + o[i + 1] * y + o[i + 2] * z + o[i + 3] * w < 0) { o[i] -= x; o[i + 1] -= y; o[i + 2] -= z; o[i + 3] -= w }
      else { o[i] += x; o[i + 1] += y; o[i + 2] += z; o[i + 3] += w }
    }
    const h = f * 3, g = clip.frames > 1 ? h + 3 : h
    for (let k = 0; k < 3; k++) this.hips[k] += hips[h + k] * u + hips[g + k] * v
    this.ram += clip.ram[f] * u + clip.ram[Math.min(f + 1, clip.frames - 1)] * v
    this.weight += weight
  }

  /** Adds another finished pose. */
  join(other: Mix, weight: number) {
    if (weight <= 0) return
    const o = this.turns, q = other.turns
    for (let i = 0; i < o.length; i += 4) {
      const s = o[i] * q[i] + o[i + 1] * q[i + 1] + o[i + 2] * q[i + 2] + o[i + 3] * q[i + 3] < 0 ? -weight : weight
      o[i] += q[i] * s; o[i + 1] += q[i + 1] * s; o[i + 2] += q[i + 2] * s; o[i + 3] += q[i + 3] * s
    }
    for (let k = 0; k < 3; k++) this.hips[k] += other.hips[k] * weight
    this.ram += other.ram * weight
    this.weight += weight
  }

  done() {
    const o = this.turns, w = 1 / (this.weight || 1)
    for (let i = 0; i < o.length; i += 4) {
      const l = 1 / (Math.sqrt(o[i] * o[i] + o[i + 1] * o[i + 1] + o[i + 2] * o[i + 2] + o[i + 3] * o[i + 3]) || 1)
      o[i] *= l; o[i + 1] *= l; o[i + 2] *= l; o[i + 3] *= l
    }
    this.hips[0] *= w; this.hips[1] *= w; this.hips[2] *= w
    this.ram *= w
    this.weight = 1
  }
}

/**
 * Bends two bones so that the end reaches a target. Places and turns are in the model.
 * `sign` is 1 for an elbow, which folds ahead, and -1 for a knee. (px, py, pz) is the side where the joint goes.
 */
export function reach(at: Numbers, turn: Numbers, upper: number, lower: number, l1: number, l2: number, tx: number, ty: number, tz: number, px: number, py: number, pz: number, sign: number, end: number) {
  const i = upper * 3
  let dx = tx - at[i], dy = ty - at[i + 1], dz = tz - at[i + 2]
  const far = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6
  dx /= far; dy /= far; dz /= far
  // The last few percent of the reach come softly, so a limb never snaps straight.
  const top = (l1 + l2) * 0.999, soft = top * 0.965
  let l = far > soft ? soft + (top - soft) * (1 - Math.exp(-(far - soft) / (top - soft))) : far
  l = Math.max(l, Math.abs(l1 - l2) * 1.02 + 1e-4)
  let k = px * dx + py * dy + pz * dz
  px -= dx * k; py -= dy * k; pz -= dz * k
  k = Math.sqrt(px * px + py * py + pz * pz)
  if (k < 1e-5) { px = 0; py = 0; pz = -1; k = -dz; px -= dx * k; py -= dy * k; pz -= dz * k; k = Math.sqrt(px * px + py * py + pz * pz) || 1 }
  px /= k; py /= k; pz /= k
  const a = Math.acos(clamp((l1 * l1 + l * l - l2 * l2) / (2 * l1 * l), -1, 1)), c = Math.cos(a), s = Math.sin(a)
  const ux = dx * c + px * s, uy = dy * c + py * s, uz = dz * c + pz * s
  const jx = at[i] + ux * l1, jy = at[i + 1] + uy * l1, jz = at[i + 2] + uz * l1
  const ex = at[i] + dx * l, ey = at[i + 1] + dy * l, ez = at[i + 2] + dz * l
  const vx = (ex - jx) / l2, vy = (ey - jy) / l2, vz = (ez - jz) / l2
  // Both bones share the axis of the hinge. It is x in their frames, y runs against the bone and -z ahead.
  let hx = (py * dz - pz * dy) * sign, hy = (pz * dx - px * dz) * sign, hz = (px * dy - py * dx) * sign
  k = 1 / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1)
  hx *= k; hy *= k; hz *= k
  frame(turn, upper * 4, hx, hy, hz, -ux, -uy, -uz)
  frame(turn, lower * 4, hx, hy, hz, -vx, -vy, -vz)
  const j = lower * 3, e = end * 3
  at[j] = jx; at[j + 1] = jy; at[j + 2] = jz
  at[e] = ex; at[e + 1] = ey; at[e + 2] = ez
}
function frame(o: Numbers, i: number, xx: number, xy: number, xz: number, yx: number, yy: number, yz: number) {
  fromAxes(o, i, xx, xy, xz, yx, yy, yz, xy * yz - xz * yy, xz * yx - xx * yz, xx * yy - xy * yx)
}

/** Skin matrices from places and turns in the model, column by column. */
export function skin(bones: Bones, at: Numbers, turn: Numbers, out: Float32Array) {
  const { restAt, restTurn, count } = bones
  for (let b = 0; b < count; b++) {
    const i = b * 3, j = b * 4, o = b * 16
    const ax = turn[j], ay = turn[j + 1], az = turn[j + 2], aw = turn[j + 3], bx = -restTurn[j], by = -restTurn[j + 1], bz = -restTurn[j + 2], bw = restTurn[j + 3]
    const x = aw * bx + ax * bw + ay * bz - az * by, y = aw * by - ax * bz + ay * bw + az * bx, z = aw * bz + ax * by - ay * bx + az * bw, w = aw * bw - ax * bx - ay * by - az * bz
    const xx = 2 * x * x, yy = 2 * y * y, zz = 2 * z * z, xy = 2 * x * y, xz = 2 * x * z, yz = 2 * y * z, wx = 2 * w * x, wy = 2 * w * y, wz = 2 * w * z
    const a = 1 - yy - zz, c = xy + wz, d = xz - wy, e = xy - wz, f = 1 - xx - zz, g = yz + wx, h = xz + wy, k = yz - wx, l = 1 - xx - yy
    const px = restAt[i], py = restAt[i + 1], pz = restAt[i + 2]
    out[o] = a; out[o + 1] = c; out[o + 2] = d; out[o + 3] = 0
    out[o + 4] = e; out[o + 5] = f; out[o + 6] = g; out[o + 7] = 0
    out[o + 8] = h; out[o + 9] = k; out[o + 10] = l; out[o + 11] = 0
    out[o + 12] = at[i] - a * px - e * py - h * pz; out[o + 13] = at[i + 1] - c * px - f * py - k * pz; out[o + 14] = at[i + 2] - d * px - g * py - l * pz; out[o + 15] = 1
  }
}
