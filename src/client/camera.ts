import type { Frame } from '../net/client.ts'
import type { View } from '../render/engine.ts'
import { ANGLE, clamp } from '../sim/math.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import { TICK, body, tools } from '../sim/tuning.ts'
import { Button, Tool, type GameEvent } from '../sim/types.ts'
import type { Preferences } from './preferences.ts'

/** How far the picture may move without the player asking for it. Aim is never touched. */
const feel = {
  /** Seconds to forget most of a stair. */
  settle: 0.055,
  dipPerSpeed: 0.0035, dipMost: 0.045, dipRate: 15,
  strafeRoll: 0.0011, slideRoll: 0.02, kickRoll: 0.022, rollRate: 11,
  zoomTime: 0.035,
  /** Metres that the picture sinks until the host confirms a death, and how fast. */
  sink: 0.12, sinkRate: 10,
  /** Seconds to the living eye when a death is taken back, and to the line of the step back. Over more than `catchMost` metres the picture cuts. */
  catchUp: 0.18, catchLine: 0.35, catchMost: 6,
  /** The step back after a death: how far, how high over the floor, how fast it settles there and turns, and the most metres a second. */
  deathDistance: 3.1, deathRise: 1.8, deathRate: 6, deathTurn: 2.6, deathSpeed: 8,
  /** Ways around the body, the straight one first. The picture turns along by `swing`, so the body and the killer share it, and never loses the body by more than `aside`. */
  ways: [0, 0.7, -0.7, 1.4, -1.4], swing: 0.6, aside: 0.62,
  /** Parts of the rise to try, for low ceilings. */
  rises: [1, 0.5, 0, -0.5],
  /** Room around the eye. Beams, pipes and lamps hang on walls and under ceilings without being solid. Less room counts as so many metres less way. */
  rooms: [[0.55, 0], [0.35, 0.5], [0.2, 1.2], [0.1, 1.5]],
  /** Whoever is shot this far below the last floor, with nothing underneath, fell. */
  dropped: 1.5,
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
  /** The look back after a death: from the place of the eyes, by `back`, towards `mark`. `carrier` is the moving part that the place lies on. */
  const from = { x: 0, y: 0, z: 0 }, back = { x: 0, y: 0, z: 0 }, lies = { x: 0, y: 0, z: 0 }, mark = { x: 0, y: 0, z: 0 }
  /** Opponents on the picture of a look back. */
  const shown = new Set<number>()
  let looking = false, carrier = -1, marked = false, begun = false, news = false, room = 0, pace = 0, wait = 0
  /** How far the picture still is from where it belongs, for `left` of `time` seconds. */
  const lag = { x: 0, y: 0, z: 0, left: 0, time: 1 }
  /** Whether the death is only a guess, and how far the picture sank since. */
  let held = false, sunk = 0
  let offset = 0, dip = 0, dipSpeed = 0, roll = 0, away = 0, killer = -1, alive = false, gone = 0, watching = -1, fallen = 0, way = 0, fell = false, dropped = false

  function event(e: GameEvent, motion: boolean) {
    if (e.type === 'death' && e.slot === (watching >= 0 ? watching : slot)) { killer = e.attacker !== e.slot ? e.attacker : -1; fell = e.cause === 'fall'; news = true }
    if (e.slot !== slot) return
    if (e.type === 'step') offset -= e.rise
    else if (e.type === 'land' && motion) dipSpeed -= Math.min(feel.dipMost, e.speed * feel.dipPerSpeed) * feel.dipRate * Math.E
    else if (e.type === 'kick' && motion) roll += Math.sign(e.nx * Math.cos(view.yaw) - e.nz * Math.sin(view.yaw)) * -feel.kickRoll
    else if (e.type === 'spawn') { offset = dip = dipSpeed = roll = 0 }
  }

  /** `aim` is in angle steps, the newest the hand has reached. */
  function update(frame: Frame, aim: { yaw: number; pitch: number }, preferences: Preferences): View {
    const r = frame.self, dt = Math.min(0.1, frame.dt)
    view.fov = preferences.fov * Math.PI / 180
    if (r.alive) {
      // Nothing of a death goes into the next life. The word of a new one can get lost, so this does not wait for it.
      if (!alive) { alive = true; begun = held = fell = dropped = marked = false; killer = watching = carrier = -1; way = gone = away = fallen = lag.left = 0 }
      news = false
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
      const y = r.y + r.eye + offset + dip
      if (frame.spawn) lag.left = 0
      else if (held) ease(r.x, y, r.z, feel.catchUp)
      held = false
      view.x = r.x; view.y = y; view.z = r.z
      drag(dt)
      const zoomed = r.tool === Tool.plumbline && (r.held & Button.alt) !== 0 && frame.phase !== 'over'
      view.zoom += ((zoomed ? tools.plumbline.alt.zoom : 1) - view.zoom) * (1 - Math.exp(-dt / feel.zoomTime))
      return view
    }

    if (alive && frame.authorityAlive) return hold(r, aim, dt, preferences.motion)
    // From here on the death is certain. The picture steps back from the body and turns to who did it.
    if (alive) {
      alive = begun = held = false; gone = 0
      // The word of it can get lost. Then it is not the one of an earlier life.
      if (!news) { killer = -1; fell = false }
    }
    gone += dt
    view.zoom += (1 - view.zoom) * (1 - Math.exp(-dt / feel.zoomTime))
    view.roll *= Math.exp(-6 * dt)
    const friend = gone > feel.watchAfter && (watching >= 0 || r.respawnLeft > TICK) ? watched(frame, dt) : undefined
    if (friend?.alive) { looking = false; return follow(friend, dt) }
    if (friend && fallen === dt) begun = false
    return lookBack(frame, friend ?? r, dt, preferences.motion)
  }

  /**
   * The own computer guesses a death by a fall, the machine or the own blast before the host says so, and may be wrong. Until the host confirms it, the picture
   * stays in the eye, sinks a little and turns only with the hand.
   */
  function hold(r: Frame['self'], aim: { yaw: number; pitch: number }, dt: number, motion: boolean): View {
    const y = r.y + r.eye + offset + dip
    if (!held) { held = true; sunk = 0; ease(r.x, y, r.z, feel.catchUp) }
    if (motion) sunk += (feel.sink - sunk) * (1 - Math.exp(-feel.sinkRate * dt))
    view.yaw = aim.yaw * ANGLE; view.pitch = aim.pitch * ANGLE
    view.x = r.x; view.y = y - sunk; view.z = r.z
    drag(dt)
    return view
  }

  /** The picture goes on from where it is now to a new place, in `time` seconds or as long as `speed` needs. To a place too far away it cuts. */
  function ease(x: number, y: number, z: number, time: number, speed = Infinity) {
    lag.x = view.x - x; lag.y = view.y - y; lag.z = view.z - z
    const far = Math.hypot(lag.x, lag.y, lag.z)
    // In the middle of the way it goes one and a half times as fast.
    lag.time = Math.max(time, 1.5 * far / speed); lag.left = far < feel.catchMost ? lag.time : 0
  }
  function drag(dt: number) {
    if (!lag.left) return
    const t = lag.left / lag.time, part = t * t * (3 - 2 * t)
    view.x += lag.x * part; view.y += lag.y * part; view.z += lag.z * part
    lag.left = Math.max(0, lag.left - dt)
  }

  const clear = ({ space }: Frame, x: number, y: number, z: number, half: number) => !space.sweep(hit, x, y, z, x, y + 0.001, z, half, half, half, Blocks.shots).inside

  /**
   * The picture steps back from the body along one straight and free line, and turns to who did it. The line is chosen once, so no wall comes in between later.
   * With a floor that moves the picture moves along. It stops in front of what comes its way, and only leaves the line when the place of the body itself is taken.
   */
  function lookBack(frame: Frame, dead: Frame['runners'][number], dt: number, motion: boolean): View {
    const { space } = frame, other = killer >= 0 ? frame.runners.find(o => o.slot === killer && o.alive) : undefined
    // Word of the death may come later than the death. Whoever fell sees the edge by then.
    const first = !begun || news && !dropped
    news = false
    if (!begun) { away = pace = wait = 0; looking = false }
    if (first) {
      begun = true
      const { x, y, z } = dead
      // Whoever fell off the map sees it from the edge, not from down there. So does whoever was hit on the way.
      dropped = fell || y < space.level.floor || y < stood.y - feel.dropped && space.ray(hit, x, y + 0.5, z, x, space.level.floor - 1, z, Blocks.all).t === 1
      Object.assign(from, dropped ? stood : { x, y, z })
      // The floor may be a part of the machine.
      space.sweep(hit, from.x, from.y + 0.5, from.z, from.x, from.y - 0.6, from.z, 0.2, 0.2, 0.2, Blocks.runners)
      carrier = hit.inside ? -1 : hit.mover
      from.y += dropped ? 1.1 : dead.eye
      if (carrier >= 0) {
        const pose = space.machine.poses[carrier], c = Math.cos(pose.yaw), s = Math.sin(pose.yaw), dx = from.x - pose.x, dz = from.z - pose.z
        lies.x = c * dx - s * dz; lies.y = from.y - pose.y; lies.z = c * dz + s * dx
      }
      marked = dropped || other !== undefined
      if (marked) { const { x, y, z } = dropped ? dead : other!; mark.x = x; mark.y = y; mark.z = z }
    } else if (carrier >= 0) {
      const pose = space.machine.poses[carrier], c = Math.cos(pose.yaw), s = Math.sin(pose.yaw)
      from.x = pose.x + c * lies.x + s * lies.z; from.y = pose.y + lies.y; from.z = pose.z + c * lies.z - s * lies.x
    }
    // The picture follows whoever did it only as long as the place of the death sees them.
    if (!first && other && !dropped && space.sees(from.x, from.y, from.z, other.x, other.y + other.eye, other.z)) { mark.x = other.x; mark.y = other.y; mark.z = other.z }

    const dx = mark.x - from.x, dz = mark.z - from.z, flat = Math.hypot(dx, dz), turning = marked && flat > 0.5 && motion
    const yaw = turning ? Math.atan2(-dx, -dz) : view.yaw, pitch = turning ? clamp(Math.atan2(mark.y - from.y + 0.8, flat) * 0.6 - 0.15, -0.6, feel.upMost) : Math.min(view.pitch, feel.upMost)
    if (first) stepBack(frame, yaw, pitch, dropped ? 1.1 : dead.eye)
    if (turning) {
      const t = 1 - Math.exp(-feel.deathTurn * dt), middle = Math.atan2(back.x, back.z)
      view.yaw += nearest(middle + clamp(nearest(yaw + way * feel.swing - middle), -feel.aside, feel.aside) - view.yaw) * t
      view.pitch += (pitch - view.pitch) * t
    }
    const long = Math.hypot(back.x, back.y, back.z) || 1, step = feel.deathSpeed * dt / long
    // Walls were asked when the line was chosen. They count again only when the floor carries the picture past them.
    const free = (part: number) => clear(frame, from.x + back.x * part, from.y + back.y * part, from.z + back.z * part, Math.max(0.05, room - 0.1)) || hit.mover < 0 && carrier < 0
    // The same spring as for a landing.
    const e = Math.exp(-feel.deathRate * dt), push = pace + feel.deathRate * (away - 1), next = Math.min(away + step, 1 + (away - 1 + push * dt) * e)
    if (free(next)) { away = next; pace = push * e - feel.deathRate * (away - 1) }
    else if (pace = 0, !free(away)) {
      let part = away - 0.1 / long
      while (part > 0 && !free(part)) part -= 0.1 / long
      if (part > 0) away = part
      else if (!escape(frame, yaw, pitch, dropped ? 1.1 : dead.eye, dt)) return view
    }
    const x = from.x + back.x * away, y = from.y + back.y * away, z = from.z + back.z * away
    // To the edge after a fall it is a cut.
    if (first) if (dropped) lag.left = 0; else ease(x, y, z, feel.catchLine, feel.deathSpeed)
    view.x = x; view.y = y; view.z = z
    drag(dt)
    if (lag.left && !clear(frame, view.x, view.y, view.z, 0.05)) { lag.left = 0; view.x = x; view.y = y; view.z = z }
    return view
  }

  /** Something came over the place of the body. The picture leaves for the nearest free place above it. */
  function escape(frame: Frame, yaw: number, pitch: number, eye: number, dt: number): boolean {
    wait -= dt
    if (wait > 0) return false
    const { y } = from
    for (let up = 0; up <= 8; up += 0.5) {
      from.y = y + up
      if (!clear(frame, from.x, from.y, from.z, 0.2) || stepBack(frame, yaw, pitch, eye) < 1) continue
      lies.y += up
      away = 1
      return true
    }
    from.y = y
    wait = 0.1
    return false
  }

  /** Finds the way around the body with the most room, so the step back does not end in a wall, or in what hangs on it. Returns its length. */
  function stepBack(frame: Frame, yaw: number, pitch: number, eye: number): number {
    const { x, y, z } = from, flat = Math.cos(pitch) * feel.deathDistance, rise = feel.deathRise - eye - Math.sin(pitch) * feel.deathDistance
    // Under a low roof the eyes themselves have little room.
    const thin = clear(frame, x, y, z, 0.2) ? 0.2 : 0.1
    let most = -Infinity
    for (const turn of feel.ways) for (const part of feel.rises) {
      const bx = Math.sin(yaw + turn) * flat, by = rise * part, bz = Math.cos(yaw + turn) * flat, long = Math.hypot(bx, by, bz)
      const free = frame.space.sweep(hit, x, y, z, x + bx, y + by, z + bz, thin, thin, thin, Blocks.shots).t
      for (const [half, cost] of feel.rooms) {
        if (free * long - cost <= most + 0.3) break
        let t = free
        while (t > 0 && !clear(frame, x + bx * t, y + by * t, z + bz * t, half)) t -= 0.2 / long
        if (t * long - cost <= most + 0.3) continue
        most = t * long - cost; way = turn; room = half
        back.x = bx * t; back.y = by * t; back.z = bz * t
      }
    }
    return Math.hypot(back.x, back.y, back.z)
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
    if (friend.grounded || away === 0) { stood.x = friend.x; stood.y = friend.y; stood.z = friend.z }
    view.y = y + clamp((view.y - y) * (1 - part(feel.watchStep)), -0.5, 0.5)
    away = 1
    return view
  }

  /** Whether the picture itself could show a runner. */
  const open = ({ space }: Frame, o: Frame['runners'][number]) => {
    const x = o.x - view.x, y = o.y + 1 - view.y, z = o.z - view.z, flat = Math.cos(view.pitch)
    return Math.sin(view.pitch) * y - (Math.sin(view.yaw) * x + Math.cos(view.yaw) * z) * flat > 0.4 * Math.hypot(x, y, z) && space.shows({ x: view.x, y: view.y - body.eye, z: view.z }, o)
  }

  /**
   * What the picture may show, asked after `update`. In a look back it stands behind the fallen one and sees around more corners. Opponents whom the place of
   * the death does not see are left out with everything on them. They come back where the picture does not see it, so nobody steps out of the air. A living
   * player and the eyes of a friend get the frame as it is.
   */
  function seen(frame: Frame): Frame {
    const { self, runners, space, projectiles } = frame
    if (alive || watching >= 0 && runners.some(o => o.slot === watching && o.alive)) { looking = false; return frame }
    if (frame.phase === 'over') return frame
    const place = { x: from.x, y: from.y - body.eye, z: from.z }, out = new Set<number>()
    for (const o of runners) {
      if (o.slot === slot || self.team !== -1 && o.team === self.team) continue
      if (space.shows(place, o) && (!looking || shown.has(o.slot) || !open(frame, o))) shown.add(o.slot)
      else { shown.delete(o.slot); out.add(o.slot) }
    }
    // Whom the host left out has to come back in the same way.
    for (const other of shown) if (!runners.some(o => o.slot === other)) shown.delete(other)
    looking = true
    return out.size ? { ...frame, runners: runners.filter(o => !out.has(o.slot)), projectiles: projectiles.filter(p => !out.has(p.stuck)) } : frame
  }

  return { event, update, view, next, choices, seen, /** Slot of the runner whose eyes the picture uses, or -1 for the own ones. */ get watching() { return watching } }
}
