// A falling body made of points and rods. It starts from the pose and speed of the living one.
import type { Anatomy, Ground } from './rig.ts'
import { follow } from './rig.ts'
import { clamp, copy4, fromAxes, mix4, mul, mulInv, part4, smooth, spin } from './pose.ts'

const PELVIS = 0, CHEST = 1, HEAD = 2, HIP = 3, SHOULDER = 5, ELBOW = 7, WRIST = 9, KNEE = 11, ANKLE = 13, BALL = 15, CROWN = 17, COUNT = 18
/** How thick the body is around each point. */
const THICK = [0.125, 0.15, 0.13, 0.11, 0.11, 0.115, 0.13, 0.055, 0.085, 0.045, 0.06, 0.07, 0.07, 0.05, 0.05, 0.034, 0.034, 0.09]
const STEP = 1 / 120

interface Rod { a: number; b: number; length: number; /** 0 both ways, 1 only keeps apart, -1 only keeps together. */ way: number; firm: number; /** Works only once the body is down. */ late: boolean }

export class Ragdoll {
  time = 0
  /** True once the body lies still. */
  still = false
  /** Seconds since the trunk hit the floor. */
  private down = 0
  private readonly anatomy: Anatomy
  /** Points in the world. */
  private readonly p = new Float64Array(COUNT * 3)
  private readonly old = new Float64Array(COUNT * 3)
  private readonly rods: Rod[] = []
  private readonly mass = new Float64Array(COUNT).fill(1)
  private readonly start: Float64Array
  private readonly from: { x: number; y: number; z: number; yaw: number } = { x: 0, y: 0, z: 0, yaw: 0 }
  private readonly hinge = new Float64Array(12)
  private readonly rest: { pelvis: Float64Array; chest: Float64Array }
  private rest_ = 0
  private floorAt = 0
  private placed = false
  private readonly speed: [number, number, number]

  constructor(anatomy: Anatomy, at: Float64Array, turn: Float64Array, yaw: number, vx: number, vy: number, vz: number) {
    this.anatomy = anatomy
    const a = anatomy, { p } = this
    const put = (i: number, b: number, x = 0, y = 0, z = 0) => spin(p, i * 3, turn, b * 4, x, y, z, at[b * 3], at[b * 3 + 1], at[b * 3 + 2])
    put(PELVIS, a.pelvis); put(CHEST, a.chest, 0, 0.06, 0); put(HEAD, a.head, 0, 0.06, 0); put(CROWN, a.head, 0, 0.15, 0.01)
    for (let s = 0; s < 2; s++) {
      put(HIP + s, a.thigh[s]); put(SHOULDER + s, a.upper[s]); put(ELBOW + s, a.fore[s]); put(WRIST + s, a.hand[s], 0, -0.05, 0)
      put(KNEE + s, a.shin[s]); put(ANKLE + s, a.foot[s]); put(BALL + s, a.toe[s])
    }
    this.start = Float64Array.from(turn)
    this.from.yaw = yaw
    this.speed = [vx, vy, vz]
    this.mass[PELVIS] = this.mass[CHEST] = 0.35
    for (const i of [HIP, HIP + 1, SHOULDER, SHOULDER + 1]) this.mass[i] = 0.45
    for (const i of [WRIST, WRIST + 1, BALL, BALL + 1]) this.mass[i] = 1.5

    // Lengths come from the model at rest, so a stretched pose cannot stretch the body.
    const { bones } = a, r = new Float64Array(COUNT * 3), rest = (i: number, b: number, x = 0, y = 0, z = 0) => spin(r, i * 3, bones.restTurn, b * 4, x, y, z, bones.restAt[b * 3], bones.restAt[b * 3 + 1], bones.restAt[b * 3 + 2])
    rest(PELVIS, a.pelvis); rest(CHEST, a.chest, 0, 0.06, 0); rest(HEAD, a.head, 0, 0.06, 0); rest(CROWN, a.head, 0, 0.15, 0.01)
    for (let s = 0; s < 2; s++) {
      rest(HIP + s, a.thigh[s]); rest(SHOULDER + s, a.upper[s]); rest(ELBOW + s, a.fore[s]); rest(WRIST + s, a.hand[s], 0, -0.05, 0)
      rest(KNEE + s, a.shin[s]); rest(ANKLE + s, a.foot[s]); rest(BALL + s, a.toe[s])
    }
    const far = (i: number, j: number) => Math.hypot(r[i * 3] - r[j * 3], r[i * 3 + 1] - r[j * 3 + 1], r[i * 3 + 2] - r[j * 3 + 2])
    const rod = (a: number, b: number, firm = 1, way = 0, scale = 1, late = false) => { this.rods.push({ a, b, length: far(a, b) * scale, way, firm, late }) }
    for (const [a, b] of [[HIP, HIP + 1], [PELVIS, HIP], [PELVIS, HIP + 1], [SHOULDER, SHOULDER + 1], [CHEST, SHOULDER], [CHEST, SHOULDER + 1], [HEAD, CROWN]]) rod(a, b)
    // The waist bends and twists, but not much.
    rod(PELVIS, CHEST)
    for (let s = 0; s < 2; s++) {
      rod(HIP + s, SHOULDER + s, 0.16); rod(HIP + s, SHOULDER + 1 - s, 0.16); rod(HIP + s, CHEST, 0.3)
      rod(HIP + s, SHOULDER + s, 1, 1, 0.80); rod(HIP + s, SHOULDER + 1 - s, 1, 1, 0.84)
      rod(SHOULDER + s, HEAD, 0.5); rod(SHOULDER + s, CROWN, 0.12); rod(SHOULDER + s, CROWN, 1, 1, 0.72)
      rod(SHOULDER + s, ELBOW + s); rod(ELBOW + s, WRIST + s); rod(HIP + s, KNEE + s); rod(KNEE + s, ANKLE + s); rod(ANKLE + s, BALL + s)
      // Joints that never close or open fully, and hands and knees that stay out of the trunk.
      rod(SHOULDER + s, WRIST + s, 1, 1, 0.42); rod(SHOULDER + s, WRIST + s, 0.05, 0, 0.90)
      rod(HIP + s, ANKLE + s, 1, 1, 0.42); rod(HIP + s, ANKLE + s, 0.03, 0, 0.94)
      rod(KNEE + s, BALL + s, 1, 1, 0.88); rod(KNEE + s, BALL + s, 1, -1, 1.10)
      rod(KNEE + s, CHEST, 1, 1, 0.50); rod(ELBOW + s, PELVIS, 1, 1, 0.55); rod(WRIST + s, PELVIS, 1, 1, 0.42); rod(WRIST + s, HEAD, 1, 1, 0.42); rod(ELBOW + s, HEAD, 1, 1, 0.70)
    }
    // On the floor the hips open, so nobody comes to rest curled up with the feet in the air.
    for (let s = 0; s < 2; s++) { rod(SHOULDER + s, KNEE + s, 0.05, 1, 0.94, true); rod(CHEST, KNEE + s, 0.05, 1, 0.94, true) }
    rod(CHEST, HEAD); rod(KNEE, KNEE + 1, 1, 1, 0.75); rod(ANKLE, ANKLE + 1, 1, 1, 0.55); rod(KNEE, KNEE + 1, 0.02, -1, 2.4)
    // Turns of pelvis and chest against the frames that the points give.
    this.rest = { pelvis: new Float64Array(4), chest: new Float64Array(4) }
    const q = new Float64Array(4)
    trunkFrame(r, HIP, q); mulInv(this.rest.pelvis, 0, q, 0, bones.restTurn, a.pelvis * 4)
    trunkFrame(r, SHOULDER, q); mulInv(this.rest.chest, 0, q, 0, bones.restTurn, a.chest * 4)
    for (let i = 0; i < 4; i++) { const b = [a.upper[0], a.upper[1], a.thigh[0], a.thigh[1]][i]; spin(this.hinge, i * 3, turn, b * 4, 1, 0, 0) }
  }

  /** Puts the points in the world, with the speed of the runner and a turn that comes from the blow. */
  private place(r: { x: number; y: number; z: number }) {
    const { p, old, from } = this, s = Math.sin(from.yaw), c = Math.cos(from.yaw), [vx, vy, vz] = this.speed
    from.x = r.x; from.y = r.y; from.z = r.z
    this.floorAt = r.y
    for (let i = 0; i < COUNT; i++) {
      const x = p[i * 3], z = p[i * 3 + 2]
      p[i * 3] = r.x + x * c + z * s; p[i * 3 + 1] += r.y; p[i * 3 + 2] = r.z - x * s + z * c
    }
    // The blow lands high, so the head goes with it and the feet stay behind. A body never stands still as it dies.
    const push = Math.hypot(vx, vz), k = push > 0.6 ? 1 : 0, bx = k ? vx / push : s, bz = k ? vz / push : c, extra = clamp(1.9 - push * 0.12, 0.5, 1.9)
    for (let i = 0; i < COUNT; i++) {
      const high = clamp((p[i * 3 + 1] - r.y) / 1.5, 0, 1.1) - 0.45, j = i * 3
      const x = vx + bx * high * extra * 1.6, y = vy, z = vz + bz * high * extra * 1.6
      old[j] = p[j] - x * STEP; old[j + 1] = p[j + 1] - y * STEP; old[j + 2] = p[j + 2] - z * STEP
    }
    this.placed = true
  }

  step(dt: number, r: { x: number; y: number; z: number }, ground: Ground | null) {
    if (!this.placed) this.place(r)
    this.time += dt
    if (this.still) return
    this.rest_ += dt
    const { p, old, rods, mass } = this
    for (; this.rest_ >= STEP; this.rest_ -= STEP) {
      let fastest = 0
      // A little tone is left in the muscles at first and fades within a second.
      const tone = 1 - smooth(0.1, 0.9, this.time)
      // Once the trunk has hit the floor the body falls together, and after a second it lies for good.
      if (this.down > 0) this.down += STEP
      const rest = smooth(0.45, 1.40, this.down)
      for (let j = 0; j < COUNT * 3; j++) {
        const v = (p[j] - old[j]) * (0.9965 - 0.002 * tone) * (1 - 0.10 * rest)
        old[j] = p[j]; p[j] += v + (j % 3 === 1 ? -20.3 * 0.86 * STEP * STEP : 0)
        fastest = Math.max(fastest, Math.abs(v))
      }
      for (let k = 0; k < 7; k++) {
        for (const { a, b, length, way, firm, late } of rods) {
          if (late && !this.down) continue
          const i = a * 3, j = b * 3, x = p[j] - p[i], y = p[j + 1] - p[i + 1], z = p[j + 2] - p[i + 2], l = Math.sqrt(x * x + y * y + z * z) || 1e-6
          if (way > 0 && l > length || way < 0 && l < length) continue
          const f = (l - length) / l * firm * (firm < 0.1 ? 1 + 5 * tone : 1) / (mass[a] + mass[b]), m = f * mass[a], n = f * mass[b]
          p[i] += x * m; p[i + 1] += y * m; p[i + 2] += z * m; p[j] -= x * n; p[j + 1] -= y * n; p[j + 2] -= z * n
        }
        this.bend(ELBOW, SHOULDER, WRIST, SHOULDER, 1); this.joints()
      }
      for (let i = 0; i < COUNT; i++) {
        const j = i * 3
        let y = this.floorAt, nx = 0, ny = 1, nz = 0
        if (ground && ground(p[j], p[j + 1] + 0.35, p[j + 2], hit)) { y = hit.y; nx = hit.nx; ny = hit.ny; nz = hit.nz }
        else if (ground) y = -1e6
        const deep = (y - p[j + 1]) * ny + THICK[i]
        if (deep <= 0) continue
        if (!this.down && (i <= CHEST || i >= HIP && i < ELBOW)) this.down = STEP
        p[j] += nx * deep; p[j + 1] += ny * deep; p[j + 2] += nz * deep
        // Cloth and rubber grip, plates slide a little.
        const vx = p[j] - old[j], vy = p[j + 1] - old[j + 1], vz = p[j + 2] - old[j + 2], n = vx * nx + vy * ny + vz * nz, grip = (i === CROWN || i === HEAD ? 0.10 : i >= ANKLE ? 0.16 : 0.12) * (1 - rest) + 0.75 * rest
        const tx = vx - nx * n, ty = vy - ny * n, tz = vz - nz * n, bounce = n < 0 ? 0 : n
        old[j] = p[j] - tx * (1 - grip) - nx * bounce * 0.2; old[j + 1] = p[j + 1] - ty * (1 - grip) - ny * bounce * 0.2; old[j + 2] = p[j + 2] - tz * (1 - grip) - nz * bounce * 0.2
      }
      if (this.down > 0.7 && fastest < 0.0008 || this.down > 1.8) { this.still = true; break }
    }
  }

  /** Keeps elbows and knees from folding the wrong way. */
  private bend(joint: number, top: number, end: number, line: number, sign: number) {
    const { p } = this
    for (let s = 0; s < 2; s++) {
      const a = (top + s) * 3, b = (joint + s) * 3, c = (end + s) * 3, l = line * 3
      // Right along the hips or shoulders, and ahead of the trunk.
      const rx = p[l] - p[l + 3], ry = p[l + 1] - p[l + 4], rz = p[l + 2] - p[l + 5]
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[b], vy = p[c + 1] - p[b + 1], vz = p[c + 2] - p[b + 2]
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, side = (nx * rx + ny * ry + nz * rz) * sign
      if (side >= 0) continue
      // Push the joint across the line between its ends, by a share of its distance to it.
      const mx = (p[a] + p[c]) / 2 - p[b], my = (p[a + 1] + p[c + 1]) / 2 - p[b + 1], mz = (p[a + 2] + p[c + 2]) / 2 - p[b + 2], k = 0.22
      p[b] += mx * k; p[b + 1] += my * k; p[b + 2] += mz * k
      p[c] -= mx * k * 0.5; p[c + 1] -= my * k * 0.5; p[c + 2] -= mz * k * 0.5
    }
  }

  /** Keeps shoulders, hips, knees and ankles within the range that the clips use, so neither suit nor plates are torn. */
  private joints() {
    const { p } = this
    for (let s = 0; s < 2; s++) {
      const m = s ? -1 : 1
      // An arm reaches a hand's width across the chest and somewhat behind the back.
      axes(p, SHOULDER)
      this.hold(ELBOW + s, SHOULDER, SHOULDER + s, X, m, -0.42, 1); this.hold(ELBOW + s, SHOULDER, SHOULDER + s, Z, -1, -0.62, 1)
      for (let k = 0; k < 3; k++) A[k] = (Y[k] + Z[k]) * Math.SQRT1_2
      this.hold(ELBOW + s, SHOULDER, SHOULDER + s, A, 1, -1, 0.56)
      // A leg swings back by 25 degrees, crosses the other a little and comes up to the chest.
      axes(p, HIP)
      this.hold(KNEE + s, HIP, HIP + s, X, m, -0.26, 0.60); this.hold(KNEE + s, HIP, HIP + s, Z, -1, -0.42, 1); this.hold(KNEE + s, HIP, HIP + s, Y, 1, -1, 0.78)
      // It comes up ahead of the body, never at its side.
      for (let k = 0; k < 3; k++) A[k] = (Y[k] + Z[k]) * Math.SQRT1_2
      this.hold(KNEE + s, HIP, HIP + s, A, 1, -1, 0.05)
      // The knee folds back around the hinge of the leg, and the foot points ahead of the shin.
      if (!hinge(p, HIP + s, KNEE + s)) continue
      this.hold(ANKLE + s, -1, KNEE + s, N, 1, -0.30, 0.30); this.hold(ANKLE + s, -1, KNEE + s, A, 1, -1, 0.02)
      const i = (KNEE + s) * 3, j = (ANKLE + s) * 3, x = p[j] - p[i], y = p[j + 1] - p[i + 1], z = p[j + 2] - p[i + 2], k = 1 / (Math.hypot(x, y, z) || 1)
      // Ahead of the shin: across the hinge and the bone.
      A[0] = (N[1] * z - N[2] * y) * k; A[1] = (N[2] * x - N[0] * z) * k; A[2] = (N[0] * y - N[1] * x) * k
      this.hold(BALL + s, -1, ANKLE + s, N, 1, -0.30, 0.30); this.hold(BALL + s, -1, ANKLE + s, A, 1, 0.45, 1)
    }
  }

  /** Keeps the way from `root` to `end` between two shares of its length along an axis. `pair` is the first of the two hips or shoulders when `root` is one of them, and both take the counterpush. */
  private hold(end: number, pair: number, root: number, axis: Float64Array, sign: number, least: number, most: number) {
    const { p } = this, i = root * 3, j = end * 3, x = p[j] - p[i], y = p[j + 1] - p[i + 1], z = p[j + 2] - p[i + 2], far = Math.hypot(x, y, z)
    const now = (x * axis[0] + y * axis[1] + z * axis[2]) * sign, over = now < least * far ? least * far - now : now > most * far ? most * far - now : 0
    if (!over) return
    // Push and counterpush are equal, or a body would crawl over the floor by itself.
    const other = pair < 0 ? root : root === pair ? pair + 1 : pair, { mass } = this
    const share = over * sign * 0.55 / (mass[end] + 0.7 * mass[root] + 0.3 * mass[other]), a = share * mass[end], b = share * 0.7 * mass[root], c = share * 0.3 * mass[other], o = other * 3
    for (let k = 0; k < 3; k++) { p[j + k] += axis[k] * a; p[i + k] -= axis[k] * b; p[o + k] -= axis[k] * c }
  }

  /** Bones from points, in the space of a root that stands at the runner and has its yaw. */
  write(at: Float64Array, turn: Float64Array, r: { x: number; y: number; z: number; yaw: number }) {
    const a = this.anatomy, { bones } = a, { p } = this, s = Math.sin(r.yaw), c = Math.cos(r.yaw)
    for (let i = 0; i < COUNT; i++) {
      const x = p[i * 3] - r.x, z = p[i * 3 + 2] - r.z
      l[i * 3] = x * c - z * s; l[i * 3 + 1] = p[i * 3 + 1] - r.y; l[i * 3 + 2] = x * s + z * c
    }
    turn[0] = turn[1] = turn[2] = 0; turn[3] = 1; at[0] = at[1] = at[2] = 0
    const pe = a.pelvis, ch = a.chest
    trunkFrame(l, HIP, q); mul(turn, pe * 4, q, 0, this.rest.pelvis, 0)
    trunkFrame(l, SHOULDER, q); mul(turn, ch * 4, q, 0, this.rest.chest, 0)
    const off = (b: number, o: Float64Array) => spin(o, 0, turn, bones.parent[b] * 4, bones.offset[b * 3], bones.offset[b * 3 + 1], bones.offset[b * 3 + 2])
    // The pelvis bone sits between and above the hips.
    spin(v, 0, turn, pe * 4, (bones.offset[a.thigh[0] * 3] + bones.offset[a.thigh[1] * 3]) / 2, (bones.offset[a.thigh[0] * 3 + 1] + bones.offset[a.thigh[1] * 3 + 1]) / 2, (bones.offset[a.thigh[0] * 3 + 2] + bones.offset[a.thigh[1] * 3 + 2]) / 2)
    for (let k = 0; k < 3; k++) at[pe * 3 + k] = (l[HIP * 3 + k] + l[HIP * 3 + 3 + k]) / 2 - v[k]
    mix4(turn, a.spine1 * 4, turn, pe * 4, turn, ch * 4, 0.33); mix4(turn, a.spine2 * 4, turn, pe * 4, turn, ch * 4, 0.67)
    const link = (b: number) => { off(b, v); const o = bones.parent[b] * 3; for (let k = 0; k < 3; k++) at[b * 3 + k] = at[o + k] + v[k] }
    link(a.spine1); link(a.spine2); link(a.chest)
    // Head: up toward the crown, facing as the chest does.
    let ux = l[CROWN * 3] - at[ch * 3], uy = l[CROWN * 3 + 1] - at[ch * 3 + 1], uz = l[CROWN * 3 + 2] - at[ch * 3 + 2]
    let k = 1 / (Math.hypot(ux, uy, uz) || 1); ux *= k; uy *= k; uz *= k
    spin(v, 0, turn, ch * 4, 1, 0, 0)
    let d = v[0] * ux + v[1] * uy + v[2] * uz, x = v[0] - ux * d, y = v[1] - uy * d, z = v[2] - uz * d
    k = 1 / (Math.hypot(x, y, z) || 1); x *= k; y *= k; z *= k
    fromAxes(turn, a.head * 4, x, y, z, ux, uy, uz, y * uz - z * uy, z * ux - x * uz, x * uy - y * ux)
    mix4(turn, a.neck * 4, turn, ch * 4, turn, a.head * 4, 0.5)
    link(a.neck); link(a.head)
    for (let s = 0; s < 2; s++) {
      const cl = a.clav[s]
      link(cl); mul(turn, cl * 4, turn, ch * 4, bones.turn, cl * 4)
      link(a.upper[s])
      this.limb(at, turn, a.upper[s], a.fore[s], SHOULDER + s, ELBOW + s, WRIST + s, s, SHOULDER, 1)
      link(a.fore[s]); link(a.hand[s])
      // Hands and fingers keep the bend that they had, a little opened.
      mulInv(q, 0, this.start, a.fore[s] * 4, this.start, a.hand[s] * 4); part4(q, 0, q, 0, 0.6); mul(turn, a.hand[s] * 4, turn, a.fore[s] * 4, q, 0)
      for (const b of a.fingers[s]) {
        const o = bones.parent[b]
        link(b)
        mulInv(q, 0, this.start, o * 4, this.start, b * 4); mix4(q, 0, q, 0, bones.turn, b * 4, 0.45 * smooth(0, 0.4, this.time)); mul(turn, b * 4, turn, o * 4, q, 0)
      }
      link(a.thigh[s])
      this.limb(at, turn, a.thigh[s], a.shin[s], HIP + s, KNEE + s, ANKLE + s, 2 + s, HIP, -1)
      link(a.shin[s]); link(a.foot[s])
      // Foot: ahead toward the ball, across along the hinge of the knee.
      let fx = l[(BALL + s) * 3] - l[(ANKLE + s) * 3], fy = l[(BALL + s) * 3 + 1] - l[(ANKLE + s) * 3 + 1], fz = l[(BALL + s) * 3 + 2] - l[(ANKLE + s) * 3 + 2]
      const drop = 0.066, len = Math.hypot(fx, fy, fz) || 1
      spin(v, 0, turn, a.shin[s] * 4, 1, 0, 0)
      fx /= len; fy /= len; fz /= len
      d = v[0] * fx + v[1] * fy + v[2] * fz
      x = v[0] - fx * d; y = v[1] - fy * d; z = v[2] - fz * d
      k = 1 / (Math.hypot(x, y, z) || 1); x *= k; y *= k; z *= k
      // The ball lies below the ankle, so the line between them runs down inside the foot.
      const tip = Math.asin(clamp(drop / len, 0, 0.9)), cs = Math.cos(tip), sn = Math.sin(tip)
      const wx = y * fz - z * fy, wy = z * fx - x * fz, wz = x * fy - y * fx
      const gx = fx * cs + wx * sn, gy = fy * cs + wy * sn, gz = fz * cs + wz * sn
      fromAxes(q, 0, x, y, z, y * gz - z * gy, z * gx - x * gz, x * gy - y * gx, -gx, -gy, -gz)
      copy4(turn, a.foot[s] * 4, q, 0)
      link(a.toe[s]); mul(turn, a.toe[s] * 4, turn, a.foot[s] * 4, bones.turn, a.toe[s] * 4)
    }
    follow(a, at, turn, 0, null)
  }

  /** Two bones through three points. The hinge comes from the bend, or from the last frame when the limb is straight. */
  private limb(at: Float64Array, turn: Float64Array, upper: number, lower: number, a: number, b: number, c: number, slot: number, line: number, sign: number) {
    let ux = l[b * 3] - l[a * 3], uy = l[b * 3 + 1] - l[a * 3 + 1], uz = l[b * 3 + 2] - l[a * 3 + 2], vx = l[c * 3] - l[b * 3], vy = l[c * 3 + 1] - l[b * 3 + 1], vz = l[c * 3 + 2] - l[b * 3 + 2]
    let k = 1 / (Math.hypot(ux, uy, uz) || 1); ux *= k; uy *= k; uz *= k
    k = 1 / (Math.hypot(vx, vy, vz) || 1); vx *= k; vy *= k; vz *= k
    let hx = (uy * vz - uz * vy) * sign, hy = (uz * vx - ux * vz) * sign, hz = (ux * vy - uy * vx) * sign
    const rx = l[line * 3] - l[line * 3 + 3], ry = l[line * 3 + 1] - l[line * 3 + 4], rz = l[line * 3 + 2] - l[line * 3 + 5], r = 1 / (Math.hypot(rx, ry, rz) || 1)
    const bent = Math.hypot(hx, hy, hz), w = smooth(0.05, 0.35, bent), h = this.hinge, o = slot * 3
    hx = hx * w + (h[o] * 0.8 + rx * r * 0.2) * (1 - w) * 0.4; hy = hy * w + (h[o + 1] * 0.8 + ry * r * 0.2) * (1 - w) * 0.4; hz = hz * w + (h[o + 2] * 0.8 + rz * r * 0.2) * (1 - w) * 0.4
    k = 1 / (Math.hypot(hx, hy, hz) || 1); h[o] = hx * k; h[o + 1] = hy * k; h[o + 2] = hz * k
    // What the points leave of a twist in the hip goes no further than the suit can follow.
    if (sign < 0) { axes(l, HIP); if (hinge(l, a, b)) toward(h, o, N, 0.6) }
    for (const [bone, dx, dy, dz] of [[upper, ux, uy, uz], [lower, vx, vy, vz]] as const) {
      const d = h[o] * dx + h[o + 1] * dy + h[o + 2] * dz
      let x = h[o] - dx * d, y = h[o + 1] - dy * d, z = h[o + 2] - dz * d
      k = 1 / (Math.hypot(x, y, z) || 1); x *= k; y *= k; z *= k
      fromAxes(turn, bone * 4, x, y, z, -dx, -dy, -dz, y * -dz - z * -dy, z * -dx - x * -dz, x * -dy - y * -dx)
    }
    void at
  }
}

const l = new Float64Array(COUNT * 3), q = new Float64Array(4), v = new Float64Array(3)
const hit = { y: 0, nx: 0, ny: 1, nz: 0 }

const X = new Float64Array(3), Y = new Float64Array(3), Z = new Float64Array(3), N = new Float64Array(3), A = new Float64Array(3)
/** Right, up and back of the hips or the shoulders, in X, Y and Z. */
function axes(p: Float64Array, pair: number) {
  trunkFrame(p, pair, q)
  for (const [o, x, y, z] of [[X, 1, 0, 0], [Y, 0, 1, 0], [Z, 0, 0, 1]] as const) spin(o, 0, q, 0, x, y, z)
}
/** The hinge of a knee in N and the way it points ahead in A, when the thigh swings from the hips in X, Y and Z without a twist. */
function hinge(p: Float64Array, hip: number, knee: number) {
  let x = p[knee * 3] - p[hip * 3], y = p[knee * 3 + 1] - p[hip * 3 + 1], z = p[knee * 3 + 2] - p[hip * 3 + 2]
  const k = 1 / (Math.hypot(x, y, z) || 1), up = (x * Y[0] + y * Y[1] + z * Y[2]) * k
  x *= k; y *= k; z *= k
  if (up > 0.96) return false
  // The shortest turn from straight down to the thigh, laid on the axis across the hips.
  const wx = -(Y[1] * z - Y[2] * y), wy = -(Y[2] * x - Y[0] * z), wz = -(Y[0] * y - Y[1] * x), c = 1 / (1 - up)
  const ax = wy * X[2] - wz * X[1], ay = wz * X[0] - wx * X[2], az = wx * X[1] - wy * X[0]
  N[0] = X[0] + ax + (wy * az - wz * ay) * c; N[1] = X[1] + ay + (wz * ax - wx * az) * c; N[2] = X[2] + az + (wx * ay - wy * ax) * c
  A[0] = N[1] * z - N[2] * y; A[1] = N[2] * x - N[0] * z; A[2] = N[0] * y - N[1] * x
  return true
}

/** Turns a direction toward another until at most `most` radians are left between them. */
function toward(h: Float64Array, o: number, to: Float64Array, most: number) {
  const d = clamp(h[o] * to[0] + h[o + 1] * to[1] + h[o + 2] * to[2], -1, 1)
  if (d >= Math.cos(most)) return
  let x = h[o] - to[0] * d, y = h[o + 1] - to[1] * d, z = h[o + 2] - to[2] * d
  const k = Math.sin(most) / (Math.hypot(x, y, z) || 1), c = Math.cos(most)
  x *= k; y *= k; z *= k
  h[o] = to[0] * c + x; h[o + 1] = to[1] * c + y; h[o + 2] = to[2] * c + z
}

/** Frame of the hips or the shoulders: right along the pair, up from the hips to the shoulders. */
function trunkFrame(p: Float64Array, pair: number, o: Float64Array) {
  let x = p[pair * 3] - p[pair * 3 + 3], y = p[pair * 3 + 1] - p[pair * 3 + 4], z = p[pair * 3 + 2] - p[pair * 3 + 5]
  let k = 1 / (Math.hypot(x, y, z) || 1); x *= k; y *= k; z *= k
  const mid = (c: number) => (p[SHOULDER * 3 + c] + p[SHOULDER * 3 + 3 + c] - p[HIP * 3 + c] - p[HIP * 3 + 3 + c]) / 2
  let ux = mid(0), uy = mid(1), uz = mid(2)
  const d = ux * x + uy * y + uz * z
  ux -= x * d; uy -= y * d; uz -= z * d
  k = 1 / (Math.hypot(ux, uy, uz) || 1); ux *= k; uy *= k; uz *= k
  fromAxes(o, 0, x, y, z, ux, uy, uz, y * uz - z * uy, z * ux - x * uz, x * uy - y * ux)
}
