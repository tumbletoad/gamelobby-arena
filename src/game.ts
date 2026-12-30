import type { Match } from 'gamelobby-sdk'
import type { Effect, Fighter, Input, Rocket, Spawn, State, Vec, Weapon } from './types.ts'
import { AMMO, CADENCE, EYE, GOAL, HEIGHT, LIMIT, RADIUS, REWIND_TICKS, STEP } from './types.ts'
import { map, move, wallDistance } from './world/index.ts'

const point = ({ x, y, z }: Vec): Vec => ({ x, y, z })
const along = (o: Vec, d: Vec, s: number): Vec => ({ x: o.x + s*d.x, y: o.y + s*d.y, z: o.z + s*d.z })
const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

function fresh(id: string, spawn: Spawn): Fighter {
  return {
    id, ...spawn, vx: 0, vy: 0, vz: 0, pitch: 0, grounded: true, dash: false, dashTime: 0,
    hp: 100, shield: 100, lastHurt: -10, weapon: 'pulse', ammo: 0, cooldown: 0,
    score: 0, deaths: 0, respawn: 0, invuln: 0,
  }
}

export function start(match: Match): State {
  const available = [...map.spawns]
  const players = match.players.map(p => {
    const index = match.mode === 'ffa' ? 0 : available.findIndex(s =>
      map.spawns.indexOf(s) % 2 === Number(p.team !== match.players[0].team))
    return fresh(p.id, available.splice(Math.max(0, index), 1)[0])
  })
  return { players, time: 0, pads: map.pads.map(() => 0), rockets: [] }
}

const protection = 1.2

// Arm protection after loading. The opening lane has a clear line of sight.
export function protectOpening(state: State) {
  for (const p of state.players) p.invuln = protection
}

export function complete(match: Match, state: State) {
  if (state.time >= LIMIT) return true
  if (match.mode === 'ffa') return state.players.some(p => p.score >= GOAL)
  const scores = { red: 0, blue: 0 }
  state.players.forEach((p, i) => { scores[match.players[i].team!] += p.score })
  return Math.max(scores.red, scores.blue) >= GOAL
}

// Intersect a standing cylinder, including shots through the top or bottom.
function contact(o: Vec, d: Vec, body: Vec) {
  const x = o.x - body.x, z = o.z - body.z, y = o.y - body.y
  const a = d.x*d.x + d.z*d.z, b = x*d.x + z*d.z, c = x*x + z*z - RADIUS*RADIUS
  const det = b*b - a*c
  if (det < 0 || (!a && c > 0) || (!d.y && (y < 0 || y > HEIGHT))) return Infinity
  const root = Math.sqrt(det)
  const foot = -y / d.y, top = (HEIGHT - y) / d.y
  const enter = Math.max(0, a ? (-b - root)/a : 0, d.y ? Math.min(foot, top) : 0)
  const leave = Math.min(a ? (-b + root)/a : Infinity, d.y ? Math.max(foot, top) : Infinity)
  return enter <= leave ? enter : Infinity
}

type Pose = Vec & { deaths: number; alive: boolean }
export class Game {
  readonly match: Match
  readonly state: State
  readonly events: Effect[] = []
  private history: Pose[][] = []
  private rocketId = 0
  private stride = new Map<string, number>()

  constructor(match: Match) {
    this.match = match
    this.state = start(match)
  }

  private allies(a: string, b: string) {
    if (this.match.mode !== 'teams') return false
    const players = this.match.players
    return players.find(p => p.id === a)!.team === players.find(p => p.id === b)!.team
  }

  private respawn(p: Fighter) {
    const foes = this.state.players.filter(other => other !== p && other.hp && !this.allies(p.id, other.id))
    const safety = (s: Spawn) => Math.min(...foes.map(other => distance(other, s)))
    const spawn = map.spawns.reduce((a,b) => safety(b) > safety(a) ? b : a)
    Object.assign(p, fresh(p.id, spawn), { score: p.score, deaths: p.deaths, invuln: protection })
    this.events.push({ kind: 'spawn', actor: p.id, at: point(p) })
  }

  private stepPlayer(p: Fighter, input: Input) {
    if (!p.hp) {
      p.respawn -= STEP
      if (p.respawn <= 0) this.respawn(p)
      return
    }
    p.invuln = Math.max(0, p.invuln - STEP)
    p.cooldown = Math.max(0, p.cooldown - STEP)
    const quiet = this.state.time - p.lastHurt
    if (p.shield < 100 && quiet >= 3) {
      if (quiet < 3 + STEP) this.events.push({ kind: 'charge', actor: p.id, at: point(p) })
      p.shield = Math.min(100, p.shield + 40 * STEP)
    }
    const dash = p.dash, grounded = p.grounded
    move(p, input, STEP)
    if (p.grounded && p.dashTime === 0) {
      const travel = (this.stride.get(p.id) ?? 0) + STEP * Math.hypot(p.vx, p.vz)
      if (travel >= 2.45) this.events.push({ kind: 'step', actor: p.id, at: point(p) })
      this.stride.set(p.id, travel % 2.45)
    }
    if (dash && !p.dash) this.events.push({ kind: 'dash', actor: p.id, at: point(p) })
    if (grounded && p.vy > 0) this.events.push({ kind: 'jump', actor: p.id, at: point(p) })
    map.pads.forEach((pad,i) => {
      if (this.state.pads[i] || distance(p, pad) > 1.15) return
      if (pad.kind === 'dash') {
        if (p.dash) return
        p.dash = true
        this.state.pads[i] = 12
      } else {
        p.weapon = pad.kind
        p.ammo = AMMO[p.weapon]
        this.state.pads[i] = p.weapon === 'rocket' ? 23 : 18
      }
      this.events.push({ kind: 'pickup', actor: p.id, at: point(p), pickup: pad.kind })
    })
  }

  private damage(actor: string, target: Fighter, at: Vec, weapon: Weapon, damage: number, head = false) {
    if (!target.hp || target.invuln || (actor !== target.id && this.allies(actor, target.id))) return
    const shield = target.shield
    target.lastHurt = this.state.time
    const amount = Math.min(damage, shield + target.hp)
    target.shield = Math.max(0, shield - damage)
    target.hp = Math.max(0, target.hp - Math.max(0, damage - shield))
    this.events.push({ kind: 'hit', actor, target: target.id, weapon, at, amount, head,
      shieldBreak: shield > 0 && !target.shield })
    if (!target.hp) {
      target.deaths++
      target.respawn = 2.5
      if (actor !== target.id) this.state.players.find(p => p.id === actor)!.score++
      this.events.push({ kind: 'kill', actor, target: target.id, weapon, at, head })
    }
  }

  // The host chooses how far back a target may be sampled. Never rewind across a life.
  private trace(actor: string, origin: Vec, direction: Vec, range: number, rewind = 0) {
    const sample = this.history[this.history.length - rewind]
    let length = wallDistance(origin, direction, range)
    let target: Fighter | undefined
    let feet = 0
    for (const [i, p] of this.state.players.entries()) {
      if (!p.hp || p.id === actor || this.allies(actor, p.id)) continue
      const pose = sample?.[i]
      const body = pose?.alive && pose.deaths === p.deaths ? pose : p
      const t = contact(origin, direction, body)
      if (t < length) {
        target = p
        length = t
        feet = body.y
      }
    }
    const end = along(origin, direction, length)
    return { target, end, length, head: end.y - feet >= 1.46 }
  }

  private shoot(p: Fighter, rewind: number) {
    const { weapon, yaw, pitch } = p
    const origin = { x: p.x, y: p.y + EYE, z: p.z }
    const direction = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) }
    p.cooldown = CADENCE[weapon]
    if (weapon !== 'pulse' && --p.ammo === 0) p.weapon = 'pulse'
    if (weapon === 'rocket') {
      this.state.rockets.push({ ...origin, id: ++this.rocketId, owner: p.id, velocity: direction, life: 2 })
      this.events.push({ kind: 'shot', actor: p.id, at: origin, weapon, end: along(origin, direction, 1) })
      return
    }
    const { end, target, head } = this.trace(p.id, origin, direction, 100, rewind)
    this.events.push({ kind: 'shot', actor: p.id, at: origin, end, weapon })
    if (target) {
      const precise = head && target.shield === 0
      const damage = weapon === 'rail' ? (precise ? 150 : 95) : (precise ? 36 : 20)
      this.damage(p.id, target, end, weapon, damage, precise)
    }
  }

  private advance(r: Rocket) {
    const range = STEP * 23
    const { target, end, length } = this.trace(r.owner, r, r.velocity, range)
    r.life -= STEP
    if (length === range && !target && r.life > 0) {
      Object.assign(r, end)
      return true
    }
    this.events.push({ kind: 'explosion', actor: r.owner, at: end, weapon: 'rocket' })
    const origin = along(end, r.velocity, -.01)
    for (const p of this.state.players) {
      if (!p.hp || p.invuln || (r.owner !== p.id && this.allies(r.owner, p.id))) continue
      const center = { x: p.x, y: p.y + .9, z: p.z }
      const d = distance(origin, center)
      if (d >= 5) continue
      const scale = 1 / Math.max(.001, d)
      const dir = { x: (center.x-origin.x)*scale, y: (center.y-origin.y)*scale, z: (center.z-origin.z)*scale }
      if (wallDistance(origin, dir, d) < d) continue
      const power = 1 - d / 5
      if (p.id === r.owner) {
        p.vy += Math.max(0, dir.y) * power * 17
        p.grounded = false
      }
      const damage = p === target ? 126 : Math.ceil(power * (p.id === r.owner ? 45 : 116))
      this.damage(r.owner, p, end, 'rocket', damage)
    }
    return false
  }

  tick(inputs: Input[], rewind: number[] = []) {
    const s = this.state
    s.time += STEP
    s.pads = s.pads.map(t => Math.max(0, t - STEP))
    s.players.forEach((p, i) => this.stepPlayer(p, inputs[i]))
    // Select all shooters before damage so two lethal shots on one tick can trade.
    const firing = s.players.map((p, i) => p.hp && !p.cooldown && inputs[i].fire)
    s.players.forEach((p, i) => { if (firing[i]) p.invuln = 0 })
    s.players.forEach((p, i) => { if (firing[i]) this.shoot(p, rewind[i] ?? 0) })
    s.rockets = s.rockets.filter(r => this.advance(r))
    this.history.push(s.players.map(p => ({ ...point(p), deaths: p.deaths, alive: !!p.hp })))
    if (this.history.length > REWIND_TICKS) this.history.shift()
  }
}
