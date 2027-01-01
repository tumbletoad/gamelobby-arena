// What a surface answers when something hits it.
import type { Surface } from '../../sim/solids.ts'
import type { BitLook } from './bits.ts'
import type { Kit } from './kit.ts'
import { heat, light, random, surfaceOf, water, type Light3 } from './looks.ts'
import type { MarkLook } from './marks.ts'
import { sheet, stamps } from './sheet.ts'
import type { SpriteLook } from './sprites.ts'

export const spark: SpriteLook = { cells: sheet.spark, life: [0.12, 0.34], size: [0.011, 0.007], vary: 0.4, drag: 2.2, fall: 15, from: heat.straw, to: heat.dull, cool: 0.8, stretch: 0.028, fade: 1.2, soft: 0.02 }
export const dust: SpriteLook = { cells: sheet.puff, life: [0.4, 0.62], size: [0.1, 0.42], drag: 7, fall: 0.6, from: [0.7, 0.7, 0.7], cover: 0.8, lit: 1, erode: 0.3, spin: 0.08, fade: 0.8, soft: 0.25 }
/** Dust that a hit presses out of a surface. */
const spurt: SpriteLook = { cells: sheet.jet, life: [0.16, 0.26], size: [0.05, 0.13], from: [0.8, 0.8, 0.8], cover: 0.8, lit: 1, erode: 0.5, root: 0.05, fade: 0.7, soft: 0.05 }
export const bubble: SpriteLook = { cells: sheet.bubble, life: [0.6, 1.4], size: [0.012, 0.02], vary: 0.6, drag: 3.5, fall: -3.2, from: light('#e4f5f5', 1.4), cover: 0.9, lit: 1, fade: 0.3, soft: 0.03, upright: true }
/** A handful of small ones that travel together. */
export const froth: SpriteLook = { ...bubble, cells: sheet.froth, size: [0.05, 0.1], cover: 0.8, upright: false }
const murk: SpriteLook = { ...dust, life: [0.6, 1], drag: 5, fall: -0.1, cover: 0.5 }
const crumb: BitLook = { shape: [0.016, 0.012, 0.008], life: [0.5, 0.9], drag: 0.6, fall: 20, spin: 7, color: [1, 1, 1], shine: 0.02 }
const splinter: BitLook = { ...crumb, shape: [0.034, 0.004, 0.003], spin: 5, drag: 2 }
const sliver: BitLook = { ...crumb, shape: [0.02, 0.013, 0.002], spin: 8, shine: 0.7 }
const flake: BitLook = { ...crumb, shape: [0.012, 0.009, 0.005], drag: 1.2 }
export const bits = { crumb, splinter, sliver, flake }
export const hole: Record<'chip' | 'dent' | 'crack' | 'chips', MarkLook> = {
  chip: { stamp: stamps.chip, size: [0.07, 0.1], life: 14, cover: 0.95, relief: 0.9 },
  chips: { stamp: stamps.chips, size: [0.07, 0.11], life: 12, cover: 0.9, relief: 0.8 },
  dent: { stamp: stamps.dent, size: [0.05, 0.07], life: 14, cover: 0.9, relief: 1 },
  crack: { stamp: stamps.crack, size: [0.1, 0.16], life: 14, cover: 0.95, relief: 0.8 },
}
const drop: SpriteLook = { cells: sheet.drop, life: [0.3, 0.6], size: [0.016, 0.01], vary: 0.6, drag: 0.8, fall: 17, from: water.foam, cover: 0.75, lit: 1, stretch: 0.025, fade: 0.6, soft: 0.02 }
const spout: SpriteLook = { cells: sheet.splash, life: [0.34, 0.44], size: [0.14, 0.3], vary: 0.2, drag: 3, fall: 5, from: water.foam, cover: 0.85, lit: 1, erode: 0.5, fade: 0.4, soft: 0.05, upright: true }
/** Water that a burst throws up. It rises slowly and falls back. */
const column: SpriteLook = { ...spout, life: [0.75, 1], size: [0.5, 1.2], vary: 0.25, drag: 1.2, fall: 8, from: light('#e9f1f1', 1.7), cover: 0.95 }
/** The body of that water, white and dense. */
const boil: SpriteLook = { cells: sheet.burst, life: [0.6, 0.95], size: [0.3, 0.8], vary: 0.3, drag: 1.4, fall: 10, from: light('#eef4f4', 1.9), cover: 0.95, lit: 1, erode: 1, spin: 0.1, fade: 0.9, soft: 0.25 }
const spray: SpriteLook = { cells: sheet.mist, life: [0.35, 0.6], size: [0.1, 0.42], drag: 4, fall: 2.5, from: water.foam, cover: 0.3, lit: 1, erode: 0.7, fade: 1, soft: 0.25 }

/** `size` 1 is a rivet. The direction is the one it flew in. */
export function strike(kit: Kit, surface: Surface | null, x: number, y: number, z: number, nx: number, ny: number, nz: number, dx: number, dy: number, dz: number, size = 1, marked = true): void {
  const look = surfaceOf(surface), { sprites, bits: solids, marks } = kit
  const far = kit.away(x, y, z), floor = ny > 0.7 ? y : kit.floor(x + nx * 0.05, y + ny * 0.05, z + nz * 0.05)
  const into = dx * nx + dy * ny + dz * nz
  // Half way between the mirror and straight out.
  const rx = dx - 1.6 * into * nx, ry = dy - 1.6 * into * ny, rz = dz - 1.6 * into * nz
  const ox = x + nx * 0.02, oy = y + ny * 0.02, oz = z + nz * 0.02
  const many = far < 30 ? 1 : 0.5
  if (kit.space.water(ox, oy, oz) > oy) {
    // Water stops the grit. A little air and a cloud of dirt are all that it gives.
    sprites.spray(froth, Math.round(2 + size), ox, oy, oz, nx, ny, nz, 0.6, 3, 0.8, 0.7 * Math.sqrt(size))
    sprites.add(murk, ox, oy, oz, nx * 1.5, ny * 1.5, nz * 1.5, look.dusty * 0.5 * size + 0.4, look.dust)
  } else {
    sprites.spray(spark, Math.round((2 + 9 * look.sparks) * Math.sqrt(size) * many), ox, oy, oz, rx, ry, rz, 3, 12 * Math.sqrt(size), 0.75, Math.sqrt(size), undefined, floor)
    sprites.add(dust, ox, oy, oz, nx * 2.4, ny * 2.4, nz * 2.4, look.dusty * 0.55 * size + 0.3, look.dust)
    if (look.dusty > 0.4) sprites.add(spurt, x, y, z, (nx + rx * 0.6) * 5, (ny + ry * 0.6) * 5, (nz + rz * 0.6) * 5, Math.sqrt(look.dusty * size), look.dust)
    if (look.bits && far < 25) solids.spray(bits[look.bits], Math.round(3 + 2 * size), ox, oy, oz, nx, ny, nz, 1.5, 5, 0.7, Math.sqrt(size), look.bit, undefined, floor)
  }
  if (marked) marks.add(hole[look.hole], x, y, z, nx, ny, nz, dark(look.inside), look.inside, surface === 'rubber' || surface === 'sand' ? 0 : 3, Math.sqrt(size))
}

const shade: [number, number, number] = [0, 0, 0]
const dark = (c: Light3): Light3 => { shade[0] = c[0] * 0.16; shade[1] = c[1] * 0.15; shade[2] = c[2] * 0.14; return shade }

/** Something enters or leaves water. `size` 1 is a rivet, 6 a runner. */
export function splash(kit: Kit, x: number, y: number, z: number, size: number): void {
  const wide = Math.sqrt(size)
  kit.sprites.add(spout, x, y + 0.1 * wide, z, 0, 0.5 * wide, 0, wide)
  kit.sprites.spray(drop, Math.round(5 + size * 5), x, y, z, 0, 1, 0, 1.6 * wide, 3.2 * wide, 0.55, 0.7 + wide * 0.3, undefined, y)
  if (size > 2) kit.sprites.spray(spray, 5, x, y + 0.1, z, 0, 1, 0, 0.6, 1.8, 0.8, wide * 0.7)
  kit.rings.add('ripple', x, y + 0.01, z, 0, 1, 0, 0.05, 0.55 * wide, 0.7 + wide * 0.25, 0.06 * wide, water.foam, 0.5)
}

/** Height of the water between two points of a straight way, as a fraction of it. 2 when it stays dry or wet. */
export function surfaceBetween(kit: Kit, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const height = kit.space.water(bx, by, bz)
  if (height === -Infinity || by >= height || ay <= height) return 2
  return (ay - height) / (ay - by)
}
/** A burst just under the surface. `size` 1 lifts it about two metres. */
export function plume(kit: Kit, x: number, y: number, z: number, size: number): void {
  for (let i = 0; i < 5; i++) {
    // One tall column in the middle, four lower ones lean away from it.
    const a = i * Math.PI / 2 + 0.6, out = i ? 1 : 0, c = Math.cos(a) * out, d = Math.sin(a) * out
    kit.sprites.add(column, x + c * 0.4 * size, y + 0.55 * size, z + d * 0.4 * size, c * 1.2, i ? 3.4 : 6, d * 1.2, size * (i ? 0.75 : 1.1))
  }
  for (let i = 0; i < 9; i++) kit.sprites.add(boil, x + (random() - 0.5) * 0.4 * size, y + 0.1, z + (random() - 0.5) * 0.4 * size, (random() - 0.5) * 1.6, 2 + i * 0.9, (random() - 0.5) * 1.6, size * (1.25 - i * 0.07))
  kit.sprites.spray(drop, 34, x, y, z, 0, 1, 0, 3, 10.5, 0.42, 1.5, undefined, y)
  kit.sprites.spray(spray, 7, x, y + 0.3, z, 0, 1, 0, 1, 4.5, 0.6, 2 * size)
  kit.rings.add('ripple', x, y + 0.01, z, 0, 1, 0, 0.3, 4.2 * size, 1.5, 0.17, water.foam, 0.5)
}
export const armourDark = light('#3a4145')
