import type { ArenaAudio } from '../audio/index.ts'
import type { Engine } from '../render/engine.ts'
import type { GameEvent, Runner } from '../sim/types.ts'
import type { Level, Machine, MapSim, Target } from './contract.ts'

/** Says one short sentence or two beside the panel. `about` is a team, or a slot where everybody is alone. What is about the own one stands left, what is about another one right, both in their colour. Without it the news concerns everybody and stands left, in `tint` if it has one. Returns what takes it back early, for when it stops being true. */
export type Say = (message: string, about?: number, tint?: string) => () => void

/** What the core lends to the visible half of a map package. A map imports only types from the core. */
export interface ViewKit {
  THREE: typeof import('three/webgpu')
  TSL: typeof import('three/tsl')
  engine: Engine
  audio: ArenaAudio
  level: Level
  /** Reads a file of this map package, for example 'scene.glb'. */
  file(path: string): Promise<ArrayBuffer>
  /** An empty layer of the screen for the state of the machine. Style it from code. It fades while somebody in sight is behind it. A line of the class `plate` stays readable then. */
  panel: HTMLElement
  /** The line of news beside the panel. Call it once, after the panel has its content. */
  newsLine(): Say
  /** Only kills count: the machine rests and nobody can work it. The core then says what the round is about and shows nothing of the panel, the news, the signs and the prompt of the map. No part of it may look as if a Ram worked it. */
  still: boolean
  /** Whoever looks plays nothing and has no side. So no word may say "our", "you" or what to do. Ember stands on the left. False or left out when there is a player. */
  viewer?: boolean
  /** Own team, or -1. A viewer has -1. */
  team: number
  /** Own slot. A viewer has the one after the last, which nobody has. */
  slot: number
  names: readonly string[]
  /** Colour per slot as `#rrggbb`, the same one the runner wears. */
  colors: readonly string[]
  /** Draws the bare solids, moving parts and water, so a map has its rules and signs before it has art. */
  plain(): Promise<MapView>
}

/** A mark that the core draws over the picture, so everybody finds a place. It fades when it is near or in the way of the aim. */
export interface Sign {
  x: number; y: number; z: number
  /** `#rrggbb`. */
  color: string
  /** An empty sign stands for something that nobody has. */
  full: boolean
  /** The other team has it. Such a sign has eight sides, so nobody needs the colours to tell it from an own one. */
  theirs?: boolean
  /** One short word. Its first letter stands in the sign, all of it shows to those who look its way. */
  text: string
  /** Drawn in the sign instead of the letter: the filled shape of an SVG path in a box of 24 by 24. */
  icon?: string
  /** It also stays when one is close, for a place that one has to stand on. Otherwise it fades within ten metres. */
  close?: boolean
  /** Height of the floor at the place. With it the sign says when that is a floor above or below the feet and going straight ahead would be wrong. Leave it out for a sign on somebody, and for one that already leads there. */
  ground?: number
  /** Its point is the top of somebody. The sign stands above it with its name on top, so it covers nobody at any distance. */
  above?: boolean
  /** The slot of that somebody, once the sign has reached them. For anybody else behind it the sign goes away. Where it is `close` it keeps its outline, until the head of another one is inside that. */
  on?: number
  hidden?: boolean
}

/** One drawn moment. Reused between frames, so read it and do not keep it. */
export interface ViewFrame {
  /** Seconds since the round was loaded, and since the previous frame. */
  time: number
  dt: number
  /** Simulation step of the picture, with a fraction. */
  tick: number
  phase: 'countdown' | 'live' | 'over'
  /** Interpolated between steps. */
  machine: Machine
  state: Readonly<Record<string, number>>
  targets: readonly Target[]
  points: readonly number[]
  teamPoints: readonly number[]
  self: Runner
  /** Also holds opponents who are about to come into view, so whoever is in here may still stand behind a corner. See `sees`. */
  runners: readonly Pick<Runner, 'slot' | 'team' | 'alive' | 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'eye' | 'low'>[]
  /**
   * Whether the eyes of the picture see any part of a runner, also after a death. Ask it before a sign stands on somebody, or it tells where they hide.
   * It costs some rays, so ask about the one that counts. Tools that draw a map without a player leave it out.
   */
  sees?(runner: Pick<Runner, 'slot' | 'x' | 'y' | 'z' | 'low'>): boolean
}

export interface MapView {
  /** One short sentence for somebody who has never seen this map. Shown during the countdown and in the score table, and read in every picture, so it may change between two rounds. `{ram}` becomes the key of the Ram, whose name such a player does not know. */
  readonly goal?: string
  /** What a runner gets points for, in one short line under the heading of the score table. Take the numbers from the rules. On a map to practise on, what else one can do there. */
  readonly earns?: string
  /** What the number of a team counts, in one or two words, for example "Floods". Stands before it in the score table. */
  readonly teamScoreLabel?: string
  /** What a Ram would do to a target right now, for example "Open the pump". Shown with the key when the runner faces it. */
  prompt?(target: number, frame: ViewFrame): string | null
  /** At most six. Keep the same objects and change them in `update`. */
  readonly signs?: readonly Sign[]
  update(frame: ViewFrame): void
  event?(event: GameEvent, frame: ViewFrame): void
  dispose(): void
}

export interface MapPackage {
  sim: MapSim
  /** Resolves when everything is loaded and ready to be drawn without a hitch. Without it the core draws the plain solids. */
  view?(kit: ViewKit): Promise<MapView>
}

declare global {
  /** The core puts this in place. The script of a map calls it once with its package. */
  var arena: (map: MapPackage) => void
}
