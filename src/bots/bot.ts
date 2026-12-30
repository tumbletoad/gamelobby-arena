import type { Goal, ItemKind } from '../map/contract.ts'
import { ANGLE, clampPitch, wrapYaw } from '../sim/math.ts'
import { has } from '../sim/hands.ts'
import { eyeHeight } from '../sim/move.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import { TICK, move, ram, slide, tools, items as itemRules } from '../sim/tuning.ts'
import { Button, Tool, type Command, type Projectile, type Runner } from '../sim/types.ts'
import type { World } from '../sim/world.ts'
import { lob, meet, promise, wanted, type Shot } from './arms.ts'
import { Hand, turnTo } from './hand.ts'
import { STATIC, Way } from './nav.ts'
import { DOWN, Pilot, RUN_UP, createDrive, keysFor } from './pilot.ts'
import { Can, TASTES, type Field, type Routes } from './routes.ts'
import { Senses, type Contact, type Watch } from './senses.ts'
import type { Ability } from './skill.ts'

const DEG = Math.PI / 180
const steps = (seconds: number) => Math.round(seconds * TICK)
const flatOf = (x: number, z: number) => Math.sqrt(x * x + z * z)
const yawTo = (x: number, z: number) => Math.atan2(-x, -z)
const probe = createTrace()

/** What a bot has decided to do. */
interface Plan {
  kind: 'goal' | 'item' | 'fight' | 'retreat' | 'roam'
  x: number; y: number; z: number
  node: number
  radius: number
  act: Goal['act'] | 'none'
  /** Item, target or opponent. */
  index: number
  worth: number
  since: number
}

/** Fixed habits for measurements: one tool, one distance, no Ram and no charges. */
export interface Orders { tool: number; range: number; /** Moves and does not shoot. */ harmless: boolean }

interface ItemMemory { /** Known to be away until about this step. */ back: number; /** Last look at it. */ seen: number }

/** What bots of one team tell each other, and what all share about the map. */
export interface Crew {
  bots: Bot[]
  watch: Watch
  routes: Routes | null
  /** Nodes from which each target can be rammed. */
  grips: number[][]
}

export class Bot {
  readonly r: Runner
  readonly hand: Hand
  readonly senses: Senses
  readonly skill: Ability
  plan: Plan
  orders: Orders | null = null
  private readonly world: World
  private readonly crew: Crew
  private readonly random: () => number
  private readonly cmd: Command
  private seq = 0
  private lived = false

  // Taste, so that bots of one skill are not the same.
  private readonly nerve: number
  private readonly bouncy: number
  private taste: number

  // On the way.
  private field: Field | null = null
  private readonly pilot = new Pilot()
  private readonly drive = createDrive()
  private link = -1
  private readonly blocked = new Map<number, number>()
  private targetX = 0; private targetY = 0; private targetZ = 0
  private aheadX = 0; private aheadY = 0; private aheadZ = 0
  /** Special link that begins at the target, or -1. */
  private coming = -1
  private straight = 0
  private routed = -1000
  private wishX = 0; private wishZ = 0
  private buttons = 0
  private side = 1
  private stuckX = 0; private stuckZ = 0; private stuckAt = 0; private stuckCount = 0
  private escapeUntil = 0; private escapeRam = false
  private spotX = 0; private spotY = 0; private spotZ = 0; private spotAt = 0
  /** Least seconds left on the way to the plan, and when that last improved. */
  private nearest = Infinity; private nearestAt = 0; private nearestFor = -1
  /** Goals that could not be reached lately, by node. */
  private readonly given = new Map<number, number>()
  private slideUntil = 0
  /** A walk that a moving part shuts right now, and since when. */
  private gate = -1; private gateAt = 0
  /** The link for which the view goes down, or -1. */
  private lower = -1
  /** Steering for a landing until then, and for which. */
  private driftUntil = 0; private floated = -1
  /** A run-up: for which link, still going back, to where, and until when. */
  private runLink = -1; private runBack = false; private runX = 0; private runZ = 0; private runUntil = 0

  // In a fight.
  private foe: Contact | null = null
  private weave = 1
  private weaveUntil = 0
  private pause = false
  private tool = 0
  private toolAt = 0
  private fireUntil = 0
  private lastYaw = 0; private lastPitch = 0; private lastFoe = -1; private lastTool = -1
  private rateYaw = 0; private ratePitch = 0
  private disc = false
  /** Last seen direction of the opponent, and when it turned around. */
  private foeDirX = 0; private foeDirZ = 0; private foeTurned = -1000
  private settled = 0; private waited = 0
  private headUntil = 0; private head = false
  private dodgeUntil = 0; private dodgeX = 0; private dodgeZ = 0; private dodgeJump = false
  private readonly judged = new Map<number, 'ignore' | 'dodge' | 'return'>()
  private returning: Projectile | null = null
  private throwUntil = 0; private throwYaw = 0; private throwPitch = 0; private throwRest = 0

  // Looking around.
  private gazeYaw = 0; private gazePitch = 0; private gazeUntil = 0

  /** Links tried and failed, per way. For the instruments. */
  readonly tried = [0, 0, 0, 0, 0, 0, 0]
  readonly failed = [0, 0, 0, 0, 0, 0, 0]

  private readonly memory: ItemMemory[]
  private readonly shot: Shot = { x: 0, y: 0, z: 0, time: 0 }

  constructor(world: World, slot: number, skill: Ability, random: () => number, crew: Crew) {
    this.world = world
    this.r = world.runners[slot]
    this.skill = skill
    this.random = random
    this.crew = crew
    this.hand = new Hand(skill, random)
    this.senses = new Senses(crew.watch, this.r, skill, random)
    this.memory = world.items.map(() => ({ back: 0, seen: 0 }))
    this.nerve = 0.8 + random() * 0.4
    this.bouncy = 0.5 + random()
    this.taste = Math.floor(random() * TASTES)
    this.plan = { kind: 'roam', x: 0, y: 0, z: 0, node: -1, radius: 1, act: 'none', index: -1, worth: 0, since: 0 }
    this.cmd = { seq: 0, yaw: 0, pitch: 0, forward: 0, right: 0, buttons: 0, tool: -1, view: 0 }
  }

  command(): Command {
    const { r, world, cmd, hand } = this
    cmd.seq = this.seq++
    cmd.view = world.tick
    cmd.tool = -1
    cmd.forward = cmd.right = cmd.buttons = 0
    if (!r.alive) {
      this.lived = false
      return cmd
    }
    if (!this.lived) this.born()
    this.senses.step(hand.yaw, hand.pitch)
    this.recall()
    const turn = (world.tick + r.slot * 5) % 24
    if (turn === 0 || this.plan.node < 0) this.decide()
    if (turn % 12 === 6) this.chooseFoe()
    this.buttons = 0
    if (world.live) {
      this.watchProjectiles()
      this.moveOn()
    } else { this.wishX = this.wishZ = 0 }
    this.lookAndUse()
    this.keys()
    cmd.yaw = wrapYaw(hand.yaw / ANGLE)
    cmd.pitch = clampPitch(hand.pitch / ANGLE)
    return cmd
  }

  private born() {
    const { r } = this
    this.lived = true
    this.hand.set(r.yaw * ANGLE, 0)
    this.senses.forget()
    this.plan.node = -1; this.plan.worth = 0
    this.link = -1; this.coming = -1
    this.foe = null; this.lastFoe = -1
    this.tool = 0
    this.taste = Math.floor(this.random() * TASTES)
    this.stuckAt = this.spotAt = this.world.tick; this.stuckX = r.x; this.stuckZ = r.z
    this.nearestFor = -1; this.given.clear(); this.blocked.clear()
    this.gazeUntil = 0; this.dodgeUntil = 0; this.escapeUntil = 0; this.returning = null; this.throwUntil = 0
    this.targetX = r.x; this.targetY = r.y; this.targetZ = r.z
  }

  // What is known about items.

  private recall() {
    const { world, r, skill } = this, now = world.tick
    for (const e of world.events) {
      if (e.type !== 'pickup') continue
      const item = world.items[e.item]
      const far = Math.sqrt((item.x - r.x) ** 2 + (item.y - r.y) ** 2 + (item.z - r.z) ** 2)
      if (e.slot === r.slot || far < 18) {
        const slack = e.slot === r.slot ? 1 : 1.6
        const error = (1 - skill.timing) * 9 * slack * (this.random() - 0.35)
        this.memory[e.item].back = now + itemRules[item.kind].wait + steps(error)
      }
    }
    // Look at one item per step.
    const i = now % Math.max(1, world.items.length), item = world.items[i]
    if (!item) return
    const dx = item.x - r.x, dy = item.y + 0.6 - r.y - 1.6, dz = item.z - r.z, far = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (far > 32 || Math.abs(turnTo(this.hand.yaw, yawTo(dx, dz))) > 0.85) return
    if (!world.space.sees(r.x, r.y + 1.6, r.z, item.x, item.y + 0.6, item.z)) return
    const m = this.memory[i]
    m.seen = now
    if (item.wait === 0) m.back = 0
    // The pad shows that it is away, and good players read how long.
    else if (m.back < now) m.back = now + (skill.timing > 0.6 ? item.wait : Math.round(itemRules[item.kind].wait * 0.5))
  }

  private worthOf(kind: ItemKind): number {
    const { r } = this
    switch (kind) {
      case 'health': return Math.min(25, 100 - r.health) / 25 * (r.health < 55 ? 0.9 : 0.45)
      case 'health-large': return Math.min(50, 100 - r.health) / 50 * (r.health < 60 ? 1.15 : 0.7)
      case 'plate': return r.shield >= 145 ? 0 : 0.55 + Math.min(50, 150 - r.shield) / 50 * 0.45
      case 'charges': return Math.max(0, tools.charge.most - r.charges) / 4 * 0.5
      default: {
        const tool = Tool[kind], full = tools[kind].ammo
        // With nothing but the Riveter, the first thing anybody does is to look for something better.
        const poor = !(has(r, Tool.breaker) || has(r, Tool.arc) || has(r, Tool.piledriver) || has(r, Tool.plumbline))
        const value = (kind === 'piledriver' ? 1.15 : kind === 'arc' ? 0.95 : 0.88) * (poor ? 1.35 : 0.8)
        if (!has(r, tool)) return value
        return value * 0.75 * Math.max(0, 1 - r.ammo[tool] / full - 0.15)
      }
    }
  }

  // Decisions.

  private vigour(): number { return this.r.health + this.r.shield }

  private chooseFoe() {
    const { senses, r, world } = this, now = world.tick
    let best: Contact | null = null, most = 0
    for (const c of senses.contacts) {
      const age = (now - c.tick) / TICK
      if (age > 6) continue
      const far = Math.sqrt((c.x - r.x) ** 2 + (c.y - r.y) ** 2 + (c.z - r.z) ** 2)
      let score = 1.4 / (1 + far / 14)
      if (c.visible && c.noticed) score *= 2.4
      else score *= Math.max(0.1, 1 - age / 6) * (c.blur > 3 ? 0.6 : 1)
      if (now - c.hurtAt < 2 * TICK) score *= 1.35
      if (now - c.brokeAt < 4 * TICK) score *= 1.5
      if (c === this.foe) score *= 1.3
      if (score > most) { most = score; best = c }
    }
    if (best !== this.foe) { this.foe = best; this.pause = false }
    // Friends hear about whom one fights.
    if (best && best.visible && best.noticed && this.skill.timing > 0.3) {
      for (const mate of this.crew.bots) if (mate !== this && mate.r.team === r.team && r.team !== -1 && mate.r.alive) mate.senses.told(best, now)
    }
  }

  private seconds(node: number, field: Field | null, x: number, z: number): number {
    const { r } = this, straight = flatOf(x - r.x, z - r.z) / move.run
    if (!field || node < 0) return straight * 1.35 + 0.5
    const d = field.dist[node]
    return d === Infinity ? Infinity : Math.max(straight, d)
  }

  private decide() {
    const { r, world, crew, senses, skill } = this, { routes } = crew, now = world.tick
    if (!routes) { this.wander(); return }
    const { nav } = routes
    const here = nav.nodeAt(r.x, r.y, r.z, world.space, r.ride)
    const best: Plan = { kind: 'roam', x: 0, y: 0, z: 0, node: -1, radius: 1.2, act: 'none', index: -1, worth: -1, since: now }
    const offer = (kind: Plan['kind'], node: number, x: number, y: number, z: number, worth: number, radius: number, act: Plan['act'], index: number) => {
      if (node < 0 || worth <= 0 || (this.given.get(node) ?? 0) > now) return
      const same = this.plan.kind === kind && this.plan.index === index && (kind !== 'roam' || this.plan.node === node)
      if (same) worth *= 1.3
      if (worth > best.worth) Object.assign(best, { kind, node, x, y, z, worth, radius, act, index })
    }
    const foe = this.foe, vigour = this.vigour()
    const age = foe ? (now - foe.tick) / TICK : Infinity
    const theirs = foe ? senses.left(foe) : 200
    const foeFar = foe ? Math.sqrt((foe.x - r.x) ** 2 + (foe.y - r.y) ** 2 + (foe.z - r.z) ** 2) : Infinity

    // Items.
    world.items.forEach((item, i) => {
      const value = this.worthOf(item.kind)
      if (value <= 0.03) return
      const node = nav.nodeAt(item.x, item.y + 0.1, item.z)
      if (node < 0) return
      const time = this.seconds(here, routes.to(node, this.can(false), 0), item.x, item.z)
      if (time > 14) return
      const m = this.memory[i]
      const wait = m.back > now ? (m.back - now) / TICK - time : 0
      if (wait > 3 * skill.timing) return
      // Not seen for a while: somebody may have taken it.
      const sure = m.back > now ? 1 : Math.max(0.55, 1 - (now - m.seen) / TICK / 90)
      let worth = value * sure / (1 + (time + Math.max(0, wait) * 1.5) / 4.5) * 1.5
      if (foe && foe.visible && item.kind.startsWith('health')) worth *= 1.2
      // One friend is enough.
      for (const mate of crew.bots) if (mate !== this && mate.r.team === r.team && r.team !== -1 && mate.plan.kind === 'item' && mate.plan.index === i) worth *= 0.3
      offer('item', node, item.x, item.y, item.z, worth, 0.5, 'reach', i)
    })

    // What the map is about.
    const goals = world.goals(r)
    let top = 0.001
    for (const g of goals) top = Math.max(top, g.value)
    goals.forEach(g => {
      let node = -1, index = -1, x = g.x, y = g.y, z = g.z
      if (g.act === 'ram') {
        index = this.targetNear(g)
        node = this.gripFor(index)
        if (node < 0) return
        x = nav.x[node]; y = nav.y[node]; z = nav.z[node]
      } else node = nav.nodeAt(g.x, g.y + 0.2, g.z)
      if (node < 0) return
      const time = this.seconds(here, routes.to(node, this.can(g.act === 'ram'), 0), x, z)
      if (time === Infinity) return
      let worth = g.value / top * 1.35 / (1 + time / 9)
      for (const mate of crew.bots) if (mate !== this && mate.r.alive && mate.r.team === r.team && r.team !== -1 && mate.plan.kind === 'goal' &&
        flatOf(mate.plan.x - x, mate.plan.z - z) < 4) worth *= 0.6
      // Weak runners leave the objective to others for a moment.
      if (vigour < 80) worth *= 0.55 + 0.45 * (1 - skill.prudence)
      offer('goal', node, x, y, z, worth, g.act === 'ram' ? 0.6 : g.radius, g.act, g.act === 'ram' ? index : Math.round(g.x * 7 + g.z * 131))
    })

    // Fight or go away.
    if (foe && age < 6) {
      const edge = (vigour - theirs) / 100
      const close = 1 / (1 + foeFar / 22)
      let worth = (0.75 + edge * 0.4 * skill.prudence) * this.nerve * (0.5 + close)
      if (!foe.visible) worth *= Math.max(0, 1 - age / 6) * (foe.blur > 3 ? 0.5 : 0.85)
      if (now - foe.brokeAt < 4 * TICK) worth *= 1.35
      const node = nav.nodeAt(foe.x, foe.y + 0.2, foe.z)
      offer('fight', node, foe.x, foe.y, foe.z, Math.max(0.12, worth), 2, 'reach', foe.slot)
      const danger = (foe.visible || age < 2.5) && vigour < 95 && theirs > vigour - 15
      if (danger && this.random() < skill.prudence) {
        const away = this.shelter(here, foe)
        if (away >= 0) offer('retreat', away, nav.x[away], nav.y[away], nav.z[away], 1.0 + (95 - vigour) / 60, 0.8, 'reach', 0)
      }
    }
    if (this.plan.kind === 'retreat' && this.plan.node >= 0 && r.shield < 70 && now - this.plan.since < 6 * TICK && age < 5) {
      offer('retreat', this.plan.node, this.plan.x, this.plan.y, this.plan.z, 0.9, 0.8, 'reach', 0)
    }

    // Otherwise walk somewhere that matters.
    if (best.node < 0 || best.worth < 0.12) {
      if (this.plan.kind === 'roam' && this.plan.node >= 0 && !this.near(this.plan, 2) && now - this.plan.since < 12 * TICK) return
      const items = world.items, any = items.length ? items[Math.floor(this.random() * items.length)] : world.map.level.spawns.map(s => ({ x: s.at[0], y: s.at[1], z: s.at[2] }))[0]
      const node = nav.nodeAt(any.x, any.y + 0.2, any.z)
      if (node >= 0) Object.assign(best, { kind: 'roam', node, x: any.x, y: any.y, z: any.z, worth: 0.1, radius: 2, act: 'reach', index: -1 })
    }
    if (best.node < 0) return
    const { plan } = this
    const same = plan.kind === best.kind && plan.index === best.index && plan.node === best.node
    if (!same) {
      this.field = null
      this.routed = -1000
      if (this.link >= 0 && !this.pilot.committed) this.link = -1
    } else best.since = plan.since
    this.plan = best
  }

  private near(p: { x: number; y: number; z: number }, radius: number): boolean {
    const { r } = this
    return Math.abs(p.y - r.y) < 1.6 && flatOf(p.x - r.x, p.z - r.z) < radius
  }

  private can(savesRam: boolean): number {
    const { r, skill } = this
    let can = skill.nimble ? Can.hard : 0
    if (skill.nimble && !savesRam && r.ramWait < 60) can |= Can.ram
    return can
  }

  private targetNear(g: Goal): number {
    let best = -1, least = Infinity
    this.world.rules.targets.forEach((t, i) => {
      const d = flatOf(t.x - g.x, t.z - g.z) + Math.abs(t.y - g.y) * 0.5
      if (d < least) { least = d; best = i }
    })
    return best
  }

  private gripFor(target: number): number {
    const { crew, r } = this, nav = crew.routes!.nav
    if (target < 0) return -1
    let best = -1, least = Infinity
    for (const n of crew.grips[target] ?? []) {
      const d = flatOf(nav.x[n] - r.x, nav.z[n] - r.z) + Math.abs(nav.y[n] - r.y) * 2 - (n === this.plan.node ? 3 : 0)
      if (d < least) { least = d; best = n }
    }
    return best
  }

  /** A place near by that the opponent does not see, better further from it than from here. */
  private shelter(here: number, foe: Contact): number {
    const { crew, r, world } = this, routes = crew.routes!, { nav } = routes
    if (here < 0) return -1
    const seen = new Set([here]), ring = [here]
    let best = -1, most = -Infinity, looks = 0
    for (let i = 0; i < ring.length && i < 60 && looks < 14; i++) {
      const n = ring[i]
      for (let k = nav.first[n]; k < nav.first[n + 1]; k++) {
        const to = nav.to[k]
        if (seen.has(to) || !routes.holds(k) || nav.way[k] > Way.jump) continue
        seen.add(to); ring.push(to)
        const mine = flatOf(nav.x[to] - r.x, nav.z[to] - r.z), theirs = flatOf(nav.x[to] - foe.x, nav.z[to] - foe.z)
        if (mine < 2 || mine > 16) continue
        const score = theirs - mine * 1.3 + (this.random() * 3)
        if (score <= most) continue
        looks++
        if (world.space.sees(foe.x, foe.y + 1.6, foe.z, nav.x[to], nav.y[to] + 1.2, nav.z[to])) continue
        most = score; best = to
      }
    }
    return best
  }

  /** Without navigation data a bot only strolls and fights. */
  private wander() {
    const { r, world } = this
    const a = this.random() * Math.PI * 2
    Object.assign(this.plan, { kind: 'roam', node: -1, since: world.tick })
    const t = world.space.sweep(probe, r.x, r.y + 1, r.z, r.x + Math.cos(a) * 9, r.y + 1, r.z + Math.sin(a) * 9, 0.4, 0.5, 0.4, Blocks.runners)
    if (t.t > 0.35 && (this.near({ x: this.targetX, y: r.y, z: this.targetZ }, 1.5) || this.stuckCount > 0 || this.random() < 0.06)) {
      this.targetX = r.x + Math.cos(a) * 9 * t.t * 0.8; this.targetZ = r.z + Math.sin(a) * 9 * t.t * 0.8; this.targetY = r.y
      this.stuckCount = 0
    }
    this.aheadX = this.targetX; this.aheadY = this.targetY; this.aheadZ = this.targetZ
  }

  // Movement.

  private moveOn() {
    const { r, world, crew } = this, now = world.tick
    this.unstick(now)
    if (this.link >= 0 && this.flyLink()) return
    if (crew.routes && (now - this.routed >= 8 || this.near({ x: this.targetX, y: this.targetY, z: this.targetZ }, 0.8)) && (r.grounded || r.water >= 1)) this.route(now)
    if (this.link >= 0 && this.flyLink()) return
    this.drift(now)

    if (now < this.dodgeUntil) {
      this.wishX = this.dodgeX; this.wishZ = this.dodgeZ
      if (this.dodgeJump && r.grounded) { this.buttons |= Button.jump; this.dodgeJump = false }
      this.careful()
      return
    }
    if (now < this.escapeUntil) {
      if (r.grounded || r.water >= 2) this.buttons |= Button.jump
      // Off the floor, which clears most of what one can be caught in.
      if (this.escapeRam && !r.grounded && this.hand.pitch < -1) { this.buttons |= Button.ram; this.escapeRam = false }
      return
    }

    const { foe, plan } = this
    const engaged = foe !== null && foe.visible && foe.noticed
    const holding = plan.act === 'hold' && this.near(plan, plan.radius)
    if (engaged && (plan.kind === 'fight' || holding || plan.kind === 'roam')) { this.fightSteps(foe!, holding); this.careful(); return }
    if (holding) { this.guard(); this.careful(); return }
    if (plan.kind === 'retreat' && this.near(plan, 1)) { this.wishX = this.wishZ = 0; return }

    const dx = this.targetX - r.x, dz = this.targetZ - r.z, far = flatOf(dx, dz)
    if (far < 0.3) { this.wishX = this.wishZ = 0; return }
    this.wishX = dx / far; this.wishZ = dz / far
    if (r.water >= 2) { this.buttons |= Button.jump; return }
    this.climb(far)
    // Under fire on the way, do not walk in a line.
    if (engaged && r.grounded && foe!.hurtAt > now - TICK) {
      this.sway(now)
      const s = this.weave * 0.55, x = this.wishX - this.wishZ * s, z = this.wishZ + this.wishX * s, k = flatOf(x, z)
      this.wishX = x / k; this.wishZ = z / k
      this.careful()
      return
    }
    this.hurry(far, engaged)
  }

  /** Runs the current link. Returns false when it is over. */
  private flyLink(): boolean {
    const { r, world, pilot, drive, crew } = this, nav = crew.routes!.nav, link = this.link
    const a = nav.from[link], b = nav.to[link], { leg } = pilot
    if (nav.base[a] !== STATIC) { leg.ax = nav.x[a]; leg.ay = nav.y[a]; leg.az = nav.z[a] }
    if (nav.base[b] !== STATIC) { leg.bx = nav.x[b]; leg.by = nav.y[b]; leg.bz = nav.z[b] }
    let result = pilot.step(r, world.space, drive, this.hand.pitch)
    // Any landing counts that is clearly nearer to the goal than the start was.
    if (result < 1 && this.field && pilot.committed && pilot.ticks > 6 && r.grounded && nav.way[link] !== Way.walk) {
      const here = nav.nodeAt(r.x, r.y, r.z, world.space, r.ride)
      if (here >= 0 && here !== a && (here === b || this.field.dist[here] < this.field.dist[a] - 0.25)) result = 1
    }
    if (result !== 0) {
      if (result < 0) { this.blocked.set(link, world.tick + steps(15)); this.failed[nav.way[link]]++ }
      this.link = -1
      this.routed = -1000
      return false
    }
    this.wishX = drive.x; this.wishZ = drive.z
    this.buttons |= drive.buttons
    return true
  }

  private route(now: number) {
    const { r, world, crew, plan } = this, routes = crew.routes!, { nav } = routes
    this.routed = now
    this.lower = -1
    if (plan.node < 0) return
    this.coming = -1
    if (plan.kind === 'fight' && this.foe) this.follow(this.foe)
    if (this.open(r.x, r.y, r.z, plan.x, plan.y, plan.z)) {
      this.targetX = this.aheadX = plan.x; this.targetY = this.aheadY = plan.y; this.targetZ = this.aheadZ = plan.z
      this.straight = flatOf(plan.x - r.x, plan.z - r.z)
      return
    }
    const here = nav.nodeAt(r.x, r.y, r.z, world.space, r.ride)
    const field = routes.to(plan.node, this.can(plan.act === 'ram'), this.taste) ?? this.field ?? routes.to(plan.node, this.can(plan.act === 'ram'), 0)
    if (here < 0 || !field) return
    this.field = field
    // The best way in: from here straight to some node, then along the field.
    let start = -1, least = Infinity
    const consider = (n: number, sure: boolean) => {
      const d = field.dist[n]
      if (d === Infinity) return
      const cost = d + Math.sqrt((nav.x[n] - r.x) ** 2 + (nav.z[n] - r.z) ** 2) / move.run
      if (cost < least && (sure || this.open(r.x, r.y, r.z, nav.x[n], nav.y[n], nav.z[n]))) { least = cost; start = n }
    }
    consider(here, true)
    for (let k = nav.first[here]; k < nav.first[here + 1]; k++) if (nav.way[k] === Way.walk) consider(nav.to[k], false)
    if (start < 0) {
      // No way from here to there with what the machine allows now.
      this.given.set(plan.node, now + steps(8))
      this.lost(here)
      return
    }
    let n = start, x = r.x, y = r.y, z = r.z
    const still = nav.base[here] === STATIC && r.water < 2
    for (let hop = 0; hop < 10; hop++) {
      const link = this.nextLink(field, n, now)
      if (link < 0) break
      const to = nav.to[link]
      // Already there, although another place is nearer. Happens on parts that move and tilt.
      if (this.near({ x: nav.x[to], y: nav.y[to], z: nav.z[to] }, 0.75) && Math.abs(nav.y[to] - r.y) < 0.5) { n = to; continue }
      if (nav.way[link] !== Way.walk || nav.base[n] !== STATIC || nav.base[to] !== STATIC || !still) { this.coming = link; break }
      if (!this.open(x, y, z, nav.x[to], nav.y[to], nav.z[to])) {
        // Standing at this place but a little beside it. What is open from the middle is open enough.
        if (this.near({ x: nav.x[n], y: nav.y[n], z: nav.z[n] }, 0.6)) {
          if (this.open(nav.x[n], nav.y[n], nav.z[n], nav.x[to], nav.y[to], nav.z[to])) n = to
          else if (this.gate !== link) { this.gate = link; this.gateAt = now }
          else if (now - this.gateAt > steps(0.6)) { this.blocked.set(link, now + steps(5)); this.gate = -1 }
        }
        break
      }
      n = to
    }
    this.targetX = nav.x[n]; this.targetY = nav.y[n]; this.targetZ = nav.z[n]
    this.straight = flatOf(this.targetX - r.x, this.targetZ - r.z)
    // Look a little further along the way than one can walk straight.
    let m = n
    const on = this.coming >= 0 ? this.coming : this.nextLink(field, n, now)
    if (on >= 0) m = nav.to[on]
    this.aheadX = nav.x[m]; this.aheadY = nav.y[m]; this.aheadZ = nav.z[m]
    if (this.coming >= 0 && this.ready(this.coming, now)) this.board(this.coming)
  }

  /** The field's advice, unless that link failed a moment ago. */
  private nextLink(field: Field, n: number, now: number): number {
    const link = field.next[n]
    if (link < 0) return -1
    const until = this.blocked.get(link)
    if (until === undefined) return link
    if (until < now) { this.blocked.delete(link); return link }
    const routes = this.crew.routes!, { nav } = routes
    let best = -1, least = Infinity
    for (let k = nav.first[n]; k < nav.first[n + 1]; k++) {
      if ((this.blocked.get(k) ?? 0) > now || !routes.holds(k) || nav.way[k] > Way.jump) continue
      const cost = nav.time[k] + field.dist[nav.to[k]]
      if (cost < least) { least = cost; best = k }
    }
    return best
  }

  /** A straight walk that neither the fixed level nor a moving part stops. */
  private open(x: number, y: number, z: number, tx: number, ty: number, tz: number): boolean {
    const { space } = this.world
    if (!this.crew.routes!.nav.direct(x, y, z, tx, ty, tz)) return false
    if (!space.level.movers.length) return true
    // Parts that are far away will have moved on by then.
    const far = flatOf(tx - x, tz - z), k = Math.min(1, 9 / (far || 1))
    space.sweep(probe, x, y + 1.2, z, x + (tx - x) * k, y + (ty - y) * k + 1.2, z + (tz - z) * k, 0.4, 0.3, 0.4, Blocks.runners)
    return probe.t === 1 || probe.mover < 0
  }

  /** At the start of a link, and fast enough for it. Takes a run-up when there is no speed yet. */
  private ready(link: number, now: number): boolean {
    const { r } = this, nav = this.crew.routes!.nav, a = nav.from[link], b = nav.to[link], need = nav.need[link]
    const x = nav.x[a], y = nav.y[a], z = nav.z[a], way = nav.way[link]
    // For a push off the ground the view has to be down before the jump, or the speed is gone.
    const pushes = way === Way.ram || way === Way.slug
    // Afloat above the start. That jump begins on the ground.
    if (nav.base[a] === STATIC && r.y > y + 0.7) { this.blocked.set(link, now + steps(3)); return false }
    if (pushes && this.near({ x, y, z }, 3.4)) this.lower = link
    const low = !pushes || this.hand.pitch < DOWN + 0.3
    if (!need || nav.base[a] !== STATIC || r.water >= 2) {
      if (!this.near({ x, y, z }, 1.15)) return false
      if (low) return true
      if (this.runLink !== link) { this.runLink = link; this.runUntil = now + steps(1.5) }
      else if (now > this.runUntil) { this.blocked.set(link, now + steps(10)); this.runLink = -1 }
      return false
    }
    const p = way === Way.kick ? nav.point[link] : -1
    const dx = (p >= 0 ? nav.points[p] : nav.x[b]) - x, dz = (p >= 0 ? nav.points[p + 2] : nav.z[b]) - z, size = flatOf(dx, dz) || 1
    const ux = dx / size, uz = dz / size
    const there = this.near({ x, y, z }, 1.4)
    if (there && low && r.vx * ux + r.vz * uz > (need > 1 ? 8 : 5.6) && Math.abs(r.vx * uz - r.vz * ux) < 3) return true
    if (this.runLink !== link) {
      if (!there) return false
      this.runLink = link; this.runBack = false; this.runUntil = now + steps(2.6)
      for (const back of RUN_UP) {
        this.runX = x - ux * back; this.runZ = z - uz * back
        if (this.open(x, y, z, this.runX, y, this.runZ)) { this.runBack = true; break }
      }
      // No room for it. Try from here.
      if (!this.runBack) return true
    }
    if (now > this.runUntil) { this.blocked.set(link, now + steps(15)); this.runLink = -1; return false }
    if (this.runBack && flatOf(this.runX - r.x, this.runZ - r.z) < 0.6) this.runBack = false
    if (this.runBack) { this.targetX = this.runX; this.targetZ = this.runZ }
    else { this.targetX = x + ux * 0.4; this.targetZ = z + uz * 0.4 }
    return false
  }

  private board(link: number) {
    this.runLink = -1
    const nav = this.crew.routes!.nav, { leg } = this.pilot, a = nav.from[link], b = nav.to[link], p = nav.point[link]
    if (nav.way[link] === Way.ram && this.r.ramWait > 0) return
    this.link = link
    this.tried[nav.way[link]]++
    this.coming = -1
    Object.assign(leg, {
      way: nav.way[link], ax: nav.x[a], ay: nav.y[a], az: nav.z[a], bx: nav.x[b], by: nav.y[b], bz: nav.z[b], at: nav.at[link],
      px: p >= 0 ? nav.points[p] : 0, py: p >= 0 ? nav.points[p + 1] : 0, pz: p >= 0 ? nav.points[p + 2] : 0,
    })
    this.pilot.begin()
  }

  /** Thrown up or floating on a vent: steers for one landing until it is there. Changing one's mind means staying. */
  private drift(now: number) {
    const { r, plan } = this, routes = this.crew.routes
    if (!routes || r.grounded || r.water >= 2) { this.driftUntil = 0; this.floated = -1; return }
    if (r.airborne < steps(0.5) || r.vy < -3 || now < this.driftUntil) return
    const { nav } = routes, { space } = this.world
    const field = (plan.node >= 0 ? routes.to(plan.node, this.can(plan.act === 'ram'), this.taste) : null) ?? this.field
    const tried: number[] = []
    for (let go = 0; go < 12; go++) {
      let best = -1, least = Infinity
      for (let n = 0; n < nav.size; n++) {
        const far = flatOf(nav.x[n] - r.x, nav.z[n] - r.z), up = nav.y[n] - r.y
        if (far > 8 || far < 1.8 || up > 1.6 || up < -9 || n === this.floated || tried.includes(n)) continue
        const cost = far / 5 + (field && field.dist[n] < Infinity ? field.dist[n] : 30) + this.random() * 0.3
        if (cost < least) { least = cost; best = n }
      }
      if (best < 0) return
      tried.push(best)
      // Across at the height of the flight, then down.
      const x = nav.x[best], z = nav.z[best], y = Math.max(r.y, nav.y[best] + 0.15) + 0.95
      if (space.sweep(probe, r.x, y, r.z, x, y, z, 0.38, 0.85, 0.38, Blocks.runners).t < 1 || probe.inside) continue
      if (space.sweep(probe, x, y, z, x, nav.y[best] + 1, z, 0.38, 0.85, 0.38, Blocks.runners).t < 0.9) continue
      this.targetX = this.aheadX = x; this.targetY = this.aheadY = nav.y[best]; this.targetZ = this.aheadZ = z
      this.coming = -1
      this.floated = best
      this.driftUntil = now + steps(1.4)
      return
    }
  }

  private follow(foe: Contact) {
    const nav = this.crew.routes!.nav, { plan } = this
    if (flatOf(foe.x - plan.x, foe.z - plan.z) < 2.5 && Math.abs(foe.y - plan.y) < 1.5) return
    const node = nav.nodeAt(foe.x, foe.y + 0.2, foe.z)
    if (node < 0) return
    plan.x = foe.x; plan.y = foe.y; plan.z = foe.z; plan.node = node
  }

  /** Nowhere to go from here by the book. Head for the nearest place that has a way. */
  private lost(here: number) {
    const nav = this.crew.routes!.nav, { r } = this
    const k = nav.first[here] + Math.floor(this.random() * Math.max(1, nav.first[here + 1] - nav.first[here]))
    if (k < nav.first[here + 1]) { this.targetX = nav.x[nav.to[k]]; this.targetY = nav.y[nav.to[k]]; this.targetZ = nav.z[nav.to[k]] }
    else { this.targetX = r.x + (this.random() - 0.5) * 8; this.targetZ = r.z + (this.random() - 0.5) * 8 }
  }

  /**
   * Three watches. One sees a body that pushes and does not move. The other sees a runner that moves
   * and gets no nearer to where it goes, for example around a corner that it cannot take.
   */
  private unstick(now: number) {
    const { r, plan } = this
    if (this.escapeUntil > now) return
    // The plain one: a long stay in one place that is neither a post, a hiding place nor a fight.
    const excused = (plan.act === 'hold' && this.near(plan, plan.radius + 0.5)) || (plan.kind === 'retreat' && this.near(plan, 1.5)) || (this.foe !== null && this.foe.visible && this.foe.noticed)
    if (excused || Math.abs(r.y - this.spotY) > 2 || flatOf(r.x - this.spotX, r.z - this.spotZ) > 1.5) { this.spotX = r.x; this.spotY = r.y; this.spotZ = r.z; this.spotAt = now }
    else if (now - this.spotAt > 3 * TICK) {
      this.stuckCount += 2
      this.escape(now)
      this.spotAt = now
      if (plan.node >= 0) this.given.set(plan.node, now + steps(8))
      plan.node = -1; plan.worth = 0
      return
    }
    if (now - this.stuckAt >= 90) {
      const moved = flatOf(r.x - this.stuckX, r.z - this.stuckZ), wants = this.wishX !== 0 || this.wishZ !== 0
      this.stuckAt = now; this.stuckX = r.x; this.stuckZ = r.z
      if (wants && moved < 0.7 && !(this.foe?.visible && this.foe.noticed)) { if (++this.stuckCount >= 2) this.escape(now) }
      else this.stuckCount = 0
    }
    // Nearer to the goal than ever?
    const arrived = this.near(plan, Math.max(1.5, plan.radius))
    if (plan.node !== this.nearestFor || arrived || plan.kind === 'fight') { this.nearestFor = plan.node; this.nearest = Infinity; this.nearestAt = now; return }
    const here = this.crew.routes?.nav.nodeAt(r.x, r.y, r.z, this.world.space, r.ride) ?? -1
    const left = this.field && here >= 0 ? this.field.dist[here] : Infinity
    if (left < this.nearest - 0.15) { this.nearest = left; this.nearestAt = now }
    else if (now - this.nearestAt > 5 * TICK) {
      this.escape(now)
      // A second time without progress means that this goal has to wait.
      if (this.nearest !== Infinity || left === Infinity) this.given.set(plan.node, now + steps(12))
      this.nearestAt = now; this.nearest = Infinity
      plan.node = -1; plan.worth = 0
    }
  }

  /** Something is wrong here. Get away, and do not come back the same way soon. */
  private escape(now: number) {
    const { r, crew } = this, nav = crew.routes?.nav
    if (this.link >= 0) { this.blocked.set(this.link, now + steps(20)); this.link = -1 }
    if (nav) {
      const here = nav.nodeAt(r.x, r.y, r.z, this.world.space, r.ride)
      const next = here >= 0 && this.field ? this.field.next[here] : -1
      if (next >= 0) this.blocked.set(next, now + steps(20))
    }
    // Towards the most open side, not at random into the same corner.
    let best = -1
    for (let i = 0; i < 8; i++) {
      const a = (i + this.random()) / 8 * Math.PI * 2, x = Math.cos(a), z = Math.sin(a)
      const t = this.world.space.sweep(probe, r.x, r.y + 1.3, r.z, r.x + x * 3, r.y + 1.3, r.z + z * 3, 0.38, 0.45, 0.38, Blocks.runners)
      const score = (t.inside ? 0 : t.t) + this.random() * 0.3
      if (score > best) { best = score; this.wishX = x; this.wishZ = z }
    }
    this.escapeUntil = now + steps(0.45 + this.random() * 0.4)
    this.escapeRam = this.stuckCount >= 4 && r.ramWait === 0
    this.taste = Math.floor(this.random() * TASTES)
    this.routed = -1000
    this.runLink = -1
    this.stuckCounts++
  }
  /** Times the watch had to help. For the instruments. */
  stuckCounts = 0

  /** Goes low where one cannot stand. At speed that is a slide. */
  private duck() {
    const { r, crew } = this
    if (!crew.routes || !r.grounded || r.ride >= 0 || r.water >= 2 || (!this.wishX && !this.wishZ)) return
    const { nav } = crew.routes, look = 0.55 + flatOf(r.vx, r.vz) * 0.08
    const own = nav.near(r.x, r.y, r.z), next = nav.near(r.x + this.wishX * look, r.y, r.z + this.wishZ * look)
    if ((next >= 0 && nav.low[next]) || (own >= 0 && nav.low[own])) { this.buttons |= Button.slide; this.buttons &= ~Button.jump }
  }

  /** Changes a wish that would lead over an edge or into a wall. */
  private careful() {
    const { r, crew } = this
    if (!crew.routes || !r.grounded || r.ride >= 0 || r.water >= 2 || (!this.wishX && !this.wishZ)) return
    const nav = crew.routes.nav
    const speed = flatOf(r.vx, r.vz), look = 0.9 + speed * 0.09
    if (this.leads(nav, this.wishX, this.wishZ, look)) return
    for (const turn of [0.7, -0.7, 1.4, -1.4, 2.2, -2.2, 3.1]) {
      const c = Math.cos(turn), s = Math.sin(turn) * (this.weave || 1)
      const x = this.wishX * c - this.wishZ * s, z = this.wishX * s + this.wishZ * c
      if (!this.leads(nav, x, z, look)) continue
      if (Math.abs(turn) > 1) { this.weave = -this.weave; this.weaveUntil = this.world.tick + steps(0.35 + this.random() * 0.4) }
      this.wishX = x; this.wishZ = z
      return
    }
  }

  /** Pushes against a step that is too high to walk. A jump takes it. */
  private climb(far: number) {
    const { r } = this
    const up = this.targetY - r.y
    if (up < move.step || up > 1.9 || far > 3 || r.vx * this.wishX + r.vz * this.wishZ > 1.5) { this.pushing = 0; return }
    if (++this.pushing > 12 && r.grounded) { this.buttons |= Button.jump; this.pushing = 0 }
  }
  private pushing = 0

  private leads(nav: Routes['nav'], x: number, z: number, look: number): boolean {
    const { r } = this
    return nav.walk(r.x, r.y, r.z, r.x + x * look, r.z + z * look).whole
  }

  /** Picks up speed on open ground, the way good players travel. */
  private hurry(far: number, engaged: boolean) {
    const { r, skill, world } = this, now = world.tick
    if (this.coming >= 0 && far < 5 || this.straight < 7 || engaged || skill.strafe === 0 || far < 6) return
    const speed = flatOf(r.vx, r.vz)
    const along = (r.vx * this.wishX + r.vz * this.wishZ) / (speed || 1)
    if (speed < 7 || along < 0.85) return
    if (r.grounded) {
      // A slide first, for its push. Then hop.
      if (r.slideRest === 0 && speed < slide.pushLimit - 0.6 && now > this.slideUntil + 40 && this.random() < skill.strafe) this.slideUntil = now + 3
      if (now < this.slideUntil) { this.buttons |= Button.slide; return }
      if (this.random() < 0.02 + skill.strafe * 0.9 && this.bouncy > 0.55) { this.buttons |= Button.jump; this.side = -this.side }
      return
    }
    // In the air, wish a little aside of the motion. That adds speed.
    const angle = Math.acos(Math.min(1, (move.run - 0.1) / Math.max(speed, move.run))) * skill.strafe
    const drift = r.vx * this.wishZ - r.vz * this.wishX
    // Turn back when off the line.
    const side = Math.abs(drift) > speed * 0.1 ? Math.sign(drift) : this.side
    const c = Math.cos(angle * side), s = Math.sin(angle * side), vx = r.vx / speed, vz = r.vz / speed
    this.wishX = vx * c - vz * s; this.wishZ = vx * s + vz * c
    this.strafing = side
  }
  private strafing = 0

  private sway(now: number) {
    if (now < this.weaveUntil) return
    const { skill } = this
    this.weave = this.random() < 0.8 ? -this.weave || 1 : this.weave
    this.pause = this.random() < 0.08
    // Short and long legs, never a rhythm.
    this.weaveUntil = now + steps((0.16 + this.random() ** 2 * 1.5) / Math.max(0.6, skill.weave * 0.6))
  }

  private fightSteps(foe: Contact, holding: boolean) {
    const { r, plan, skill, world } = this, now = world.tick
    const dx = foe.x - r.x, dz = foe.z - r.z, far = flatOf(dx, dz) || 1
    const x = dx / far, z = dz / far
    this.sway(now)
    let want = wanted[r.tool]
    if (r.tool === Tool.riveter && senseWeak(this.senses, foe)) want = 6
    if (this.orders) want = this.orders.range
    let push = Math.max(-1, Math.min(1, (far - want) / (this.orders ? 2 : 5)))
    if (Math.abs(push) < 0.25) push = 0
    let sx = -z * this.weave, sz = x * this.weave
    if (this.pause) sx = sz = 0
    let wx = x * push + sx, wz = z * push + sz
    if (holding) {
      // Stay inside while fighting.
      const hx = plan.x - r.x, hz = plan.z - r.z, h = flatOf(hx, hz)
      if (h > plan.radius * 0.6) { wx = hx / h * 1.2 + sx * 0.7; wz = hz / h * 1.2 + sz * 0.7 }
    }
    const k = flatOf(wx, wz)
    if (k < 0.1) { this.wishX = this.wishZ = 0 } else { this.wishX = wx / k; this.wishZ = wz / k }
    // Now and then a jump, more when hurt.
    const hurt = now - foe.hurtAt < 60
    if (r.grounded && this.random() < (hurt ? 0.011 : 0.004) * this.bouncy * (0.4 + skill.weave / 2)) this.buttons |= Button.jump
    if (r.grounded && r.slideRest === 0 && hurt && flatOf(r.vx, r.vz) > 6.5 && this.random() < 0.006 * skill.tricks) this.slideUntil = now + steps(0.3)
    if (now < this.slideUntil) this.buttons |= Button.slide
  }

  /** Holds a place without standing still. */
  private guard() {
    const { r, plan, world } = this, now = world.tick
    if (now >= this.weaveUntil) {
      this.weaveUntil = now + steps(0.5 + this.random() * 1.6)
      const a = this.random() * Math.PI * 2, d = Math.sqrt(this.random()) * plan.radius * 0.7
      this.targetX = plan.x + Math.cos(a) * d; this.targetZ = plan.z + Math.sin(a) * d
    }
    const dx = this.targetX - r.x, dz = this.targetZ - r.z, far = flatOf(dx, dz)
    if (far < 0.4) { this.wishX = this.wishZ = 0; return }
    this.wishX = dx / far; this.wishZ = dz / far
  }

  // Things that fly at us.

  private watchProjectiles() {
    const { world, r, skill, hand } = this, now = world.tick
    if (this.judged.size > 60) this.judged.clear()
    this.returning = null
    for (const p of world.projectiles) {
      if (p.kind === 'fragment' || p.kind === 'rivet' || p.owner === r.slot || !world.enemies(r, world.runners[p.owner])) continue
      const dx = p.x - r.x, dy = p.y - r.y - 1, dz = p.z - r.z, far = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (far > 26 || p.age < skill.reaction * 0.7 * TICK) continue
      if (far > 7 && Math.abs(turnTo(hand.yaw, yawTo(dx, dz))) > 0.9) continue
      let what = this.judged.get(p.id)
      if (!what) {
        const roll = this.random()
        what = p.kind !== 'charge' && r.ramWait === 0 && !this.orders && roll < skill.tricks * 0.5 ? 'return' : roll < skill.dodge ? 'dodge' : 'ignore'
        this.judged.set(p.id, what)
      }
      if (what === 'ignore') continue
      const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz) || 1
      const closing = -(dx * p.vx + dy * p.vy + dz * p.vz) / speed
      if (p.kind !== 'charge' && closing < 0) continue
      // Where it passes.
      const t = p.kind === 'charge' ? 0 : closing / speed
      const mx = dx + p.vx * t - r.vx * t, mz = dz + p.vz * t - r.vz * t, miss = flatOf(mx, mz)
      if (t > 1 || miss > 3.6) continue
      if (what === 'return') {
        if (miss < 1.6) { this.returning = p; if (far < ram.grip + 0.2 + speed * 0.035 * this.random() && hand.off(yawTo(dx, dz), Math.atan2(p.y - r.y - 1.6, flatOf(dx, dz))) < 0.75) this.buttons |= Button.ram }
        continue
      }
      if (now < this.dodgeUntil) continue
      let ax = -mx, az = -mz
      if (miss < 0.6) { const s = this.random() < 0.5 ? 1 : -1; ax = -p.vz * s; az = p.vx * s }
      const k = flatOf(ax, az) || 1
      this.dodgeX = ax / k; this.dodgeZ = az / k
      this.dodgeUntil = now + steps(0.3 + this.random() * 0.2)
      this.dodgeJump = this.random() < 0.5
      this.judged.set(p.id, 'ignore')
    }
  }

  // View and tools.

  private lookAndUse() {
    const { r, world, hand, drive, crew, plan, skill } = this, now = world.tick
    const ey = r.y + eyeHeight(r)
    const flying = this.link >= 0
    if (flying && !Number.isNaN(drive.pitch)) {
      // A practised move, quicker than a turn towards something new.
      const yaw = Number.isNaN(drive.yaw) ? drive.x || drive.z ? yawTo(drive.x, drive.z) : hand.yaw : drive.yaw
      hand.aim(yaw, drive.pitch, 0, 0, 5 * DEG, 0.55)
      if (this.pilot.leg.way === Way.slug) this.cmd.tool = Tool.piledriver
      this.lastFoe = -1
      return
    }
    if (this.lower >= 0 && !flying && !(this.foe && this.foe.visible && this.foe.noticed)) {
      const nav = crew.routes!.nav, b = nav.to[this.lower]
      hand.aim(yawTo(nav.x[b] - r.x, nav.z[b] - r.z), DOWN, 0, 0, 5 * DEG, 0.6)
      this.lastFoe = -1
      return
    }
    if (now < this.escapeUntil && this.escapeRam) { hand.aim(hand.yaw, -80 * DEG, 0, 0, 8 * DEG, 0.6); this.lastFoe = -1; return }
    // Machines come first when one is within reach.
    if (plan.act === 'ram' && plan.index >= 0 && world.live) {
      const t = world.rules.targets[plan.index]
      if (t) {
        const dx = t.x - r.x, dy = t.y - ey, dz = t.z - r.z, far = Math.sqrt(dx * dx + dy * dy + dz * dz)
        if (far < ram.grip + t.radius - 0.05 && r.ramWait < 20) {
          const yaw = yawTo(dx, dz), pitch = Math.atan2(dy, flatOf(dx, dz))
          hand.aim(yaw, pitch, 0, 0, 14 * DEG, 0.8)
          if (hand.off(yaw, pitch) < 0.6 && r.ramWait === 0) this.buttons |= Button.ram
          this.lastFoe = -1
          return
        }
      }
    }
    if (this.returning && !flying) {
      const p = this.returning
      hand.aim(yawTo(p.x - r.x, p.z - r.z), Math.atan2(p.y - ey, flatOf(p.x - r.x, p.z - r.z)), 0, 0, 6 * DEG, 0.7)
      return
    }
    const { foe } = this
    if (flying && !Number.isNaN(drive.turn)) { hand.aim(drive.turn, -0.05, 0, 0, 6 * DEG, 0.6); this.lastFoe = -1; return }
    if (foe && foe.visible && foe.noticed && !(flying && drive.face && this.pilot.phase > 0)) { this.engage(foe, ey, now); return }
    this.lastFoe = -1
    if (now < this.throwUntil) { this.throwCharge(); return }
    if (foe && this.wantsThrow(foe, now, ey)) return
    if (r.tool !== this.tool && now - this.toolAt > 60) this.cmd.tool = this.tool

    if (flying && drive.face && (drive.x || drive.z)) {
      const brake = this.pilot.phase > 0 && !r.grounded && drive.x * (this.pilot.leg.bx - r.x) + drive.z * (this.pilot.leg.bz - r.z) < 0
      hand.aim(brake ? yawTo(-drive.x, -drive.z) : yawTo(drive.x, drive.z), this.pilot.leg.by > r.y + 1 ? 0.12 : -0.08, 0, 0, 4 * DEG, 0.75)
      return
    }
    // Somebody was here a moment ago, or was heard: look there.
    if (foe && now - foe.tick < steps(2.2) && foe.tick > -Infinity) {
      const dx = foe.x - r.x, dz = foe.z - r.z
      const close = flatOf(dx, dz) < 26
      if (close && (plan.kind === 'fight' || plan.kind === 'retreat' || Math.abs(turnTo(yawTo(this.wishX, this.wishZ), yawTo(dx, dz))) < 1.9)) {
        hand.aim(yawTo(dx, dz), Math.atan2(foe.y + 1.2 - ey, Math.max(2, flatOf(dx, dz))), 0, 0, 6 * DEG, 1.1)
        return
      }
    }
    const moving = flatOf(r.vx, r.vz) > 3 && (this.wishX !== 0 || this.wishZ !== 0)
    if (moving && plan.act !== 'none' && !(plan.act === 'hold' && this.near(plan, plan.radius))) {
      if (this.strafing && !r.grounded && skill.strafe > 0) {
        // Both hands work together: the view stands aside of the wish by half a right angle.
        hand.aim(yawTo(this.wishX, this.wishZ) - this.strafing * Math.PI / 4 * -1, -0.04, 0, 0, 5 * DEG, 0.8)
        this.strafing = 0
        return
      }
      this.strafing = 0
      if (now >= this.gazeUntil) {
        this.gazeUntil = now + steps(0.2 + this.random() * 0.25)
        const nav = crew.routes?.nav
        let dx = this.aheadX - r.x, dz = this.aheadZ - r.z, dy = this.aheadY + 1.5 - ey
        if (flatOf(dx, dz) < 2.5 && nav) { dx = this.targetX - r.x; dz = this.targetZ - r.z; dy = this.targetY + 1.5 - ey }
        if (flatOf(dx, dz) > 0.8) {
          this.gazeYaw = yawTo(dx, dz) + (this.random() - 0.5) * 0.12
          this.gazePitch = Math.max(-0.5, Math.min(0.6, Math.atan2(dy, Math.max(3, flatOf(dx, dz))))) + (this.random() - 0.5) * 0.05
        }
      }
      hand.aim(this.gazeYaw, this.gazePitch, 0, 0, 7 * DEG, 1.35)
      return
    }
    // Standing or holding: watch the openings. Whatever stirs in view stops a look around, then draws the eye.
    const stir = this.senses.contacts.find(c => c.visible && c.notice > 0.3)
    if (stir) {
      const o = world.runners[stir.slot], drawn = stir.notice > 0.55
      this.gazeYaw = drawn ? yawTo(o.x - r.x, o.z - r.z) : hand.yaw
      this.gazePitch = drawn ? Math.atan2(o.y + 1 - ey, flatOf(o.x - r.x, o.z - r.z)) : hand.pitch
      this.gazeUntil = now + steps(0.3)
    } else if (now >= this.gazeUntil) {
      this.gazeUntil = now + steps(0.7 + this.random() * 1.1)
      this.scan(ey)
    }
    hand.aim(this.gazeYaw, this.gazePitch, 0, 0, 8 * DEG, 1.7)
  }

  /** Chooses a direction with a long view. */
  private scan(ey: number) {
    const { r, world } = this
    let best = -1
    for (let i = 0; i < 5; i++) {
      const yaw = i === 0 ? this.gazeYaw + Math.PI * (0.5 + this.random()) : this.random() * Math.PI * 2
      const t = world.space.ray(probe, r.x, ey, r.z, r.x - Math.sin(yaw) * 30, ey, r.z - Math.cos(yaw) * 30, Blocks.sight)
      const turn = Math.abs(turnTo(this.hand.yaw, yaw))
      const score = t.t * 30 - Math.max(0, turn - 1.8) * 6 + this.random() * 6
      if (score > best) { best = score; this.gazeYaw = yaw; this.gazePitch = (this.random() - 0.5) * 0.15 }
    }
  }

  private engage(foe: Contact, ey: number, now: number) {
    const { r, hand, skill, world, senses } = this
    const lagged = Math.min(skill.lag * TICK, now - foe.since) / TICK * skill.foresee
    // Where it should be now, given what was seen a moment ago.
    const x = foe.x + foe.vx * lagged, z = foe.z + foe.vz * lagged
    const y = foe.y + (foe.grounded ? 0 : foe.vy * lagged)
    const flat = flatOf(x - r.x, z - r.z), far = Math.sqrt(flat * flat + (y - r.y) ** 2)
    this.chooseTool(foe, far, now)
    const tool = r.tool, weak = senseWeak(senses, foe)
    if (now >= this.headUntil) { this.headUntil = now + steps(0.8 + this.random()); this.head = weak && this.random() < skill.head }
    const chest = foe.low ? 0.5 : this.head && far < 28 ? 1.62 : 1.12

    // Aim point.
    let ax = x, ay = y + chest, az = z
    const fv = skill.foresee
    let speed = 0
    // Pellets near, the bouncing disc further away.
    this.disc = tool === Tool.breaker && far > (this.disc ? 9.5 : 11)
    if (tool === Tool.breaker) speed = this.disc ? tools.breaker.alt.speed : tools.breaker.speed
    if (tool === Tool.piledriver) speed = tools.piledriver.speed
    if (speed) {
      const fall = foe.grounded ? 0 : foe.vy * 0.5
      // Somebody who dodges may turn around before it lands. A blast goes to where they are on average,
      // a narrow shot trusts that they keep going.
      const pace = flatOf(foe.vx, foe.vz)
      if (pace > 2) {
        if ((foe.vx * this.foeDirX + foe.vz * this.foeDirZ) / pace < 0.4) this.foeTurned = this.lastFoe === foe.slot ? now : -1000
        this.foeDirX = foe.vx / pace; this.foeDirZ = foe.vz / pace
      }
      const turns = now - this.foeTurned < steps(1.5) ? 2.6 : 0.5, flight = far / speed + lagged * 0.5
      const lead = tool === Tool.piledriver ? fv * (1 - Math.exp(-turns * flight)) / (turns * flight) : fv
      const m = meet(r.x, ey, r.z, x, y + (tool === Tool.piledriver && foe.grounded && r.y > y - 1.2 ? 0.15 : chest), z, foe.vx * lead, fall, foe.vz * lead, speed, this.shot)
      ax = m.x; ay = Math.max(y - 6, m.y); az = m.z
      if (tool === Tool.piledriver && ay < y + 0.5 && !world.space.sees(r.x, ey, r.z, ax, ay + 0.15, az)) ay = m.y + 0.9
    }
    const dx = ax - r.x, dy = ay - ey, dz = az - r.z
    const yaw = yawTo(dx, dz), pitch = Math.atan2(dy, flatOf(dx, dz))
    // How fast the aim point moves over the screen.
    let ownYaw = 0, ownPitch = 0
    if (this.lastFoe === foe.slot && this.lastTool === tool) {
      // Take the own steps apart from the motion of the target.
      const px = dx + r.vx / TICK, py = dy + (r.grounded ? 0 : r.vy / TICK), pz = dz + r.vz / TICK
      ownYaw = Math.max(-0.1, Math.min(0.1, turnTo(yawTo(px, pz), yaw))); ownPitch = Math.max(-0.05, Math.min(0.05, pitch - Math.atan2(py, flatOf(px, pz))))
      const wy = turnTo(this.lastYaw, yaw) - ownYaw, wp = pitch - this.lastPitch - ownPitch
      this.rateYaw += (Math.max(-0.08, Math.min(0.08, wy)) - this.rateYaw) * 0.2
      this.ratePitch += (Math.max(-0.05, Math.min(0.05, wp)) - this.ratePitch) * 0.2
    } else { this.rateYaw = this.ratePitch = 0 }
    this.lastFoe = foe.slot; this.lastTool = tool; this.lastYaw = yaw; this.lastPitch = pitch
    const size = Math.atan2(0.4, far)
    hand.aim(yaw, pitch, this.rateYaw, this.ratePitch, size, 1, ownYaw, ownPitch)
    if (!world.live || this.orders?.harmless) return

    // Up close the Ram is a weapon.
    if (!this.orders && far < ram.reach + 0.1 && r.ramWait === 0 && hand.off(yaw, pitch) < 0.7 && this.random() < 0.02 + skill.tricks * 0.08) this.buttons |= Button.ram

    const off = hand.off(yaw, pitch)
    const own = r.ready[tool] === 0 && r.toolWait === 0
    // A slow tool waits until the view has settled on the target, but not for ever.
    const need = tool === Tool.breaker ? size * 0.5 + 0.7 * DEG : size * 0.55 + 0.12 * DEG
    this.settled = off < need ? this.settled + 1 : 0
    this.waited = own ? this.waited + 1 : 0
    const sure = this.settled >= 5 + skill.lag * 40 || (this.waited > steps(0.9) && this.settled > 2)
    let fire = false
    switch (tool) {
      case Tool.riveter: fire = off < size * 1.6 + 1.3 * DEG; break
      case Tool.arc: fire = far < tools.arc.range + 0.6 && off < size * 1.5 + 1.6 * DEG; break
      case Tool.breaker:
        fire = own && !this.disc && sure
        if (own && this.disc && sure && far < 26 && r.shield + r.health > 40) this.buttons |= Button.alt
        break
      case Tool.piledriver: fire = own && off < Math.atan2(1.2, far) + 0.5 * DEG && (far > 3.8 || r.shield > 60); break
      case Tool.plumbline:
        fire = own && sure && hand.speed < 2.2 * DEG
        if (far > 24) this.buttons |= Button.alt
        break
    }
    if (fire) this.fireUntil = now + (tool === Tool.riveter || tool === Tool.arc ? 14 : 1)
    if (now < this.fireUntil) this.buttons |= Button.fire
    this.seconds2(foe, far, off, size, now)
  }

  /** Second functions. */
  private seconds2(foe: Contact, far: number, off: number, size: number, now: number) {
    const { r, skill, world } = this
    switch (r.tool) {
      case Tool.riveter:
        // Plant one, then keep shooting at the same place.
        if (r.toolAltWait === 0 && far < 14 && off < size * 1.1 && this.random() < skill.tricks * 0.05) this.buttons |= Button.alt
        break
      case Tool.piledriver: {
        if (r.held & Button.alt) break
        for (const p of world.projectiles) {
          if (p.kind !== 'slug' || p.owner !== r.slot || p.age < tools.piledriver.alt.arm) continue
          const dx = foe.x - p.x, dy = foe.y + 0.9 - p.y, dz = foe.z - p.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz)
          const closing = dx * p.vx + dy * p.vy + dz * p.vz
          if (d < 2.3 && closing < tools.piledriver.speed * (0.4 + this.random() * 0.8) && this.random() < skill.tricks) this.buttons |= Button.alt
        }
      }
    }
    if (r.charges > 0 && r.chargeWait === 0 && far > 6 && far < 18 && now > this.throwRest && this.random() < 0.0012 * skill.tricks) this.prepareThrow(foe, r.y + eyeHeight(r), now)
  }

  private chooseTool(foe: Contact, far: number, now: number) {
    const { r, skill } = this
    if (this.orders) { this.tool = this.orders.tool; if (r.tool !== this.tool) this.cmd.tool = this.tool; return }
    if (now - this.toolAt < 45 || (now + r.slot) % 6) { if (r.tool !== this.tool) this.cmd.tool = this.tool; return }
    let best = r.tool, most = promise(r, r.tool, far, skill, foe.grounded) * (1.35 - skill.combo * 0.25)
    for (let t = 0; t < 5; t++) {
      if (t === r.tool) continue
      const value = promise(r, t, far, skill, foe.grounded)
      if (value > most) { most = value; best = t }
    }
    if (best !== this.tool) { this.tool = best; this.toolAt = now }
    if (r.tool !== this.tool) this.cmd.tool = this.tool
  }

  private wantsThrow(foe: Contact, now: number, ey: number): boolean {
    const { r, skill } = this
    if (r.charges === 0 || r.chargeWait > 0 || now < this.throwRest || foe.visible || (now + r.slot) % 20) return false
    const age = now - foe.tick, far = flatOf(foe.x - r.x, foe.z - r.z)
    if (age < steps(0.25) || age > steps(2) || foe.blur > 3 || far < 6.5 || far > 22) return false
    if (this.random() > skill.tricks * 0.35) return false
    this.prepareThrow(foe, ey, now)
    return now < this.throwUntil
  }

  private prepareThrow(foe: Contact, ey: number, now: number) {
    const { r } = this, dx = foe.x + foe.vx * 0.4 - r.x, dz = foe.z + foe.vz * 0.4 - r.z
    const pitch = lob(flatOf(dx, dz), foe.y + 0.3 - ey, move.gravity)
    this.throwRest = now + steps(2.5 + this.random() * 4)
    if (Number.isNaN(pitch)) return
    this.throwYaw = yawTo(dx, dz); this.throwPitch = pitch
    this.throwUntil = now + steps(0.7)
  }

  private throwCharge() {
    const { hand, throwYaw, throwPitch } = this
    hand.aim(throwYaw, throwPitch, 0, 0, 5 * DEG, 0.9)
    if (hand.off(throwYaw, throwPitch) < 4 * DEG) { this.buttons |= Button.charge; this.throwUntil = 0 }
  }

  /** Turns the wish into the keys a hand would press for this view. */
  private keys() {
    const { cmd, hand, r, link, drive } = this
    this.duck()
    cmd.buttons = this.buttons
    // In flight on a link only forward or back, because that is what steers.
    if (this.wishX || this.wishZ) keysFor(this.wishX, this.wishZ, hand.yaw, link >= 0 && drive.face && !r.grounded, cmd)
  }

  get stuck(): boolean { return this.stuckCount > 0 }
}

const senseWeak = (senses: Senses, foe: Contact) => senses.left(foe) < 100
