// Everything a recipe needs to draw with.
import { Color, Vector3, type Texture } from 'three/webgpu'
import type { Frame } from '../../net/client.ts'
import { Blocks, createTrace, type Surface } from '../../sim/solids.ts'
import type { Space } from '../../sim/space.ts'
import type { Engine } from '../engine.ts'
import { Air } from './air.ts'
import { Armour } from './armour.ts'
import { Bits } from './bits.ts'
import { Bolts } from './bolts.ts'
import { Calm } from './calm.ts'
import { Fronts } from './fronts.ts'
import type { EffectsOptions } from './index.ts'
import { light, type Light3 } from './looks.ts'
import { Marks } from './marks.ts'
import { Mouths } from './mouths.ts'
import { Pins } from './pins.ts'
import type { Pool } from './pool.ts'
import { Ribbons } from './ribbons.ts'
import { Rings } from './rings.ts'
import { Shields } from './shields.ts'
import { Sprites } from './sprites.ts'
import { Sun } from './sun.ts'

/** A wall near a point. */
export interface Wall { hit: boolean; x: number; y: number; z: number; nx: number; ny: number; nz: number; far: number; surface: Surface | null }
/** A light that burns. */
export interface Shine { move(at: Vector3): void; dim(power: number): void; end(): void }
/** Mean light of a place, as the picture shows it, that is dark and that is day. */
const DARK = [0.12, 0.26] as const
/** Metres that light goes around a corner. */
const SPILL = 4
const ways = [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]] as const

export class Kit {
  readonly engine: Engine
  readonly options: EffectsOptions
  readonly air: Air
  readonly sprites: Sprites
  readonly ribbons: Ribbons
  readonly bolts: Bolts
  readonly fronts: Fronts
  readonly rings: Rings
  readonly bits: Bits
  readonly marks: Marks
  readonly pins: Pins
  readonly shields: Shields
  readonly armour: Armour
  /** Everything that rides on the mouth of a tool. */
  readonly mouths: Mouths
  readonly eye = new Vector3()
  /** How much sun reaches smoke. */
  readonly sun: Sun
  /** Watches over blasts and shields that break. */
  readonly calm = new Calm(this.eye)
  /** Watches over the small lights of tools, so that they never cost a blast its flash. */
  readonly lights = new Calm(this.eye)
  /** Colour of each runner as light. */
  readonly wears: Light3[]
  /** Set before every event and update. */
  space!: Space
  time = 0
  private readonly pools: Pool[]
  private readonly trace = createTrace()
  private readonly wall: Wall = { hit: false, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, far: 0, surface: null }
  private readonly at = new Vector3()
  private readonly color = new Color()
  private readonly flashLook = { radius: 0, color: this.color, power: 0, life: 0 }

  constructor(engine: Engine, options: EffectsOptions, sheet: Texture, stamps: Texture) {
    this.engine = engine
    this.options = options
    const air = this.air = new Air(engine)
    this.wears = options.colors.map(color => light(color))
    this.sun = new Sun(engine.light.towardsSun)
    this.sprites = new Sprites(engine, air, sheet, this.sun)
    this.ribbons = new Ribbons(engine, air, this.sun)
    this.bolts = new Bolts(engine, air, this.calm)
    this.fronts = new Fronts(engine, air)
    this.rings = new Rings(engine, air)
    this.bits = new Bits(engine, air)
    this.marks = new Marks(engine, air, stamps)
    this.pins = new Pins(engine, air)
    this.shields = new Shields(engine, air, this.wears)
    this.armour = new Armour(engine)
    this.mouths = new Mouths(this)
    this.pools = [this.sprites, this.ribbons, this.bolts, this.fronts, this.rings, this.bits, this.marks, this.pins, this.shields].map(kind => kind.pool)
  }

  /** The moment that is being drawn. */
  moment(frame: Pick<Frame, 'time' | 'space'>): void {
    this.time = this.sun.time = this.air.now.value = frame.time
    this.space = this.sun.space = frame.space
  }

  send(): void { for (const pool of this.pools) pool.update(this.time) }

  /** The nearest wall within `reach` metres in one of the six main directions. */
  near(x: number, y: number, z: number, reach: number): Wall {
    const { wall, trace } = this
    wall.hit = false; wall.far = reach; wall.surface = null
    for (const [dx, dy, dz] of ways) {
      this.space.ray(trace, x, y, z, x + dx * reach, y + dy * reach, z + dz * reach, Blocks.shots)
      if (trace.t >= 1 || trace.inside || trace.t * reach >= wall.far) continue
      // On a seam between two solids the answer may be the side of one of them.
      if (trace.nx * dx + trace.ny * dy + trace.nz * dz > -0.5) continue
      wall.hit = true; wall.far = trace.t * reach
      wall.x = x + dx * wall.far; wall.y = y + dy * wall.far; wall.z = z + dz * wall.far
      wall.nx = trace.nx; wall.ny = trace.ny; wall.nz = trace.nz
      wall.surface = trace.solid?.surface ?? null
    }
    return wall
  }

  /** Height of the floor below a point, at most eight metres down. */
  floor(x: number, y: number, z: number): number {
    this.space.ray(this.trace, x, y, z, x, y - 8, z, Blocks.shots)
    return this.trace.t < 1 && !this.trace.inside ? y - this.trace.t * 8 : -1e4
  }

  /** How far light gets from a point: to the nearest wall, at most `reach`. 0 if nothing that it lights is in sight. A light throws no shadow, so one behind a closed wall would shine through and give somebody away. */
  room(x: number, y: number, z: number, reach: number): number {
    const { eye, space, trace } = this
    let nearest = reach, seen = space.sees(eye.x, eye.y, eye.z, x, y, z)
    for (const [dx, dy, dz] of ways) {
      space.ray(trace, x, y, z, x + dx * SPILL, y + dy * SPILL, z + dz * SPILL, Blocks.shots)
      const far = trace.inside ? 0 : trace.t * SPILL
      nearest = Math.min(nearest, far)
      // Around a corner the light falls on what lies before it.
      seen ||= space.sees(eye.x, eye.y, eye.z, x + dx * far * 0.9, y + dy * far * 0.9, z + dz * far * 0.9)
    }
    return seen ? Math.max(nearest, 0.05) : 0
  }

  /** 1 in a dark room, 0 in daylight. Shots light what is dark. Where the sun or the sky lights a place they would only flicker. */
  dark(x: number, y: number, z: number): number {
    const { volume, picture } = this.air.light, k = Math.min(1, Math.max(0, (volume.level(x, y, z) * picture.exposure - DARK[0]) / (DARK[1] - DARK[0])))
    return 1 - k * k * (3 - 2 * k)
  }

  /** A short light on everything around. Strong ones go through the limit for flashes, unless the caller already asked and passes `loud`. */
  flash(x: number, y: number, z: number, color: string, power: number, radius: number, life: number, loud?: number): Shine {
    const look = this.flashLook
    this.color.set(color)
    look.radius = radius; look.life = life
    look.power = power * (loud ?? (power >= 2 ? this.lights.allow(x, y, z, this.time) : this.calm.quiet ? 0.5 : 1))
    return this.engine.light.flash(this.at.set(x, y, z), look)
  }

  /** Metres between the eye and a point. */
  away(x: number, y: number, z: number): number { return Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z) }

  dispose(): void { this.armour.dispose(); for (const pool of this.pools) pool.dispose() }
}
