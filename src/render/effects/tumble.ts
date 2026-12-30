// A small rigid body for things of metal that fall, ring on the floor, tip over and lie still. No three.js, so it can be tested.
import { Blocks, createTrace } from '../../sim/solids.ts'
import type { Space } from '../../sim/space.ts'
import { move } from '../../sim/tuning.ts'

/** What a kind of body is made of. */
export interface Mould {
  /** Points of the body that can touch something, in metres from its middle, three numbers each. */
  points: Float32Array
  /** Half of its width, height and depth. They say how hard it is to turn. */
  half: readonly [number, number, number]
}

export interface Tumbler {
  mould: Mould
  size: number
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  /** Turn as a quaternion, and speed of the turn in radians per second around the axes of the world. */
  qx: number; qy: number; qz: number; qw: number
  wx: number; wy: number; wz: number
  /** Seconds it has been quiet on the ground. It sleeps after `REST`. */
  still: number
  asleep: boolean
}

/** Metal on concrete keeps half of its speed at the corner that hits. Slower than `SOFT` metres per second it does not come up again. */
const KEEP = 0.5, SOFT = 0.7, GRIP = 0.42
/** From `HARD` metres per second on the whole plate comes up with at least this part of its speed. */
const HOP = 0.34, HARD = 1.6
/** Radians per second it turns at most. */
const MOST = 24
const REST = 0.12, STEP = 1 / 120
/** Water holds a plate back, flat ways more than along its edge. That lets it slip sideways while it sinks. */
const FLAT = 9, EDGE = 3.6, SINK = 0.2
const under = createTrace(), ahead = createTrace(), around = createTrace()
interface Plane { on: boolean; nx: number; ny: number; nz: number; d: number }
/** A plane that the body may not pass: direction and distance from the origin. */
const plane = (): Plane => ({ on: false, nx: 0, ny: 1, nz: 0, d: 0 })
const floor = plane(), wall = plane(), side = plane()

export function tumbler(mould: Mould): Tumbler {
  return { mould, size: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, qx: 0, qy: 0, qz: 0, qw: 1, wx: 0, wy: 0, wz: 0, still: 0, asleep: false }
}

/** Metres from its middle to its corners. */
const wide = (b: Tumbler) => Math.hypot(b.mould.half[0], b.mould.half[1]) * b.size

/** Puts a body at a place, or as close to it as it gets from a free place without touching anything. So it never begins inside a wall. */
export function place(b: Tumbler, space: Space, from: { x: number; y: number; z: number }, x: number, y: number, z: number): void {
  const r = wide(b)
  space.sweep(ahead, from.x, from.y, from.z, x, y, z, r, r, r, Blocks.shots)
  b.x = from.x + (x - from.x) * ahead.t; b.y = from.y + (y - from.y) * ahead.t; b.z = from.z + (z - from.z) * ahead.t
}

/** Moves a body by `dt` seconds. It looks for the floor and for walls once, then takes steps short enough for a hard bounce. */
export function tumble(b: Tumbler, space: Space, dt: number): void {
  const reach = 0.12 * b.size
  look(space, floor, under, b.x, b.y + 0.06, b.z, 0, -(0.3 + reach + Math.max(0, -b.vy) * dt), 0)
  // The floor may have moved away.
  if (b.asleep) {
    if (floor.on && floor.nx * b.x + floor.ny * b.y + floor.nz * b.z - floor.d < 0.13 * b.size) return
    b.asleep = false; b.still = 0
  }
  const up = Math.max(0, b.vy), speed = Math.hypot(b.vx, up, b.vz)
  wall.on = false
  if (speed > 0.4) { const far = (reach + speed * dt) / speed; look(space, wall, ahead, b.x, b.y, b.z, b.vx * far, up * far, b.vz * far) }
  beside(space, b)
  const wet = space.water(b.x, b.y, b.z) > b.y
  for (let left = Math.min(dt, 0.1); left > 1e-6; left -= STEP) step(b, Math.min(left, STEP), wet)
}

function look(space: Space, plane: Plane, trace: typeof under, x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
  space.ray(trace, x, y, z, x + dx, y + dy, z + dz, Blocks.shots)
  plane.on = trace.t < 1 && !trace.inside
  if (!plane.on) return
  plane.nx = trace.nx; plane.ny = trace.ny; plane.nz = trace.nz
  plane.d = trace.nx * (x + dx * trace.t) + trace.ny * (y + dy * trace.t) + trace.nz * (z + dz * trace.t)
}

/**
 * The face of the solid that the body stands against, even if it moves along it, hardly moves or only turns.
 * Asks what a box around it touches. The box begins at its middle, so the floor below stays out of it.
 */
function beside(space: Space, b: Tumbler): void {
  const r = wide(b), y = b.y + r * 0.5
  side.on = false
  space.sweep(around, b.x, y, b.z, b.x, y, b.z, r, r * 0.45, r, Blocks.shots)
  const { solid, mover } = around
  if (!around.inside || !solid) return
  // Parts of the machine are turned and moved. Their solids are not.
  const pose = mover < 0 ? undefined : space.machine.poses[mover], c = pose ? Math.cos(pose.yaw) : 1, s = pose ? Math.sin(pose.yaw) : 0
  const x = b.x - (pose?.x ?? 0), h = b.y - (pose?.y ?? 0), z = b.z - (pose?.z ?? 0), lx = c * x - s * z, lz = s * x + c * z, { planes } = solid
  // The face that it is least behind of. From inside that is the shortest way out.
  let best = -Infinity
  for (let i = 0; i < solid.faces * 4; i += 4) {
    const nx = planes[i]!, ny = planes[i + 1]!, nz = planes[i + 2]!, far = nx * lx + ny * h + nz * lz - planes[i + 3]!
    if (far <= best) continue
    best = far
    side.nx = c * nx + s * nz; side.ny = ny; side.nz = c * nz - s * nx
  }
  side.on = true
  side.d = side.nx * b.x + side.ny * b.y + side.nz * b.z - best
}

function step(b: Tumbler, dt: number, wet: boolean): void {
  const drag = Math.exp(-(wet ? EDGE : 0.12) * dt), turning = Math.exp(-(wet ? 3 : 0.25) * dt)
  b.vy -= move.gravity * (wet ? SINK : 1) * dt
  b.vx *= drag; b.vy *= drag; b.vz *= drag
  if (wet) {
    const fx = 2 * (b.qx * b.qz + b.qy * b.qw), fy = 2 * (b.qy * b.qz - b.qx * b.qw), fz = 1 - 2 * (b.qx * b.qx + b.qy * b.qy)
    const less = (b.vx * fx + b.vy * fy + b.vz * fz) * (1 - Math.exp((EDGE - FLAT) * dt))
    b.vx -= fx * less; b.vy -= fy * less; b.vz -= fz * less
  }
  b.wx *= turning; b.wy *= turning; b.wz *= turning
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt
  const { qx, qy, qz, qw, wx, wy, wz } = b, h = dt / 2
  b.qx = qx + (wx * qw + wy * qz - wz * qy) * h
  b.qy = qy + (wy * qw + wz * qx - wx * qz) * h
  b.qz = qz + (wz * qw + wx * qy - wy * qx) * h
  b.qw = qw - (wx * qx + wy * qy + wz * qz) * h
  const n = 1 / Math.hypot(b.qx, b.qy, b.qz, b.qw)
  b.qx *= n; b.qy *= n; b.qz *= n; b.qw *= n
  const touched = floor.on && meet(b, floor)
  if (wall.on) meet(b, wall)
  if (side.on) meet(b, side)
  const spin = Math.hypot(b.wx, b.wy, b.wz)
  // A blow on a corner would make it whirl like a leaf.
  if (spin > MOST) { const k = MOST / spin; b.wx *= k; b.wy *= k; b.wz *= k }
  // Rattling dies out soon.
  const calm = touched ? Math.exp(-5 * dt) : 1
  b.wx *= calm; b.wy *= calm; b.wz *= calm
  const slow = floor.on && b.vx * b.vx + b.vy * b.vy + b.vz * b.vz < 0.06 && b.wx * b.wx + b.wy * b.wy + b.wz * b.wz < 5
  b.still = slow ? b.still + dt : 0
  if (b.still > REST) { b.asleep = true; b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0 }
}

/**
 * Changes the spin a little, so that the front looks up again when the body lands after `after` seconds.
 * The back of a plate is dark, and a floor full of backs would not tell who fell there.
 */
export function turnUp(b: Tumbler, after: number): void {
  const flat = Math.hypot(b.wx, b.wz)
  if (after < 0.05 || flat < 1e-3) return
  const { qx, qy, qz, qw } = b, ax = b.wx / flat, az = b.wz / flat
  const fx = 2 * (qx * qz + qy * qw), fy = 2 * (qy * qz - qx * qw), fz = 1 - 2 * (qx * qx + qy * qy)
  const angle = Math.atan2(az * fx - ax * fz, fy), round = 2 * Math.PI
  // The whole turns that come closest to the spin it has.
  let spin = (angle + Math.round((flat * after - angle) / round) * round) / after
  if (Math.abs(spin) > MOST) spin = (angle + (spin > 0 ? 0 : round)) / after
  b.wx = ax * spin; b.wz = az * spin
  b.wy *= 0.4
}

/** Every point that went through the plane gets the push that a hard contact with friction gives. The mass is one. */
function meet(b: Tumbler, { nx, ny, nz, d }: Plane): boolean {
  const { points, half } = b.mould, { qx, qy, qz, qw, size } = b
  const a = half[0] * size, c = half[1] * size, e = half[2] * size
  // How easily it turns around its own axes. The body counts as a box, rounder than it is so that thin ones stay calm.
  const ix = 3 / (c * c + e * e + 2e-3), iy = 3 / (a * a + e * e + 2e-3), iz = 3 / (a * a + c * c + 2e-3)
  const before = b.vx * nx + b.vy * ny + b.vz * nz
  let deepest = 0
  for (let i = 0; i < points.length; i += 3) {
    const px = points[i]! * size, py = points[i + 1]! * size, pz = points[i + 2]! * size
    const tx = 2 * (qy * pz - qz * py), ty = 2 * (qz * px - qx * pz), tz = 2 * (qx * py - qy * px)
    const rx = px + qw * tx + qy * tz - qz * ty, ry = py + qw * ty + qz * tx - qx * tz, rz = pz + qw * tz + qx * ty - qy * tx
    const depth = d - (nx * (b.x + rx) + ny * (b.y + ry) + nz * (b.z + rz))
    if (depth <= 0) continue
    if (depth > deepest) deepest = depth
    const ux = b.vx + b.wy * rz - b.wz * ry, uy = b.vy + b.wz * rx - b.wx * rz, uz = b.vz + b.wx * ry - b.wy * rx
    const into = ux * nx + uy * ny + uz * nz
    if (into >= 0) continue
    /** How far a push along `k` at this point moves the point. */
    const gives = (kx: number, ky: number, kz: number) => {
      const lx = ry * kz - rz * ky, ly = rz * kx - rx * kz, lz = rx * ky - ry * kx, [ax, ay, az] = eased(lx, ly, lz)
      return 1 + kx * (ay * rz - az * ry) + ky * (az * rx - ax * rz) + kz * (ax * ry - ay * rx)
    }
    /** Speed of the turn after a twist: into the axes of the body, divided there, and back. */
    const eased = (x: number, y: number, z: number): [number, number, number] => {
      let sx = 2 * (y * qz - z * qy), sy = 2 * (z * qx - x * qz), sz = 2 * (x * qy - y * qx)
      const ox = (x + qw * sx - qy * sz + qz * sy) * ix, oy = (y + qw * sy - qz * sx + qx * sz) * iy, oz = (z + qw * sz - qx * sy + qy * sx) * iz
      sx = 2 * (qy * oz - qz * oy); sy = 2 * (qz * ox - qx * oz); sz = 2 * (qx * oy - qy * ox)
      return [ox + qw * sx + qy * sz - qz * sy, oy + qw * sy + qz * sx - qx * sz, oz + qw * sz + qx * sy - qy * sx]
    }
    const push = -(1 + (into < -SOFT ? KEEP : 0)) * into / gives(nx, ny, nz)
    const sx = ux - into * nx, sy = uy - into * ny, sz = uz - into * nz, slip = Math.hypot(sx, sy, sz)
    let jx = nx * push, jy = ny * push, jz = nz * push
    if (slip > 1e-4) {
      const kx = sx / slip, ky = sy / slip, kz = sz / slip, rub = Math.min(GRIP * push, slip / gives(kx, ky, kz))
      jx -= kx * rub; jy -= ky * rub; jz -= kz * rub
    }
    b.vx += jx; b.vy += jy; b.vz += jz
    const [dx, dy, dz] = eased(ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx)
    b.wx += dx; b.wy += dy; b.wz += dz
  }
  // A plate that lands flat touches everywhere at once, which would swallow the whole blow. Metal always comes up again.
  const lift = -before * HOP - (b.vx * nx + b.vy * ny + b.vz * nz)
  if (deepest > 0 && before < -HARD) {
    if (lift > 0) { b.vx += nx * lift; b.vy += ny * lift; b.vz += nz * lift }
    if (ny > 0.7) turnUp(b, 2 * b.vy / move.gravity)
  }
  b.x += nx * deepest; b.y += ny * deepest; b.z += nz * deepest
  return deepest > 0
}

/** Turns a body so that its front looks along a direction and its top points up, or down with `up` -1. */
export function face(b: Tumbler, x: number, y: number, z: number, up = 1): void {
  const s = Math.hypot(x, y, z) || 1, fx = x / s, fy = y / s, fz = z / s, flat = Math.hypot(fx, fz) || 1
  // Right, up and front as the columns of a matrix.
  const rx = fz / flat * up, rz = -fx / flat * up, ux = fy * rz, uy = fz * rx - fx * rz, uz = -fy * rx
  const trace = rx + uy + fz
  let qx: number, qy: number, qz: number, qw: number
  if (trace > 0) { const k = Math.sqrt(trace + 1) * 2; qw = k / 4; qx = (uz - fy) / k; qy = (fx - rz) / k; qz = -ux / k }
  else if (rx > uy && rx > fz) { const k = Math.sqrt(1 + rx - uy - fz) * 2; qw = (uz - fy) / k; qx = k / 4; qy = ux / k; qz = (fx + rz) / k }
  else if (uy > fz) { const k = Math.sqrt(1 + uy - rx - fz) * 2; qw = (fx - rz) / k; qx = ux / k; qy = k / 4; qz = (fy + uz) / k }
  else { const k = Math.sqrt(1 + fz - rx - uy) * 2; qw = -ux / k; qx = (fx + rz) / k; qy = (fy + uz) / k; qz = k / 4 }
  b.qx = qx; b.qy = qy; b.qz = qz; b.qw = qw
}
