export type Skill = 'easy' | 'regular' | 'hard' | 'expert'
export const skillNames = ['easy', 'regular', 'hard', 'expert'] as const

/** What separates a beginner from an expert. Seconds, degrees and shares of one. */
export interface Ability {
  /** From seeing something new to acting on it. */
  reaction: number
  /** Delay with which a moving target is followed. */
  lag: number
  /** How much of a target's movement is foreseen across that delay. */
  foresee: number
  /** A quick turn takes `turnBase + turnRate * log2(distance / size + 1)`. */
  turnBase: number
  turnRate: number
  /** Error of a quick turn, as a share of its length. */
  turnError: number
  /** Resting wobble of the hand in degrees, and what is added per degree per second of target motion. */
  wobble: number
  sway: number
  /** Time between a turn and its correction. */
  correct: number
  /** From having somebody new before the gun to the first shot, about. */
  startle: number
  /** How long the finger stays down with a tool that keeps firing, and the break after it, about. Zeros never stop. */
  bursts: [number, number]
  /** Chance to foresee an item's return, and to use what was heard. */
  timing: number
  /** Links with risk, wall kicks and Ram jumps on the way. */
  nimble: boolean
  /** Turns with a strafe key to run faster than running. */
  strafe: number
  /** Shares of the full damage that riveter, breaker, arc, piledriver and plumbline do in these hands. Known to the bot, not used to aim. */
  shares: readonly [number, number, number, number, number]
  /** Changes tools after a slow shot. */
  combo: number
  /** Second functions, charges and returned slugs. */
  tricks: number
  /** Moves aside for what flies at it. */
  dodge: number
  /** Goes away from a lost fight. */
  prudence: number
  /** Aims for the head when the shield is down. */
  head: number
  /** Changes of direction per second in a fight. */
  weave: number
  // How somebody plays for the goal of the map. Zeros know and do everything at once.
  /** Seconds between two looks at the markers of the map, at least and at most. */
  marks: [number, number]
  /** Chance per look to overlook a wheel. */
  overlook: number
  /** How much a fight near by keeps from the goal. */
  quarrel: number
  /** Seconds until the bot starts for something that the map has just begun to ask for, at least and at most. */
  starts: [number, number]
  /** How much a goal is worth to it beside everything else there is to do. Below one it takes something else on the way first. */
  zeal: number
  /** How much of that it lets go while somebody hits it. */
  yields: number
  /** Chance that one of the bots is at a goal before it counts. */
  early: number
  /** Seconds from one stop to look around to the next, and how long it lasts, about. */
  pauses: [number, number]
}

export const abilities: Record<Skill, Ability> = {
  easy: {
    reaction: 0.625, lag: 0.4, foresee: 0.2, turnBase: 0.12, turnRate: 0.105, turnError: 0.18, wobble: 5.5, sway: 0.1, correct: 0.16, startle: 0.9, bursts: [0.45, 0.8],
    timing: 0.1, nimble: false, strafe: 0, shares: [0.05, 0.046, 0.055, 0.32, 0.05], combo: 0.1, tricks: 0.15, dodge: 0.2, prudence: 0.3, head: 0, weave: 0.9,
    marks: [2, 5], overlook: 0.1, quarrel: 0.2, starts: [1, 2.5], zeal: 0.9, yields: 0.25, early: 0, pauses: [7, 1],
  },
  regular: {
    reaction: 0.445, lag: 0.185, foresee: 0.55, turnBase: 0.09, turnRate: 0.08, turnError: 0.1, wobble: 1.15, sway: 0.036, correct: 0.12, startle: 0, bursts: [0, 0],
    timing: 0.4, nimble: true, strafe: 0.3, shares: [0.133, 0.09, 0.17, 0.72, 0.15], combo: 0.4, tricks: 0.4, dodge: 0.45, prudence: 0.55, head: 0.2, weave: 1.4,
    marks: [1, 3], overlook: 0.05, quarrel: 0.1, starts: [0, 0], zeal: 1, yields: 0, early: 0.12, pauses: [14, 0.7],
  },
  hard: {
    reaction: 0.335, lag: 0.135, foresee: 0.8, turnBase: 0.07, turnRate: 0.06, turnError: 0.07, wobble: 0.72, sway: 0.024, correct: 0.09, startle: 0, bursts: [0, 0],
    timing: 0.75, nimble: true, strafe: 0.7, shares: [0.34, 0.4, 0.44, 1, 0.5], combo: 0.8, tricks: 0.7, dodge: 0.7, prudence: 0.75, head: 0.5, weave: 1.9,
    marks: [0, 0], overlook: 0, quarrel: 0, starts: [0, 0], zeal: 1, yields: 0, early: 0.6, pauses: [0, 0],
  },
  expert: {
    reaction: 0.215, lag: 0.11, foresee: 0.9, turnBase: 0.055, turnRate: 0.047, turnError: 0.05, wobble: 0.48, sway: 0.017, correct: 0.07, startle: 0, bursts: [0, 0],
    timing: 0.95, nimble: true, strafe: 1, shares: [0.46, 0.48, 0.6, 1, 0.6], combo: 1, tricks: 0.9, dodge: 0.9, prudence: 0.85, head: 0.8, weave: 2.3,
    marks: [0, 0], overlook: 0, quarrel: 0, starts: [0, 0], zeal: 1, yields: 0, early: 0.75, pauses: [0, 0],
  },
}
