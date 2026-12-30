// What bodies do to the air, the floor and the water, and what happens to their shield.
import { Vector3 } from 'three/webgpu'
import type { Frame, VisibleRunner } from '../../net/client.ts'
import { aim } from '../../sim/math.ts'
import { Blocks, createTrace } from '../../sim/solids.ts'
import { ram as push, vitals } from '../../sim/tuning.ts'
import type { GameEvent } from '../../sim/types.ts'
import type { BitLook } from './bits.ts'
import { bubble } from './blasts.ts'
import type { FrontLook } from './fronts.ts'
import type { Kit } from './kit.ts'
import { air, heat, light, machine, random, surfaceOf, water, type Light3 } from './looks.ts'
import type { MarkLook } from './marks.ts'
import { edgeOf } from './shots.ts'
import { sheet, stamps } from './sheet.ts'
import type { SpriteLook } from './sprites.ts'
import { armourDark, dust, spark, splash } from './strike.ts'

const glint: SpriteLook = { cells: sheet.flash, life: [0.04, 0.055], size: [0.07, 0.14], from: light('#dcf7fb', 9), fade: 0.8, soft: 0.03 }
/** The moment the shield gives in. */
const burst: SpriteLook = { ...glint, life: [0.07, 0.07], size: [0.5, 0.95], from: light('#d8f6fb', 5) }
const headLight = light('#fff4e6', 3), punchLight = light('#fff6ea', 1.6)
const needle: SpriteLook = { cells: sheet.needle, life: [0.1, 0.2], size: [0.008, 0.005], drag: 6, fall: 5, from: light('#d2f4fa', 9), to: light('#7fc4d0', 1.5), stretch: 0.03, fade: 1, soft: 0.02 }
const wound: SpriteLook = { ...dust, life: [0.24, 0.36], size: [0.05, 0.2], from: light('#4d4a48'), cover: 0.5 }
const plate: BitLook = { shape: [0.05, 0.042, 0.004], life: [0.55, 1.05], drag: 2.6, fall: 9, spin: 4.5, color: light('#9fd6df', 0.5), glow: light('#c6f3fa', 9), shine: 1.2, bounce: 0.35 }
const shell: BitLook = { shape: [0.07, 0.05, 0.016], life: [1.1, 2], drag: 0.7, fall: 19, spin: 3.6, color: [1, 1, 1], shine: 0.25, bounce: 0.3 }
const rubble: BitLook = { ...shell, shape: [0.02, 0.014, 0.01] }
const puff: SpriteLook = { cells: sheet.curl, life: [0.35, 0.55], size: [0.16, 0.62], drag: 6, from: air.plain, cover: 0.65, lit: 1, erode: 1, spin: 0.1, fade: 0.8, soft: 0.3 }
const lifted: SpriteLook = { ...dust, life: [0.4, 0.6], size: [0.07, 0.34], drag: 5, fall: -0.3, cover: 0.65, soft: 0.25 }
/** Thrown up by somebody who slides. Low, long and thin, so it reads as one trail. */
const trail: SpriteLook = { ...lifted, life: [0.4, 0.75], size: [0.09, 0.4], cover: 0.4 }
const mist: SpriteLook = { cells: sheet.mist, life: [0.3, 0.5], size: [0.08, 0.36], drag: 4, fall: 3, from: water.foam, cover: 0.34, lit: 1, erode: 0.7, soft: 0.2 }
const drop: SpriteLook = { cells: sheet.drop, life: [0.25, 0.5], size: [0.014, 0.009], vary: 0.6, drag: 0.8, fall: 17, from: water.foam, cover: 0.7, lit: 1, stretch: 0.025, fade: 0.6, soft: 0.02 }
const scuff: MarkLook = { stamp: stamps.scuff, size: [0.15, 0.19], life: 12, cover: 0.8, relief: 0.2 }

const breakFront: FrontLook = { grow: 0.07, hold: 0.02, fade: 0.14, start: 0.55, rim: light('#d8f6fb', 1.7), paint: 0.9, bend: 0.8, line: 0.12 }
/** The wave of a Ram. A cap of dense air that runs to the end of the arm's reach. */
const wave: FrontLook = { grow: 0.075, hold: 0.012, fade: 0.1, start: 0.28, rim: light('#f0f6f7', 1), paint: 1.2, bend: 1.5, line: 0.12 }
const bulge: FrontLook = { grow: 0.085, hold: 0, fade: 0.09, start: 0.12, rim: light('#f0f6f7', 0.5), paint: 0, bend: 2, line: 0.02 }
const slap: FrontLook = { grow: 0.09, hold: 0, fade: 0.1, start: 0.1, rim: [0, 0, 0], paint: 1.6, bend: 0.4, line: 0.12 }

interface Body { shield: number; back: number; slide: number; wade: number; swim: number; x: number; y: number; z: number; seen: boolean; water: number }

export class Runners {
  private readonly kit: Kit
  private readonly bodies: Body[]
  private readonly from = new Vector3()
  private readonly ahead = { x: 0, y: 0, z: 0 }
  private readonly trace = createTrace()

  constructor(kit: Kit) {
    this.kit = kit
    this.bodies = kit.wears.map(() => ({ shield: 1, back: -1, slide: 0, wade: 0, swim: 0, x: 0, y: 0, z: 0, seen: false, water: 0 }))
  }

  private who(frame: Frame, slot: number): VisibleRunner | undefined {
    for (const r of frame.runners) if (r.slot === slot) return r
    return undefined
  }

  hit(e: Extract<GameEvent, { type: 'hit' }>, frame: Frame): void {
    const { kit } = this, body = this.bodies[e.slot], r = this.who(frame, e.slot)
    if (!body || !r) return
    if (e.shield) body.shield = Math.max(0.05, body.shield - e.amount / vitals.shield)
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
    if (e.shield) {
      kit.shields.hit(e.slot, x - r.x, e.y - r.y, z - r.z, body.shield, Math.min(1.5, 0.8 + e.amount / 60))
      sprites.add(glint, x + nx * 0.06, e.y, z + nz * 0.06, 0, 0, 0, force * 0.8)
      sprites.spray(needle, Math.round(3 + force * 3), x + nx * 0.05, e.y, z + nz * 0.05, nx, 0.15, nz, 2, 8, 1.1)
    } else {
      const wear = kit.wears[e.slot] ?? air.bright
      sprites.add(wound, x + nx * 0.05, e.y, z + nz * 0.05, nx * 1.4, 0.4, nz * 1.4, force)
      sprites.spray(spark, Math.round(4 + force * 4), x + nx * 0.04, e.y, z + nz * 0.04, nx, 0.25, nz, 2, 9, 0.9)
      bits.spray(shell, e.head ? 7 : 3, x + nx * 0.04, e.y, z + nz * 0.04, nx, 0.4, nz, 1.5, 4.5, 0.8, 0.36, wear, undefined, kit.floor(r.x, r.y + 0.3, r.z))
      if (e.head) {
        kit.rings.add('air', x, e.y, z, kit.eye.x - x, kit.eye.y - e.y, kit.eye.z - z, 0.05, 0.42, 0.18, 0.022, headLight)
        sprites.add(glint, x + nx * 0.06, e.y, z + nz * 0.06, 0, 0, 0, 1.9, [1.4, 1, 0.75])
      }
    }
  }

  shieldBreak(slot: number, frame: Frame): void {
    const { kit } = this, body = this.bodies[slot], r = this.who(frame, slot)
    if (!body || !r) return
    body.shield = 0; body.back = -1
    kit.shields.drop(slot)
    if (slot === kit.options.self) return
    const y = r.y + (r.low ? 0.5 : 0.95)
    // Seen from anywhere: from far away the plates and the wave grow, so they keep a readable size on the screen.
    const far = kit.away(r.x, y, r.z), big = Math.min(3.2, Math.max(1, far / 16)), loud = kit.calm.allow(r.x, y, r.z, kit.time)
    kit.fronts.add(breakFront, r.x, y, r.z, 1.12 * Math.sqrt(big), 0, 1, 0, -1.1, loud)

    const floor = kit.floor(r.x, r.y + 0.3, r.z)
    for (let i = 0; i < 38; i++) {
      // The skin comes apart where it stood, all around the body.
      const a = i * 2.39996, h = (i + 0.5) / 38, wide = 0.36 + 0.12 * Math.sin(h * Math.PI), c = Math.cos(a), d = Math.sin(a), v = 3.2 + random() * 4.2
      kit.bits.add(plate, r.x + c * wide, r.y + h * (r.low ? 1.05 : 1.85), r.z + d * wide, r.vx * 0.6 + c * v, r.vy * 0.4 + 1.4 + (h - 0.4) * 4.5 + random() * 1.5, r.vz * 0.6 + d * v, big * (0.75 + random() * 0.95), undefined, undefined, floor)
    }
    kit.sprites.spray(needle, 26, r.x, y, r.z, 0, 0.2, 0, 7, 17, 1.8, big * 1.3)
    kit.sprites.add(burst, r.x, y, r.z, 0, 0, 0, Math.sqrt(big) * (0.4 + 0.6 * loud))
    kit.flash(r.x, y + 0.2, r.z, '#c9f1f7', 9, 8, 0.14, loud < 1 ? 0.03 : 1)
  }

  shieldReturn(slot: number): void {
    const body = this.bodies[slot]
    if (!body) return
    body.back = this.kit.time
    if (slot !== this.kit.options.self) this.kit.shields.back(slot)
  }

  spawn(slot: number, frame: Frame): void {
    const { kit } = this, body = this.bodies[slot], r = this.who(frame, slot)
    if (!body || !r) return
    body.shield = 1; body.back = -1; body.seen = false
    kit.shields.drop(slot)
    if (slot === kit.options.self) return
    kit.shields.arrive(slot)
    const wear = edgeOf(kit.wears[slot] ?? air.bright, 3)
    for (let i = 0; i < 3; i++) kit.rings.add('air', r.x, r.y + 0.1 + i * 0.75, r.z, 0, 1, 0, 1.0 - i * 0.2, 0.5, 0.34, 0.03, wear, 0, i * 0.05)
    kit.sprites.spray(puff, 7, r.x, r.y + 0.15, r.z, 0, 0.1, 0, 2.5, 4, 1.4, 0.8)
  }

  death(e: Extract<GameEvent, { type: 'death' }>, frame: Frame): void {
    const { kit } = this, body = this.bodies[e.slot], r = this.who(frame, e.slot)
    kit.shields.drop(e.slot)
    if (!body || !r) return
    body.shield = 0; body.back = -1
    const wear = kit.wears[e.slot] ?? air.bright, y = r.y + 0.95, floor = kit.floor(r.x, r.y + 0.3, r.z), far = kit.away(r.x, y, r.z), big = Math.min(2, Math.max(1, far / 22))
    const vx = e.vx * 0.55, vy = Math.max(0, e.vy) * 0.4, vz = e.vz * 0.55
    // The pressure in the armour lets go at once. Plates in the colour of the runner tell who it was.
    kit.fronts.add(breakFront, r.x, y, r.z, 1.7, 0, 1, 0, -1.1, 0.45)
    for (let i = 0; i < 30; i++) {
      const a = i * 2.39996, h = (i + 0.5) / 30, c = Math.cos(a), d = Math.sin(a), v = 1.8 + random() * 4
      kit.bits.add(shell, r.x + c * 0.25, r.y + 0.1 + h * 1.6, r.z + d * 0.25, vx + c * v, vy + 1.8 + random() * 4, vz + d * v, big * (0.7 + random() * 0.8), i % 3 ? wear : armourDark, i % 3 ? edgeOf(wear, 1.2) : undefined, floor)
    }
    for (let i = 0; i < 9; i++) {
      const a = i * 2.39996, c = Math.cos(a), d = Math.sin(a)
      kit.sprites.add(puff, r.x, r.y + 0.3 + i * 0.16, r.z, vx * 0.6 + c * 3.4, vy + 0.6, vz * 0.6 + d * 3.4, 1.15)
    }
    kit.sprites.spray(spark, 16, r.x, y, r.z, 0, 0.6, 0, 4, 13, 1.4, 1.3, undefined, floor)
    kit.flash(r.x, y, r.z, '#ffe9d2', 6, 7, 0.13)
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
      kit.flash(e.x - dx * 0.5, e.y, e.z - dz * 0.5, '#f4f8f8', 4, 5, 0.09)
    } else if (e.on === 'projectile') {
      // It turns around: two collars, the second one runs ahead with it.
      for (let i = 0; i < 3; i++) rings.add('air', x + dx * (0.9 + i * 0.75), y + dy * (0.9 + i * 0.75), z + dz * (0.9 + i * 0.75), dx, dy, dz, 0.5 - i * 0.13, 0.12, 0.2, 0.035, air.bright, 0, i * 0.03)
      sprites.spray(spark, 12, x + dx, y + dy, z + dz, dx, dy, dz, 9, 22, 0.35, 1.2)
      kit.flash(x + dx, y + dy, z + dz, '#fff2e0', 3, 5, 0.09)
    } else if (e.on === 'target') {
      // Only the machine answers in yellow.
      rings.add('air', e.x, e.y, e.z, -dx, -dy, -dz, mine ? 0.05 : 0.08, mine ? 0.15 : 0.27, 0.24, mine ? 0.005 : 0.009, machine)
      sprites.spray(spark, 12, e.x - dx * 0.2, e.y - dy * 0.2, e.z - dz * 0.2, -dx, -dy, -dz, 3, 10, 0.9, 1.2)
      kit.flash(e.x - dx * 0.4, e.y, e.z - dz * 0.4, '#ffd98a', 4, 5, 0.16)
    }
  }

  land(e: Extract<GameEvent, { type: 'land' }>, frame: Frame): void {
    const r = this.who(frame, e.slot), { speed } = e, force = (speed - 4) / 10
    if (!r || force <= 0) return
    const { kit } = this, look = surfaceOf(e.surface), count = Math.round(4 + Math.min(1, force) * 7)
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
      if (body.back >= 0) body.shield = Math.min(1, body.shield + dt / 1.6)
      if (!mine) kit.shields.place(r.slot, r.x, r.y, r.z, r.low ? 1.02 : 1.8, r.alive)
      if (!r.alive) { body.seen = false; continue }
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
          kit.sprites.add(bubble, r.x + (random() - 0.5) * wide, r.y + up, r.z + (random() - 0.5) * wide, r.vx * 0.3 + (random() - 0.5) * stray, random() * stray, r.vz * 0.3 + (random() - 0.5) * stray, (mine ? 0.6 : 1.3) * (breath ? 1.5 : 0.7 + random() * 0.6))
        }
      }
    }
  }
}
const coneFog: SpriteLook = { cells: sheet.curl, life: [0.18, 0.3], size: [0.12, 0.46], drag: 8.5, from: air.plain, cover: 0.6, lit: 1, erode: 1, stretch: 0.02, fade: 0.8, soft: 0.15 }
const punch: SpriteLook = { cells: sheet.flash, life: [0.045, 0.055], size: [0.24, 0.5], from: light('#fbfaf4', 6), to: heat.copper, fade: 0.9, soft: 0.1 }
const scuffed: Light3 = light('#24221f')
