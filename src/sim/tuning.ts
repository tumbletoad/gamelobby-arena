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
  /** From the eye to the top of the helmet. So the height of a body follows from its eye, in every step between tall and low. */
  crown: 1.8 - snap(1.62),
}

/** A jump from a stand: how many metres the feet rise, and how many seconds it lasts. Its push and the fall of every runner follow from these two. */
export const leap = { height: 1.9, seconds: 1.02 }
/** How fast tools, charges and broken parts fall. Runners fall by `move.gravity`. */
export const gravity = 20.3
const fall = 8 * leap.height / (leap.seconds * leap.seconds)
/** The speed up that carries a runner so many metres high. */
export const rise = (metres: number) => Math.sqrt(2 * fall * metres)

/** Every takeoff, off a floor or off a wall, gets its height from this energy and then costs half of what was left. Nothing shows it. */
export const energy = {
  /** Steps in which it fills from nothing, one unit each. */
  full: steps(2),
  /** It begins to fill this long after the last takeoff. */
  wait: steps(0.5),
  /** The next takeoff can come this long after the last one. */
  again: steps(0.25),
  /** The part of its height that a takeoff has without any energy. */
  least: 0.2,
}

export const move = {
  gravity: fall,
  jump: rise(leap.height),
  run: 7.3,
  /** How quickly a run begins, in m/s per second: from a stand, and just below full speed. Less is heavier. */
  start: 56, startLate: 24,
  /** How quickly the feet brake with no key held, and how quickly they take out speed in a wrong direction. */
  stop: 30, turn: 58,
  /** Speed above a run fades this slowly, so a slide or a flight flows into the run. */
  spare: 12,
  /** For this long after the landing of a jump no speed above a run is lost, so a well timed next one keeps it. */
  rest: steps(0.08),
  /** The part of the speed above a run that every landing of a jump costs. */
  landing: 0.2,
  /** A jump still counts this long after walking off an edge. */
  coyote: steps(0.1),
  /** A jump pressed this long before it is possible still counts, before a landing and soon after the last takeoff. */
  buffer: steps(0.12),
  step: 0.46,
  /** Height of a ledge that a jump just missed and still takes. */
  ledge: 0.4,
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
  /** The part of that which is left right after a takeoff. It comes back within half a second. The strafe key keeps its pull, so turning with it stays worth learning. */
  fresh: 0.2,
  softLimit: 12,
  hardLimit: 17,
  terminal: 40,
}

export const stance = {
  /** Metres per second at which the eye goes down and comes up again in the middle of its way. It starts and ends at less than half of that. */
  down: 9.5, up: 6.5,
  /** Whoever went low can go low again only after this time. So nobody bobs out of every aim. */
  rest: steps(0.5),
  /** In the air going low draws the feet up by so many metres. The head stays where it is, so the view does not move. */
  tuck: 0.5,
}

export const slide = {
  enter: 5.6,
  leave: 3.4,
  /** Speed that the start of a slide adds, up to the limit, and how long one has to be on the feet, running or standing, before the next one adds any. Flights and slides do not count, so a chain of them slows down. */
  push: 2.6,
  pushLimit: 10.4,
  rest: steps(1),
  /** The part of its speed that a slide loses each second: on the flat, and on the way down a slope. So one that begins with a run ends on the flat within 15 m. */
  friction: 0.5, frictionDown: 0.3,
  steer: 1.9,
  crawl: 3.4,
  /** As `move.launch`, for a slide. It stays on a slope that a run at the same speed would fly over. */
  launch: 9,
  /** How strongly a slope pulls a slide down, and stairs. A step is as flat as a floor, so stairs pull harder and come out the same. */
  gravity: 15, stairs: 19,
  /** Whoever lands low from higher than a jump keeps this part of the extra speed of the fall as speed ahead. */
  fall: 0.5,
}

export const kick = {
  reach: 0.36,
  /** Speed away from the wall. Much more, and nobody gets onto a ledge at the wall that they kick. */
  out: 5,
  /** How high a kick with all the energy rises. Right after a jump it has half of that, so it is not much more than half as high. */
  height: 1.63,
  /** Kicks in one flight. */
  most: 3,
  /** Same wall again when the normals agree more than this. */
  same: 0.7,
}

export const swim = {
  speed: 5.4,
  acceleration: 5,
  friction: 2.2,
  skim: 0.5,
  rise: rise(0.83),
  buoyancy: 0.75,
}

export const vitals = {
  /** The shield is the fight and the body is the finish. */
  health: 60,
  shield: 120,
  plate: 60,
  /** At most this much of the hit that breaks a shield reaches the body. So nobody whole dies by one heavy shot. */
  through: 30,
  /** From the last hit until the shield returns. `off` when nothing of it is left. */
  wait: steps(4),
  off: steps(5),
  /** Shield per step while returning. */
  refill: 120 / (2 * TICK),
  low: 30,
  /** From here on the health is shown as a danger: a third of a body, so the next heavy hit ends it. What is left after a break is not yet that. */
  faint: 20,
  safe: steps(1.2),
  respawn: steps(2),
}

/** From the last hit until a shield returns. A broken one takes longer. */
export const quiet = (shield: number) => shield > 0 ? vitals.wait : vitals.off

/** What others see of a shield, in 3 bits: 0 is off, 1 to 6 are sixths of a whole one, and 7 is whole. */
export const strain = {
  of: (shield: number) => shield >= vitals.shield ? 7 : Math.ceil(shield / vitals.shield * 6),
  /** The middle of such a part, as a shield. */
  shield: (level: number) => level > 6 ? vitals.shield : Math.max(0, (level - 0.5) / 6 * vitals.shield),
}

/** Metres to the nearest enemy for whoever returns. More than `far` is worth nothing, less than `near` is a risk. */
export const returns = { far: 32, near: 16 }

export const ram = {
  reach: 2.5,
  /** Half size of the box that looks for a surface. */
  feel: 0.18,
  launch: 7.6,
  /** Speed up off the floor. With a jump it carries about 5 m high. */
  rise: 5.4,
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

/** Push in m/s per point of the damage of a blast. What hits somebody itself has a `push` of its own below, so how a tool moves people does not follow its damage. */
export const push = {
  damage: 0.14,
  /** The part of it that counts upward. Runners fall slowly, so less carries them as high. */
  up: 0.75,
  /** After a push of this speed the floor does not hold for `loose` steps, so blasts carry. */
  strong: 3.5,
  loose: steps(0.14),
}

export const tools = {
  riveter: {
    wait: steps(0.1333), damage: 15, push: 1.12, head: 2, range: 120,
    /** Damage falls to `farDamage` between these distances. Long shots belong to the Plumbline. */
    near: 20, far: 32, farDamage: 7.5,
    alt: { wait: steps(0.75), speed: 42, damage: 45, radius: 2.6, life: steps(3), fuse: steps(0.1) },
  },
  breaker: {
    wait: steps(0.95), damage: 18, push: 1.96, speed: 78, life: steps(0.42), bounces: 1, spread: 0.075, ammo: 12,
    alt: { wait: steps(0.95), speed: 34, damage: 65, push: 9.1, life: steps(2.6), bounces: 3 },
  },
  arc: {
    /** `suck` is what it takes from a shield, however much is left of it. */
    wait: steps(0.05), damage: 4, suck: 8, range: 14, push: 0.24, ammo: 140,
    alt: { range: 17, pull: 30, top: 15.5, drain: steps(0.05), gravity: 0.48 },
  },
  piledriver: {
    wait: steps(1.15), speed: 38, damage: 120, push: 14, splash: 90, radius: 3.4, ammo: 8, life: steps(8),
    alt: { arm: steps(0.12) },
  },
  plumbline: {
    wait: steps(1.8), damage: 120, push: 7, head: 1.25, range: 200, ammo: 6,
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
  plate: { wait: steps(30), amount: vitals.plate },
  charges: { wait: steps(20), amount: 2 },
}

/** Whoever hit, threw or pushed somebody keeps a part in their death for at least this long, see `World.decide`. A throw over an edge takes up to 4 seconds to the end of the fall, for one who fights it seldom 5. */
export const credit = steps(5)
/** This long after a kill, one more still belongs to the same run. */
export const row = steps(4)
/** The authority looks back at most this far when it checks a shot. */
export const rewind = steps(0.15)
/** Two pictures that came over a line further apart than this are not mixed. */
export const mixed = steps(0.1)
export const countdown = steps(4)
export const outro = steps(6)
