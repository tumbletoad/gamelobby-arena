// Places that the shape, the rules and the picture have to agree on. Metres and degrees. North is -z, east is +x.
import type { Point } from '../../src/map/contract.ts'
import type { Surface } from '../../src/sim/solids.ts'

/** The inside of the yard. The lane takes its west, the course its east. */
export const yard = { west: -14, east: 14, north: -25, south: 25, wall: 7 }
/** Where one stands to shoot, and the marks north of it. */
export const line = 18
export const marks = [5, 10, 20, 40]

/** The floor over the room in the north-east corner. The stair and the slope lead up to it. */
export const deck = { height: 4, thick: 0.4, west: 4, south: -17 }
/** From the foot in the south to the top at the deck. */
export const stair = { west: 10.5, east: 14, foot: -7 }
export const slope = { west: 4, east: 8, foot: 1 }
/** The low passage through the foot of the slope. A runner fits only while sliding or crouching. */
export const duct = { north: -14, south: -12, height: 1.25 }

/** Height of each crate, from south to north, and where the first one stands. Plain jumps end at the fifth, and the last asks for a jump with the feet drawn up. */
export const crates = { heights: [0.5, 1.1, 1.5, 1.8, 2, 2.5], west: 8.2, size: 2, first: 19, every: 3.2 }
/**
 * Three stones along the south wall, as [east, west]. A jump from a run crosses the first gap, 6.8 m. The second takes a slide or a good strafe jump, 8.8 m.
 * Whoever falls short jumps back up.
 */
export const stones = { north: 23.2, height: 1, at: [[14, 9.4], [2.6, -1.8], [-10.6, -14]] }
/** Too high for a jump, also with the feet drawn up. A jump along the west wall and a kick off it gets there. Its plate shows that, `ledge_plate` in `art/course.py`. */
export const perch = { height: 3, thick: 0.4, east: -12, south: -12.5, north: -16.5 }

/** A floor and a wall of every material, along the west side from south to north. */
export const samples: readonly Surface[] = ['concrete', 'stone', 'tile', 'iron', 'grate', 'wood', 'sand', 'rubber', 'glass']
export const sample = { first: 14.5, wide: 2.6, deep: 2.8, high: 3 }

/** The yellow wheel. */
export const wheel = { at: [3.2, 1.3, 13] as Point, radius: 0.8 }
/** The shaft that it drives runs north from it, on a post at every mark. Each post carries the number of metres to the line. */
export const shaft = { x: 3.2, y: 4.5 }
/** The axle of the great gear on the drop hammer behind the north wall. The recipe has the same numbers. */
export const hammer = { axle: [-8, 54.05, -70.71] as Point }
export const plate = { wide: 1.3, high: 0.8, y: 3.3 }

/**
 * The targets, the most useful first, because with four players only four are left. `yaw` is the way they look when they stand.
 * They walk from `from` to `to` and back. With `faces` they keep looking that way meanwhile, as somebody who strafes in a fight, and without it they look where they go.
 * `pace` in m/s, and without it they run as fast as anybody.
 */
export interface Post { at: Point; yaw: number; from: Point; to: Point; faces?: number; pace?: number; low?: true }
export const posts: readonly Post[] = [
  // 5 m, from the front.
  { at: [-7.5, 0, 13], yaw: 180, from: [-10, 0, 13], to: [-4.6, 0, 13], faces: 180, pace: 3.6 },
  // 10 m, from behind. It shows its back on the way out and its front on the way home.
  { at: [-2.6, 0, 8], yaw: 0, from: [-2.6, 0, 9], to: [-2.6, 0, 1], pace: 3.6 },
  // 20 m, from the side. It strafes at full speed.
  { at: [-8.5, 0, -2], yaw: 90, from: [-10, 0, -2], to: [-0.8, 0, -2], faces: 180 },
  // Half way up the slope. It goes up and down.
  { at: [6, 0, -10], yaw: 180, from: [6, 0, -1.5], to: [6, 0, -15], pace: 3.6 },
  // 40 m, from the front.
  { at: [-5.6, 0, -22], yaw: 180, from: [-9.5, 0, -22], to: [0.5, 0, -22], faces: 180, pace: 5 },
  // 15 m and low.
  { at: [1.2, 0, 3], yaw: 180, from: [1.2, 0, 5.5], to: [1.2, 0, -0.2], low: true },
  // High up, on the edge of the deck.
  { at: [5, deck.height, -19], yaw: 180, from: [5, deck.height, -18.4], to: [5, deck.height, -24], pace: 3.6 },
]
/** The height of the slope at a place along it. */
export const rise = (z: number) => deck.height * Math.min(1, Math.max(0, (slope.foot - z) / (slope.foot - deck.south)))
