import { RADIUS, STEP, type ArenaMap, type Body, type Box, type Input, type Vec } from '../types.ts'

// All solids rise from one continuous floor. A pair of jumps reaches either
// gallery from the end lanes, or from the exposed shortcut across midfield.
function block(kind: Box['kind'], x: number, z: number, w: number, d: number, h: number): Box {
  return { kind, x, y: h / 2, z, w, h, d }
}

export const map: ArenaMap = {
  boxes: [
    { kind: 'floor', x: 0, y: -.5, z: 0, w: 36, h: 1, d: 44 },
    block('platform', 0, 0, 5, 5, .8),
  ],
  spawns: [],
  pads: [
    { kind: 'rocket', x: 1.25, y: .8, z: 0 },
    { kind: 'rail', x: -12, y: 2.8, z: 0 },
    { kind: 'dash', x: 12, y: 2.8, z: 0 },
  ],
}

for (const side of [1, -1]) {
  map.boxes.push(
    block('wall', 18.5 * side, 0, 1, 44, 8),
    block('wall', 0, 22.5 * side, 38, 1, 8),
    block('platform', 12 * side, 0, 5.5, 8, 2.8),
    block('platform', 6.2 * side, 0, 3.4, 3.6, 1.4),
    block('cover', 0, 15.5 * side, 5, 2, 4.8),
  )
  for (const end of [1, -1]) {
    map.boxes.push(
      block('platform', 12 * side, 5.5 * end, 4, 3, 1.4),
      block('cover', 4.75 * side, 7.8 * end, 3.4, 3.6, 5.2),
      block('cover', 11.5 * side, 12.5 * end, 4, 2, 5.2),
    )
  }
  map.pads.push({ kind: 'dash', x: -7, y: 0, z: 13 * side })
}

// Even and odd indices start at opposite ends. Each pair looks down a lane.
for (const [x, z] of [[0, 12], [16, 15], [-16, 15], [-7.8, 19]]) {
  for (const end of [1, -1]) {
    map.spawns.push({ x, y: 0, z: z * end, yaw: end === 1 ? 0 : Math.PI })
  }
}

const solids = map.boxes.map(b => ({
  min: { x: b.x - b.w / 2, y: b.y - b.h / 2, z: b.z - b.d / 2 },
  max: { x: b.x + b.w / 2, y: b.y + b.h / 2, z: b.z + b.d / 2 },
  perimeter: b.kind === 'wall',
}))
const axes = ['x', 'y', 'z'] as const

// Intersect the three slab intervals. A ray inside starts at zero, but a
// ray leaving a surface is clear, so a wall hit can emit splash damage.
export function wallDistance(origin: Vec, direction: Vec, max: number): number {
  for (const b of solids) {
    let enter = 0, exit = max
    for (const axis of axes) {
      const lo = b.min[axis], hi = b.max[axis]
      const d = direction[axis], p = origin[axis]
      if (d === 0) {
        if (p < lo || p > hi) { exit = 0; break }
      } else {
        const a = (lo - p) / d, c = (hi - p) / d
        enter = Math.max(enter, Math.min(a, c))
        exit = Math.min(exit, Math.max(a, c))
        if (exit <= enter) break
      }
    }
    if (enter < exit) max = enter
  }
  return max
}

const SPEED = 8.5, GRAVITY = 28, JUMP = 10.2
const DASH_SPEED = 25, DASH_DURATION = .2

// Rocket jumps can clear the visible rim. Keep players between its inner faces.
const obstacles = solids.map(b => ({
  left: b.min.x - RADIUS, right: b.max.x + RADIUS,
  near: b.min.z - RADIUS, far: b.max.z + RADIUS,
  top: b.perimeter ? Infinity : b.max.y,
}))

// Sweep a square footprint against expanded faces one axis at a time,
// preserving velocity along the wall even during a dash.
function travel(p: Body, dt: number) {
  const targetX = p.x + p.vx * dt, targetZ = p.z + p.vz * dt
  let x = targetX, z = targetZ
  for (const b of obstacles) {
    if (p.y >= b.top || p.z <= b.near || p.z >= b.far) continue
    if (p.x <= b.left) x = Math.min(x, b.left)
    if (p.x >= b.right) x = Math.max(x, b.right)
  }
  if (x !== targetX) p.vx = 0
  p.x = x

  for (const b of obstacles) {
    if (p.y >= b.top || x <= b.left || x >= b.right) continue
    if (p.z <= b.near) z = Math.min(z, b.near)
    if (p.z >= b.far) z = Math.max(z, b.far)
  }
  if (z !== targetZ) p.vz = 0
  p.z = z

  let floor = -Infinity
  for (const b of obstacles) {
    if (x > b.left && x < b.right && z > b.near && z < b.far) floor = Math.max(floor, b.top)
  }
  p.y += (p.vy - GRAVITY * dt / 2) * dt
  p.vy -= GRAVITY * dt
  p.grounded = p.y <= floor
  if (p.grounded) {
    p.y = floor
    p.vy = 0
  }
}

export function move(p: Body, input: Input, dt: number): void {
  p.yaw = input.yaw
  p.pitch = Math.max(-1.5, Math.min(1.5, input.pitch))
  const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw)
  const length = Math.hypot(input.right, input.forward)
  const x = (input.right * cos - input.forward * sin) / Math.max(1, length)
  const z = (-input.right * sin - input.forward * cos) / Math.max(1, length)

  if (input.dash && p.dash && p.dashTime <= 0) {
    p.dash = false
    p.dashTime = DASH_DURATION
    p.vx = (length ? x : -sin) * DASH_SPEED
    p.vz = (length ? z : -cos) * DASH_SPEED
  }
  while (dt > 1e-9) {
    const step = Math.min(dt, STEP, p.dashTime > 0 ? p.dashTime : STEP)
    if (p.dashTime <= 0 && (p.grounded || length)) {
      const dx = x * SPEED - p.vx, dz = z * SPEED - p.vz
      const steer = Math.min(1, (p.grounded ? 76 : 24) * step / Math.hypot(dx, dz))
      p.vx += dx * steer
      p.vz += dz * steer
    }
    if (input.jump && p.grounded) p.vy = JUMP
    travel(p, step)
    if (p.dashTime > 0) {
      p.dashTime -= step
      if (p.dashTime < 1e-9) {
        p.dashTime = 0
        p.vx *= SPEED / DASH_SPEED
        p.vz *= SPEED / DASH_SPEED
      }
    }
    dt -= step
  }
}
