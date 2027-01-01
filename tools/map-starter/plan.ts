// The places and sizes that the shape, the rules and the panel share. In metres. North is -z, east is +x.
import type { Point } from '../../src/map/contract.ts'

/** A square column in the middle of the hall. Its top lies `low` above the floor and rises by `travel`. */
export const column = { half: 2.5, low: 0.3, travel: 9 }
/** Two wheels, each on a block that faces the column. */
export const wheels: Point[] = [[-10.8, 1.3, 0], [10.8, 1.3, 0]]
/** The floor of the galleries. */
export const upper = 4.5
