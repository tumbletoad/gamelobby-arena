import type { Match } from 'gamelobby-sdk'
import type { Effect, Fighter, Input, State, Vec } from './types.ts'
import { STEP } from './types.ts'
import { Game, start } from './game.ts'
import { map, move } from './world/index.ts'

const DELAY = .07
const bounded = (n: unknown, limit: number) => typeof n === 'number' && Math.abs(n) <= limit
const position = (v: Vec) => v && bounded(v.x, 200) && bounded(v.y, 200) && bounded(v.z, 200)
export function neutral(p: Pick<Fighter, 'yaw' | 'pitch'>): Input {
  return { seq: 0, yaw: p.yaw, pitch: p.pitch, forward: 0, right: 0, jump: false, dash: false, fire: false }
}

type Batch = { inputs: Input[]; seen: number }
type Snapshot = { state: State; ack: number[]; events: Effect[] }

function validBatch(raw: unknown): raw is Batch {
  const b = raw as Batch
  return !!b && bounded(b.seen, 301) && Array.isArray(b.inputs) && b.inputs.length <= 8 &&
    b.inputs.every((i: Input) => i && Number.isSafeInteger(i.seq) && i.seq > 0 &&
      bounded(i.forward, 1) && bounded(i.right, 1) && bounded(i.yaw, 7) && bounded(i.pitch, 1.5) &&
      typeof i.fire === 'boolean' && typeof i.dash === 'boolean' && typeof i.jump === 'boolean')
}

function validSnapshot(raw: unknown, match: Match): raw is Snapshot {
  const m = raw as Snapshot
  const s = m?.state
  const known = (id: string) => match.players.some(p => p.id === id)
  const weapon = (w: string) => ['pulse', 'rail', 'rocket'].includes(w)
  return !!s && bounded(s.time, 301) &&
    Array.isArray(m.ack) && m.ack.length === match.players.length && m.ack.every(Number.isSafeInteger) &&
    Array.isArray(s.players) && s.players.length === match.players.length && s.players.every((p,i) =>
      position(p) && p.id === match.players[i].id && weapon(p.weapon) &&
      typeof p.dash === 'boolean' && typeof p.grounded === 'boolean' &&
      [p.vx,p.vy,p.vz,p.pitch,p.yaw,p.hp,p.shield,p.ammo,p.cooldown,p.score,p.deaths,p.invuln,p.respawn,p.dashTime,p.lastHurt]
        .every(n => bounded(n, 1000))) &&
    Array.isArray(s.rockets) && s.rockets.length <= 24 && s.rockets.every(r =>
      position(r) && known(r.owner) && position(r.velocity) && Number.isSafeInteger(r.id) && bounded(r.life, 3)) &&
    Array.isArray(s.pads) && s.pads.length === map.pads.length && s.pads.every(t => bounded(t, 30)) &&
    Array.isArray(m.events) && m.events.length <= 64 && m.events.every((e: Effect) =>
      e && ['shot','explosion','kill','hit','pickup','spawn','dash','jump','step','charge'].includes(e.kind) && known(e.actor) &&
      position(e.at) && (e.end === undefined || position(e.end)) && (e.target === undefined || known(e.target)) &&
      (e.amount === undefined || bounded(e.amount, 200)) && (e.weapon === undefined || weapon(e.weapon)) &&
      (e.pickup === undefined || ['dash','rail','rocket'].includes(e.pickup)) &&
      (e.kind !== 'shot' || (e.weapon && e.end)) && (e.kind !== 'pickup' || e.pickup) &&
      ((e.kind !== 'hit' && e.kind !== 'kill') || (e.target && e.weapon)))
}

// Preserve collision coordinates exactly. Only transient effects may be dropped
// during a burst. All strings in these packets are ASCII IDs or enum members.
export function snapshot(state: State, ack: number[], events: Effect[]): Snapshot {
  const packet = { state, ack, events: events.slice(-64) }
  while (JSON.stringify(packet).length >= 16_000 && packet.events.length) {
    const minor = packet.events.findIndex(e => e.kind !== 'kill' && e.kind !== 'spawn')
    packet.events.splice(Math.max(0, minor), 1)
  }
  return packet
}

export class Host {
  readonly game: Game
  private channels
  private index: number

  constructor(match: Match) {
    this.game = new Game(match)
    this.index = match.players.findIndex(p => p.id === match.hostId)
    this.channels = this.game.state.players.map(p => ({
      last: neutral(p), seen: 0, queue: [] as Input[], received: 0,
    }))
  }

  receive(id: string, raw: unknown) {
    const index = this.game.state.players.findIndex(p => p.id === id)
    if (index < 0 || index === this.index || !validBatch(raw)) return
    const ch = this.channels[index]
    for (const input of raw.inputs) {
      if (input.seq <= (ch.queue.at(-1) ?? ch.last).seq) continue
      ch.queue.push(input)
      if (ch.queue.length > 6) ch.queue.shift()
      ch.seen = raw.seen
      ch.received = this.game.state.time
    }
  }

  tick(local: Input) {
    const time = this.game.state.time
    const rewind = this.channels.map((ch, i) => i === this.index ? 0 :
      Math.max(0, Math.min(10, Math.round((time - ch.seen) / STEP))))
    const inputs = this.channels.map((ch, i) => {
      if (i === this.index) return local
      if (ch.queue.length) ch.last = ch.queue.shift()!
      if (time - ch.received > .2) return neutral(ch.last)
      return ch.last
    })
    this.game.tick(inputs, rewind)
  }

  packet() {
    return snapshot(this.game.state, this.channels.map(ch => ch.last.seq), this.game.events.splice(0))
  }
}

function blend(a: Vec, b: Vec, t: number) {
  return { x: a.x + (b.x-a.x)*t, y: a.y + (b.y-a.y)*t, z: a.z + (b.z-a.z)*t }
}

export class Guest {
  private match: Match
  private index: number
  private samples: State[] = []
  private received = 0
  private pending: Input[] = []
  private outgoing: Input[] = []
  readonly events: Effect[] = []
  state: State

  constructor(match: Match, id: string) {
    this.match = match
    this.index = match.players.findIndex(p => p.id === id)
    this.state = start(match)
  }

  tick(input: Input) {
    this.outgoing.push(input)
    this.pending.push(input)
    if (this.pending.length > 60) this.pending.shift()
    const self = this.state.players[this.index]
    if (self.hp) move(self, input, STEP)
  }

  batch(now: number): Batch {
    const seen = this.state.time + Math.min(.1, now - this.received) - DELAY
    const inputs = this.outgoing.slice(-8)
    this.outgoing.length = 0
    return { inputs, seen }
  }

  receive(sender: string, raw: unknown, now: number) {
    if (sender !== this.match.hostId || !validSnapshot(raw, this.match) || raw.state.time <= this.state.time) return
    const { state, ack, events } = raw
    this.received = now
    this.samples.push(state)
    if (this.samples.length > 8) this.samples.shift()
    this.events.push(...events)
    this.pending = this.pending.filter(input => input.seq > ack[this.index])
    const self = { ...state.players[this.index] }
    if (!self.hp || !this.state.players[this.index].hp) this.pending.length = 0
    for (const input of this.pending) move(self, input, STEP)
    this.state = { ...state, players: state.players.with(this.index, self) }
  }

  view(now: number): State {
    const at = this.state.time + (now - this.received) - DELAY
    const index = this.samples.findIndex(s => s.time >= at)
    if (index < 0) return this.state
    const a = this.samples[Math.max(0, index - 1)], b = this.samples[index]
    const t = a === b ? 0 : (at - a.time) / (b.time - a.time)
    const players = this.state.players.map((p,i) => {
      const first = a.players[i], last = b.players[i]
      if (i === this.index || !p.hp || !first.hp || !last.hp || first.deaths !== p.deaths) return p
      const angle = last.yaw - first.yaw
      return { ...p, ...blend(first, last, t), yaw: first.yaw + t*Math.atan2(Math.sin(angle), Math.cos(angle)) }
    })
    const rockets = b.rockets.map(r => {
      const prev = a.rockets.find(other => other.id === r.id)
      return prev ? { ...r, ...blend(prev, r, t) } : r
    })
    return { ...this.state, players, rockets }
  }
}
