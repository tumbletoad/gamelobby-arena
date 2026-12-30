// The heights that the shape, the rules and the picture have to agree on. Metres.

/** Floors. */
export const deep = -4.1
export const ground = 0
export const high = 4.5

/** Surface of a chamber: level at the start, and how far it moves to the end of a round. */
export const water = { middle: -3.2, swing: 3 }
/** A chamber that is full to here has lost. */
export const redLine = water.middle + water.swing
export const sea = -2

/** The floating stair. Heights count from the top of its raft, lengths from the hall end. */
export const stair = {
  /** The raft floats this far above the water. */
  freeboard: 0.45,
  hull: 0.9,
  /** Height of the raft when it rests in its cradle on the dry floor. */
  docked: deep + 0.45,
  deck: 4.6,
}

/** Outer radius of the wheel around each pump, at the chest of somebody on its floor. */
export const wheel = { radius: 1.7, height: 1.2 }

/** A side pump above its floor: a low base that carries the wheel, a spindle, and the wide pipe with the lamp. The spindle is thin and the wheel low, so whoever turns the wheel sees both shoulders of somebody opposite, also of one who crouches. */
export const sidePump = { base: 0.8, spindle: 0.11, pipe: 2.9 }

/** The two pistons of the low pump. They beat together, so half a turn changes nothing. */
export const piston = { low: 2.1, high: 4.4, beat: 600 }

/** Where the raft stands for a level of the water. */
export const raftAt = (level: number) => Math.max(stair.docked, level + stair.freeboard)
