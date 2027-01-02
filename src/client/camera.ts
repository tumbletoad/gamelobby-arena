import type { Frame } from '../net/client.ts'
import type { View } from '../render/engine.ts'
import { ANGLE, clamp } from '../sim/math.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import { TICK, body, stance } from '../sim/tuning.ts'
import { Tool, type GameEvent } from '../sim/types.ts'
import type { Preferences } from './preferences.ts'

/** How far the picture may move without the player asking for it. Aim is never touched. */
const feel = {
  /** Seconds to forget most of a stair. */
  settle: 0.055,
  /** The same for a low ceiling, which takes the eye down faster than legs would. */
  duck: 0.02,
  dipPerSpeed: 0.0035, dipMost: 0.045, dipRate: 15,
  strafeRoll: 0.0011, slideRoll: 0.02, kickRoll: 0.022, rollRate: 11,
  /** The own shield breaks: how far the picture drops and leans away from the side of the hit. */
  breakDip: 0.045, breakRoll: 0.035,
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
  /** Seconds without an opponent in view before the picture moves on to a friend who has one. */
  watchQuiet: 3,
  /** From behind somebody. A look further up would lower the picture into the floor. */
  upMost: 0.1,
}
const turn = Math.PI * 2
type Runner = Frame['runners'][number]
interface Place { x: number; y: number; z: number }
const metres = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const nearest = (angle: number) => angle - Math.round(angle / turn) * turn

/** What is left of an event without the one who made it: things that stay where they happen. A shot leaves its mark, and nothing that tells from where it came. */
function withoutSource(e: GameEvent): GameEvent | undefined {
  switch (e.type) {
    case 'explode': case 'impact': case 'bounce': case 'return': case 'map': case 'hit': case 'death': case 'spawn': return e
    case 'shot':
      if (!e.surface || e.tool === Tool.arc) return undefined
      return { type: 'impact', tick: e.tick, slot: e.slot, kind: 'rivet', x: e.tx + e.nx * 0.1, y: e.ty + e.ny * 0.1, z: e.tz + e.nz * 0.1, nx: e.nx, ny: e.ny, nz: e.nz, surface: e.surface }
    default: return undefined
  }
}

export function createCamera(slot: number) {
  const view: View = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 }
  const hit = createTrace(), stood = { x: 0, y: 0, z: 0 }
  /** The look back after a death: from the place of the eyes, by `back`, towards `mark`. `carrier` is the moving part that the place lies on. */
  const from = { x: 0, y: 0, z: 0 }, back = { x: 0, y: 0, z: 0 }, lies = { x: 0, y: 0, z: 0 }, mark = { x: 0, y: 0, z: 0 }
  /** Opponents on the picture of a look back, and those whom the last one left out. */
  const shown = new Set<number>(), hidden = new Set<number>()
  let looking = false, carrier = -1, marked = false, begun = false, news = false, room = 0, pace = 0, wait = 0
  /** How far the picture still is from where it belongs, for `left` of `time` seconds. */
  const lag = { x: 0, y: 0, z: 0, left: 0, time: 1 }
  /** Whether the death is only a guess, and how far the picture sank since. */
  let held = false, sunk = 0
  /** Whether the player chose whom to watch, and for how long the watched one has had no opponent in view. */
  let chosen = false, quiet = 0, glance = 0
  let offset = 0, ducked = 0, eye = 0, dip = 0, dipSpeed = 0, roll = 0, away = 0, killer = -1, alive = false, gone = 0, watching = -1, fallen = 0, way = 0, fell = false, dropped = false
  /** The way the look back faces: to who did it, or else as the fallen one did. */
  let course = 0

  /** What shook the own body since the last picture. It waits for that picture, which knows whether a new life has begun. */
  const shakes: { e: GameEvent; motion: boolean }[] = []

  function event(e: GameEvent, motion: boolean) {
    if (e.type === 'death' && e.slot === (watching >= 0 ? watching : slot)) { killer = e.attacker !== e.slot ? e.attacker : -1; fell = e.cause === 'fall'; news = true }
    if (e.slot === slot) shakes.push({ e, motion })
  }

  function shake(e: GameEvent, motion: boolean) {
    if (e.type === 'step') offset -= e.rise
    else if (e.type === 'land' && motion) dipSpeed -= Math.min(feel.dipMost, e.speed * feel.dipPerSpeed) * feel.dipRate * Math.E
    else if (e.type === 'kick' && motion) roll += Math.sign(e.nx * Math.cos(view.yaw) - e.nz * Math.sin(view.yaw)) * -feel.kickRoll
    else if (e.type === 'hit' && e.broke && motion) {
      dipSpeed -= feel.breakDip * feel.dipRate * Math.E
      roll += (Math.sign((e.x - view.x) * Math.cos(view.yaw) - (e.z - view.z) * Math.sin(view.yaw)) || 1) * feel.breakRoll
    }
  }

  function beginLife() {
    alive = true; begun = held = fell = dropped = marked = chosen = false
    killer = watching = carrier = -1; way = gone = away = fallen = lag.left = 0
    offset = eye = ducked = dip = dipSpeed = roll = 0
  }

  /** No living picture survived. Start from this body before hearing who took it down. */
  function forgetDeath({ self, space }: Frame) {
    beginLife()
    news = false
    view.roll = 0
    view.zoom = 1
    // We never saw the ledge of this fall. Do not borrow the old one.
    view.x = stood.x = self.x; view.z = stood.z = self.z
    stood.y = Math.max(self.y, space.level.floor)
    view.y = stood.y + self.eye
    view.yaw = self.yaw * ANGLE; view.pitch = self.pitch * ANGLE
  }

  /** `aim` is in angle steps, the newest the hand has reached. */
  function update(frame: Frame, aim: { yaw: number; pitch: number }, preferences: Preferences): View {
    const r = frame.self, dt = Math.min(0.1, frame.dt)
    view.fov = preferences.fov * Math.PI / 180
    view.zoom += (frame.zoom - view.zoom) * (1 - Math.exp(-dt / feel.zoomTime))
    if (r.alive) {
      // Nothing of a life or its death goes into the next one. The word of a new one can get lost, so this goes by the body.
      if (!alive || frame.spawn) beginLife()
      for (const { e, motion } of shakes) shake(e, motion)
      shakes.length = 0
      news = false
      if (r.grounded) { stood.x = r.x; stood.y = r.y; stood.z = r.z }
      offset = clamp(offset * Math.exp(-dt / feel.settle), -0.7, 0.7)
      ducked = ducked * Math.exp(-dt / feel.duck) + Math.max(0, eye - r.eye - stance.down * dt - 0.01)
      eye = r.eye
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
      const y = r.y + r.eye + offset + ducked + dip
      if (frame.spawn) lag.left = 0
      else if (held) ease(r.x, y, r.z, feel.catchUp)
      held = false
      view.x = r.x; view.y = y; view.z = r.z
      drag(dt)
      return view
    }

    if (alive && frame.authorityAlive) return hold(r, aim, dt, preferences.motion)
    // From here on the death is certain. The picture steps back from the body and turns to who did it.
    shakes.length = 0
    if (alive) {
      alive = begun = held = false; gone = 0
      // The word of it can get lost. Then it is not the one of an earlier life.
      if (!news) { killer = -1; fell = false }
    }
    gone += dt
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
    const y = r.y + r.eye + offset + ducked + dip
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
  function lookBack(frame: Frame, dead: Runner, dt: number, motion: boolean): View {
    const { space } = frame, other = killer >= 0 ? frame.runners.find(o => o.slot === killer && o.alive) : undefined
    // Word of the death may come later than the death. Whoever fell sees the edge by then.
    const first = !begun || news && !dropped
    news = false
    if (!begun) { away = pace = wait = 0; looking = false; hidden.clear() }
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
      marked = dropped
      mark.x = x; mark.y = y; mark.z = z
    } else if (carrier >= 0) {
      const pose = space.machine.poses[carrier], c = Math.cos(pose.yaw), s = Math.sin(pose.yaw)
      from.x = pose.x + c * lies.x + s * lies.z; from.y = pose.y + lies.y; from.z = pose.z + c * lies.z - s * lies.x
    }
    // The picture turns to whoever did it only while the place of the death sees them. Friends may see more, and a turn would give that away. A killer who does
    // not show at once is not looked for later: the picture stays the way the fallen one looked.
    if (other && !dropped && (first || marked && !hidden.has(other.slot)) && sees(frame, other)) { marked = true; mark.x = other.x; mark.y = other.y; mark.z = other.z }

    const dx = mark.x - from.x, dz = mark.z - from.z, flat = Math.hypot(dx, dz), turning = marked && flat > 0.5 && motion
    if (turning) course = Math.atan2(-dx, -dz)
    else if (first) course = view.yaw
    const yaw = course, pitch = turning ? clamp(Math.atan2(mark.y - from.y + 0.8, flat) * 0.6 - 0.15, -0.6, feel.upMost) : Math.min(view.pitch, feel.upMost)
    if (first) stepBack(frame, yaw, pitch, dropped ? 1.1 : dead.eye)
    if (motion) {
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

  /** Whether the eyes at the place of the death see any part of a runner. */
  const sees = ({ space }: Frame, o: Runner) => space.shows({ x: from.x, y: from.y - body.eye, z: from.z }, o)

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

  function watch(found: number) { quiet = 0; if (found !== watching) { watching = found; away = 0 } }

  /** Goes to the next runner to watch, because the player asks for it. From then on the picture stays with that one. */
  function next(frame: Frame) {
    const all = choices(frame)
    watch(all.find(o => o > watching) ?? all[0] ?? (frame.runners.some(o => o.slot === watching) ? watching : -1))
    chosen = true
  }

  /** Metres to the nearest opponent whom a runner has in view, or Infinity. */
  function fight(frame: Frame, o: Runner) {
    let least = Infinity
    for (const e of frame.runners) {
      if (!e.alive || e === o || frame.self.team !== -1 && e.team === frame.self.team) continue
      const far = metres(o, e)
      if (far < least && inView(frame, o, o.yaw * ANGLE, o.pitch * ANGLE, e, 0.6)) least = far
    }
    return least
  }

  /** Starts to watch: whoever has the nearest opponent in view, or else is nearest to where the last one fell. */
  function start(frame: Frame) {
    let least = Infinity, found = -1
    for (const o of frame.runners) {
      if (!choices(frame).includes(o.slot)) continue
      const far = Math.min(fight(frame, o), 1000 + metres(o, from))
      if (far < least) { least = far; found = o.slot }
    }
    chosen = false
    if (found >= 0) watch(found)
  }

  /** Moves on from a friend who has met nobody for a while to one who has. Ten looks a second are enough. */
  function moveOn(frame: Frame, now: Runner, dt: number) {
    if (chosen || frame.self.team === -1 || frame.phase === 'over') return
    quiet += dt
    if ((glance -= dt) > 0) return
    glance = 0.1
    if (fight(frame, now) < Infinity) quiet = 0
    else if (quiet > feel.watchQuiet && frame.runners.some(o => o !== now && choices(frame).includes(o.slot) && fight(frame, o) < Infinity)) start(frame)
  }

  /** Whose picture it is during a long wait. After a fall it stays a moment, and for good if nobody is left. */
  function watched(frame: Frame, dt: number) {
    const find = () => frame.runners.find(o => o.slot === watching)
    const now = find()
    fallen = now && !now.alive ? fallen + dt : 0
    if (now?.alive) { moveOn(frame, now, dt); return find() }
    if (now && (fallen < feel.watchStay || !choices(frame).length)) return now
    fallen = 0
    start(frame)
    return find()
  }

  /** Through the eyes of a friend. A picture from behind them jumps to and fro in rooms, and shows armour instead of the fight. */
  function follow(friend: Runner, dt: number): View {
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

  /** Whether a runner shows to somebody who stands at a place and looks some way. `edge` is the cosine of the angle to the side. */
  function inView({ space }: Frame, at: Place, yaw: number, pitch: number, o: Runner, edge: number) {
    const x = o.x - at.x, y = o.y + 1 - at.y - body.eye, z = o.z - at.z, flat = Math.cos(pitch)
    return Math.sin(pitch) * y - (Math.sin(yaw) * x + Math.cos(yaw) * z) * flat > edge * Math.hypot(x, y, z) && space.shows(at, o)
  }
  /** Whether the eyes of the picture see any part of a runner, wherever it looks. Whoever lends the eyes is not in the picture. Asked after `update`. */
  const shows = ({ space }: Frame, o: Pick<Runner, 'slot' | 'x' | 'y' | 'z' | 'low'>) => o.slot !== watching && space.shows({ x: view.x, y: view.y - body.eye, z: view.z }, o)
  /** Whether the picture itself could show a runner. */
  const open = (frame: Frame, o: Runner) => inView(frame, { x: view.x, y: view.y - body.eye, z: view.z }, view.yaw, view.pitch, o, 0.4)

  /**
   * What the picture may show, asked after `update`. In a look back it stands behind the fallen one and sees around more corners. Opponents whom the place of
   * the death does not see are left out with everything on them. They come back where the picture does not see it, so nobody steps out of the air. A living
   * player gets the frame as it is.
   */
  function seen(frame: Frame): Frame {
    const { runners, space, projectiles } = frame
    const friend = guide(frame)
    hidden.clear()
    if (alive || friend) looking = false
    if (alive || frame.phase === 'over') return frame
    if (friend) return through(frame, friend)
    for (const o of runners) {
      if (!against(frame, o)) continue
      if (sees(frame, o) && (!looking || shown.has(o.slot) || !open(frame, o))) shown.add(o.slot)
      else { shown.delete(o.slot); hidden.add(o.slot) }
    }
    // Whom the host left out has to come back in the same way.
    for (const other of shown) if (!runners.some(o => o.slot === other)) shown.delete(other)
    looking = true
    // What somebody fired who is not in the picture shows only where the place of the death sees it, also when the host left them out. A rivet that sits on them goes with them.
    const here = (other: number) => other === slot || !hidden.has(other) && runners.some(o => o.slot === other)
    return { ...frame, runners: runners.filter(o => here(o.slot)), projectiles: projectiles.filter(p => (p.stuck < 0 || here(p.stuck)) && (here(p.owner) || space.sees(from.x, from.y, from.z, p.x, p.y, p.z))) }
  }

  /**
   * What the picture shows through the eyes of a friend. The host tells what any friend sees. Walls hide the bodies that this one does not see, but the line of a
   * grapple reaches out from behind them, and so does the trail of a shot. Both show as this friend would see them.
   */
  function through(frame: Frame, friend: Runner): Frame {
    const { runners, projectiles, space } = frame
    const away = (o: Runner | undefined) => !o || against(frame, o) && !spots(frame, friend, o)
    const flying = projectiles.filter(p => p.owner === slot || space.sees(friend.x, friend.y + friend.eye, friend.z, p.x, p.y, p.z) || !away(runners.find(o => o.slot === p.owner)))
    const lines = runners.filter(o => o.tether && away(o))
    if (!lines.length && flying.length === projectiles.length) return frame
    return { ...frame, projectiles: flying, runners: runners.map(o => lines.includes(o) ? { ...o, tether: false } : o) }
  }
  /** Whether the eyes of a friend see any part of a runner. */
  const spots = ({ space }: Frame, friend: Runner, o: Runner) => space.shows({ x: friend.x, y: friend.y + friend.eye - body.eye, z: friend.z }, o)

  const against = ({ self }: Frame, o: Runner) => o.slot !== slot && (self.team === -1 || o.team !== self.team)
  /** The living friend through whose eyes the picture looks. */
  const guide = (frame: Frame) => watching >= 0 ? frame.runners.find(o => o.slot === watching && o.alive) : undefined

  /**
   * What the picture may draw of an event, asked with the frame from `seen`. During a long wait the host tells what any living friend sees, so whoever made it may
   * be somebody whom these eyes do not see. Sounds do not ask here.
   */
  function drawn(e: GameEvent, frame: Frame): GameEvent | undefined {
    if (alive || frame.phase === 'over' || e.slot === slot) return e
    const o = frame.runners.find(r => r.slot === e.slot), friend = guide(frame)
    const plain = o && (!friend || o === friend || !against(frame, o) || spots(frame, friend, o))
    return plain ? e : withoutSource(e)
  }

  return { event, update, view, next, choices, seen, shows, drawn, forgetDeath, /** Slot of the runner whose eyes the picture uses, or -1 for the own ones. */ get watching() { return watching } }
}
