// Follows everything that flies from picture to picture. It finds the exact corner of a bounce between two pictures,
// and lets a path begin at the mouth of the tool although the simulation starts it at the eye. No three.js, so it can be tested.
import { flight } from '../../sim/projectiles.ts'
import { DT, move } from '../../sim/tuning.ts'
import type { Projectile, ProjectileKind } from '../../sim/types.ts'

export interface Track {
  id: number
  kind: ProjectileKind
  owner: number
  seq: number
  index: number
  /** Where it is drawn. */
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  /** Where the simulation has it. */
  px: number; py: number; pz: number
  /** Way from the true path to the drawn one at the mouth of the tool. */
  ox: number; oy: number; oz: number
  /** Metres flown, and seconds since it appeared. */
  far: number
  born: number
  time: number
  age: number
  stuck: number
  bounces: number
  seen: number
  /** Start of the open piece of its trail, and the place of that piece in the ribbons. */
  sx: number; sy: number; sz: number; st: number; along: number
  piece: number
}

export interface Follower {
  begin(track: Track): void
  /** It turned at a point, a moment ago. `n` is the direction of the push. */
  corner(track: Track, x: number, y: number, z: number, time: number, nx: number, ny: number, nz: number): void
  move(track: Track): void
  end(track: Track): void
}

/** Metres over which the drawn path runs into the true one. */
const MERGE = 7

export class Tracks {
  readonly all: Track[] = []
  private readonly spare: Track[] = []
  private readonly follower: Follower
  private readonly mouth: (slot: number, out: { x: number; y: number; z: number }) => void
  private readonly at = { x: 0, y: 0, z: 0 }
  private round = 0

  constructor(follower: Follower, mouth: (slot: number, out: { x: number; y: number; z: number }) => void) {
    this.follower = follower
    this.mouth = mouth
  }

  follow(projectiles: readonly Projectile[], time: number): void {
    this.round++
    for (const p of projectiles) {
      let track = this.find(p)
      if (!track) track = this.start(p, time)
      else this.advance(track, p, time)
      track.seen = this.round
    }
    for (let i = this.all.length - 1; i >= 0; i--) {
      const track = this.all[i]!
      if (track.seen === this.round) continue
      this.follower.end(track)
      this.all[i] = this.all[this.all.length - 1]!
      this.all.pop()
      this.spare.push(track)
    }
  }

  /** The same one as before, also when the authority has replaced a predicted one under another number. */
  private find(p: Projectile): Track | undefined {
    let twin: Track | undefined
    for (const track of this.all) {
      if (track.seen === this.round) continue
      if (track.id === p.id && track.kind === p.kind) return track
      if (p.seq >= 0 && track.seq === p.seq && track.owner === p.owner && track.kind === p.kind && track.index === p.index) twin = track
    }
    return twin
  }

  private start(p: Projectile, time: number): Track {
    const track = this.spare.pop() ?? {} as Track
    // The path as it was at the eye, a few steps back.
    const lived = Math.min(p.age, 24) * DT
    const ex = p.x - p.vx * lived, ey = p.y - p.vy * lived, ez = p.z - p.vz * lived
    const { at } = this
    at.x = ex; at.y = ey; at.z = ez
    if (p.stuck === -1 && p.age < 24) this.mouth(p.owner, at)
    let ox = at.x - ex, oy = at.y - ey, oz = at.z - ez
    // A mouth that far away belongs to another picture.
    if (ox * ox + oy * oy + oz * oz > 4) ox = oy = oz = 0
    const speed = Math.hypot(p.vx, p.vy, p.vz), far = speed * lived
    Object.assign(track, {
      id: p.id, kind: p.kind, owner: p.owner, seq: p.seq, index: p.index, vx: p.vx, vy: p.vy, vz: p.vz, px: p.x, py: p.y, pz: p.z,
      ox, oy, oz, far, born: time - lived, time, age: p.age, stuck: p.stuck, bounces: p.bounces, seen: this.round,
      sx: ex + ox, sy: ey + oy, sz: ez + oz, st: time - lived, along: 0, piece: -1,
    })
    this.draw(track)
    this.all.push(track)
    this.follower.begin(track)
    this.follower.move(track)
    return track
  }

  private advance(track: Track, p: Projectile, time: number): void {
    const dt = Math.max(1e-4, time - track.time)
    const pull = p.stuck === -1 && track.stuck === -1 ? move.gravity * flight[p.kind].gravity : 0
    const steps = Math.max(0, p.age - track.age) * DT, fall = pull * steps
    const dx = p.vx - track.vx, dy = p.vy - (track.vy - fall), dz = p.vz - track.vz
    const turned = Math.hypot(dx, dy, dz)
    if (p.stuck === -1 && track.stuck === -1 && turned > 1.5 + fall * 0.5) {
      const way = corner(track.px, track.py, track.pz, track.vx, track.vy, track.vz, p.x, p.y, p.z, p.vx, p.vy, p.vz)
      const speed = Math.hypot(track.vx, track.vy, track.vz) || 1, part = way / speed, k = this.lead(track)
      track.x = track.px + track.vx * part + k * track.ox
      track.y = track.py + track.vy * part + k * track.oy
      track.z = track.pz + track.vz * part + k * track.oz
      const when = track.time + Math.min(dt, part)
      track.ox = track.oy = track.oz = 0
      this.follower.corner(track, track.x, track.y, track.z, when, dx / turned, dy / turned, dz / turned)
    }
    track.far += Math.hypot(p.x - track.px, p.y - track.py, p.z - track.pz)
    track.id = p.id; track.seq = p.seq; track.owner = p.owner; track.index = p.index
    track.px = p.x; track.py = p.y; track.pz = p.z; track.vx = p.vx; track.vy = p.vy; track.vz = p.vz
    track.age = p.age; track.stuck = p.stuck; track.bounces = p.bounces; track.time = time
    this.draw(track)
    this.follower.move(track)
  }

  private lead(track: Track): number {
    const left = Math.max(0, 1 - track.far / MERGE)
    return left * left
  }

  private draw(track: Track): void {
    const k = this.lead(track)
    track.x = track.px + track.ox * k; track.y = track.py + track.oy * k; track.z = track.pz + track.oz * k
  }
}

/** Metres that something went on its old way before it turned into the new one, between two pictures. */
export function corner(ax: number, ay: number, az: number, avx: number, avy: number, avz: number, bx: number, by: number, bz: number, bvx: number, bvy: number, bvz: number): number {
  const a = Math.hypot(avx, avy, avz), b = Math.hypot(bvx, bvy, bvz)
  if (a < 1e-3) return 0
  const ux = avx / a, uy = avy / a, uz = avz / a
  const dx = bx - ax, dy = by - ay, dz = bz - az, along = Math.max(0, dx * ux + dy * uy + dz * uz)
  if (b < 1e-3) return along
  const wx = bvx / b, wy = bvy / b, wz = bvz / b
  // Where both lines come closest.
  const d = ux * wx + uy * wy + uz * wz, flat = 1 - d * d
  if (flat < 1e-3) return along
  return Math.max(along, (dx * ux + dy * uy + dz * uz - d * (dx * wx + dy * wy + dz * wz)) / flat)
}
