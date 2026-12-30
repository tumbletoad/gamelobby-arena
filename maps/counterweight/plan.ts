// The heights that the shape, the rules and the picture have to agree on. Metres.
// `u` runs from the middle of the tower to the own end of the shaft, `s` to the right of somebody who faces the tower.

/** Floors of the tower. The decks travel between the lowest and the highest one. */
export const sump = -5
export const winch = 0
export const head = 4.5

/** The decks: great iron blocks that slide up and down in their pits like pistons. */
export const deck = {
  /** Middle, and half the length along u and s. */
  u: 24, long: 7, wide: 10,
  /** Depth of the block. Below it there is never room for anybody. */
  hull: 13,
  /** Free space on all four sides. Too narrow to fall into, too wide to be caught by. */
  gap: 0.6,
  /** One runner of difference, in a crew of four. Two of them lift a deck over the head of the tower. */
  notch: 3.25,
  /** The end of the way. Up there a deck lies over the eyes of everybody on the head, down there a jump below the sump. */
  most: 6.5,
}

/** The tower ends at `wall`, its ramp at `edge`. Behind the pit runs a second ramp, from `rear` to the wall of the shaft. */
export const shaft = { wall: 12, edge: 16.4, rear: 31.6, end: 35.2, side: 14, pit: 10.6, bottom: -23, top: 22 }

/** Over the reach of runners the walls of the shaft step back three times, `back` metres each, and let the daylight in. */
export const ledge = { from: 9.5, back: 1.2, count: 3 }

/** The ramps climb from the sump to the head between these places along s, with a landing at the winch floor. */
export const rake = { foot: 11, landing: 2 }

/**
 * The counterweight of a deck: a column in the gate room that sinks as the deck rises. Its top stands `most` minus the height
 * of the deck over the winch floor, so it is level with the floor when the deck is all the way up.
 */
export const weight = { u: 9.6, s: -4.4, half: 1.2, long: 15, gap: 0.6 }

/** The yellow wheel of the winch, at the chest of somebody on its floor. */
export const wheel = { radius: 1.6, height: 1.2 }

/** The great wheel over the tower. The chains of the decks hang from its two sides, and its lowest part is low enough to be in every view. */
export const great = { radius: deck.u, y: 34.5, thick: 1.2 }

/** The water. Out of sight until the great wheel lets go. It ends knee-deep over the head, so the last fight is one on foot, and leaves the bridge dry. */
export const water = { dry: -7, full: head + 0.45 }

/**
 * The open bridge across the well in the middle of the head, half its length and width. The last stand of a round is about it.
 * It is a low hump: a ramp at both ends and a flat top that stays above the water, so everybody sees where to go.
 */
export const bridge = { long: 5.6, wide: 1.7, high: 0.6, ramp: 1.5 }
/** Height of the top of the bridge, and half the length of the part of it that stays dry. */
export const crown = head + bridge.high, dry = bridge.long - bridge.ramp * (water.full - head) / bridge.high

/**
 * Height of the deck of a side when `mine` of a crew of `crew` stand against `theirs`. A smaller crew has heavier runners.
 * `lift` is 1 while the own crew has the winch and -1 while the others have it. It counts one step, on top of the weight.
 */
export const berth = (mine: number, theirs: number, crew: number, lift = 0) => {
  const h = Math.round((theirs - mine) * 4 / Math.max(1, crew)) * deck.notch, most = (v: number) => Math.max(-deck.most, Math.min(deck.most, v))
  return most(most(h) + lift * deck.notch)
}
