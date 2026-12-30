import type { Frame } from '../net/client.ts'
import type { View } from '../render/engine.ts'
import { ANGLE, clamp } from '../sim/math.ts'
import { eyeHeight } from '../sim/move.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import { tools } from '../sim/tuning.ts'
import { Button, Tool, type GameEvent } from '../sim/types.ts'
import type { Preferences } from './preferences.ts'

/** How far the picture may move without the player asking for it. Aim is never touched. */
const feel = {
  /** Seconds to forget most of a step, a stair or a crouch. */
  settle: 0.055,
  dipPerSpeed: 0.0035, dipMost: 0.045, dipRate: 15,
  strafeRoll: 0.0011, slideRoll: 0.02, kickRoll: 0.022, rollRate: 11,
  zoomTime: 0.035,
  deathDistance: 3.1, deathTurn: 2.6,
}
const turn = Math.PI * 2
const nearest = (angle: number) => angle - Math.round(angle / turn) * turn

export function createCamera(slot: number) {
  const view: View = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 }
  const hit = createTrace()
  let offset = 0, eye = 0, low = false, dip = 0, dipSpeed = 0, roll = 0, away = 0, killer = -1, alive = false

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
      const height = eyeHeight(r)
      if (!alive) { alive = true; low = r.low; eye = height }
      // A crouch changes the height of the eye at once. The picture follows quickly instead.
      if (r.low !== low) { offset += eye - height; low = r.low }
      eye = height
      offset = clamp(offset * Math.exp(-dt / feel.settle), -1.1, 1.1)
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
      view.y = r.y + eye + offset + dip
      const zoomed = r.tool === Tool.plumbline && (r.held & Button.alt) !== 0 && frame.phase !== 'over'
      view.zoom += ((zoomed ? tools.plumbline.alt.zoom : 1) - view.zoom) * (1 - Math.exp(-dt / feel.zoomTime))
      return view
    }

    // After a death the picture steps back from the body and turns to who did it.
    if (alive) { alive = false; away = 0 }
    view.zoom += (1 - view.zoom) * (1 - Math.exp(-dt / feel.zoomTime))
    view.roll *= Math.exp(-6 * dt)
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
    const c = Math.cos(view.pitch)
    const bx = Math.sin(view.yaw) * c * away, by = -Math.sin(view.pitch) * away + 0.4, bz = Math.cos(view.yaw) * c * away
    frame.space.sweep(hit, px, py, pz, px + bx, py + by, pz + bz, 0.2, 0.2, 0.2, Blocks.shots)
    view.x = px + bx * hit.t; view.y = py + by * hit.t; view.z = pz + bz * hit.t
    return view
  }

  return { event, update, view }
}
