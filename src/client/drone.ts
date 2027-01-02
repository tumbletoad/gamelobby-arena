// The camera of somebody who only watches. It flies freely, or goes along with a runner.
// It stops at everything that stands still, also at the unseen limits for runners and its own, so it never looks at a map from behind its walls.
// It passes whatever the machine moves: a door, a deck or a mirror would push it or lock it in.
import type { Level } from '../map/contract.ts'
import type { Frame } from '../net/client.ts'
import type { View } from '../render/engine.ts'
import { zoomOf } from '../sim/hands.ts'
import { ANGLE, clamp } from '../sim/math.ts'
import { Blocks, SolidSet, clearTrace, createTrace } from '../sim/solids.ts'
import { TICK } from '../sim/tuning.ts'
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
type Keys = Input['keys']
interface Place { x: number; y: number; z: number }
const place = (): Place => ({ x: 0, y: 0, z: 0 }), apart = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const ways = [[0, -1, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]] as const
/** Somebody fell here. The host leaves them where they died, and the picture goes along with the part of the machine under them, or -1. `on` is the place of their eyes on it. */
interface Fall extends Place { carrier: number; on: Place }

/** Mouse and keys of a viewer. Flying uses the keys of a runner. Numbers pick one, and H empties the screen, where they stand for nothing else in the settings. */
export class DroneInput extends Input {
  /** Whether the screen is empty. */
  clean = false
  /** Shows the screen or empties it. */
  toggle() { if (this.action('KeyH') === 'KeyH') this.clean = !this.clean }
  protected override action(code: string) { return /^(Digit[1-8]|KeyH)$/.test(code) && spare(this.preferences, code) ? code : super.action(code) }
  // Without its key nobody could bring the screen back.
  override configure(preferences: Preferences) { super.configure(preferences); if (this.action('KeyH') !== 'KeyH') this.clean = false }
}

/** `start` is where the eyes of a runner would be. */
export function createDrone(level: Level, input: DroneInput, start: { x: number; y: number; z: number; yaw: number }) {
  const view: View = { ...start, pitch: -0.4, roll: 0, fov: 1.8, zoom: 1 }, velocity = { x: 0, y: 0, z: 0 }, hit = createTrace()
  const still = new SolidSet([...level.solids, ...level.limits ?? []]), { room, sky } = feel, { min, max } = level
  /** Spots that one search looks at, and that all of them may when somebody is left. */
  const most = 400, each = 100
  const places = [...level.spawns, ...level.items].map(({ at: [x, y, z] }) => ({ x, y: y + 1.2, z }))
  const floor = Math.min(...places.map(p => p.y)) - 1.2 - feel.under
  let speed = feel.speed, watching = -1, inside = true, back = 0, offset = 0
  /** Somebody was chosen whom the picture does not show yet, or another way to see them. */
  let fresh = false
  /** Of every runner, also of those whom nobody picked yet: afterwards nobody can tell what they fell on. */
  const falls: (Fall | undefined)[] = [], head = place()
  const look = () => input.face(Math.round(view.yaw / ANGLE), Math.round(view.pitch / ANGLE), true)
  look()
  begin()

  function begin() {
    view.x = start.x; view.y = start.y; view.z = start.z
    move(0, feel.above, 0)
  }

  /** The nearest spot in the box where it may be at all. */
  function within({ x, y, z }: Place): Place { return { x: clamp(x, min[0], max[0]), y: clamp(y, floor, sky), z: clamp(z, min[2], max[2]) } }

  /** Whether it is in something that stands still. */
  function stuck() {
    const { x, y, z } = view
    still.sweep(clearTrace(hit), x, y, z, x, y, z, room, room, room, Blocks.all)
    return hit.inside
  }

  /** Goes as far as there is room and then along the wall. Whatever it meets takes that part of the speed. */
  function move(x: number, y: number, z: number) {
    for (let i = 0; i < 4; i++) {
      const to = within({ x: view.x + x, y: view.y + y, z: view.z + z })
      x = to.x - view.x; y = to.y - view.y; z = to.z - view.z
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
  function next({ runners }: Frame, way: number): number {
    for (let i = 1, n = runners.length; i < n; i++) {
      const slot = (watching + way * i + n) % n
      if (runners[slot].alive) return slot
    }
    return watching
  }
  function watch(slot: number) {
    if (slot < 0 || slot === watching) return
    watching = slot
    back = offset = 0; fresh = true
  }

  function free(a: Place, b: Place) {
    still.sweep(clearTrace(hit), a.x, a.y, a.z, b.x, b.y, b.z, room, room, room, Blocks.all)
    return !hit.inside && hit.t === 1
  }

  /**
   * Whether a flight finds a way from here to a place of the map. It looks from one spot to the next, first where such a place is near.
   * Behind the walls and under the ground there is none, so it gives up after `limit` spots.
   */
  function open(from: Place, limit: number): boolean {
    const seen = new Set<string>(), spots: (Place & { far: number })[] = []
    const add = (x: number, y: number, z: number) => {
      const key = `${Math.round((x - from.x) * 4)} ${Math.round((y - from.y) * 4)} ${Math.round((z - from.z) * 4)}`
      if (seen.has(key) || apart(within({ x, y, z }), { x, y, z })) return
      seen.add(key)
      let far = Infinity
      for (const p of places) far = Math.min(far, Math.hypot(p.x - x, p.y - y, p.z - z))
      spots.push({ x, y, z, far })
    }
    add(from.x, from.y, from.z)
    for (let i = 0; i < limit && spots.length; i++) {
      const first = spots.reduce((best, s, k) => s.far < spots[best].far ? k : best, 0), [spot] = spots.splice(first, 1)
      if (nearest(spot, 6).some(p => free(spot, p))) return true
      for (const step of [0.75, 4]) for (const [x, y, z] of ways) {
        const to = { x: spot.x + x * step, y: spot.y + y * step, z: spot.z + z * step }
        if (free(spot, to)) add(to.x, to.y, to.z)
      }
    }
    return false
  }
  const nearest = (to: Place, count: number) => [...places].sort((a, b) => apart(a, to) - apart(b, to)).slice(0, count)

  /** A flight begins where the picture is. Runners get to places from where it would find no way back, and on a stair their eyes can be in a roof. Then it begins as near as it gets. */
  function leave() {
    const to = within(view)
    Object.assign(view, to)
    watching = -1
    if (!open(to, most) && !(stuck() && beside(to))) {
      let best = Infinity, at = to
      for (const from of nearest(to, 12)) {
        Object.assign(view, from)
        move(to.x - from.x, to.y - from.y, to.z - from.z)
        const far = apart(view, to)
        if (far < best && !stuck()) { best = far; at = { x: view.x, y: view.y, z: view.z } }
      }
      Object.assign(view, at)
    }
    velocity.x = velocity.y = velocity.z = 0
  }
  /** Out of a roof or a wall, first downwards, where the body is. */
  function beside(to: Place): boolean {
    let searches = most / each
    for (const [x, y, z] of ways) for (const step of [0.25, 0.5, 0.75, 1]) {
      Object.assign(view, { x: to.x + x * step, y: to.y + y * step, z: to.z + z * step })
      if (stuck()) continue
      if (open({ x: view.x, y: view.y, z: view.z }, each)) return true
      if (!--searches) return false
    }
    return false
  }

  /** Remembers what somebody fell on, as long as they lie there. */
  function fell(r: Frame['runners'][number], { space }: Frame) {
    const known = falls[r.slot]
    if (r.alive) falls[r.slot] = undefined
    // Another place is another fall. A page that was out of sight may have missed the whole life between them.
    else if (!known || apart(known, r) > 0.1) {
      space.sweep(hit, r.x, r.y + 0.5, r.z, r.x, r.y - 0.6, r.z, 0.2, 0.2, 0.2, Blocks.runners)
      const carrier = hit.inside ? -1 : hit.mover, on = { x: r.x, y: r.y + r.eye, z: r.z }
      if (carrier >= 0) {
        const pose = space.machine.poses[carrier], c = Math.cos(pose.yaw), s = Math.sin(pose.yaw), x = on.x - pose.x, z = on.z - pose.z
        on.x = c * x - s * z; on.y -= pose.y; on.z = c * z + s * x
      }
      falls[r.slot] = { x: r.x, y: r.y, z: r.z, carrier, on }
    }
  }

  /** Finds the eyes of this runner. Whoever fell on a part of the machine goes along with it, and one that comes down on them lifts the picture over itself. */
  function find(r: Runner, { space }: Frame) {
    const fall = falls[r.slot]
    head.x = r.x; head.y = r.y + r.eye; head.z = r.z
    if (!fall) return
    if (fall.carrier >= 0) {
      const pose = space.machine.poses[fall.carrier], c = Math.cos(pose.yaw), s = Math.sin(pose.yaw), { x, y, z } = fall.on
      head.x = pose.x + c * x + s * z; head.y = pose.y + y; head.z = pose.z + c * z - s * x
    }
    const full = (y: number) => space.sweep(hit, head.x, y, head.z, head.x, y, head.z, room, room, room, Blocks.all).inside
    let low = head.y, high = low
    while (full(high) && hit.mover >= 0 && high < sky) high += 0.25
    if (high > low && !full(high)) {
      low = high - 0.25
      for (let i = 0; i < 6; i++) { const y = (low + high) / 2; if (full(y)) low = y; else high = y }
      head.y = high
    }
  }

  function fly(wish: Keys, dt: number) {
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
  function trail(r: Runner, frame: Frame, dt: number) {
    find(r, frame)
    const { space } = frame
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

  /** What a key does that goes down. One that was down before does nothing, or nobody could pick a runner in flight. */
  function choose(key: string, frame: Frame) {
    const along = watching >= 0
    if (key === 'KeyH') input.toggle()
    else if (key.startsWith('Digit')) { const slot = Number(key[5]) - 1; if (slot < frame.runners.length) watch(slot) }
    else if (key === 'fire' || key === 'alt') watch(along ? next(frame, key === 'fire' ? 1 : -1) : aimed(frame))
    else if (along && key === 'jump') { inside = !inside; back = 0; fresh = true }
    else if (along && /^(forward|back|left|right)$/.test(key)) { leave(); look() }
    else if (!along && key === 'previousTool') speed = Math.min(feel.fastest, speed * feel.notch)
    else if (!along && key === 'nextTool') speed = Math.max(feel.slowest, speed / feel.notch)
  }

  /** Goes on for a while in which no key goes down or up. */
  function go(frame: Frame, keys: Keys, dt: number) {
    offset = clamp(offset * Math.exp(-dt / feel.settle), -0.7, 0.7)
    const r = frame.runners[watching] as Runner | undefined, eyes = !!r?.alive && inside
    view.zoom += ((eyes ? zoomOf(r) : 1) - view.zoom) * (1 - Math.exp(-dt / feel.zoom))
    if (!r) { fly(keys, dt); return }
    if (eyes) { view.x = r.x; view.y = r.y + r.eye + offset; view.z = r.z; view.yaw = r.yaw * ANGLE; view.pitch = r.pitch * ANGLE; back = 0 }
    else trail(r, frame, dt)
    velocity.x = r.vx; velocity.y = r.vy; velocity.z = r.vz
  }

  return {
    view, velocity,
    event(e: GameEvent) { if (e.type === 'step' && e.slot === watching) offset -= e.rise },
    /** Moves the picture up to the moment `now`, from one key to the next and never farther than a step of the match. So the hand does the same at every frame rate. */
    update(frame: Frame, now: number, { fov }: Preferences): View {
      view.fov = fov * Math.PI / 180
      for (const r of frame.runners) fell(r, frame)
      for (let from = now - Math.min(0.1, frame.dt) * 1000, late = 0; ;) {
        const key = input.next(now), until = Math.min(key ?? now, from + 1000 / TICK), last = key === undefined && until === now
        const { keys } = input, { yaw, pitch } = input.take(until, 1, true)
        late += Math.max(0, until - from) / 1000
        from = Math.max(from, until)
        if (watching < 0) { view.yaw = yaw * ANGLE; view.pitch = pitch * ANGLE }
        // Whoever lets go of a runner is left where they saw the picture last, and that runner may be far from there by now. So along with one it waits for the last key.
        if (watching < 0 || fresh || last) { go(frame, keys, late); late = 0; fresh = false }
        for (const down of input.downs) choose(down, frame)
        if (watching < 0) late = 0
        if (last) return view
      }
    },
    /** Slot of the runner whom the picture goes along with, or -1. */
    get watching() { return watching },
    /** Slot of the runner through whose eyes it looks, or -1. Ask after `update` with the same frame. */
    eyes: (frame: Frame) => inside && frame.runners[watching]?.alive ? watching : -1,
    get speed() { return speed },
  }
}
export type Drone = ReturnType<typeof createDrone>
