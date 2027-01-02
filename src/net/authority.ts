import type { Authority, AuthorityOutput, ComputerPlayer, Match, Scores } from 'gamelobby-sdk'
import type { MapSim } from '../map/contract.ts'
import type { Command, GameEvent } from '../sim/types.ts'
import { World } from '../sim/world.ts'
import { createRandom, seedFrom } from '../sim/random.ts'
import { TICK } from '../sim/tuning.ts'
import { isPractice, slotsFor, teamIds, type Slot } from './slots.ts'
import { between, retention, unpackInput } from './commands.ts'
import { InputQueue } from './queue.ts'
import { Broadcaster } from './broadcast.ts'
import { capture, checkMap, packSnapshot, type Snapshot } from './snapshot.ts'
import type { Notice } from './events.ts'
import { Interest } from './interest.ts'

type BotFactory = (world: World, options: {
  slots: number[]; skill: 'easy' | 'regular' | 'hard' | 'expert'; random: () => number
}) => { command(slot: number): Command }

class Peer {
  connected = true
  epoch = 1
  private epochStart = 0
  queue = new InputQueue()
  private readonly history: Snapshot[] = []
  /** The pictures that arrived, by their own words. They cannot take one back, or a cheat could choose between which two pictures a shot looks back. */
  private readonly arrived = new Int32Array(retention >> 1).fill(-1)
  private readonly known = (tick: number) => this.arrived[(tick % retention) >> 1] === tick ? this.sample(tick) : undefined
  baseline?: Snapshot
  pending = new Map<number, Notice>()
  serial = 0
  private facing = 0
  private interest = new Interest(event => {
    const id = ++this.serial
    if (event.type === 'spawn' && event.slot === this.slot.slot) this.facing = id
    this.pending.set(id, { id, event, retry: 0 })
  })
  slot: Slot
  constructor(slot: Slot) { this.slot = slot }

  reset(tick: number) {
    this.epoch++
    this.epochStart = tick
    this.baseline = undefined
    this.history.length = 0
    this.arrived.fill(-1)
    this.pending.clear()
    this.serial = 0
    this.facing = 0
    // Even the first input in a new epoch can get lost. A full client
    // command buffer waits for a new epoch if no acknowledgements arrive.
    this.queue = new InputQueue(tick)
  }

  advance(tick: number) {
    const oldest = this.pending.values().next().value
    // A suspended tab may still have a live transport. Retire the entire stream
    // together, including missing serials. Durable results are in the full state.
    // Until the first command, the snapshot and its echo need a whole round trip.
    // Once underway, even a long line should deliver new commands every few steps.
    const timeout = this.queue.ack ? 60 : retention
    if ((this.queue.lastPacket >= 0 && tick - this.queue.lastPacket > timeout) ||
        this.pending.size >= 512 || (oldest && tick - oldest.event.tick > 240)) this.reset(tick)
    return this.queue.take(tick)
  }

  private sample(tick: number) {
    const s = this.history[(tick % retention) >> 1]
    return s?.tick === tick ? s : undefined
  }

  input(tick: number, payload: Uint8Array, rttMs: number) {
    if (!this.connected || !this.queue.allow(tick)) return
    const batch = unpackInput(payload)
    if (!batch || batch.epoch !== this.epoch) return
    const sample = this.sample(batch.tick)
    if (!sample) return
    if (!this.queue.accept(batch, tick, rttMs)) return
    if (!this.baseline || batch.tick > this.baseline.tick) this.baseline = sample
    for (let i = 0; i <= 32; i++) {
      if (i && !(batch.mask & (1 << (i - 1)))) continue
      const record = this.sample(batch.tick - 2 * i)
      if (!record) continue
      this.arrived[(record.tick % retention) >> 1] = record.tick
      for (const n of record.notices) this.pending.delete(n.id)
      record.notices.length = 0
    }
    for (const c of batch.commands) between(c, this.baseline, this.known)
  }

  snapshot(w: World, common: Snapshot, events: GameEvent[]) {
    const { tick } = w, self = this.slot.slot, r = w.runners[self], q = this.queue
    if (q.lastPacket < 0) q.lastPacket = tick
    if (this.baseline && tick - this.baseline.tick >= retention) this.baseline = undefined
    // Both rings wrap together. Shared runner, score and rule arrays stay
    // with the same tick bucket, while each listener owns its filtered lists.
    const index = (tick % retention) >> 1
    const s = this.history[index] ??= { ...common, notices: [], waits: [], projectiles: [] }
    s.tick = tick
    s.liveFrom = common.liveFrom
    s.overAt = common.overAt
    s.outcome = common.outcome
    s.epoch = this.epoch
    s.ack = q.ack
    s.rtt = q.rtt
    s.rate = q.rate
    s.notices.length = s.projectiles.length = 0
    this.interest.filter(w, r, s, events, common.projectiles)
    // An old command can turn the new body before the first picture reaches its owner.
    // Carry the word of the start until that picture gets through, while the input stream is live.
    // After a reset too: a page that was put away has confirmed nothing yet, and only this word
    // tells it which news belongs to the life before.
    let extra: Notice | undefined
    // In a full packet pellets wait, and not a shield that breaks.
    for (const last of [false, true]) for (const n of this.pending.values()) {
      if (('pellets' in n.event) !== last) continue
      if (n.retry <= tick) s.notices.push(n)
      else if (n.id === this.facing && r.alive && (q.ack || this.epochStart) && tick - n.event.tick < retention) extra = n
    }
    // Command numbers restart at one after resync. Keep earlier launches on
    // their authority IDs so they cannot claim a new prediction's handle.
    if (this.epochStart) for (let i = 0; i < s.projectiles.length; i++) {
      const p = s.projectiles[i]
      if (p.owner === self && p.seq >= 0 && tick - p.age < this.epochStart) s.projectiles[i] = { ...p, seq: -1 }
    }
    const bytes = packSnapshot(s, self, w.rules.fields, this.baseline, extra)
    for (const n of s.notices) if (n !== extra) n.retry = tick + 4 + Math.ceil(q.rtt * TICK / 1000)
    return bytes
  }
}

export class ArenaAuthority implements Authority {
  readonly tickRate = TICK
  readonly world: World
  readonly slots: Slot[]
  /** Whom the lobby knows. Targets to practise on are things of the map, so it hears nothing of them. */
  private readonly listed: Slot[]
  readonly computerPlayers: ComputerPlayer[]
  readonly practice: boolean
  private readonly output: AuthorityOutput
  private readonly peers = new Map<string, Peer>()
  private readonly bots?: ReturnType<BotFactory>
  private readonly commands: (Command | null)[]
  private readonly samples: Snapshot[] = []
  private events: GameEvent[] = []
  /** There only while somebody watches. */
  private broadcaster?: Broadcaster
  private done = false

  constructor(map: MapSim, match: Match, output: AuthorityOutput, makeBots?: BotFactory) {
    this.output = output
    this.slots = slotsFor(match, map)
    this.listed = map.practice ? this.slots.filter(s => !s.bot) : this.slots
    this.computerPlayers = this.listed.filter(s => s.bot).map(({ id, name, team }) => ({ id, name, team: teamIds[team] ?? null }))
    this.practice = !!map.practice || isPractice(this.slots)
    const random = createRandom(seedFrom(match.id))
    this.world = new World(map, { teams: this.slots.map(s => s.team), players: match.players.length, settings: match.mapSettings, random })
    checkMap(this.world)
    this.commands = this.slots.map(() => null)
    for (const s of this.slots) if (!s.bot) this.peers.set(s.id, new Peer(s))
    const slots = this.slots.filter(s => s.bot).map(s => s.slot)
    const skill = match.gameSettings.botSkill
    if (slots.length && makeBots && !this.world.rules.steer) {
      this.bots = makeBots(this.world, { slots, random,
        skill: skill === 'easy' || skill === 'hard' || skill === 'expert' ? skill : 'regular' })
    }
  }

  input(id: string, payload: Uint8Array, rttMs: number) {
    this.peers.get(id)?.input(this.world.tick, payload, rttMs)
  }

  disconnect(id: string) {
    const p = this.peers.get(id)
    if (!p?.connected) return
    p.connected = false
    p.pending.clear()
    // Drop controls immediately. The body stays vulnerable until death so that a
    // reconnect cannot dodge a hit, reset equipment or buy spawn protection.
    this.world.leave(p.slot.slot)
  }

  reconnect(id: string) {
    const p = this.peers.get(id)
    if (!p) return
    p.connected = true
    p.reset(this.world.tick)
    this.world.join(p.slot.slot)
  }

  tick(tick: number) {
    const w = this.world
    if (this.done || tick !== w.tick + 1) return
    for (const s of this.slots) {
      if (s.bot) this.commands[s.slot] = w.rules.steer?.(w.runners[s.slot], w) ?? this.bots?.command(s.slot) ?? null
      else {
        const p = this.peers.get(s.id)!
        this.commands[s.slot] = p.connected ? p.advance(tick) : null
      }
    }
    w.step(this.commands)
    if (this.practice && w.overAt === tick) w.outcome = { winner: null }
    // Alternate seats so the host spreads the 60 Hz work across both steps.
    // Each seat still gets every event exactly once before retransmissions.
    let common: Snapshot | undefined, events: GameEvent[] | undefined
    for (const p of this.peers.values()) {
      if (!p.connected || ((p.slot.slot ^ tick) & 1)) continue
      if (!common) {
        const index = tick % retention
        common = this.samples[index] = capture(w, this.samples[index])
      }
      events ??= !this.events.length ? w.events : !w.events.length ? this.events : this.events.concat(w.events)
      this.output.send(p.snapshot(w, common, events), p.slot.id)
    }
    this.events = w.events
    // The step is over, and whoever watches only gets to see what came out of it.
    if (!this.output.spectators) this.broadcaster = undefined
    else try {
      const bytes = (this.broadcaster ??= new Broadcaster()).step(w)
      if (bytes) this.output.sendSpectators?.(bytes)
    } catch {
      // A world too full for a message, or a line that refuses one, is no reason to stop the round. The next message brings the viewers back.
    }
    if (w.finished || tick % 60 === 0 || w.overAt === tick) this.report()
  }

  private report() {
    const w = this.world
    const scores = Object.fromEntries(this.listed.map(s => [s.id, w.rules.points[s.slot]]))
    const teams = Object.fromEntries(w.rules.teamPoints.map((score, i) => [teamIds[i], score]))
    if (!w.finished) { this.output.update(scores, teams); return }
    const stats: Record<string, Scores> = Object.fromEntries(this.listed.map(({ slot, id }) => {
      const { kills, deaths, damage, hits, shots } = w.tally[slot]
      return [id, { kills, deaths, damage: Math.round(damage), accuracy: shots ? Math.min(100, Math.round(100 * hits / shots)) : 0,
        ...w.rules.work && { machine: w.rules.work[slot] } }]
    }))
    const winner = w.outcome?.winner
    const id = winner == null ? null : w.map.teams ? teamIds[winner] : this.slots[winner].id
    this.dispose()
    this.output.finish(scores, teams, id, stats)
  }

  dispose() {
    this.done = true
    this.peers.clear()
    this.samples.length = 0
    this.events = []
    this.broadcaster = undefined
  }
}
