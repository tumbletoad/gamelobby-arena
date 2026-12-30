// What belongs to the mouth of a tool stays there: flash, collar, light and the first smoke ride on it through recoil, steps and turns.
// Smoke lets go after its first moments and then drifts with the speed that the runner had.
import { Vector3 } from 'three/webgpu'
import type { Frame } from '../../net/client.ts'
import { aim, ANGLE } from '../../sim/math.ts'
import { Blocks, createTrace } from '../../sim/solids.ts'
import type { View } from '../engine.ts'
import type { Kit, Shine } from './kit.ts'
import { random, type Light3 } from './looks.ts'
import type { SpriteLook } from './sprites.ts'

/** The light of a shot: power, reach in metres and seconds, by day and in the dark. */
export interface Shining { color: string; day: Strength; dark: Strength }
type Strength = readonly [power: number, reach: number, life: number]
/** Metres or metres per second: ahead of the tool, to its right, and up. */
export type Along = readonly [ahead: number, right: number, up: number]
/** Seconds that smoke stays with the mouth. */
export const CLING = 0.06

interface Rider {
  slot: number
  kind: 'sprite' | 'ring' | 'light'
  index: number
  born: number
  /** When it lets go, and when it is over. */
  free: number
  until: number
  at: [number, number, number]
  speed: [number, number, number]
  drag: number
  light: Shine | null
}
/** The mouth of a tool in this picture: where it is, its three directions and how fast its runner goes. */
interface Mouth { drawn: number; there: boolean; at: Vector3; ax: number; ay: number; az: number; rx: number; rz: number; vx: number; vy: number; vz: number }

/** The one light of a tool that fires fast. It comes with the first shot, breathes with the next ones and goes after the last. */
interface Glow { light: Shine | null; at: Vector3; far: number; power: number; /** Share of the power: now, and where the room and the eye want it. */ level: number; room: number; shot: number; drawn: number }
/** Seconds in which a glow rises after a shot, how fast it does so, and how fast it falls. Seven shots a second melt into one light with a soft pulse. */
const RISE = 0.05, UP = 0.022, DOWN = 0.26
/** Metres. A wall nearer to a light than this gets no more light than it would from here, so it never burns white. */
const CLOSE = 0.9

const mix = (a: number, b: number, k: number) => a + (b - a) * k
const spot = new Vector3(), ahead = { x: 0, y: 0, z: 0 }

export class Mouths {
  private readonly kit: Kit
  private readonly mouths: Mouth[]
  private readonly riders: Rider[] = Array.from({ length: 512 }, () => ({ slot: 0, kind: 'sprite', index: 0, born: 0, free: 0, until: -Infinity, at: [0, 0, 0], speed: [0, 0, 0], drag: 0, light: null }))
  private readonly glows: Glow[]
  private readonly trace = createTrace()
  private next = 0
  private count = 0

  constructor(kit: Kit) {
    this.kit = kit
    this.mouths = kit.wears.map(() => ({ drawn: -1, there: false, at: new Vector3(), ax: 0, ay: 0, az: -1, rx: 1, rz: 0, vx: 0, vy: 0, vz: 0 }))
    this.glows = kit.wears.map(() => ({ light: null, at: new Vector3(), far: 0, power: 0, level: 0, room: 1, shot: -Infinity, drawn: 0 }))
  }

  /** Reads where a mouth is. The own one looks where the picture looks. */
  private read(slot: number, frame: Frame, view?: View): Mouth {
    const mouth = this.mouths[slot]!, r = frame.runners.find(one => one.slot === slot)
    mouth.there = r !== undefined && r.alive
    if (!r) return mouth
    this.kit.options.muzzle(slot, mouth.at)
    if (view && slot === this.kit.options.self) aim(view.yaw / ANGLE, view.pitch / ANGLE, ahead)
    else aim(r.yaw, r.pitch, ahead)
    const flat = Math.hypot(ahead.x, ahead.z) || 1
    mouth.ax = ahead.x; mouth.ay = ahead.y; mouth.az = ahead.z; mouth.rx = -ahead.z / flat; mouth.rz = ahead.x / flat
    mouth.vx = r.vx; mouth.vy = r.vy; mouth.vz = r.vz
    return mouth
  }
  /** Call before anything leaves the tool of `slot`. */
  open(slot: number, frame: Frame): void { this.read(slot, frame) }

  /** A sprite at the mouth. It rides for `hold` seconds, its whole life if left out. */
  sprite(slot: number, look: SpriteLook, at: Along, speed: Along, scale = 1, hold = Infinity): void {
    const m = this.mouths[slot]!, { sprites } = this.kit, index = sprites.add(look, 0, 0, 0, 0, 0, 0, scale), d = sprites.pool.data, row = index * sprites.pool.stride
    const rider = this.ride(slot, 'sprite', index, d[row + 3]!, d[row + 7]!, hold)
    rider.at[0] = at[0]; rider.at[1] = at[1]; rider.at[2] = at[2]
    rider.speed[0] = speed[0]; rider.speed[1] = speed[1]; rider.speed[2] = speed[2]
    rider.drag = d[row + 10]!
    this.put(rider, m)
  }

  /** Many at once in a cone ahead. `spread` 0 is a line, 1 a half sphere. */
  spray(slot: number, look: SpriteLook, count: number, slow: number, fast: number, spread: number, scale = 1, hold = CLING): void {
    for (let i = 0; i < count; i++) {
      const turn = random() * Math.PI * 2, wide = Math.sqrt(random()) * spread, s = (slow + (fast - slow) * random()) / Math.hypot(1, wide)
      this.sprite(slot, look, [0, 0, 0], [s, s * wide * Math.cos(turn), s * wide * Math.sin(turn)], scale, hold)
    }
  }

  /** A collar of pressed air around the way of the shot, `far` metres ahead of the mouth. */
  ring(slot: number, far: number, from: number, to: number, life: number, line: number, color: Light3, after = 0): void {
    const { rings } = this.kit, index = rings.add('air', 0, 0, 0, 0, 0, 1, from, to, life, line, color, 0, after)
    const rider = this.ride(slot, 'ring', index, this.kit.time, life + after, Infinity)
    rider.at[0] = far; rider.at[1] = rider.at[2] = 0
    this.put(rider, this.mouths[slot]!)
  }

  /** The light of a shot on everything around, `far` metres ahead or half way to a nearer wall. */
  light(slot: number, far: number, { color, day, dark }: Shining): void {
    const m = this.mouths[slot]!, free = this.clear(m, far), { x, y, z } = spot.set(m.at.x + m.ax * free, m.at.y + m.ay * free, m.at.z + m.az * free)
    const room = this.room(slot, x, y, z)
    if (!room) return
    const k = this.kit.dark(x, y, z), life = mix(day[2], dark[2], k)
    const light = this.kit.flash(x, y, z, color, mix(day[0], dark[0], k) * room, mix(day[1], dark[1], k), life), rider = this.ride(slot, 'light', 0, this.kit.time, life, Infinity)
    rider.at[0] = free; rider.at[1] = rider.at[2] = 0; rider.light = light
  }

  /** The same for a tool that fires many times a second: one light that breathes instead of a new one for every shot. */
  glow(slot: number, far: number, { color, day, dark }: Shining): void {
    const m = this.mouths[slot]!, glow = this.glows[slot]!, { time } = this.kit
    glow.far = this.clear(m, far); glow.shot = time
    glow.at.set(m.at.x + m.ax * glow.far, m.at.y + m.ay * glow.far, m.at.z + m.az * glow.far)
    const { x, y, z } = glow.at, room = this.room(slot, x, y, z), k = this.kit.dark(x, y, z), power = mix(day[0], dark[0], k)
    glow.room = room
    if (!glow.light) {
      if (!room) return
      glow.level = 0; glow.drawn = time
      glow.light = this.kit.flash(x, y, z, color, power, mix(day[1], dark[1], k), Infinity)
    }
    glow.power = power * (this.kit.calm.quiet ? 0.5 : 1)
  }

  /** Metres ahead of a mouth for a light that would like to stand `far` ahead. */
  private clear(m: Mouth, far: number): number {
    const reach = far * 2
    this.kit.space.ray(this.trace, m.at.x, m.at.y, m.at.z, m.at.x + m.ax * reach, m.at.y + m.ay * reach, m.at.z + m.az * reach, Blocks.shots)
    return this.trace.inside ? 0 : this.trace.t * far
  }
  /** Share of its power that a light may have here. 0 where nobody would see it. */
  private room(slot: number, x: number, y: number, z: number): number {
    const near = this.kit.room(x, y, z, CLOSE), least = 0.05
    return near || slot === this.kit.options.self ? (near * near + least) / (CLOSE * CLOSE + least) : 0
  }

  private ride(slot: number, kind: Rider['kind'], index: number, born: number, life: number, hold: number): Rider {
    const rider = this.riders[this.next]!
    this.next = (this.next + 1) % this.riders.length
    this.count = Math.min(this.riders.length, this.count + 1)
    rider.slot = slot; rider.kind = kind; rider.index = index; rider.born = born; rider.until = born + life; rider.free = born + hold; rider.light = null
    return rider
  }

  /** Call once per picture, after hands and bodies have moved. */
  update(frame: Frame, view: View): void {
    const { time } = this.kit
    for (let i = 0; i < this.count; i++) {
      const rider = this.riders[i]!
      if (time >= rider.until) continue
      const m = this.mouths[rider.slot]!
      if (m.drawn !== time) { m.drawn = time; this.read(rider.slot, frame, view) }
      if (time >= rider.free || !m.there) { this.release(rider, m, time); rider.until = -Infinity }
      else this.put(rider, m)
    }
    for (const [slot, glow] of this.glows.entries()) {
      if (!glow.light) continue
      const m = this.mouths[slot]!, dt = time - glow.drawn, rises = time - glow.shot < RISE
      if (m.drawn !== time) { m.drawn = time; this.read(slot, frame, view) }
      glow.drawn = time
      glow.level += ((rises ? glow.room : 0) - glow.level) * (1 - Math.exp(-dt / (rises ? UP : DOWN)))
      if (!m.there || (!rises && glow.level < 0.01)) { glow.light.end(); glow.light = null; continue }
      glow.light.move(glow.at.set(m.at.x + m.ax * glow.far, m.at.y + m.ay * glow.far, m.at.z + m.az * glow.far))
      glow.light.dim(glow.power * glow.level)
    }
  }

  private put({ kind, index, at, speed, light }: Rider, m: Mouth): void {
    const x = m.at.x + m.ax * at[0] + m.rx * at[1], y = m.at.y + m.ay * at[0] + at[2], z = m.at.z + m.az * at[0] + m.rz * at[1]
    if (kind === 'light') { light?.move(spot.set(x, y, z)); return }
    const { pool } = kind === 'sprite' ? this.kit.sprites : this.kit.rings, d = pool.data, row = index * pool.stride
    d[row] = x; d[row + 1] = y; d[row + 2] = z
    if (kind === 'ring') { d[row + 4] = m.ax; d[row + 5] = m.ay; d[row + 6] = m.az }
    else { d[row + 4] = m.ax * speed[0] + m.rx * speed[1]; d[row + 5] = m.ay * speed[0] + speed[2]; d[row + 6] = m.az * speed[0] + m.rz * speed[1] }
    pool.touch(index, pool.until)
  }

  /** Smoke goes on from where it is, and takes the speed of the runner along. */
  private release(rider: Rider, m: Mouth, time: number): void {
    if (rider.kind !== 'sprite') return
    if (m.there) this.put(rider, m)
    const { pool } = this.kit.sprites, d = pool.data, row = rider.index * pool.stride
    // What stands in an opening does not fly. It stays where the mouth was.
    if (d[row + 24]! < 0) return
    // The card slows the first speed down by itself, so what comes later has to be larger to arrive as itself.
    const slowed = Math.exp(-rider.drag * (time - rider.born)), went = (1 - slowed) / rider.drag
    for (const [i, v] of [m.vx, m.vy, m.vz].entries()) { d[row + 4 + i]! += v / slowed; d[row + i]! -= v / slowed * went }
    pool.touch(rider.index, pool.until)
  }
}
