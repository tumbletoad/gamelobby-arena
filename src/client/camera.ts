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
  deathDistance: 3.1, deathRise: 0.7, deathTurn: 2.6,
  /** Ways around the body, the straight one first. The picture turns along by `swing`, so the body and the killer share it. */
  ways: [0, 0.7, -0.7, 1.4, -1.4], swing: 0.6,
  /** A longer wait than this is spent with a friend. Their aim jumps. The picture follows it, by `watchSpin` radians a second at most. */
  watchAfter: 2.4, watchStay: 1.4, watchTurn: 11, watchSpin: 5.2, watchStep: 18,
  /** From behind somebody. A look further up would lower the picture into the floor. */
  upMost: 0.1,
}
const turn = Math.PI * 2
const nearest = (angle: number) => angle - Math.round(angle / turn) * turn

export function createCamera(slot: number) {
  const view: View = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 }
  const hit = createTrace(), stood = { x: 0, y: 0, z: 0 }
  let offset = 0, dip = 0, dipSpeed = 0, roll = 0, away = 0, killer = -1, alive = false, gone = 0, watching = -1, fallen = 0, way = 0, dropped = false

  function event(e: GameEvent, motion: boolean) {
    if (e.type === 'death' && e.slot === watching) killer = e.attacker !== watching ? e.attacker : -1
    if (e.slot !== slot) return
    if (e.type === 'step') offset -= e.rise
    else if (e.type === 'land' && motion) dipSpeed -= Math.min(feel.dipMost, e.speed * feel.dipPerSpeed) * feel.dipRate * Math.E
    else if (e.type === 'kick' && motion) roll += Math.sign(e.nx * Math.cos(view.yaw) - e.nz * Math.sin(view.yaw)) * -feel.kickRoll
    else if (e.type === 'death') { killer = e.attacker !== slot ? e.attacker : -1; dropped = e.cause === 'fall' }
    else if (e.type === 'spawn') { offset = dip = dipSpeed = roll = away = 0; killer = -1 }
  }

  /** `aim` is in angle steps, the newest the hand has reached. */
  function update(frame: Frame, aim: { yaw: number; pitch: number }, preferences: Preferences): View {
    const r = frame.self, dt = Math.min(0.1, frame.dt)
    view.fov = preferences.fov * Math.PI / 180
    if (r.alive) {
      alive = true; watching = -1
      if (r.grounded) { stood.x = r.x; stood.y = r.y; stood.z = r.z }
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
    const died = alive
    if (died) { alive = false; gone = 0 }
    gone += dt
    view.zoom += (1 - view.zoom) * (1 - Math.exp(-dt / feel.zoomTime))
    view.roll *= Math.exp(-6 * dt)
    const friend = gone > feel.watchAfter && (watching >= 0 || r.respawnLeft > TICK) ? watched(frame, dt) : undefined
    if (friend?.alive) return follow(friend, dt)
    const fell = died || friend !== undefined && fallen === dt
    if (fell) away = 0
    // Whoever fell off the map sees it from the edge, not from down there.
    const body = friend ?? (dropped ? stood : r), px = body.x, py = body.y + 1.1, pz = body.z
    const other = dropped && !friend ? r : killer >= 0 ? frame.runners.find(o => o.slot === killer && o.alive) : undefined
    const dx = other ? other.x - px : 0, dz = other ? other.z - pz : 0, flat = Math.hypot(dx, dz)
    const turning = other !== undefined && flat > 0.5 && preferences.motion, yaw = turning ? Math.atan2(-dx, -dz) : view.yaw
    if (fell) way = roomiest(frame, px, py, pz, yaw)
    if (turning) {
      const t = 1 - Math.exp(-feel.deathTurn * dt)
      view.yaw += nearest(yaw + way * feel.swing - view.yaw) * t
      view.pitch += (clamp(Math.atan2(other.y + 0.8 - py, flat) * 0.6 - 0.15, -0.6, feel.upMost) - view.pitch) * t
    }
    away += (feel.deathDistance - away) * (1 - Math.exp(-3.5 * dt))
    return behind(frame, px, py, pz, away, feel.deathRise, turning ? way * (1 - feel.swing) : way)
  }

  /** The way around the body with the most room, so the step back does not end in the wall behind it. */
  function roomiest({ space }: Frame, x: number, y: number, z: number, yaw: number) {
    let best = 0, most = 0
    const up = feel.deathRise - feel.upMost * feel.deathDistance
    for (const turn of feel.ways) {
      space.sweep(hit, x, y, z, x + Math.sin(yaw + turn) * feel.deathDistance, y + up, z + Math.cos(yaw + turn) * feel.deathDistance, 0.2, 0.2, 0.2, Blocks.shots)
      if (hit.t > most + 0.1) { most = hit.t; best = turn }
    }
    return best
  }

  /** Steps back from a point as far as the walls allow, `side` radians off the straight line. */
  function behind({ space }: Frame, x: number, y: number, z: number, far: number, up: number, side = 0): View {
    const tilt = Math.min(view.pitch, feel.upMost), c = Math.cos(tilt) * far
    const bx = Math.sin(view.yaw + side) * c, by = -Math.sin(tilt) * far + up, bz = Math.cos(view.yaw + side) * c
    space.sweep(hit, x, y, z, x + bx, y + by, z + bz, 0.2, 0.2, 0.2, Blocks.shots)
    view.x = x + bx * hit.t; view.y = y + by * hit.t; view.z = z + bz * hit.t
    return view
  }

  /** Slots of whom one may watch: living friends, or anybody where there are no teams. */
  const choices = ({ self, runners }: Frame) =>
    runners.filter(o => o.alive && o.slot !== slot && (self.team === -1 || o.team === self.team)).map(o => o.slot).sort((a, b) => a - b)

  /** Goes to the next runner to watch. */
  function next(frame: Frame) {
    const all = choices(frame)
    const found = all.find(o => o > watching) ?? all[0] ?? (frame.runners.some(o => o.slot === watching) ? watching : -1)
    if (found !== watching) { watching = found; away = 0 }
  }

  /** Whose picture it is during a long wait. After a fall it stays a moment, and for good if nobody is left. */
  function watched(frame: Frame, dt: number) {
    const find = () => frame.runners.find(o => o.slot === watching)
    const now = find()
    fallen = now && !now.alive ? fallen + dt : 0
    if (now && (fallen < feel.watchStay || !choices(frame).length)) return now
    fallen = 0
    next(frame)
    return find()
  }

  /** Through the eyes of a friend. A picture from behind them jumps to and fro in rooms, and shows armour instead of the fight. */
  function follow(friend: Frame['runners'][number], dt: number): View {
    const part = (rate: number) => away === 0 ? 1 : 1 - Math.exp(-rate * dt), y = friend.y + friend.eye
    const most = away === 0 ? Infinity : feel.watchSpin * dt, turn = (angle: number) => clamp(angle * part(feel.watchTurn), -most, most)
    view.yaw += turn(nearest(friend.yaw * ANGLE - view.yaw))
    view.pitch += turn(friend.pitch * ANGLE - view.pitch)
    view.x = friend.x; view.z = friend.z
    view.y = y + clamp((view.y - y) * (1 - part(feel.watchStep)), -0.5, 0.5)
    away = 1
    return view
  }

  return { event, update, view, next, choices, /** Slot of the runner whose eyes the picture uses, or -1 for the own ones. */ get watching() { return watching } }
}
