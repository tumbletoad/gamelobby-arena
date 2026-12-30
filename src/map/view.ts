import type { ArenaAudio } from '../audio/index.ts'
import type { Engine } from '../render/engine.ts'
import type { GameEvent, Runner } from '../sim/types.ts'
import type { Level, Machine, MapSim, Target } from './contract.ts'

/** Says one short sentence or two beside the panel: left of it what concerns `own` or everybody, right of it what is about another one. `about` counts in the colours, and -1 is nobody. Only what is about nobody takes `tint`. */
export type Say = (message: string, about?: number, tint?: string) => void

/** What the core lends to the visible half of a map package. A map imports only types from the core. */
export interface ViewKit {
  THREE: typeof import('three/webgpu')
  TSL: typeof import('three/tsl')
  engine: Engine
  audio: ArenaAudio
  level: Level
  /** Reads a file of this map package, for example 'scene.glb'. */
  file(path: string): Promise<ArrayBuffer>
  /** An empty layer of the screen for the state of the machine. Style it from code. */
  panel: HTMLElement
  /** The line of news beside the panel. Call it once, after the panel has its content. `colors` has one for each team, or for each runner where everybody is alone, and `own` counts in it. */
  newsLine(own: number, colors: readonly string[]): Say
  /** Own team, or -1. */
  team: number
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
  runners: readonly Pick<Runner, 'slot' | 'team' | 'alive' | 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz'>[]
}

export interface MapView {
  /** One short sentence for somebody who has never seen this map. Shown during the countdown. `{ram}` becomes the key of the Ram, whose name such a player does not know. */
  readonly goal?: string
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
