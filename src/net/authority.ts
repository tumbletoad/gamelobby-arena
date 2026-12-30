import type { Authority, AuthorityOutput, ComputerPlayer, Match, Scores } from 'gamelobby-sdk'
import type { MapSim } from '../map/contract.ts'
import type { Command, GameEvent } from '../sim/types.ts'
import type { Solid } from '../sim/solids.ts'
import { World } from '../sim/world.ts'
import { createRandom, seedFrom } from '../sim/random.ts'
import { TICK } from '../sim/tuning.ts'
import { isPractice, slotsFor, teamIds, type Slot } from './slots.ts'
import { unpackInput } from './commands.ts'
import { InputQueue } from './queue.ts'
import { capture, packSnapshot, type Snapshot } from './snapshot.ts'
import type { Notice } from './events.ts'
import { flights, noticeable, visibleSlots } from './interest.ts'

type BotFactory = (world: World, options: {
  slots: number[]; skill: 'easy' | 'regular' | 'hard' | 'expert'; random: () => number
}) => { command(slot: number): Command }

class Peer {
  connected = true
  epoch = 1
  private epochStart = 0
  queue = new InputQueue()
  history = new Map<number, Snapshot>()
  baseline?: Snapshot
  pending = new Map<number, Notice>()
  serial = 0
  walls: (Solid | null)[] = []
  slot: Slot
  constructor(slot: Slot) { this.slot = slot }

  reset(tick: number) {
    this.epoch++
    this.epochStart = tick
    this.baseline = undefined
    this.history.clear()
    this.pending.clear()
    this.serial = 0
    this.queue = new InputQueue()
  }

  advance(tick: number) {
    const oldest = this.pending.values().next().value
    // A suspended tab may still have a live transport. Retire the entire stream
    // together, including missing serials. Durable results are in the full state.
    if ((this.queue.lastPacket >= 0 && tick - this.queue.lastPacket > 60) ||
        this.pending.size >= 512 || (oldest && tick - oldest.event.tick > 240)) this.reset(tick)
    return this.queue.take(tick)
  }

  input(tick: number, payload: Uint8Array, rttMs: number) {
    if (!this.connected || !this.queue.allow(tick)) return
    const batch = unpackInput(payload)
    if (!batch || batch.epoch !== this.epoch || !this.history.has(batch.tick)) return
    if (!this.queue.accept(batch, tick, rttMs)) return
    if (!this.baseline || batch.tick > this.baseline.tick) this.baseline = this.history.get(batch.tick)
    for (let i = 0; i <= 32; i++) {
      if (i && !(batch.mask & (1 << (i - 1)))) continue
      const record = this.history.get(batch.tick - 2 * i)
      if (!record?.notices.length) continue
      for (const n of record.notices) this.pending.delete(n.id)
      record.notices.length = 0
    }
  }

  snapshot(w: World, common: Snapshot, events: GameEvent[]) {
    const { tick } = w, self = this.slot.slot, r = w.runners[self], q = this.queue
    const visible = visibleSlots(w, r, q.rtt, events, this.walls)
    for (const event of events) {
      if (noticeable(w, r, visible, event)) {
        const id = ++this.serial
        this.pending.set(id, { id, event, retry: 0 })
      }
    }
    const notices: Notice[] = []
    for (const n of this.pending.values()) if (n.retry <= tick) notices.push(n)
    const s: Snapshot = {
      ...common, epoch: this.epoch, ack: q.ack, rtt: q.rtt, rate: q.rate, visible, notices,
      projectiles: flights(r, visible, common.projectiles),
    }
    // Command numbers restart at one after resync. Keep earlier launches on
    // their authority IDs so they cannot claim a new prediction's handle.
    if (this.epochStart) for (let i = 0; i < s.projectiles.length; i++) {
      const p = s.projectiles[i]
      if (p.owner === self && p.seq >= 0 && tick - p.age < this.epochStart) s.projectiles[i] = { ...p, seq: -1 }
    }
    const base = this.baseline && tick - this.baseline.tick < 96 ? this.baseline : undefined
    const bytes = packSnapshot(s, self, w.rules.fields, base)
    for (const n of s.notices) n.retry = tick + 4 + Math.ceil(q.rtt * TICK / 1000)
    this.history.set(tick, s)
    this.history.delete(tick - 96)
    return bytes
  }
}

export class ArenaAuthority implements Authority {
  readonly tickRate = TICK
  readonly world: World
  readonly slots: Slot[]
  readonly computerPlayers: ComputerPlayer[]
  readonly practice: boolean
  private readonly output: AuthorityOutput
  private readonly peers = new Map<string, Peer>()
  private readonly bots?: ReturnType<BotFactory>
  private readonly commands: (Command | null)[]
  private events: GameEvent[] = []
  private done = false

  constructor(map: MapSim, match: Match, output: AuthorityOutput, makeBots?: BotFactory) {
    this.output = output
    this.slots = slotsFor(match, map.teams)
    this.computerPlayers = this.slots.filter(s => s.bot).map(({ id, name, team }) => ({ id, name, team: teamIds[team] ?? null }))
    this.practice = isPractice(this.slots)
    const random = createRandom(seedFrom(match.id))
    this.world = new World(map, { teams: this.slots.map(s => s.team), settings: match.mapSettings, random })
    this.commands = this.slots.map(() => null)
    for (const s of this.slots) if (!s.bot) this.peers.set(s.id, new Peer(s))
    const slots = this.slots.filter(s => s.bot).map(s => s.slot)
    const skill = match.gameSettings.botSkill
    if (slots.length && makeBots) {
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
  }

  reconnect(id: string) {
    const p = this.peers.get(id)
    if (!p) return
    p.connected = true
    p.reset(this.world.tick)
    this.world.setActive(p.slot.slot, true)
  }

  tick(tick: number) {
    const w = this.world
    if (this.done || tick !== w.tick + 1) return
    for (const s of this.slots) {
      if (s.bot) this.commands[s.slot] = this.bots?.command(s.slot) ?? null
      else {
        const p = this.peers.get(s.id)!
        const r = w.runners[s.slot]
        if (!p.connected && !r.alive && !r.respawnLeft) w.setActive(s.slot, false)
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
      common ??= capture(w)
      events ??= this.events.concat(w.events)
      this.output.send(p.snapshot(w, common, events), p.slot.id)
    }
    this.events = w.events
    if (w.finished || tick % 60 === 0 || w.overAt === tick) this.report()
  }

  private report() {
    const w = this.world
    const scores = Object.fromEntries(this.slots.map(s => [s.id, w.rules.points[s.slot]]))
    const teams = Object.fromEntries(w.rules.teamPoints.map((score, i) => [teamIds[i], score]))
    if (!w.finished) { this.output.update(scores, teams); return }
    const stats: Record<string, Scores> = Object.fromEntries(this.slots.map(({ slot, id }) => {
      const { kills, deaths, damage, hits, shots } = w.tally[slot]
      return [id, { kills, deaths, damage: Math.round(damage), accuracy: shots ? Math.min(100, Math.round(100 * hits / shots)) : 0,
        machine: w.rules.work?.[slot] ?? 0 }]
    }))
    const winner = w.outcome?.winner
    const id = winner == null ? null : w.map.teams ? teamIds[winner] : this.slots[winner].id
    this.dispose()
    this.output.finish(scores, teams, id, stats)
  }

  dispose() {
    this.done = true
    this.peers.clear()
    this.events = []
  }
}
