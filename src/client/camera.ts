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
  /** A longer wait than this is spent with a friend. */
  watchAfter: 2.4, watchDistance: 3.4, watchTurn: 9, watchRise: 0.35,
  /** With less room than this behind the friend the picture looks for another side, but not more often than `watchStay` seconds. */
  watchLeast: 2.2, watchStay: 0.7, watchWays: [0, 0.7, -0.7, 1.4, -1.4, 2, -2], watchSwing: 0.8,
  /** From behind somebody. A look further up would lower the picture into the floor. */
  upMost: 0.1,
}
const turn = Math.PI * 2
const nearest = (angle: number) => angle - Math.round(angle / turn) * turn

export function createCamera(slot: number) {
  const view: View = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 }
  const hit = createTrace(), stood = { x: 0, y: 0, z: 0 }
  let offset = 0, dip = 0, dipSpeed = 0, roll = 0, away = 0, killer = -1, alive = false, gone = 0, watching = -1, way = 0, side = 0, stay = 0, dropped = false

  function event(e: GameEvent, motion: boolean) {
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
    const fell = alive
    if (fell) { alive = false; away = 0; gone = 0 }
    gone += dt
    view.zoom += (1 - view.zoom) * (1 - Math.exp(-dt / feel.zoomTime))
    view.roll *= Math.exp(-6 * dt)
    if (gone > feel.watchAfter && (watching >= 0 || r.respawnLeft > TICK)) {
      if (!frame.runners.some(o => o.slot === watching && o.alive)) next(frame)
      const friend = frame.runners.find(o => o.slot === watching)
      if (friend) return follow(friend, frame, dt)
    }
    // Whoever fell off the map sees it from the edge, not from down there.
    const body = dropped ? stood : r, px = body.x, py = body.y + 1.1, pz = body.z
    const other = dropped ? r : killer >= 0 ? frame.runners.find(o => o.slot === killer && o.alive) : undefined
    const dx = other ? other.x - px : 0, dz = other ? other.z - pz : 0, flat = Math.hypot(dx, dz)
    const turning = other !== undefined && flat > 0.5 && preferences.motion, yaw = turning ? Math.atan2(-dx, -dz) : view.yaw
    if (fell) way = roomiest(frame, px, py, pz, yaw, feel.deathDistance, feel.deathRise)
    if (turning) {
      const t = 1 - Math.exp(-feel.deathTurn * dt)
      view.yaw += nearest(yaw + way * feel.swing - view.yaw) * t
      view.pitch += (clamp(Math.atan2(other.y + 0.8 - py, flat) * 0.6 - 0.15, -0.6, feel.upMost) - view.pitch) * t
    }
    away += (feel.deathDistance - away) * (1 - Math.exp(-3.5 * dt))
    return behind(frame, px, py, pz, away, feel.deathRise, turning ? way * (1 - feel.swing) : way)
  }

  /** The first way around the body with `enough` metres, or else the one with the most, so the step back does not end in the wall behind it. */
  function roomiest({ space }: Frame, x: number, y: number, z: number, yaw: number, far: number, rise: number, ways = feel.ways, enough = far) {
    let best = 0, most = 0
    const up = rise - feel.upMost * far
    for (const turn of ways) {
      space.sweep(hit, x, y, z, x + Math.sin(yaw + turn) * far, y + up, z + Math.cos(yaw + turn) * far, 0.2, 0.2, 0.2, Blocks.shots)
      if (hit.t * far >= enough) return turn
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

  /** Looks for the next runner to watch: friends, or anybody where there are none. */
  function next(frame: Frame) {
    const { self, runners } = frame
    const all = runners.filter(o => o.alive && o.slot !== slot && (self.team === -1 || o.team === self.team)).map(o => o.slot).sort((a, b) => a - b)
    const found = all.find(o => o > watching) ?? all[0] ?? -1
    if (found !== watching) { watching = found; away = 0 }
  }

  function follow(friend: Frame['runners'][number], frame: Frame, dt: number): View {
    const yaw = friend.yaw * ANGLE, pitch = clamp(friend.pitch * ANGLE, -0.35, 0.7) - 0.1
    const x = friend.x, y = friend.y + friend.eye, z = friend.z, far = feel.watchDistance, up = feel.watchRise
    const first = away === 0, t = first ? 1 : 1 - Math.exp(-feel.watchTurn * dt)
    stay -= dt
    if (first || (stay < 0 && (way || away < feel.watchLeast))) {
      const wish = roomiest(frame, x, y, z, yaw, far, up, feel.watchWays, feel.watchLeast + 0.4)
      if (wish !== way || first) { way = wish; stay = feel.watchStay }
    }
    side = first ? way : side + (way - side) * (1 - Math.exp(-feel.deathTurn * dt))
    view.yaw += nearest(yaw + side * feel.watchSwing - view.yaw) * t
    view.pitch += (pitch - view.pitch) * t
    behind(frame, x, y, z, far, up, side * (1 - feel.watchSwing))
    away = Math.max(0.01, hit.t * far)
    return view
  }

  return { event, update, view, next, /** Slot of the runner on the picture, or -1 for the own one. */ get watching() { return watching } }
}
