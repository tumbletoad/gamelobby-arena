// Where each picture lies on the sprite sheet and on the sheet of marks. The recipes in tools/forge/effects write the same places.
import { vec2, float, type N } from './nodes.ts'

/** Sprite sheet: 16 by 8 pictures. Red and green say where light enters, blue how open it is, alpha how dense. In hot gas blue is the temperature. */
export const sheet = {
  /** The boiling body of a blast. */
  burst: [0, 32],
  /** Air or dust pressed out of an opening at the foot of the picture. */
  jet: [32, 24],
  /** Thin dust and smoke that hangs in the air. */
  puff: [56, 24],
  glow: [80, 1],
  /** A hot grain, head at the top. */
  spark: [81, 1],
  /** Thin needle, even brightness. */
  needle: [82, 1],
  drop: [83, 1],
  mist: [84, 1],
  bubble: [85, 1], froth: [86, 1],
  /** Hot gas seen along its way, four of a kind. */
  flash: [88, 4],
  /** A sheet of water that tears into drops. */
  splash: [96, 16],
  /** Hot gas out of an opening at the foot of the picture: three jets, three pictures each. */
  flames: [[112, 3], [115, 3], [118, 3]],
  place(cell: N, corner: N): N {
    const row = cell.div(16).floor(), column = cell.sub(row.mul(16))
    return vec2(column.add(0.5).add(corner.x.mul(0.49)).div(16), row.add(0.5).sub(corner.y.mul(0.49)).div(8))
  },
} as const

/** Sheet of marks: 8 by 4 pictures. Red and green lean the surface, blue is the amount of `stain`, alpha the amount of cover. */
export const stamps = {
  chip: 0, chips: 4, dent: 8, crack: 12, scorch: 16, scuff: 20, wet: 24, burst: 28,
  place(cell: N, corner: N): N {
    // On its way through the vertices a whole number may come out a hair too small, and would land in the row above.
    const whole = float(cell).round().toConst(), row = whole.div(8).floor(), column = whole.sub(row.mul(8))
    return vec2(column.add(0.5).add(corner.x.mul(0.49)).div(8), row.add(0.5).sub(corner.y.mul(0.49)).div(4))
  },
} as const
