import type { ItemKind } from '../map/contract.ts'
import type { Surface } from './solids.ts'

export const Button = { jump: 1, slide: 2, fire: 4, alt: 8, ram: 16, charge: 32 } as const

/** What one player wants during one simulation step. */
export interface Command {
  /** Counts up by one per step and player. */
  seq: number
  /** Whole angle steps, see sim/math.ts. */
  yaw: number
  pitch: number
  /** -1, 0 or 1. */
  forward: number
  right: number
  buttons: number
  /** Requested tool slot, or -1 to keep the current one. */
  tool: number
  /** The step at which this player saw the others, with a fraction. */
  view: number
  /** The steps of the two pictures that were mixed for it, where pictures come over a line. */
  from?: number
  to?: number
  /** Whom the later one of them shows, a bit for each slot. The others still stand as in the earlier one. */
  visible?: number
}

export const Tool = { riveter: 0, breaker: 1, arc: 2, piledriver: 3, plumbline: 4 } as const
export const toolNames = ['riveter', 'breaker', 'arc', 'piledriver', 'plumbline'] as const
export type ToolName = typeof toolNames[number]

/**
 * One runner. Every number rests on the network grid after each step.
 * Counters named `...Wait`, `...Left` or `...Rest` count simulation steps down to zero.
 */
export interface Runner {
  slot: number
  team: number
  alive: boolean
  /** Centre of the soles. */
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  yaw: number; pitch: number
  low: boolean
  /** Steps until one can go low again. */
  lowRest: number
  /** Height of the eye above the soles. Follows `low` within a fifth of a second. Shots leave from here, and the body that can be hit ends just above it. */
  eye: number
  grounded: boolean
  /** Index of the moving part underfoot, or -1. */
  ride: number
  /** 0 dry, 1 feet, 2 waist, 3 head under. */
  water: number
  sliding: boolean
  slideRest: number
  /** Steps for which the floor does not brake after a strong push. */
  loose: number
  /** Steps since the ground was left. */
  airborne: number
  jumped: boolean
  /** Steps after the landing of a jump in which no speed above a run is lost. */
  landRest: number
  /** What is left for the height of the next takeoff, up to `energy.full`. Only the own screen, the host and viewers know it. */
  energy: number
  /** Steps since the last takeoff, counted down. At 0 the energy fills. */
  spent: number
  /** Steps for which a jump that was pressed a little too early is remembered. */
  hop: number
  kicks: number
  kickX: number; kickZ: number
  /** Buttons of the previous step, for presses. */
  held: number
  /** Attacks held at spawn stay blocked until a real release. */
  blocked: number
  ramWait: number
  /** One fresh press in the final steps of the wait, even if released. */
  ramQueued: boolean
  /** The second fire has set off an own slug in the air. Only the own screen reads it, in the picture after the step, so no snapshot carries it. */
  setOff: boolean
  tether: boolean
  tetherX: number; tetherY: number; tetherZ: number
  health: number
  shield: number
  shieldWait: number
  safeLeft: number
  tool: number
  toolNext: number
  /** Steps until the hands are free again after changing or using a tool. */
  toolWait: number
  /** Steps until each tool can fire again. Putting it away does not shorten this. */
  ready: number[]
  toolAltWait: number
  /** Bit per tool. */
  owned: number
  ammo: number[]
  charges: number
  chargeWait: number
  respawnLeft: number
}

export type ProjectileKind = 'rivet' | 'fragment' | 'puck' | 'slug' | 'charge'

export interface Projectile {
  id: number
  kind: ProjectileKind
  owner: number
  /** Command that fired it, so its owner can match the predicted one. -1 after a Ram sent it back. */
  seq: number
  index: number
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  /** Steps lived. */
  age: number
  /** Times it bounced. On a slug, 1 means it goes off as soon as it is armed. */
  bounces: number
  /** Slot this rivet sticks to, -1 in flight, -2 on a surface. */
  stuck: number
  /** Slots of the rivals it began in, who stood behind the hands: it meets them only after it has left them. */
  leaves?: number
  /** Offset from the runner it sticks to. */
  ox: number; oy: number; oz: number
}

export interface Item { kind: ItemKind; x: number; y: number; z: number; /** Steps until it returns. 0 is present. */ wait: number }

export type Cause = ToolName | 'charge' | 'ram' | 'fall' | 'machine' | 'water'

/** What made a kill worth a word: with a returned shot, off a wall, out of the air, on the tether, with little health left, by a push over an edge, against a long streak. */
export const feats = ['return', 'bounce', 'air', 'tether', 'edge', 'drop', 'end'] as const
export type Feat = typeof feats[number]

/** Things worth hearing or seeing. `seq` is set when a player's own command caused it, so predictions are not shown twice. */
export type GameEvent = { tick: number; slot: number; seq?: number } & (
  | { type: 'fire'; tool: number; alt: boolean }
  | { type: 'dry' | 'swap'; tool: number }
  | { type: 'shot'; tool: number; x: number; y: number; z: number; tx: number; ty: number; tz: number; /** Surface or runner that stopped it. */ surface: Surface | null; victim: number; nx: number; ny: number; nz: number }
  | { type: 'impact' | 'bounce'; kind: ProjectileKind; x: number; y: number; z: number; nx: number; ny: number; nz: number; surface: Surface | null
      /** How fast a charge or a disc came straight into it, in m/s. */
      speed?: number
      /** How a disc flies on from there, in m/s. */
      vx?: number; vy?: number; vz?: number
      /** Which pellets of one shot met the wall here together, a bit for each `index`. */
      pellets?: number
      /** The step in which these pellets were fired. */
      shot?: number }
  | { type: 'explode'; kind: ProjectileKind; x: number; y: number; z: number; radius: number }
  | { type: 'hit'; attacker: number; cause: Cause; amount: number; /** Only of a hit that broke a shield: the part of `amount` that went on to the body. */ through?: number; /** Only of a shield that holds: the level that is left, see `strain`. Of somebody out of sight neither is told. */ left?: number; /** Only of a last blow: the part of `amount` that its victim had nothing left for. */ spare?: number; /** The rest of the blow that broke this shield a moment ago, or a later tick of the same Arc. The break has that moment to itself. */ rest?: true; shield: boolean; broke: boolean; head: boolean; x: number; y: number; z: number }
  | { type: 'shield-break' | 'shield-return' | 'throw' | 'slide' }
  | { type: 'spawn'; /** The way the new life faces. Commands on their way still carry the old aim. */ yaw: number }
  | { type: 'death'; /** Who the death counts for, or a friend who has to answer for it, see `run`. */ attacker: number; cause: Cause; vx: number; vy: number; vz: number; feat: Feat | null; /** Which kill of its killer this is within a few seconds, from 1. 0 is nobody's kill, and with an attacker a team kill. */ run: number }
  | { type: 'jump' | 'splash' }
  | { type: 'kick'; nx: number; nz: number }
  | { type: 'land'; speed: number; surface: Surface | null }
  | { type: 'step'; rise: number }
  | { type: 'ram'; on: 'air' | 'surface' | 'runner' | 'projectile' | 'target'; x: number; y: number; z: number }
  | { type: 'tether'; on: boolean; x: number; y: number; z: number }
  | { type: 'pickup' | 'return'; item: number; kind: ItemKind }
  | { type: 'map'; name: string; value: number; x: number; y: number; z: number }
)

/** A body without its envelope, for `emit`. */
export type EventBody = GameEvent extends infer E ? E extends GameEvent ? Omit<E, 'tick' | 'slot' | 'seq'> : never : never
export type Emit = (runner: Runner, event: EventBody) => void
