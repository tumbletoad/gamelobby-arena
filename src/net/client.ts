import type { Match } from 'gamelobby-sdk'
import type { Machine, MapSim, Outcome, Rules, Target } from '../map/contract.ts'
import type { GameEvent, Command, Item, Projectile, Runner } from '../sim/types.ts'
import { Button, Tool } from '../sim/types.ts'
import type { Tally } from '../sim/world.ts'
import type { Surface } from '../sim/solids.ts'
import type { Space } from '../sim/space.ts'
import { isPractice, slotsFor, type Slot } from './slots.ts'
import { checkMap, unpackSnapshot, type Snapshot } from './snapshot.ts'
import { packInput, repeat, retention } from './commands.ts'
import { handle, Prediction, predictionKey } from './predict.ts'
import { Clock, playback, stepMs } from './playback.ts'
import { Contacts } from './contacts.ts'
import { clamp } from '../sim/math.ts'
import { ram } from '../sim/tuning.ts'
import { has, zoomOf } from '../sim/hands.ts'
import { locate, type SoundCue } from './cues.ts'
import { carries } from './interest.ts'

export { slotsFor, type Slot } from './slots.ts'

export interface ClientOptions {
  map: MapSim
  match: Match
  selfId: string
  send(payload: Uint8Array): void
}

export interface Controls {
  readonly pressed?: number
  readonly held?: number
  /** `zoom` is how many times larger the view is in the step that begins. The mouse turns it by that much less. */
  take(untilMs: number, zoom: number): Omit<Command, 'seq' | 'view'>
  /** `zoom` as in the picture, see `Frame.zoom`. */
  aim?(zoom: number): { yaw: number; pitch: number }
  leaveSpectator?(): void
}

export type VisibleRunner = Pick<Runner, 'slot' | 'team' | 'alive' | 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' |
  'yaw' | 'pitch' | 'eye' | 'low' | 'grounded' | 'sliding' | 'water' | 'tether' | 'tetherX' | 'tetherY' | 'tetherZ' | 'tool'> &
  { surface?: Surface | null; held?: number
    /** Above zero while shots pass them. Of anybody else the host only tells whether, as 1. */
    safeLeft?: number
    /** Of anybody else only about as much as their shield shows, see `strain`. */
    shield?: number }

export interface NetStats {
  rttMs: number
  jitterMs: number
  delayMs: number
  /** Fraction of snapshots missed, including late arrivals. */
  loss: number
  /** Milliseconds of the picture since the host last said something new. */
  silentMs: number
  /** Current unapplied visual offset, and total number of position reconciliations. */
  error: number
  corrections: number
  /** Largest correction in metres and total bytes, since joining. */
  maxError: number
  sent: number
  received: number
  ack: number
  pending: number
  /** The input stream expired before the host confirmed outstanding commands. */
  unconfirmed: boolean
  /** Waiting for the first new command after an interruption. */
  recovering?: boolean
  /** Normal queue size and warning threshold. The host checks a separate 60-step window. */
  capacity: number
  serverTick: number
}

/** Read during this frame only. Runners include self. Find by slot, not array index. */
export interface Frame {
  practice: boolean
  time: number
  dt: number
  /** Local picture step and remote picture step, both fractional. */
  tick: number
  view: number
  liveFrom: number
  overAt: number
  outcome: Outcome | null
  phase: 'countdown' | 'live' | 'over'
  /** Initial authority facing, once per local life. */
  spawn: { yaw: number; pitch: number } | null
  self: Runner
  /** How many times larger the view shows what it aims at, before the camera moves there. */
  zoom: number
  /** What the host last said, while `self.alive` may be a guess. */
  authorityAlive: boolean
  /** The previous picture was dead too, but a new life passed in between. */
  missedLife: boolean
  runners: VisibleRunner[]
  projectiles: Projectile[]
  items: Item[]
  machine: Machine
  space: Space
  state: Record<string, number>
  /** What a Ram can work on this map. */
  targets: readonly Target[]
  score: Rules['score']
  points: number[]
  teamPoints: number[]
  tally: Tally[]
  events: GameEvent[]
  cues: SoundCue[]
  net: NetStats
}

export interface Client {
  readonly practice: boolean
  readonly slot: number
  readonly slots: Slot[]
  receive(payload: Uint8Array, nowMs?: number): void
  /** Null until the first snapshot. Use the same monotonic clock as receive and input. */
  frame(nowMs: number, input: Controls): Frame | null
  dispose(): void
}

/** So many commands on their way are usual, half a second of them. More means the warning. Longer links have room for two batches of jitter. */
const PENDING = 60
export const cutOff = ({ silentMs, pending, capacity = PENDING, unconfirmed }: NetStats) =>
  silentMs > 500 || pending >= capacity || unconfirmed === true

// A correction can shift a shot, a jump or a landing onto a different command
// without moving it in time, or the host filled a gap without any command.
// Each player can do each of them only once in a step.
function sameStep(e: GameEvent): string | undefined {
  switch (e.type) {
    case 'fire': return e.type + '@' + e.tick + ':' + e.tool + (e.alt ? ':alt' : '')
    case 'shot': return e.type + '@' + e.tick + ':' + e.tool
    case 'jump': case 'land': case 'slide': case 'splash': case 'step': return e.type + '@' + e.tick
    // The next kick always needs another wall, and that can follow within a few steps.
    case 'kick': return e.type + '@' + e.tick + ':' + e.nx + ':' + e.nz
  }
}
/** A correction can move a guessed move by so many steps. Nobody does the same one twice that soon. Stairs can follow each other at once. */
const beside = (e: GameEvent) => e.type === 'step' ? 0 : e.type === 'jump' ? 15 : 5

/** What only the body of a runner does. The camera, the hands and the feet answer to it, and it means nothing to the next body. */
const bodily = new Set<GameEvent['type']>(['fire', 'dry', 'throw', 'ram', 'jump', 'land', 'kick', 'slide', 'step', 'splash'])

export function createClient(options: ClientOptions): Client {
  const { map, match, selfId, send } = options
  const slots = slotsFor(match, map)
  const practice = !!map.practice || isPractice(slots)
  const slot = slots.findIndex(s => s.id === selfId && !s.bot)
  if (slot < 0) throw new RangeError('Local player missing from match')
  const world = new Prediction(map, slots.map(s => s.team), match.mapSettings, slot)
  checkMap(world)
  const clock = new Clock()
  const contacts = new Contacts()
  const history = new Map<number, Snapshot>()
  const net: NetStats = { rttMs: 0, jitterMs: 0, delayMs: 0, loss: 0, silentMs: 0, error: 0, corrections: 0,
    maxError: 0, sent: 0, received: 0, ack: 0, pending: 0, serverTick: 0, unconfirmed: false, capacity: retention }
  const pending: Command[] = []
  const predicted = new Map<string, number>()
  /** Whether the player already felt this move, on another command or a few steps beside. */
  const felt = (e: GameEvent) => {
    if (e.type === 'fire' || e.type === 'shot' || !sameStep(e)) return false
    for (let tick = e.tick - beside(e); tick <= e.tick + beside(e); tick++) if (predicted.has(sameStep({ ...e, tick })!)) return true
    return false
  }
  const arrived = new Set<number>()
  const due: GameEvent[] = []
  let cues: SoundCue[] = []
  let latest: Snapshot | undefined, previous: Snapshot | undefined
  let lastBody: Snapshot | undefined
  let spawn: Frame['spawn'] = null
  let closed = false, delivered = 0, seq = 0, mask = 0, born = -1
  /** The step in which the life of each runner began, as far as anybody told. What a hit or the own body did before is over, however late the word of it comes. Every snapshot brings the word of the own start until one arrives. */
  const past = slots.map(() => -1)
  let start: number | undefined
  let prior = 0, nextSend = 0, sentSeq = 0, fraction = 0
  const sends: number[] = []
  let last: Command | undefined
  let lastRunners: VisibleRunner[] | undefined
  let ramThrough = 0
  const gap = repeat * 2 * stepMs
  const triggers = Button.fire | Button.alt
  const presses = Button.alt | Button.ram | Button.charge
  let drawn = -Infinity, advanced = 0, confirm = 0, muted = 0, shownTo = 0, released = false
  /** The later one of the two snapshots that the newest picture lies between. */
  let between = 0

  // Zoom is part of aiming. Keep pulling on an attached cable too.
  const scope = () => world.self.tool === Tool.plumbline ? Button.alt : 0
  let zoom = 1
  /** How many times larger the own view is now. The mouse and the picture get this one number, so they cannot disagree. */
  function zoomed(input: Controls): number {
    const r = world.self
    if (latest!.overAt || !latest!.runners[slot].alive) zoom = 1
    // Neutral commands drop the scope, the eye keeps it. A death that is only a guess changes nothing.
    else if (r.alive) zoom = zoomOf(confirm ? { ...r, held: r.held | ((input.held ?? 0) & scope()) } : r)
    return zoom
  }
  function preview(c: Command) {
    if (!confirm || !(c.buttons & (presses | Button.fire)) && c.tool < 0) return c
    const { tool, tether } = world.self
    const pulling = tool === Tool.arc && (tether || predicted.has(c.seq + ':tether'))
    const keep = (pulling ? Button.alt : scope()) | (world.self.blocked & Button.fire)
    return { ...c, buttons: c.buttons & (Button.jump | Button.slide | keep), tool: c.seq <= shownTo ? c.tool : -1 }
  }
  let correction = { x: 0, y: 0, z: 0, left: 0 }
  let before: Pick<Runner, 'x' | 'y' | 'z' | 'alive'> | undefined

  /** The own shots with pellets. A correction can move one to another command, or to another step. `met` has a bit for each pellet that was told of at its first wall, and nine more for the second. `heard` has those that were in sight. */
  const shots: { seqs: number[]; steps: number[]; met: number; heard: number }[] = []
  function shotOf(seq: number, step: number) {
    let shot = shots.find(s => s.steps.includes(step)) ?? shots.find(s => s.seqs.includes(seq))
    if (!shot) shots.push(shot = { seqs: [], steps: [], met: 0, heard: 0 })
    if (!shot.seqs.includes(seq)) shot.seqs.push(seq)
    if (!shot.steps.includes(step)) shot.steps.push(step)
    return shot
  }
  /** Each pellet of the own shots is heard once at each of its walls, foreseen or told. Leaves in the event those that are new, and says whether any are. Of those foreseen, one that this picture stops at somebody waits for the word of the host. */
  function unheard(e: GameEvent, foreseen = false) {
    if (e.type !== 'impact' && e.type !== 'bounce' || e.shot === undefined || e.seq === undefined) return true
    const shot = shotOf(e.seq, e.shot), wall = e.type === 'bounce' ? 0 : 9
    let fresh = e.pellets! & ~(shot.heard >> wall)
    if (foreseen) for (let index = 0; index < 9; index++) if (contacts.holds(handle({ seq: e.seq, kind: 'fragment', index }))) fresh &= ~(1 << index)
    shot.heard |= fresh << wall
    shot.met |= shot.heard
    return (e.pellets = fresh) !== 0
  }

  function receive(data: Uint8Array, now = performance.now()) {
    if (closed) return
    let s: Snapshot | null
    try { s = unpackSnapshot(data, slot, world, history) } catch { return }
    if (!s || (latest && (s.epoch < latest.epoch || s.tick <= latest.tick - 96 ||
        (s.epoch === latest.epoch && ((latest.tick - s.tick) & 1))))) return
    const priorSnapshot = latest // Keep the last life across a stream reset.
    if (s.epoch !== latest?.epoch) {
      if (latest && s.tick <= latest.tick) return
      // A stream reset alone cannot clear the connection sign. Keep sending
      // neutral input until the host proves the return path works again.
      if (latest && net.silentMs <= 500 && pending.length + repeat >= net.capacity) {
        net.unconfirmed = true
      }
      if (latest) confirm = 1
      advanced = now
      net.capacity = retention
      latest = previous = before = last = undefined
      lastRunners = undefined
      contacts.clear()
      pending.length = due.length = cues.length = delivered = 0
      arrived.clear()
      predicted.clear()
      shots.length = 0
      history.clear()
      mask = seq = fraction = ramThrough = shownTo = between = 0
      correction = { x: 0, y: 0, z: 0, left: 0 }
      nextSend = now
      sentSeq = 0
      prior = now
      start ??= now
    }
    if (history.has(s.tick) || s.ack > seq) return
    net.received += data.length
    // A picture already went past its place. The host mixes what the guest drew, so this one counts as lost, here and there. Its news still counts.
    const late = s.tick < between
    if (!late) history.set(s.tick, s)
    for (const { id, event } of s.notices) {
      if (id <= delivered || arrived.has(id)) continue
      arrived.add(id)
      if (event.type === 'cue') { cues.push(locate(event, s.runners[event.ears < 0 ? slot : event.ears])); continue }
      if (event.type === 'spawn') past[event.slot] = Math.max(past[event.slot], event.tick)
      // By the time a snapshot shows the new life, an old command may have turned it already.
      if (event.type === 'spawn' && event.slot === slot && event.tick > born) { born = event.tick; spawn = { yaw: event.yaw, pitch: 0 } }
      if (event.slot === slot) {
        if (!unheard(event)) continue
        if (event.type === 'ram' && predicted.has('ram@' + event.tick)) continue
        const key = predictionKey(event), step = sameStep(event)
        if (key && step && (event.type === 'fire' || event.type === 'shot')) {
          // Consume the prediction once, by command first or by an exact step.
          if (predicted.delete(key)) continue
          const at = predicted.get(step)
          if (at !== undefined && predicted.delete(at + ':' + event.type)) continue
        } else if (key && predicted.has(key) || felt(event)) continue
      }
      due.push(event)
    }
    while (arrived.delete(delivered + 1)) delivered++
    if (late) return
    if (latest && s.tick < latest.tick) {
      const age = (latest.tick - s.tick) / 2
      if (age <= 32) mask = (mask | (1 << (age - 1))) >>> 0
      return
    }
    if (latest) {
      const gap = (s.tick - latest.tick) / 2
      mask = gap > 32 ? 0 : gap === 32 ? 0x80000000 : ((mask << gap) | (1 << (gap - 1))) >>> 0
    }
    const r = s.runners[slot]
    if (!r.alive) {
      spawn = null
      born = s.tick
    } else if (!priorSnapshot?.runners[slot].alive || priorSnapshot.liveFrom !== s.liveFrom ||
        priorSnapshot.tally[slot].deaths !== s.tally[slot].deaths) {
      // Discard a facing from an earlier life. This life's notice can still
      // replace the fallback until its first picture goes to the player.
      const through = priorSnapshot?.tick ?? -1
      if (!spawn || born <= through) {
        spawn = { yaw: r.yaw, pitch: r.pitch }
        born = through
      }
    }
    clock.observe(s.tick, latest?.tick ?? 0, now, net)
    latest = s
    net.serverTick = s.tick
    net.rttMs = s.rtt
    if (s.ack && s.ack !== net.ack) {
      advanced = now
      released = false
      if (s.ack >= confirm) confirm = 0
      net.unconfirmed = false
      // Until the transport has a ping sample, use the commands in flight at
      // acknowledgement to estimate the length of the round trip.
      const flight = s.rtt ? s.rtt / stepMs : pending.length
      net.capacity = flight + repeat * 2 > PENDING ? retention : PENDING
    }
    net.ack = s.ack
    while (pending.length && pending[0].seq <= s.ack) pending.shift()
    for (const t of history.keys()) if (t <= s.tick - 192) history.delete(t)
    for (const [k, n] of predicted) if (n < s.ack - 480) predicted.delete(k)
    while (shots.length && shots[0].steps.every(step => step < s.tick - 480)) shots.shift()
  }

  function frame(now: number, input: Controls): Frame | null {
    if (!latest || closed) return null
    const s = latest, elapsed = Math.max(0, now - prior)
    prior = now
    const interrupted = Number.isFinite(drawn) && now - drawn >= gap
    const stale = s.ack && now - advanced >= gap
    if (interrupted || stale) confirm = seq + 1
    if (interrupted) {
      // Consume changes made against the frozen picture, including a tap in a frame with no steps.
      muted = input.take(now - 1e-6, zoomed(input)).buttons & ((presses & ~scope()) | (muted & Button.fire))
      advanced = now + s.rtt
    }
    const me = s.runners[slot]
    if (lastBody && me.alive) input.leaveSpectator?.()
    let spectatorClick = 0
    // A pause can hide an entire life. A held scope must not fire the new weapon.
    if (spawn && (confirm || net.recovering)) muted |= (input.held ?? 0) & triggers
    drawn = now
    const seen = clock.view || s.tick
    const interval = stepMs / (1 + s.rate / 1000)
    fraction += Math.min(100, elapsed) / interval
    const view = clock.advance(now, elapsed, s.tick, s.tick + pending.length + fraction, net)
    const events: GameEvent[] = []
    let waiting = 0
    for (const e of due) {
      // A new round is a new life for everybody, and nobody is hurt before it starts.
      if ((e.type === 'hit' || e.type === 'shield-break' || e.type === 'shield-return') && e.tick <= Math.max(past[e.slot], s.liveFrom)) continue
      if (e.slot === slot && e.tick <= past[slot] && bodily.has(e.type)) continue
      if (e.slot === slot || e.type === 'hit' || e.type === 'shield-break' || e.type === 'death' || e.tick <= view) events.push(e)
      else due[waiting++] = e
    }
    due.length = waiting

    // A page that stood still itself does not count as silence.
    net.silentMs = previous === s ? net.silentMs + Math.min(100, elapsed) : 0
    // A tool already drawn still sets the aim, even if its command is in flight.
    const entering = confirm && !net.recovering
    if (entering) shownTo = seq
    const replay = previous !== s || entering
    if (replay) {
      world.restore(s, p => { const { met } = shotOf(p.seq, s.tick - p.age); return met >> p.index & 1 | (met >> p.index + 9 & 1) << 1 })
      if (confirm) world.self.ramQueued = false
      for (const c of pending) world.run(preview(c))
    }
    if (confirm) net.recovering = true
    else if (net.recovering) delete net.recovering
    // Compare at the exact same command, before this frame's new input.
    const r = world.self
    const fade = Math.max(0, correction.left - elapsed)
    const weight = fade / (correction.left || 1)
    correction.x *= weight; correction.y *= weight; correction.z *= weight; correction.left = fade
    if (!r.alive || !before?.alive || spawn) correction = { x: 0, y: 0, z: 0, left: 0 }
    else if (replay && previous?.ack) {
      const x = before.x - r.x, y = before.y - r.y, z = before.z - r.z
      const error = Math.hypot(x, y, z)
      if (error) {
        net.corrections++
        net.maxError = Math.max(net.maxError, error)
        // Even a shove several metres ahead of the displayed pose gets a
        // continuous path. Only the rendered copy receives this offset.
        correction.x += x; correction.y += y; correction.z += z
        correction.left = clamp(Math.hypot(correction.x, correction.y, correction.z) * 55, 80, 150)
      }
    }
    if (previous?.liveFrom !== s.liveFrom) contacts.clear()
    previous = s
    while (sends.length && now - sends[0] >= 1000 - 1e-6) sends.shift()
    const dueToSend = sends.length < 60 && now >= nextSend - 1e-6
    // A longer route can fill the queue before the next ping. While playing
    // with recent acknowledgements, use the same reserve as a long round trip.
    // Keep taking each step at its own aim. The warning still uses the usual size.
    const limit = s.ack && me.alive && !confirm ? retention : net.capacity
    const count = Math.floor(fraction + 1e-8), scattered: GameEvent[] = []
    fraction = clamp(fraction - count, 0, 1)
    for (let i = 0; i < count; i++) {
      const until = now - (count - 1 - i + fraction) * interval
      let wish = input.take(until, zoomed(input))
      const quiet = (interrupted && until < now) || net.unconfirmed || pending.length >= limit
      const held = wish.buttons & ~(input.pressed ?? 0)
      muted &= held
      // The host may not have heard a real release since its last confirmation.
      released ||= !(held & Button.fire)
      // Keep clicks on a death picture local. Only a fresh press on a live picture can attack.
      if (!me.alive || lastBody) {
        spectatorClick |= wish.buttons & Button.fire
        muted |= wish.buttons & (presses | Button.fire)
      }
      if (quiet) {
        const latch = released ? 0 : me.blocked & Button.fire
        // A neutral probe cannot carry the block, so keep it here until release.
        muted = wish.buttons & ((presses & ~scope()) | (muted & triggers) | (net.unconfirmed ? latch : 0))
        wish = { ...wish, buttons: wish.buttons & (Button.jump | Button.slide | scope() | latch), tool: -1 }
      }
      if (muted) wish = { ...wish, buttons: wish.buttons & ~muted }
      if (pending.length >= limit) continue
      // A repeated, identical echo looks like silence to the host. One new idle
      // command per packet keeps the path open without using up the host window.
      if (net.unconfirmed && (!dueToSend || i + 1 < count || pending.length >= PENDING)) continue
      const c: Command = { ...wish, seq: ++seq, view: seen }
      if (interrupted && until < now - 1e-6) confirm = c.seq + 1
      if (net.unconfirmed) { c.forward = c.right = c.buttons = 0; c.tool = -1 }
      // A queued Ram can fire after the key went up. Keep the picture of
      // each possible firing step, since a correction can move that step.
      if (c.buttons & Button.ram) ramThrough = c.seq + ram.buffer
      if (lastRunners && !spawn && (r.ramQueued || c.seq <= ramThrough)) world.ramView.set(c, lastRunners)
      pending.push(c)
      last = preview(c)
      for (const e of world.run(last, contacts)) {
        if (e.slot === slot && (e.type === 'impact' || e.type === 'bounce') && e.shot !== undefined && e.seq !== undefined) {
          // What met a wall out of sight is over too, or the next run would tell of its last pellets in another place.
          if (carries(world, world.self, e)) scattered.push(e)
          else shotOf(e.seq, e.shot).met |= e.pellets! << (e.type === 'bounce' ? 0 : 9)
        }
        const key = predictionKey(e)
        if (e.slot !== slot || !key) continue
        if (e.type === 'ram') {
          // A gap can put the same Ram on a different command, or none.
          // It still fires at the end of the wait, or on a late press itself.
          const at = 'ram@' + e.tick
          if (predicted.has(at)) continue
          predicted.set(at, c.seq)
          for (const press of pending) if (c.seq - press.seq <= ram.buffer && (press.buttons & Button.ram)) {
            predicted.set(press.seq + ':ram', c.seq)
          }
        }
        const step = sameStep(e), twice = felt(e)
        if (step) predicted.set(step, c.seq)
        predicted.set(key, c.seq)
        if (!twice) events.push(e)
      }
    }
    net.pending = pending.length
    if (seq > sentSeq && dueToSend) {
      const backup = net.loss < .01 && net.jitterMs < 4 ? 4 : repeat
      const count = Math.min(repeat, seq - sentSeq + backup)
      let bytes: Uint8Array
      try {
        bytes = packInput({ epoch: s.epoch, tick: s.tick, mask, commands: pending.slice(-count) })
      } catch {
        // Never interrupt drawing for an unsendable sample. Retire this batch.
        // The authority can continue from the next valid sequence.
        bytes = new Uint8Array()
      }
      sentSeq = seq
      if (bytes.length) {
        sends.push(now)
        nextSend = Math.max(now + stepMs, nextSend + 2 * stepMs)
        net.sent += bytes.length
        send(bytes)
      }
    }
    before = { x: r.x, y: r.y, z: r.z, alive: r.alive }
    const picture = world.picture(fraction, last)
    const { self, space, tick } = picture
    if (confirm) {
      // A held trigger stays down in the picture. No repeated remote click or spectator change.
      const shown = lastRunners?.find(r => r.slot === slot)
      const held = input.held ?? pending.at(-1)?.buttons ?? shown?.held ?? 0
      self.held |= held & (Button.fire | scope())
      if (self.tool === Tool.piledriver && shown?.tool === self.tool) self.held |= held & (shown.held ?? 0) & Button.alt
      // Wheel clicks count from the last selection even while the swap awaits confirmation.
      for (const c of pending) if (c.tool >= 0 && has(self, c.tool)) self.toolNext = c.tool
    }
    if (!me.alive) self.held = (self.held & ~Button.fire) | spectatorClick | ((input.held ?? 0) & Button.fire)
    // The picture needs this step's zoom even when the controls have no aim callback.
    const viewZoom = zoomed(input)
    const aim = input.aim?.(viewZoom) ?? last
    if (aim) { self.yaw = aim.yaw; self.pitch = aim.pitch }
    net.error = Math.hypot(correction.x, correction.y, correction.z)
    self.x += correction.x; self.y += correction.y; self.z += correction.z
    let after = s.tick
    for (const t of history.keys()) if (t > view && t < after) after = t
    between = Math.max(between, after)
    const runners = playback(self, view, history, s, space)
    contacts.draw(s, self, picture.projectiles, runners, space)
    for (const e of scattered) if (unheard(e, true)) events.push(e)
    lastRunners = runners
    for (const p of picture.projectiles) if (p.stuck >= 0) {
      const target = runners.find(r => r.slot === p.stuck)
      if (target) { p.x = target.x + p.ox; p.y = target.y + p.oy; p.z = target.z + p.oz }
    }
    // Compare pictures, not packets. A whole life can go by between two draws.
    const missedLife = !me.alive && !!lastBody &&
      (lastBody.liveFrom !== s.liveFrom || lastBody.tally[slot].deaths !== s.tally[slot].deaths)
    lastBody = me.alive ? undefined : s
    const result: Frame = {
      ...picture, zoom, authorityAlive: s.runners[slot].alive, practice, runners, view, time: (now - start!) / 1000, dt: elapsed / 1000,
      phase: s.overAt ? 'over' : tick > s.liveFrom ? 'live' : 'countdown',
      spawn, missedLife, liveFrom: s.liveFrom, overAt: s.overAt, outcome: s.outcome, state: s.state, targets: world.rules.targets, score: world.rules.score,
      points: s.points, teamPoints: s.teamPoints, tally: s.tally, events, cues, net,
    }
    // A retry after this picture must not undo the player's turn.
    if (spawn) born = s.tick
    spawn = null
    cues = []
    return result
  }

  function dispose() {
    closed = true
    latest = previous = undefined
    history.clear()
    contacts.clear()
    predicted.clear()
    arrived.clear()
    due.length = pending.length = 0
  }
  return { slot, slots, practice, receive, frame, dispose }
}
