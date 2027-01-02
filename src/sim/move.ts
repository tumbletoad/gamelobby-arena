import { Blocks, createTrace } from './solids.ts'
import type { Space } from './space.ts'
import { ANGLE, aim, cos, sin, snap } from './math.ts'
import { DT, body, energy, kick, leap, move, rise, slide, stance, swim, tools } from './tuning.ts'
import { Button, Tool, type Command, type Emit, type Runner } from './types.ts'

// One step of one runner through the level. The authority and the prediction both call this.

const trace = createTrace()
const ground = createTrace()
const look = { x: 0, y: 0, z: 0 }
const wish = { x: 0, z: 0, speed: 0 }

/** Going down, the body makes itself small at once. Coming up, it needs the room that the eye has reached. */
const height = (r: Runner) => r.low ? body.low : r.eye + body.crown
export const eyeHeight = (r: Runner) => r.eye

/** Sweep the runner's box by a distance from where it stands. */
function sweep(space: Space, r: Runner, dx: number, dy: number, dz: number) {
  const h = height(r) / 2
  return space.sweep(trace, r.x, r.y + h, r.z, r.x + dx, r.y + h + dy, r.z + dz, body.half, h, body.half, Blocks.runners)
}

export function fits(space: Space, r: Runner, x: number, y: number, z: number, tall: boolean | number): boolean {
  const h = (tall === true ? body.tall : tall || body.low) / 2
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
  const landed = r.grounded && !wasGrounded
  if (landed) {
    r.kicks = 0
    land(r, r.vx, r.vy, r.vz, emit)
    if (r.jumped) touchDown(r)
  }
  r.airborne = r.grounded ? 0 : Math.min(r.airborne + 1, afloat)
  // Only time on the feet gives the legs the strength for the next push.
  if (r.slideRest > 0 && r.grounded && !r.low) r.slideRest--
  if (r.loose > 0) r.loose--
  if (r.landRest > 0) r.landRest--
  if (r.spent > 0) r.spent--
  else if (r.energy < energy.full) r.energy++

  // One press is one jump. A button that stays down would jump again from the very crate that it just reached.
  const wantsJump = (cmd.buttons & Button.jump) !== 0, presses = (pressed & Button.jump) !== 0
  // Just over an edge counts as the floor.
  const stands = r.grounded || !r.jumped && r.airborne <= move.coyote
  // A press is kept for a moment, until there is a floor and the last takeoff is long enough ago. A wall is asked only once.
  const early = r.spent - (energy.wait - energy.again)
  if (r.hop > 0) r.hop--
  if (r.water >= 2) r.hop = 0
  else if (presses) r.hop = move.buffer + 1
  if (r.hop && early <= 0) {
    if (stands) jump(r, emit)
    else if (presses || early === 0) wallKick(r, space, emit)
  }

  if (r.tether) reel(r, space, cmd, emit)
  const start = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
  if (r.water >= 2) swimming(r, cmd, wantsJump)
  else if (r.grounded) onFoot(r, cmd, space, emit, landed)
  else inAir(r, cmd)

  const before = r.y, { vx, vy, vz } = r
  const open = !travel(r, space, emit)
  // Leaning on a wall in the air gives no speed along it. A swimmer gets no faster over the ground than swimming by anything, also not by the fall after a leap.
  const swam = r.airborne === afloat
  if (swam || !open && !r.grounded) limit(r, Math.max(start, swam ? swim.speed : move.run))
  // Most falls end in the middle of a step. The next one finds the runner standing, without the speed.
  // A tether that lifts right after a landing can meet the same floor again. That is still one landing.
  if (!landed && !r.grounded && r.vy > vy + 0.1 && under(r, space)) land(r, vx, vy, vz, emit)
  if (r.grounded || wasGrounded) stick(r, space, before, emit, r.sliding && r.grounded && open ? Math.sqrt(vx * vx + vy * vy + vz * vz) : 0)

  duck(r, space)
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

/** How far the feet of somebody with the eye at this height are drawn up in the air. Who goes lower than that bends down. */
const drawn = (eye: number) => Math.min(stance.tuck, body.eye - eye)

/** Low while sliding or crouching. Standing up needs room. The eye, the body that others see and the one they hit follow evenly. */
function posture(r: Runner, cmd: Command, space: Space) {
  if (r.lowRest > 0) r.lowRest--
  const wants = (cmd.buttons & Button.slide) !== 0
  if (wants && !r.low && !r.lowRest) { r.low = true; r.lowRest = stance.rest }
  else if (!wants && r.low && room(r, space)) r.low = false
  // Whoever comes up on the way in under a low roof stays low.
  else if (!r.low && r.grounded && r.eye < body.eye && !room(r, space)) r.low = true
  if (!r.low) r.sliding = false
  if (!r.low && r.eye === body.eye) return
  // Low in the air with the legs all the way up. The eye stays there until the feet stand.
  if (r.low && !r.grounded && r.water < 2 && r.eye === body.eye - stance.tuck) return
  // In the air the feet come up to the body, and go down again where nothing is under them. Feet that touch the floor stay there.
  const flies = !r.grounded && r.water < 2 && !under(r, space)
  const target = !r.low ? body.eye : flies ? Math.min(r.eye, body.eye - stance.tuck) : body.eyeLow, left = target - r.eye
  if (!left) return
  // Starts and ends softly.
  const part = (r.eye - body.eyeLow) / (body.eye - body.eyeLow)
  const most = (r.low ? stance.down : stance.up) * (0.4 + 2.4 * part * (1 - part)) * DT
  const change = Math.abs(left) <= most ? left : left < 0 ? -most : most
  const eye = snap(r.eye + change)
  if (flies) {
    const pull = drawn(eye) - drawn(r.eye)
    r.y += pull * sweep(space, r, 0, pull, 0).t
  }
  // Something came over the head on the way up. Then it is low again, until there is room for all of it.
  if (r.low || fits(space, r, r.x, r.y, r.z, eye + body.crown)) r.eye = eye
  else r.low = true
}

/** Somebody low fits under things that their head has not come down to yet. There it is down at once, so nobody looks or shoots out of a ceiling. */
function duck(r: Runner, space: Space) {
  const over = r.eye - body.eyeLow
  if (r.low && over > 0) r.eye = Math.max(body.eyeLow, snap(r.eye - over * (1 - sweep(space, r, 0, over, 0).t)))
}

/** Whether somebody low can stand up here. In the air the legs may also go down. */
function room(r: Runner, space: Space): boolean {
  const missing = body.tall - height(r), down = r.grounded || r.water >= 2 ? 0 : drawn(r.eye)
  const over = sweep(space, r, 0, missing, 0)
  if (over.inside) return false
  const free = over.t * missing
  return free >= missing || down > 0 && free + sweep(space, r, 0, -down, 0).t * down >= missing
}

function wet(r: Runner, space: Space) {
  const surface = space.water(r.x, r.y, r.z)
  const depth = surface - r.y
  r.water = depth <= 0.05 ? 0 : depth < height(r) * 0.55 ? 1 : depth < r.eye + 0.05 ? 2 : 3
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
  if (speed <= 0.6 || r.water >= 2) return
  emit(r, { type: 'land', speed: snap(speed), surface: ground.solid?.surface ?? null })
  const extra = r.low ? -vy - move.jump : 0
  if (extra > 0) trade(r, extra * extra * slide.fall)
}

/** The landing of a jump. It costs a little of the speed above a run, and the next jump has a moment to save the rest. */
function touchDown(r: Runner) {
  r.landRest = move.rest
  const speed = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
  if (speed > move.run) { const k = (speed - (speed - move.run) * move.landing) / speed; r.vx *= k; r.vz *= k }
}

function findGround(r: Runner, space: Space, wasGrounded: boolean) {
  // A tether that lifts has the last word.
  if (r.tether && r.jumped && r.vy > 0) { r.grounded = false; r.ride = -1; return }
  const floor = under(r, space)
  const away = r.vx * ground.nx + r.vy * ground.ny + r.vz * ground.nz
  r.grounded = floor && away < (wasGrounded ? move.launch : 0.6)
  r.ride = r.grounded ? ground.mover : -1
}

/** Pays for a takeoff. Returns the part of its full height that it gets. */
function takeoff(r: Runner): number {
  const part = energy.least + (1 - energy.least) * r.energy / energy.full
  r.energy = Math.floor(r.energy / 2)
  r.spent = energy.wait
  r.hop = 0
  return part
}

function jump(r: Runner, emit: Emit) {
  r.vy = Math.max(0, r.vy) * (r.grounded && ground.ny < 0.999 ? 1 : 0) + rise((leap.height + drawn(r.eye)) * takeoff(r))
  // Whoever jumps can draw the legs up, however short ago they stood up.
  r.lowRest = 0
  r.grounded = false
  r.ride = -1
  r.jumped = true
  r.sliding = false
  r.airborne = move.coyote + 1
  emit(r, { type: 'jump' })
}

/** More or less speed over the ground in the same direction, by so many squared m/s. */
function trade(r: Runner, energy: number) {
  const now = r.vx * r.vx + r.vz * r.vz
  if (now < 0.01) return
  const k = Math.sqrt(Math.max(0, now + energy) / now)
  r.vx *= k; r.vz *= k
}

const compass = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]]

function wallKick(r: Runner, space: Space, emit: Emit): boolean {
  if (r.kicks >= kick.most) return false
  let best = 1, nx = 0, nz = 0
  // The wall has to be there for the upper half of the body. The side of a crate that the feet pass is none.
  const h = height(r) / 4, y = r.y + h * 3
  for (const [dx, dz] of compass) {
    const hit = space.sweep(trace, r.x, y, r.z, r.x + dx * kick.reach, y, r.z + dz * kick.reach, body.half, h, body.half, Blocks.runners)
    if (hit.t >= best || hit.inside || Math.abs(hit.ny) > 0.3) continue
    const size = Math.sqrt(hit.nx * hit.nx + hit.nz * hit.nz)
    const x = hit.nx / size, z = hit.nz / size
    if (r.kicks > 0 && x * r.kickX + z * r.kickZ > kick.same) continue
    best = hit.t; nx = x; nz = z
  }
  if (best === 1) return false
  // The legs push off equally hard, however fast the wall was met. They turn a run and add nothing to it, so what they push off takes from the speed along the wall. Out of the water it is a swim that they turn.
  const own = r.airborne === afloat ? swim.speed : move.run
  const out = Math.max(kick.out, r.vx * nx + r.vz * nz), most = Math.max(own * own, r.vx * r.vx + r.vz * r.vz)
  const side = r.vz * nx - r.vx * nz, along = Math.sqrt(Math.min(side * side, Math.max(0, most - out * out))) * (side < 0 ? -1 : 1)
  r.vx = nx * out - nz * along
  r.vz = nz * out + nx * along
  r.vy = Math.max(r.vy, rise(kick.height * takeoff(r)))
  r.kicks++
  r.kickX = snap(nx); r.kickZ = snap(nz)
  // Also after a step off an edge. What a kick saves costs the same at the landing as what a jump saves.
  r.jumped = true
  r.tether = false
  emit(r, { type: 'kick', nx: r.kickX, nz: r.kickZ })
  return true
}

/** Whoever runs at a wall at an angle goes along it, at full speed unless they face it. What can be stepped on is no wall. */
function alongWall(r: Runner, space: Space) {
  const h = (height(r) - move.step) / 2, y = r.y + move.step + h
  const { nx, nz, t } = space.sweep(trace, r.x, y, r.z, r.x + wish.x * 0.03, y, r.z + wish.z * 0.03, body.half, h, body.half, Blocks.runners)
  const size = Math.sqrt(nx * nx + nz * nz)
  if (t === 1 || trace.inside || trace.ny >= move.floor || size < 0.01) return
  const into = (wish.x * nx + wish.z * nz) / size
  if (into >= 0) return
  const x = wish.x - nx / size * into, z = wish.z - nz / size * into, along = Math.sqrt(x * x + z * z)
  if (along < 0.01) return
  wish.speed *= Math.min(1, 2.5 * along / Math.sqrt(wish.x * wish.x + wish.z * wish.z))
  wish.x = x / along; wish.z = z / along
}

function onFoot(r: Runner, cmd: Command, space: Space, emit: Emit, landed: boolean) {
  const nx = ground.nx, ny = ground.ny, nz = ground.nz
  const planar = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
  const wants = (cmd.buttons & Button.slide) !== 0
  if (!r.sliding && r.low && wants && planar > slide.enter) {
    r.sliding = true
    if (r.slideRest === 0 && planar < slide.pushLimit) {
      const faster = Math.min(slide.pushLimit, planar + slide.push) / planar
      r.vx *= faster; r.vz *= faster
    }
    if (r.slideRest === 0) r.slideRest = slide.rest
    emit(r, { type: 'slide' })
  }
  if (r.sliding && planar < slide.leave) r.sliding = false

  // Keep the speed of the flat, follow the slope. A fall gives a landing no speed but what its slope turns ahead.
  const flat = Math.sqrt(r.vx * r.vx + r.vz * r.vz), was = Math.sqrt(flat * flat + r.vy * r.vy)
  const lift = r.vx * nx + r.vy * ny + r.vz * nz
  r.vx -= nx * lift; r.vy -= ny * lift; r.vz -= nz * lift
  const along = Math.sqrt(r.vx * r.vx + r.vy * r.vy + r.vz * r.vz)
  const speed = landed ? Math.max(along, flat) : was
  if (along > 0.01 && lift > -6) { const k = speed / along; r.vx *= k; r.vy *= k; r.vz *= k }

  if (r.sliding) {
    // A slope of six degrees already counts as a whole one.
    const fall = Math.max(0, Math.min(1, 10 * (r.vx * nx + r.vz * nz) / (planar || 1)))
    const friction = slide.friction + (slide.frictionDown - slide.friction) * fall
    const drag = Math.max(0, 1 - friction * (r.water ? 2.4 : 1) * DT)
    r.vx = r.vx * drag + nx * ny * slide.gravity * DT
    r.vz = r.vz * drag + nz * ny * slide.gravity * DT
    r.vy = r.vy * drag - (1 - ny * ny) * slide.gravity * DT
    turnTowards(r, slide.steer)
    return
  }

  // Still carried by a blast, or about to jump again. Then nothing is braked.
  if (r.loose || r.hop) return
  if (wish.speed) alongWall(r, space)
  const top = (r.low ? slide.crawl : move.run) * wish.speed * (r.water ? 0.78 : 1)
  // Wish along the floor, so climbing a ramp is as quick as crossing a room.
  const up = -(wish.x * nx + wish.z * nz) / ny
  const size = Math.sqrt(wish.x * wish.x + wish.z * wish.z + up * up) || 1
  const x = wish.x / size, y = up / size, z = wish.z / size
  let ahead = r.vx * x + r.vy * y + r.vz * z
  let sx = r.vx - x * ahead, sy = r.vy - y * ahead, sz = r.vz - z * ahead
  // What goes the wrong way is braked. The rest grows to a run, and what is above it fades.
  const aside = Math.sqrt(sx * sx + sy * sy + sz * sz), keep = Math.max(0, aside - (top ? move.turn : move.stop) * DT) / (aside || 1)
  sx *= keep; sy *= keep; sz *= keep
  if (ahead < top) ahead = Math.min(top, ahead + (ahead < 0 ? move.turn : move.start + (move.startLate - move.start) * ahead / top) * DT)
  else if (!r.landRest) ahead = Math.max(top, ahead - (r.low ? move.stop : move.spare) * DT)
  r.vx = sx + x * ahead; r.vy = sy + y * ahead; r.vz = sz + z * ahead
}

/** Holds the speed over the ground down to so much. */
function limit(r: Runner, most: number) {
  const now = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
  if (now > most) { const k = most / now; r.vx *= k; r.vz *= k }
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
  const swam = r.airborne === afloat, soft = swam ? swim.speed : move.softLimit
  // A leap out of the water takes as much of a higher speed as the water itself, or leaping would save it.
  if (swam) limit(r, Math.max(swim.speed, Math.sqrt(r.vx * r.vx + r.vz * r.vz) * (1 - swim.skim * DT)))
  const { vx, vz } = r, before = Math.sqrt(vx * vx + vz * vz)
  if (wish.speed) {
    const size = Math.sqrt(wish.x * wish.x + wish.z * wish.z)
    const x = wish.x / size, z = wish.z / size
    const onlySide = cmd.right !== 0 && cmd.forward === 0
    const onlyAhead = cmd.right === 0 && cmd.forward !== 0
    if (onlySide) accelerate(r, x, 0, z, move.strafeWish, move.strafe)
    else {
      // These keys turn and start a flight. Only turning with a strafe key alone makes it faster than a run.
      accelerate(r, x, 0, z, move.run, r.vx * x + r.vz * z < 0 ? move.airStop : move.air)
      limit(r, Math.max(before, move.run))
    }
    if (onlyAhead) {
      const speed = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
      if (speed > 0.1) {
        const facing = (r.vx * x + r.vz * z) / speed
        if (facing > 0) {
          // Right after a takeoff the path turns less well.
          const pull = move.bend * (1 - (1 - move.fresh) * r.spent / energy.wait) * facing * facing * DT
          const nx = r.vx + x * pull, nz = r.vz + z * pull
          const k = speed / Math.sqrt(nx * nx + nz * nz)
          r.vx = nx * k; r.vz = nz * k
        }
      }
    }
    const after = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
    if (after > before && after > soft) {
      // Turning still works at high speed. It only stops adding more of it.
      const room = swam ? 0 : Math.max(0, Math.min(1, (move.hardLimit - before) / (move.hardLimit - soft)))
      const k = Math.max(before, soft) + (after - Math.max(before, soft)) * room
      r.vx *= k / after; r.vz *= k / after
    }
    // Nobody steers back to the wall that they just kicked off. That comes back softly.
    if (r.kicks && r.spent && (r.vx - vx) * r.kickX + (r.vz - vz) * r.kickZ < 0) {
      const part = 1 - r.spent / energy.wait
      r.vx = vx + (r.vx - vx) * part * part; r.vz = vz + (r.vz - vz) * part * part
    }
  }
  r.vy -= move.gravity * (r.tether ? tools.arc.alt.gravity : 1) * DT
  if (r.vy < -move.terminal) r.vy = -move.terminal
}

/** Steps in the air of whoever swam since the last floor. Leaping out of the water again and again is no quicker than swimming. */
export const afloat = 60000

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
  const before = r.vx * r.vx + r.vz * r.vz, most = Math.max(before + r.vy * r.vy, swim.speed * swim.speed)
  if (size > 0.01) accelerate(r, x / size, y / size, z / size, swim.speed * Math.min(1, size), swim.acceleration)
  // No stroke makes anybody faster than a swimmer, over the ground or up and down. What a floor, a wall, a turn or the way up takes from it would otherwise leave room for more, again and again.
  limit(r, Math.max(Math.sqrt(before), swim.speed))
  const room = Math.sqrt(Math.max(0, most - r.vx * r.vx - r.vz * r.vz))
  r.vy = Math.max(-room, Math.min(room, r.vy))
  // At the surface a stroke lifts the chest over an edge.
  if (rise) {
    if (r.water === 2) r.vy = Math.max(r.vy, swim.rise)
    else accelerate(r, 0, 1, 0, swim.speed, swim.acceleration * 1.6)
  }
  r.vy -= move.gravity * (1 - swim.buoyancy) * (r.water === 3 ? 0.2 : 1) * DT
  r.grounded = false
  r.ride = -1
  r.airborne = afloat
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

/** Moves along the velocity and around what is in the way. Ledges within reach are taken. Returns whether anything steep was met. */
function travel(r: Runner, space: Space, emit: Emit): boolean {
  const sx = r.x, sy = r.y, sz = r.z, svx = r.vx, svy = r.vy, svz = r.vz
  const blocked = glide(r, space)
  if (!blocked) return false
  const reach = r.grounded ? move.step : wish.speed && svy < 2.4 && svy > -9 ? move.ledge : 0
  if (!reach) return true
  const fx = r.x, fy = r.y, fz = r.z, fvx = r.vx, fvy = r.vy, fvz = r.vz

  // Try the same move from higher up, then set down.
  r.x = sx; r.y = sy; r.z = sz
  const up = sweep(space, r, 0, reach, 0)
  if (up.inside) { r.x = fx; r.y = fy; r.z = fz; return true }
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
    return true
  }
  r.vy = 0
  const climbed = snap(r.y - sy)
  if (r.sliding) trade(r, -2 * slide.gravity * climbed)
  if (climbed > 0.08) emit(r, { type: 'step', rise: climbed })
  return true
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
  const tall = height(r)
  if (fits(space, r, r.x, r.y, r.z, tall)) return true
  for (const distance of [0.02, 0.06, 0.12, 0.24, 0.4]) {
    for (const [dx, dy, dz] of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0.7, 0, 0.7], [-0.7, 0, 0.7], [0.7, 0, -0.7], [-0.7, 0, -0.7], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7], [0, -1, 0]]) {
      const x = r.x + dx * distance, y = r.y + dy * distance, z = r.z + dz * distance
      if (fits(space, r, x, y, z, tall)) { r.x = x; r.y = y; r.z = z; return true }
    }
  }
  // A ceiling that comes down makes a runner duck before it crushes. `posture` lets them stand up as soon as there is room.
  if (r.low || !fits(space, r, r.x, r.y, r.z, false)) return false
  r.low = true
  return true
}

/** Keeps feet on stairs and gentle crests. A fast crest becomes a jump. A slide that met no wall goes on with `speed`, however the floor bends. */
function stick(r: Runner, space: Space, before: number, emit: Emit, speed: number) {
  if (r.jumped || r.tether || r.water >= 2 || r.y > before + 0.2) return
  const h = height(r) / 2
  space.sweep(trace, r.x, r.y + h, r.z, r.x, r.y + h - move.step, r.z, body.half, h, body.half, Blocks.runners)
  if (trace.t === 1 || trace.inside || trace.ny < move.floor) return
  const away = r.vx * trace.nx + r.vy * trace.ny + r.vz * trace.nz
  if (away > (r.sliding ? slide.launch : move.launch)) return
  const drop = trace.t * move.step
  r.y -= drop
  if (drop > 0.08) emit(r, { type: 'step', rise: -snap(drop) })
  r.vx -= trace.nx * away; r.vy -= trace.ny * away; r.vz -= trace.nz * away
  const now = Math.sqrt(r.vx * r.vx + r.vy * r.vy + r.vz * r.vz)
  if (speed > 0 && now > 0.1) { const k = speed / now; r.vx *= k; r.vy *= k; r.vz *= k }
  // Stairs pull a slide down as a slope does.
  if (r.sliding && trace.ny > 0.99) trade(r, 2 * slide.stairs * drop)
}
