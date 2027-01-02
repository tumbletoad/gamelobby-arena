import type { Goal, MapSim, Outcome, Point, Rules, Spawn } from '../map/contract.ts'
import { Blocks, createTrace, type Trace } from './solids.ts'
import { Space } from './space.ts'
import { ANGLE_STEPS, GRID, snap, wrapYaw } from './math.ts'
import { bounce, flight, fly } from './projectiles.ts'
import { afloat, eyeHeight, free, moveRunner, settle } from './move.ts'
import { ramFaces, ramWorks, take, useHands, type Outside } from './hands.ts'
import { createRunner, equip, idle } from './runner.ts'
import { behind, gap, meetRunner, type Body, type Meeting } from './shapes.ts'
import { DT, TICK, body, countdown, credit, items, mixed, outro, push, quiet, ram, returns, rewind, row, steps, strain, tools, vitals } from './tuning.ts'
import {
  Button, Tool, toolNames,
  type Cause, type Command, type EventBody, type Feat, type GameEvent, type Item, type Projectile, type ProjectileKind, type Runner,
} from './types.ts'
import { APART } from './volley.ts'

export interface WorldOptions {
  teams: number[]
  /** How many of them are players, who come first. */
  players?: number
  settings: Record<string, string | number | boolean>
  random(): number
  /** Slots that can be won against. Empty slots never spawn. */
  active?: boolean[]
  /** Length of the wait before the round, in steps. */
  countdown?: number
}

export interface Tally { kills: number; deaths: number; damage: number; shots: number; hits: number; streak: number; best: number }

/** Pellets of one shot that meet walls within so many metres and steps are told of together. */
const together = 3, soon = steps(.06)
type Shot = 'return' | 'bounce' | 'direct' | null
interface ShotReport { slot: number; victim: number }
type Blow = { args: Parameters<World['hurt']>; seq: number | undefined }
/** What somebody did to a runner in this life: when and with what they last touched them, what the rules said of that, and the damage since that runner last had a full shield. */
interface Part { tick: number; cause: Cause; marked: boolean; damage: number }
/** `killer` gets the kill, `mate` has to answer for a team kill, and never are there both. `late`: the killer did not strike the last blow. */
interface Verdict { killer: Runner | null; mate: Runner | null; cause: Cause; late: boolean }
interface Death extends Verdict { victim: Runner; shot: Shot; seq: number | undefined }
interface Past extends Body { alive: boolean }
const nowhere = (): Past => ({ x: 0, y: 0, z: 0, vx: 0, vz: 0, eye: body.eye, yaw: 0, pitch: 0, grounded: true, sliding: false, water: 0, alive: false })
/** A runner between two moments. What cannot be halfway belongs to the nearer one. */
function blend(out: Past, a: Past, b: Past, f: number): void {
  const near = f < 0.5 ? a : b, turn = (b.yaw - a.yaw + ANGLE_STEPS * 1.5) % ANGLE_STEPS - ANGLE_STEPS / 2
  out.x = a.x + (b.x - a.x) * f; out.y = a.y + (b.y - a.y) * f; out.z = a.z + (b.z - a.z) * f
  out.eye = a.eye + (b.eye - a.eye) * f
  out.yaw = wrapYaw(a.yaw + turn * f); out.pitch = a.pitch + (b.pitch - a.pitch) * f
  out.vx = near.vx; out.vz = near.vz; out.grounded = near.grounded; out.sliding = near.sliding; out.water = near.water; out.alive = a.alive
}

/** The whole round. Only the authority runs one. */
export class World implements Outside {
  readonly map: MapSim
  readonly space: Space
  readonly rules: Rules
  readonly runners: Runner[]
  /** Where lives begin in this way to play. The core and the bots both go by these. */
  readonly spawns: readonly Spawn[]
  readonly items: Item[]
  readonly tally: Tally[]
  projectiles: Projectile[] = []
  /** What happened during the last step. */
  events: GameEvent[] = []
  tick = 0
  /** The last step of the wait before play. */
  liveFrom: number
  /** Step at which the round was decided, or 0. */
  overAt = 0
  outcome: Outcome | null = null
  private readonly random: () => number
  private readonly past: Past[][]
  private lastRemembered = 0
  private readonly active: boolean[]
  private readonly left: boolean[]
  private readonly lastSpawn: number[]
  /** Only a real command can release a trigger before a spawn. */
  private readonly lastButtons: number[] = []
  private nextId = 1
  private seq: number | undefined
  /** While hands act, damage and launches wait here, so nobody is faster because of a slot number. */
  private blows: Blow[] | null = null
  /** Whoever was protected when hands began to act. An attack ends it for the next step only. */
  private guarded = 0
  private readonly launched: Projectile[] = []
  /** From this slot on everybody is a target to practise on. */
  private readonly practised: number
  /** One report per trigger, shared by every fragment even after a bounce. */
  private readonly reports = new WeakMap<Projectile, ShotReport>()
  /** At which walls a pellet has been told of, a bit for the first and one for the second. */
  protected readonly told = new WeakMap<Projectile, number>()
  /** Whoever falls in one exchange falls at its end, so two who take each other out get the same. */
  private deaths: Death[] | null = null
  /** What last broke the shield of each runner, and when. */
  private readonly broken: { by: number; cause: Cause; tick: number }[]
  /** Who had a part in what becomes of each runner, by slot. The latest stands last. */
  private readonly parts: Map<number, Part>[]
  /** The latest kill of each runner, and how many came shortly after one another. */
  private readonly runs: { tick: number; count: number }[]

  constructor(map: MapSim, options: WorldOptions) {
    this.map = map
    this.random = options.random
    this.space = new Space(map.level)
    this.runners = options.teams.map((team, slot) => createRunner(slot, team))
    this.active = options.active ?? options.teams.map(() => true)
    this.left = options.teams.map(() => false)
    this.tally = options.teams.map(() => ({ kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0, best: 0 }))
    this.items = map.level.items.map(spot => ({ kind: spot.kind, x: spot.at[0], y: spot.at[1], z: spot.at[2], wait: 0 }))
    this.past = this.runners.map(() => [])
    this.broken = this.runners.map(() => ({ by: -1, cause: 'fall', tick: -Infinity }))
    this.parts = this.runners.map(() => new Map())
    this.runs = this.runners.map(() => ({ tick: 0, count: 0 }))
    this.spawns = map.spawns ?? map.level.spawns
    this.lastSpawn = this.spawns.map(() => -100000)
    this.liveFrom = options.countdown ?? countdown
    this.practised = map.practice ? options.players ?? Infinity : Infinity
    this.rules = map.rules({ settings: options.settings, slots: options.teams.length, players: options.players, level: map.level, random: options.random })
    this.rules.machine(0, this.space.machine)
    this.space.turn()
  }

  get live(): boolean { return this.tick > this.liveFrom && !this.overAt }
  get finished(): boolean { return this.overAt > 0 && this.tick >= this.overAt + outro }

  /** Somebody lost their line. The body stays in danger until it dies, so that leaving saves nobody. No other life and no round follows without them. */
  leave(slot: number): void { this.left[slot] = true; this.runners[slot].ramQueued = false }
  // An existing connection can be replaced without a preceding leave.
  join(slot: number): void { this.left[slot] = false; this.runners[slot].ramQueued = false }
  /** Whether somebody plays this slot now. */
  played(slot: number): boolean { return this.active[slot] && !this.left[slot] }

  /** One step. A missing command leaves that runner without input. */
  step(commands: (Command | null | undefined)[]): void {
    this.tick++
    this.events = []
    this.space.turn()
    this.rules.machine(this.tick, this.space.machine)
    // Ties that have to be broken, for example two hands on one valve, go to another slot each step.
    const count = this.runners.length
    const order = this.runners.map((_, i) => this.runners[(i + this.tick) % count]).filter(r => this.active[r.slot] && (r.alive || !this.left[r.slot]))
    const orders = this.runners.map(r => commands[r.slot] ?? idle(-1, r.yaw, r.pitch, this.tick))
    const held = this.runners.map(r => r.held), came: Runner[] = []
    let acting: Runner[] = []
    this.together(() => { acting = order.filter(r => {
      let cmd = orders[r.slot]
      this.follow(cmd)
      if (cmd.seq >= 0) this.lastButtons[r.slot] = cmd.buttons
      if (!r.alive) { this.wait(r, cmd); if (r.alive) came.push(r); return false }
      const pulling = r.tether && r.tool === Tool.arc && (r.held & Button.alt)
      // Only a short movement guess can keep an existing pull. It still costs ammunition.
      if (cmd.seq < 0 && commands[r.slot] && pulling) {
        cmd = { ...cmd, buttons: cmd.buttons | Button.alt }
        orders[r.slot] = cmd
      }
      const moved = this.move(r, cmd)
      if (cmd.seq < 0) {
        // Carry presses over gaps. Only the Arc can wait for the next real aim,
        // when its draw ends or the movement guesses run out during a pull.
        const arc = r.tool === Tool.arc && r.toolNext === Tool.arc && !this.left[r.slot]
        const resume = arc && (r.toolWait === 1 || (pulling && !commands[r.slot]))
        r.held |= held[r.slot] & (Button.jump | Button.ram | Button.charge | (resume ? 0 : Button.alt))
      }
      return moved
    }) })
    this.part(came, r => { this.follow(orders[r.slot]); this.spawn(r, true) })
    // Both sides see the same protection for the whole exchange, even
    // if one player drops it by attacking during this very step.
    for (const r of acting) if (r.safeLeft > 0) r.safeLeft--
    for (const r of order) if (r.safeLeft) this.guarded |= 1 << r.slot
    this.blows = []
    for (const r of acting) {
      this.follow(orders[r.slot])
      useHands(r, orders[r.slot], held[r.slot], this)
      settle(r)
    }
    const blows = this.blows
    this.blows = null
    this.together(() => { for (const { args, seq } of blows) { this.seq = seq; this.hurt(...args) } })
    this.seq = undefined
    this.projectiles.push(...this.launched.splice(0))
    this.together(() => this.fly())
    this.guarded = 0
    for (const p of this.projectiles) {
      p.vx = snap(p.vx); p.vy = snap(p.vy); p.vz = snap(p.vz)
    }
    if (this.live) {
      for (const r of this.runners) if (r.alive) this.sustain(r)
      this.stock(order, orders)
      for (const r of this.runners) if (r.alive) this.forget(r)
      this.rules.step(this)
      this.outcome = this.rules.outcome(this)
      if (this.outcome) this.overAt = this.tick
    }
    this.remember()
  }

  /** Events from here on belong to this command. */
  private follow(cmd: Command): void { this.seq = cmd.seq >= 0 ? cmd.seq : undefined }

  /** Returns whether the hands may act afterwards. */
  private move(r: Runner, cmd: Command): boolean {
    // A missing packet carries no information about a physical release.
    if (cmd.seq >= 0) r.blocked &= cmd.buttons
    if (!this.live) {
      // Everybody may look around before the start and after the end.
      r.yaw = cmd.yaw; r.pitch = cmd.pitch; r.held = cmd.buttons
      const still = idle(cmd.seq, cmd.yaw, cmd.pitch, cmd.view)
      still.buttons = 0
      moveRunner(r, still, this.space, this.emit)
      r.held = cmd.buttons
      // A fall after the end still ends below the map, but the result stands and nobody gets anything for it.
      if (this.overAt && r.y < this.map.level.floor) {
        r.alive = r.tether = false
        this.emit(r, { type: 'death', attacker: -1, cause: 'fall', vx: r.vx, vy: r.vy, vz: r.vz, feat: null, run: 0 })
      }
      return false
    }
    // A rider goes along first, or a floor that rises would count as something that ran into them.
    if (r.ride >= 0) { this.space.carry(r.ride, r); r.ride = -1 }
    if (!free(r, this.space)) { this.kill(r, null, 'machine'); return false }
    this.rules.affect?.(r, cmd, this.tick)
    moveRunner(r, cmd, this.space, this.emit)
    if (r.y < this.map.level.floor) { this.kill(r, null, 'fall'); return false }
    return true
  }

  private wait(r: Runner, cmd: Command): void {
    if (cmd.seq >= 0) r.held = cmd.buttons
    if (r.respawnLeft > 0) { r.respawnLeft--; return }
    if (this.overAt) return
    this.spawn(r, true)
  }

  /** For rules with several rounds in one match. Everybody and everything returns, then play waits `wait` steps. Scores stay. */
  restart(wait: number): void {
    this.liveFrom = this.tick + wait
    this.projectiles = []
    for (const item of this.items) item.wait = 0
    for (const r of this.runners) if (this.active[r.slot]) { r.alive = false; r.ramQueued = false }
    this.lastSpawn.fill(-100000)
    for (const run of this.runs) run.count = 0
    for (const score of this.tally) score.streak = 0
    const came = this.runners.filter(r => this.played(r.slot))
    for (const r of came) this.spawn(r)
    this.part(came, r => this.spawn(r))
  }

  /** The first who open can leave the last no place out of sight. That is rare. Then all who just came are dealt other places. */
  private part(came: Runner[], place: (r: Runner) => void): void {
    if (this.tick > this.liveFrom) return
    const open = () => came.some(a => this.runners.some(b => a.alive && b.alive && this.enemies(a, b) && (this.space.shows(a, b) || this.space.shows(b, a))))
    for (let tries = 0; tries < 8 && open(); tries++) {
      this.events = this.events.filter(e => e.type !== 'spawn' || !came.some(r => r.slot === e.slot))
      for (const r of came) r.alive = false
      came.forEach(place)
    }
  }

  /** `careful`: whoever comes back while the machine runs waits until their place is free of it. */
  spawn(r: Runner, careful = false): void {
    const spot = this.rules.start?.(r, this) ?? this.chooseSpawn(r)
    this.past[r.slot].length = 0
    r.held = this.lastButtons[r.slot] ?? r.held
    equip(r)
    // The first shot at a fresh target counts.
    if (r.slot >= this.practised) r.safeLeft = 0
    this.parts[r.slot].clear()
    r.x = spot.at[0]; r.y = spot.at[1] + 0.02; r.z = spot.at[2]
    if (careful && !free(r, this.space)) { r.alive = false; return }
    r.yaw = Math.round(((spot.yaw % 360) + 360) % 360 / 360 * (1 << 20)) % (1 << 20)
    settle(r)
    this.emit(r, { type: 'spawn', yaw: r.yaw })
  }

  /**
   * Out of sight of every enemy, and not the place used a moment ago. At the opening no part of an enemy may be in view, and farther is better.
   * Places marked for the opening serve nothing else, and a side that has them opens nowhere else, as long as there is room.
   * Whoever returns needs no more than `far` metres to the nearest enemy, and in a free for all starts nearer to what the round is about.
   * Where only kills count, a place at which no enemy sees any part of them comes before every other.
   */
  private chooseSpawn(r: Runner): Spawn {
    const { spawns } = this, { far, near } = returns, opening = this.tick <= this.liveFrom
    const goals = opening || r.team !== -1 ? [] : this.rules.goals(this, r), top = Math.max(...goals.map(g => g.value))
    const away = (a: Goal | Runner, [x, y, z]: Point) => Math.sqrt((a.x - x) * (a.x - x) + (a.y - y) * (a.y - y) + (a.z - z) * (a.z - z))
    const own = (spot: Spawn) => spot.team === -1 || spot.team === r.team, marked = spawns.some(spot => spot.opening && own(spot))
    const taken = (at: Point) => this.runners.some(other => other.alive && other !== r && away(other, at) < 1.4)
    const hide = !opening && !!this.map.spawns, scores = spawns.map(() => -Infinity)
    spawns.forEach((spot, i) => {
      if (!own(spot) || (marked && opening !== !!spot.opening)) return
      const [x, y, z] = spot.at
      if (taken(spot.at)) return
      let least = 45, mate = 45, seen = 0
      for (const other of this.runners) {
        if (!other.alive || other === r) continue
        if (other.team === r.team && r.team !== -1) { if (spot.team === -1) mate = Math.min(mate, away(other, spot.at)); continue }
        const distance = away(other, spot.at)
        least = Math.min(least, distance)
        if (opening) { if (this.space.shows({ x, y, z }, other) || this.space.shows(other, { x, y, z })) seen += 9 }
        else if (distance < 60 && this.space.sees(x, y + 1.5, z, other.x, other.y + eyeHeight(other), other.z)) seen++
      }
      const way = goals.length ? Math.min(60, ...goals.filter(g => g.value === top).map(g => away(g, spot.at))) : 0
      const place = opening ? least - seen * 16 : Math.min(far, least) * 2 - Math.max(0, near - least) * 3 - seen * 40 - way * 0.7
      const rested = Math.min(1, (this.tick - this.lastSpawn[i]) / 600)
      // Where no side has places of its own, friends stay together.
      const together = r.team !== -1 && spot.team === -1 ? (45 - mate) * 0.4 : 0
      scores[i] = place + together + rested * 10 + this.random() * 9 - (hide && seen ? 1000 : 0)
    })
    const choose = () => { const best = Math.max(...scores); return best > -Infinity ? scores.indexOf(best) : -1 }
    let index = choose()
    // One ray to the chest found most of them. Only the best places are looked at from head to foot.
    while (hide && index >= 0 && scores[index] > -500) {
      const [x, y, z] = spawns[index].at
      if (!this.runners.some(other => other.alive && this.enemies(other, r) && this.space.shows(other, { x, y, z }))) break
      scores[index] -= 1000
      index = choose()
    }
    // Keep an oversized team together before falling back to places meant for respawns.
    if (index < 0) {
      const extra = this.map.overflow?.find(spot => spot.team === r.team && !taken(spot.at))
      if (extra) return extra
      index = spawns.findIndex(spot => own(spot) && !taken(spot.at))
    }
    if (index < 0) index = Math.max(0, spawns.findIndex(own))
    this.lastSpawn[index] = this.tick
    return spawns[index]
  }

  readonly emit = <T extends EventBody>(r: Runner, event: T) => {
    const record = { ...event, tick: this.tick, slot: r.slot, ...(this.seq !== undefined && { seq: this.seq }) }
    this.events.push(record)
    return record
  }

  /** For rules: something at a place that everybody should notice. */
  announce(name: string, value: number, x: number, y: number, z: number, slot = -1): void {
    this.events.push({ type: 'map', name, value, x: snap(x), y: snap(y), z: snap(z), tick: this.tick, slot })
  }

  enemies(a: Runner, b: Runner): boolean { return a !== b && (a.team === -1 || a.team !== b.team) }

  // What tools do.

  private readonly was = nowhere()

  /** Where a runner was at an earlier step, as its opponent saw it: between the steps of two pictures, or else between two steps. Somebody whom the later picture hides still stands as in the earlier one. */
  at(slot: number, view: number, from = -1, to = -1, visible = -1): Past {
    const r = this.runners[slot], history = this.past[slot], was = this.was
    if (view >= this.tick || !history.length) { blend(was, r, r, 0); return was }
    // During step() the newest record is the previous step. Between steps it is this one.
    const oldest = this.tick - rewind, time = Math.max(view, oldest), first = this.lastRemembered + 1 - history.length
    if (from < first || from > time || to <= time) { from = Math.max(first, Math.floor(time)); to = from + 1; visible = -1 }
    const old = history[from - first], b = history[to - first] ?? r
    const still = !(visible & 1 << slot) || Math.abs(b.x - old.x) + Math.abs(b.y - old.y) + Math.abs(b.z - old.z) >= 3
    // A picture can show a body from long ago. Nobody is hit in it any more: from the limit on it goes along with the steps of the host.
    from = Math.max(from, oldest)
    const a = history[from - first]
    const f = still ? 0 : Math.max(0, time - from) / (to - from)
    blend(was, a, b, f)
    was.alive &&= time <= from || b.alive
    return was
  }

  private readonly wall: Trace = createTrace()
  private readonly meeting: Meeting = { t: 2, head: false }

  line(r: Runner, cmd: Command, tool: number, x: number, y: number, z: number): void {
    const range = tool === Tool.riveter ? tools.riveter.range : tool === Tool.arc ? tools.arc.range : tools.plumbline.range
    const ex = r.x, ey = r.y + eyeHeight(r), ez = r.z
    const dx = x * range, dy = y * range, dz = z * range
    const wall = this.space.ray(this.wall, ex, ey, ez, ex + dx, ey + dy, ez + dz)
    const through = tool === Tool.plumbline
    this.tally[r.slot].shots++
    let end = wall.t
    const found: { slot: number; t: number; head: boolean }[] = []
    for (const other of this.runners) {
      if (other === r || !this.contact(other)) continue
      const was = this.at(other.slot, cmd.view, cmd.from, cmd.to, cmd.visible)
      if (!was.alive) continue
      if (meetRunner(ex, ey, ez, dx, dy, dz, was, tool === Tool.arc ? 0.06 : 0, this.meeting) && this.meeting.t < wall.t) {
        // Runners walk through each other. An eye inside a rival meets only one who stands before it, and never the head.
        const inside = this.meeting.t === 0
        if (inside && behind(ex, ez, dx, dz, was.x, was.z)) continue
        // Shots pass through team mates.
        if (this.enemies(r, other)) found.push({ slot: other.slot, t: this.meeting.t, head: this.meeting.head && !inside })
      }
    }
    found.sort((a, b) => a.t - b.t)
    const struck = through ? found : found.slice(0, 1)
    if (struck.length && !through) end = struck[0].t
    const rivet = tool === Tool.arc ? null : this.shootable(ex, ey, ez, dx, dy, dz, end)
    if (rivet) end = rivet.t
    const report = this.emit(r, {
      type: 'shot', tool, x: snap(ex), y: snap(ey), z: snap(ez), tx: snap(ex + dx * end), ty: snap(ey + dy * end), tz: snap(ez + dz * end),
      surface: end === wall.t && wall.t < 1 ? wall.solid?.surface ?? null : null, victim: -1,
      nx: snap(wall.nx), ny: snap(wall.ny), nz: snap(wall.nz),
    })
    if (rivet) { this.burst(rivet.projectile, r.slot); if (!through) return }
    for (const s of struck) {
      if (rivet && s.t > rivet.t && !through) continue
      const victim = this.runners[s.slot]
      const spec = tools[toolNames[tool]]
      const head = s.head && 'head' in spec
      const force = spec.push
      let damage: number = spec.damage
      if (tool === Tool.riveter) {
        const { near, far, farDamage } = tools.riveter
        damage += (farDamage - damage) * Math.max(0, Math.min(1, (s.t * range - near) / (far - near)))
      }
      this.hurt(victim, snap(damage), r, toolNames[tool], x * force, y * force, z * force, head ? (spec as { head: number }).head : 1,
        ex + dx * s.t, ey + dy * s.t, ez + dz * s.t, null, report)
    }
  }

  /** The nearest hot rivet or charge on a line. */
  private shootable(x: number, y: number, z: number, dx: number, dy: number, dz: number, limit: number) {
    let best: { projectile: Projectile; t: number } | null = null
    const a = dx * dx + dy * dy + dz * dz
    for (const p of this.projectiles) {
      if (p.kind !== 'rivet' && p.kind !== 'charge') continue
      if (p.kind === 'rivet' && p.age < tools.riveter.alt.fuse) continue
      const ox = x - p.x, oy = y - p.y, oz = z - p.z, radius = 0.24
      const b = ox * dx + oy * dy + oz * dz, c = ox * ox + oy * oy + oz * oz - radius * radius
      const root = b * b - a * c
      if (root < 0) continue
      const t = Math.max(0, (-b - Math.sqrt(root)) / a)
      if (t < limit && (!best || t < best.t) && b < 0) best = { projectile: p, t }
    }
    return best
  }

  launch(r: Runner, cmd: Command, kind: ProjectileKind, index: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const p: Projectile = {
      id: this.nextId++, kind, owner: r.slot, seq: cmd.seq, index, x: snap(x), y: snap(y), z: snap(z), vx, vy, vz,
      age: 0, bounces: 0, stuck: -1, ox: 0, oy: 0, oz: 0,
    }
    if (index === 0) {
      this.tally[r.slot].shots++
      this.reports.set(p, { slot: r.slot, victim: -1 })
    } else this.reports.set(p, this.reports.get(this.launched[this.launched.length - index])!)
    // It passes whoever stands behind the hands that are inside them, until it is out.
    for (const o of this.runners) if (this.contact(o) && this.enemies(r, o) && meetRunner(p.x, p.y, p.z, vx * DT, vy * DT, vz * DT, o, flight[kind].radius, this.meeting) && this.meeting.t === 0 && behind(p.x, p.z, vx, vz, o.x, o.z)) p.leaves = (p.leaves ?? 0) | 1 << o.slot
    this.launched.push(p)
  }

  detonate(r: Runner): void {
    for (const p of [...this.projectiles]) {
      if (p.kind !== 'slug' || p.owner !== r.slot) continue
      if (p.age >= tools.piledriver.alt.arm) { r.setOff = true; this.burst(p, r.slot) }
      else p.bounces = 1
    }
  }

  steers(r: Runner): boolean { return this.projectiles.some(p => p.kind === 'slug' && p.owner === r.slot) }

  shove(r: Runner, cmd: Command, x: number, y: number, z: number): 'runner' | 'projectile' | 'target' | null {
    const ex = r.x, ey = r.y + eyeHeight(r), ez = r.z
    let met: 'runner' | 'projectile' | 'target' | null = null
    const facing = (px: number, py: number, pz: number, reach: number) => ramFaces(px - ex, py - ey, pz - ez, x, y, z, reach)
    for (const target of this.rules.targets) {
      if (ramWorks(this.space, target, ex, ey, ez, x, y, z)) { this.rules.rammed?.(target.id, r, this); met = 'target' }
    }
    for (const p of this.projectiles) {
      if (p.kind === 'fragment' || !facing(p.x, p.y, p.z, ram.grip) || (p.owner === r.slot && p.age < 12) || !this.space.open(ex, ey, ez, p.x, p.y, p.z, 0.15)) continue
      const speed = Math.max(18, Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz)) * ram.returnSpeed
      p.vx = x * speed; p.vy = y * speed; p.vz = z * speed
      p.owner = r.slot
      // The Ram transfers damage and kill credit, but it fired no shot.
      this.reports.delete(p)
      p.stuck = -1
      p.age = Math.min(p.age, 30)
      p.seq = -1
      p.leaves &&= 0
      if (p.kind === 'slug') p.bounces = 0
      met ??= 'projectile'
    }
    for (const other of this.runners) {
      if (other === r || !this.contact(other)) continue
      const was = this.at(other.slot, cmd.view, cmd.from, cmd.to, cmd.visible)
      if (!was.alive || !facing(was.x, was.y + was.eye * 0.6, was.z, ram.reach + 0.35)) continue
      if (!this.space.open(ex, ey, ez, other.x, other.y + 0.8, other.z, 0)) continue
      const lift = ram.lift + Math.max(0, y) * 5
      if (this.enemies(r, other)) this.hurt(other, ram.damage, r, 'ram', x * ram.shove, y * ram.shove * 0.6 + lift, z * ram.shove, 1, other.x, other.y + 1, other.z)
      else {
        this.throwBack(other, x * ram.shove, y * ram.shove * 0.6 + lift, z * ram.shove)
        this.touch(other, r, 'ram', 0)
      }
      met = met === 'target' ? met : 'runner'
    }
    return met
  }

  private throwBack(r: Runner, vx: number, vy: number, vz: number): void {
    r.vx += vx; r.vy += vy > 0 ? vy * push.up : vy; r.vz += vz
    if (vx * vx + vy * vy + vz * vz > push.strong * push.strong) r.loose = push.loose
    if (vy > 1) { r.grounded = false; r.ride = -1; r.jumped = true; r.tether = false }
    settle(r)
  }

  private safe(r: Runner): boolean { return r.safeLeft > 0 || (this.guarded & (1 << r.slot)) !== 0 }

  private contact(r: Runner): boolean {
    return r.alive && !this.safe(r) && !this.overAt && !this.deaths?.some(d => d.victim === r)
  }

  /** Only the first enemy reached by a line, a volley or a blast earns a hit. */
  private hit(report: ShotReport | undefined, victim: Runner): void {
    if (!report || report.victim >= 0 || report.slot === victim.slot) return
    report.victim = victim.slot
    this.tally[report.slot].hits++
  }

  hurt(victim: Runner, amount: number, attacker: Runner | null, cause: Cause, vx: number, vy: number, vz: number, head = 1, x = victim.x, y = victim.y + 1, z = victim.z, shot: Shot = null, report?: ShotReport): void {
    if (!this.contact(victim)) {
      // Protection keeps nobody from jumping with their own blast.
      if (attacker === victim && this.safe(victim) && !this.overAt) this.throwBack(victim, vx, vy, vz)
      return
    }
    if (this.blows) { this.blows.push({ args: [victim, amount, attacker, cause, vx, vy, vz, head, x, y, z, shot, report], seq: this.seq }); return }
    // A target already finished in this exchange cannot earn another hit.
    if (amount > 0) this.hit(report, victim)
    this.throwBack(victim, vx, vy, vz)
    let rest = attacker === victim ? amount * 0.5 : amount
    const { shield, health } = victim, shielded = shield > 0
    // The same from every shield that holds. Everybody reads the score, so a pull that followed the shield would tell of somebody out of sight how much is left.
    const pull = cause === 'arc' ? tools.arc.suck / tools.arc.damage : 1
    const absorbed = Math.min(shield, rest * pull)
    victim.shield = snap(shield - absorbed)
    victim.shieldWait = quiet(victim.shield)
    rest -= absorbed / pull
    // A head hit counts extra only for what reaches the body.
    const wound = snap(Math.min(rest * (rest > 0 ? head : 1), shielded ? vitals.through : Infinity))
    victim.health = snap(Math.max(0, health - wound))
    // The score and the word of the hit both count what is really gone.
    const taken = snap(shield - victim.shield), dealt = taken + snap(health - victim.health), spare = taken + wound - dealt
    if (attacker && attacker !== victim) {
      this.tally[attacker.slot].damage += dealt
      this.touch(victim, attacker, cause, dealt)
    }
    const held = victim.shield > 0, broke = shielded && !held, last = this.broken[victim.slot], by = attacker ? attacker.slot : -1
    // The pieces of one blast do not all land in the same step. A later tick of the Arc within that time counts as well: the break keeps its moment to itself.
    const more = !shielded && last.by === by && last.cause === cause && this.tick - last.tick < APART
    if (broke) Object.assign(last, { by, cause, tick: this.tick })
    this.emit(victim, {
      type: 'hit', attacker: by, cause, amount: taken + wound, ...(broke && { through: wound }), ...(spare && { spare }), ...(more && { rest: true as const }),
      ...(held && { left: strain.of(victim.shield) }), shield: held, broke, head: head > 1 && wound > 0, x: snap(x), y: snap(y), z: snap(z),
    })
    if (broke) this.emit(victim, { type: 'shield-break' })
    if (victim.health <= 0) this.kill(victim, attacker, cause, shot)
  }

  kill(victim: Runner, attacker: Runner | null, cause: Cause, shot: Shot = null): void {
    if (!victim.alive) return
    const death = { ...this.decide(victim, attacker, cause), victim, shot, seq: this.seq }
    if (this.deaths) this.deaths.push(death)
    else this.bury([death])
  }

  private touch(victim: Runner, by: Runner, cause: Cause, damage: number): void {
    const parts = this.parts[victim.slot], before = parts.get(by.slot)?.damage ?? 0
    parts.delete(by.slot)
    parts.set(by.slot, { tick: this.tick, cause, marked: !!this.rules.marks?.(victim), damage: before + damage })
  }

  /**
   * Who a death counts for. The feed, the score, the runs, the sounds and the rules of every map go by this and nothing else.
   * An enemy who strikes the last blow gets the kill. After the map or their own blast it is the last enemy who had a part. After a friend it is the enemy who did the
   * most, if that is more than the friend did, and else a team kill, as it is when a friend threw them into the map or into their own blast and no enemy had a part.
   */
  private decide(victim: Runner, by: Runner | null, cause: Cause): Verdict {
    if (by && this.enemies(by, victim)) return { killer: by, mate: null, cause, late: false }
    const parts = [...this.parts[victim.slot]].map(([slot, part]) => ({ ...part, who: this.runners[slot] }))
    const rivals = parts.filter(part => this.enemies(part.who, victim))
    if (by && by !== victim) {
      // Of two who did the same it is the later one.
      const most = rivals.reduce<typeof rivals[number] | undefined>((best, part) => best && best.damage > part.damage ? best : part, undefined)
      if (most && most.damage > (this.parts[victim.slot].get(by.slot)?.damage ?? 0)) return { killer: most.who, mate: null, cause: most.cause, late: true }
      return { killer: null, mate: by, cause, late: false }
    }
    // A fall, the machine and the water keep their word. An own blast gets the word of the other one's tool, for it was not their blast.
    const last = rivals.at(-1), friend = last ? undefined : parts.at(-1)
    return { killer: last?.who ?? null, mate: friend?.who ?? null, cause: by ? (last ?? friend)?.cause ?? cause : cause, late: !!last }
  }

  /** Whoever falls in the meantime falls at its end. */
  together(exchange: () => void): void {
    this.deaths = []
    exchange()
    const deaths = this.deaths
    this.deaths = null
    this.bury(deaths)
  }

  private bury(deaths: Death[]): void {
    const streaks = deaths.map(d => this.tally[d.victim.slot].streak)
    const praise = deaths.map(({ victim, killer, cause, shot, late }, i): { feat: Feat | null; run: number } => {
      if (!killer) return { feat: null, run: 0 }
      const mine = this.tally[killer.slot], run = this.runs[killer.slot], rival = victim.slot < this.practised
      mine.kills++
      // Targets make no streak. Each is a single one, however fast they fall.
      if (rival) {
        // A streak is what somebody did in one life, so the charge of somebody who fell before adds none. A run goes by the time between kills alone and may cross lives.
        mine.best = Math.max(mine.best, killer.alive ? ++mine.streak : 1)
        run.count = run.count && this.tick - run.tick < row ? Math.min(7, run.count + 1) : 1
        run.tick = this.tick
      }
      // What was special about a last blow is nothing to somebody who did not strike it.
      const last = late ? null : shot, picked = last === 'direct' || (!late && cause === 'plumbline')
      const feat = last === 'return' ? 'return' : late && cause === 'fall' ? 'drop' : last === 'bounce' ? 'bounce' : killer.alive && killer.tether ? 'tether'
        : picked && victim.airborne >= 60 && victim.airborne < afloat && victim.water < 2 ? 'air' : streaks[i] >= 5 ? 'end' : killer.alive && killer.health <= 15 ? 'edge' : null
      return { feat, run: rival ? run.count : 1 }
    })
    for (const { victim } of deaths) {
      victim.alive = false
      victim.ramQueued = false
      victim.health = 0; victim.shield = 0
      victim.tether = false
      const score = this.tally[victim.slot]
      score.deaths++
      score.streak = 0
    }
    deaths.forEach(({ victim, killer, mate, cause, seq }, i) => {
      // wait() spawns on the step after this counter reaches zero.
      victim.respawnLeft = Math.max(rewind, this.rules.respawn?.(victim, this) ?? vitals.respawn)
      this.seq = seq
      this.emit(victim, { type: 'death', attacker: (killer ?? mate)?.slot ?? -1, cause, vx: victim.vx, vy: victim.vy, vz: victim.vz, ...praise[i] })
      this.shed(victim)
      this.rules.died?.(victim, killer, this, !!killer && !!this.parts[victim.slot].get(killer.slot)?.marked)
    })
  }

  /** A rivet drops off a runner who is gone, and bursts where it lands. */
  private shed(r: Runner): void {
    for (const p of this.projectiles) if (p.stuck === r.slot) { p.stuck = -1; p.bounces = 1; p.vx = p.vz = 0; p.vy = -9 }
  }

  /** For rules that put somebody back. Nobody fell, and the next step begins a new life at the start of it. What stuck in them stays behind. */
  recall(r: Runner): void {
    r.alive = r.ramQueued = r.tether = false
    r.respawnLeft = 0
    this.shed(r)
  }

  // Things that fly.

  private readonly from = { x: 0, y: 0, z: 0 }
  private fly(): void {
    for (const p of [...this.projectiles]) {
      if (!this.projectiles.includes(p)) continue
      if (p.stuck >= 0) {
        const r = this.runners[p.stuck]
        p.x = snap(r.x + p.ox); p.y = snap(r.y + p.oy); p.z = snap(r.z + p.oz)
      }
      const wall = fly(p, this.space, this.from)
      const spec = flight[p.kind]
      const ex = p.x, ey = p.y, ez = p.z
      if (p.stuck === -1 && this.strikes(p, this.from.x, this.from.y, this.from.z)) continue
      // Somebody before the wall may have kept a charge from it.
      if (wall && p.x === ex && p.y === ey && p.z === ez) {
        const { nx, ny, nz } = wall, surface = wall.solid?.surface ?? null
        const owner = this.runners[p.owner]
        if (p.kind === 'slug') { this.burst(p, p.owner, nx, ny, nz); continue }
        if (p.kind === 'rivet') {
          p.stuck = -2; p.vx = p.vy = p.vz = 0
          this.emit(owner, { type: 'impact', kind: p.kind, x: p.x, y: p.y, z: p.z, nx: snap(nx), ny: snap(ny), nz: snap(nz), surface })
        } else {
          // A charge meets a deck that sinks as the deck sees it, or each hop on it would be higher than the last. One that rises has lifted it already, in fly().
          const { machine, before } = this.space, { mover } = wall
          const sinks = p.kind === 'charge' && mover >= 0 ? Math.min(0, machine.poses[mover].y - before.poses[mover].y) * TICK : 0
          p.vy -= sinks
          const speed = -(p.vx * nx + p.vy * ny + p.vz * nz)
          const bounced = bounce(p, nx, ny, nz)
          p.leaves &&= 0
          const quiet = p.kind === 'charge' && Math.abs(p.vy) + Math.abs(p.vx) + Math.abs(p.vz) < 1
          p.vy += sinks
          const contact = { type: bounced ? 'bounce' as const : 'impact' as const, kind: p.kind, x: p.x, y: p.y, z: p.z, nx: snap(nx), ny: snap(ny), nz: snap(nz), surface }
          if (p.kind === 'fragment') {
            const wall = p.bounces - Number(bounced)
            // Another one of its shot may have told of it already.
            if (!(this.told.get(p)! & 1 << wall)) {
              this.seq = p.seq < 0 ? undefined : p.seq
              this.emit(owner, { ...contact, pellets: this.gather(p, wall), shot: this.tick - p.age + 1 })
              this.seq = undefined
            }
          } else if (!quiet) this.emit(owner, { ...contact, speed, ...(bounced && p.kind === 'puck' && { vx: p.vx, vy: p.vy, vz: p.vz }) })
          if (!bounced) { this.remove(p); continue }
        }
      }
      if (p.age >= spec.life || (p.kind === 'slug' && p.bounces && p.age >= tools.piledriver.alt.arm)) {
        if (p.kind === 'slug' && p.bounces) this.runners[p.owner].setOff = true
        if (p.kind === 'charge' || p.kind === 'slug') this.burst(p, p.owner)
        else this.remove(p)
      }
    }
  }

  /** Which pellets of this shot meet a wall here, now or in the next moment. Each flies ahead on its own, also around its first wall, while everybody runs on as they do now. One that somebody stops before is none of them. */
  private gather(p: Projectile, wall: number): number {
    let found = 1 << p.index
    const { radius, life } = flight.fragment
    for (const q of this.projectiles) {
      if (q === p || q.kind !== 'fragment' || q.owner !== p.owner || q.seq !== p.seq || q.bounces > wall || this.told.get(q)! & 1 << wall) continue
      const ahead = { ...q }, owner = this.runners[q.owner]
      while (ahead.age < Math.min(p.age + soon, life)) {
        const met = fly(ahead, this.space, this.from), { x, y, z } = this.from, later = (ahead.age - p.age) * DT
        // As if they stood still and the pellet came from that much further behind.
        if (this.runners.some(r => this.contact(r) && this.enemies(owner, r) && meetRunner(x - r.vx * later, y - r.vy * later, z - r.vz * later, ahead.x - x, ahead.y - y, ahead.z - z, r, radius, this.meeting))) break
        if (!met || ahead.bounces < wall && bounce(ahead, met.nx, met.ny, met.nz)) continue
        if (Math.hypot(ahead.x - p.x, ahead.y - p.y, ahead.z - p.z) <= together) {
          this.told.set(q, this.told.get(q)! | 1 << wall)
          found |= 1 << q.index
        }
        break
      }
    }
    return found
  }

  private remove(p: Projectile): void {
    const i = this.projectiles.indexOf(p)
    if (i >= 0) this.projectiles.splice(i, 1)
  }

  /** Looks for a runner on the path of this step. */
  protected strikes(p: Projectile, x: number, y: number, z: number): boolean {
    if (p.kind === 'rivet' && p.bounces) return false
    const owner = this.runners[p.owner]
    const dx = p.x - x, dy = p.y - y, dz = p.z - z
    let best = 2, victim: Runner | null = null
    for (const r of this.runners) {
      const bit = 1 << r.slot
      if (!this.contact(r) || (r.slot === p.owner && (p.age < 30 || p.kind !== 'charge'))) { if (p.leaves) p.leaves &= ~bit; continue }
      if (!this.enemies(owner, r) && r !== owner) continue
      const met = meetRunner(x, y, z, dx, dy, dz, r, flight[p.kind].radius, this.meeting), { t } = this.meeting
      if (p.leaves && p.leaves & bit) { if (met && t === 0) continue; p.leaves &= ~bit }
      if (met && t < best) { best = t; victim = r }
    }
    if (!victim) return false
    // A charge that touches them already falls on. Put back in every step, it would hang on whoever stands still.
    const falls = p.kind === 'charge' && best * Math.sqrt(dx * dx + dy * dy + dz * dz) < 2 / GRID
    if (!falls) { p.x = snap(x + dx * best); p.y = snap(y + dy * best); p.z = snap(z + dz * best) }
    const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz) || 1
    const ux = p.vx / speed, uy = p.vy / speed, uz = p.vz / speed
    if (p.kind === 'charge') {
      // It drops off people. Only its burst is dangerous.
      p.vx *= 0.15; p.vz *= 0.15
      return false
    }
    this.hit(this.reports.get(p), victim)
    if (p.kind === 'rivet') {
      // It sticks without damage. That is a part as much as a throw.
      this.touch(victim, owner, 'riveter', 0)
      p.stuck = victim.slot
      p.ox = snap(p.x - victim.x); p.oy = snap(p.y - victim.y); p.oz = snap(p.z - victim.z)
      this.emit(owner, { type: 'impact', kind: p.kind, x: p.x, y: p.y, z: p.z, nx: snap(-ux), ny: snap(-uy), nz: snap(-uz), surface: null })
      return true
    }
    if (p.kind === 'slug') { this.burst(p, p.owner, -ux, -uy, -uz, victim); return true }
    const { damage, push: force } = p.kind === 'fragment' ? tools.breaker : tools.breaker.alt
    this.remove(p)
    this.hurt(victim, damage, owner, 'breaker', ux * force, uy * force, uz * force, 1, p.x, p.y, p.z,
      p.seq < 0 ? 'return' : p.bounces ? 'bounce' : p.kind === 'puck' ? 'direct' : null)
    return true
  }

  /** Sets a projectile off. `attacker` gets the credit. */
  private burst(p: Projectile, attacker: number, nx = 0, ny = 0, nz = 0, direct?: Runner): void {
    this.remove(p)
    const by = this.runners[attacker]
    const report = attacker === p.owner ? this.reports.get(p) : undefined
    const cause: Cause = p.kind === 'charge' ? 'charge' : p.kind === 'rivet' ? 'riveter' : 'piledriver'
    const { damage, radius } = p.kind === 'charge' ? tools.charge : p.kind === 'rivet' ? tools.riveter.alt : { damage: tools.piledriver.splash, radius: tools.piledriver.radius }
    // A little off the wall, so the wall does not shield anybody standing at it.
    const x = p.x + nx * 0.08, y = p.y + ny * 0.08, z = p.z + nz * 0.08
    this.emit(by, { type: 'explode', kind: p.kind, x: snap(x), y: snap(y), z: snap(z), radius })
    if (direct) {
      const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz) || 1
      const force = tools.piledriver.push / speed
      this.hurt(direct, tools.piledriver.damage, by, cause, p.vx * force, p.vy * force + 1.5, p.vz * force, 1, x, y, z, p.seq < 0 ? 'return' : 'direct')
    }
    for (const r of this.runners) {
      if (!r.alive || r === direct || (r !== by && !this.enemies(by, r))) continue
      const height = r.eye + body.crown
      const far = Math.sqrt(gap(r, height, x, y, z))
      if (far >= radius) continue
      const middle = r.y + height * 0.55
      if (!this.reaches(x, y, z, r.x, middle, r.z) && !this.reaches(x, y, z, r.x, r.y + height - 0.1, r.z) && !this.reaches(x, y, z, r.x, r.y + 0.1, r.z)) continue
      const amount = damage * (1 - far / radius)
      let ux = r.x - x, uy = middle + 0.35 - y, uz = r.z - z
      const size = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1
      ux /= size; uy /= size; uz /= size
      const force = amount * push.damage
      this.hurt(r, snap(amount), by, cause, ux * force, uy * force, uz * force, 1, x, y, z, p.seq < 0 ? 'return' : null, report)
    }
    // One burst sets off the rivets and charges near it.
    for (const other of [...this.projectiles]) {
      if (other.kind !== 'rivet' && other.kind !== 'charge') continue
      const dx = other.x - x, dy = other.y - y, dz = other.z - z
      if (dx * dx + dy * dy + dz * dz < radius * radius * 0.36 && this.projectiles.includes(other)) this.burst(other, attacker)
    }
  }

  private reaches(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    return this.space.ray(this.wall, x0, y0, z0, x1, y1, z1, Blocks.shots).t === 1
  }

  // Upkeep.

  protected sustain(r: Runner): void {
    if (r.shieldWait > 0) {
      r.shieldWait--
      if (r.shieldWait === 0 && r.shield < vitals.shield) this.emit(r, { type: 'shield-return' })
      return
    }
    if (r.shield >= vitals.shield) return
    r.shield = snap(Math.min(vitals.shield, r.shield + vitals.refill))
  }

  /** With a full shield and firm ground nothing is left of what others did, after a while in which that could still show. */
  private forget(r: Runner): void {
    if (r.shield >= vitals.shield) for (const [slot, part] of this.parts[r.slot]) {
      part.damage = 0
      if (this.tick - part.tick >= credit && (r.grounded || r.water >= 2)) this.parts[r.slot].delete(slot)
    }
  }

  /** The closest runner gets an item. */
  private stock(order: Runner[], orders: Command[]): void {
    this.items.forEach((item, index) => {
      if (item.wait > 0) {
        if (--item.wait === 0) this.events.push({ type: 'return', item: index, kind: item.kind, tick: this.tick, slot: -1 })
        return
      }
      const far = (r: Runner) => (r.x - item.x) * (r.x - item.x) + (r.z - item.z) * (r.z - item.z)
      const near = order.filter(r => r.alive && r.slot < this.practised && far(r) <= items.radius * items.radius && item.y - r.y >= -0.6 && item.y - r.y <= 1.7)
      if (near.length > 1) near.sort((a, b) => far(a) - far(b))
      const r = near.find(r => take(r, item.kind))
      if (!r) return
      item.wait = this.map.level.items[index].wait ?? items[item.kind].wait
      this.follow(orders[r.slot])
      this.emit(r, { type: 'pickup', item: index, kind: item.kind })
      this.seq = undefined
    })
  }

  private remember(): void {
    this.lastRemembered = this.tick
    for (const r of this.runners) {
      const history = this.past[r.slot]
      const entry = history.length > rewind + mixed + 2 ? history.shift()! : nowhere()
      blend(entry, r, r, 0)
      history.push(entry)
    }
  }

  goals(r: Runner): Goal[] { return this.rules.goals(this, r) }
}
