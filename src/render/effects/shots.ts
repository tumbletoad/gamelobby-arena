// The tools: what leaves the mouth, the line it takes and what happens at its end.
import { Vector3 } from 'three/webgpu'
import type { Frame, VisibleRunner } from '../../net/client.ts'
import { aim } from '../../sim/math.ts'
import { Blocks, createTrace } from '../../sim/solids.ts'
import { tools } from '../../sim/tuning.ts'
import { Tool, type GameEvent } from '../../sim/types.ts'
import type { BoltLook } from './bolts.ts'
import type { Kit } from './kit.ts'
import { air, arc, heat, light, random, type Light3 } from './looks.ts'
import type { RibbonLook } from './ribbons.ts'
import { sheet } from './sheet.ts'
import { spark, splash, strike, surfaceBetween } from './strike.ts'
import type { SpriteLook } from './sprites.ts'

type Shot = Extract<GameEvent, { type: 'shot' }>
type Fire = Extract<GameEvent, { type: 'fire' }>

const flash: SpriteLook = { cells: sheet.flash, life: [0.026, 0.034], size: [0.085, 0.12], vary: 0.2, from: heat.white, to: heat.copper, fade: 0.4, soft: 0.05 }
const glow: SpriteLook = { cells: sheet.glow, round: 0.4, life: [0.05, 0.06], size: [0.16, 0.1], from: light('#ffe3bf', 1.6), fade: 1.5 }
/** Air that leaves a mouth. White, because it is cold and full of fog. */
const jet: SpriteLook = { cells: sheet.jet, life: [0.16, 0.26], size: [0.04, 0.15], drag: 9, from: air.plain, cover: 0.42, lit: 1, erode: 1, stretch: 0.03, fade: 0.6, soft: 0.05 }
const vent: SpriteLook = { ...jet, life: [0.12, 0.2], size: [0.02, 0.085], cover: 0.36 }
const smoke: SpriteLook = { cells: sheet.curl, life: [0.4, 0.7], size: [0.07, 0.26], drag: 4, fall: -0.8, from: light('#c9c6c0'), cover: 0.3, lit: 1, erode: 1, spin: 0.15, fade: 0.8 }

const tracer: RibbonLook = { kind: 'heat', life: 0.055, width: [0.012, 0.004], core: heat.white, edge: heat.copper, share: 0.4, fade: 1.6 }
const wake: RibbonLook = { kind: 'fog', life: 0.22, width: [0.006, 0.026], core: [0, 0, 0], edge: air.plain, share: 0, cover: 0.16 }
const plumb: RibbonLook = { kind: 'line', life: 0.6, width: [0.026, 0.011], core: light('#fdf8ff', 9), edge: air.bright, share: 0.45, cover: 0.5 }
/** Metres per second of the bright head. Fast enough that the end is reached before the next picture or two. */
const HEAD = 620

const main: BoltLook = { width: 0.034, stray: 0.13, rate: 11, core: arc.core, edge: arc.edge }
const second: BoltLook = { width: 0.017, stray: 0.22, rate: 8, core: [6, 6, 6], edge: light('#a58cff', 4) }
const twig: BoltLook = { width: 0.014, stray: 0.17, rate: 13, core: [5, 5, 5], edge: light('#a58cff', 3) }
// Seen along its own way a beam that strays far is only a tangle.
const ownMain: BoltLook = { ...main, stray: 0.09 }, ownSecond: BoltLook = { ...second, stray: 0.16 }, ownTwig: BoltLook = { ...twig, stray: 0.1 }
const strand: BoltLook = { width: 0.02, stray: 0.055, rate: 17, core: [4, 4, 4], edge: arc.edge }
const contact: SpriteLook = { cells: sheet.glow, round: 0.12, life: [0.001, 0.001], size: [0.12, 0.12], vary: 0.15, from: light('#efe9ff', 4), fade: 0.6 }
/** Needles of light around the point the beam eats into. */
const star: SpriteLook = { cells: sheet.flash, life: [0.03, 0.045], size: [0.07, 0.13], vary: 0.4, from: light('#f3edff', 16), to: light('#b9a4ff', 5), fade: 0.5, soft: 0.04 }
const arcSpark: SpriteLook = { ...spark, life: [0.12, 0.42], from: light('#f3edff', 16), to: light('#a05a3c', 1.2) }

/** A line of the own tool that has just left. It stays at the mouth for `HOLD` seconds, because the mouth moves on and is close to the eye. */
interface Held { piece: number; until: number; since: number; there: number; x: number; y: number; z: number }
const HOLD = 0.08
/** A beam that stays on while its events keep coming. */
interface Beam { until: number; far: number; victim: number; surface: Shot['surface']; next: number; seed: number }

export class Shots {
  private readonly kit: Kit
  private readonly beams: Beam[]
  private readonly tethers: { on: boolean; since: number; next: number; seed: number }[]
  private readonly held: Held[] = Array.from({ length: 8 }, () => ({ piece: 0, until: -1, since: 0, there: 0, x: 0, y: 0, z: 0 }))
  private next = 0
  private readonly from = new Vector3()
  private readonly ahead = { x: 0, y: 0, z: 0 }
  private readonly trace = createTrace()

  constructor(kit: Kit) {
    this.kit = kit
    this.beams = kit.wears.map((_, i) => ({ until: -1, far: 0, victim: -1, surface: null, next: 0, seed: i * 1.37 + 0.2 }))
    this.tethers = kit.wears.map((_, i) => ({ on: false, since: 0, next: 0, seed: i * 2.11 + 0.7 }))
  }

  private who(frame: Frame, slot: number): VisibleRunner | undefined {
    for (const r of frame.runners) if (r.slot === slot) return r
    return undefined
  }

  fire(e: Fire, frame: Frame): void {
    const { kit, from, ahead } = this, { sprites, rings, options } = kit
    const r = this.who(frame, e.slot)
    if (!r || e.tool === Tool.arc) return
    options.muzzle(e.slot, from)
    aim(r.yaw, r.pitch, ahead)
    const { x: dx, y: dy, z: dz } = ahead, { x, y, z } = from, mine = e.slot === options.self
    // Right of the runner. Pneumatic tools blow off to the sides.
    const flat = Math.hypot(dx, dz) || 1, rx = -dz / flat, rz = dx / flat
    const vx = r.vx, vy = r.vy, vz = r.vz
    const out = (look: SpriteLook, ahead: number, side: number, up: number, scale: number, after = 0) =>
      sprites.add(look, x, y, z, vx + dx * ahead + rx * side, vy + dy * ahead + up, vz + dz * ahead + rz * side, scale, undefined, after)
    // The own tool sits so close to its mouth that every shot would light it up white. There the light stands further ahead.
    const near = mine ? 0.55 : 1, before = mine ? 1 : 0.15
    switch (e.tool) {
      case Tool.riveter:
        if (e.alt) {
          out(glow, 0, 0, 0, near)
          for (let i = 0; i < 3; i++) out(jet, 9 - i * 2.5, 0, 0, near * (1.1 + i * 0.25))
          rings.add('air', x + dx * 0.06, y + dy * 0.06, z + dz * 0.06, dx, dy, dz, 0.03, 0.17 * near + 0.05, 0.16, 0.012, air.bright)
        } else {
          sprites.add(flash, x + dx * 0.03, y + dy * 0.03, z + dz * 0.03, vx, vy, vz, near * 0.9)
          out(jet, 7, 0, 0.1, near)
          out(vent, 0.5, 3.4, 0.6, near); out(vent, 0.5, -3.4, 0.6, near)
        }
        kit.flash(x + dx * before, y + dy * before, z + dz * before, '#ffd9ac', e.alt ? 0.6 : 0.4, 4, 0.2)
        break
      case Tool.breaker:
        if (e.alt) {
          rings.add('air', x + dx * 0.05, y + dy * 0.05, z + dz * 0.05, dx, dy, dz, 0.05, 0.42 * near, 0.2, 0.022, air.bright)
          for (let i = 0; i < 4; i++) out(jet, 11 - i * 2, (random() - 0.5) * 2, 0, near * 1.8)
        } else {
          for (let i = 0; i < 2; i++) sprites.add(flash, x + dx * (0.05 + i * 0.12), y + dy * (0.05 + i * 0.12), z + dz * (0.05 + i * 0.12), vx + dx * 2, vy + dy * 2, vz + dz * 2, near * (2.4 - i * 0.7))
          sprites.spray(jet, 6, x, y, z, dx, dy, dz, 6, 14, 0.42, near * 1.7)
          sprites.spray(spark, mine ? 5 : 9, x, y, z, dx, dy, dz, 7, 18, 0.35, near)
        }
        out(vent, 0.5, 6, 1, near * 2.2); out(vent, 0.5, -6, 1, near * 2.2)
        sprites.spray(smoke, 2, x, y, z, dx, dy, dz, 1, 2.5, 0.4, near)
        kit.flash(x + dx * before, y + dy * before, z + dz * before, '#ffd2a0', e.alt ? 1.2 : 3, 7, 0.08)
        break
      case Tool.piledriver:
        if (e.alt) break
        rings.add('air', x + dx * 0.05, y + dy * 0.05, z + dz * 0.05, dx, dy, dz, 0.06, 0.5 * near, 0.22, 0.03, air.bright)
        rings.add('air', x + dx * 0.3, y + dy * 0.3, z + dz * 0.3, dx, dy, dz, 0.04, 0.3 * near, 0.18, 0.018, air.bright, 0, 0.015)
        sprites.spray(jet, 7, x, y, z, dx, dy, dz, 5, 15, 0.3, near * 2)
        // The recoil of the hammer leaves at the back.
        for (const side of [1, -1]) sprites.add(jet, x - dx * 0.75, y - dy * 0.75, z - dz * 0.75, vx - dx * 5 + rx * side * 4, vy - dy * 5 + 0.6, vz - dz * 5 + rz * side * 4, near * 1.6)
        sprites.spray(smoke, 3, x, y, z, dx, dy, dz, 1, 3, 0.4, near * 1.3)
        kit.flash(x + dx * before, y + dy * before, z + dz * before, '#ffe6cc', 1.3, 6, 0.08)
        break
      case Tool.plumbline:
        sprites.add(flash, x + dx * 0.06, y + dy * 0.06, z + dz * 0.06, vx, vy, vz, near * 1.5)
        out(vent, -1, 9, 1.6, near * 2); out(vent, -1, -9, 1.6, near * 2)
        out(jet, 16, 0, 0, near * 1.4)
        kit.flash(x + dx * before, y + dy * before, z + dz * before, '#f4efff', 2.4, 7, 0.09)
    }
  }

  shot(e: Shot): void {
    const { kit, from } = this, now = kit.time
    let dx = e.tx - e.x, dy = e.ty - e.y, dz = e.tz - e.z
    const size = Math.hypot(dx, dy, dz) || 1
    dx /= size; dy /= size; dz /= size
    if (e.tool === Tool.arc) {
      const beam = this.beams[e.slot]
      if (!beam) return
      if (beam.until < now) beam.next = now
      beam.until = now + 0.095
      beam.far = size; beam.victim = e.victim; beam.surface = e.surface
      return
    }
    kit.options.muzzle(e.slot, from)
    const { ribbons, pins, rings } = kit, way = Math.hypot(e.tx - from.x, e.ty - from.y, e.tz - from.z), mine = e.slot === kit.options.self
    if (e.tool === Tool.riveter) {
      if (way > 1.2) {
        const piece = ribbons.add(tracer, from.x, from.y, from.z, now, e.tx, e.ty, e.tz, now + way / HEAD)
        if (mine) this.hold(piece, e, now + way / HEAD)
        ribbons.add(wake, from.x, from.y, from.z, now, e.tx, e.ty, e.tz, now + way / HEAD)
      }
    } else {
      const piece = ribbons.add(plumb, from.x, from.y, from.z, now, e.tx, e.ty, e.tz, now, 0, edgeOf(kit.wears[e.slot] ?? air.bright, 5))
      if (mine) this.hold(piece, e, now)
      // Collars of pressed air give the line a scale. They run away from whoever fired it.
      for (let i = 0, far = mine ? 5 : 1.5; i < 9 && far < way; i++, far += 2.2 + i * 0.7) {
        rings.add('air', from.x + (e.tx - from.x) / way * far, from.y + (e.ty - from.y) / way * far, from.z + (e.tz - from.z) / way * far, dx, dy, dz, 0.03, 0.22, 0.26, 0.012, light3(air.bright, 0.7), 0, i * 0.006)
      }
    }
    const wet = surfaceBetween(kit, e.x, e.y, e.z, e.tx, e.ty, e.tz)
    if (wet < 1) splash(kit, e.x + (e.tx - e.x) * wet, e.y + (e.ty - e.y) * wet, e.z + (e.tz - e.z) * wet, e.tool === Tool.riveter ? 0.8 : 2.5)
    if (e.surface && wet > 1) {
      const heavy = e.tool === Tool.plumbline ? 3 : 1
      strike(kit, e.surface, e.tx, e.ty, e.tz, e.nx, e.ny, e.nz, dx, dy, dz, heavy)
      if (kit.away(e.tx, e.ty, e.tz) < 45) {
        // The pin sits half in the wall and leans back to where it came from.
        const lean = 0.7, px = e.nx - dx * lean, py = e.ny - dy * lean, pz = e.nz - dz * lean, s = Math.hypot(px, py, pz) || 1
        pins.add(e.tx - e.nx * 0.008, e.ty - e.ny * 0.008, e.tz - e.nz * 0.008, px / s, py / s, pz / s, heavy > 1 ? 0.012 : 0.0085, heavy > 1 ? 0.11 : 0.052, heavy > 1 ? 18 : 11)
      }
    }
  }

  private hold(piece: number, e: Shot, there: number): void {
    const held = this.held[this.next]!
    this.next = (this.next + 1) % this.held.length
    held.piece = piece; held.since = this.kit.time; held.until = held.since + HOLD; held.there = there
    held.x = e.tx; held.y = e.ty; held.z = e.tz
  }

  tether(e: Extract<GameEvent, { type: 'tether' }>): void {
    const state = this.tethers[e.slot]
    if (!state) return
    if (e.on && !state.on) state.since = this.kit.time
    state.on = e.on
    if (!e.on) return
    const { sprites, rings } = this.kit
    sprites.spray(arcSpark, 14, e.x, e.y, e.z, 0, 0.2, 0, 2, 9, 1.6, 1)
    rings.add('air', e.x, e.y, e.z, this.ahead.x, this.ahead.y, this.ahead.z || 1, 0.05, 0.4, 0.2, 0.025, arc.edge)
    this.kit.flash(e.x, e.y, e.z, '#d9ceff', 2, 5, 0.1)
  }

  update(frame: Frame): void {
    const { kit, from } = this, now = kit.time
    for (const line of this.held) {
      if (now >= line.until) continue
      kit.options.muzzle(kit.options.self, from)
      kit.ribbons.move(line.piece, from.x, from.y, from.z, line.since, line.x, line.y, line.z, line.there)
    }
    this.beams.forEach((beam, slot) => { if (now < beam.until) this.beam(beam, slot, frame) })
    for (const r of frame.runners) if (r.tether && r.alive) this.line(r)
  }

  private beam(beam: Beam, slot: number, frame: Frame): void {
    const { kit, from, ahead, trace } = this, now = kit.time, r = this.who(frame, slot)
    if (!r?.alive) return
    kit.options.muzzle(slot, from)
    aim(r.yaw, r.pitch, ahead)
    const ex = r.x, ey = r.y + r.eye, ez = r.z, reach = tools.arc.range
    // Between two events the beam follows the hand. Its length comes from the world, and from the body it holds.
    frame.space.ray(trace, ex, ey, ez, ex + ahead.x * reach, ey + ahead.y * reach, ez + ahead.z * reach, Blocks.shots)
    let far = trace.t * reach
    const victim = beam.victim >= 0 ? this.who(frame, beam.victim) : undefined
    if (victim) far = Math.min(far, beam.far)
    const tx = ex + ahead.x * far, ty = ey + ahead.y * far, tz = ez + ahead.z * far
    const { bolts, sprites } = kit, until = now + 0.001, { x, y, z } = from, mine = slot === kit.options.self, arm = mine ? ownTwig : twig
    bolts.add(mine ? ownMain : main, x, y, z, tx, ty, tz, beam.seed, until)
    bolts.add(mine ? ownSecond : second, x, y, z, tx, ty, tz, beam.seed + 0.37, until)
    for (let i = 0; i < 6; i++) {
      // Each arm lives for a few beats, then another one grows elsewhere.
      const life = Math.floor(now * 9 + i * 1.7), at = (Math.sin(life * 12.9898 + i * 78.2) * 43758.5) % 1, k = Math.abs(at)
      bolts.add(arm, x, y, z, tx, ty, tz, beam.seed, until, 0.1 + k * 0.82, 0.3 + Math.abs((at * 7.3) % 1) * 0.75, k * 40)
    }
    const hit = victim !== undefined || trace.t < 1
    sprites.add(contact, x, y, z, 0, 0, 0, mine ? 0.4 : 0.7)
    if (hit) sprites.add(contact, tx - ahead.x * 0.03, ty - ahead.y * 0.03, tz - ahead.z * 0.03, 0, 0, 0, 1)
    if (now >= beam.next) {
      beam.next = now + 0.045
      // One steady light. Two for each beam would push every other light out.
      kit.flash(tx - ahead.x * 0.6, ty - ahead.y * 0.6, tz - ahead.z * 0.6, '#d6ccff', hit ? 1 : 0.4, 5, 0.16)
      if (hit) {
        sprites.add(star, tx - ahead.x * 0.05, ty - ahead.y * 0.05, tz - ahead.z * 0.05, 0, 0, 0, 1)
        const nx = victim ? -ahead.x : trace.nx, ny = victim ? -ahead.y : trace.ny, nz = victim ? -ahead.z : trace.nz
        sprites.spray(arcSpark, 4, tx + nx * 0.02, ty + ny * 0.02, tz + nz * 0.02, nx, ny + 0.2, nz, 2, 8, 0.9)
      }
    }
    if (hit && !victim) {
      // Short arms feel over the surface around the point.
      const { nx, ny, nz } = trace
      for (let i = 0; i < 3; i++) {
        const turn = Math.floor(now * 14 + i * 5.3) * 2.399 + i * 2.1, wide = 0.16 + 0.12 * Math.sin(turn * 3.7)
        const ux = Math.abs(ny) < 0.9 ? nz : 1, uz = Math.abs(ny) < 0.9 ? -nx : 0, s = Math.hypot(ux, uz) || 1
        const ax = ux / s, az = uz / s, bx = ny * az, by = nz * ax - nx * az, bz = -ny * ax
        const c = Math.cos(turn) * wide, d = Math.sin(turn) * wide
        bolts.add(twig, tx, ty, tz, tx + ax * c + bx * d + nx * 0.02, ty + by * d + ny * 0.02, tz + az * c + bz * d + nz * 0.02, turn % 1, until)
      }
    }
  }

  private line(r: VisibleRunner): void {
    const { kit, from } = this, state = this.tethers[r.slot]!, now = kit.time
    kit.options.muzzle(r.slot, from)
    const { x, y, z } = from, age = now - state.since
    const wear = kit.wears[r.slot] ?? air.bright
    // Taut: the core is dead straight in the colour of its owner. Thin arcs wind around it, wild at first and tight under load.
    kit.ribbons.add(taut, x, y, z, now, r.tetherX, r.tetherY, r.tetherZ, now, 0, edgeOf(wear, 5), state.seed)
    const wild = 1 + 2.2 * Math.exp(-age * 9)
    slack.stray = strand.stray * wild
    kit.bolts.add(slack, x, y, z, r.tetherX, r.tetherY, r.tetherZ, state.seed, now + 0.001)
    kit.bolts.add(slack, x, y, z, r.tetherX, r.tetherY, r.tetherZ, state.seed + 0.5, now + 0.001)
    kit.sprites.add(contact, r.tetherX, r.tetherY, r.tetherZ, 0, 0, 0, 0.7)
    if (now < state.next) return
    state.next = now + 0.04
    kit.sprites.spray(arcSpark, 1, r.tetherX, r.tetherY, r.tetherZ, 0, 0, 0, 1, 4, 1.8, 0.8)
    kit.flash(r.tetherX, r.tetherY, r.tetherZ, '#d6ccff', 0.6, 3.5, 0.16)
  }
}
const slack: BoltLook = { ...strand }
const taut: RibbonLook = { kind: 'heat', life: 0.001, width: [0.022, 0.022], core: light('#fbf8ff', 7), edge: [0, 0, 0], share: 0.35, fade: 0.2 }

const mixed: [number, number, number] = [0, 0, 0]
/** The colour of a runner as light. */
export function edgeOf(wear: Light3, power: number): Light3 { mixed[0] = wear[0] * power; mixed[1] = wear[1] * power; mixed[2] = wear[2] * power; return mixed }
const light3 = (c: Light3, k: number): Light3 => { mixed[0] = c[0] * k; mixed[1] = c[1] * k; mixed[2] = c[2] * k; return mixed }
