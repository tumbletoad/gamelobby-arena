// A falling body made of points and rods. It starts from the pose and speed of the living one.
import type { Anatomy, Ground, World } from './rig.ts'
import { follow } from './rig.ts'
import { clamp, copy4, fromAxes, mix4, mul, mulInv, part4, smooth, spin } from './pose.ts'

const PELVIS = 0, CHEST = 1, HEAD = 2, HIP = 3, SHOULDER = 5, ELBOW = 7, WRIST = 9, KNEE = 11, ANKLE = 13, BALL = 15, CROWN = 17, COUNT = 18
/** How thick the body is around each point. The Ram makes the left arm the thicker one. */
const THICK = [0.125, 0.15, 0.13, 0.135, 0.135, 0.115, 0.13, 0.06, 0.10, 0.045, 0.085, 0.07, 0.07, 0.05, 0.05, 0.042, 0.042, 0.09]
const STEP = 1 / 120
/** Parts between two points that also stay out of what is solid, with their thickness. */
const SPANS = [[PELVIS, CHEST, 0.11], [HIP, KNEE, 0.07], [HIP + 1, KNEE + 1, 0.07], [KNEE, ANKLE, 0.055], [KNEE + 1, ANKLE + 1, 0.055], [SHOULDER, ELBOW, 0.06], [SHOULDER + 1, ELBOW + 1, 0.06], [ELBOW, WRIST, 0.06], [ELBOW + 1, WRIST + 1, 0.10]] as const
/** The point that each point hangs on. */
const PARENT = [CHEST, PELVIS, CHEST, PELVIS, PELVIS, CHEST, CHEST, SHOULDER, SHOULDER + 1, ELBOW, ELBOW + 1, HIP, HIP + 1, KNEE, KNEE + 1, ANKLE, ANKLE + 1, HEAD]
/** What is left of the weight of each point under water. The trunk sinks first, arms and legs trail behind. */
const HEAVY = [0.23, 0.21, 0.14, 0.21, 0.21, 0.17, 0.17, 0.06, 0.08, 0.05, 0.06, 0.13, 0.13, 0.10, 0.10, 0.07, 0.07, 0.12]
/** How fast water takes the speed away, per second, and how much more of it per metre of way. */
const DRAG = 4.2, BLUNT = 2.5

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
  private readonly drowned: boolean
  /** The way that the blow sends the body. */
  private readonly way = [0, 0, 0]
  private world: World | null = null
  /** The last free place of every point and of the middle of every span. */
  private readonly free = new Float64Array((COUNT + SPANS.length) * 3)

  constructor(anatomy: Anatomy, at: Float64Array, turn: Float64Array, yaw: number, vx: number, vy: number, vz: number, drowned = false) {
    this.drowned = drowned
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
  private place(r: { x: number; y: number; z: number }, world: World | null) {
    const { p, old, from } = this, s = Math.sin(from.yaw), c = Math.cos(from.yaw), { speed } = this
    from.x = r.x; from.y = r.y; from.z = r.z
    this.floorAt = r.y
    for (let i = 0; i < COUNT; i++) {
      const x = p[i * 3], z = p[i * 3 + 2]
      p[i * 3] = r.x + x * c + z * s; p[i * 3 + 1] += r.y; p[i * 3 + 2] = r.z - x * s + z * c
    }
    // The tool or an elbow may reach into a wall at that moment. Free is what the middle of the runner reaches.
    if (world) for (let i = 0; i < COUNT + SPANS.length; i++) {
      this.probe(i)
      const y = Math.max(M[1], r.y + 0.15)
      const free = world.walls(r.x, y, r.z, M[0], M[1], M[2], M[3], hit) ? hit.inside ? 0 : hit.t : 1
      this.free[i * 3] = r.x + (M[0] - r.x) * free; this.free[i * 3 + 1] = y + (M[1] - y) * free; this.free[i * 3 + 2] = r.z + (M[2] - r.z) * free
    }
    // Water takes the force out of a blow.
    const wet = this.drowned || !!world && world.surface(p[0], p[1], p[2]) > p[1]
    if (wet) { const slow = Math.min(0.35, 1.1 / (Math.hypot(...this.speed) || 1)); for (let k = 0; k < 3; k++) this.speed[k] *= slow }
    // The blow lands high, so the head goes with it and the feet stay behind. A body never stands still as it dies.
    const [vx, vy, vz] = speed, push = Math.hypot(vx, vz), k = push > 0.6 ? 1 : 0, bx = k ? vx / push : s, bz = k ? vz / push : c, extra = wet ? 0.35 : clamp(1.9 - push * 0.12, 0.5, 1.9)
    this.way[0] = bx; this.way[2] = bz
    for (let i = 0; i < COUNT; i++) {
      const high = clamp((p[i * 3 + 1] - r.y) / 1.5, 0, 1.1) - 0.45, j = i * 3
      const x = vx + bx * high * extra * 1.6, y = vy, z = vz + bz * high * extra * 1.6
      old[j] = p[j] - x * STEP; old[j + 1] = p[j + 1] - y * STEP; old[j + 2] = p[j + 2] - z * STEP
    }
    this.placed = true
  }

  /** Without a `world` the body falls on `ground` alone, or on a flat floor. */
  step(dt: number, r: { x: number; y: number; z: number }, ground: Ground | null, world: World | null = null) {
    this.world = world
    if (!this.placed) this.place(r, world)
    this.time += dt
    if (this.still) return
    this.rest_ += dt
    const { p, old, rods, mass } = this
    for (; this.rest_ >= STEP; this.rest_ -= STEP) {
      let fastest = 0
      // A little tone is left in the muscles at first and fades within a second.
      const surface = world ? world.surface(p[0], p[1], p[2]) : -Infinity, deep = clamp((surface - p[1]) / 0.4 + 0.5, 0, 1)
      const tone = (1 - smooth(0.1, 0.9, this.time)) * (1 - deep), limp = 1 - 0.85 * deep
      // Once the trunk has hit the floor the body falls together, and after a second it lies for good.
      if (this.down > 0) this.down += STEP * (1 - 0.7 * deep)
      const rest = smooth(0.45, 1.40, this.down)
      for (let j = 0; j < COUNT * 3; j++) {
        // Water carries most of the weight and brakes. A slow swell moves the arms.
        const i = j / 3 | 0, k = j % 3, wet = deep && clamp((surface - p[i * 3 + 1]) / 0.25, 0, 1)
        const v = (p[j] - old[j]) * (0.9965 - 0.002 * tone) * (1 - 0.10 * rest) * (1 - wet * Math.min(0.6, DRAG * STEP + BLUNT * Math.abs(p[j] - old[j])))
        // Who kneels on the bottom tips over after a while, and the arms come down as well.
        const tip = i === CHEST || i === HEAD || i === CROWN ? 2.6 : i === PELVIS || i === HIP || i === HIP + 1 ? -1.3 : 0, sink = i >= ELBOW && i < KNEE ? 0.09 * smooth(3, 6, this.time) : 0
        const pull = k === 1 ? -17.5 * (1 + (HEAVY[i] + sink - 1) * wet) : wet * (1 - rest) * (0.35 * Math.sin(this.time * 1.3 + i + k) + tip * smooth(1, 3.5, this.time) * this.way[k])
        old[j] = p[j]; p[j] += v + pull * STEP * STEP
        fastest = Math.max(fastest, Math.abs(v))
      }
      const force = this.force()
      for (let k = 0; k < 9; k++) {
        // What stands in the way pushes back halfway as well, or a limb pressed into a corner would come out shorter than its bones.
        if (world && (k === 3 || k === 6)) for (let i = COUNT + SPANS.length - 1; i >= 0; i--) this.keepOut(i, world, -1)
        for (const { a, b, length, way, firm, late } of rods) {
          if (late && !this.down) continue
          const i = a * 3, j = b * 3, x = p[j] - p[i], y = p[j + 1] - p[i + 1], z = p[j + 2] - p[i + 2], l = Math.sqrt(x * x + y * y + z * z) || 1e-6
          if (way > 0 && l > length || way < 0 && l < length) continue
          // Soft ones are muscles, and those have a greatest speed. Without it they would throw a folded body off the floor.
          const soft = firm < 0.1, most = (0.5 + 4 * tone) * STEP / 9
          const f = (soft ? clamp((l - length) * firm * (limp + 5 * tone), -most, most) : (l - length) * firm) / l / (mass[a] + mass[b]), m = f * mass[a], n = f * mass[b]
          p[i] += x * m; p[i + 1] += y * m; p[i + 2] += z * m; p[j] -= x * n; p[j + 1] -= y * n; p[j + 2] -= z * n
        }
        this.bend(ELBOW, SHOULDER, WRIST, SHOULDER, 1); this.joints()
      }
      if (world) {
        // Joints come last, so they end up free.
        for (let i = COUNT + SPANS.length - 1; i >= 0; i--) this.keepOut(i, world, rest)
      } else for (let i = 0; i < COUNT; i++) {
        const j = i * 3
        let y = this.floorAt, nx = 0, ny = 1, nz = 0
        if (ground && ground(p[j], p[j + 1] + 0.35, p[j + 2], floor)) { y = floor.y; nx = floor.nx; ny = floor.ny; nz = floor.nz }
        else if (ground) y = -1e6
        const deep = (y - p[j + 1]) * ny + THICK[i]
        if (deep > 0) this.push(i, nx, ny, nz, nx * deep, ny * deep, nz * deep, rest)
      }
      // Joints and walls take force from a body and never add any, or one that is folded up against a wall would leap off the floor.
      const more = this.force()
      if (more > force) { const k = 1 - Math.sqrt(force / more); for (let j = 0; j < COUNT * 3; j++) old[j] += (p[j] - old[j]) * k }
      if (this.down > 0.7 && fastest < 0.0008 || this.down > 1.8 + deep) { this.still = true; break }
    }
  }

  /** The energy of all movement. */
  private force() {
    const { p, old, mass } = this
    let sum = 0
    for (let i = 0; i < COUNT; i++) { const x = p[i * 3] - old[i * 3], y = p[i * 3 + 1] - old[i * 3 + 1], z = p[i * 3 + 2] - old[i * 3 + 2]; sum += (x * x + y * y + z * z) / mass[i] }
    return sum
  }

  /** Moves a point that touches something, and takes speed from it unless `rest` is negative. */
  private push(i: number, nx: number, ny: number, nz: number, x: number, y: number, z: number, rest: number) {
    const { p, old } = this, j = i * 3
    if (!this.down && ny > 0.5 && (i <= CHEST || i >= HIP && i < ELBOW)) this.down = STEP
    p[j] += x; p[j + 1] += y; p[j + 2] += z
    if (rest < 0) return
    // Cloth and rubber grip, plates slide a little.
    const vx = p[j] - old[j], vy = p[j + 1] - old[j + 1], vz = p[j + 2] - old[j + 2], n = vx * nx + vy * ny + vz * nz, grip = (i === CROWN || i === HEAD ? 0.10 : i >= ANKLE ? 0.16 : 0.12) * (1 - rest) + 0.75 * rest
    const tx = vx - nx * n, ty = vy - ny * n, tz = vz - nz * n, bounce = n < 0 ? 0 : n
    old[j] = p[j] - tx * (1 - grip) - nx * bounce * 0.2; old[j + 1] = p[j + 1] - ty * (1 - grip) - ny * bounce * 0.2; old[j + 2] = p[j + 2] - tz * (1 - grip) - nz * bounce * 0.2
  }

  /** Place and thickness of a point, or of the middle of a span, in M. */
  private probe(i: number) {
    const { p } = this
    if (i < COUNT) { for (let k = 0; k < 3; k++) M[k] = p[i * 3 + k]; M[3] = THICK[i] * 0.9; return }
    const [a, b, thick] = SPANS[i - COUNT]
    for (let k = 0; k < 3; k++) M[k] = (p[a * 3 + k] + p[b * 3 + k]) / 2
    M[3] = thick
  }

  /** Follows a point from its last free place and slides it along whatever stands in between, so nothing ever ends up inside a wall. */
  private keepOut(i: number, world: World, rest: number) {
    const { free } = this, j = i * 3
    this.probe(i)
    const x = M[0], y = M[1], z = M[2], half = M[3]
    let nx = 0, ny = 0, nz = 0, met = false
    for (let turn = 0; turn < 3; turn++) {
      if (!world.walls(free[j], free[j + 1], free[j + 2], M[0], M[1], M[2], half, hit)) break
      if (hit.inside) {
        // Something moved over it, such as a gate. It goes on from the point that it hangs on.
        if (turn || i >= COUNT) return
        const o = PARENT[i] * 3
        for (let k = 0; k < 3; k++) free[j + k] = free[o + k]
        continue
      }
      met = true; nx = hit.nx; ny = hit.ny; nz = hit.nz
      // In a corner the third wall holds it where it is.
      const over = turn < 2 ? (M[0] - free[j]) * (1 - hit.t) * nx + (M[1] - free[j + 1]) * (1 - hit.t) * ny + (M[2] - free[j + 2]) * (1 - hit.t) * nz : 0
      if (turn < 2) { M[0] -= nx * over; M[1] -= ny * over; M[2] -= nz * over }
      else for (let k = 0; k < 3; k++) M[k] = free[j + k] + (M[k] - free[j + k]) * hit.t
    }
    for (let k = 0; k < 3; k++) free[j + k] = M[k]
    if (!met) return
    // What was inside a wall at the moment of death comes out within a tenth of a second and not at once.
    let mx = M[0] - x, my = M[1] - y, mz = M[2] - z
    const far = Math.hypot(mx, my, mz), most = this.time < 0.15 ? 0.04 : 0.5
    if (far > most) { const k = most / far; mx *= k; my *= k; mz *= k }
    if (i < COUNT) this.push(i, nx, ny, nz, mx, my, mz, rest)
    else { const [a, b] = SPANS[i - COUNT]; this.push(a, nx, ny, nz, mx, my, mz, rest); this.push(b, nx, ny, nz, mx, my, mz, rest) }
  }

  /** Keeps elbows and knees from folding the wrong way. */
  private bend(joint: number, top: number, end: number, line: number, sign: number) {
    const { p } = this
    for (let s = 0; s < 2; s++) {
      const a = (top + s) * 3, b = (joint + s) * 3, c = (end + s) * 3, l = line * 3
      // Right along the hips or shoulders, and ahead of the trunk.
      const rx = p[l] - p[l + 3], ry = p[l + 1] - p[l + 4], rz = p[l + 2] - p[l + 5]
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[b], vy = p[c + 1] - p[b + 1], vz = p[c + 2] - p[b + 2]
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, side = (nx * rx + ny * ry + nz * rz) * sign / (Math.hypot(nx, ny, nz) * Math.hypot(rx, ry, rz) || 1)
      if (side >= -0.1) continue
      // Push the joint across the line between its ends, by a share of its distance to it. An arm that turns on its own axis comes back gently.
      const mx = (p[a] + p[c]) / 2 - p[b], my = (p[a + 1] + p[c + 1]) / 2 - p[b + 1], mz = (p[a + 2] + p[c + 2]) / 2 - p[b + 2], k = 0.22 * smooth(0.1, 0.6, -side)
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
    const a = this.anatomy, { bones } = a, { p } = this, s_ = Math.sin(r.yaw), c = Math.cos(r.yaw)
    for (let i = 0; i < COUNT; i++) {
      const x = p[i * 3] - r.x, z = p[i * 3 + 2] - r.z
      l[i * 3] = x * c - z * s_; l[i * 3 + 1] = p[i * 3 + 1] - r.y; l[i * 3 + 2] = x * s_ + z * c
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
      const fingers = () => {
        for (const b of a.fingers[s]) {
          const o = bones.parent[b]
          link(b)
          mulInv(q, 0, this.start, o * 4, this.start, b * 4); mix4(q, 0, q, 0, bones.turn, b * 4, 0.45 * smooth(0, 0.4, this.time)); mul(turn, b * 4, turn, o * 4, q, 0)
        }
      }
      fingers()
      // The hand gives way to what its fingers touch, on the floor and at a wall. Between the two it lies along the edge.
      B[0] = B[1] = B[2] = 0
      for (let k = 0; k < 4 && this.yields(at, turn, s, r, s_, c); k++) fingers()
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

  /** Turns a hand around its wrist until its fingers lie along what they met. Returns whether they met anything. */
  private yields(at: Float64Array, turn: Float64Array, side: number, r: { x: number; y: number; z: number }, s: number, c: number) {
    const { world, free } = this, hand = this.anatomy.hand[side], h = hand * 3, w = (WRIST + side) * 3
    if (!world) return false
    let most = 0.004, nx = 0, ny = 0, nz = 0, x = 0, y = 0, z = 0, mx = 0, my = 0, mz = 0
    for (const b of this.anatomy.fingers[side]) {
      const dx = at[b * 3] - at[h], dy = at[b * 3 + 1] - at[h + 1], dz = at[b * 3 + 2] - at[h + 2], far = Math.hypot(dx, dy, dz)
      if (far < 0.08) continue
      mx += dx; my += dy; mz += dz
      // From the free place in the palm to a little beyond the joint.
      const k = 1 + 0.025 / far, px = at[h] + dx * k, py = at[h + 1] + dy * k, pz = at[h + 2] + dz * k
      const ex = r.x + px * c + pz * s, ey = r.y + py, ez = r.z - px * s + pz * c
      if (!world.walls(free[w], free[w + 1], free[w + 2], ex, ey, ez, 0.012, hit) || hit.inside) continue
      const over = -((ex - free[w]) * hit.nx + (ey - free[w + 1]) * hit.ny + (ez - free[w + 2]) * hit.nz) * (1 - hit.t)
      if (over > most) { most = over; nx = hit.nx * c - hit.nz * s; ny = hit.ny; nz = hit.nx * s + hit.nz * c; x = dx * k; y = dy * k; z = dz * k }
    }
    if (most <= 0.004) return false
    // The turn takes the farthest finger from its place to the nearest one that is free, at the same distance from the wrist.
    let ex = ny * B[2] - nz * B[1], ey = nz * B[0] - nx * B[2], ez = nx * B[1] - ny * B[0]
    const edge = Math.hypot(ex, ey, ez), sx = nx + B[0], sy = ny + B[1], sz = nz + B[2]
    B[0] = nx; B[1] = ny; B[2] = nz
    if (edge > 0.4) {
      // It met something else before. All fingers together turn along the edge between the two, and a little off it.
      const long = Math.hypot(mx, my, mz) || 1, way = (mx * ex + my * ey + mz * ez < 0 ? -1 : 1) / edge
      ex = ex * way + sx * 0.12; ey = ey * way + sy * 0.12; ez = ez * way + sz * 0.12
      const k = long / Math.hypot(ex, ey, ez)
      this.swing(turn, hand, mx, my, mz, ex * k, ey * k, ez * k)
      return true
    }
    const far = Math.hypot(x, y, z), low = x * nx + y * ny + z * nz, high = Math.min(0.96 * far, low + most), along = Math.sqrt(far * far - high * high), flat = Math.hypot(x - nx * low, y - ny * low, z - nz * low) || 1e-6, k = along / flat
    const tx = (x - nx * low) * k + nx * high, ty = (y - ny * low) * k + ny * high, tz = (z - nz * low) * k + nz * high
    this.swing(turn, hand, x, y, z, tx, ty, tz)
    return true
  }

  /** Turns a bone by the shortest turn from one direction to another of the same length. */
  private swing(turn: Float64Array, bone: number, x: number, y: number, z: number, tx: number, ty: number, tz: number) {
    let qx = y * tz - z * ty, qy = z * tx - x * tz, qz = x * ty - y * tx, qw = x * x + y * y + z * z + x * tx + y * ty + z * tz
    const n = 1 / (Math.hypot(qx, qy, qz, qw) || 1); qx *= n; qy *= n; qz *= n; qw *= n
    q[0] = qx; q[1] = qy; q[2] = qz; q[3] = qw
    copy4(v4, 0, turn, bone * 4)
    mul(turn, bone * 4, q, 0, v4, 0)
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

const l = new Float64Array(COUNT * 3), q = new Float64Array(4), v = new Float64Array(3), v4 = new Float64Array(4)
const floor = { y: 0, nx: 0, ny: 1, nz: 0 }, hit = { t: 1, nx: 0, ny: 0, nz: 0, inside: false }, M = new Float64Array(4)

const X = new Float64Array(3), Y = new Float64Array(3), Z = new Float64Array(3), N = new Float64Array(3), A = new Float64Array(3), B = new Float64Array(3)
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
