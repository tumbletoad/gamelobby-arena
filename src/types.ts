import type { Player, Match } from 'gamelobby-sdk'

export type Vec = { x: number; y: number; z: number }
export type Weapon = 'pulse' | 'rocket' | 'rail'
export type Pickup = 'rocket' | 'rail' | 'dash'
export interface Box extends Vec {
  // Center and full dimensions
  w: number; h: number; d: number
  kind: 'floor' | 'wall' | 'platform' | 'cover'
}
export interface Spawn extends Vec { yaw: number }
export interface Pad extends Vec { kind: Pickup }
export interface ArenaMap { boxes: Box[]; spawns: Spawn[]; pads: Pad[] }
export const EYE = 1.55, HEIGHT = 1.85, RADIUS = .36
export const STEP = 1 / 60, LIMIT = 300, GOAL = 12
export const REWIND_TICKS = 18
export const CADENCE = { pulse: .13, rocket: .85, rail: .72 }
export const AMMO = { pulse: 0, rocket: 5, rail: 8 }
export const COLORS = ['#ff6745','#25d8ff','#ffc537','#ad8aff','#72ed96','#ff80cb','#ebf589','#5c8cff']
export function paint(p: Player, match: Match) {
  return COLORS[match.mode === 'teams' ? (p.team === 'red' ? 0 : 1) : match.players.findIndex(other => p.id === other.id)]
}
// Feet center, +Y up, yaw 0 points down -Z, positive yaw turns LEFT, pitch up.
export interface Body extends Vec {
  vx: number; vy: number; vz: number
  yaw: number; pitch: number; grounded: boolean
  dash: boolean; dashTime: number
}
export interface Fighter extends Body {
  id: string; hp: number; shield: number; lastHurt: number
  weapon: Weapon; ammo: number; cooldown: number
  score: number; deaths: number; respawn: number; invuln: number
}
export interface Input {
  seq: number; forward: number; right: number; yaw: number; pitch: number
  jump: boolean; dash: boolean; fire: boolean
}
export interface Rocket extends Vec { id: number; owner: string; velocity: Vec; life: number }
export interface State {
  time: number; players: Fighter[]; pads: number[]; rockets: Rocket[]
}
export interface Effect {
  kind: 'shot' | 'explosion' | 'kill' | 'hit' | 'pickup' | 'spawn' | 'dash' | 'jump' | 'step' | 'charge'
  actor: string; at: Vec
  target?: string; end?: Vec; weapon?: Weapon; pickup?: Pickup
  amount?: number; head?: boolean; shieldBreak?: boolean
}
export interface Frame {
  state: State; self: Fighter; events: Effect[]; started: boolean; countdown: number; locked: boolean; scoresOpen: boolean
}
