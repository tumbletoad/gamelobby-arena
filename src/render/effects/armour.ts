// Plates of the armour that come off when somebody falls. Real bodies with a bevel and a back, painted like the runner, that ring on the floor and lie there for a while.
import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh
} from 'three/webgpu'
import { normalLocal, uniform, varying as passed } from 'three/tsl'
import type { Space } from '../../sim/space.ts'
import type { Engine } from '../engine.ts'
import { motion } from '../frame/motion.ts'
import { grain } from '../light/shadow.ts'
import type { LitMaterial } from '../material/lit.ts'
import { noise } from '../tsl.ts'
import { light, type Light3 } from './looks.ts'
import { attribute, cross, float, Fn, mix, positionGeometry, screenSize, varyingProperty, vec2, vec3, vec4, type N } from './nodes.ts'
import { tumble, tumbler, type Mould, type Tumbler } from './tumble.ts'

/** Taken from the outlines of the real armour in tools/forge/runner/armour.py: a plate of the shoulder, the shin with its notch, and a strip of the chest. */
export type Plate = 'shoulder' | 'shin' | 'strip'

interface Cut {
  /** Upper and lower border from left to right, in metres. Both have the same number of points. */
  top: readonly (readonly [number, number])[]
  low: readonly (readonly [number, number])[]
  /** How far the surface has fallen away at a place. */
  bend(u: number, v: number): number
  thick: number
  /** Whether the face is bent smoothly or in flat facets. */
  smooth: boolean
}
export const cuts: Record<Plate, Cut> = {
  shoulder: {
    top: [[-0.076, 0.012], [-0.05, 0.04], [-0.018, 0.05], [0.018, 0.05], [0.05, 0.04], [0.076, 0.012]],
    low: [[-0.072, -0.03], [-0.05, -0.044], [-0.018, -0.05], [0.018, -0.05], [0.05, -0.044], [0.072, -0.03]],
    bend: (u, v) => u * u * 5.2 + v * v * 3.4, thick: 0.012, smooth: true
  },
  shin: {
    top: [[-0.053, 0.056], [-0.03, 0.078], [-0.0125, 0.078], [0.0125, 0.078], [0.03, 0.078], [0.053, 0.056]],
    low: [[-0.05, -0.078], [-0.03, -0.078], [-0.0125, -0.056], [0.0125, -0.056], [0.03, -0.078], [0.05, -0.078]],
    bend: (u, v) => Math.max(0, Math.abs(u) - 0.0125) * 0.62 + Math.max(0, Math.abs(u) - 0.03) * 0.75 + v * v * 0.7, thick: 0.013, smooth: false
  },
  strip: {
    top: [[-0.07, 0.02], [-0.045, 0.025], [-0.02, 0.025], [0.02, 0.025], [0.045, 0.025], [0.07, 0.02]],
    low: [[-0.058, -0.022], [-0.04, -0.025], [-0.02, -0.018], [0.02, -0.018], [0.04, -0.025], [0.058, -0.022]],
    bend: u => u * u * 2.2, thick: 0.014, smooth: true
  }
}
const names = Object.keys(cuts) as Plate[]

/** Metres from the border to the ridge of the bevel, and to the end of the groove that runs along it. */
const RIDGE = 0.006, GROOVE = 0.013
/** Which part of the plate a face belongs to. */
const FACE = 0, BEVEL = 1, BACK = 2

/** The mesh of a plate and the points it lands on. It looks along +Z. */
export function forge({ top, low, bend, thick, smooth }: Cut): { geometry: BufferGeometry; mould: Mould } {
  const n = top.length, rim = [...top, ...[...low].reverse()], count = rim.length
  /** The border, moved inwards by the same distance everywhere. */
  const inset = (by: number) => rim.map(([u, v], i) => {
    const [au, av] = rim[(i + count - 1) % count]!, [bu, bv] = rim[(i + 1) % count]!
    const one = Math.hypot(u - au, v - av), two = Math.hypot(bu - u, bv - v)
    // Clockwise, so the inside is on the right.
    const mu = (v - av) / one, mv = -(u - au) / one, nu = (bv - v) / two, nv = -(bu - u) / two, k = by / Math.max(0.35, 1 + mu * nu + mv * nv)
    return [u + (mu + nu) * k, v + (mv + nv) * k] as const
  })
  type Spot = readonly [number, number, number]
  const points: number[] = [], normals: number[] = [], coats: number[] = []
  const slope = (u: number, v: number): Spot => {
    const e = 1e-3, x = (bend(u + e, v) - bend(u - e, v)) / (2 * e), y = (bend(u, v + e) - bend(u, v - e)) / (2 * e), s = Math.hypot(x, y, 1)
    return [x / s, y / s, 1 / s]
  }
  /** A place `deep` metres below the front. */
  const at = ([u, v]: readonly [number, number], deep = 0): Spot => { const s = slope(u, v); return [u - s[0] * deep, v - s[1] * deep, -bend(u, v) - s[2] * deep] }
  const triangle = (spots: readonly Spot[], edge: readonly number[], part: number, soft?: readonly Spot[]) => {
    const [a, b, c] = spots as [Spot, Spot, Spot], x = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, y = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const
    const flat = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]] as const, size = Math.hypot(...flat)
    if (size < 1e-9) return
    spots.forEach((spot, i) => { points.push(...spot); normals.push(...soft?.[i] ?? flat.map(k => k / size)); coats.push(edge[i]!, part) })
  }
  const quad = (a: Spot, b: Spot, c: Spot, d: Spot, edge: readonly [number, number, number, number], part: number, soft?: readonly [Spot, Spot, Spot, Spot]) => {
    triangle([a, b, c], [edge[0], edge[1], edge[2]], part, soft && [soft[0], soft[1], soft[2]])
    triangle([a, c, d], [edge[0], edge[2], edge[3]], part, soft && [soft[0], soft[2], soft[3]])
  }
  const outer = rim.map(p => at(p, RIDGE * 0.85)), ridge = inset(RIDGE), line = inset(GROOVE), back = inset(0.002)
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count
    quad(outer[i]!, at(ridge[i]!), at(ridge[j]!), outer[j]!, [0, RIDGE, RIDGE, 0], BEVEL)
    quad(at(ridge[i]!), at(line[i]!), at(line[j]!), at(ridge[j]!), [RIDGE, GROOVE, GROOVE, RIDGE], FACE, smooth ? [slope(...ridge[i]!), slope(...line[i]!), slope(...line[j]!), slope(...ridge[j]!)] : undefined)
    quad(at(back[i]!, thick), outer[i]!, outer[j]!, at(back[j]!, thick), [0, 0, 0, 0], BACK)
  }
  /** Fills a border in columns. Two rows let it bend the other way as well. */
  const fill = (border: readonly (readonly [number, number])[], deep: number, edge: number, part: number) => {
    const middle = Array.from({ length: n }, (_, i) => { const a = border[i]!, b = border[count - 1 - i]!; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const })
    for (let i = 0; i + 1 < n; i++) for (const [a, b, c, d] of [[border[i]!, middle[i]!, middle[i + 1]!, border[i + 1]!], [middle[i]!, border[count - 1 - i]!, border[count - 2 - i]!, middle[i + 1]!]] as const) {
      const soft = smooth && part === FACE ? [slope(...a), slope(...b), slope(...c), slope(...d)] as const : undefined
      if (part === FACE) quad(at(a, deep), at(b, deep), at(c, deep), at(d, deep), [edge, 0.05, 0.05, edge], part, soft as any)
      else quad(at(d, deep), at(c, deep), at(b, deep), at(a, deep), [edge, 0.05, 0.05, edge], part)
    }
  }
  fill(line, 0, GROOVE, FACE)
  fill(back, thick, 0, BACK)
  // What held it: a flat lug on the back.
  const lug = (u: number, v: number, w: number, h: number) => {
    const deep = thick + 0.011, s = [[u - w, v + h], [u + w, v + h], [u + w, v - h], [u - w, v - h]] as const, foot = s.map(p => at(p, thick)), head = s.map(([a, b]) => at([u + (a - u) * 0.8, v + (b - v) * 0.8], deep))
    quad(head[3]!, head[2]!, head[1]!, head[0]!, [0.05, 0.05, 0.05, 0.05], BACK)
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(foot[i]!, foot[j]!, head[j]!, head[i]!, [0.05, 0.05, 0.05, 0.05], BACK) }
  }
  const wide = top[n - 1]![0], tall = top[2]![1]
  if (tall > 0.06) { lug(0, tall * 0.45, 0.014, 0.008); lug(0, -tall * 0.35, 0.014, 0.008) } else { lug(-wide * 0.42, 0, 0.007, tall * 0.4); lug(wide * 0.42, 0, 0.007, tall * 0.4) }

  // The middle of the mass becomes the middle of the mesh.
  let deep = 0
  for (const p of outer) deep += p[2] / count
  deep = (deep - bend(0, 0)) / 2 - thick / 2
  for (let i = 2; i < points.length; i += 3) points[i]! -= deep
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('coat', new BufferAttribute(new Float32Array(coats), 2))
  const touch: number[] = [], add = ([x, y, z]: Spot) => touch.push(x, y, z - deep)
  for (const i of [0, 1, n - 2, n - 1, n, n + 1, count - 2, count - 1]) add(at(rim[i]!, thick))
  add(at([0, top[2]![1] * 0.5])); add(at([0, low[2]![1] * 0.5]))
  add(at([wide * 0.45, 0])); add(at([-wide * 0.45, 0]))
  return { geometry, mould: { points: new Float32Array(touch), half: [wide, tall, thick] } }
}

const ROWS = 5
/** Seconds a plate can be seen, and the last part of them in which it fades. */
const LIFE = 5.5, FADE = 0.5
interface Piece extends Tumbler { /** Seconds on the clock of all effects. */ born: number; tone: Light3; seed: number; row: Float32Array }
interface Kind { mesh: Mesh; geometry: InstancedBufferGeometry; buffer: InstancedInterleavedBuffer; data: Float32Array; pieces: Piece[]; next: number }

export class Armour {
  private readonly kinds: Record<Plate, Kind>
  private readonly material: LitMaterial
  /** 1 in the first picture after an update. Without one the plates stand still. */
  private readonly fresh = uniform(0)
  private drawn = -1
  private time = 0

  constructor(engine: Engine, capacity = 24) {
    this.material = coated(engine, this.fresh)
    ;(this.fresh as any).onRenderUpdate(() => { if (this.drawn < 0) this.drawn = motion.frame; this.fresh.value = motion.frame === this.drawn ? 1 : 0 })
    this.kinds = Object.fromEntries(names.map(name => {
      const { geometry: shape, mould } = forge(cuts[name]), geometry = new InstancedBufferGeometry()
      for (const key of Object.keys(shape.attributes)) geometry.setAttribute(key, shape.attributes[key]!)
      const data = new Float32Array(capacity * ROWS * 4), buffer = new InstancedInterleavedBuffer(data, ROWS * 4)
      buffer.setUsage(DynamicDrawUsage)
      for (let i = 0; i < ROWS; i++) geometry.setAttribute('piece' + i, new InterleavedBufferAttribute(buffer, 4, i * 4))
      geometry.instanceCount = capacity
      const mesh = new Mesh(geometry, this.material)
      mesh.name = 'Effects ' + name
      mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.visible = false
      mesh.castShadow = mesh.receiveShadow = true
      engine.scene.add(mesh)
      const pieces = Array.from({ length: capacity }, (): Piece => ({ ...tumbler(mould), born: -Infinity, tone: [1, 1, 1], seed: 0, row: new Float32Array(8) }))
      return [name, { mesh, geometry, buffer, data, pieces, next: 0 }]
    })) as unknown as Record<Plate, Kind>
  }

  /** A plate that is still in its place. Give it a turn and a speed. It leaves after `after` seconds. */
  take(plate: Plate, tone: Light3, size: number, after: number, seed: number): Tumbler {
    const kind = this.kinds[plate], piece = kind.pieces[kind.next]!
    kind.next = (kind.next + 1) % kind.pieces.length
    piece.born = this.time + after; piece.tone = tone; piece.size = size; piece.seed = seed
    piece.still = 0; piece.asleep = false
    piece.row[3] = -1
    return piece
  }

  /** `tall` is the height of the picture one metre from the eye, in metres. */
  update(space: Space, time: number, eye: { x: number; y: number; z: number }, tall: number): void {
    const dt = time - this.time
    this.time = time
    this.drawn = -1
    for (const name of names) {
      const kind = this.kinds[name], { data } = kind
      let count = 0
      for (const p of kind.pieces) {
        const age = time - p.born
        if (age < 0 || age >= LIFE) continue
        tumble(p, space, Math.min(age, dt))
        const { row } = p, at = count++ * ROWS * 4, away = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z), long = 2 * Math.max(p.mould.half[0], p.mould.half[1]) * p.size
        // Closer than a metre it takes a twenty-fifth of the height of the picture at most. It has its full size again from two metres on.
        const most = 0.04 * tall * away / long, open = Math.min(1, Math.max(0, away - 1)), scale = p.size * Math.min(1, most + (1 - Math.min(1, most)) * open * open * (3 - 2 * open))
        const now = [p.x, p.y, p.z, scale, p.qx, p.qy, p.qz, p.qw] as const
        // What it did before it could be seen is no movement.
        if (row[3]! < 0) row.set(now)
        data.set(now, at)
        data.set(row, at + 8)
        row.set(now)
        data[at + 16] = p.tone[0]; data[at + 17] = p.tone[1]; data[at + 18] = p.tone[2]
        data[at + 19] = p.seed + Math.min(0.999, Math.max(0, LIFE - age) / FADE)
      }
      kind.mesh.visible = count > 0
      if (!count) continue
      kind.geometry.instanceCount = count
      kind.buffer.needsUpdate = true
    }
  }

  dispose(): void {
    for (const name of names) { this.kinds[name].mesh.removeFromParent(); this.kinds[name].geometry.dispose() }
    this.material.dispose()
  }
}

const bare = light('#77746f'), slate = light('#3a3d40'), primer = light('#3b3a37'), steel = light('#b5b1a8')
/** The same mixture as on the runner: a warm grey coat that takes most of the colour. */
export const painted = (wear: Light3): Light3 => [0, 1, 2].map(i => bare[i]! * (0.2 + 1.6 * wear[i]!)) as unknown as Light3
export const graphite = slate

function coated(engine: Engine, fresh: N): LitMaterial {
  const rows: N[] = Array.from({ length: ROWS }, (_, i) => attribute('piece' + i, 'vec4'))
  const material = engine.materials.lit({ name: 'Armour plates' })
  const turned = (q: N, v: N): N => { const t = cross(q.xyz, v).mul(2).toConst(); return v.add(t.mul(q.w)).add(cross(q.xyz, t)) }
  const vTone: N = varyingProperty('vec4', 'plateTone')
  material.positionNode = Fn(() => {
    const [now, turn] = rows
    ;(normalLocal as N).assign(turned(turn, attribute('normal', 'vec3')))
    vTone.assign(rows[4])
    return now.xyz.add(turned(turn, positionGeometry.mul(now.w)))
  })()
  // Where the plate is now and where it was in the last picture, on the screen.
  const [now, turn, then, turnThen] = rows
  const here: N = passed((motion.now as N).mul(vec4(now.xyz.add(turned(turn, positionGeometry.mul(now.w))), 1)))
  const past = mix(now, then, fresh), pastTurn = mix(turn, turnThen, fresh).normalize()
  const there: N = passed((motion.before as N).mul(vec4(past.xyz.add(turned(pastTurn, positionGeometry.mul(past.w))), 1)))
  const coat: N = passed(attribute('coat', 'vec2')), place: N = passed(positionGeometry), seed: N = vTone.w.floor(), left: N = vTone.w.fract()
  // The smoothing keeps thin lines of things at rest. While a plate fades it is said to move by half a pixel, or its worn edges would stay on the picture.
  const leaving = left.lessThan(0.998).select(float(0.5), float(0)).div(screenSize.y)
  ;(material as unknown as { travelNode: N }).travelNode = here.xy.div(here.w).sub(there.xy.div(there.w)).mul(vec2(0.5, -0.5)).add(vec2(leaving, leaving))
  const own = place.add(seed.mul(0.37)).toConst()
  const fine: N = noise(own.mul(310)).sub(0.5).toConst(), broad: N = noise(own.mul(52)).sub(0.5).toConst()
  const part = coat.y.round().toConst(), edge = coat.x
  const isBack = part.greaterThan(1.5), isBevel = part.greaterThan(0.5).and(part.lessThan(1.5))
  // Bare metal runs along the ridge where the face turns into the bevel, wider where it has been knocked.
  const ridge = edge.sub(RIDGE).abs().toConst(), off = edge.sub(GROOVE - 0.0014).div(0.0011).toConst(), groove = off.mul(off).negate().exp().mul(part.lessThan(0.5).select(float(0.62), float(0))).toConst()
  const worn = ridge.sub(broad.mul(0.0045)).sub(fine.mul(0.003)).smoothstep(0.0011, 0.0004).mul(isBack.select(float(0), float(1))).toConst()
  const chipped = ridge.sub(broad.mul(0.0065)).sub(fine.mul(0.003)).smoothstep(0.0022, 0.0012).mul(isBack.select(float(0), float(1))).toConst()
  const dented = isBack.select(float(0), broad.add(fine.mul(0.35)).smoothstep(0.37, 0.4)).toConst()
  const metal = worn.max(dented.mul(0.8)).toConst()
  const base = isBack.select(vec3(...slate).mul(broad.mul(0.35).add(1)), vTone.rgb.mul(broad.mul(0.22).add(1)).mul(isBevel.select(float(1.25), float(1))))
  material.colorNode = mix(mix(base.mul(groove.oneMinus()), vec3(...primer), chipped), vec3(...steel), metal)
  material.roughnessNode = mix(isBack.select(float(0.62), float(0.56)).add(broad.mul(0.12)).add(fine.mul(0.06)), float(0.36), metal)
  material.metalnessNode = metal
  material.maskNode = left.greaterThan(0.998).or((grain() as N).add(engine.light.shadow.turn).fract().lessThan(left))
  material.urgencyNode = float(0.8) as any
  return material
}
