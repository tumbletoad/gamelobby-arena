// What bodies do to the air, the floor and the water, and what happens to their shield.
import { Vector3 } from 'three/webgpu'
import type { Frame, VisibleRunner } from '../../net/client.ts'
import { aim, ANGLE } from '../../sim/math.ts'
import { Blocks, createTrace } from '../../sim/solids.ts'
import { body as shape, gravity, ram as push } from '../../sim/tuning.ts'
import type { GameEvent } from '../../sim/types.ts'
import { graphite, painted, type Plate } from './armour.ts'
import type { BitLook } from './bits.ts'
import { WEAK } from './calm.ts'
import type { FrontLook } from './fronts.ts'
import type { Kit } from './kit.ts'
import { air, heat, light, machine, random, surfaceOf, water, type Light3 } from './looks.ts'
import type { MarkLook } from './marks.ts'
import { edgeOf } from './shots.ts'
import { sheet, stamps } from './sheet.ts'
import type { SpriteLook } from './sprites.ts'
import { bubble, dust, froth, spark, splash } from './strike.ts'
import { face, place, turnUp } from './tumble.ts'

const glint: SpriteLook = { cells: sheet.flash, life: [0.04, 0.055], size: [0.07, 0.14], from: light('#dcf7fb', 9), fade: 0.8, soft: 0.03 }
const headLight = light('#fff4e6', 3), punchLight = light('#fff6ea', 1.6)
/** Splinters of the shell where a shot hits it. */
const splinter: BitLook = { shape: [0.016, 0.011, 0.003], life: [0.2, 0.42], drag: 3, fall: 12, spin: 6, color: light('#cfdcdf', 0.8), shine: 0.9, bounce: 0.3 }
/** Of a Ram that meets a body. */
const needle: SpriteLook = { cells: sheet.needle, life: [0.1, 0.2], size: [0.008, 0.005], drag: 6, fall: 5, from: light('#d2f4fa', 9), to: light('#7fc4d0', 1.5), stretch: 0.03, fade: 1, soft: 0.02 }
const wound: SpriteLook = { ...dust, life: [0.24, 0.36], size: [0.05, 0.2], from: light('#4d4a48'), cover: 0.5 }
/** The shell itself when it bursts: clear plates, light with a dark one between them. They fly before anybody can count them, and slow down in the air. */
const plate: BitLook = { shape: [0.085, 0.062, 0.005], life: [0.35, 0.7], drag: 5, fall: 8, spin: 4, color: light('#dbe7ea', 0.95), shine: 1.5, bounce: 0.3 }
const smoked = light('#1b2022', 0.9)
/** Under water they only drift apart. */
const drifting: BitLook = { ...plate, life: [0.5, 0.85], drag: 7, fall: 5, spin: 1.6 }
const shell: BitLook = { shape: [0.07, 0.05, 0.016], life: [1.1, 2], drag: 0.7, fall: 19, spin: 3.6, color: [1, 1, 1], shine: 0.25, bounce: 0.3 }
/** What a joint gives off when it lets go: short sparks, and dust of graphite. */
const chip: SpriteLook = { ...spark, life: [0.07, 0.17], size: [0.008, 0.005], from: heat.straw, to: heat.dull, fall: 9 }
const soot: SpriteLook = { ...dust, cells: sheet.mist, life: [0.09, 0.16], size: [0.04, 0.13], drag: 12, from: light('#303336'), cover: 0.6, erode: 1, soft: 0.08 }
const wisp: SpriteLook = { ...soot, cells: sheet.puff, life: [0.2, 0.42], size: [0.05, 0.22], cover: 0.6, erode: 1 }
/** Right of the runner, above the soles and ahead, in metres. */
const joints = [[0.24, 1.44, 0], [-0.24, 1.44, 0], [0.34, 1.16, 0.08], [-0.34, 1.16, 0.08], [0.13, 0.92, 0], [-0.13, 0.92, 0], [0.12, 0.5, 0.06], [-0.12, 0.5, 0.06]] as const
/** Plates that come off, where they sit and which way they look: to the right, up, ahead. `head` ones stand on their head. */
const worn: readonly { plate: Plate; side: number; up: number; ahead: number; out: readonly [number, number, number]; size: number; dark?: boolean; head?: boolean }[] = [
  { plate: 'shoulder', side: 0.27, up: 1.5, ahead: 0, out: [0.88, 0.47, 0], size: 1 },
  { plate: 'shoulder', side: -0.27, up: 1.5, ahead: 0, out: [-0.88, 0.47, 0], size: 1 },
  { plate: 'shoulder', side: -0.1, up: 1.38, ahead: -0.16, out: [-0.2, 0.1, -0.97], size: 0.95 },
  { plate: 'strip', side: 0.09, up: 1.3, ahead: 0.17, out: [0.2, 0.05, 0.98], size: 1.12 },
  { plate: 'strip', side: -0.09, up: 1.22, ahead: 0.17, out: [-0.2, 0.05, 0.98], size: 1.05 },
  { plate: 'strip', side: 0.33, up: 1.1, ahead: 0.14, out: [0.9, 0.1, 0.42], size: 0.85, dark: true },
  { plate: 'shin', side: 0.13, up: 0.32, ahead: 0.09, out: [0.2, 0.05, 0.98], size: 1 },
  { plate: 'shin', side: -0.13, up: 0.32, ahead: 0.09, out: [-0.2, 0.05, 0.98], size: 1 },
  { plate: 'shin', side: 0.15, up: 0.74, ahead: 0.09, out: [0.6, 0.05, 0.8], size: 0.95, head: true },
  { plate: 'shin', side: -0.15, up: 0.74, ahead: 0.09, out: [-0.6, 0.05, 0.8], size: 0.95, dark: true, head: true },
  { plate: 'shoulder', side: -0.36, up: 1.12, ahead: 0.1, out: [-0.9, 0.1, 0.42], size: 0.72 },
]
/** The ones that come loose under water. */
const loose = [1, 4, 6, 8]
/** Air that is left in somebody who drowned. It leaves as a column and is gone at the surface. */
const lost: readonly SpriteLook[] = [froth, bubble].map(look => ({ ...look, drag: 2.6, fall: -2.9 }))
/** Metres per second and seconds of a bubble that rises by itself. */
const RISE = 1.1, LAG = 0.38
const rubble: BitLook = { ...shell, shape: [0.02, 0.014, 0.01] }
const puff: SpriteLook = { cells: sheet.puff, life: [0.35, 0.55], size: [0.2, 0.78], drag: 6, from: air.plain, cover: 0.65, lit: 1, erode: 1, spin: 0.1, fade: 0.8, soft: 0.3 }
const lifted: SpriteLook = { ...dust, life: [0.4, 0.6], size: [0.2, 0.68], drag: 5, fall: -0.2, cover: 0.55, soft: 0.35 }
/** Thrown up by somebody who slides. Low, long and thin, so it reads as one trail. */
const trail: SpriteLook = { ...lifted, life: [0.4, 0.75], size: [0.16, 0.62], cover: 0.42 }
const mist: SpriteLook = { cells: sheet.mist, life: [0.3, 0.5], size: [0.08, 0.36], drag: 4, fall: 3, from: water.foam, cover: 0.34, lit: 1, erode: 0.7, soft: 0.2 }
const drop: SpriteLook = { cells: sheet.drop, life: [0.25, 0.5], size: [0.014, 0.009], vary: 0.6, drag: 0.8, fall: 17, from: water.foam, cover: 0.7, lit: 1, stretch: 0.025, fade: 0.6, soft: 0.02 }
const scuff: MarkLook = { stamp: stamps.scuff, size: [0.15, 0.19], life: 12, cover: 0.8, relief: 0.2 }

/** What was inside the shell, at once, and then what leaks from the seams for as long as it is off. */
const gasp: SpriteLook = { cells: sheet.puff, life: [0.25, 0.5], size: [0.1, 0.5], drag: 7, from: light('#e6eef0'), cover: 0.5, lit: 1, erode: 0.9, spin: 0.15, fade: 0.9, soft: 0.25 }
const vent: SpriteLook = { cells: sheet.puff, life: [0.35, 0.6], size: [0.05, 0.3], drag: 5, fall: -0.9, from: light('#eef4f5'), cover: 0.8, lit: 1, erode: 0.8, spin: 0.15, fade: 0.8, soft: 0.15 }
/** Seconds after a shield that broke in which the next one in the same part of the picture does not light up as well. */
const AGAIN = 0.4
/** Seconds between two breaths of the seams. */
const BREATH = 0.11
/** Right of the runner, above the soles and ahead: neck, hips, knees and the small of the back. */
const seams = [[0.17, 1.47, -0.06], [-0.16, 1, 0.06], [-0.17, 1.47, -0.06], [0.16, 1, 0.06], [0, 1.2, -0.2]] as const
/** The wave of a Ram. A cap of dense air that runs to the end of the arm's reach. */
const wave: FrontLook = { grow: 0.075, hold: 0.012, fade: 0.1, start: 0.28, rim: light('#f0f6f7', 1), paint: 1.2, bend: 1.5, line: 0.12 }
const bulge: FrontLook = { grow: 0.085, hold: 0, fade: 0.09, start: 0.12, rim: light('#f0f6f7', 0.5), paint: 0, bend: 2, line: 0.02 }
const slap: FrontLook = { grow: 0.09, hold: 0, fade: 0.1, start: 0.1, rim: [0, 0, 0], paint: 1.6, bend: 0.4, line: 0.12 }

/** `leak` is the time of the next breath, and `hit` the place of the last hit on the shield, from the soles. */
interface Body { leak: number; hit: Vector3; /** The step in which the shield broke. */ split: number; slide: number; wade: number; swim: number; x: number; y: number; z: number; seen: boolean; water: number }

export class Runners {
  private readonly kit: Kit
  private readonly bodies: Body[]
  private readonly from = new Vector3()
  private readonly ahead = { x: 0, y: 0, z: 0 }
  private readonly trace = createTrace()

  /** The last shield that lit up its runner. */
  private readonly lit = { x: 0, y: 0, z: 0, time: -Infinity }

  constructor(kit: Kit) {
    this.kit = kit
    this.bodies = kit.wears.map(() => ({ leak: 0, hit: new Vector3(), split: -1, slide: 0, wade: 0, swim: 0, x: 0, y: 0, z: 0, seen: false, water: 0 }))
  }

  private who(frame: Frame, slot: number): VisibleRunner | undefined {
    for (const r of frame.runners) if (r.slot === slot) return r
    return undefined
  }

  hit(e: Extract<GameEvent, { type: 'hit' }>, frame: Frame): void {
    const { kit } = this, body = this.bodies[e.slot], r = this.who(frame, e.slot)
    if (!body || !r) return
    if (e.slot === kit.options.self) return
    const { sprites, bits } = kit
    // Outwards from the body, so it shows on the side that was hit.
    let nx = e.x - r.x, nz = e.z - r.z
    const from = Math.hypot(nx, nz) < 0.2 ? this.who(frame, e.attacker) : undefined
    // A push or a blast only names the middle of the body. It came from the side of whoever did it.
    if (from && from !== r) { nx = from.x - r.x; nz = from.z - r.z }
    const s = Math.hypot(nx, nz) || 1
    nx /= s; nz /= s
    const x = from ? r.x + nx * 0.38 : e.x, z = from ? r.z + nz * 0.38 : e.z
    const force = Math.min(2.2, 0.75 + e.amount / 40)
    if (e.shield || e.broke) body.hit.set(x - r.x, e.y - r.y, z - r.z)
    // The burst has its moment to itself. Neither the hit that did it nor the rest of its blast is a wound.
    if (e.broke) body.split = e.tick
    if (e.tick === body.split) return
    if (e.shield) {
      const far = kit.away(x, e.y, z)
      sprites.add(glint, x + nx * 0.06, e.y, z + nz * 0.06, 0, 0, 0, force * 0.5)
      bits.spray(splinter, Math.round(2 + force * 2), x + nx * 0.05, e.y, z + nz * 0.05, nx, 0.3, nz, 1.5, 5, 0.9, Math.min(3, 1 + far / 14), undefined, undefined, kit.floor(r.x, r.y + 0.3, r.z))
    } else {
      if (r.water >= 3) sprites.spray(froth, Math.round(2 + force * 2), x + nx * 0.05, e.y, z + nz * 0.05, nx, 0.3, nz, 0.5, 2.5, 0.8, 0.7)
      else {
        const wear = painted(kit.wears[e.slot] ?? air.bright)
        sprites.add(wound, x + nx * 0.05, e.y, z + nz * 0.05, nx * 1.4, 0.4, nz * 1.4, force)
        sprites.spray(spark, Math.round(4 + force * 4), x + nx * 0.04, e.y, z + nz * 0.04, nx, 0.25, nz, 2, 9, 0.9)
        bits.spray(shell, e.head ? 7 : 3, x + nx * 0.04, e.y, z + nz * 0.04, nx, 0.4, nz, 1.5, 4.5, 0.8, 0.2, wear, undefined, kit.floor(r.x, r.y + 0.3, r.z))
      }
      if (e.head) {
        kit.rings.add('air', x, e.y, z, kit.eye.x - x, kit.eye.y - e.y, kit.eye.z - z, 0.05, 0.42, 0.18, 0.022, headLight)
        sprites.add(glint, x + nx * 0.06, e.y, z + nz * 0.06, 0, 0, 0, 1.9, [1.4, 1, 0.75])
      }
    }
  }

  shieldBreak(slot: number, frame: Frame): void {
    const { kit } = this, body = this.bodies[slot], r = this.who(frame, slot)
    if (!body || !r) return
    body.leak = kit.time + 0.22
    if (slot === kit.options.self) return
    const tall = r.eye + shape.crown, y = r.y + tall * 0.53
    // Seen from anywhere: from far away the plates grow, so they keep a readable size on the screen.
    const far = kit.away(r.x, y, r.z), big = Math.min(3.2, Math.max(1, far / 16))

    // Several that break right after each other are one signal. Those of the same moment melt into one.
    const { lit } = this, since = kit.time - lit.time, again = since >= 0.02 && since < AGAIN && kit.calm.together(lit, r.x, y, r.z)
    if (again) kit.options.flare(slot, WEAK)
    else { Object.assign(lit, { x: r.x, y, z: r.z, time: kit.time }); kit.options.flare(slot, kit.calm.allow(r.x, y, r.z, kit.time)) }

    const floor = kit.floor(r.x, r.y + 0.3, r.z), wet = r.water >= 3, { hit } = body
    for (let i = 0; i < 44; i++) {
      // The skin comes apart where it stood, all around the body. It splits from the place of the hit, and what flies on from there is fastest.
      const a = i * 2.39996, h = (i + 0.5) / 44, wide = 0.3 + 0.12 * Math.sin(h * Math.PI), c = Math.cos(a), d = Math.sin(a), up = h * (tall + 0.05)
      const from = Math.hypot(c * wide - hit.x, up - hit.y, d * wide - hit.z), v = (5.5 + random() * 5) * (1.35 - Math.min(0.8, from * 0.5))
      kit.bits.add(wet ? drifting : plate, r.x + c * wide, r.y + up, r.z + d * wide, r.vx * 0.6 + c * v, r.vy * 0.4 + 1 + (h - 0.4) * 5 + random() * 1.5, r.vz * 0.6 + d * v,
        big * (0.55 + random() * 0.95), i % 3 ? undefined : smoked, undefined, floor, Math.min(0.06, from * 0.045))
    }
    if (wet) kit.sprites.spray(froth, 24, r.x, y, r.z, 0, 0.3, 0, 1, 4, 2, big)
    else kit.sprites.spray(gasp, 14, r.x, y, r.z, 0, 0.1, 0, 2, 6, 2, big)
  }

  /** Mist from the seams of whoever has no shield. It says so from every side, and to those who did not see it break. */
  private vent(r: VisibleRunner, body: Body): void {
    const { kit } = this
    if (kit.time < body.leak) return
    body.leak = kit.time + BREATH
    const [side, up, ahead] = seams[Math.floor(kit.time / BREATH) % seams.length]!, yaw = r.yaw * ANGLE, c = Math.cos(yaw), d = Math.sin(yaw)
    const ox = c * side - d * ahead, oz = -d * side - c * ahead, far = Math.hypot(ox, oz) || 1, y = r.y + up * r.eye / 1.62, big = Math.min(3, Math.max(1, kit.away(r.x, y, r.z) / 9))
    // Somebody is in the picture a little before they come around a corner. Their mist may not go ahead.
    if (!kit.space.sees(kit.eye.x, kit.eye.y, kit.eye.z, r.x + ox, y, r.z + oz)) return
    for (let i = 0; i < 2; i++) kit.sprites.add(r.water >= 3 ? froth : vent, r.x + ox, y, r.z + oz, r.vx * 0.8 + ox / far * (1.6 + i), 0.5 + random() * 0.4, r.vz * 0.8 + oz / far * (1.6 + i), big)
  }

  spawn(slot: number, frame: Frame): void {
    const { kit } = this, body = this.bodies[slot], r = this.who(frame, slot)
    if (!body || !r) return
    body.seen = false
    if (slot === kit.options.self) return
    const wear = edgeOf(kit.wears[slot] ?? air.bright, 3)
    for (let i = 0; i < 3; i++) kit.rings.add('air', r.x, r.y + 0.1 + i * 0.75, r.z, 0, 1, 0, 1.0 - i * 0.2, 0.5, 0.34, 0.03, wear, 0, i * 0.05)
    kit.sprites.spray(puff, 7, r.x, r.y + 0.15, r.z, 0, 0.1, 0, 2.5, 4, 1.4, 0.8)
  }

  death(e: Extract<GameEvent, { type: 'death' }>, frame: Frame): void {
    const { kit } = this, body = this.bodies[e.slot], r = this.who(frame, e.slot)
    if (!body || !r) return
    const wear = painted(kit.wears[e.slot] ?? air.bright), tall = r.eye / 1.62, yaw = r.yaw * ANGLE, c = Math.cos(yaw), d = Math.sin(yaw)
    if (r.water >= 3 || e.cause === 'water') { this.drown(r, wear, c, d); return }
    const vx = e.vx * 0.5, vy = Math.max(0, e.vy) * 0.35, vz = e.vz * 0.5, floor = kit.floor(r.x, r.y + 0.3, r.z), big = Math.min(1.3, Math.max(1, kit.away(r.x, r.y + 1, r.z) / 20))
    // First the pressure leaves through the joints, with sparks and the black dust that greased them.
    for (const [side, up, ahead] of joints) {
      const x = r.x + c * side - d * ahead, y = r.y + up * tall, z = r.z - d * side - c * ahead, ox = x - r.x, oy = (up - 0.95) * 0.35, oz = z - r.z
      kit.sprites.spray(chip, 4, x, y, z, ox, oy + 0.1, oz, 5, 13, 0.16, big, undefined, floor)
      for (let i = 0; i < 3; i++) kit.sprites.add(i === 1 ? soot : wisp, x, y, z, vx * 0.5 + ox * (10 + i * 5) + (random() - 0.5) * 2, vy * 0.5 + oy * 6 + random() * 1.2, vz * 0.5 + oz * (10 + i * 5) + (random() - 0.5) * 2, big)
    }
    // Then the plates come off, each from its own place. They are as heavy as they look.
    const { eye } = kit, self = e.slot === kit.options.self
    for (const { plate, side, up, ahead, out: [os, ou, oa], size, dark, head } of worn) {
      const ox = c * os - d * oa, oz = -d * os - c * oa, x = r.x + c * side - d * ahead, y = r.y + up * tall, z = r.z - d * side - c * ahead
      const v = 1.5 + random() * 1.9
      let sx = vx + ox * v + (random() - 0.5) * 1.1, sz = vz + oz * v + (random() - 0.5) * 1.1
      // None flies at the eye. The own eye steps back from the body, so nothing goes there either.
      const ex = self ? d : eye.x - x, ez = self ? c : eye.z - z, far = Math.hypot(ex, ez) || 1, at = (sx * ex + sz * ez) / far
      if (at > 0 && (self || far < 7)) { const less = at * (self ? 1.15 : 0.8); sx -= ex / far * less - ez / far * less * (random() - 0.5); sz -= ez / far * less + ex / far * less * (random() - 0.5) }
      const b = kit.armour.take(plate, dark ? graphite : wear, size * big * (0.94 + random() * 0.12), 0.02 + random() * 0.035, Math.floor(random() * 64))
      place(b, frame.space, { x: r.x, y, z: r.z }, x, y, z)
      b.vx = sx; b.vy = vy + 1.4 + ou * 1.2 + random() * 2; b.vz = sz
      face(b, ox, ou, oz, head ? -1 : 1)
      b.wx = (random() - 0.5) * 20; b.wy = (random() - 0.5) * 6; b.wz = (random() - 0.5) * 20
      const fall = Math.max(0.1, y - Math.max(floor, y - 4))
      turnUp(b, (b.vy + Math.sqrt(b.vy * b.vy + 2 * gravity * fall)) / gravity)
    }
  }

  /** Under water nothing burns and nothing flies. A few plates let go and sink, and the air goes up. */
  private drown(r: VisibleRunner, wear: Light3, c: number, d: number): void {
    const { kit } = this, tall = r.eye / 1.62, height = kit.space.water(r.x, r.y, r.z)
    loose.forEach((which, i) => {
      const { plate, side, up, ahead, out: [os, ou, oa], size, dark, head } = worn[which]!, ox = c * os - d * oa, oz = -d * os - c * oa, y = r.y + up * tall, v = 0.35 + random() * 0.35
      const b = kit.armour.take(plate, dark ? graphite : wear, size, 0.05 + i * 0.16 + random() * 0.1, Math.floor(random() * 64))
      place(b, kit.space, { x: r.x, y, z: r.z }, r.x + c * side - d * ahead, y, r.z - d * side - c * ahead)
      b.vx = r.vx * 0.3 + ox * v; b.vy = 0.15; b.vz = r.vz * 0.3 + oz * v
      face(b, ox, ou, oz, head ? -1 : 1)
      b.wx = (random() - 0.5) * 5; b.wy = (random() - 0.5) * 2; b.wz = (random() - 0.5) * 5
    })
    // First everything at once out of the chest, then less and less. Large ones are rare.
    for (let i = 0; i < 64; i++) {
      const k = i / 64, y = r.y + (0.95 + random() * 0.45) * tall, deep = height - y, wide = 0.1 + 0.16 * random(), a = random() * Math.PI * 2, vy = 0.4 + random() * 1.2 * (1 - k), life = Math.min(2.4, (deep - vy * LAG) / RISE + LAG) * (0.8 + random() * 0.2)
      if (life < 0.1) continue
      kit.sprites.add({ ...lost[i % 5 ? 0 : 1]!, life: [life, life] }, r.x + Math.cos(a) * wide, y, r.z + Math.sin(a) * wide, r.vx * 0.3 + (random() - 0.5) * 1.1, vy, r.vz * 0.3 + (random() - 0.5) * 1.1, i % 5 ? 0.6 + random() * 0.7 : 1.2 + random() * 1.8, undefined, k * k * 2.2)
    }
    // It breaks the surface where the column ends.
    if (height - r.y < 4 && height > r.y) for (let i = 0; i < 5; i++) kit.rings.add('ripple', r.x + (random() - 0.5) * 0.3, height + 0.008, r.z + (random() - 0.5) * 0.3, 0, 1, 0, 0.08, 0.6 + random() * 0.3, 0.9, 0.05, water.foam, 0.35, (height - r.y) / RISE * 0.5 + i * 0.35)
  }

  ram(e: Extract<GameEvent, { type: 'ram' }>, frame: Frame): void {
    const { kit, from, ahead, trace } = this, r = this.who(frame, e.slot)
    if (!r) return
    const mine = e.slot === kit.options.self
    kit.options.ram(e.slot, from)
    aim(r.yaw, r.pitch, ahead)
    const { x, y, z } = from, { x: dx, y: dy, z: dz } = ahead
    const { sprites, fronts, rings, bits } = kit
    // The simulation measures from the eye, so the wave does too. It ends where a runner is still thrown.
    fronts.add(wave, r.x, r.y + r.eye, r.z, push.reach + 0.35, dx, dy, dz, push.cone, mine ? 0.7 : 1)
    // Whoever pushes stands inside the wave and would see nothing of it, so the air in front of the eye bulges as well.
    if (mine) fronts.add(bulge, r.x + dx * 1.9, r.y + r.eye + dy * 1.9, r.z + dz * 1.9, 1.35)
    // Fog on the edge of the wave. It opens as a cone, so its direction can be read from the side.
    const flat = Math.hypot(dx, dz) || 1, rx = -dz / flat, rz = dx / flat, ux = -rz * dy, uy = rz * dx - rx * dz, uz = rx * dy
    // Whoever is pushed looks straight into the cone. The one who pushes has to stay visible through it.
    const mark = e.on === 'runner' && !mine && kit.away(e.x, e.y, e.z) < 1.3
    const count = mine || mark ? 9 : 16
    for (let i = 0; i < count; i++) {
      const a = (i + random() * 0.6) / count * Math.PI * 2, c = Math.cos(a) * 0.85, d = Math.sin(a) * 0.85, v = 15 + random() * 6
      sprites.add(coneFog, x + dx * 0.15, y + dy * 0.15, z + dz * 0.15, r.vx + (dx + rx * c + ux * d) * v, r.vy + (dy + uy * d) * v, r.vz + (dz + rz * c + uz * d) * v, mine ? 0.7 : mark ? 0.6 : 1)
    }
    // The air behind the front, densest in the middle.
    if (!mine && !mark) sprites.spray(coneFog, 5, x + dx * 0.1, y + dy * 0.1, z + dz * 0.1, dx, dy, dz, 6, 13, 0.4)

    if (e.on === 'surface') {
      frame.space.ray(trace, e.x - dx * 0.3, e.y - dy * 0.3, e.z - dz * 0.3, e.x + dx * 0.6, e.y + dy * 0.6, e.z + dz * 0.6, Blocks.runners)
      const nx = trace.t < 1 ? trace.nx : -dx, ny = trace.t < 1 ? trace.ny : -dy, nz = trace.t < 1 ? trace.nz : -dz
      const look = surfaceOf(trace.solid?.surface), px = e.x - nx * 0.15, py = e.y - ny * 0.15, pz = e.z - nz * 0.15
      fronts.add(slap, px, py, pz, 1.7)
      const sx = Math.abs(ny) < 0.9 ? nz : 1, sz = Math.abs(ny) < 0.9 ? -nx : 0, s = Math.hypot(sx, sz) || 1, ax = sx / s, az = sz / s
      const bx = ny * az, by = nz * ax - nx * az, bz = -ny * ax
      for (let i = 0; i < 12; i++) {
        const a = (i + random() * 0.6) / 12 * Math.PI * 2, c = Math.cos(a), d = Math.sin(a), v = 7 + random() * 3
        sprites.add(lifted, px + nx * 0.1, py + ny * 0.1, pz + nz * 0.1, (ax * c + bx * d + nx * 0.2) * v, (by * d + ny * 0.2) * v, (az * c + bz * d + nz * 0.2) * v, 0.8 + look.dusty * 0.5, look.dust)
      }
      if (look.bits) bits.spray(rubble, 7, px, py, pz, nx, ny, nz, 2, 5, 1, 1, look.bit, undefined, kit.floor(e.x + nx * 0.1, e.y + ny * 0.1, e.z + nz * 0.1))
    } else if (e.on === 'runner') {
      // Dense and short, a fist of air. White, with the wave squeezed flat against the body.
      if (!mark) {
        sprites.add(punch, e.x - dx * 0.3, e.y - dy * 0.3, e.z - dz * 0.3, 0, 0, 0, 1)
        rings.add('air', e.x - dx * 0.35, e.y - dy * 0.35, e.z - dz * 0.35, dx, dy, dz, 0.15, 0.7, 0.16, 0.035, punchLight)
      }
      sprites.spray(needle, 14, e.x - dx * 0.3, e.y - dy * 0.3, e.z - dz * 0.3, -dx * 0.3, 0.1, -dz * 0.3, 5, 13, 1, 1.4)
      kit.flash(e.x - dx * 0.5, e.y, e.z - dz * 0.5, '#f4f8f8', mine ? 1.3 : 4, 5, 0.09)
    } else if (e.on === 'projectile') {
      // It turns around: two collars, the second one runs ahead with it.
      for (let i = 0; i < 3; i++) rings.add('air', x + dx * (0.9 + i * 0.75), y + dy * (0.9 + i * 0.75), z + dz * (0.9 + i * 0.75), dx, dy, dz, 0.5 - i * 0.13, 0.12, 0.2, 0.035, air.bright, 0, i * 0.03)
      sprites.spray(spark, 12, x + dx, y + dy, z + dz, dx, dy, dz, 9, 22, 0.35, 1.2)
      kit.flash(x + dx, y + dy, z + dz, '#fff2e0', mine ? 1 : 3, 5, 0.09)
    } else if (e.on === 'target') {
      // Only the machine answers in yellow.
      rings.add('air', e.x, e.y, e.z, -dx, -dy, -dz, mine ? 0.05 : 0.08, mine ? 0.15 : 0.27, 0.24, mine ? 0.005 : 0.009, machine)
      sprites.spray(spark, 12, e.x - dx * 0.2, e.y - dy * 0.2, e.z - dz * 0.2, -dx, -dy, -dz, 3, 10, 0.9, 1.2)
      // Whoever works the machine stands a metre away from it. Full light would fill that picture.
      kit.flash(e.x - dx * 0.4, e.y, e.z - dz * 0.4, '#ffd98a', mine ? 1.2 : 4, 5, 0.16)
    }
  }

  land(e: Extract<GameEvent, { type: 'land' }>, frame: Frame): void {
    const r = this.who(frame, e.slot), { speed } = e, force = (speed - 4) / 10
    if (!r || force <= 0) return
    const { kit } = this, look = surfaceOf(e.surface), count = Math.round(5 + Math.min(1, force) * 7)
    for (let i = 0; i < count; i++) {
      const a = (i + random() * 0.7) / count * Math.PI * 2, v = 2.6 + Math.min(1, force) * 3.2
      kit.sprites.add(lifted, r.x + Math.cos(a) * 0.2, r.y + 0.05, r.z + Math.sin(a) * 0.2, r.vx * 0.3 + Math.cos(a) * v, 0.5, r.vz * 0.3 + Math.sin(a) * v, (0.35 + Math.min(1, force) * 0.5) * (0.4 + look.dusty * 0.6), look.dust)
    }
    if (speed > 13) kit.fronts.add(slap, r.x, r.y, r.z, 1.1, 0, 1, 0, -1.1, 0.4)
  }

  kick(e: Extract<GameEvent, { type: 'kick' }>, frame: Frame): void {
    const r = this.who(frame, e.slot)
    if (!r) return
    const { kit, trace } = this, y = r.y + 0.35
    frame.space.ray(trace, r.x, y, r.z, r.x - e.nx * 1.2, y, r.z - e.nz * 1.2, Blocks.runners)
    if (trace.t >= 1) return
    const x = r.x - e.nx * 1.2 * trace.t, z = r.z - e.nz * 1.2 * trace.t, look = surfaceOf(trace.solid?.surface)
    kit.sprites.spray(lifted, 7, x, y, z, e.nx, -0.3, e.nz, 1.2, 3.6, 0.9, 0.55 + look.dusty * 0.4, look.dust)
    kit.marks.add(scuff, x, y, z, trace.nx, trace.ny, trace.nz, scuffed, look.inside, 0, 1, r.vx, -3, r.vz, 1.7)
  }

  splashed(slot: number, frame: Frame): void {
    const r = this.who(frame, slot)
    if (!r) return
    const height = this.kit.space.water(r.x, r.y, r.z), speed = Math.hypot(r.vx, r.vy, r.vz)
    if (height === -Infinity) return
    splash(this.kit, r.x + r.vx * 0.03, height, r.z + r.vz * 0.03, 3 + Math.min(9, speed * 0.7))
  }

  update(frame: Frame, dt: number): void {
    const { kit } = this
    for (const r of frame.runners) {
      const body = this.bodies[r.slot]
      if (!body) continue
      const mine = r.slot === kit.options.self
      if (!r.alive) { body.seen = false; continue }
      if (!mine && !r.shield) this.vent(r, body)
      const speed = Math.hypot(r.vx, r.vz)
      if (r.sliding && r.grounded && speed > 3.4) this.slide(r, body, speed, dt)
      if (r.water > 0) this.wade(r, body, speed, dt, mine)
      else body.wade = 0
      body.x = r.x; body.y = r.y; body.z = r.z; body.seen = true; body.water = r.water
    }
  }

  private slide(r: VisibleRunner, body: Body, speed: number, dt: number): void {
    const { kit } = this, look = surfaceOf(r.surface), dx = r.vx / speed, dz = r.vz / speed
    body.slide += dt * speed * 5
    while (body.slide >= 1) {
      body.slide--
      const side = random() < 0.5 ? 0.16 : -0.16, x = r.x + dz * side - dx * 0.15, z = r.z - dx * side - dz * 0.15
      if (random() < look.sparks) kit.sprites.add(spark, x, r.y + 0.02, z, r.vx * 0.35 + (random() - 0.5) * 2.4, 0.9 + random() * 2.2, r.vz * 0.35 + (random() - 0.5) * 2.4, 1.05, undefined, 0, r.y)
      if (random() < 0.15 + 0.6 * look.dusty) kit.sprites.add(trail, x, r.y + 0.07, z, r.vx * 0.35, 0.35, r.vz * 0.35, 0.8 + look.dusty * 0.3, look.dust)
    }
  }

  private wade(r: VisibleRunner, body: Body, speed: number, dt: number, mine: boolean): void {
    const { kit } = this, height = kit.space.water(r.x, r.y, r.z)
    if (height === -Infinity) return
    if (r.water < 3) {
      body.wade += dt * (speed * 1.1 + 0.5)
      while (body.wade >= 1) {
        body.wade--
        kit.rings.add('ripple', r.x + (random() - 0.5) * 0.3, height + 0.008, r.z + (random() - 0.5) * 0.3, 0, 1, 0, 0.12, 0.75, 0.95, 0.06, water.foam, 0.4)
        if (speed > 2.5) {
          kit.sprites.spray(drop, r.sliding ? 7 : 3, r.x + r.vx * 0.04, height, r.z + r.vz * 0.04, r.vx / speed * 0.5, 0.9, r.vz / speed * 0.5, 1.2, 1.4 + speed * 0.25, 0.6, 1, undefined, height)
          kit.sprites.add(mist, r.x + r.vx * 0.04, height + 0.06, r.z + r.vz * 0.04, r.vx * 0.4, 0.9, r.vz * 0.4, r.sliding ? 1.5 : 0.7)
        }
      }
    } else {
      body.swim += dt * (4 + speed * 4)
      while (body.swim >= 1) {
        body.swim--
        // Hands and feet leave a trail of small ones, and every breath a few large ones.
        const breath = kit.time % 1.3 < 0.3, up = breath ? r.eye - 0.12 : 0.1 + random() * 0.9, wide = breath ? 0.2 : 0.55, stray = breath ? 2.6 : 1
        for (let i = breath ? 3 : 1; i > 0; i--) {
          kit.sprites.add(random() < 0.4 ? bubble : froth, r.x + (random() - 0.5) * wide, r.y + up, r.z + (random() - 0.5) * wide, r.vx * 0.3 + (random() - 0.5) * stray, random() * stray, r.vz * 0.3 + (random() - 0.5) * stray, (mine ? 0.6 : 1.2) * (breath ? 1.5 : 0.7 + random() * 0.6))
        }
      }
    }
  }
}
const coneFog: SpriteLook = { cells: sheet.jet, life: [0.16, 0.28], size: [0.1, 0.34], from: air.plain, cover: 0.55, lit: 1, erode: 0.5, root: 0.075, fade: 0.8, soft: 0.15 }
const punch: SpriteLook = { cells: sheet.flash, life: [0.045, 0.055], size: [0.24, 0.5], from: light('#fbfaf4', 6), to: heat.copper, fade: 0.9, soft: 0.1 }
const scuffed: Light3 = light('#24221f')
