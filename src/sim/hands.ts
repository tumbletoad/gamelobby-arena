import type { Target } from '../map/contract.ts'
import type { Space } from './space.ts'
import { Blocks, createTrace } from './solids.ts'
import { aim, snap } from './math.ts'
import { eyeHeight } from './move.ts'
import { items, ram, tools, vitals } from './tuning.ts'
import { Button, Tool, toolNames, type Command, type Emit, type ProjectileKind, type Runner } from './types.ts'

/** What tools do to the outside. The authority resolves it. The prediction shows only what belongs to its own runner. */
export interface Outside {
  space: Space
  emit: Emit
  /** A straight, instant line from the eye. */
  line(r: Runner, cmd: Command, tool: number, x: number, y: number, z: number): void
  launch(r: Runner, cmd: Command, kind: ProjectileKind, index: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void
  /** Sets off the slugs of a runner that are in the air, or as soon as they are armed. */
  detonate(r: Runner, cmd: Command): void
  /** Whether a runner has a slug in the air. */
  steers(r: Runner): boolean
  /** Shoves runners, projectiles and machine parts in front. Says what was met. */
  shove(r: Runner, cmd: Command, x: number, y: number, z: number): 'runner' | 'projectile' | 'target' | null
}

const look = { x: 0, y: 0, z: 0 }
const hit = createTrace()

/** Fragments leave in this fixed pattern, right and up from the aim. Skill, not luck, decides how many land. */
export const pattern: [number, number][] = [
  [0, 0], [1, 0], [0.5, 0.87], [-0.5, 0.87], [-1, 0], [-0.5, -0.87], [0.5, -0.87], [0, 0.45], [0, -0.45],
]

export const has = (r: Runner, tool: number) => (r.owned & (1 << tool)) !== 0 && (tool === Tool.riveter || r.ammo[tool] > 0)

/**
 * Whether pulling the trigger now fires in the next step. The crosshair says exactly this.
 * The gaps inside a burst of the Riveter and the Arc do not count, and a slow tool with its trigger held never says it: it fires in the very step in
 * which it can. Otherwise the sign would flicker with every shot.
 */
export function canFire(r: Runner): boolean {
  if (r.toolWait > 1 || r.toolNext !== r.tool || r.tether || r.blocked & Button.fire || !has(r, r.tool)) return false
  if (r.tool === Tool.riveter || r.tool === Tool.arc) return true
  return r.ready[r.tool] <= 1 && !(r.held & (r.tool === Tool.breaker ? Button.fire | Button.alt : Button.fire))
}

/** How many times larger the view shows what it aims at. The picture and the mouse both go by it. */
export const zoomOf = (r: Pick<Runner, 'alive' | 'tool' | 'held'>) => r.alive && r.tool === Tool.plumbline && r.held & Button.alt ? tools.plumbline.alt.zoom : 1

/** Spends one step of the hands of a runner. Runs after it moved. */
export function useHands(r: Runner, cmd: Command, before: number, out: Outside): void {
  const buttons = cmd.buttons & ~r.blocked
  const pressed = buttons & ~before
  // The Arc waits only for its draw. Whoever pressed second fire too early and still holds it gets the tether as soon as it is ready.
  const drawn = r.tool === Tool.arc && r.toolWait === 1
  if (r.ramWait > 0) r.ramWait--
  if (r.toolWait > 0) r.toolWait--
  if (r.toolAltWait > 0) r.toolAltWait--
  if (r.chargeWait > 0) r.chargeWait--
  for (let i = 0; i < r.ready.length; i++) if (r.ready[i] > 0) r.ready[i]--

  aim(cmd.yaw, cmd.pitch, look)
  const ex = r.x, ey = r.y + eyeHeight(r), ez = r.z

  // Count early steps from the step that can act. Only the request waits.
  // Aim, the picture of other runners and the machine all belong to this step.
  if (pressed & Button.ram && r.ramWait <= ram.buffer) r.ramQueued = true
  if (r.ramQueued && r.ramWait === 0) {
    r.ramQueued = false
    useRam(r, cmd, ex, ey, ez, out)
  }
  if (pressed & Button.charge && r.chargeWait === 0 && r.charges > 0) throwCharge(r, cmd, ex, ey, ez, out)

  if (cmd.tool >= 0 && cmd.tool < r.ready.length && has(r, cmd.tool)) r.toolNext = cmd.tool
  const fire = (buttons & Button.fire) !== 0
  // An empty tool goes away by itself. The Piledriver waits while its last slug can still be set off.
  if (!has(r, r.toolNext) && (fire || r.toolNext !== Tool.piledriver || !out.steers(r))) r.toolNext = Tool.riveter
  if (r.tool === Tool.piledriver && pressed & Button.alt) out.detonate(r, cmd)
  if (r.toolWait > 0) return
  if (r.toolNext !== r.tool) {
    r.tool = r.toolNext
    r.toolWait = tools.swap
    out.emit(r, { type: 'swap', tool: r.tool })
    return
  }
  if (buttons & Button.alt) second(r, cmd, drawn || (pressed & Button.alt) !== 0, ex, ey, ez, out)
  if (fire && !r.tether && r.ready[r.tool] === 0 && has(r, r.tool)) first(r, cmd, ex, ey, ez, out)
}

function spend(r: Runner, tool: number, amount = 1) {
  if (tool === Tool.riveter) return
  r.ammo[tool] = Math.max(0, r.ammo[tool] - amount)
}

const busy = (wait: number) => Math.min(wait, 42)

function first(r: Runner, cmd: Command, ex: number, ey: number, ez: number, out: Outside) {
  const { x, y, z } = look
  r.safeLeft = 0
  const spec = tools[toolNames[r.tool]]
  r.ready[r.tool] = spec.wait
  r.toolWait = r.tool === Tool.riveter || r.tool === Tool.arc ? 0 : busy(spec.wait)
  out.emit(r, { type: 'fire', tool: r.tool, alt: false })
  switch (r.tool) {
    case Tool.riveter: case Tool.arc: case Tool.plumbline:
      out.line(r, cmd, r.tool, x, y, z)
      break
    case Tool.breaker: {
      const { rx, rz, ux, uy, uz } = frame()
      const { speed, spread } = tools.breaker
      pattern.forEach(([a, b], i) => {
        const dx = x + (rx * a + ux * b) * spread, dy = y + uy * b * spread, dz = z + (rz * a + uz * b) * spread
        const k = speed / Math.sqrt(dx * dx + dy * dy + dz * dz)
        out.launch(r, cmd, 'fragment', i, ex, ey, ez, dx * k, dy * k, dz * k)
      })
      break
    }
    case Tool.piledriver: {
      const s = tools.piledriver.speed
      out.launch(r, cmd, 'slug', 0, ex, ey, ez, x * s, y * s, z * s)
    }
  }
  spend(r, r.tool)
}

/** Right and up directions of the current look. */
function frame() {
  const { x, y, z } = look
  const flat = Math.sqrt(x * x + z * z) || 1
  const rx = -z / flat, rz = x / flat
  return { rx, rz, ux: -rz * y, uy: rz * x - rx * z, uz: rx * y }
}

function second(r: Runner, cmd: Command, press: boolean, ex: number, ey: number, ez: number, out: Outside) {
  const { x, y, z } = look
  switch (r.tool) {
    case Tool.riveter: {
      if (r.toolAltWait > 0) return
      const { speed, wait } = tools.riveter.alt
      r.toolAltWait = wait
      r.ready[Tool.riveter] = Math.max(r.ready[Tool.riveter], 18)
      r.safeLeft = 0
      out.emit(r, { type: 'fire', tool: r.tool, alt: true })
      out.launch(r, cmd, 'rivet', 0, ex, ey, ez, x * speed, y * speed, z * speed)
      return
    }
    case Tool.breaker: {
      if (r.ready[Tool.breaker] > 0) return
      const { speed, wait } = tools.breaker.alt
      r.ready[Tool.breaker] = wait
      r.toolWait = busy(wait)
      r.safeLeft = 0
      out.emit(r, { type: 'fire', tool: r.tool, alt: true })
      out.launch(r, cmd, 'puck', 0, ex, ey, ez, x * speed, y * speed, z * speed)
      spend(r, r.tool)
      return
    }
    case Tool.arc: {
      const spec = tools.arc.alt
      if (r.tether) {
        if (r.ready[Tool.arc] === 0) { r.ready[Tool.arc] = spec.drain; spend(r, r.tool) }
        return
      }
      if (!press) return
      // It holds on to what a shot would hit, so never to an unseen wall.
      out.space.ray(hit, ex, ey, ez, ex + x * spec.range, ey + y * spec.range, ez + z * spec.range, Blocks.shots)
      if (hit.t === 1 || hit.inside) { out.emit(r, { type: 'dry', tool: r.tool }); return }
      r.tether = true
      r.tetherX = snap(ex + x * spec.range * hit.t)
      r.tetherY = snap(ey + y * spec.range * hit.t)
      r.tetherZ = snap(ez + z * spec.range * hit.t)
      r.jumped = true
      out.emit(r, { type: 'tether', on: true, x: r.tetherX, y: r.tetherY, z: r.tetherZ })
    }
  }
}

/** Whether something at an offset from the eye is in front of a Ram that looks along x, y, z. */
export function ramFaces(dx: number, dy: number, dz: number, x: number, y: number, z: number, reach: number): boolean {
  const far = Math.sqrt(dx * dx + dy * dy + dz * dz)
  return far <= reach && (far < 0.5 || (dx * x + dy * y + dz * z) / far >= ram.cone)
}
/** Whether a Ram from this eye works a part of the machine. The screen offers exactly that. */
export function ramWorks(space: Space, target: Target, ex: number, ey: number, ez: number, x: number, y: number, z: number): boolean {
  return ramFaces(target.x - ex, target.y - ey, target.z - ez, x, y, z, ram.grip + target.radius) && space.open(ex, ey, ez, target.x, target.y, target.z, target.radius)
}

function useRam(r: Runner, cmd: Command, ex: number, ey: number, ez: number, out: Outside) {
  const { x, y, z } = look
  r.ramWait = ram.wait
  r.safeLeft = 0
  let on: 'air' | 'surface' | 'runner' | 'projectile' | 'target' = out.shove(r, cmd, x, y, z) ?? 'air'
  const f = ram.feel
  out.space.sweep(hit, ex, ey, ez, ex + x * ram.reach, ey + y * ram.reach, ez + z * ram.reach, f, f, f, Blocks.runners)
  const far = hit.t * ram.reach
  if (on === 'air' && hit.t < 1 && !hit.inside) {
    on = 'surface'
    // Full strength within a step of the surface, less further out.
    const near = Math.min(1, 1.45 - far / ram.reach * 0.9), power = ram.launch * near
    if (y < -0.35 && r.vy < 0) r.vy = 0
    r.vx = snap(r.vx - x * power); r.vy = snap(r.vy - y * ram.rise * near); r.vz = snap(r.vz - z * power)
    if (r.vy > 1) { r.grounded = false; r.ride = -1; r.jumped = true }
    r.tether = false
  }
  out.emit(r, { type: 'ram', on, x: snap(ex + x * far), y: snap(ey + y * far), z: snap(ez + z * far) })
}

function throwCharge(r: Runner, cmd: Command, ex: number, ey: number, ez: number, out: Outside) {
  const { x, y, z } = look
  const c = tools.charge
  r.charges--
  r.chargeWait = c.wait
  r.safeLeft = 0
  out.emit(r, { type: 'throw' })
  out.launch(r, cmd, 'charge', 0, ex, ey, ez, x * c.speed + r.vx * 0.5, y * c.speed + c.lift + Math.max(0, r.vy) * 0.3, z * c.speed + r.vz * 0.5)
}

/** Whether a runner standing on an item gains from it, and what it gains. */
export function take(r: Runner, kind: keyof Omit<typeof items, 'radius'>): boolean {
  switch (kind) {
    case 'health': case 'health-large':
      if (r.health >= vitals.health) return false
      r.health = Math.min(vitals.health, r.health + items[kind].amount)
      return true
    case 'plate':
      if (r.shield >= vitals.shield + vitals.plate) return false
      r.shield = Math.min(vitals.shield + vitals.plate, r.shield + items.plate.amount)
      return true
    case 'charges':
      if (r.charges >= tools.charge.most) return false
      r.charges = Math.min(tools.charge.most, r.charges + items.charges.amount)
      return true
    default: {
      const tool = Tool[kind], full = tools[kind].ammo
      if (r.owned & (1 << tool) && r.ammo[tool] >= full) return false
      r.owned |= 1 << tool
      r.ammo[tool] = full
      return true
    }
  }
}
