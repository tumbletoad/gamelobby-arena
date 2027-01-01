// Bursts. First a white core for a picture or two, then the front of dense air that stands exactly where the damage ends, then what the place gives up.
import type { GameEvent } from '../../sim/types.ts'
import type { BitLook } from './bits.ts'
import { WEAK } from './calm.ts'
import type { FrontLook } from './fronts.ts'
import type { Kit } from './kit.ts'
import { air, heat, light, random, surfaceOf, type Light3 } from './looks.ts'
import type { MarkLook } from './marks.ts'
import { sheet, stamps } from './sheet.ts'
import type { SpriteLook } from './sprites.ts'
import { bits, bubble, dust, froth, plume, spark, splash } from './strike.ts'

type Explode = Extract<GameEvent, { type: 'explode' }>

const front: FrontLook = { grow: 0.034, hold: 0.046, fade: 0.09, start: 0.35, rim: light('#fff3e4', 0.9), paint: 2.6, bend: 1, line: 0.14 }
const core: SpriteLook = { cells: sheet.flash, life: [0.045, 0.06], size: [0.7, 1.3], vary: 0.12, from: [0.03, 0.026, 0.022], heat: 1.15, cool: 0.8, cover: 0.3, fade: 0.6, soft: 0.5 }
/** Gas that breaks out of the burst before its smoke does. */
const lances: readonly SpriteLook[] = sheet.flames.map(cells => ({ cells, life: [0.032, 0.05], size: [0.17, 0.26], vary: 0.35, from: [0.03, 0.026, 0.022], heat: 1.1, cool: 0.9, cover: 0.3, root: 0.032, fade: 0.6, soft: 0.3 }))
const bloom: SpriteLook = { cells: sheet.glow, round: 1, life: [0.09, 0.09], size: [1.5, 1.1], vary: 0, from: light('#ffd9b0', 1.5), fade: 1.6, soft: 0.8 }
/** Black smoke that still burns inside while it opens. The fire shows in its folds and is out after a tenth of a second. */
const fire: SpriteLook = { cells: sheet.burst, life: [0.28, 0.45], size: [0.32, 0.9], vary: 0.35, drag: 10, fall: -1, from: light('#484847'), to: light('#8b8b87'), heat: 1.3, cool: 5.5, cover: 0.9, lit: 2, erode: 1.7, spin: 0.05, fade: 0.3, soft: 0.5 }
const soot: SpriteLook = { ...fire, life: [0.32, 0.54], size: [0.27, 0.82], drag: 8, fall: -1.2, from: light('#343536'), to: light('#767775'), heat: 0, cool: 1 }
const skirt: SpriteLook = { ...dust, life: [0.55, 0.95], size: [0.5, 1.5], drag: 6.5, fall: -0.2, cover: 0.55, lit: 2, erode: 0.4, fade: 1, soft: 0.5 }
/** Dirt that the burst tears out of the wall, in fingers. */
const finger: SpriteLook = { cells: sheet.jet, life: [0.2, 0.42], size: [0.18, 0.42], vary: 0.55, from: [0.55, 0.53, 0.5], cover: 0.9, lit: 2, erode: 0.5, root: 0.1, fade: 0.9, soft: 0.2 }
const streak: SpriteLook = { ...spark, life: [0.18, 0.5], size: [0.011, 0.006], to: heat.copper, cool: 0.6, drag: 2.4, fall: 13, stretch: 0.042 }
const melt: SpriteLook = { ...streak, life: [0.3, 0.75], size: [0.022, 0.012], fall: 17, drag: 1.2, stretch: 0.022 }
/** A burst with no wall near it shows itself in needles that all end at its edge. */
const needle: SpriteLook = { cells: sheet.needle, life: [0.14, 0.17], size: [0.02, 0.012], vary: 0.2, drag: 16, from: heat.white, to: heat.copper, cool: 0.6, stretch: 0.045, fade: 0.8, soft: 0.05 }
const fog: SpriteLook = { cells: sheet.puff, life: [0.35, 0.55], size: [0.38, 1], drag: 8, from: air.plain, cover: 0.42, lit: 1, erode: 1, spin: 0.1, fade: 0.9, soft: 0.4 }
const chunk: BitLook = { shape: [0.05, 0.036, 0.024], life: [0.8, 1.5], drag: 0.5, fall: 20, spin: 4, color: [1, 1, 1], shine: 0.02 }
const scorch: MarkLook = { stamp: stamps.scorch, size: [1.25, 1.5], life: 22, cover: 0.74, relief: 0.15 }
/** The same in the shade, where the eye takes a dark place for a hole much sooner. */
const scorchShade: MarkLook = { ...scorch, cover: 0.6 }
const crater: MarkLook = { stamp: stamps.burst, size: [0.42, 0.5], life: 22, cover: 0.9, relief: 0.9 }

export function explode(kit: Kit, e: Explode): void {
  const { sprites, fronts, bits: solids, marks } = kit, { x, y, z, radius, kind } = e
  const loud = kit.calm.allow(x, y, z, kit.time), part = radius / 3.4
  const wall = kit.near(x, y, z, 0.75), open = !wall.hit
  const depth = kit.space.water(x, y, z), wet = depth > y

  fronts.add(front, x, y, z, radius, 0, 1, 0, -1.1, wet || loud <= WEAK ? 0.6 : 1)
  if (wet) { under(kit, x, y, z, depth, radius, loud); return }

  // One blast too many keeps its front, which is the part that matters, and leaves out the fire. A calm picture only leaves out the core.
  // In a dark room the light lasts as long as the fire.
  // One soft light for all of its smoke, asked around the middle of the cloud that is to come.
  kit.sun.burst(x + wall.nx * 0.7 * part, y + wall.ny * 0.7 * part, z + wall.nz * 0.7 * part, 1.3 * part)
  const dark = kit.dark(x + wall.nx, y + wall.ny, z + wall.nz), full = loud === 1, burns = loud > WEAK, some = burns ? 1 : 0.4
  if (full) {
    // Small, and gone before the eye can rest on it.
    sprites.add(bloom, x, y, z, 0, 0, 0, part)
    sprites.add(core, x, y, z, 0, 0, 0, part)
    for (let i = 0; i < 7; i++) {
      const { nx, ny, nz } = wall, out = wall.hit ? 0.7 : 0, a = i * 2.39996 + random(), c = 1 - (i + 0.5) / 3.5, s = Math.sqrt(1 - c * c), v = (22 + random() * 20) * part
      let dx = Math.cos(a) * s, dy = c, dz = Math.sin(a) * s
      const into = dx * nx + dy * ny + dz * nz
      if (wall.hit && into < 0) { dx -= 2 * into * nx; dy -= 2 * into * ny; dz -= 2 * into * nz }
      sprites.add(lances[i % 3]!, x, y, z, (dx + nx * out) * v, (dy + ny * out) * v, (dz + nz * out) * v, part)
    }
  }
  kit.flash(x + wall.nx * 0.3, y + (open ? 0 : wall.ny * 0.3), z + wall.nz * 0.3, kind === 'charge' ? '#fff0dd' : '#ffd6a6', 26 * part, radius * (3 + 0.5 * dark), 0.13 + 0.15 * dark, full ? 1 : burns ? 0.12 : 0.02)

  if (kind === 'slug' && open) {
    // Set off in the air: a clean star of needles that all end at the edge, without dust.
    for (let i = 0; i < 46; i++) {
      const a = i * 2.39996, c = 1 - (i + 0.5) / 23, s = Math.sqrt(1 - c * c)
      sprites.add(needle, x, y, z, Math.cos(a) * s * radius * 15.5, c * radius * 15.5, Math.sin(a) * s * radius * 15.5)
    }
    sprites.spray(fog, 9, x, y, z, 0, 0, 0, 5, 9, 2)
    sprites.spray(streak, 14, x, y, z, 0, 0, 0, 10, 22, 2)
    return
  }

  const look = surfaceOf(wall.surface), { nx, ny, nz } = wall, floor = kit.floor(x + nx * 0.1, y + ny * 0.1 + 0.05, z + nz * 0.1)
  if (kind === 'rivet') {
    // Molten metal. Little smoke, many heavy drops that bounce.
    if (burns) sprites.spray(fire, 4, x, y, z, nx, ny, nz, 2, 5, 1.2, part)
    sprites.spray(melt, 34 * some, x, y, z, nx * 0.4, ny * 0.4 + 0.35, nz * 0.4, 4, 15, 1.2, 1, undefined, floor)
    if (burns) sprites.spray(soot, 3, x, y, z, nx, ny, nz, 1, 3, 0.9, part * 0.8)
  } else {
    const heavy = kind === 'slug'
    if (burns) sprites.spray(fire, heavy ? 6 : 5, x, y, z, nx, ny, nz, 5, 14, 1.3, part)
    // Not before the white core is gone, or it would make a hole in it.
    sprites.spray(soot, (heavy ? 4 : 3) * some, x, y, z, nx, ny, nz, 3, 9, 1.2, part * (burns ? 1 : 0.7), undefined, undefined, full ? 0.03 : 0)
    sprites.spray(streak, (heavy ? 24 : 30) * some, x, y, z, nx, ny, nz, 9, heavy ? 26 : 32, 1.1, 1, undefined, floor)
  }
  if (!wall.hit) return

  // Dust runs along the surface and stops before the edge of the danger.
  const around = kind === 'rivet' ? 8 : 13, reach = radius * 0.6 * 6.5
  const ux = Math.abs(ny) < 0.9 ? nz : 1, uz = Math.abs(ny) < 0.9 ? -nx : 0, s = Math.hypot(ux, uz) || 1
  const ax = ux / s, az = uz / s, bx = ny * az, by = nz * ax - nx * az, bz = -ny * ax
  for (let i = 0; i < around; i++) {
    const a = (i + random() * 0.7) / around * Math.PI * 2, c = Math.cos(a), d = Math.sin(a), v = reach * (0.72 + random() * 0.36), up = 0.16 + random() * 0.12
    sprites.add(skirt, wall.x + nx * 0.12, wall.y + ny * 0.12, wall.z + nz * 0.12, (ax * c + bx * d + nx * up) * v, (by * d + ny * up) * v, (az * c + bz * d + nz * up) * v, part * (0.6 + look.dusty * 0.4), look.dust)
  }
  // It needs a moment to get out, so the flash does not stand behind bars of dust.
  if (look.dusty > 0.2) sprites.spray(finger, kind === 'rivet' ? 4 : 9, wall.x, wall.y, wall.z, nx, ny, nz, 6, 24, 0.95, part * Math.min(1, 0.5 + look.dusty * 0.5), look.dust, undefined, 0.03)
  if (look.bits) {
    solids.spray(bits[look.bits], kind === 'rivet' ? 8 : 26, wall.x + nx * 0.1, wall.y + ny * 0.1, wall.z + nz * 0.1, nx, ny, nz, 4, 12, 0.9, 1.8, look.bit, undefined, floor)
    if (look.bits === 'crumb' && kind !== 'rivet') solids.spray(chunk, 10, wall.x + nx * 0.1, wall.y + ny * 0.1, wall.z + nz * 0.1, nx, ny, nz, 4, 9, 0.7, 1, look.bit, undefined, floor)
  }
  // Soot first. It leaves the floor about a third of its brightness, so that its joints and stains stay. On a grating nobody would see it.
  if (wall.surface !== 'grate') marks.add(kit.sun.at(wall.x + nx * 0.1, wall.y + ny * 0.1, wall.z + nz * 0.1) >= 0.5 ? scorch : scorchShade, wall.x, wall.y, wall.z, nx, ny, nz, thick, thin, 0, part)
  // The cracks lie on top. Iron, wood and sand do not crack.
  if (kind !== 'rivet' && (look.hole === 'chip' || look.hole === 'crack')) marks.add(crater, wall.x, wall.y, wall.z, nx, ny, nz, gap, rubble, 1.2, part)
  const pool = kit.space.water(x, y, z)
  if (pool !== -Infinity && pool > y - 1.2) splash(kit, x, pool, z, 9)
}

/** Under water a burst is a bubble that falls back in on itself. */
function under(kit: Kit, x: number, y: number, z: number, surface: number, radius: number, loud: number): void {
  const { sprites } = kit
  sprites.spray(bubble, 22, x, y, z, 0, 0.4, 0, 2, 12, 1.8, 2)
  sprites.spray(froth, 30, x, y, z, 0, 0.4, 0, 2, 12, 1.8, 1.5)
  sprites.spray(foam, 12, x, y, z, 0, 0.5, 0, 3, 11, 1.7, radius / 3.4)
  kit.flash(x, y, z, '#d8f0ee', 10, radius * 2, 0.12, loud)
  const deep = surface - y
  if (deep < radius) plume(kit, x, surface, z, radius / 3.4 * (1.15 - deep / radius * 0.6))
}
const foam: SpriteLook = { ...fog, life: [0.4, 0.7], size: [0.4, 1.35], fall: -1.5, from: light('#e6eeee', 1.2), cover: 0.8 }

/** Soot where it lies thick, and brown where it is thin. Then the cracks in the broken floor, and what is left between them. */
const thick: Light3 = [0.028, 0.026, 0.024], thin: Light3 = [0.075, 0.06, 0.047], gap: Light3 = [0.006, 0.0055, 0.005], rubble: Light3 = [0.042, 0.039, 0.036]
