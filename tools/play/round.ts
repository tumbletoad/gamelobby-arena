import { gzipSync, gunzipSync } from 'node:zlib'
import type { MapSim } from '../../src/map/contract.ts'
import { printOf } from '../../src/bots/build.ts'
import type { Bot } from '../../src/bots/bot.ts'
import { createBots, type NavData, type Skill } from '../../src/bots/index.ts'
import { wayNames } from '../../src/bots/nav.ts'
import { has } from '../../src/sim/hands.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { TICK, steps } from '../../src/sim/tuning.ts'
import type { Cause, Command, Runner } from '../../src/sim/types.ts'
import { World } from '../../src/sim/world.ts'

// Plays one round with bots, as fast as it goes, and writes down what happened.

export interface RoundOptions {
  map: MapSim
  nav: NavData | null
  bots: number
  /** Dealt out to the slots in turn. On a team map two skills give each team one. */
  skills: Skill[]
  seed: number
  settings: Record<string, string | number | boolean>
  trace: boolean
  /** Called after every step, for tools that look inside. */
  watch?: (world: World, crew: ReturnType<typeof createBots>) => void
}

export interface Kill { at: number; killer: number; victim: number; cause: Cause; range: number; /** First damage to death. */ time: number; life: number; from: [number, number, number]; to: [number, number, number] }
export interface Pickup { at: number; item: number; slot: number; /** Seconds it lay there. */ lay: number }

export interface RoundRecord {
  /** `seconds` is time in which one could play. `parts` are the rounds of the match, for maps that play several. */
  seed: number; map: string; seconds: number; parts: number[]; teams: number[]; skills: Skill[]
  /** Slot or team, or null for a draw. */
  winner: number | null
  /** Score per side every five seconds. */
  course: number[][]
  leadChanges: number
  kills: Kill[]
  damage: Record<string, number>
  fired: Record<string, number>
  struck: Record<string, number>
  pickups: Pickup[]
  /** Share of the time alive in which each tool was owned with ammunition, and in the hands. */
  carried: number[]; held: number[]
  /** Seconds from a new life to the first enemy in view, and to the first damage given or taken. */
  firstSight: number[]; firstDamage: number[]
  /** Seconds alive, and those without an enemy in view or damage for five seconds before. */
  alive: number; quiet: number
  longestQuiet: number[]
  /** Seconds spent on each kind of plan. */
  plans: Record<string, number>
  stuck: number
  /** Times a bot had to free itself. */
  freed: number
  /** Stays of more than six seconds in one place without a reason: place, seconds, slot, time, plan. */
  stays: { at: [number, number, number]; seconds: number; slot: number; time: number; plan: string }[]
  /** Eight seconds or more within 2.5 metres to the side, at any height, although always busy: caught in a vent, or between two plans. Counts as stuck. */
  circles: RoundRecord['stays']
  stuckAt: [number, number, number][]
  /** Seconds alive without an opponent in view, how many of them a wall right in front filled the middle of the picture, and each such look of a second or more. */
  looked: number; faced: number
  stares: RoundRecord['stays']
  /** Metres per second while alive, average and share of time above running speed. */
  speed: number; fast: number
  /** Tried and failed links per way. */
  ways: Record<string, [number, number]>
  announced: Record<string, number>
  tally: { kills: number; deaths: number; damage: number; points: number }[]
  /** Places every quarter second: x, y, z. */
  places: number[]
  /** Lines of sight between enemies every second: from and to. */
  sights: number[]
  /** Milliseconds per step that the bots took. */
  cost: number; worst: number
  end: string
  replay?: Replay
}

/** Everything needed to play a round again exactly. */
export interface Replay {
  format: 1; map: string; print: string; seed: number; teams: number[]; settings: Record<string, string | number | boolean>
  ticks: number
  /** Two numbers per slot and step, zipped, base 64. */
  commands: string
  /** State at the end, to prove that it was the same. */
  end: string
}

export const worldFor = (map: MapSim, teams: number[], settings: Replay['settings'], seed: number) =>
  new World(map, { teams, settings, random: createRandom(seed) })

export function stateOf(world: World): string {
  let hash = 2166136261
  const add = (v: number) => { hash = Math.imul(hash ^ Math.round(v * 1024) | 0, 16777619) }
  for (const r of world.runners) for (const v of [r.x, r.y, r.z, r.vx, r.vy, r.vz, r.yaw, r.pitch, r.health, r.shield, r.tool, ...r.ammo]) add(v)
  for (const p of world.projectiles) { add(p.x); add(p.y); add(p.z) }
  for (const p of [...world.rules.points, ...world.rules.teamPoints]) add(p)
  return (hash >>> 0).toString(16) + '-' + world.tick
}

class Tape {
  private words = new Int32Array(1 << 16)
  private size = 0
  add(c: Command) {
    if (this.size + 2 > this.words.length) { const more = new Int32Array(this.words.length * 2); more.set(this.words); this.words = more }
    this.words[this.size++] = c.yaw | c.forward + 1 << 20 | c.right + 1 << 22 | c.tool + 1 << 24
    this.words[this.size++] = c.pitch + (1 << 19) | c.buttons << 20
  }
  pack(): string { return gzipSync(Buffer.from(this.words.buffer, 0, this.size * 4)).toString('base64') }
}

/** Plays a replay in Node. `see` is called after every step. */
export function playBack(map: MapSim, replay: Replay, see: (world: World) => void = () => {}): World {
  if (replay.print !== printOf(map.level)) throw new Error('The level changed since this replay was made.')
  const world = worldFor(map, replay.teams, replay.settings, replay.seed)
  const bytes = gunzipSync(Buffer.from(replay.commands, 'base64'))
  const words = new Int32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
  const commands = replay.teams.map((): Command => ({ seq: 0, yaw: 0, pitch: 0, forward: 0, right: 0, buttons: 0, tool: -1, view: 0 }))
  let at = 0
  for (let tick = 0; tick < replay.ticks; tick++) {
    for (const c of commands) {
      const a = words[at++], b = words[at++]
      c.seq = tick; c.view = world.tick
      c.yaw = a & 0xfffff; c.forward = (a >> 20 & 3) - 1; c.right = (a >> 22 & 3) - 1; c.tool = (a >> 24 & 7) - 1
      c.pitch = (b & 0xfffff) - (1 << 19); c.buttons = b >> 20 & 63
    }
    world.step(commands)
    see(world)
  }
  if (stateOf(world) !== replay.end) throw new Error(`The replay ended in another state: ${stateOf(world)} instead of ${replay.end}`)
  return world
}

/** Holding a post, hiding, waiting for the Ram at a wheel and fighting are reasons to stay. Judged here again, so that the bots do not mark their own work. */
const settled = ({ r, plan, senses }: Bot) => {
  const far = Math.hypot(plan.x - r.x, plan.z - r.z)
  return (plan.act === 'hold' && far < plan.radius + 1 && Math.abs(plan.y - r.y) < 2.5) || plan.kind === 'retreat' || (plan.act === 'ram' && r.ramWait > 0 && far < 2.6) ||
    senses.contacts.some(c => c.visible && c.noticed)
}

/** Looks four times a second whether a bot goes round in one place for eight seconds. */
const LOOKS = 32
class Ring {
  private past: { x: number; y: number; z: number; idle: boolean; tick: number }[] = []
  /** The circle it is in, from its first look to the last. */
  round: { x: number; y: number; z: number; from: number; to: number; plan: string } | null = null

  step(bot: Bot, now: number, slot: number, record: RoundRecord) {
    const { r, plan } = bot, { past } = this
    if (!r.alive) { past.length = 0; this.close(slot, record); return }
    past.push({ x: r.x, y: r.y, z: r.z, idle: !settled(bot), tick: now })
    if (past.length > LOOKS) past.shift()
    if (past.length < LOOKS) return
    const x = past.reduce((s, p) => s + p.x, 0) / LOOKS, z = past.reduce((s, p) => s + p.z, 0) / LOOKS
    // A short fight or a short wait in between does not make it a reason to stay.
    if (past.filter(p => p.idle).length < LOOKS * 0.7 || past.some(p => Math.hypot(p.x - x, p.z - z) > 2.5)) { this.close(slot, record); return }
    this.round ??= { x, y: r.y, z, from: past[0].tick, to: now, plan: plan.kind + ' ' + plan.act }
    this.round.to = now
  }

  close(slot: number, record: RoundRecord) {
    const c = this.round
    if (!c) return
    record.circles.push({ at: [round(c.x, 1), round(c.y, 1), round(c.z, 1)], seconds: round((c.to - c.from) / TICK, 1), slot, time: round(c.from / TICK, 1), plan: c.plan })
    this.round = null; this.past.length = 0
  }
}

/** What fills the middle third of the picture nearer than this many metres leaves nothing to see. Friends watch through these eyes. */
const CLOSE = 2.5
const across = Math.tan(50 / 180 * Math.PI) / 3, middle = [-1, -0.5, 0, 0.5, 1].flatMap(a => [-1, 0, 1].map(b => [a * across, b * across * 9 / 16]))
const hit = createTrace()
function facesWall({ space }: World, r: Runner) {
  const yaw = r.yaw * ANGLE, pitch = r.pitch * ANGLE, y = r.y + r.eye
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)
  return middle.every(([a, b]) => {
    const k = CLOSE / Math.hypot(1, a, b), ahead = (cp - b * sp) * k, up = (sp + b * cp) * k, side = a * k
    return space.ray(hit, r.x, y, r.z, r.x - sy * ahead + cy * side, y + up, r.z - cy * ahead - sy * side, Blocks.sight).t < 1
  })
}

/** Looks twenty times a second at what a bot has in front of it while no opponent is in view. */
const GLANCE = 6
class Eyes {
  private from = 0
  private to = 0
  private at: [number, number, number] = [0, 0, 0]
  private plan = ''

  step(bot: Bot, world: World, slot: number, record: RoundRecord) {
    const { r, plan } = bot, now = world.tick
    if (!r.alive || bot.senses.contacts.some(c => c.visible)) { this.close(slot, record); return }
    record.looked += GLANCE / TICK
    if (!facesWall(world, r)) { if (now - this.to > steps(0.3)) this.close(slot, record); return }
    record.faced += GLANCE / TICK
    if (!this.from) { this.from = now; this.at = [round(r.x, 1), round(r.y, 1), round(r.z, 1)]; this.plan = plan.kind + ' ' + plan.act }
    this.to = now
  }

  close(slot: number, record: RoundRecord) {
    const seconds = (this.to - this.from + GLANCE) / TICK
    if (this.from && seconds >= 1) record.stares.push({ at: this.at, seconds: round(seconds), slot, time: round(this.from / TICK, 1), plan: this.plan })
    this.from = 0
  }
}

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d

export function playRound(options: RoundOptions): RoundRecord {
  const { map, bots: count, seed, settings } = options
  // Every second round deals the teams the other way round, so the order of the players cannot pass for a side of the map.
  const teams = Array.from({ length: count }, (_, i) => map.teams ? (i + seed) % map.teams : -1)
  const skills = teams.map((_, i) => options.skills[i % options.skills.length])
  const world = worldFor(map, teams, settings, seed)
  const crew = createBots(world, { slots: teams.map((_, i) => i), skill: skills, random: createRandom(seed ^ 0x5bd1e995), nav: options.nav })
  const record: RoundRecord = {
    seed, map: map.id, seconds: 0, parts: [], teams, skills, winner: null, course: [], leadChanges: 0, kills: [], damage: {}, fired: {}, struck: {}, pickups: [], carried: [0, 0, 0, 0, 0], held: [0, 0, 0, 0, 0],
    firstSight: [], firstDamage: [], alive: 0, quiet: 0, longestQuiet: teams.map(() => 0), plans: {}, stuck: 0, freed: 0, stays: [], circles: [], stuckAt: [], looked: 0, faced: 0, stares: [], speed: 0, fast: 0,
    ways: Object.fromEntries(wayNames.map(w => [w, [0, 0]])), announced: {}, tally: [], places: [], sights: [], cost: 0, worst: 0, end: '',
  }
  const tape = options.trace ? new Tape() : null
  const add = (to: Record<string, number>, key: string, value: number) => { to[key] = (to[key] ?? 0) + value }

  // Hits do not say which tool made them, so listen where the damage is done.
  const born = teams.map(() => 0), saw = teams.map(() => true), fought = teams.map(() => true), busy = teams.map(() => 0)
  const begun = teams.map(() => teams.map(() => -Infinity))
  const last = teams.map(() => teams.map(() => -Infinity))
  const hurt = world.hurt.bind(world)
  world.hurt = (victim, amount, attacker, cause, ...rest) => {
    // Damage of the hands is asked for first and lands later in the step. Count it when it lands.
    const before = victim.health + victim.shield
    const other = attacker && attacker !== victim
    if (other && victim.safeLeft === 0 && victim.alive) {
      const a = attacker.slot, v = victim.slot
      // A pause of four seconds begins a new fight.
      if (world.tick - last[a][v] > 4 * TICK) begun[a][v] = world.tick
      last[a][v] = world.tick
      busy[a] = busy[v] = world.tick
      for (const s of [a, v]) if (!fought[s]) { fought[s] = true; record.firstDamage.push(round((world.tick - born[s]) / TICK)) }
    }
    hurt(victim, amount, attacker, cause, ...rest)
    const dealt = before - victim.health - victim.shield
    if (other && dealt > 0) { add(record.damage, cause, dealt); add(record.struck, cause, 1) }
  }
  const spot = teams.map(() => ({ x: 0, y: 0, z: 0, since: 0, plan: '' }))
  const leave = (slot: number, now: number) => {
    const s = spot[slot], seconds = (now - s.since) / TICK
    if (s.since && seconds > 6) record.stays.push({ at: [round(s.x, 1), round(s.y, 1), round(s.z, 1)], seconds: round(seconds, 1), slot, time: round(s.since / TICK, 1), plan: s.plan })
  }
  const rings = teams.map(() => new Ring()), eyes = teams.map(() => new Eyes())
  let returned = world.items.map(() => world.liveFrom)
  const sides = map.teams || count
  const scoreOf = () => map.teams ? [...world.rules.teamPoints] : [...world.rules.points]
  // A match can have several rounds. The time between them is no play.
  let liveSteps = 0, partSteps = 0, partFrom = world.liveFrom
  let leader = -1, moved = 0, movedSteps = 0, fast = 0
  const stop = 60 * 60 * TICK
  while (!world.overAt && world.tick < stop) {
    const t = performance.now()
    const commands = teams.map((_, i) => crew.command(i))
    const spent = performance.now() - t
    record.cost += spent
    if (world.tick > 5 * TICK) record.worst = Math.max(record.worst, spent)
    if (tape) for (const c of commands) tape.add(c)
    world.step(commands)
    options.watch?.(world, crew)
    const now = world.tick
    for (const e of world.events) {
      switch (e.type) {
        case 'spawn': born[e.slot] = busy[e.slot] = Math.max(now, world.liveFrom); saw[e.slot] = fought[e.slot] = false; break
        case 'fire': add(record.fired, ['riveter', 'breaker', 'arc', 'piledriver', 'plumbline'][e.tool] + (e.alt ? ' 2nd' : ''), 1); break
        case 'throw': add(record.fired, 'charge', 1); break
        case 'ram': add(record.fired, 'ram on ' + e.on, 1); break
        case 'map': add(record.announced, e.name.includes('.') ? e.name : e.name + ' ' + e.value, 1); break
        case 'return': returned[e.item] = now; break
        case 'pickup': record.pickups.push({ at: round(now / TICK, 1), item: e.item, slot: e.slot, lay: round((now - returned[e.item]) / TICK, 1) }); break
        case 'death': {
          const v = world.runners[e.slot], k = e.attacker >= 0 ? world.runners[e.attacker] : null
          const other = k && k !== v ? k : null
          record.kills.push({
            at: round(now / TICK, 1), killer: other ? other.slot : -1, victim: e.slot, cause: e.cause,
            range: other ? round(Math.sqrt((other.x - v.x) ** 2 + (other.y - v.y) ** 2 + (other.z - v.z) ** 2), 1) : 0,
            time: other ? round((now - begun[other.slot][v.slot]) / TICK) : 0, life: round((now - born[e.slot]) / TICK),
            from: other ? [round(other.x), round(other.y), round(other.z)] : [round(v.x), round(v.y), round(v.z)], to: [round(v.x), round(v.y), round(v.z)],
          })
          for (const row of begun) row[e.slot] = -Infinity
          for (const row of last) row[e.slot] = -Infinity
        }
      }
    }
    if (world.liveFrom !== partFrom) {
      partFrom = world.liveFrom
      record.parts.push(round(partSteps / TICK, 1)); partSteps = 0
      teams.forEach((_, slot) => { leave(slot, now); spot[slot].since = 0; eyes[slot].close(slot, record) })
      returned = world.items.map(() => partFrom)
      for (const rows of [begun, last]) for (const row of rows) row.fill(-Infinity)
    }
    if (!world.live) continue
    liveSteps++; partSteps++
    const quarter = now % 30 === 0
    for (const [slot, bot] of crew.bots) {
      const { r } = bot
      if (now % 30 === 0) {
        // Holding a place, hiding and fighting are reasons to stay.
        const s = spot[slot], held = (bot.plan.act === 'hold' && Math.hypot(bot.plan.x - r.x, bot.plan.z - r.z) < bot.plan.radius + 1) || bot.plan.kind === 'retreat' || bot.senses.contacts.some(c => c.visible && c.noticed)
        if (!r.alive || held || Math.hypot(r.x - s.x, r.z - s.z) > 1.5 || Math.abs(r.y - s.y) > 2) { leave(slot, now); Object.assign(s, { x: r.x, y: r.y, z: r.z, since: r.alive && !held ? now : 0, plan: bot.plan.kind + ' ' + bot.plan.act }) }
        else s.plan = bot.plan.kind + ' ' + bot.plan.act
      }
      if (quarter) rings[slot].step(bot, now, slot, record)
      if (now % GLANCE === 0) eyes[slot].step(bot, world, slot, record)
      if (!r.alive) continue
      if (now % 6 === 0) {
        const contact = bot.senses.contacts.find(c => c.visible && c.noticed)
        if (contact) {
          busy[slot] = now
          if (!saw[slot]) { saw[slot] = true; record.firstSight.push(round((now - born[slot]) / TICK)) }
          if (now % TICK === 0) { const o = world.runners[contact.slot]; record.sights.push(round(r.x, 1), round(r.y, 1), round(r.z, 1), round(o.x, 1), round(o.y, 1), round(o.z, 1)) }
        }
      }
      const speed = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
      moved += speed; movedSteps++
      if (speed > 8.6) fast++
      const calm = (now - busy[slot]) / TICK
      if (calm > 5) record.quiet += 1 / TICK
      record.longestQuiet[slot] = Math.max(record.longestQuiet[slot], round(calm, 1))
      record.alive += 1 / TICK
      if (!quarter) continue
      for (let t = 0; t < 5; t++) if (has(r, t)) record.carried[t] += 0.25
      record.held[r.tool] += 0.25
      add(record.plans, bot.plan.kind + (bot.plan.kind === 'goal' ? ' ' + bot.plan.act : ''), 0.25)
      record.places.push(round(r.x, 1), round(r.y, 1), round(r.z, 1))
      if (bot.stuck || rings[slot].round) { record.stuck += 0.25; record.stuckAt.push([round(r.x, 1), round(r.y, 1), round(r.z, 1)]) }
    }
    if (now % (5 * TICK) === 0) record.course.push(scoreOf())
    if (now % 30 === 0) {
      const score = scoreOf(), top = Math.max(...score)
      const ahead = score.indexOf(top)
      if (score.filter(s => s === top).length === 1 && ahead !== leader) { if (leader >= 0) record.leadChanges++; leader = ahead }
    }
  }
  teams.forEach((_, slot) => { leave(slot, world.tick); rings[slot].close(slot, record); eyes[slot].close(slot, record) })
  for (const [, bot] of crew.bots) record.freed += bot.stuckCounts
  record.end = stateOf(world)
  if (tape) record.replay = { format: 1, map: map.id, print: printOf(map.level), seed, teams, settings, ticks: world.tick, commands: tape.pack(), end: record.end }
  record.seconds = round(liveSteps / TICK, 1)
  record.parts.push(round(partSteps / TICK, 1))
  record.winner = world.outcome?.winner ?? null
  record.course.push(scoreOf().slice(0, sides))
  record.speed = round(moved / Math.max(1, movedSteps)); record.fast = round(fast / Math.max(1, movedSteps), 3)
  record.tally = world.tally.map((t, i) => ({ kills: t.kills, deaths: t.deaths, damage: Math.round(t.damage), points: world.rules.points[i] }))
  for (const [, bot] of crew.bots) wayNames.forEach((name, w) => { record.ways[name][0] += bot.tried[w]; record.ways[name][1] += bot.failed[w] })
  record.cost = round(record.cost / world.tick, 4); record.worst = round(record.worst, 2)
  record.carried = record.carried.map(v => round(v / Math.max(1, record.alive), 3)); record.held = record.held.map(v => round(v / Math.max(1, record.alive), 3))
  record.alive = round(record.alive, 1); record.quiet = round(record.quiet, 1); record.looked = round(record.looked, 1); record.faced = round(record.faced, 1)
  return record
}
