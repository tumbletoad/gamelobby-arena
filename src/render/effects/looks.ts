// Colours, and how each surface answers. Light is linear and may be brighter than white.
import { Color } from 'three/webgpu'
import { createRandom } from '../../sim/random.ts'
import type { Surface } from '../../sim/solids.ts'

export type Light3 = readonly [number, number, number]

/** A CSS colour as linear light, `power` times as bright. */
export function light(color: string, power = 1): Light3 {
  const c = new Color(color)
  return [c.r * power, c.g * power, c.b * power]
}

let next = createRandom(1)
/** Looks only. Seeded, so the stage can show the same shot twice. */
export const random = () => next()
export const reseed = (seed: number) => { next = createRandom(seed) }

// Ember, tide and the yellow of the machine are taken. Sparks go from straw white through pale copper to dull brown. Hot gas takes its colour from its temperature and is orange only on its thin edge.
export const heat = {
  white: light('#fff1dc', 26),
  straw: light('#ffdcae', 14),
  copper: light('#ffb787', 5),
  dull: light('#7a4030', 0.5),
  out: [0, 0, 0] as Light3,
}
/** Compressed air and its fog. */
export const air = { bright: light('#eef4f6', 1.3), plain: light('#dfe6e8') }
/** The Arc: white with a breath of violet. Tide is a clear blue, so this stays away from it. */
export const arc = { core: light('#f6f2ff', 30), edge: light('#b9a4ff', 7) }
export const water = { foam: light('#e6eeee', 0.85), clear: light('#9fb4b6', 0.6) }
/** Only for things a Ram can work. */
export const machine = light('#ffd02e', 6)

export interface SurfaceLook {
  /** Colour of what comes off. */
  dust: Light3
  /** How much of it, 1 is concrete. */
  dusty: number
  /** Sparks when metal hits it, 1 is iron. */
  sparks: number
  /** Solid bits that fly, and their colour. */
  bits: 'crumb' | 'splinter' | 'sliver' | 'flake' | null
  bit: Light3
  /** First picture of the four marks a rivet leaves. */
  hole: 'chip' | 'dent' | 'crack' | 'chips'
  /** Colour under the skin of the surface. */
  inside: Light3
  /** Whether a pin holds in it. */
  holds: boolean
}

const s = (dust: string, dusty: number, sparks: number, bits: SurfaceLook['bits'], bit: string, hole: SurfaceLook['hole'], inside: string, holds = true): SurfaceLook =>
  ({ dust: light(dust), dusty, sparks, bits, bit: light(bit), hole, inside: light(inside), holds })

export const surfaces: Record<Surface, SurfaceLook> = {
  concrete: s('#b4b0a7', 1, 0.45, 'crumb', '#8f8c85', 'chip', '#c3beb3'),
  tile: s('#cfd4d0', 0.6, 0.5, 'sliver', '#dfe6e2', 'crack', '#b98f74'),
  iron: s('#5f5a55', 0.15, 1, null, '#8a8580', 'dent', '#a9a6a2'),
  grate: s('#5f5a55', 0.1, 1, null, '#8a8580', 'dent', '#b0ada8', false),
  stone: s('#c9b997', 0.9, 0.6, 'crumb', '#a99a7c', 'chip', '#d8caa9'),
  sand: s('#c7a877', 1.5, 0, null, '#c7a877', 'chips', '#8f744c', false),
  wood: s('#a98a62', 0.5, 0.1, 'splinter', '#c29a68', 'chips', '#c9a270'),
  glass: s('#dbe6e6', 0.25, 0.3, 'sliver', '#d5efec', 'crack', '#e8f4f2'),
  rubber: s('#3a3836', 0.35, 0.05, 'flake', '#2b2a29', 'dent', '#1d1c1c'),
}
export const plain = surfaces.concrete
export const surfaceOf = (surface: Surface | null | undefined): SurfaceLook => surface ? surfaces[surface] : plain
