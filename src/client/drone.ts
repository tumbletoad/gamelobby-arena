// The camera of somebody who only watches. It flies freely, or goes along with a runner.
// It stops at everything that stands still, also at the unseen limits for runners and its own, so it never looks at a map from behind its walls.
// It passes whatever the machine moves: a door, a deck or a mirror would push it or lock it in.
import type { Level } from '../map/contract.ts'
import type { Frame } from '../net/client.ts'
import type { View } from '../render/engine.ts'
import { zoomOf } from '../sim/hands.ts'
import { ANGLE, clamp } from '../sim/math.ts'
import { Blocks, SolidSet, clearTrace, createTrace } from '../sim/solids.ts'
import { Button, type GameEvent, type Runner } from '../sim/types.ts'
import { Input } from './input.ts'
import { spare, type Preferences } from './preferences.ts'

const feel = {
  /** Metres a second at the start, the least and the most, and what one notch of the wheel changes. */
  speed: 9, slowest: 1.5, fastest: 60, notch: 1.25,
  /** How quickly it takes up speed and loses it, in parts a second. */
  soft: 7,
  /** Metres that a wall, a floor or a ceiling keeps from it. */
  room: 0.15,
  /** The height where its sky ends, and how far it goes under the lowest place where a runner starts or finds something. Beyond that the walls of a map may leave a way out. */
  sky: 26, under: 2,
  /** Metres over the eyes of a runner at the start. No deck lifts anybody that high. */
  above: 7.5,
  /** Behind a runner: how far, how high over the eyes, and the way out from a wall and the turn, in parts a second. */
  back: 3.2, over: 0.35, out: 4, turn: 14,
  /** Seconds to forget most of a stair, and to look through the sight. As for the own eyes. */
  settle: 0.055, zoom: 0.035,
}
const whole = Math.PI * 2
const place = () => ({ x: 0, y: 0, z: 0 })
/** What it knows of each runner, also of those whom nobody picked yet: one who is picked in the air or after a fall has a place where a flight may go on. */
const follow = () => ({
  /** Their eyes. `lies`: they fell, on this part of the machine or on -1, and there. */
  head: place(), there: place(), lies: false, carrier: -1,
  /** The last place of these eyes where a flight may go on, if there is one. */
  safe: place(), known: false,
})
type Follow = ReturnType<typeof follow>

/** Mouse and keys of a viewer. Flying uses the keys of a runner. Numbers pick one, and H stands for nothing in the settings. */
export class DroneInput extends Input {
  /** Since the last picture: the runner asked for, or -1, the notches of the wheel, and whether the screen should change between full and empty. */
  pick = -1
  notches = 0
  clean = false

  private own(code: string): string | undefined {
    return spare(this.preferences, code) ? /^(Digit[1-8]|KeyH)$/.exec(code)?.[0] : undefined
  }
  override uses(code: string) { return !!this.own(code) || super.uses(code) }
  override press(at: number, code: string, down: boolean) {
    const own = this.own(code), action = this.preferences.actions.get(code)
    if (down && own) { if (own === 'KeyH') this.clean = !this.clean; else this.pick = Number(own[5]) - 1 }
    if (down && action === 'nextTool') this.notches--
    if (down && action === 'previousTool') this.notches++
    return !!own || super.press(at, code, down)
  }
  /** Takes what came in since the last picture. */
  asked() {
    const { pick, notches } = this
    this.pick = -1; this.notches = 0
    return { pick, notches }
  }
}

/** `start` is where the eyes of a runner would be. */
export function createDrone(level: Level, input: DroneInput, start: { x: number; y: number; z: number; yaw: number }) {
  const view: View = { ...start, pitch: -0.4, roll: 0, fov: 1.8, zoom: 1 }, velocity = { x: 0, y: 0, z: 0 }, hit = createTrace()
  const still = new SolidSet([...level.solids, ...level.limits ?? []]), { room, sky } = feel, { min, max } = level
  const floor = Math.min(...[...level.spawns, ...level.items].map(({ at }) => at[1])) - feel.under
  let speed = feel.speed, watching = -1, inside = true, moved = true, back = 0, offset = 0
  const all: Follow[] = []
  /** Where the last flight ended, or whoever it went along with before was last in a good place. */
  const left = place()
  const look = () => input.face(Math.round(view.yaw / ANGLE), Math.round(view.pitch / ANGLE))
  look()
  begin()

  function begin() {
    view.x = start.x; view.y = start.y; view.z = start.z
    move(0, feel.above, 0)
  }

  /** Whether it is in something that stands still. */
  function stuck({ x, y, z }: { x: number; y: number; z: number } = view) {
    still.sweep(clearTrace(hit), x, y, z, x, y, z, room, room, room, Blocks.all)
    return hit.inside
  }

  /** Goes as far as there is room and then along the wall. Whatever it meets takes that part of the speed. */
  function move(x: number, y: number, z: number) {
    for (let i = 0; i < 4; i++) {
      x = clamp(view.x + x, min[0], max[0]) - view.x; y = clamp(view.y + y, floor, sky) - view.y; z = clamp(view.z + z, min[2], max[2]) - view.z
      still.sweep(clearTrace(hit), view.x, view.y, view.z, view.x + x, view.y + y, view.z + z, room, room, room, Blocks.all)
      const { nx, ny, nz, t } = hit, was = { x: view.x, y: view.y, z: view.z }
      view.x += x * t; view.y += y * t; view.z += z * t
      // A sweep that grazes an edge may end a hair inside, and from there the next one would go through.
      if (stuck()) { Object.assign(view, was); return }
      if (t === 1) return
      const rest = (x * nx + y * ny + z * nz) * (1 - t), into = Math.min(0, velocity.x * nx + velocity.y * ny + velocity.z * nz)
      x = x * (1 - t) - nx * rest; y = y * (1 - t) - ny * rest; z = z * (1 - t) - nz * rest
      velocity.x -= nx * into; velocity.y -= ny * into; velocity.z -= nz * into
    }
  }

  /** Whoever is nearest to the middle of the picture, for a click in free flight. */
  function aimed({ runners }: Frame): number {
    let best = -Infinity, found = -1
    const flat = Math.cos(view.pitch)
    for (const r of runners) {
      const x = r.x - view.x, y = r.y + 1 - view.y, z = r.z - view.z, far = Math.hypot(x, y, z) || 1
      const part = (Math.sin(view.pitch) * y - (Math.sin(view.yaw) * x + Math.cos(view.yaw) * z) * flat) / far
      if (r.alive && part > best) { best = part; found = r.slot }
    }
    return found
  }
  /** The next living one in this direction, or the same one if nobody else lives. */
  function beside({ runners }: Frame, way: number): number {
    for (let i = 1, n = runners.length; i < n; i++) {
      const slot = (watching + way * i + n) % n
      if (runners[slot].alive) return slot
    }
    return watching
  }
  function watch(slot: number) {
    if (slot < 0 || slot === watching) return
    const { x, y, z } = watching >= 0 && all[watching].known ? all[watching].safe : watching < 0 ? view : left
    left.x = x; left.y = y; left.z = z
    watching = slot
    back = offset = 0
  }

  /** Finds the eyes of this runner. Whoever fell on a part of the machine goes along with it, and one that comes down on them lifts the picture over itself. */
  function find(r: Frame['runners'][number], { space }: Frame) {
    const f = all[r.slot] ??= follow(), { head, there, safe } = f, was = { x: head.x, y: head.y, z: head.z }
    head.x = r.x; head.y = r.y + r.eye; head.z = r.z
    if (r.alive) f.lies = false
    else {
      if (!f.lies) {
        space.sweep(hit, r.x, r.y + 0.5, r.z, r.x, r.y - 0.6, r.z, 0.2, 0.2, 0.2, Blocks.runners)
        f.carrier = hit.inside ? -1 : hit.mover
      }
      if (f.carrier >= 0) {
        const pose = space.machine.poses[f.carrier], c = Math.cos(pose.yaw), s = Math.sin(pose.yaw)
        if (!f.lies) { const x = head.x - pose.x, z = head.z - pose.z; there.x = c * x - s * z; there.y = head.y - pose.y; there.z = c * z + s * x }
        head.x = pose.x + c * there.x + s * there.z; head.y = pose.y + there.y; head.z = pose.z + c * there.z - s * there.x
      }
      f.lies = true
      const full = (y: number) => space.sweep(hit, head.x, y, head.z, head.x, y, head.z, room, room, room, Blocks.all).inside
      let low = head.y, high = low
      while (full(high) && hit.mover >= 0 && high < sky) high += 0.25
      if (high > low && !full(high)) {
        low = high - 0.25
        for (let i = 0; i < 6; i++) { const y = (low + high) / 2; if (full(y)) low = y; else high = y }
        head.y = high
      }
    }
    // Runners get to places that a flight does not, and from there it would find no way back.
    const { x, y, z } = head
    if (x < min[0] || x > max[0] || y < floor || y > sky || z < min[2] || z > max[2] || stuck(head)) return
    if (!r.grounded) {
      // In the air only on a free way from the last place. At the start, and after a leap to another life or round, over a floor or a deck, or as the game just put them there.
      hit.t = 0
      if (f.known) still.sweep(clearTrace(hit), safe.x, safe.y, safe.z, x, y, z, room, room, room, Blocks.all)
      const way = hit.t === 1, here = !f.known || Math.hypot(x - was.x, y - was.y, z - was.z) > 3
      if (!way && !(here && (!r.vy || space.sweep(hit, x, y, z, x, y - 6, z, room, room, room, Blocks.all).t < 1))) return
    }
    safe.x = x; safe.y = y; safe.z = z; f.known = true
  }

  function fly(wish: { yaw: number; pitch: number; forward: number; right: number; buttons: number }, dt: number) {
    view.yaw = wish.yaw * ANGLE; view.pitch = wish.pitch * ANGLE
    const s = Math.sin(view.yaw), c = Math.cos(view.yaw), flat = Math.cos(view.pitch)
    const up = +!!(wish.buttons & Button.jump) - +!!(wish.buttons & Button.slide)
    const x = -s * flat * wish.forward + c * wish.right, y = Math.sin(view.pitch) * wish.forward + up, z = -c * flat * wish.forward - s * wish.right
    const size = speed / Math.max(1, Math.hypot(x, y, z)), left = Math.exp(-feel.soft * dt)
    const way = (axis: 'x' | 'y' | 'z', wanted: number) => {
      const more = velocity[axis] - wanted
      velocity[axis] = wanted + more * left
      return wanted * dt + more * (1 - left) / feel.soft
    }
    move(way('x', x * size), way('y', y * size), way('z', z * size))
  }

  /** From behind, and around the body of whoever fell. A wall brings the picture closer at once, and it goes back slowly. */
  function trail(r: Runner, { space }: Frame, dt: number) {
    const { head } = all[r.slot]
    const part = back ? 1 - Math.exp(-feel.turn * dt) : 1, angle = r.yaw * ANGLE - view.yaw
    if (r.alive) {
      view.yaw += (angle - Math.round(angle / whole) * whole) * part
      view.pitch += (r.pitch * ANGLE * 0.8 - 0.1 - view.pitch) * part
    } else view.pitch += (-0.35 - view.pitch) * (1 - Math.exp(-3 * dt))
    const flat = Math.cos(view.pitch), x = Math.sin(view.yaw) * flat, y = -Math.sin(view.pitch), z = Math.cos(view.yaw) * flat
    const high = head.y + offset
    const top = high + feel.over * space.sweep(hit, head.x, high, head.z, head.x, high + feel.over, head.z, room, room, room, Blocks.all).t
    let free = feel.back * space.sweep(hit, head.x, top, head.z, head.x + x * feel.back, top + y * feel.back, head.z + z * feel.back, room, room, room, Blocks.all).t
    // Under a low ceiling and over the floor it goes on level, or it would end in the head of whoever it follows.
    const bend = free, rest = feel.back - free
    if (hit.ny) free += rest * space.sweep(hit, head.x + x * free, top + y * free, head.z + z * free, head.x + x * feel.back, top + y * free, head.z + z * feel.back, room, room, room, Blocks.all).t
    back = Math.min(free, back ? back + (feel.back - back) * (1 - Math.exp(-feel.out * dt)) : r.alive ? feel.back : 1.2)
    view.x = head.x + x * back; view.y = top + y * Math.min(back, bend); view.z = head.z + z * back
  }

  return {
    view, velocity,
    event(e: GameEvent) { if (e.type === 'step' && e.slot === watching) offset -= e.rise },
    /** Moves the picture up to the moment `now`, as the hand wants it. */
    update(frame: Frame, now: number, { fov }: Preferences): View {
      const wish = input.take(now), { pressed } = input, { pick, notches } = input.asked(), dt = Math.min(0.1, frame.dt)
      view.fov = fov * Math.PI / 180
      if (pick >= 0) { if (pick < frame.runners.length) watch(pick) }
      else if (pressed & Button.fire) watch(watching < 0 ? aimed(frame) : beside(frame, 1))
      else if (pressed & Button.alt) watch(watching < 0 ? aimed(frame) : beside(frame, -1))
      // A key that was down before does not count, or nobody could pick a runner in flight.
      const moves = !!(wish.forward || wish.right), leaves = moves && !moved && watching >= 0
      moved = moves
      for (const r of frame.runners) find(r, frame)
      if (leaves) {
        const { known, safe } = all[watching]
        watching = -1
        velocity.x = velocity.y = velocity.z = 0
        // As near to the picture as a flight gets from the last good place.
        const { x, y, z } = view
        Object.assign(view, known ? safe : left)
        if (known) move(x - safe.x, y - safe.y, z - safe.z)
        look()
        Object.assign(wish, input.aim())
      } else if (watching >= 0 && pressed & Button.jump) { inside = !inside; back = 0 }
      if (watching < 0) speed = clamp(speed * feel.notch ** notches, feel.slowest, feel.fastest)
      offset = clamp(offset * Math.exp(-dt / feel.settle), -0.7, 0.7)
      const r = frame.runners[watching] as Runner | undefined, eyes = !!r?.alive && inside
      view.zoom += ((eyes ? zoomOf(r) : 1) - view.zoom) * (1 - Math.exp(-dt / feel.zoom))
      if (!r) fly(wish, dt)
      else {
        if (eyes) { view.x = r.x; view.y = r.y + r.eye + offset; view.z = r.z; view.yaw = r.yaw * ANGLE; view.pitch = r.pitch * ANGLE; back = 0 }
        else trail(r, frame, dt)
        velocity.x = r.vx; velocity.y = r.vy; velocity.z = r.vz
      }
      return view
    },
    /** Slot of the runner whom the picture goes along with, or -1. */
    get watching() { return watching },
    /** Slot of the runner through whose eyes it looks, or -1. Ask after `update` with the same frame. */
    eyes: (frame: Frame) => inside && frame.runners[watching]?.alive ? watching : -1,
    get speed() { return speed },
  }
}
export type Drone = ReturnType<typeof createDrone>
