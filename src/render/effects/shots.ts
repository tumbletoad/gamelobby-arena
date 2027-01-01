// The tools: what leaves the mouth, the line it takes and what happens at its end.
import { Vector3 } from 'three/webgpu'
import type { Frame, VisibleRunner } from '../../net/client.ts'
import { aim } from '../../sim/math.ts'
import { Blocks, createTrace } from '../../sim/solids.ts'
import { tools } from '../../sim/tuning.ts'
import { Tool, type GameEvent } from '../../sim/types.ts'
import type { BoltLook } from './bolts.ts'
import type { Kit } from './kit.ts'
import { CLING, type Along, type Shining } from './mouths.ts'
import { air, arc, heat, light, random, type Light3 } from './looks.ts'
import type { RibbonLook } from './ribbons.ts'
import { sheet } from './sheet.ts'
import { spark, splash, strike, surfaceBetween } from './strike.ts'
import type { SpriteLook } from './sprites.ts'

type Shot = Extract<GameEvent, { type: 'shot' }>
type Fire = Extract<GameEvent, { type: 'fire' }>

/** Hot gas that leaves an opening. Two pictures long, white at the mouth, orange where it thins out, and gone. */
const flames: readonly SpriteLook[] = sheet.flames.map(cells => ({ cells, life: [0.03, 0.036], size: [0.06, 0.09], vary: 0.2, from: [0.03, 0.026, 0.022], heat: 1.08, cool: 0.55, cover: 0.55, root: 0.02, fade: 0.25, soft: 0.05 }))
/** The same gas for whoever looks along it. */
const flash: SpriteLook = { cells: sheet.flash, life: [0.026, 0.03], size: [0.06, 0.085], vary: 0.2, from: [0.03, 0.026, 0.022], heat: 1, cool: 0.7, cover: 0.4, fade: 0.3, soft: 0.05 }
const glow: SpriteLook = { cells: sheet.glow, round: 0.4, life: [0.05, 0.06], size: [0.16, 0.1], from: light('#ffe3bf', 1.6), fade: 1.5 }
/** Air that leaves a mouth. White, because it is cold and full of fog. */
const jet: SpriteLook = { cells: sheet.jet, life: [0.16, 0.26], size: [0.045, 0.13], from: air.plain, cover: 0.42, lit: 1, erode: 0.5, root: 0.035, fade: 0.7, soft: 0.05 }
const vent: SpriteLook = { ...jet, life: [0.12, 0.2], size: [0.02, 0.07], cover: 0.36 }
const smoke: SpriteLook = { cells: sheet.puff, life: [0.4, 0.7], size: [0.08, 0.32], drag: 4, fall: -0.8, from: light('#c9c6c0'), cover: 0.3, lit: 1, erode: 1, spin: 0.15, fade: 0.8 }

/** Dark sides hold the bright middle together. Without them it is lost on a wall in the sun. */
const tracer: RibbonLook = { kind: 'heat', life: 0.055, width: [0.014, 0.005], core: heat.white, edge: light('#ffb787', 0.55), share: 0.42, cover: 0.72, fade: 1.6 }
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

/** A line that has just left. It stays at the mouth for `HOLD` seconds, because the mouth moves on. */
interface Held { slot: number; piece: number; until: number; since: number; there: number; x: number; y: number; z: number }
const HOLD = 0.08
/** A beam that stays on while its events keep coming. */
interface Beam {
  until: number; far: number; victim: number; surface: Shot['surface']; next: number; seed: number
  /** The lights and the needles at its end, which go where it goes. */
  lights: { until: number; move(at: Vector3): void }[]
  star: { index: number; until: number }
  /** When its last sparks flew, and the part of a spark that is still owed. */
  sparked: number; owed: number
}
/** Seconds of each of these lights. */
const SHINE = 0.16
/** What a shot does to the room around it. The Riveter has one light that breathes, so its life says nothing. */
const shine = {
  riveter: { color: '#ffd2a0', day: [0.4, 4, 0], dark: [2.2, 8, 0] },
  rivet: { color: '#ffd2a0', day: [0.6, 4, 0.2], dark: [3, 7, 0.22] },
  breaker: { color: '#ffd2a0', day: [3, 7, 0.08], dark: [5.5, 8, 0.12] },
  puck: { color: '#ffd2a0', day: [1.2, 7, 0.08], dark: [3, 8, 0.12] },
  piledriver: { color: '#ffdcb8', day: [1.3, 6, 0.08], dark: [9, 11, 0.26] },
  plumbline: { color: '#f4efff', day: [2.4, 7, 0.09], dark: [8, 10, 0.14] },
} satisfies Record<string, Shining>
/** Turns a length in metres into the speed that a flame of this file is drawn with. */
const REACH = 1 / 0.02
/** Sparks per second at the end of a beam. */
const SPARKS = 90

export class Shots {
  private readonly kit: Kit
  private readonly beams: Beam[]
  private readonly tethers: { on: boolean; since: number; next: number; seed: number }[]
  private readonly held: Held[] = Array.from({ length: 48 }, () => ({ slot: 0, piece: 0, until: -1, since: 0, there: 0, x: 0, y: 0, z: 0 }))
  private next = 0
  private readonly from = new Vector3()
  private readonly spot = new Vector3()
  private readonly ahead = { x: 0, y: 0, z: 0 }
  private readonly trace = createTrace()

  constructor(kit: Kit) {
    this.kit = kit
    this.beams = kit.wears.map((_, i) => ({ until: -1, far: 0, victim: -1, surface: null, next: 0, seed: i * 1.37 + 0.2, lights: [], star: { index: 0, until: -1 }, sparked: 0, owed: 0 }))
    this.tethers = kit.wears.map((_, i) => ({ on: false, since: 0, next: 0, seed: i * 2.11 + 0.7 }))
  }

  private who(frame: Frame, slot: number): VisibleRunner | undefined {
    for (const r of frame.runners) if (r.slot === slot) return r
    return undefined
  }

  fire(e: Fire, frame: Frame): void {
    const { slot, tool, alt } = e, { kit } = this, { mouths } = kit
    if (!this.who(frame, slot) || tool === Tool.arc) return
    mouths.open(slot, frame)
    // The own tool sits so close to its mouth that every shot would light it up white. There the light stands further ahead.
    const mine = slot === kit.options.self, near = mine ? 0.55 : 1, before = mine ? 1 : 0.15
    /** Gas from an opening `at` the mouth, `long` metres forward, to the right and up. */
    const burn = (at: Along, long: Along, wide = 1) => mouths.sprite(slot, flames[Math.floor(random() * 3)]!, at, [long[0] * REACH * near, long[1] * REACH * near, long[2] * REACH * near], near * wide)
    /** Pneumatic tools blow off to both sides, `at` metres before the mouth and beside the bore. */
    const vents = (at: number, beside: number, back: number, side: number, up: number, scale: number) => { for (const way of [1, -1]) mouths.sprite(slot, vent, [at, beside * way, 0], [back, side * way, up], near * scale, CLING) }
    switch (tool) {
      case Tool.riveter:
        if (alt) {
          mouths.sprite(slot, glow, [0, 0, 0], [0, 0, 0], near)
          for (let i = 0; i < 3; i++) mouths.sprite(slot, jet, [0, 0, 0], [9 - i * 2.5, 0, 0], near * (1.1 + i * 0.25), CLING)
          mouths.ring(slot, 0.06, 0.03, 0.17 * near + 0.05, 0.16, 0.012, air.bright)
        } else {
          burn([0, 0, 0], [0.34, 0, 0])
          mouths.sprite(slot, flash, [0.02, 0, 0], [0, 0, 0], near)
          mouths.sprite(slot, jet, [0, 0, 0], [7, 0, 0.1], near, CLING)
          // Slanted ports on both sides of the hammer.
          vents(-0.34, 0.022, 1.6, 3.4, 0.6, 1)
        }
        if (alt) mouths.light(slot, before, shine.rivet)
        else mouths.glow(slot, before, shine.riveter)
        break
      case Tool.breaker:
        if (alt) {
          mouths.ring(slot, 0.05, 0.05, 0.42 * near, 0.2, 0.022, air.bright)
          for (let i = 0; i < 4; i++) mouths.sprite(slot, jet, [0, 0, 0], [11 - i * 2, (random() - 0.5) * 2, 0], near * 1.8, CLING)
        } else {
          // Nine bores in a wide throat, so the gas leaves as a fan.
          for (const side of [-1, 0, 1]) burn([-0.02, side * 0.045, 0], [side ? 0.46 : 0.62, side * 0.13, 0], side ? 1.5 : 1.9)
          mouths.sprite(slot, flash, [0.03, 0, 0], [0, 0, 0], near * 1.7)
          mouths.spray(slot, jet, 6, 6, 14, 0.42, near * 1.7)
          mouths.spray(slot, spark, mine ? 5 : 9, 7, 18, 0.35, near, 0.02)
        }
        vents(-0.02, 0.07, 0.5, 6, 1, 2.2)
        mouths.spray(slot, smoke, 2, 1, 2.5, 0.4, near)
        mouths.light(slot, before, alt ? shine.puck : shine.breaker)
        break
      case Tool.piledriver:
        if (alt) break
        // Forward out of the bore, and through the slots left, right and on top.
        burn([0, 0, 0], [0.5, 0, 0], 2)
        for (const side of [1, -1]) burn([-0.025, side * 0.05, 0], [0.1, side * 0.36, 0], 1.3)
        burn([-0.025, 0, 0.05], [0.1, 0, 0.3], 1.2)
        mouths.sprite(slot, flash, [0.03, 0, 0], [0, 0, 0], near * 1.8)
        mouths.ring(slot, 0.05, 0.06, 0.5 * near, 0.22, 0.03, air.bright)
        mouths.ring(slot, 0.3, 0.04, 0.3 * near, 0.18, 0.018, air.bright, 0.015)
        mouths.spray(slot, jet, 7, 5, 15, 0.3, near * 2)
        // The recoil of the hammer leaves at the back.
        for (const side of [4, -4]) mouths.sprite(slot, jet, [-0.75, 0, 0], [-5, side, 0.6], near * 1.6, CLING)
        mouths.spray(slot, smoke, 3, 1, 3, 0.4, near * 1.3)
        mouths.light(slot, before, shine.piledriver)
        break
      case Tool.plumbline:
        // A thin needle of gas along the line, and two through the open sides of the head.
        burn([0, 0, 0], [0.42, 0, 0], 0.9)
        for (const side of [1, -1]) burn([-0.03, side * 0.012, 0], [0.06, side * 0.36, 0.02], 0.9)
        mouths.sprite(slot, flash, [0.02, 0, 0], [0, 0, 0], near * 1.1)
        vents(-0.03, 0.012, -1, 9, 1.6, 2)
        mouths.sprite(slot, jet, [0, 0, 0], [16, 0, 0], near * 1.4, CLING)
        mouths.light(slot, before, shine.plumbline)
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
      if (beam.until < now) { beam.next = beam.sparked = now; beam.owed = 1 }
      beam.until = now + 0.095
      beam.far = size; beam.victim = e.victim; beam.surface = e.surface
      return
    }
    kit.options.muzzle(e.slot, from)
    const { ribbons, pins, rings } = kit, way = Math.hypot(e.tx - from.x, e.ty - from.y, e.tz - from.z), mine = e.slot === kit.options.self
    if (e.tool === Tool.riveter) {
      if (way > 1.2) {
        const piece = ribbons.add(tracer, from.x, from.y, from.z, now, e.tx, e.ty, e.tz, now + way / HEAD)
        this.hold(piece, e, now + way / HEAD)
        this.hold(ribbons.add(wake, from.x, from.y, from.z, now, e.tx, e.ty, e.tz, now + way / HEAD), e, now + way / HEAD)
      }
    } else {
      const piece = ribbons.add(plumb, from.x, from.y, from.z, now, e.tx, e.ty, e.tz, now, 0, edgeOf(kit.wears[e.slot] ?? air.bright, 5))
      this.hold(piece, e, now)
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
    held.slot = e.slot; held.piece = piece; held.since = this.kit.time; held.until = held.since + HOLD; held.there = there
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
      if (now >= line.until || !this.who(frame, line.slot)) continue
      kit.options.muzzle(line.slot, from)
      kit.ribbons.move(line.piece, from.x, from.y, from.z, line.since, line.x, line.y, line.z, line.there)
    }
    this.beams.forEach((beam, slot) => { if (now < beam.until) this.beam(beam, slot, frame) })
    for (const r of frame.runners) if (r.tether && r.alive) this.line(r)
  }

  private beam(beam: Beam, slot: number, frame: Frame): void {
    const { kit, from, ahead, trace } = this, now = kit.time, r = this.who(frame, slot)
    if (!r?.alive || r.tool !== Tool.arc) return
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
    while (beam.lights[0] && beam.lights[0].until <= now) beam.lights.shift()
    this.spot.set(tx - ahead.x * 0.6, ty - ahead.y * 0.6, tz - ahead.z * 0.6)
    for (const shine of beam.lights) shine.move(this.spot)
    if (now >= beam.next) {
      beam.next = now + 0.045
      // One steady light. Two for each beam would push every other light out.
      const { move } = kit.flash(tx - ahead.x * 0.6, ty - ahead.y * 0.6, tz - ahead.z * 0.6, '#d6ccff', hit ? 1 : 0.4, 5, SHINE)
      beam.lights.push({ until: now + SHINE, move })
      if (hit) { beam.star.index = sprites.add(star, 0, 0, 0, 0, 0, 0, 1); beam.star.until = now + star.life[1] }
    }
    if (now < beam.star.until) {
      const { pool } = sprites, row = beam.star.index * pool.stride
      pool.data[row] = tx - ahead.x * 0.05; pool.data[row + 1] = ty - ahead.y * 0.05; pool.data[row + 2] = tz - ahead.z * 0.05
      pool.touch(beam.star.index, pool.until)
    }
    // A few sparks in every picture. In bursts they would hang where the beam was, whenever somebody turns.
    beam.owed = hit ? Math.min(6, beam.owed + (now - beam.sparked) * SPARKS) : 0
    beam.sparked = now
    if (beam.owed >= 1) {
      const count = Math.floor(beam.owed), nx = victim ? -ahead.x : trace.nx, ny = victim ? -ahead.y : trace.ny, nz = victim ? -ahead.z : trace.nz
      beam.owed -= count
      sprites.spray(arcSpark, count, tx + nx * 0.02, ty + ny * 0.02, tz + nz * 0.02, nx, ny + 0.2, nz, 2, 8, 0.9)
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
