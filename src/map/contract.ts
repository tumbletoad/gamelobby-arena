import type { Command, GameEvent, Runner } from '../sim/types.ts'
import type { Solid } from '../sim/solids.ts'
import type { World } from '../sim/world.ts'

/** What the level builder writes and both simulations read. */
export interface Level {
  solids: Solid[]
  /** Where only the camera of a viewer may not go, because a map has no back. Nothing else knows of them. */
  limits?: Solid[]
  /** Parts the machine moves. Solids are in the part's own space, around its pivot. */
  movers: { id: string; solids: Solid[] }[]
  /** Boxes that can hold water. Rules set the height of the surface. */
  water: { id: string; min: Point; max: Point }[]
  spawns: Spawn[]
  /** Where runners return when only kills count, all over the map and on nobody's side. Without them the places above serve. */
  free?: Spawn[]
  items: ItemSpot[]
  /** Named places for rules, bots, sound and art. */
  marks: Record<string, Mark>
  min: Point
  max: Point
  /** Falling below this height ends a life. */
  floor: number
}
export type Point = [number, number, number]
export interface Mark { at: Point; size?: Point; yaw?: number }
/** `yaw` in degrees. `team` is -1 for anybody. A side that has places with `opening` begins every round there and returns to its others. */
export interface Spawn { at: Point; yaw: number; team: number; opening?: true }
export interface ItemSpot { kind: ItemKind; at: Point; /** Steps until it returns, instead of the usual wait of its kind. */ wait?: number }
export type ItemKind = 'breaker' | 'arc' | 'piledriver' | 'plumbline' | 'health' | 'health-large' | 'plate' | 'charges'

export interface Pose { x: number; y: number; z: number; /** Radians about Y. */ yaw: number }

/** The changing part of a level at one simulation step. */
export interface Machine {
  /** One pose per mover, in level order. */
  poses: Pose[]
  /** Surface height per water box, in level order. */
  water: number[]
}

/** Something a Ram can work. */
export interface Target { id: number; x: number; y: number; z: number; radius: number }

/** A place that matters now. A higher value matters more. Bots go there, and in a free for all runners return nearer to the best ones. */
export interface Goal { x: number; y: number; z: number; radius: number; value: number; /** `reach` is a place to be before it counts. When a map has nothing else, bots take tools first and at most one of them goes early. */ act: 'hold' | 'ram' | 'reach'; /** Bots leave fights and items for it, for example when water rises. */ urgent?: boolean }

export interface Outcome { /** Slot number, team number, or null for a draw. */ winner: number | null }

/**
 * A complete way to play. Rules own the machine, the score and the end of a round.
 * `state` holds plain numbers and is sent to every player. `fields` gives the rounding of each number.
 * Score in `points` (per slot) and `teamPoints` is sent as well.
 */
export interface Rules {
  state: Record<string, number>
  fields: Record<string, number>
  /** Names passed to world.announce in stable wire order. Undeclared names stay local. */
  announcements?: readonly string[]
  points: number[]
  teamPoints: number[]
  /** What the core writes at the top of the screen: the points that win, their name when they are few, which number in `state` holds the last step of the match, and from how many seconds before it the clock turns red, 30 without a word. */
  score?: { goal?: number; unit?: string; ends?: string; hurry?: number }
  /** How much each slot did for the machine, for example pumps turned. The lobby shows it after the round under the name in `work` of map.json. */
  work?: number[]
  targets: Target[]
  /** Sets the machine from `state` and `tick` only. Runs in the authority and in the browser. */
  machine(tick: number, out: Machine): void
  /** Extra forces and effects on one runner before it moves. Same rule: only `state`, `tick` and the runner. */
  affect?(runner: Runner, command: Command, tick: number): void
  /** Authority only, once per step after everybody moved. */
  step(world: World): void
  /** Authority only. A runner hit a target with the Ram. */
  rammed?(target: number, runner: Runner, world: World): void
  /** Authority only. Whether touching this runner now is worth something on this map. The core asks at every hit, push and rivet that sticks, and keeps the answer for as long as that counts for a kill. */
  marks?(victim: Runner): boolean
  /** Authority only. `killer` gets the kill, also after a push and a fall. It is null when no enemy had a part, so after a team kill too. `marked` is what `marks` said when the killer last touched the victim. */
  died?(victim: Runner, killer: Runner | null, world: World, marked?: boolean): void
  /** Where a runner begins a life. Without it, or without an answer, the core chooses among the places of the level. */
  start?(runner: Runner, world: World): Pick<Spawn, 'at' | 'yaw'> | undefined
  /** Steps until a dead runner returns. */
  respawn?(runner: Runner, world: World): number
  /** Null while the round goes on. */
  outcome(world: World): Outcome | null
  goals(world: World, runner: Runner): Goal[]
  /** Authority only, for a map to practise on. What a target does in this step. */
  steer?(target: Runner, world: World): Command
}

export interface RulesOptions {
  /** Settings of this map, validated by the lobby against game.json. */
  settings: Record<string, string | number | boolean>
  slots: number
  /** So many slots have a player. They come first, and behind them are bots or targets. Only the authority tells. */
  players?: number
  level: Level
  random(): number
}

/** The simulation half of a map package. The authority and the browser both load it. */
export interface MapSim {
  id: string
  teams: number
  /** The most runners in a match, 8 without it. The same number as in `players` of map.json. */
  seats?: number
  /** A map to practise on. Every place behind the players is a target that `steer` moves, whatever the settings say about bots. It has only its own way to play, and no end. */
  practice?: true
  level: Level
  /** Where runners begin, instead of the places of the level. */
  spawns?: Spawn[]
  /** Extra places on a team's side when its normal starts are all occupied. */
  overflow?: Spawn[]
  rules(options: RulesOptions): Rules
  /** The machine for the ways to play that only count kills: at rest, and nobody can work it. Without it the machine stays as `rules` begins. */
  rest?(options: RulesOptions): Pick<Rules, 'state' | 'fields' | 'machine' | 'affect'>
}

export type { GameEvent }
