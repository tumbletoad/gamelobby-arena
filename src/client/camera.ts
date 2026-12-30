import type { Frame } from '../net/client.ts'
import type { View } from '../render/engine.ts'
import { ANGLE, clamp } from '../sim/math.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import { TICK, tools } from '../sim/tuning.ts'
import { Button, Tool, type GameEvent } from '../sim/types.ts'
import type { Preferences } from './preferences.ts'

/** How far the picture may move without the player asking for it. Aim is never touched. */
const feel = {
  /** Seconds to forget most of a stair. */
  settle: 0.055,
  dipPerSpeed: 0.0035, dipMost: 0.045, dipRate: 15,
  strafeRoll: 0.0011, slideRoll: 0.02, kickRoll: 0.022, rollRate: 11,
  zoomTime: 0.035,
  deathDistance: 3.1, deathTurn: 2.6,
  /** A longer wait than this is spent with a friend. */
  watchAfter: 2.4, watchDistance: 3.4, watchTurn: 9,
}
const turn = Math.PI * 2
const nearest = (angle: number) => angle - Math.round(angle / turn) * turn

export function createCamera(slot: number) {
  const view: View = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 }
  const hit = createTrace()
  let offset = 0, dip = 0, dipSpeed = 0, roll = 0, away = 0, killer = -1, alive = false, gone = 0, watching = -1

  function event(e: GameEvent, motion: boolean) {
    if (e.slot !== slot) return
    if (e.type === 'step') offset -= e.rise
    else if (e.type === 'land' && motion) dipSpeed -= Math.min(feel.dipMost, e.speed * feel.dipPerSpeed) * feel.dipRate * Math.E
    else if (e.type === 'kick' && motion) roll += Math.sign(e.nx * Math.cos(view.yaw) - e.nz * Math.sin(view.yaw)) * -feel.kickRoll
    else if (e.type === 'death') killer = e.attacker !== slot ? e.attacker : -1
    else if (e.type === 'spawn') { offset = dip = dipSpeed = roll = away = 0; killer = -1 }
  }

  /** `aim` is in angle steps, the newest the hand has reached. */
  function update(frame: Frame, aim: { yaw: number; pitch: number }, preferences: Preferences): View {
    const r = frame.self, dt = Math.min(0.1, frame.dt)
    view.fov = preferences.fov * Math.PI / 180
    if (r.alive) {
      alive = true; watching = -1
      offset = clamp(offset * Math.exp(-dt / feel.settle), -0.7, 0.7)
      // Exact critically damped spring, the same at every frame rate.
      const e = Math.exp(-feel.dipRate * dt), push = dipSpeed + feel.dipRate * dip
      dip = (dip + push * dt) * e
      dipSpeed = push * e - feel.dipRate * dip
      view.yaw = aim.yaw * ANGLE
      view.pitch = aim.pitch * ANGLE
      const side = r.vx * Math.cos(view.yaw) - r.vz * Math.sin(view.yaw)
      const lean = !preferences.motion ? 0 : r.sliding ? feel.slideRoll * (side < 0 ? 1 : -1) : r.grounded ? -side * feel.strafeRoll : 0
      roll += (lean - roll) * (1 - Math.exp(-feel.rollRate * dt))
      view.roll = roll
      view.x = r.x; view.z = r.z
      view.y = r.y + r.eye + offset + dip
      const zoomed = r.tool === Tool.plumbline && (r.held & Button.alt) !== 0 && frame.phase !== 'over'
      view.zoom += ((zoomed ? tools.plumbline.alt.zoom : 1) - view.zoom) * (1 - Math.exp(-dt / feel.zoomTime))
      return view
    }

    // After a death the picture steps back from the body and turns to who did it.
    if (alive) { alive = false; away = 0; gone = 0 }
    gone += dt
    view.zoom += (1 - view.zoom) * (1 - Math.exp(-dt / feel.zoomTime))
    view.roll *= Math.exp(-6 * dt)
    if (gone > feel.watchAfter && (watching >= 0 || r.respawnLeft > TICK)) {
      if (!frame.runners.some(o => o.slot === watching && o.alive)) next(frame)
      const friend = frame.runners.find(o => o.slot === watching)
      if (friend) return follow(friend, frame, dt)
    }
    const px = r.x, py = r.y + 1.1, pz = r.z
    const other = killer >= 0 ? frame.runners.find(o => o.slot === killer && o.alive) : undefined
    if (other && preferences.motion) {
      const dx = other.x - px, dz = other.z - pz, flat = Math.hypot(dx, dz)
      if (flat > 0.5) {
        const t = 1 - Math.exp(-feel.deathTurn * dt)
        view.yaw += nearest(Math.atan2(-dx, -dz) - view.yaw) * t
        view.pitch += (clamp(Math.atan2(other.y + 0.8 - py, flat), -0.9, 0.6) * 0.7 - 0.12 - view.pitch) * t
      }
    }
    away += (feel.deathDistance - away) * (1 - Math.exp(-3.5 * dt))
    return behind(frame, px, py, pz, away, 0.4)
  }

  /** Steps back from a point as far as the walls allow. */
  function behind({ space }: Frame, x: number, y: number, z: number, far: number, up: number): View {
    const c = Math.cos(view.pitch)
    const bx = Math.sin(view.yaw) * c * far, by = -Math.sin(view.pitch) * far + up, bz = Math.cos(view.yaw) * c * far
    space.sweep(hit, x, y, z, x + bx, y + by, z + bz, 0.2, 0.2, 0.2, Blocks.shots)
    view.x = x + bx * hit.t; view.y = y + by * hit.t; view.z = z + bz * hit.t
    return view
  }

  /** Looks for the next runner to watch: friends, or anybody where there are none. */
  function next(frame: Frame) {
    const { self, runners } = frame
    const all = runners.filter(o => o.alive && o.slot !== slot && (self.team === -1 || o.team === self.team)).map(o => o.slot).sort((a, b) => a - b)
    const found = all.find(o => o > watching) ?? all[0] ?? -1
    if (found !== watching) { watching = found; away = 0 }
  }

  function follow(friend: Frame['runners'][number], frame: Frame, dt: number): View {
    const yaw = friend.yaw * ANGLE, pitch = clamp(friend.pitch * ANGLE, -0.9, 0.7) - 0.1
    const t = away === 0 ? 1 : 1 - Math.exp(-feel.watchTurn * dt)
    away = feel.watchDistance
    view.yaw += nearest(yaw - view.yaw) * t
    view.pitch += (pitch - view.pitch) * t
    return behind(frame, friend.x, friend.y + friend.eye, friend.z, away, 0.35)
  }

  return { event, update, view, next, /** Slot of the runner on the picture, or -1 for the own one. */ get watching() { return watching } }
}
