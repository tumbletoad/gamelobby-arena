import type { Level, Machine } from '../map/contract.ts'
import type { Vec } from '../sim/math.ts'
import { Blocks, createTrace, type Solid, type Surface } from '../sim/solids.ts'
import { Space } from '../sim/space.ts'

/** How a surface answers. `soak`: share of the energy it keeps in the bands of `bands`. `rough`: share it scatters. `edge`: Hz above which a single reflection gets dull. */
export const surfaces: Record<Surface, { soak: number[]; rough: number; edge: number }> = {
  concrete: { soak: [.03, .04, .05, .08], rough: .3, edge: 7200 },
  tile:     { soak: [.02, .02, .03, .05], rough: .12, edge: 11000 },
  iron:     { soak: [.09, .05, .04, .05], rough: .3, edge: 9000 },
  grate:    { soak: [.5, .5, .5, .5], rough: .8, edge: 5000 },
  stone:    { soak: [.04, .06, .08, .13], rough: .6, edge: 4600 },
  sand:     { soak: [.2, .45, .6, .7], rough: .7, edge: 1700 },
  wood:     { soak: [.15, .1, .08, .1], rough: .3, edge: 4200 },
  glass:    { soak: [.2, .07, .04, .04], rough: .08, edge: 9500 },
  rubber:   { soak: [.06, .2, .35, .45], rough: .2, edge: 1900 },
}

interface Face { nx: number; ny: number; nz: number; d: number; solid: Solid; mover: number; gain: number; edge: number }
/** One reflection off a wall: how far the sound came, from which side it arrives (a unit vector from the ear), how much is left. */
export interface Bounce { length: number; x: number; y: number; z: number; gain: number; edge: number }

/** Area of the face that the planes of a solid leave of one of them. */
function area(solid: Solid, face: number) {
  const p = solid.planes, k = face * 4, n = [p[k], p[k + 1], p[k + 2]], d = p[k + 3]
  const side = Math.abs(n[1]) < .9 ? [0, 1, 0] : [1, 0, 0]
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const u = cross(side, n), m = Math.hypot(...u)
  for (let i = 0; i < 3; i++) u[i] /= m
  const v = cross(n, u), R = 400
  let shape = [[-R, -R], [R, -R], [R, R], [-R, R]].map(([a, b]) => [0, 1, 2].map(i => n[i] * d + u[i] * a + v[i] * b))
  for (let j = 0; j < solid.faces && shape.length; j++) {
    if (j === face) continue
    const q = j * 4, over = (c: number[]) => c[0] * p[q] + c[1] * p[q + 1] + c[2] * p[q + 2] - p[q + 3]
    shape = shape.flatMap((a, i) => {
      const b = shape[(i + 1) % shape.length], x = over(a), y = over(b), cut = a.map((w, l) => w + (b[l] - w) * x / (x - y))
      return x <= 0 ? y <= 0 ? [b] : [cut] : y <= 0 ? [cut, b] : []
    })
  }
  let sum = 0
  for (let i = 1; i < shape.length - 1; i++) {
    const to = (c: number[]) => c.map((w, l) => w - shape[0][l])
    sum += Math.hypot(...cross(to(shape[i]), to(shape[i + 1]))) / 2
  }
  return sum
}

/** What sound meets in a level. A pane stops it and a grate lets it through, the other way round than for eyes. */
export class Shape {
  readonly space: Space
  /** The same level for eyes, with every solid in it. */
  private readonly eyes: Space
  private readonly faces: Face[] = []
  private readonly line = createTrace()

  constructor(level: Level) {
    const solid = (s: Solid) => (s.blocks & ~Blocks.runners) !== 0 && s.surface !== 'grate'
    this.space = new Space({ ...level, solids: level.solids.filter(solid), movers: level.movers.map(m => ({ ...m, solids: m.solids.filter(solid) })) })
    this.eyes = new Space(level)
    const add = (solids: Solid[], mover: number) => {
      for (const s of solids) for (let i = 0; i < s.faces; i++) {
        if (area(s, i) < 5) continue
        const [nx, ny, nz, d] = s.planes.slice(i * 4), { soak, rough, edge } = surfaces[s.surface]
        this.faces.push({ nx, ny, nz, d, solid: s, mover, gain: Math.sqrt((1 - soak[1]) * (1 - .6 * rough)), edge })
      }
    }
    add(this.space.level.solids, -1)
    this.space.level.movers.forEach((m, i) => add(m.solids, i))
  }

  follow(machine: Machine) {
    for (const { machine: { poses } } of [this.space, this.eyes]) machine.poses.forEach((pose, i) => Object.assign(poses[i], pose))
    for (let i = 0; i < machine.water.length; i++) this.space.machine.water[i] = machine.water[i]
  }

  get moves() { return this.space.level.movers.length > 0 }

  /** Whether a thing at this point stands in the air as the machine is now: in no wall, floor, grating or moving part, and not under water. */
  free({ x, y, z }: Vec) { return this.space.water(x, y, z) <= y && !this.eyes.ray(this.line, x, y, z, x, y, z, Blocks.shots | Blocks.sight).inside }

  /** True when sound gets straight from one point to the other. */
  open(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    return this.space.ray(this.line, ax, ay, az, bx, by, bz, Blocks.shots | Blocks.sight).t === 1
  }

  /** True when the eye sees one point from the other, also through a pane. */
  sees(ax: number, ay: number, az: number, bx: number, by: number, bz: number) { return this.eyes.sees(ax, ay, az, bx, by, bz) }

  /** The strongest first reflections between two points, each checked against everything that stands in between. Mirrors the source in every large face. `late` leaves out what arrives together with the direct sound. */
  bounces(from: Vec, to: Vec, most: number, reach: number, late = .9): Bounce[] {
    const direct = Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z)
    const found: (Bounce & { px: number; py: number; pz: number })[] = []
    for (const f of this.faces) {
      let { nx, nz } = f, d = f.d, px = 0, py = 0, pz = 0
      if (f.mover >= 0) {
        const pose = this.space.machine.poses[f.mover]
        if (pose.yaw) { const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw); [nx, nz] = [c * nx + s * nz, c * nz - s * nx] }
        px = pose.x; py = pose.y; pz = pose.z
        d += nx * px + f.ny * py + nz * pz
      }
      const a = nx * from.x + f.ny * from.y + nz * from.z - d, b = nx * to.x + f.ny * to.y + nz * to.z - d
      if (a < .05 || b < .05) continue
      const ix = from.x - 2 * a * nx - to.x, iy = from.y - 2 * a * f.ny - to.y, iz = from.z - 2 * a * nz - to.z
      const length = Math.sqrt(ix * ix + iy * iy + iz * iz)
      if (length > reach || length - direct < late) continue
      const k = b / (a + b), x = to.x + ix * k, y = to.y + iy * k, z = to.z + iz * k
      // Planes stay in the space of a part that moves.
      let lx = x - px, lz = z - pz
      const ly = y - py, yaw = f.mover >= 0 ? this.space.machine.poses[f.mover].yaw : 0
      if (yaw) { const c = Math.cos(yaw), s = Math.sin(yaw); [lx, lz] = [c * lx - s * lz, s * lx + c * lz] }
      const p = f.solid.planes
      let inside = true
      for (let i = 0; i < f.solid.faces * 4 && inside; i += 4) inside = p[i] * lx + p[i + 1] * ly + p[i + 2] * lz - p[i + 3] < .02
      if (!inside) continue
      found.push({ length, x: ix / length, y: iy / length, z: iz / length, gain: f.gain / length, edge: f.edge,
        px: x + nx * .03, py: y + f.ny * .03, pz: z + nz * .03 })
    }
    found.sort((a, b) => b.gain - a.gain)
    const out: Bounce[] = []
    for (let i = 0, tries = 0; i < found.length && out.length < most && tries < most * 3; i++) {
      const c = found[i]
      // Two solids side by side in one plane are one wall.
      if (out.some(o => Math.abs(o.length - c.length) < .1 && o.x * c.x + o.y * c.y + o.z * c.z > .99)) continue
      tries++
      if (this.open(from.x, from.y, from.z, c.px, c.py, c.pz) && this.open(c.px, c.py, c.pz, to.x, to.y, to.z)) out.push(c)
    }
    return out
  }
}
