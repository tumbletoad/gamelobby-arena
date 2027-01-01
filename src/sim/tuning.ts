import { snap } from './math.ts'

/** Every number that decides how the game feels. Metres, seconds and steps. */
export const TICK = 120
export const DT = 1 / TICK
export const steps = (seconds: number) => Math.round(seconds * TICK)

export const body = {
  /** Half width of the box that collides with the world. */
  half: 0.4,
  tall: 1.8,
  low: 1.0,
  eye: snap(1.62),
  eyeLow: snap(0.82),
}

export const move = {
  gravity: 20.3,
  run: 8.1,
  acceleration: 11,
  friction: 6,
  stop: 2.6,
  jump: 6.87,
  /** A jump still counts this long after walking off an edge. */
  coyote: steps(0.07),
  /** A jump pressed this long before landing still counts. */
  buffer: steps(0.1),
  step: 0.46,
  /** Height of a ledge that a jump just missed and still takes. */
  ledge: 0.62,
  /** Steepest floor one can stand on, as the height of its normal. */
  floor: 0.7,
  /** Leaving a crest faster than this away from the ground becomes a flight. */
  launch: 4.6,
  air: 1,
  airStop: 2.5,
  /** Only a strafe key held: small wish speed, strong pull. This is what turning gains speed with. */
  strafeWish: 0.76,
  strafe: 70,
  /** Only forward held: bends the path towards the view. */
  bend: 122,
  softLimit: 13,
  hardLimit: 18.5,
  terminal: 40,
}

export const slide = {
  enter: 5.2,
  leave: 3.4,
  push: 1.7,
  pushLimit: 10.6,
  rest: steps(1.1),
  friction: 0.42,
  steer: 1.9,
  crawl: 4.0,
}

export const kick = {
  reach: 0.36,
  out: 4.6,
  up: [6.3, 5.3, 4.3],
  /** Same wall again when the normals agree more than this. */
  same: 0.7,
}

export const swim = {
  speed: 5.4,
  acceleration: 5,
  friction: 2.2,
  skim: 0.5,
  rise: 5.8,
  buoyancy: 0.82,
}

export const vitals = {
  health: 100,
  shield: 100,
  plate: 50,
  wait: steps(4),
  /** Shield per step while returning. */
  refill: 100 / (1.6 * TICK),
  low: 30,
  safe: steps(1.2),
  respawn: steps(2),
}

/** Metres to the nearest enemy for whoever returns. More than `far` is worth nothing, less than `near` is a risk. */
export const returns = { far: 32, near: 16 }

export const ram = {
  reach: 2.5,
  /** Half size of the box that looks for a surface. */
  feel: 0.18,
  launch: 7.6,
  shove: 13,
  lift: 3.2,
  /** It moves people. With every fragment of a Breaker it still leaves a fresh runner standing. */
  damage: 15,
  /** Cosine of the half angle in which people and projectiles are caught. */
  cone: 0.6,
  grip: 3.1,
  wait: steps(3.5),
  buffer: 10,
  returnSpeed: 1.25,
}

/** Push in m/s per point of blast or shot damage. */
export const push = {
  damage: 0.14,
  /** After a push of this speed the floor does not hold for `loose` steps, so blasts carry. */
  strong: 3.5,
  loose: steps(0.14),
}

export const tools = {
  riveter: {
    wait: steps(0.1333), damage: 16, head: 1.5, range: 120,
    /** Damage falls to `farDamage` between these distances. Long shots belong to the Plumbline. */
    near: 20, far: 32, farDamage: 8,
    alt: { wait: steps(0.75), speed: 42, damage: 45, radius: 2.6, life: steps(3), fuse: steps(0.1) },
  },
  breaker: {
    wait: steps(0.95), damage: 20, speed: 78, life: steps(0.42), bounces: 1, spread: 0.075, ammo: 12,
    alt: { wait: steps(0.95), speed: 34, damage: 65, life: steps(2.6), bounces: 3 },
  },
  arc: {
    wait: steps(0.05), damage: 6.5, range: 14, push: 0.24, ammo: 140,
    alt: { range: 17, pull: 30, top: 15.5, drain: steps(0.05), gravity: 0.35 },
  },
  piledriver: {
    wait: steps(1.15), speed: 38, damage: 100, splash: 90, radius: 3.4, ammo: 8, life: steps(8),
    alt: { arm: steps(0.12) },
  },
  plumbline: {
    wait: steps(1.8), damage: 100, head: 1.25, range: 200, ammo: 6,
    alt: { zoom: 2.6 },
  },
  swap: steps(0.25),
  charge: { wait: steps(0.6), speed: 21, lift: 3.4, life: steps(1.4), damage: 85, radius: 3.6, carry: 2, most: 4, bounce: 0.46 },
}

export const items = {
  radius: 0.95,
  // Lives are short. A tool that returns rarely is one that nobody carries.
  breaker: { wait: steps(10) },
  arc: { wait: steps(10) },
  piledriver: { wait: steps(15) },
  plumbline: { wait: steps(15) },
  health: { wait: steps(20), amount: 25 },
  'health-large': { wait: steps(30), amount: 50 },
  plate: { wait: steps(30), amount: 50 },
  charges: { wait: steps(20), amount: 2 },
}

/** This long after a hit, a fall still counts for the one who hit, and one more kill still belongs to the same run. */
export const credit = steps(4)
/** The authority looks back at most this far when it checks a shot. */
export const rewind = steps(0.15)
export const countdown = steps(4)
export const outro = steps(6)
