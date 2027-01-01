import { Blocks, createTrace } from './solids.ts'
import type { Space } from './space.ts'
import { ANGLE, aim, cos, sin, snap } from './math.ts'
import { DT, body, kick, move, slide, swim, tools } from './tuning.ts'
import { Button, Tool, type Command, type Emit, type Runner } from './types.ts'

// One step of one runner through the level. The authority and the prediction both call this.

const trace = createTrace()
const ground = createTrace()
const look = { x: 0, y: 0, z: 0 }
const wish = { x: 0, z: 0, speed: 0 }

const height = (r: Runner) => r.low ? body.low : body.tall
export const eyeHeight = (r: Runner) => r.eye

/** Sweep the runner's box by a distance from where it stands. */
function sweep(space: Space, r: Runner, dx: number, dy: number, dz: number) {
  const h = height(r) / 2
  return space.sweep(trace, r.x, r.y + h, r.z, r.x + dx, r.y + h + dy, r.z + dz, body.half, h, body.half, Blocks.runners)
}

export function fits(space: Space, r: Runner, x: number, y: number, z: number, tall: boolean): boolean {
  const h = (tall ? body.tall : body.low) / 2
  return !space.sweep(trace, x, y + h, z, x, y + h, z, body.half, h, body.half, Blocks.runners).inside
}

export function moveRunner(r: Runner, cmd: Command, space: Space, emit: Emit): void {
  const pressed = cmd.buttons & ~r.held
  const wasGrounded = r.grounded
  const wasWater = r.water
  r.yaw = cmd.yaw
  r.pitch = cmd.pitch
  if (r.ride >= 0) ride(r, space)

  posture(r, cmd, space)
  wet(r, space)
  direction(cmd)
  findGround(r, space, wasGrounded)
  if (r.grounded && !wasGrounded) { r.kicks = 0; land(r, r.vx, r.vy, r.vz, emit) }
  r.airborne = r.grounded ? 0 : Math.min(r.airborne + 1, 60000)
  if (r.slideRest > 0) r.slideRest--
  if (r.loose > 0) r.loose--

  const wantsJump = (cmd.buttons & Button.jump) !== 0, waiting = r.hop > 0
  if (waiting) r.hop--
  if (r.water >= 2) r.hop = 0
  else if (r.grounded) { if (wantsJump || waiting) jump(r, emit) }
  else if (pressed & Button.jump) {
    if (!r.jumped && r.airborne <= move.coyote) jump(r, emit)
    else if (!wallKick(r, space, emit)) r.hop = move.buffer
  }

  if (r.tether) reel(r, space, cmd, emit)
  if (r.water >= 2) swimming(r, cmd, wantsJump)
  else if (r.grounded) onFoot(r, cmd, emit)
  else inAir(r, cmd)

  const before = r.y, { vx, vy, vz } = r
  travel(r, space, emit)
  // Most falls end in the middle of a step. The next one finds the runner standing, without the speed.
  if (!r.grounded && r.vy > vy + 0.1 && under(r, space)) land(r, vx, vy, vz, emit)
  if (r.grounded || wasGrounded) stick(r, space, before, emit)

  wet(r, space)
  if (wasWater < 2 && r.water >= 2 && r.vy < -3) emit(r, { type: 'splash' })
  if (r.grounded) r.jumped = false
  r.held = cmd.buttons
  settle(r)
}

export function settle(r: Runner): void {
  r.x = snap(r.x); r.y = snap(r.y); r.z = snap(r.z)
  r.vx = snap(r.vx); r.vy = snap(r.vy); r.vz = snap(r.vz)
}

function ride(r: Runner, space: Space) {
  space.carry(r.ride, r)
}

/** Low while sliding or crouching. Standing up needs room. */
function posture(r: Runner, cmd: Command, space: Space) {
  if (cmd.buttons & Button.slide) r.low = true
  else if (r.low && fits(space, r, r.x, r.y, r.z, true)) r.low = false
  if (!r.low) r.sliding = false
  const target = r.low ? body.eyeLow : body.eye, left = target - r.eye
  r.eye = Math.abs(left) < 0.006 ? target : snap(r.eye + left * 0.16)
}

function wet(r: Runner, space: Space) {
  const surface = space.water(r.x, r.y, r.z)
  const depth = surface - r.y
  r.water = depth <= 0.05 ? 0 : depth < height(r) * 0.55 ? 1 : depth < (r.low ? body.eyeLow : body.eye) + 0.05 ? 2 : 3
}

function direction(cmd: Command) {
  const yaw = cmd.yaw * ANGLE, s = sin(yaw), c = cos(yaw)
  let x = -s * cmd.forward + c * cmd.right
  let z = -c * cmd.forward - s * cmd.right
  const size = Math.sqrt(x * x + z * z)
  if (size > 1) { x /= size; z /= size }
  wish.x = x; wish.z = z; wish.speed = Math.min(1, size)
}

function under(r: Runner, space: Space): boolean {
  const h = height(r) / 2
  space.sweep(ground, r.x, r.y + h, r.z, r.x, r.y + h - 0.03, r.z, body.half, h, body.half, Blocks.runners)
  return ground.t < 1 && ground.ny >= move.floor
}

/** Tells how hard the floor in `ground` was hit. Less than a small step is no landing. */
function land(r: Runner, vx: number, vy: number, vz: number, emit: Emit) {
  const speed = -(vx * ground.nx + vy * ground.ny + vz * ground.nz)
  if (speed > 0.6 && r.water < 2) emit(r, { type: 'land', speed: snap(speed), surface: ground.solid?.surface ?? null })
}

function findGround(r: Runner, space: Space, wasGrounded: boolean) {
  // A tether that lifts has the last word.
  if (r.tether && r.jumped && r.vy > 0) { r.grounded = false; r.ride = -1; return }
  const floor = under(r, space)
  const away = r.vx * ground.nx + r.vy * ground.ny + r.vz * ground.nz
  r.grounded = floor && away < (wasGrounded ? move.launch : 0.6)
  r.ride = r.grounded ? ground.mover : -1
}

function jump(r: Runner, emit: Emit) {
  r.vy = Math.max(0, r.vy) * (r.grounded && ground.ny < 0.999 ? 1 : 0) + move.jump
  r.grounded = false
  r.ride = -1
  r.jumped = true
  r.hop = 0
  r.sliding = false
  r.airborne = move.coyote + 1
  emit(r, { type: 'jump' })
}

const compass = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]]

function wallKick(r: Runner, space: Space, emit: Emit): boolean {
  if (r.kicks >= kick.up.length) return false
  let best = 1, nx = 0, nz = 0
  for (const [dx, dz] of compass) {
    const hit = sweep(space, r, dx * kick.reach, 0, dz * kick.reach)
    if (hit.t >= best || hit.inside || Math.abs(hit.ny) > 0.3) continue
    const size = Math.sqrt(hit.nx * hit.nx + hit.nz * hit.nz)
    const x = hit.nx / size, z = hit.nz / size
    if (r.kicks > 0 && x * r.kickX + z * r.kickZ > kick.same) continue
    best = hit.t; nx = x; nz = z
  }
  if (best === 1) return false
  const into = Math.min(0, r.vx * nx + r.vz * nz)
  // Speed along the wall stays. The legs push off equally hard, however fast the wall was met.
  r.vx += nx * (kick.out - into)
  r.vz += nz * (kick.out - into)
  r.vy = Math.max(r.vy, kick.up[r.kicks])
  r.kicks++
  r.kickX = snap(nx); r.kickZ = snap(nz)
  r.tether = false
  emit(r, { type: 'kick', nx: r.kickX, nz: r.kickZ })
  return true
}

function onFoot(r: Runner, cmd: Command, emit: Emit) {
  const nx = ground.nx, ny = ground.ny, nz = ground.nz
  const planar = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
  const wants = (cmd.buttons & Button.slide) !== 0
  if (!r.sliding && wants && planar > slide.enter) {
    r.sliding = true
    if (r.slideRest === 0 && planar < slide.pushLimit) {
      const faster = Math.min(slide.pushLimit, planar + slide.push) / planar
      r.vx *= faster; r.vz *= faster
    }
    r.slideRest = slide.rest
    emit(r, { type: 'slide' })
  }
  if (r.sliding && planar < slide.leave) r.sliding = false

  // Keep the speed of the flat, follow the slope.
  const speed = Math.sqrt(r.vx * r.vx + r.vy * r.vy + r.vz * r.vz)
  const lift = r.vx * nx + r.vy * ny + r.vz * nz
  r.vx -= nx * lift; r.vy -= ny * lift; r.vz -= nz * lift
  const along = Math.sqrt(r.vx * r.vx + r.vy * r.vy + r.vz * r.vz)
  if (along > 0.01 && lift > -6) { const k = speed / along; r.vx *= k; r.vy *= k; r.vz *= k }

  if (r.sliding) {
    const drag = Math.max(0, 1 - slide.friction * (r.water ? 2.4 : 1) * DT)
    r.vx = r.vx * drag + nx * ny * move.gravity * DT
    r.vz = r.vz * drag + nz * ny * move.gravity * DT
    r.vy = r.vy * drag - (1 - ny * ny) * move.gravity * DT
    turnTowards(r, slide.steer)
    return
  }

  const now = Math.sqrt(r.vx * r.vx + r.vy * r.vy + r.vz * r.vz)
  if (r.loose) {
    // Still carried by a blast.
  } else if (now > 0.02) {
    const drop = Math.max(now, move.stop) * move.friction * DT
    const k = Math.max(0, now - drop) / now
    r.vx *= k; r.vy *= k; r.vz *= k
  } else r.vx = r.vy = r.vz = 0

  let top = (r.low ? slide.crawl : move.run) * wish.speed
  if (r.water) top *= 0.78
  // Wish along the floor, so climbing a ramp is as quick as crossing a room.
  const up = -(wish.x * nx + wish.z * nz) / ny
  const size = Math.sqrt(wish.x * wish.x + wish.z * wish.z + up * up) || 1
  accelerate(r, wish.x / size, up / size, wish.z / size, top, move.acceleration)
}

function accelerate(r: Runner, x: number, y: number, z: number, speed: number, rate: number) {
  const missing = speed - (r.vx * x + r.vy * y + r.vz * z)
  if (missing <= 0) return
  const gain = Math.min(missing, rate * speed * DT)
  r.vx += x * gain; r.vy += y * gain; r.vz += z * gain
}

/** Turns horizontal speed towards the wish without adding any. */
function turnTowards(r: Runner, rate: number) {
  if (!wish.speed) return
  const speed = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
  if (speed < 0.1) return
  const x = r.vx + wish.x * speed * rate * DT, z = r.vz + wish.z * speed * rate * DT
  const size = Math.sqrt(x * x + z * z)
  if (size < 0.01) return
  // Holding against the slide brakes instead.
  const facing = (r.vx * wish.x + r.vz * wish.z) / speed
  const keep = facing < -0.3 ? Math.max(0, 1 - 3 * DT) : 1
  r.vx = x / size * speed * keep; r.vz = z / size * speed * keep
}

function inAir(r: Runner, cmd: Command) {
  r.sliding = false
  const before = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
  if (wish.speed) {
    const size = Math.sqrt(wish.x * wish.x + wish.z * wish.z)
    const x = wish.x / size, z = wish.z / size
    const onlySide = cmd.right !== 0 && cmd.forward === 0
    const onlyAhead = cmd.right === 0 && cmd.forward !== 0
    if (onlySide) accelerate(r, x, 0, z, move.strafeWish, move.strafe)
    else accelerate(r, x, 0, z, move.run, r.vx * x + r.vz * z < 0 ? move.airStop : move.air)
    if (onlyAhead) {
      const speed = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
      if (speed > 0.1) {
        const facing = (r.vx * x + r.vz * z) / speed
        if (facing > 0) {
          const pull = move.bend * facing * facing * DT
          const nx = r.vx + x * pull, nz = r.vz + z * pull
          const k = speed / Math.sqrt(nx * nx + nz * nz)
          r.vx = nx * k; r.vz = nz * k
        }
      }
    }
    const after = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
    if (after > before && after > move.softLimit) {
      // Turning still works at high speed. It only stops adding more of it.
      const room = Math.max(0, Math.min(1, (move.hardLimit - before) / (move.hardLimit - move.softLimit)))
      const k = Math.max(before, move.softLimit) + (after - Math.max(before, move.softLimit)) * room
      r.vx *= k / after; r.vz *= k / after
    }
  }
  r.vy -= move.gravity * (r.tether ? tools.arc.alt.gravity : 1) * DT
  if (r.vy < -move.terminal) r.vy = -move.terminal
}

function swimming(r: Runner, cmd: Command, rise: boolean) {
  aim(cmd.yaw, cmd.pitch, look)
  const flat = Math.sqrt(look.x * look.x + look.z * look.z) || 1
  const side = { x: -look.z / flat, z: look.x / flat }
  let x = look.x * cmd.forward + side.x * cmd.right
  let y = look.y * cmd.forward
  let z = look.z * cmd.forward + side.z * cmd.right
  if (cmd.buttons & Button.slide) y -= 1
  const size = Math.sqrt(x * x + y * y + z * z)
  const speed = Math.sqrt(r.vx * r.vx + r.vy * r.vy + r.vz * r.vz)
  if (speed > 0.01) {
    const k = Math.max(0, 1 - (speed > swim.speed ? swim.skim : swim.friction) * DT)
    r.vx *= k; r.vy *= k; r.vz *= k
  }
  if (size > 0.01) accelerate(r, x / size, y / size, z / size, swim.speed * Math.min(1, size), swim.acceleration)
  if (rise) {
    // At the surface a stroke lifts the chest over an edge.
    if (r.water === 2) r.vy = Math.max(r.vy, swim.rise)
    else accelerate(r, 0, 1, 0, swim.speed, swim.acceleration * 1.6)
  }
  r.vy -= move.gravity * (1 - swim.buoyancy) * (r.water === 3 ? 0.2 : 1) * DT
  r.grounded = false
  r.ride = -1
}

/** The Arc holds on to a point and pulls. */
function reel(r: Runner, space: Space, cmd: Command, emit: Emit) {
  const dx = r.tetherX - r.x, dy = r.tetherY - (r.y + 1.1), dz = r.tetherZ - r.z
  const far = Math.sqrt(dx * dx + dy * dy + dz * dz)
  const spec = tools.arc.alt
  const holds = (cmd.buttons & Button.alt) !== 0 && r.tool === Tool.arc && r.ammo[Tool.arc] > 0 && far < spec.range * 1.25 &&
    space.sees(r.x, r.y + 1.1, r.z, r.x + dx * 0.96, r.y + 1.1 + dy * 0.96, r.z + dz * 0.96)
  if (!holds) {
    r.tether = false
    emit(r, { type: 'tether', on: false, x: r.tetherX, y: r.tetherY, z: r.tetherZ })
    return
  }
  if (far < 1.2) return
  const x = dx / far, y = dy / far, z = dz / far
  const along = r.vx * x + r.vy * y + r.vz * z
  const gain = Math.min(Math.max(0, spec.top - along), spec.pull * DT)
  r.vx += x * gain; r.vy += y * gain; r.vz += z * gain
  // Any pull that beats gravity lifts the feet.
  if (r.grounded && y * spec.pull > move.gravity * spec.gravity) { r.grounded = false; r.ride = -1; r.jumped = true }
}

/** Moves along the velocity and around what is in the way. Ledges within reach are taken. */
function travel(r: Runner, space: Space, emit: Emit) {
  const sx = r.x, sy = r.y, sz = r.z, svx = r.vx, svy = r.vy, svz = r.vz
  const blocked = glide(r, space)
  if (!blocked) return
  const reach = r.grounded ? move.step : wish.speed && svy < 2.4 && svy > -9 ? move.ledge : 0
  if (!reach) return
  const fx = r.x, fy = r.y, fz = r.z, fvx = r.vx, fvy = r.vy, fvz = r.vz

  // Try the same move from higher up, then set down.
  r.x = sx; r.y = sy; r.z = sz
  const up = sweep(space, r, 0, reach, 0)
  if (up.inside) { r.x = fx; r.y = fy; r.z = fz; return }
  const rise = up.t * reach
  r.y += rise
  r.vx = svx; r.vy = r.grounded ? 0 : Math.max(0, svy); r.vz = svz
  // Whoever already leans on the wall has no speed left, and still wants up.
  const missing = r.grounded ? 0 : 1.5 * wish.speed - (r.vx * wish.x + r.vz * wish.z)
  if (missing > 0) { r.vx += wish.x * missing; r.vz += wish.z * missing }
  glide(r, space)
  // On a slope that falls, the ground ahead is as much lower as this step goes down.
  const drop = rise + 0.02 + (r.grounded ? Math.max(0, -svy) * DT : 0)
  const down = sweep(space, r, 0, -drop, 0)
  const lands = down.t < 1 && !down.inside && down.ny >= move.floor
  r.y -= down.t * drop
  const gained = (r.x - sx) * (r.x - sx) + (r.z - sz) * (r.z - sz)
  const plain = (fx - sx) * (fx - sx) + (fz - sz) * (fz - sz)
  if (!lands || gained <= plain + 1e-9 || (!r.grounded && r.y < sy + 0.005)) {
    r.x = fx; r.y = fy; r.z = fz; r.vx = fvx; r.vy = fvy; r.vz = fvz
    return
  }
  r.vy = 0
  const climbed = snap(r.y - sy)
  if (climbed > 0.08) emit(r, { type: 'step', rise: climbed })
}

const planes: number[] = []

/** Slides along surfaces for one step. Returns whether anything steep was met. */
function glide(r: Runner, space: Space): boolean {
  let left = DT, steep = false
  planes.length = 0
  if (r.grounded) planes.push(ground.nx, ground.ny, ground.nz)
  const first = planes.length
  for (let bump = 0; bump < 5 && left > 0; bump++) {
    const dx = r.vx * left, dy = r.vy * left, dz = r.vz * left
    if (dx * dx + dy * dy + dz * dz < 1e-12) break
    const hit = sweep(space, r, dx, dy, dz)
    if (hit.inside && hit.t === 0) { free(r, space); return steep }
    r.x += dx * hit.t; r.y += dy * hit.t; r.z += dz * hit.t
    if (hit.t === 1) break
    left *= 1 - hit.t
    if (hit.ny < move.floor) steep = true
    if (planes.length - first >= 15) { r.vx = r.vy = r.vz = 0; break }
    planes.push(hit.nx, hit.ny, hit.nz)
    redirect(r)
  }
  return steep
}

const leaves = (x: number, y: number, z: number, i: number) => x * planes[i] + y * planes[i + 1] + z * planes[i + 2]

/** Finds a velocity that respects every surface touched during this step. */
function redirect(r: Runner): void {
  const free = (x: number, y: number, z: number) => {
    for (let i = 0; i < planes.length; i += 3) if (leaves(x, y, z, i) < -0.0001) return false
    return true
  }
  const { vx, vy, vz } = r
  if (free(vx, vy, vz)) return
  // Against one surface.
  for (let i = 0; i < planes.length; i += 3) {
    const into = leaves(vx, vy, vz, i)
    if (into >= 0) continue
    const x = vx - planes[i] * into, y = vy - planes[i + 1] * into, z = vz - planes[i + 2] * into
    if (free(x, y, z)) { r.vx = x; r.vy = y; r.vz = z; return }
  }
  // Along the crease of two.
  let best = 0, bx = 0, by = 0, bz = 0
  for (let i = 0; i < planes.length; i += 3) for (let j = i + 3; j < planes.length; j += 3) {
    const cx = planes[i + 1] * planes[j + 2] - planes[i + 2] * planes[j + 1]
    const cy = planes[i + 2] * planes[j] - planes[i] * planes[j + 2]
    const cz = planes[i] * planes[j + 1] - planes[i + 1] * planes[j]
    const size = cx * cx + cy * cy + cz * cz
    if (size < 1e-9) continue
    const along = (vx * cx + vy * cy + vz * cz) / size
    const x = cx * along, y = cy * along, z = cz * along
    const speed = x * x + y * y + z * z
    if (speed > best && free(x, y, z)) { best = speed; bx = x; by = y; bz = z }
  }
  r.vx = bx; r.vy = by; r.vz = bz
}

/** A part of the machine moved into the runner. Look for the nearest free place. */
export function free(r: Runner, space: Space): boolean {
  if (fits(space, r, r.x, r.y, r.z, !r.low)) return true
  for (const distance of [0.02, 0.06, 0.12, 0.24, 0.4]) {
    for (const [dx, dy, dz] of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0.7, 0, 0.7], [-0.7, 0, 0.7], [0.7, 0, -0.7], [-0.7, 0, -0.7], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7], [0, -1, 0]]) {
      const x = r.x + dx * distance, y = r.y + dy * distance, z = r.z + dz * distance
      if (fits(space, r, x, y, z, !r.low)) { r.x = x; r.y = y; r.z = z; return true }
    }
  }
  // A ceiling that comes down makes a runner duck before it crushes. `posture` lets them stand up as soon as there is room.
  if (r.low || !fits(space, r, r.x, r.y, r.z, false)) return false
  r.low = true
  return true
}

/** Keeps feet on stairs and gentle crests. A fast crest becomes a jump. */
function stick(r: Runner, space: Space, before: number, emit: Emit) {
  if (r.jumped || r.tether || r.water >= 2 || r.y > before + 0.2) return
  const h = height(r) / 2
  space.sweep(trace, r.x, r.y + h, r.z, r.x, r.y + h - move.step, r.z, body.half, h, body.half, Blocks.runners)
  if (trace.t === 1 || trace.inside || trace.ny < move.floor) return
  const away = r.vx * trace.nx + r.vy * trace.ny + r.vz * trace.nz
  if (away > move.launch) return
  const drop = trace.t * move.step
  r.y -= drop
  if (drop > 0.08) emit(r, { type: 'step', rise: -snap(drop) })
  r.vx -= trace.nx * away; r.vy -= trace.ny * away; r.vz -= trace.nz * away
}
