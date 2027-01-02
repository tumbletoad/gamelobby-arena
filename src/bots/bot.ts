import type { Goal, ItemKind } from '../map/contract.ts'
import { ANGLE, clampPitch, wrapYaw } from '../sim/math.ts'
import { has } from '../sim/hands.ts'
import { eyeHeight } from '../sim/move.ts'
import { Blocks, createTrace } from '../sim/solids.ts'
import { TICK, energy, leap, move, ram, slide, swim, tools, vitals, items as itemRules } from '../sim/tuning.ts'
import { Button, Tool, type Command, type Projectile, type Runner } from '../sim/types.ts'
import type { World } from '../sim/world.ts'
import { burst, meet, promise, suits, wanted, type Shot } from './arms.ts'
import { Hand, turnTo } from './hand.ts'
import { WATER, MOVER, STATIC, Way } from './nav.ts'
import { DOWN, Pilot, RUN_UP, createDrive, keysFor, restOf } from './pilot.ts'
import { Can, TASTES, type Field, type Routes } from './routes.ts'
import { LOOK, Senses, type Contact, type Watch } from './senses.ts'
import type { Ability } from './skill.ts'

const DEG = Math.PI / 180
/** Shield and health of somebody who is whole. */
const whole = vitals.health + vitals.shield
const steps = (seconds: number) => Math.round(seconds * TICK)
const flatOf = (x: number, z: number) => Math.sqrt(x * x + z * z)
const yawTo = (x: number, z: number) => Math.atan2(-x, -z)
const probe = createTrace()
const shot: Shot = { x: 0, y: 0, z: 0, time: 0 }
/** Stands for a landing place that is no node of the map. */
const SPOT = 1 << 30

/** Something that flies at it: what to do about it, since when it is in view, or -1, and when to look again. */
interface Threat { what: 'ignore' | 'dodge' | 'return' | null; since: number; look: number }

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

/** Where a charge should burst, and the best way to throw it that was found. `off` is how far from there it would burst. */
interface Lob { /** At whom. */ slot: number; x: number; y: number; z: number; tries: number; yaw: number; pitch: number; aside: number; off: number }

interface ItemMemory { /** Known to be away until about this step. */ back: number; /** Last look at it. */ seen: number }

type Offer = (kind: Plan['kind'], node: number, x: number, y: number, z: number, worth: number, radius: number, act: Plan['act'], index: number) => void

/** `share` is 1 for the one that most people pass, and less for the others. */
export interface Place { node: number; x: number; y: number; z: number; share: number }

/** What bots of one team tell each other, and what all share about the map. */
export interface Crew {
  bots: Bot[]
  watch: Watch
  routes: Routes | null
  /** Nodes from which each target can be rammed. */
  grips: number[][]
  /** Where people come by, for whoever looks for somebody. */
  places: Place[]
  /** Who goes to a goal before it counts, if anybody, and when somebody last asked. */
  first: Bot | null
  asked: number
  /** The map has a wheel, or has asked somebody for something since the start. Where it never does, as in a deathmatch, the others are all there is. */
  asks: boolean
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
  /** The keys and the view of the last step. */
  readonly cmd: Command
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
  /** Too late for another mind: the feet have left the edge, or cannot stop before it. */
  private get onTheWay(): boolean { return this.pilot.committed || (!this.r.grounded && this.r.water < 1) || this.slips(false) }
  private readonly blocked = new Map<number, number>()
  private targetX = 0; private targetY = 0; private targetZ = 0
  /** The next dozen metres of the way: x, y, z of each place. */
  private readonly path: number[] = []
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
  /** The place it steers for in the air without a link, or -1, and the last one that did not work. */
  private landing = -1; private missed = -1
  /** Speed upwards one step ago, and when something last threw it up. */
  private wasUp = 0; private stood = false; private thrownAt = -1000; private wetAt = -1000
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
  /** Nobody presses a key on the very step that lets them. */
  private wakeAt = 0
  /** The keys that are down, and since when. */
  private keyAhead = 0; private keyRight = 0; private keyAt = 0
  private dodgeUntil = 0; private dodgeX = 0; private dodgeZ = 0; private dodgeJump = false
  private readonly judged = new Map<number, Threat>()
  /** A charge that bounced out of sight: about where, and when that is understood. */
  private heard: { id: number; at: number; x: number; z: number } | null = null
  private returning: Projectile | null = null
  private throwUntil = 0; private throwRest = 0

  // Looking around.
  private gazeYaw = 0; private gazePitch = 0; private gazeUntil = 0
  /** When it last looked over its shoulder. */
  private glancedAt = -1000
  /** Eighths of a turn between the way of a flight and the view. */
  private aside = 0; private asideUntil = 0
  /** A wall is right in front of the eyes. */
  private walled = false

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
    if (this.many) this.settle()
    this.recall()
    // Whoever turned something looks what it did.
    if (this.skill.marks[1]) for (const e of world.events) if (e.type === 'ram' && e.slot === r.slot && e.on === 'target') this.marksAt = Math.min(this.marksAt, world.tick + steps(0.7))
    const turn = (world.tick + r.slot * 5) % 24
    if (turn === 0 || this.plan.node < 0) this.decide()
    if (turn % 12 === 6) this.chooseFoe()
    this.considerThrow(world.tick)
    this.buttons = 0
    if (!world.live) this.wakeAt = world.tick + 1 + this.late
    if (world.live && world.tick >= this.wakeAt) {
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
    this.missedAt = this.world.runners.map(() => -Infinity); this.looked = this.crew.places.map(() => this.world.tick); this.metAt = this.world.tick
    this.plan.node = -1; this.plan.worth = 0
    this.link = -1; this.coming = -1; this.landing = this.missed = -1
    this.foe = null; this.lastFoe = -1
    this.tool = 0
    // Beginners take the short plain way, always.
    this.taste = this.skill.nimble ? Math.floor(this.random() * TASTES) : 0
    this.stuckAt = this.spotAt = this.world.tick; this.stuckX = r.x; this.stuckZ = r.z
    this.nearestFor = -1; this.given.clear(); this.blocked.clear()
    this.gazeUntil = this.asideUntil = 0; this.glancedAt = -1000; this.dodgeUntil = 0; this.escapeUntil = 0; this.returning = this.heard = null; this.throwUntil = 0; this.lob = null; this.anchors.clear()
    this.marks = []; this.marksAt = 0; this.asked = []; this.urgent = false; this.pauseAt = this.pauseUntil = 0
    this.trail.length = 0; this.awayUntil = 0; this.throws = 0; this.outUntil = 0; this.calmAt = this.world.tick; this.peak = r.y; this.shutWays.length = 0
    this.targetX = r.x; this.targetY = r.y; this.targetZ = r.z
    // Some hold the key already, others need a moment.
    this.late = steps(Math.max(0, this.random() * 0.55 - 0.15))
    this.wakeAt = this.world.tick + this.late
    this.keyAhead = this.keyRight = 0
  }
  private late = 0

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
    const { places } = this.crew, k = now % Math.max(1, places.length)
    if (places.length && this.watches(places[k])) this.looked[k] = now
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
      case 'health': return Math.min(25, vitals.health - r.health) / 25 * (r.health < 0.55 * vitals.health ? 0.9 : 0.45)
      case 'health-large': return Math.min(50, vitals.health - r.health) / 50 * (r.health < 0.6 * vitals.health ? 1.15 : 0.7)
      case 'plate': {
        const room = vitals.shield + vitals.plate - r.shield
        return room <= 5 ? 0 : 0.55 + Math.min(vitals.plate, room) / vitals.plate * 0.45
      }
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

  /** Shares of a whole runner. */
  private vigour(): number { return (this.r.health + this.r.shield) / whole }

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
      if (now - c.brokeAt < vitals.off) score *= 1.5
      if (c === this.foe) score *= 1.3
      // Nothing hurts somebody who just returned, and everybody can see that.
      if (c.visible && world.runners[c.slot].safeLeft > 0) score *= 0.4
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
    const goals = this.markers(now), urgent = this.urgent = goals.some(g => g.urgent)
    // What failed waits for a while, but what is urgent is tried again soon.
    const late = now + (urgent ? steps(6) : 0)
    const offer: Offer = (kind, node, x, y, z, worth, radius, act, index) => {
      if (node < 0 || worth <= 0 || (this.given.get(node) ?? 0) > late || (urgent && kind !== 'goal' && kind !== 'roam')) return
      // Went round here for a while and got nowhere: something else first.
      if (late < this.awayUntil && flatOf(x - this.awayX, z - this.awayZ) < 7) return
      const same = this.plan.kind === kind && this.plan.index === index && (kind !== 'roam' || this.plan.node === node)
      if (same) worth *= 1.3
      if (worth > best.worth) Object.assign(best, { kind, node, x, y, z, worth, radius, act, index })
    }
    // The map asks for nothing: then it is about the others, and nobody walks off for a tool while one of them is behind the next corner.
    // Only where they are few, one or a pair: among more somebody comes along anyway. Many maps just take a breath before they ask again, and then it is good to be near.
    const few = world.live && !goals.length && this.rivals() <= (r.team < 0 ? 1 : 2)
    // Where nobody was ever asked for anything it is about the others among many too. A tool and a plate come first there.
    const many = this.many = world.live && !crew.asks && !few, seeks = many || (few && world.goals(r).every(g => g.act === 'ram'))
    if (many) this.letGo(now)
    const foe = this.foe, vigour = this.vigour()
    const age = foe ? (now - foe.tick) / TICK : Infinity
    const theirs = foe ? senses.left(foe) / whole : 1
    const foeFar = foe ? Math.sqrt((foe.x - r.x) ** 2 + (foe.y - r.y) ** 2 + (foe.z - r.z) ** 2) : Infinity
    const behind = few && seeks && foe !== null && foe.tick > this.missedAt[foe.slot] && age < 4 && foeFar < 14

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
      // Somebody was just seen or heard much nearer to it.
      if (many && senses.contacts.some(c => now - c.tick < 1.5 * TICK && flatOf(item.x - c.x, item.z - c.z) + 2 * Math.abs(item.y - c.y) < 0.6 * time * move.run)) worth *= 0.5
      if (foe && foe.visible && item.kind.startsWith('health')) worth *= 1.2
      if (this.comes) worth *= 0.4
      if (behind && time > 1) worth *= 0.5
      // One friend is enough.
      for (const mate of crew.bots) if (mate !== this && mate.r.team === r.team && r.team !== -1 && mate.plan.kind === 'item' && mate.plan.index === i) worth *= 0.3
      offer('item', node, item.x, item.y, item.z, worth, 0.5, 'reach', i)
    })

    // What the map is about.
    this.held = goals.filter(g => g.act !== 'reach')
    let top = 0.001
    for (const g of goals) top = Math.max(top, g.value)
    const hit = skill.yields > 0 && senses.contacts.some(c => now - c.hurtAt < steps(3))
    goals.forEach(g => {
      if (this.waits(g, goals, now)) return
      let node = -1, index = -1, x = g.x, y = g.y, z = g.z
      // One that moves is still the same goal, and the way to where it just was is good enough.
      const mine = this.plan.kind === 'goal' && this.plan.act === g.act && g.act !== 'ram' && flatOf(this.plan.x - x, this.plan.z - z) < 2.5 && Math.abs(this.plan.y - y) < 1.5
      if (g.act === 'ram') {
        index = this.targetNear(g)
        node = this.gripFor(index)
        if (node < 0) return
        x = nav.x[node]; y = nav.y[node]; z = nav.z[node]
      // It does not change its mind either while it waits for the way.
      } else if (mine && this.plan.node >= 0 && flatOf(nav.x[this.plan.node] - x, nav.z[this.plan.node] - z) < (this.field ? 3.5 : 12)) node = this.plan.node
      else node = nav.nodeAt(g.x, g.y + 0.2, g.z)
      if (node < 0) return
      const time = this.seconds(here, routes.to(node, this.can(g.act === 'ram'), 0), x, z)
      if (time === Infinity) return
      let worth = g.value / top * 1.35 / (1 + time / 9)
      for (const mate of crew.bots) if (mate !== this && mate.r.alive && mate.r.team === r.team && r.team !== -1 && mate.plan.kind === 'goal' &&
        flatOf(mate.plan.x - x, mate.plan.z - z) < 4) worth *= 0.6
      // Weak runners leave the objective to others for a moment.
      if (vigour < 0.4) worth *= 0.55 + 0.45 * (1 - skill.prudence)
      // Beginners finish what is in front of them first.
      if (foe && age < 3 && foeFar < 20) worth *= 1 - skill.quarrel * 0.6
      if (!g.urgent) worth *= skill.zeal * (hit ? 1 - skill.yields : 1)
      offer('goal', node, x, y, z, worth, g.act === 'ram' ? 0.6 : g.radius, g.act, g.act === 'ram' ? index : mine ? this.plan.index : Math.round(g.x * 7 + g.z * 131))
    })

    // Fight or go away.
    if (foe && age < 6) {
      const edge = 2 * (vigour - theirs)
      const close = 1 / (1 + foeFar / 22)
      let worth = (0.75 + edge * 0.4 * skill.prudence) * this.nerve * (0.5 + close)
      if (!foe.visible) worth *= Math.max(0, 1 - age / 6) * (foe.blur > 3 ? 0.5 : 0.85)
      if (now - foe.brokeAt < vitals.off) worth *= 1.35
      const node = nav.nodeAt(foe.x, foe.y + 0.2, foe.z)
      offer('fight', node, foe.x, foe.y, foe.z, Math.max(0.12, worth), 2, 'reach', foe.slot)
      const danger = (foe.visible || age < 2.5) && vigour < 0.475 && theirs > vigour - 0.075
      if (danger && this.random() < skill.prudence) {
        const away = this.shelter(here, foe)
        if (away >= 0) offer('retreat', away, nav.x[away], nav.y[away], nav.z[away], 1.0 + (0.475 - vigour) * 3.3, 0.8, 'reach', 0)
      }
    }
    if (this.plan.kind === 'retreat' && this.plan.node >= 0 && r.shield < 0.7 * vitals.shield && now - this.plan.since < vitals.off + steps(2) && age < 5) {
      offer('retreat', this.plan.node, this.plan.x, this.plan.y, this.plan.z, 0.9, 0.8, 'reach', 0)
    }

    if (foe && foe.visible && foe.noticed) this.metAt = now
    else if (seeks) this.search(here, offer)

    // Otherwise walk somewhere that matters.
    if (urgent && best.node < 0) {
      const node = this.approach(here, goals, late)
      if (node >= 0) Object.assign(best, { kind: 'roam', node, x: nav.x[node], y: nav.y[node], z: nav.z[node], worth: 0.1, radius: 1, act: 'reach', index: -2 })
    } else if (best.node < 0 || best.worth < 0.12) {
      if (this.plan.kind === 'roam' && this.plan.node >= 0 && !this.near(this.plan, 2) && now - this.plan.since < 12 * TICK) return
      const items = world.items, any = items.length ? items[Math.floor(this.random() * items.length)] : world.spawns.map(s => ({ x: s.at[0], y: s.at[1], z: s.at[2] }))[0]
      const node = nav.nodeAt(any.x, any.y + 0.2, any.z)
      if (node >= 0) Object.assign(best, { kind: 'roam', node, x: any.x, y: any.y, z: any.z, worth: 0.1, radius: 2, act: 'reach', index: -1 })
    }
    if (best.node < 0) return
    const { plan } = this
    const same = plan.kind === best.kind && plan.index === best.index && plan.node === best.node
    if (!same) {
      // Until there is a way to the new place, the way to one near by will do.
      if (plan.node < 0 || flatOf(best.x - plan.x, best.z - plan.z) > 10) this.field = null
      this.routed = -1000
      if (this.link >= 0 && !this.onTheWay) this.link = -1
    } else best.since = plan.since
    this.plan = best
  }

  /** The way to what is urgent just failed. The nearest place from which there is one, a few steps away and on the way there if it can be. */
  private approach(here: number, goals: Goal[], late: number): number {
    const { r, plan } = this, { nav } = this.crew.routes!, [goal] = goals.filter(g => g.urgent).sort((a, b) => b.value - a.value)
    const end = goal ? nav.nodeAt(goal.x, goal.y + 0.2, goal.z) : -1, field = end < 0 ? null : this.crew.routes!.to(end, this.can(false), 0)
    if (!field) return -1
    if (plan.kind === 'roam' && plan.index === -2 && plan.node >= 0 && field.dist[plan.node] < Infinity && !this.near(plan, 1) && (this.given.get(plan.node) ?? 0) <= late) return plan.node
    const left = here < 0 ? Infinity : field.dist[here]
    let best = -1, least = Infinity
    for (let n = 0; n < nav.size; n++) {
      const far = flatOf(nav.x[n] - r.x, nav.z[n] - r.z) + 2 * Math.abs(nav.y[n] - r.y), cost = far / move.run + field.dist[n]
      if (cost < least && far > 3 && field.dist[n] < left && (this.given.get(n) ?? 0) <= late) { least = cost; best = n }
    }
    return best
  }

  /**
   * Where a rival could be, by what a player in this place knows. First where somebody was seen or heard last, until the bot was there and
   * found nobody. Then the places of the map, first the one it has not seen for longest, with the way there counted in.
   */
  private search(here: number, offer: Offer) {
    const { r, world, crew, senses, many } = this, routes = crew.routes!, now = world.tick
    // Among many whatever lies on the way comes first. The longer a bot meets nobody, the more it looks for them.
    const keen = many ? Math.min(1, 0.45 + (now - this.metAt) / steps(15)) : 1
    const go = (node: number, x: number, y: number, z: number, worth: number, index: number) => {
      // Many are heard at many places, and a way to each of them would take too much work. The distance has to do.
      const time = this.seconds(here, many && index >= 1000 ? null : routes.to(node, this.can(false), 0), x, z)
      // Friends do not all look in one place.
      if (many && r.team !== -1) for (const mate of crew.bots) if (mate !== this && mate.r.alive && mate.r.team === r.team && mate.plan.kind === 'roam' && mate.plan.index === index) worth *= 0.4
      if (time < 14) offer('roam', node, x, y, z, worth / (1 + time / 9), 2, 'reach', index)
    }
    for (const c of senses.contacts) {
      const node = this.trace(c, now)
      if (node < 0) continue
      if (this.nobodyAt(c, node, now)) this.missedAt[c.slot] = now
      else go(node, c.x, c.y, c.z, 1.3 * keen * (1 - (now - c.tick) / TICK / 20), 1000 + c.slot)
    }
    // Where most people pass, somebody may be again soon.
    crew.places.forEach(({ node, x, y, z, share }, i) => go(node, x, y, z, 1.1 * keen * share * Math.min(1, (now - this.looked[i]) / steps(8)), i))
  }
  /** The place where somebody was seen or heard last, or -1 when that is long ago or the bot was there already. */
  private trace(c: Contact, now: number): number {
    return (now - c.tick) / TICK < 15 && c.tick > this.missedAt[c.slot] ? this.crew.routes!.nav.nodeAt(c.x, c.y + 0.2, c.z) : -1
  }
  /**
   * The bot is at that place and nobody is there. What was heard beside a shaft may lead to the floor below.
   * Among many it forgets the sign then, so there it has to see the place as well, and does not let go through a wall.
   */
  private nobodyAt(c: Contact, node: number, now: number): boolean {
    const { r, world } = this, { nav } = this.crew.routes!
    const beside = this.near(c, 3), there = this.near({ x: nav.x[node], y: nav.y[node], z: nav.z[node] }, 1.5)
    if ((now - c.tick) / TICK <= 1) return false
    if (!this.many) return beside || there
    if (there && Math.abs(nav.y[node] - c.y) >= 1.6) return true
    return (beside && world.space.sees(r.x, r.y + r.eye, r.z, c.x, c.y + 0.6, c.z)) || this.givesUp(c, there, now)
  }
  /**
   * It does not see the place. At the node on the way to this very sign it goes on, straight to the place. There is no more to see from here when it has stood still at two looks,
   * 0.2 s apart, or after two seconds. A turn, a jump or a push is no end of the way, and while it stops to look around nothing counts.
   */
  private givesUp(c: Contact, there: boolean, now: number): boolean {
    const { r, plan, peek } = this, stops = now < this.pauseUntil
    // Another way in, a later sound, a step away from there or a stop begins this anew.
    if (peek.slot === c.slot && (!there || stops || peek.tick !== c.tick || peek.since < plan.since)) peek.slot = -1
    if (!there || stops || !this.goesFor(c)) return false
    if (peek.slot !== c.slot) { peek.slot = c.slot; peek.tick = c.tick; peek.since = now; peek.slow = -1 }
    const still = r.grounded && flatOf(r.vx, r.vz) < 0.5
    if (!still || peek.slow < 0 || flatOf(r.x - peek.x, r.z - peek.z) > 0.05) { peek.slow = still ? now : -1; peek.x = r.x; peek.z = r.z }
    peek.why = still && now - peek.slow >= steps(0.2) ? 'stood' : now - peek.since >= steps(2) ? 'two seconds' : ''
    return peek.why !== ''
  }
  /** It is on the way to this one, to look for them or to fight. */
  private goesFor({ slot }: Contact): boolean {
    const { plan } = this
    return (plan.kind === 'roam' && plan.index === 1000 + slot) || (plan.kind === 'fight' && plan.index === slot)
  }
  /**
   * Among many: what was only heard may lie inside a wall, where nobody can be. It counts for the nearest place from which it can have come, so the way there and the look at it
   * belong together. This knows the map, what the bot heard and how far off its ears may be, and nothing else of where they really are.
   */
  private settle() {
    const { world, senses, crew, settledContacts } = this
    for (const c of senses.contacts) {
      const was = settledContacts[c.slot]
      if (!c.blur || c.tick === -Infinity || (was && was.tick === c.tick && was.x === c.x && was.z === c.z)) continue
      const heard = { x: c.x, y: c.y, z: c.z }, at = crew.routes!.nav.standing(c.x, c.y, c.z, c.blur, world.space)
      if (at) { c.x = at.x; c.y = at.y; c.z = at.z }
      settledContacts[c.slot] = { tick: c.tick, x: c.x, z: c.z, heard }
    }
  }
  /**
   * Among many: whoever comes to where somebody was seen or heard last and finds nobody forgets that sign at once. It is no rival, no place to go to
   * and no place to look at any more, so nobody turns round and round beside a shaft. Only a newer sign of them counts.
   */
  private letGo(now: number) {
    const { plan, senses } = this
    for (const c of senses.contacts) {
      const node = this.trace(c, now)
      if (node < 0 || !this.nobodyAt(c, node, now)) continue
      c.tick = -Infinity
      if (this.foe === c) this.foe = null
      if (this.goesFor(c)) { plan.node = -1; plan.worth = 0 }
    }
  }
  /** How many rivals play now or are back soon. The panel of a map in which nobody returns says how many are left. */
  private rivals(): number {
    const { world, r } = this
    return world.runners.filter(o => world.enemies(r, o) && world.played(o.slot) && (o.alive || o.respawnLeft < steps(30))).length
  }
  /** The place is before the eyes, or right here. */
  private watches({ x, y, z }: { x: number; y: number; z: number }): boolean {
    const { r, world, hand } = this, dx = x - r.x, dz = z - r.z, far = flatOf(dx, dz)
    if (far < 2 && Math.abs(y - r.y) < 1.5) return true
    return far < 24 && Math.abs(turnTo(hand.yaw, yawTo(dx, dz))) < 0.8 && world.space.sees(r.x, r.y + r.eye, r.z, x, y + 0.6, z)
  }
  /** Step at which the bot was where it had seen or heard each of them last, and found nobody. */
  private missedAt: number[] = []
  /** Among many: the last sign of each of them that was put to where one can stand, and where it was heard. That second place is for the instruments, no bot uses it. */
  readonly settledContacts: { tick: number; x: number; z: number; heard: { x: number; y: number; z: number } }[] = []
  /** The sign to whose node it came last, since when it is there, since when it stands and where, and why it let go without a look at the place. That reason is for the instruments. */
  readonly peek = { slot: -1, tick: -Infinity, since: -Infinity, slow: -1, x: 0, z: 0, why: '' }
  /** Step at which each place of the map was last in view. */
  private looked: number[] = []
  /** Step at which it last had a rival before its eyes, or began this life. */
  private metAt = 0
  /** More than a few rivals, and nothing else to play for. */
  private many = false

  /** What the map is about, as far as somebody of this skill has noticed. */
  private markers(now: number): Goal[] {
    const { skill, world, r } = this, [least, most] = skill.marks
    let fresh = world.goals(r)
    if (fresh.length) this.crew.asks = true
    // Nothing but places to be: it does not count yet. One who knows the map may be there first, the others get ready.
    this.comes = fresh.length > 0 && fresh.every(g => g.act === 'reach' && !g.urgent) && this.early(now)
    if (this.comes) fresh = fresh.map(g => ({ ...g, act: 'hold' as const }))
    else if (now === this.crew.asked) fresh = []
    if (!most) return fresh
    // What is urgent nobody overlooks for long.
    if (fresh.some(g => g.urgent)) this.marksAt = Math.min(this.marksAt, now + steps(least * 0.5))
    if (now < this.marksAt) return this.marks
    this.marksAt = now + steps(least + this.random() * (most - least))
    const top = Math.max(...fresh.map(g => g.value))
    // To be somewhere before it counts is for those who know the map.
    return this.marks = fresh.filter(g => g.urgent || !((g.act === 'ram' && this.random() < skill.overlook) || (g.act === 'reach' && g.value < top && this.random() >= skill.timing)))
  }
  /** Beginners start late for what the map has just begun to ask for, and until then do what they did. Never for what is urgent. */
  private waits(g: Goal, goals: Goal[], now: number): boolean {
    const [least, most] = this.skill.starts
    if (!most || g.urgent) return false
    this.asked = this.asked.filter(a => now - a.seen < steps(6))
    const asked = this.asked.filter(a => a.act === g.act), at = (a: { x: number; y: number; z: number }, b: Goal) => flatOf(a.x - b.x, a.z - b.z) < 3 && Math.abs(a.y - b.y) < 2
    // One that only moved on is not new.
    let known = asked.find(a => at(a, g)) ?? asked.find(a => flatOf(a.x - g.x, a.z - g.z) < 3 + (now - a.seen) / TICK * 6 && !goals.some(o => o.act === a.act && at(a, o)))
    if (!known) this.asked.push(known = { act: g.act, x: 0, y: 0, z: 0, seen: 0, from: now + steps(least + this.random() * (most - least)) })
    Object.assign(known, { x: g.x, y: g.y, z: g.z, seen: now })
    return now < known.from
  }
  /** What the map has asked for lately, and from when on the bot goes there. */
  private asked: { act: Goal['act']; x: number; y: number; z: number; seen: number; from: number }[] = []

  /** Drawn once each time nothing counts yet, so that nobody can be sure: for one of them, by what that one knows. */
  private early(now: number): boolean {
    const { crew } = this
    if (now - crew.asked > steps(2)) { const bot = crew.bots[Math.floor(this.random() * crew.bots.length)]; crew.first = this.random() < bot.skill.early ? bot : null }
    crew.asked = now
    return crew.first === this
  }
  /** Nothing in the map counts yet. */
  private get calm(): boolean {
    const { world, r, crew } = this
    return world.tick - crew.asked <= 24 && world.goals(r).every(g => g.act === 'reach')
  }
  /** Whether a shot that needs so many steps finds somebody protected. Before anything counts an attack costs protection for a step only, and what flies then is lost. */
  private exempt(slot: number, flight: number): boolean {
    const { world, crew } = this
    return world.runners[slot].safeLeft > flight || (world.tick - crew.watch.safeAt[slot] < 12 && this.calm)
  }
  private marks: Goal[] = []; private marksAt = 0
  /** Goes to a goal before it counts, and takes only what lies on the way. */
  private comes = false
  /** Something in the map leaves no time for anything else. */
  private urgent = false
  /** The next stop to look around, and until when it lasts. */
  private pauseAt = 0; private pauseUntil = 0

  private near(p: { x: number; y: number; z: number }, radius: number): boolean {
    const { r } = this
    return (Math.abs(p.y - r.y) < 1.6 || (p.y < r.y && this.afloat)) && flatOf(p.x - r.x, p.z - r.z) < radius
  }

  /** In water with nothing under the feet. A place on the bottom below counts as reached. */
  private get afloat(): boolean {
    const { r, crew } = this
    return r.water >= 1 && !r.grounded && (r.water >= 2 || !crew.routes || crew.routes.nav.near(r.x, r.y, r.z, 0.55, 0.9) < 0)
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
        if (nav.windy[to]) continue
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
    this.path.length = 0; this.path.push(this.targetX, this.targetY, this.targetZ)
  }

  // Movement.

  private moveOn() {
    const { r, world, crew } = this, now = world.tick
    this.unstick(now)
    if (this.link >= 0 && this.flyLink()) return
    if (this.lift(now)) return
    if (crew.routes && (now - this.routed >= 8 || this.near({ x: this.targetX, y: this.targetY, z: this.targetZ }, 0.8))) {
      if (r.grounded || r.water >= 1) this.route(now, r.y)
      else if (r.airborne < 100) {
        // In a hop over open ground the way goes on as if on the floor below.
        const floor = crew.routes.nav.near(r.x, r.y, r.z, 0.3, 1.4)
        if (floor >= 0) this.route(now, crew.routes.nav.height[floor])
      }
    }
    if (this.link >= 0 && this.flyLink()) return
    if (this.brink()) return

    if (now < this.dodgeUntil) {
      this.wishX = this.dodgeX; this.wishZ = this.dodgeZ
      if (this.dodgeJump && r.grounded) { if (this.hopEnds()) this.buttons |= Button.jump; this.dodgeJump = false }
      this.careful()
      return
    }
    if (now < this.escapeUntil) {
      if (r.grounded || r.water >= 2) this.buttons |= Button.jump
      // Off the floor, which clears most of what one can be caught in.
      if (this.escapeRam && !r.grounded && this.hand.pitch < -1) { this.buttons |= Button.ram; this.escapeRam = false }
      return
    }

    const { foe, plan, skill } = this
    const engaged = foe !== null && foe.visible && foe.noticed
    const holding = plan.act === 'hold' && this.near(plan, plan.radius)
    if (engaged && (plan.kind === 'fight' || holding || plan.kind === 'roam')) { this.fightSteps(foe!, holding); this.careful(); return }
    if (holding) { this.guard(plan.radius * 0.7); this.careful(); return }
    // Nobody stands like a post until the Ram is back.
    if (plan.act === 'ram' && r.ramWait > 30 && this.near(plan, 1.9)) { this.guard(1.5); this.careful(); return }
    if (plan.kind === 'retreat' && this.near(plan, 1)) { this.wishX = this.wishZ = 0; return }

    // Somebody who does not know the place stops now and then to look around.
    if (skill.pauses[0] && !engaged && !this.urgent && r.grounded && r.ride < 0 && r.water < 1 && plan.kind !== 'retreat' && this.coming < 0) {
      if (now >= this.pauseAt) { this.pauseUntil = this.pauseAt ? now + steps(skill.pauses[1] * (0.5 + this.random())) : 0; this.pauseAt = now + steps(skill.pauses[0] * (0.5 + this.random())) }
      if (now < this.pauseUntil) { this.wishX = this.wishZ = 0; return }
    }
    const dx = this.targetX - r.x, dz = this.targetZ - r.z, far = flatOf(dx, dz)
    if (far < 0.3) { this.wishX = this.wishZ = 0; if (this.dives()) this.buttons |= Button.slide; else if (r.water >= 2) this.buttons |= Button.jump; return }
    this.wishX = dx / far; this.wishZ = dz / far
    if (this.dives()) { this.buttons |= Button.slide; return }
    if (r.water >= 2) { this.buttons |= Button.jump; return }
    this.climb(far)
    if (far > 1.2) this.keepOff()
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
      if (result < 0) { this.bar(link, 15); this.failed[nav.way[link]]++ }
      this.link = -1
      this.routed = -1000
      return false
    }
    this.wishX = drive.x; this.wishZ = drive.z
    this.risky = true
    this.buttons |= drive.buttons
    return true
  }

  /** Finds the next place to run to, from the floor at `floor`. */
  private route(now: number, floor: number) {
    const { r, world, crew, plan } = this, routes = crew.routes!, { nav } = routes
    this.routed = now
    this.lower = -1
    this.under = false
    if (plan.node < 0) return
    this.coming = -1
    // Among many a rival whom it has just turned to waits for the next decision, so a fight always goes to the one it names.
    if (plan.kind === 'fight' && this.foe && (!this.many || plan.index === this.foe.slot)) this.follow(this.foe)
    if (this.open(r.x, floor, r.z, plan.x, plan.y, plan.z)) {
      this.targetX = plan.x; this.targetY = plan.y; this.targetZ = plan.z
      this.path.length = 0; this.path.push(plan.x, plan.y, plan.z)
      this.straight = flatOf(plan.x - r.x, plan.z - r.z)
      return
    }
    const here = nav.nodeAt(r.x, floor, r.z, world.space, r.ride)
    const field = routes.to(plan.node, this.can(plan.act === 'ram'), this.taste) ?? routes.some(plan.node, this.can(plan.act === 'ram')) ?? this.field
    if (field && this.afloat && (here < 0 || (nav.base[here] === STATIC && nav.y[here] < r.y - 0.9))) { this.field = field; this.swim(field, here, now); return }
    if (here < 0 || !field) return
    this.field = field
    // The best way in: from here straight to some node, then along the field.
    let start = -1, least = Infinity
    const consider = (n: number, sure: boolean, extra = 0) => {
      const d = field.dist[n] + extra
      if (d === Infinity) return
      const dx = nav.x[n] - r.x, dz = nav.z[n] - r.z, far = Math.sqrt(dx * dx + dz * dz)
      // Between two ways of the same length one keeps going.
      const cost = d + far / move.run + (far > 0.5 ? 0.02 * (flatOf(r.vx, r.vz) - (r.vx * dx + r.vz * dz) / far) : 0)
      if (cost < least && (sure || this.open(r.x, floor, r.z, nav.x[n], nav.y[n], nav.z[n]))) { least = cost; start = n }
    }
    const cut = nav.base[here] === STATIC && r.ride < 0 && r.water < 1 && !this.near({ x: nav.x[here], y: nav.y[here], z: nav.z[here] }, 0.4) && !this.open(r.x, floor, r.z, nav.x[here], nav.y[here], nav.z[here])
    consider(here, true, cut ? 2 : 0)
    if (cut) for (let n = 0; n < nav.size; n++) if (Math.abs(nav.y[n] - floor) < 1 && flatOf(nav.x[n] - r.x, nav.z[n] - r.z) < 6) consider(n, false)
    for (let k = nav.first[here]; k < nav.first[here + 1]; k++) if (nav.way[k] === Way.walk) consider(nav.to[k], false)
    if (start < 0) {
      // No way from here to there with what the machine allows now.
      this.given.set(plan.node, now + steps(8))
      this.lost(here)
      return
    }
    let n = start, x = r.x, y = floor, z = r.z, corner = -1
    const still = nav.base[here] === STATIC && r.water < 2
    for (let hop = 0; hop < 10; hop++) {
      const link = this.nextLink(field, n, now)
      if (link < 0) {
        // Every way on from here has just failed. Another goal, and when that does not help, all ways once more.
        if (hop === 0 && field.dist[n] > 0 && this.near({ x: nav.x[n], y: nav.y[n], z: nav.z[n] }, 1)) {
          if (now - this.boxedAt < steps(3)) this.blocked.clear()
          else { this.given.set(plan.node, now + steps(8)); plan.node = -1; plan.worth = 0 }
          this.boxedAt = now
        }
        break
      }
      const to = nav.to[link]
      // Already there, although another place is nearer. Happens on parts that move and tilt.
      if (this.near({ x: nav.x[to], y: nav.y[to], z: nav.z[to] }, 0.75) && Math.abs(nav.y[to] - r.y) < 0.5) { n = to; continue }
      if (nav.way[link] !== Way.walk || nav.base[n] !== STATIC || nav.base[to] !== STATIC || !still) { this.coming = link; break }
      if (!this.open(x, y, z, nav.x[to], nav.y[to], nav.z[to])) {
        // Standing at this place but a little beside it. What is open from the middle is open enough.
        if (this.near({ x: nav.x[n], y: nav.y[n], z: nav.z[n] }, 0.6)) {
          if (this.open(nav.x[n], nav.y[n], nav.z[n], nav.x[to], nav.y[to], nav.z[to])) n = to
          else if (this.gate !== link) { this.gate = link; this.gateAt = now }
          else if (now - this.gateAt > steps(0.6)) { this.bar(link, 5); this.gate = -1 }
        } else corner = to
        break
      }
      n = to
    }
    this.targetX = nav.x[n]; this.targetY = nav.y[n]; this.targetZ = nav.z[n]
    // Cuts the corner: as far along the next stretch as one can run straight from here.
    if (corner >= 0) for (const k of [0.75, 0.5, 0.25]) {
      const cx = nav.x[n] + (nav.x[corner] - nav.x[n]) * k, cy = nav.y[n] + (nav.y[corner] - nav.y[n]) * k, cz = nav.z[n] + (nav.z[corner] - nav.z[n]) * k
      if (!this.open(x, y, z, cx, cy, cz)) continue
      this.targetX = cx; this.targetY = cy; this.targetZ = cz
      break
    }
    this.lineUp(floor)
    this.straight = flatOf(this.targetX - r.x, this.targetZ - r.z)
    // The eye goes further along the way than one can walk straight.
    this.path.length = 0
    this.path.push(this.targetX, this.targetY, this.targetZ)
    for (let hop = 0, far = this.straight, m = n; hop < 12 && far < 12; hop++) {
      const link = hop === 0 && this.coming >= 0 ? this.coming : this.nextLink(field, m, now)
      if (link < 0) break
      const to = nav.to[link]
      far += flatOf(nav.x[to] - nav.x[m], nav.z[to] - nav.z[m])
      this.path.push(nav.x[to], nav.y[to], nav.z[to])
      m = to
    }
    if (this.coming >= 0 && (r.grounded || r.water >= 1) && this.ready(this.coming, now)) this.board(this.coming)
  }

  /** Afloat above the floor the ways are made for: straight to the place within reach that is best to go on from. */
  private swim(field: Field, here: number, now: number) {
    const { r, plan, crew } = this, { nav } = crew.routes!, { space } = this.world, found: { n: number; cost: number }[] = []
    for (let n = 0; n < nav.size; n++) {
      const far = flatOf(nav.x[n] - r.x, nav.z[n] - r.z), up = nav.y[n] - r.y
      if (far > 14 || up > 1.3 || field.dist[n] === Infinity) continue
      // What lies under water is swum over, slower than one walks there.
      const under = space.water(nav.x[n], nav.y[n], nav.z[n]) > nav.y[n] + 1.2
      if (under && far < 1.2 && n !== plan.node) continue
      if (!under && up < -2) continue
      found.push({ n, cost: far / swim.speed + field.dist[n] * (under ? 1.8 : 1) + (under ? 0.4 : 0) })
    }
    found.sort((a, b) => a.cost - b.cost)
    this.under = false
    for (const { n } of found.slice(0, 20)) {
      const x = nav.x[n], z = nav.z[n], high = Math.max(r.y, nav.y[n] + 0.1) + 0.95
      if (space.sweep(probe, r.x, high, r.z, x, high, z, 0.38, 0.6, 0.38, Blocks.runners).t < 0.97) continue
      this.targetX = x; this.targetY = nav.y[n]; this.targetZ = z
      this.path.length = 0; this.path.push(x, nav.y[n], z)
      this.straight = flatOf(x - r.x, z - r.z)
      return
    }
    // Nothing at this height. Then through the door below, the way one would walk it.
    if (here >= 0 && field.dist[here] < Infinity) {
      let n = here
      for (let hop = 0; hop < 5 && field.next[n] >= 0; hop++) {
        const to = nav.to[field.next[n]]
        if (hop && !nav.direct(nav.x[here], nav.y[here], nav.z[here], nav.x[to], nav.y[to], nav.z[to])) break
        n = to
      }
      this.under = true
      this.targetX = nav.x[n]; this.targetY = nav.y[n]; this.targetZ = nav.z[n]
      this.path.length = 0; this.path.push(nav.x[n], nav.y[n], nav.z[n])
      return
    }
    this.given.set(plan.node, now + steps(4))
    this.lost(nav.nodeAt(r.x, r.y, r.z))
  }
  /** The way on leads through a door under water. */
  private under = false

  /** What it wants lies on the bottom right below. */
  private dives(): boolean {
    const { r, plan } = this
    if (this.under) return r.water >= 1 && !r.grounded && r.y > this.targetY + 0.5
    return plan.kind === 'item' && plan.y < r.y - 0.6 && r.water >= 1 && !r.grounded && flatOf(plan.x - r.x, plan.z - r.z) < 1.4 + (r.y - plan.y) * 0.6 && r.health > 0.4 * vitals.health
  }

  /** Comes to a jump from behind, so that the run and the jump are one line. */
  private lineUp(floor: number) {
    const { r, coming } = this, nav = this.crew.routes!.nav
    this.leapYaw = NaN
    if (coming < 0) return
    const a = nav.from[coming], b = nav.to[coming], way = nav.way[coming], p = way === Way.kick ? nav.point[coming] : -1
    if (way < Way.jump || way === Way.tether || nav.base[a] !== STATIC) return
    const ux = (p >= 0 ? nav.points[p] : nav.x[b]) - nav.x[a], uz = (p >= 0 ? nav.points[p + 2] : nav.z[b]) - nav.z[a], size = flatOf(ux, uz)
    const dx = nav.x[a] - r.x, dz = nav.z[a] - r.z, far = flatOf(dx, dz)
    if (size < 0.1) return
    if (far < 4) { this.leapYaw = yawTo(ux, uz); this.leapFar = far }
    if (far < 1.2 || (dx * ux + dz * uz) / far / size > 0.93) return
    for (const back of [1.1, 0.6]) {
      const x = nav.x[a] - ux / size * back, z = nav.z[a] - uz / size * back
      if (!this.open(r.x, floor, r.z, x, nav.y[a], z)) continue
      this.targetX = x; this.targetZ = z
      return
    }
  }
  /** Where the next jump goes, once it is near. */
  private leapYaw = NaN; private leapFar = 0

  private boxedAt = -1000

  /** Leaves a link alone for some seconds. On parts that move, everything is different a moment later. */
  private bar(link: number, seconds: number) {
    const nav = this.crew.routes!.nav, moves = nav.base[nav.from[link]] !== STATIC && nav.way[link] === Way.walk
    this.blocked.set(link, this.world.tick + steps(moves ? Math.min(seconds, 1.5) : seconds))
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
      if (cost < least && !this.leadsBack(field, nav.to[k], n, now)) { least = cost; best = k }
    }
    return best < 0 && nav.way[link] === Way.walk ? link : best
  }

  /** Whether the way from a neighbour comes back to where one is, or needs a link that failed a moment ago. */
  private leadsBack(field: Field, from: number, n: number, now: number): boolean {
    const { nav } = this.crew.routes!
    for (let at = from, hop = 0; hop < 8; hop++) {
      const link = field.next[at]
      if (link < 0) return field.dist[at] > 0
      if (nav.to[link] === n || (this.blocked.get(link) ?? 0) > now) return true
      at = nav.to[link]
    }
    return false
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
    if (nav.base[a] === STATIC && r.y > y + 0.7) { this.bar(link, 3); return false }
    // Beside a raft or a lift that is too high for a step. First up there, with a jump.
    if (nav.base[a] >= MOVER && nav.base[a] < WATER && r.grounded && r.ride !== nav.base[a] - MOVER && y - r.y > move.step) return false
    if (pushes && this.near({ x, y, z }, 3.4)) this.lower = link
    const low = !pushes || this.hand.pitch < DOWN + 0.3
    // Waits for the height it needs before the run, not at the edge.
    if (restOf(r, nav.energyOf(link)) > (flatOf(x - r.x, z - r.z) + nav.at[link]) / move.run * TICK) return false
    if (!need || nav.base[a] !== STATIC || r.water >= 2) {
      if (!this.near({ x, y, z }, 1.15)) return false
      if (low) return true
      if (this.runLink !== link) {
        this.runLink = link; this.runUntil = now + steps(1.5)
        // Among many a run-up to another place that was given up does not keep the view off the floor here.
        if (this.many) this.runBack = false
      } else if (now > this.runUntil) { this.bar(link, 10); this.runLink = -1 }
      return false
    }
    const p = way === Way.kick ? nav.point[link] : -1
    const dx = (p >= 0 ? nav.points[p] : nav.x[b]) - x, dz = (p >= 0 ? nav.points[p + 2] : nav.z[b]) - z, size = flatOf(dx, dz) || 1
    const ux = dx / size, uz = dz / size
    const there = this.near({ x, y, z }, 1.4)
    if (there && low && r.vx * ux + r.vz * uz > (need > 1 ? 8 : 5.6) && Math.abs(r.vx * uz - r.vz * ux) < 3) return true
    // Whoever came to a stop at the start takes a new run.
    if (this.runLink !== link || !this.runBack && there && flatOf(r.vx, r.vz) < 1) {
      if (!there) return false
      if (this.runLink !== link) this.runUntil = now + steps(2.6)
      this.runLink = link; this.runBack = false
      for (const back of RUN_UP) {
        this.runX = x - ux * back; this.runZ = z - uz * back
        if (this.open(x, y, z, this.runX, y, this.runZ)) { this.runBack = true; break }
      }
      // No room for it. Try from here.
      if (!this.runBack) return true
    }
    if (now > this.runUntil) { this.bar(link, 15); this.runLink = -1; return false }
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
      px: p >= 0 ? nav.points[p] : 0, py: p >= 0 ? nav.points[p + 1] : 0, pz: p >= 0 ? nav.points[p + 2] : 0, energy: nav.energyOf(link),
    })
    this.pilot.begin()
    this.pilot.deep = false
    // A look aside in the last flight would steer this one off its line.
    this.aside = 0
    if (nav.way[link] === Way.fall && nav.base[b] === STATIC) for (let i = 0; i < 8 && !this.pilot.deep; i++) this.pilot.deep = this.empty(leg.bx + Math.cos(i * Math.PI / 4) * 1.5, leg.by, leg.bz + Math.sin(i * Math.PI / 4) * 1.5)
  }

  /**
   * Thrown up by a vent, a blast or a shove, or falling from somewhere: chooses one place to land
   * and steers for that. Returns false while there is nothing of that kind.
   */
  private lift(now: number): boolean {
    const { r, pilot, drive } = this, routes = this.crew.routes
    const borne = r.vy > this.wasUp - 0.1, up = r.vy > 2.5 && r.vy > this.wasUp && !r.grounded && !(this.stood && r.jumped) && !(r.held & Button.ram)
    this.wasUp = r.vy; this.stood = r.grounded
    if (r.grounded) this.floorY = r.y
    if (r.water >= 1) this.wetAt = now
    // A stroke at the surface is no throw. Whoever swims climbs out by the way it follows.
    if (!routes) return false
    const { nav } = routes, gone = nav.data.gusts !== undefined && this.leave(now)
    if (gone) return true
    if (r.grounded || now - this.wetAt < steps(0.6)) { this.landing = this.missed = -1; return false }
    if (this.landing < 0) {
      const deep = !up && (now + r.slot) % 6 === 0 && r.airborne > 3 && this.intoTheDeep()
      if (up && now - this.thrownAt > steps(0.5)) { this.thrownAt = now; this.throws++; if (this.ride(now)) return this.link >= 0 ? this.flyLink() : true }
      else if (deep) { if (!this.rescue()) return false }
      else if (r.airborne < steps(0.5) || r.vy < -9 || now % 6 || (r.airborne < 100 && nav.near(r.x, r.y, r.z, 0.3, 1.4) >= 0)) return false
      if (!deep) {
        this.landing = this.landingFor()
        if (this.landing < 0) return false
        this.glideTo(nav.x[this.landing], nav.y[this.landing], nav.z[this.landing])
      }
    }
    const { leg } = pilot, n = this.landing
    // Out of a vent before anything else.
    if (borne && leg.by < r.y + 0.5) {
      const x = leg.bx - leg.ax, z = leg.bz - leg.az, k = flatOf(x, z) || 1
      this.wishX = drive.x = x / k; this.wishZ = drive.z = z / k
      drive.face = true; drive.yaw = drive.pitch = drive.turn = NaN
      this.risky = false
      return true
    }
    if (n !== SPOT && nav.base[n] !== STATIC) { leg.bx = nav.x[n]; leg.by = nav.y[n]; leg.bz = nav.z[n] }
    if (pilot.step(r, this.world.space, drive, this.hand.pitch) !== 0) { this.missed = n; this.landing = -1; return false }
    this.wishX = drive.x; this.wishZ = drive.z
    // Over a floor there is time to shoot on the way.
    this.risky = nav.near(r.x, r.y, r.z, 0.3, 14) < 0
    return true
  }
  /** Times it was thrown up since it last stood in still air, when that was, and the highest it came. */
  private throws = 0; private calmAt = 0; private peak = 0
  /** The one way out that it holds, until when, and the ways that did not work. */
  private outX = 0; private outZ = 0; private outUntil = 0
  private readonly shutWays: { x: number; z: number; until: number }[] = []

  /** Caught in a column of air: after two ways out that failed it holds one direction until it stands outside. */
  private leave(now: number): boolean {
    const { r, drive } = this, { nav } = this.crew.routes!
    if (this.r.water >= 1 || (r.grounded && !nav.blows(r.x, r.y, r.z))) {
      // A few steps on, so that the next way does not begin on the brink.
      if (this.outUntil > now + 12) this.outUntil = now + 12
      if (now >= this.outUntil) { this.throws = 0; this.calmAt = now; this.peak = r.y; this.outUntil = 0; return false }
    } else {
      this.peak = Math.max(this.peak, r.y)
      if (!this.outUntil) {
        if (this.throws < 3 && (this.throws < 2 || now - this.calmAt < steps(3))) return false
        if (!nav.blows(r.x, r.y, r.z) || !this.wayOut(now)) return false
      } else if (now >= this.outUntil) {
        this.shutWays.push({ x: this.outX, z: this.outZ, until: now + steps(12) })
        if (!this.wayOut(now)) { this.outUntil = 0; return false }
      }
    }
    if (this.link >= 0) { this.bar(this.link, 12); this.link = -1 }
    this.landing = SPOT; this.coming = -1; this.pilot.phase = 1
    this.wishX = drive.x = this.outX; this.wishZ = drive.z = this.outZ
    drive.face = true; drive.yaw = drive.pitch = drive.turn = NaN; drive.buttons = 0
    this.risky = true
    return true
  }

  /** The nearest floor in still air that a flight as high as the last ones reaches, best on the level of the roof. */
  private wayOut(now: number): boolean {
    const { r } = this, { nav } = this.crew.routes!, { space } = this.world
    let least = Infinity
    for (let i = this.shutWays.length; i--;) if (this.shutWays[i].until < now) this.shutWays.splice(i, 1)
    for (let i = 0; i < 16; i++) {
      const x = Math.cos(i * Math.PI / 8), z = Math.sin(i * Math.PI / 8)
      let cost = 0
      for (const w of this.shutWays) if (w.x * x + w.z * z > 0.8) cost += 20
      for (let d = 0.5; d < 7; d += 0.5) {
        const px = r.x + x * d, pz = r.z + z * d, s = nav.sample(px, this.peak, pz, 0.3, 20)
        if (s < 0 || nav.blows(px, this.peak, pz)) continue
        const y = nav.height[s], high = Math.max(y + 0.15, Math.min(r.y, this.peak - 0.3)) + 0.95
        if (space.sweep(probe, r.x, high, r.z, px, high, pz, 0.38, 0.85, 0.38, Blocks.runners).t < 1 || probe.inside) break
        // There has to be room to land, and no second column behind it.
        const wide = nav.sample(px + x, y, pz + z, 0.5, 1) >= 0 && !nav.blows(px + x, y, pz + z)
        cost += d + Math.max(0, this.peak - y) * 0.5 + (wide ? 0 : 2)
        if (cost < least) { least = cost; this.outX = x; this.outZ = z }
        break
      }
    }
    if (least === Infinity) return false
    this.outUntil = now + steps(2.2)
    return true
  }

  /** The flight has to end where it should, so the view belongs to it. */
  private risky = true

  private glideTo(x: number, y: number, z: number) {
    const { r, pilot } = this
    this.coming = -1
    Object.assign(pilot.leg, { way: Way.fall, ax: r.x, ay: r.y, az: r.z, bx: x, by: y, bz: z, at: 0 })
    this.targetX = x; this.targetY = y; this.targetZ = z; this.path.length = 0; this.path.push(x, y, z)
    pilot.begin()
    pilot.phase = 1
  }

  private floorY = 0

  /** Whether this flight ends where there is no floor. */
  private intoTheDeep(): boolean {
    const { r, floorY } = this, over = r.vy * r.vy + 2 * move.gravity * (r.y - floorY)
    const time = Math.max(0.1, over > 0 ? (r.vy + Math.sqrt(over)) / move.gravity : 0)
    return this.empty(r.x + r.vx * time, Math.min(r.y, floorY), r.z + r.vz * time)
  }

  /** Turns back to the floor that takes the least force to reach. */
  private rescue(): boolean {
    const { r } = this, { nav } = this.crew.routes!, { space } = this.world, found: { x: number; y: number; z: number; force: number }[] = []
    for (let dx = -6; dx <= 6; dx++) for (let dz = -6; dz <= 6; dz++) {
      const x = r.x + dx, z = r.z + dz, s = nav.sample(x, r.y, z, 1.4, 9)
      if (s < 0) continue
      // A ledge that is just missed still counts.
      const y = nav.height[s], over = r.vy * r.vy + 2 * move.gravity * (r.y - y + move.ledge * 0.7)
      if (over <= 0) continue
      const time = (r.vy + Math.sqrt(over)) / move.gravity
      if (time < 0.08) continue
      // The middle of a floor is better than its edge.
      let bare = 0
      for (const [ex, ez] of [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) if (nav.sample(x + ex, y, z + ez, 0.6, 9) < 0) bare++
      found.push({ x, y, z, force: flatOf(dx / time - r.vx, dz / time - r.vz) / time + bare * 2.5 })
    }
    found.sort((a, b) => a.force - b.force)
    for (const { x, y, z } of found.slice(0, 5)) {
      const high = Math.max(r.y, y + 0.15) + 0.95
      if (space.sweep(probe, r.x, high, r.z, x, high, z, 0.38, 0.85, 0.38, Blocks.runners).t < 1 && !probe.inside) continue
      this.landing = SPOT
      this.glideTo(x, y, z)
      return true
    }
    return false
  }

  /** Something lifts it from a floor. Either there is a known way up from here that helps, or it steps out at once. */
  private ride(now: number): boolean {
    const { r, plan } = this, routes = this.crew.routes!, { nav } = routes
    const field = (plan.node >= 0 ? routes.to(plan.node, this.can(plan.act === 'ram'), this.taste) : null) ?? this.field
    if (!field) return false
    const planned = this.coming, start = planned >= 0 ? nav.from[planned] : -1
    if (planned >= 0 && nav.y[nav.to[planned]] > nav.y[start] + 2.5 && flatOf(nav.x[start] - r.x, nav.z[start] - r.z) < 3.5) { this.board(planned); this.pilot.phase = 1; return true }
    let link = -1, node = -1, least = Infinity
    for (let n = 0; n < nav.size; n++) {
      const far = flatOf(nav.x[n] - r.x, nav.z[n] - r.z)
      if (far > 5 || Math.abs(nav.y[n] - r.y) > 3 || !(nav.nodeScenes[n] & nav.bit)) continue
      const dx = (nav.x[n] - r.x) / (far || 1), dz = (nav.z[n] - r.z) / (far || 1), out = nav.outOfGust(r.x, r.y, r.z, dx, dz)
      const down = out > far || nav.windy[n] === 1 ? Infinity : field.dist[n] + 0.5 + out * 0.5 + (far - out) / 6
      if (down < least) { least = down; node = n; link = -1 }
      if (far < 3.2) for (let k = nav.first[n]; k < nav.first[n + 1]; k++) {
        const b = nav.to[k]
        if (nav.y[b] < nav.y[n] + 2.5 || nav.way[k] > Way.jump || !routes.holds(k) || (this.blocked.get(k) ?? 0) > now) continue
        const cost = nav.time[k] + field.dist[b]
        if (cost < least) { least = cost; link = k }
      }
    }
    if (link >= 0) { this.board(link); this.pilot.phase = 1; return true }
    if (node < 0) return false
    this.landing = node
    this.glideTo(nav.x[node], nav.y[node], nav.z[node])
    return true
  }

  /** The best node to land on from here, by the way that is left from it. */
  private landingFor(): number {
    const { r, plan } = this, routes = this.crew.routes!, { nav } = routes, { space } = this.world
    const field = (plan.node >= 0 ? routes.to(plan.node, this.can(plan.act === 'ram'), this.taste) : null) ?? this.field
    const tried: number[] = [], top = Math.max(1.6, r.vy > 0 ? r.vy * r.vy / (2 * move.gravity) - 0.3 : 0)
    for (let go = 0; go < 12; go++) {
      let best = -1, least = Infinity
      for (let n = 0; n < nav.size; n++) {
        const far = flatOf(nav.x[n] - r.x, nav.z[n] - r.z), up = nav.y[n] - r.y
        if (far > 8 || far < 1.2 || up > top || up < -9 || n === this.missed || nav.windy[n] === 1 || !(nav.nodeScenes[n] & nav.bit) || tried.includes(n)) continue
        const over = r.vy * r.vy - 2 * move.gravity * up, time = over > 0 ? (r.vy + Math.sqrt(over)) / move.gravity : 0.15
        const force = flatOf((nav.x[n] - r.x) / time - r.vx, (nav.z[n] - r.z) / time - r.vz) / time
        if (force > 40) continue
        const cost = far / 5 + force * 0.04 + (field && field.dist[n] < Infinity ? field.dist[n] : 30) + this.random() * 0.3
        if (cost < least) { least = cost; best = n }
      }
      if (best < 0) return -1
      tried.push(best)
      // Across at the height of the flight, then down.
      const x = nav.x[best], z = nav.z[best], y = Math.max(r.y, nav.y[best] + 0.15) + 0.95
      if (space.sweep(probe, r.x, y, r.z, x, y, z, 0.38, 0.85, 0.38, Blocks.runners).t < 1 || probe.inside) continue
      if (space.sweep(probe, x, y, z, x, nav.y[best] + 1, z, 0.38, 0.85, 0.38, Blocks.runners).t < 0.9) continue
      return best
    }
    return -1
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
    this.circles(now)
    if (this.escapeUntil > now) return
    // The plain one: a long stay in one place without a reason.
    if (this.excused || Math.abs(r.y - this.spotY) > 2 || flatOf(r.x - this.spotX, r.z - this.spotZ) > 1.5) { this.spotX = r.x; this.spotY = r.y; this.spotZ = r.z; this.spotAt = now }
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
    // In the air nobody is near to anything: whoever falls past the edge of a way would keep a best that it never had. The next step on its feet tells.
    // In a duel and in the own way of each map every step stays as it was.
    if (this.many && !r.grounded && r.water < 1) return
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

  /** A post, a hiding place, a fight and a Ram that is not back yet are reasons to stay. */
  get excused(): boolean {
    const { plan, foe, r } = this
    return (plan.act === 'hold' && this.near(plan, plan.radius + 0.5)) || (plan.kind === 'retreat' && this.near(plan, 1.5)) || (foe !== null && foe.visible && foe.noticed) ||
      (plan.act === 'ram' && r.ramWait > 0 && this.near(plan, 2.6))
  }

  /** The fourth watch: whoever goes round in one place for six seconds, however busy, does something else somewhere else. */
  private circles(now: number) {
    if ((now + this.r.slot) % 30) return
    const { r, plan, trail } = this
    trail.push(r.x, r.z, this.excused ? 1 : 0)
    if (trail.length <= 72) return
    trail.splice(0, 3)
    let x = 0, z = 0, busy = 0
    for (let i = 0; i < 72; i += 3) { x += trail[i] / 24; z += trail[i + 1] / 24; busy += trail[i + 2] }
    if (busy > 6) return
    for (let i = 0; i < 72; i += 3) if (flatOf(trail[i] - x, trail[i + 1] - z) > 2.5) return
    trail.length = 0
    this.awayX = x; this.awayZ = z; this.awayUntil = now + steps(8)
    if (plan.node >= 0) this.given.set(plan.node, now + steps(12))
    plan.node = -1; plan.worth = 0
    if (this.link >= 0 && !this.onTheWay) { this.bar(this.link, 20); this.link = -1 }
    this.taste = Math.floor(this.random() * TASTES)
    this.stuckCounts++
  }
  private readonly trail: number[] = []
  /** Where that was, and until when it looks for something elsewhere. */
  private awayX = 0; private awayZ = 0; private awayUntil = 0

  /** Something is wrong here. Get away, and do not come back the same way soon. */
  private escape(now: number) {
    const { r, crew } = this, nav = crew.routes?.nav
    if (this.link >= 0) { this.bar(this.link, 20); this.link = -1 }
    if (nav) {
      const here = nav.nodeAt(r.x, r.y, r.z, this.world.space, r.ride)
      const next = here >= 0 && this.field ? this.field.next[here] : -1
      if (next >= 0) this.bar(next, 20)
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
      if (Math.abs(turn) > 1) {
        const now = this.world.tick
        // No room to either side: stand for a moment instead of trembling.
        if (now - this.turnedAt < steps(0.25)) { this.wishX = this.wishZ = 0; return }
        this.turnedAt = now
        this.weave = -this.weave; this.weaveUntil = now + steps(0.35 + this.random() * 0.4)
      }
      this.wishX = x; this.wishZ = z
      return
    }
  }

  private turnedAt = -1000

  /** Nothing below that would end a fall. */
  private empty(x: number, y: number, z: number): boolean {
    // When the map calls everybody up, a floor far below is as good as none.
    const t = this.world.space.sweep(probe, x, y + 1, z, x, y - (this.urgent ? 2 : 14), z, 0.35, 0.3, 0.35, Blocks.runners)
    return t.t === 1 && !t.inside
  }

  /** Running on leads over an edge, and there is just room to stop. `deep`: only an edge with nothing below. */
  private slips(deep = true): boolean {
    const { r, crew } = this, speed = flatOf(r.vx, r.vz)
    if (!crew.routes || !r.grounded || r.ride >= 0 || r.water >= 1 || speed < 2) return false
    const x = r.vx / speed, z = r.vz / speed, look = 0.45 + speed * 0.05 + speed * speed / (2 * move.turn)
    const reach = crew.routes.nav.walk(r.x, r.y, r.z, r.x + x * look, r.z + z * look)
    return !reach.whole && reach.end === 'drop' && (!deep || this.empty(reach.x + x * 0.9, reach.y, reach.z + z * 0.9))
  }

  /** Presses against the motion at such an edge, whatever else it wants. */
  private brink(): boolean {
    if (!this.slips()) return false
    const { r } = this, speed = flatOf(r.vx, r.vz)
    this.wishX = -r.vx / speed; this.wishZ = -r.vz / speed
    return true
  }

  /**
   * The way runs right beside the deep, or up beside an edge: a little to the other side. The keys know only eight directions,
   * so whoever looks elsewhere while running never goes quite where he wants to, and a drift adds to that.
   */
  private keepOff() {
    const { r, crew } = this, x = this.wishX, z = this.wishZ
    if (!crew.routes || !r.grounded || r.ride >= 0 || r.water >= 1) return
    const drift = r.vz * x - r.vx * z, up = this.targetY > r.y + 0.2
    for (const side of drift < 0 ? [-1, 1] : [1, -1]) {
      const sx = -z * side, sz = x * side, look = 0.4 + Math.max(0, drift * side) * 0.2
      const reach = crew.routes.nav.walk(r.x, r.y, r.z, r.x + x * 0.8 + sx * look, r.z + z * 0.8 + sz * look)
      if (reach.whole || reach.end !== 'drop' || !(up || this.empty(reach.x + sx * 0.9, reach.y, reach.z + sz * 0.9))) continue
      this.wishX = (x - sx) * Math.SQRT1_2; this.wishZ = (z - sz) * Math.SQRT1_2
      return
    }
  }

  /** Whether a hop from here ends on a floor, also when it drifts a little to a side. */
  private hopEnds(): boolean {
    const { r } = this, speed = flatOf(r.vx, r.vz), run = Math.max(speed, 5)
    const test = (x: number, z: number) => {
      for (const t of [0.6, 1, 1.4]) for (const side of [0, 0.8, -0.8]) if (this.empty(r.x + x * run * leap.seconds * t - z * side, r.y, r.z + z * run * leap.seconds * t + x * side)) return false
      return true
    }
    return (speed < 1 || test(r.vx / speed, r.vz / speed)) && ((!this.wishX && !this.wishZ) || test(this.wishX, this.wishZ))
  }

  /** Pushes against a step that is too high to walk. A jump takes it. */
  private climb(far: number) {
    const { r } = this
    const up = this.targetY - r.y
    if (up < move.step || up > leap.height + move.ledge || far > 3 || r.vx * this.wishX + r.vz * this.wishZ > 1.5) { this.pushing = 0; return }
    if (++this.pushing > 12 && r.grounded && (r.energy >= energy.full || up < move.step + 0.4)) { this.buttons |= Button.jump; this.pushing = 0 }
  }
  private pushing = 0

  private leads(nav: Routes['nav'], x: number, z: number, look: number): boolean {
    const { r } = this
    return nav.walk(r.x, r.y, r.z, r.x + x * look, r.z + z * look).whole
  }

  /** Picks up speed on open ground, the way good players travel. */
  private hurry(far: number, engaged: boolean) {
    const { r, skill, world } = this, now = world.tick
    const nav = this.crew.routes?.nav
    if (this.coming >= 0 && far < (nav?.full[this.coming] ? 14 : 5) || this.straight < 7 || engaged || skill.strafe === 0 || far < 6) return
    const speed = flatOf(r.vx, r.vz)
    const along = (r.vx * this.wishX + r.vz * this.wishZ) / (speed || 1)
    if (speed < move.run * 0.86 || along < 0.85) return
    if (r.grounded) {
      // A slide first, for its push. Then hop.
      if (r.slideRest === 0 && speed < slide.pushLimit - 0.6 && now > this.slideUntil + 40 && this.random() < skill.strafe && this.hopEnds()) this.slideUntil = now + 3
      if (now < this.slideUntil) { this.buttons |= Button.slide; return }
      if (this.random() < 0.02 + skill.strafe * 0.9 && this.bouncy > 0.55 && r.energy > energy.full * 0.5 && this.hopEnds()) { this.buttons |= Button.jump; this.side = -this.side }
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
    if (r.grounded && this.random() < (hurt ? 0.011 : 0.004) * this.bouncy * (0.4 + skill.weave / 2) && this.hopEnds()) this.buttons |= Button.jump
    if (r.grounded && r.slideRest === 0 && hurt && flatOf(r.vx, r.vz) > move.run * 0.8 && this.random() < 0.006 * skill.tricks) this.slideUntil = now + steps(0.3)
    if (now < this.slideUntil) this.buttons |= Button.slide
  }

  /** Holds a place without standing still. */
  private guard(radius: number) {
    const { r, plan, world } = this, now = world.tick
    if (now >= this.weaveUntil) {
      this.weaveUntil = now + steps(0.5 + this.random() * 1.6)
      const a = this.random() * Math.PI * 2, d = Math.sqrt(this.random()) * radius
      this.targetX = plan.x + Math.cos(a) * d; this.targetZ = plan.z + Math.sin(a) * d
      this.posted = false
    }
    const dx = this.targetX - r.x, dz = this.targetZ - r.z, far = flatOf(dx, dz)
    // Lets go a little early and stays there, wherever that turns out to be.
    if (this.posted || far < 0.25 + flatOf(r.vx, r.vz) * 0.09) { this.posted = true; this.wishX = this.wishZ = 0; return }
    this.wishX = dx / far; this.wishZ = dz / far
  }
  private posted = false

  // Things that fly at us.

  private watchProjectiles() {
    const { world, r, skill, hand, judged } = this, now = world.tick, ey = r.y + eyeHeight(r)
    if (judged.size > 60) for (const id of judged.keys()) if (!world.projectiles.some(p => p.id === id)) judged.delete(id)
    this.returning = null
    for (const p of world.projectiles) {
      if (p.kind === 'fragment' || p.kind === 'rivet' || p.owner === r.slot || !world.enemies(r, world.runners[p.owner])) continue
      let threat = judged.get(p.id)
      if (threat?.what === 'ignore') continue
      const dx = p.x - r.x, dy = p.y - r.y - 1, dz = p.z - r.z, far = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (far > 26 || (far > 7 && Math.abs(turnTo(hand.yaw, yawTo(dx, dz))) > 0.9)) continue
      const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz) || 1
      const closing = -(dx * p.vx + dy * p.vy + dz * p.vz) / speed
      if (p.kind !== 'charge' && closing < 0) continue
      if (!threat) judged.set(p.id, threat = { what: null, since: -1, look: 0 })
      // Nobody knows of what is behind something, and it takes a moment from when it comes into view.
      if (now >= threat.look) {
        threat.look = now + LOOK
        if (!world.space.sees(r.x, ey, r.z, p.x, p.y, p.z)) threat.since = -1
        else if (threat.since < 0) threat.since = now
      }
      if (threat.since < 0 || now - threat.since < skill.reaction * 0.7 * TICK) continue
      // Where it passes.
      const t = p.kind === 'charge' ? 0 : closing / speed
      const mx = dx + p.vx * t - r.vx * t, mz = dz + p.vz * t - r.vz * t, miss = flatOf(mx, mz)
      if (t > 1 || miss > 3.6) continue
      if (threat.what !== 'return') {
        if (now < this.dodgeUntil || !world.space.sees(r.x, ey, r.z, p.x, p.y, p.z)) continue
        if (!threat.what) {
          const roll = this.random()
          threat.what = p.kind !== 'charge' && r.ramWait === 0 && !this.orders && roll < skill.tricks * 0.5 ? 'return' : roll < skill.dodge ? 'dodge' : 'ignore'
        }
      }
      if (threat.what === 'ignore') continue
      if (threat.what === 'return') {
        if (miss < 1.6) { this.returning = p; if (far < ram.grip + 0.2 + speed * 0.035 * this.random() && hand.off(yawTo(dx, dz), Math.atan2(p.y - r.y - 1.6, flatOf(dx, dz))) < 0.75) this.buttons |= Button.ram }
        continue
      }
      if (miss < 0.6) { const s = this.random() < 0.5 ? 1 : -1; this.dodge(-p.vz * s, p.vx * s) } else this.dodge(-mx, -mz)
      threat.what = 'ignore'
    }
    this.hearCharges(now)
  }

  private dodge(x: number, z: number) {
    const k = flatOf(x, z) || 1
    this.dodgeX = x / k; this.dodgeZ = z / k
    this.dodgeUntil = this.world.tick + steps(0.3 + this.random() * 0.2)
    this.dodgeJump = this.random() < 0.5
  }

  /** A charge that bounces near by is heard through a wall as well, later and not exactly where. */
  private hearCharges(now: number) {
    const { world, r, skill, judged } = this
    for (const e of world.events) {
      if (e.type !== 'bounce' || e.kind !== 'charge' || this.heard || e.slot === r.slot || !world.enemies(r, world.runners[e.slot])) continue
      const far = Math.sqrt((e.x - r.x) ** 2 + (e.y - r.y - 1) ** 2 + (e.z - r.z) ** 2), blur = 0.6 + far * (0.2 - 0.11 * skill.timing)
      const p = world.projectiles.find(p => p.kind === 'charge' && p.owner === e.slot && Math.abs(p.x - e.x) + Math.abs(p.y - e.y) + Math.abs(p.z - e.z) < 0.6)
      if (far > 7 || !p || judged.get(p.id)?.what || (judged.get(p.id)?.since ?? -1) >= 0) continue
      this.heard = { id: p.id, at: now + Math.round((skill.reaction + 0.05) * TICK * (0.8 + this.random() * 0.5)), x: e.x + (this.random() - 0.5) * 2 * blur, z: e.z + (this.random() - 0.5) * 2 * blur }
    }
    const { heard } = this
    if (!heard || now < heard.at) return
    this.heard = null
    const threat = judged.get(heard.id), x = r.x - heard.x, z = r.z - heard.z
    // By now it may be in view, and then the eyes count.
    if (threat?.what || (threat && threat.since >= 0) || now < this.dodgeUntil || flatOf(x, z) > 3.6 || !world.projectiles.some(p => p.id === heard.id)) return
    judged.set(heard.id, { what: 'ignore', since: -1, look: 0 })
    if (this.random() < skill.dodge) this.dodge(x, z)
  }

  // View and tools.

  private lookAndUse() {
    const { r, world, hand, drive, crew, plan, skill } = this, now = world.tick
    const ey = r.y + eyeHeight(r)
    const flying = this.link >= 0 || this.landing >= 0
    if (flying && !Number.isNaN(drive.pitch)) {
      // A practised move, quicker than a turn towards something new.
      const yaw = !Number.isNaN(drive.yaw) ? drive.yaw : !Number.isNaN(drive.turn) ? drive.turn : drive.x || drive.z ? yawTo(drive.x, drive.z) : hand.yaw
      hand.aim(yaw, drive.pitch, 0, 0, 5 * DEG, 0.55)
      if (this.pilot.leg.way === Way.slug) this.cmd.tool = Tool.piledriver
      this.lastFoe = -1
      return
    }
    if (this.lower >= 0 && !flying && !(this.foe && this.foe.visible && this.foe.noticed)) {
      const nav = crew.routes!.nav, a = nav.from[this.lower], b = nav.to[this.lower], ux = nav.x[b] - nav.x[a], uz = nav.z[b] - nav.z[a]
      // At the last moment, when the push is ready and the run goes the right way. Until then there are better things to look at than the floor.
      const far = flatOf(nav.x[a] - r.x, nav.z[a] - r.z), speed = flatOf(r.vx, r.vz)
      if ((far + nav.at[this.lower] < 0.6 + speed * 0.25 || (far < 1.1 && speed < 2.5)) && Math.abs(r.vx * uz - r.vz * ux) < 3 * flatOf(ux, uz) &&
        (nav.way[this.lower] === Way.slug || r.ramWait < 40) && !(this.runBack && this.runLink === this.lower)) {
        hand.aim(yawTo(nav.x[b] - r.x, nav.z[b] - r.z), DOWN, 0, 0, 5 * DEG, 0.6)
        this.lastFoe = -1
        return
      }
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
    // Before a jump one looks where it goes. An opponent has to wait for the last steps only. A push off the ground has its own look.
    if (!flying && this.coming >= 0 && this.lower < 0 && !Number.isNaN(this.leapYaw) && (this.wishX || this.wishZ) &&
      this.leapFar < ((foe && foe.visible && foe.noticed) || Math.abs(turnTo(yawTo(this.wishX, this.wishZ), this.leapYaw)) > 1.2 || this.view(ey, this.leapYaw) < 4 ? 2.2 : 4)) {
      hand.aim(this.leapYaw, -0.05, 0, 0, 6 * DEG, 0.8)
      this.lastFoe = -1
      return
    }
    // A jump or a drop comes first. The throw waits for the landing.
    if (this.lob && flying && this.throwUntil > 0) this.throwUntil = now + 60
    // Neither begun nor gone on with while somebody else is close.
    if (this.lob && this.pressed(this.lob.slot)) { this.lob = null; this.throwUntil = 0 }
    if (this.lob && !flying) {
      if (this.throwUntil === 0) this.planThrow(ey, now)
      if (now < this.throwUntil) { this.throwCharge(ey, now); this.lastFoe = -1; return }
      if (this.throwUntil > 0) { this.lob = null; this.throwUntil = 0 }
    }
    if (foe && foe.visible && foe.noticed && !(flying && drive.face && this.pilot.phase > 0 && this.risky)) { this.engage(foe, ey, now); return }
    this.lastFoe = -1
    this.carry(now)

    if (flying && drive.face) {
      const { leg } = this.pilot, drifts = !drive.x && !drive.z
      if (drifts) { drive.x = leg.bx - r.x; drive.z = leg.bz - r.z; if (flatOf(drive.x, drive.z) < 0.6) { drive.x = leg.bx - leg.ax; drive.z = leg.bz - leg.az } }
      const brake = this.pilot.phase > 0 && !r.grounded && !drifts && drive.x * (leg.bx - r.x) + drive.z * (leg.bz - r.z) < 0
      const yaw = brake ? yawTo(-drive.x, -drive.z) : yawTo(drive.x, drive.z)
      // Up to the ledge, not at the wall below it.
      const pitch = leg.by > r.y + 1 ? Math.min(0.9, Math.atan2(leg.by + 1.5 - ey, Math.max(1, flatOf(leg.bx - r.x, leg.bz - r.z)))) : -0.08
      // Only in the air does the view steer.
      if (r.grounded && this.pilot.phase === 0) { hand.drift(yaw, pitch, 6); return }
      const eighth = Math.PI / 4
      if (this.landing < 0 && leg.way !== Way.fall) this.aside = 0
      else if (now >= this.asideUntil) {
        // Down or up a shaft another pair of keys steers as well, so the view turns away from a wall.
        this.asideUntil = now + steps(0.25)
        const worth = (k: number) => Math.min(5, this.view(ey, yaw + k * eighth, k ? 0 : pitch)) - Math.abs(k) * 0.7 + (k === this.aside ? 0.8 : 0)
        this.aside = [0, 1, -1, 2, -2, 3, -3].reduce((best, k) => worth(k) > worth(best) ? k : best)
      }
      if (this.aside) hand.drift(yaw + this.aside * eighth, 0)
      else hand.aim(yaw, pitch, 0, 0, 4 * DEG, 0.75)
      return
    }
    const moving = flatOf(r.vx, r.vz) > 3 && (this.wishX !== 0 || this.wishZ !== 0)
    const close = this.startled(ey, now)
    if (!Number.isNaN(close)) { hand.aim(close, this.startPitch, 0, 0, 8 * DEG, 1); return }
    // Somebody was here a moment ago, or was heard: look there.
    if (foe && now - foe.tick < steps(2.2) && foe.tick > -Infinity) {
      const dx = foe.x - r.x, dz = foe.z - r.z, up = foe.y + 1.2 - ey, yaw = yawTo(dx, dz), hurt = now - foe.hurtAt < steps(0.5)
      const far = flatOf(dx, dz), aside = this.wishX || this.wishZ ? Math.abs(turnTo(yawTo(this.wishX, this.wishZ), yaw)) : 0
      // While running that is a short look, and over the shoulder only when it is near, and not all the time. Who runs away looks back longer.
      const patience = plan.kind === 'retreat' ? 1.4 : plan.kind === 'fight' ? 0.8 : 0.5, rested = now - this.glancedAt < steps(patience) || now - this.glancedAt > steps(3) || hurt
      if (far < 26 && (aside < 0.6 || (now - foe.tick < steps(patience) && aside < (far < 12 ? 2.6 : 1.4) && rested))) {
        const pitch = Math.atan2(up, Math.max(2, far)), open = this.view(ey, yaw, pitch)
        // Not over the shoulder when there is a wall right beside.
        const beside = moving && aside >= 0.6 && !hurt && Math.abs(turnTo(hand.yaw, yaw)) > 0.5 && this.view(ey, hand.yaw + turnTo(hand.yaw, yaw) / 2) < 3
        if (!beside && (open > 4 || open > Math.sqrt(far * far + up * up) + 0.5)) {
          if (aside >= 0.6 && now - this.glancedAt >= steps(patience)) this.glancedAt = now
          hand.aim(yaw, pitch, 0, 0, 6 * DEG, 1.1)
          return
        }
        // Behind a wall. Whoever waits for them watches its side.
        if (!moving) {
          if (now >= this.gazeUntil) { this.gazeUntil = now + steps(0.6 + this.random() * 0.4); this.beside(ey, yaw, 0) }
          this.look(ey)
          return
        }
      }
    }
    // The own steps can bring a wall into the view.
    if ((now + r.slot) % 10 === 0 && now < this.gazeUntil && this.view(ey, this.gazeYaw, this.gazePitch) < 3.5) this.gazeUntil = now
    if (moving && plan.act !== 'none' && !(plan.act === 'hold' && this.near(plan, plan.radius))) {
      if (now >= this.gazeUntil) {
        this.gazeUntil = now + steps(0.12 + this.random() * 0.12)
        this.lookAhead(ey)
      }
      if (this.strafing && !r.grounded && skill.strafe > 0) {
        // Both hands work together: the view stands where a pair of keys gives the wish, as near to the way as that goes.
        const way = yawTo(this.wishX, this.wishZ), eighth = Math.PI / 4
        hand.drift(way + Math.max(-1, Math.min(1, Math.round(turnTo(way, this.gazeYaw) / eighth))) * eighth, this.gazePitch)
      } else this.look(ey)
      this.strafing = 0
      return
    }
    // Standing or holding: watch the openings. Whatever stirs in view stops a look around, then draws the eye.
    const stir = this.senses.contacts.find(c => c.visible && c.notice > 0.3)
    if (stir) {
      const dx = stir.seenX - r.x, dz = stir.seenZ - r.z, drawn = stir.notice > 0.55
      this.gazeYaw = drawn ? yawTo(dx, dz) : hand.yaw
      this.gazePitch = drawn ? Math.atan2(stir.seenY + 1 - ey, flatOf(dx, dz)) : hand.pitch
      this.gazeUntil = now + steps(0.3)
      hand.aim(this.gazeYaw, this.gazePitch, 0, 0, 8 * DEG, 1.7)
      return
    }
    if (now >= this.gazeUntil) {
      this.gazeUntil = now + steps(1.2 + this.random() * 1.4)
      this.scan(ey)
    }
    this.look(ey, 2.6)
  }

  /**
   * Where to turn for somebody right here who is not before the eyes: what stirs at the edge of the picture, a step heard close by, or
   * whoever was at arm's length a moment ago, the way they went. NaN when there is nobody, or only a wall to look at.
   */
  private startled(ey: number, now: number): number {
    const { r, hand } = this
    let least = 7, found = NaN
    for (const c of this.senses.contacts) {
      if (c.visible && c.noticed) continue
      const age = (now - c.tick) / TICK, glimpse = c.visible && c.notice > 0.25
      if (!glimpse && age > 2.2) continue
      const on = glimpse ? 0 : Math.min(age + 0.2, 0.8), dx = (glimpse ? c.seenX : c.x + c.vx * on) - r.x, dz = (glimpse ? c.seenZ : c.z + c.vz * on) - r.z, dy = (glimpse ? c.seenY : c.y) - r.y, far = flatOf(dx, dz)
      if (far >= least || Math.abs(dy) > 2.5) continue
      // Nobody stands where they should be, or it was so close that nobody can say where: further round, the way the view turns already.
      const there = yawTo(dx, dz)
      const stares = this.stares[c.slot] = !c.visible && far < 4 && Math.abs(turnTo(hand.yaw, there)) < 0.4 ? (this.stares[c.slot] ?? 0) + 1 : 0
      const gone = !c.visible && (far < 0.7 || this.swept[c.slot] === c.tick || stares > 2 * LOOK)
      if (gone) this.swept[c.slot] = c.tick
      const yaw = gone ? hand.yaw + (this.round || 1) * 1.4 : there, pitch = gone ? 0 : Math.atan2(dy + 1.2 + r.y - ey, Math.max(1.5, far))
      if (!glimpse && this.view(ey, yaw, pitch) < Math.min(2.5, far * 0.6)) continue
      least = far; found = yaw; this.startPitch = pitch
    }
    if (found === found && Math.abs(turnTo(hand.yaw, found)) > 0.2) this.round = Math.sign(turnTo(hand.yaw, found))
    return found
  }
  private startPitch = 0; private round = 0; private readonly swept: number[] = []; private readonly stares: number[] = []

  /** Turns to where the bot wants to look, and hurries past a wall that is right in front of the eyes. */
  private look(ey: number, most?: number) {
    const { hand } = this
    if ((this.world.tick + this.r.slot) % 4 === 0) this.walled = this.view(ey, hand.yaw, hand.pitch) < 3
    hand.drift(this.gazeYaw, this.gazePitch, this.walled ? 8 : most)
  }

  /** Metres of free view in a direction, 16 at most. */
  private view(ey: number, yaw: number, pitch = 0): number {
    const { r, world } = this, flat = Math.cos(pitch) * 16
    return world.space.ray(probe, r.x, ey, r.z, r.x - Math.sin(yaw) * flat, ey + Math.sin(pitch) * 16, r.z - Math.cos(yaw) * flat, Blocks.sight).t * 16
  }

  /**
   * Whoever runs looks at the furthest place of the way that the eye reaches, up to a dozen metres ahead. Where the way turns out of sight,
   * somebody could come from there, so the view goes as far around that corner as it is open.
   */
  private lookAhead(ey: number) {
    const { r, path, world } = this, way = yawTo(this.wishX, this.wishZ)
    let seen = -1
    for (let i = 0; i < path.length; i += 3) {
      if (world.space.sees(r.x, ey, r.z, path[i], path[i + 1] + 1.5, path[i + 2])) seen = i
      else if (seen >= 0) break
    }
    const to = (i: number) => yawTo(path[i] - r.x, path[i + 2] - r.z), far = seen < 0 ? 0 : flatOf(path[seen] - r.x, path[seen + 2] - r.z)
    let yaw = far > 1.5 ? to(seen) : way
    const pitch = far > 1.5 ? Math.max(-0.45, Math.min(0.6, Math.atan2(path[seen + 1] + 1.5 - ey, far))) : 0
    const bend = seen + 3 < path.length ? Math.max(-1.2, Math.min(1.2, turnTo(yaw, to(seen + 3)))) : 0
    if (Math.abs(bend) > 0.15) for (const part of [1, 0.75, 0.5, 0.25]) if (this.view(ey, yaw + bend * part, pitch) > 4) { yaw += bend * part; break }
    if (this.view(ey, yaw, pitch) > 4) { this.gazeYaw = yaw; this.gazePitch = pitch } else this.beside(ey, yaw, bend)
  }

  /** The nearest direction with an open view, for a look that would meet a wall. `side` is where the way goes on. */
  private beside(ey: number, yaw: number, side: number) {
    let most = -Infinity
    for (let i = -5; i <= 5; i++) {
      const turn = i * 0.28, at = yaw + turn
      const worth = Math.min(10, this.view(ey, at)) - Math.abs(turn) * 2.5 - Math.abs(turnTo(this.hand.yaw, at)) * 0.8 + (side * turn > 0 ? 1 : 0)
      if (worth > most) { most = worth; this.gazeYaw = at }
    }
    this.gazePitch = 0
  }

  /** Chooses a direction with a long view, another one than before, and rather where somebody was seen or heard last. */
  private scan(ey: number) {
    const { r, world, senses } = this, from = this.gazeYaw, turn = this.random() * Math.PI
    let most = -Infinity, last: Contact | undefined
    for (const c of senses.contacts) if (c.tick > (last ? last.tick : world.tick - steps(8))) last = c
    const known = last ? yawTo(last.x - r.x, last.z - r.z) : NaN
    for (let i = 0; i < 12; i++) {
      const at = turn + i * Math.PI / 6, away = Math.abs(turnTo(this.hand.yaw, at))
      const worth = this.view(ey, at) - Math.max(0, away - 1.6) * 5 - (Math.abs(turnTo(from, at)) < 0.5 ? 5 : 0) + (Math.abs(turnTo(known, at)) < 0.5 ? 6 : 0) + this.random() * 4
      if (worth > most) { most = worth; this.gazeYaw = at }
    }
    this.gazePitch = (this.random() - 0.5) * 0.1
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
    // No shots at somebody who is still protected when they arrive.
    if (this.exempt(foe.slot, speed ? far / speed * TICK : 0)) return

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
    const steady = tool === Tool.riveter || tool === Tool.arc
    if (fire) this.fireUntil = now + (steady ? 14 : 1)
    if (now < this.fireUntil && !this.fumbles(foe, now, steady) && !this.wastes(ey, foe)) this.buttons |= Button.fire
    this.seconds2(foe, far, off, size, now)
  }

  /** Beginners need a moment before the first shot at somebody new, and lift the finger now and then while they keep following. */
  private fumbles(foe: Contact, now: number, steady: boolean): boolean {
    const { startle, bursts: [long, rest] } = this.skill, about = (seconds: number) => steps(seconds * (0.7 + this.random() * 0.6))
    if (startle && (this.shotAt !== foe.slot || now - this.shotSeen > steps(1.5))) { this.shotFrom = now + about(startle); this.shotAt = foe.slot; this.burstUntil = 0 }
    this.shotSeen = now
    if (now < this.shotFrom) return true
    if (!long || !steady) return false
    if (now >= this.burstUntil + this.burstRest) { this.burstUntil = now + about(long); this.burstRest = about(rest) }
    return now >= this.burstUntil
  }
  private shotAt = -1; private shotSeen = -Infinity; private shotFrom = 0; private burstUntil = 0; private burstRest = 0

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
  }

  /** What a tool promises. Beginners cannot tell how well they shoot, so they go more by what a tool is made for. */
  private likes(tool: number, far: number, grounded: boolean, bare = false): number {
    return promise(this.r, tool, far, this.skill, grounded, bare) * (suits(tool, far) ? 1 + Math.min(0.63, 1 - this.skill.combo) : 1)
  }

  private chooseTool(foe: Contact, far: number, now: number) {
    const { r, skill } = this
    if (this.orders) { this.tool = this.orders.tool; if (r.tool !== this.tool) this.cmd.tool = this.tool; return }
    if (now - this.toolAt < 100 - skill.combo * 50 || (now + r.slot) % 6) { if (r.tool !== this.tool) this.cmd.tool = this.tool; return }
    const bare = senseWeak(this.senses, foe)
    let best = r.tool, most = this.likes(r.tool, far, foe.grounded, bare) * (1.42 - skill.combo * 0.25)
    for (let t = 0; t < 5; t++) {
      if (t === r.tool) continue
      const value = this.likes(t, far, foe.grounded, bare)
      if (value > most) { most = value; best = t }
    }
    if (best !== this.tool) { this.tool = best; this.toolAt = now }
    if (r.tool !== this.tool) this.cmd.tool = this.tool
  }

  /** Nobody to shoot at. Keeps what is in the hands, unless that is empty or something much better is there. */
  private carry(now: number) {
    const { r } = this
    if (this.orders) { if (r.tool !== this.tool) this.cmd.tool = this.tool; return }
    if (now - this.toolAt < 60 || (now + r.slot) % 30) return
    this.tool = r.tool
    // Somebody who just went out of sight may be back at once.
    if (now < this.carryAt || (this.foe && now - this.foe.tick < steps(1.5))) return
    this.carryAt = now + steps(1.5 + this.random() * 3)
    let best = r.tool, most = this.likes(r.tool, 7, true) * 1.6
    for (let t = 0; t < 5; t++) {
      const value = t === r.tool ? 0 : this.likes(t, 7, true)
      if (value > most) { most = value; best = t }
    }
    if (best !== r.tool) { this.tool = this.cmd.tool = best; this.toolAt = now }
  }
  private carryAt = 0

  /**
   * Charges are for whoever does not move away: somebody who holds a place that counts, who stays behind
   * the same cover, or who just went around a corner.
   */
  private considerThrow(now: number) {
    const { r, skill, senses, world } = this
    if ((now + r.slot * 3) % 20) return
    let best = -1, slot = -1, bx = 0, by = 0, bz = 0
    for (const c of senses.contacts) {
      const age = now - c.tick, far = flatOf(c.x - r.x, c.z - r.z)
      let a = this.anchors.get(c.slot)
      if (!a || flatOf(c.x - a.x, c.z - a.z) > 2.2 || Math.abs(c.y - a.y) > 1.5) this.anchors.set(c.slot, a = { x: c.x, y: c.y, z: c.z, tick: now })
      if (age > steps(3) || c.blur > 2.5 || far < 6.5 || far > 21 || this.exempt(c.slot, 0)) continue
      const posted = this.held.some(p => flatOf(c.x - p.x, c.z - p.z) < p.radius + 1 && Math.abs(c.y - p.y) < 2.5)
      const settled = c.visible && now - a.tick > steps(1.6)
      const gone = c === this.foe && !c.visible && age > steps(0.25)
      const chance = (posted ? 0.8 : settled ? 0.5 : gone ? 0.2 : 0) * skill.tricks * (c.visible ? 0.6 : 1)
      if (chance <= best || this.random() >= chance) continue
      best = chance; slot = c.slot
      // They will not stand on the same spot, but near it.
      const ahead = posted || settled ? 0.25 : 0.6
      bx = c.x + c.vx * ahead; by = c.y; bz = c.z + c.vz * ahead
    }
    if (best < 0 || r.charges === 0 || r.chargeWait > 0 || now < this.throwRest || this.orders || !world.live) return
    this.throwRest = now + steps(1)
    this.lob = { slot, x: bx, y: by, z: bz, tries: 0, yaw: 0, pitch: 0, aside: 0, off: 99 }
  }
  /** Whether somebody else than the target of a throw is close, or has just hit. A throw takes the view away from them for up to a second. */
  private pressed(target: number): boolean {
    const { r, senses } = this, now = this.world.tick
    return senses.contacts.some(c => c.slot !== target && now - c.tick < steps(1.5) && (now - c.hurtAt < steps(0.5) || flatOf(c.x - r.x, c.z - r.z) < 10 && Math.abs(c.y - r.y) < 5))
  }
  /** Places where people stay, and where each opponent was when it last went somewhere else. */
  private held: Goal[] = []
  private readonly anchors = new Map<number, { x: number; y: number; z: number; tick: number }>()
  /** A throw that is being thought out. */
  private lob: Lob | null = null

  /** Tries ways to throw, also off a wall, and then ways like the best of them. */
  private planThrow(ey: number, now: number) {
    const { lob } = this
    if (!lob) return
    for (let i = 0; i < 2; i++) this.tryThrow(ey, lob)
    if (lob.tries < 40) return
    if (lob.off < 2.6) this.throwUntil = now + steps(1)
    else this.lob = null
  }

  private tryThrow(ey: number, lob: Lob) {
    const { r } = this, { space } = this.world, n = lob.tries++, close = n >= 24 && lob.off < 90
    const pitch = close ? lob.pitch + (this.random() - 0.5) * 0.16 : n < 24 ? -0.45 + n * 0.08 : this.random() * 1.8 - 0.45
    const aside = close ? lob.aside + (this.random() - 0.5) * 0.16 : n % 2 ? 0 : (this.random() - 0.5) * 0.9
    // The own motion goes along with it.
    const dx = lob.x - r.x, dz = lob.z - r.z, time = Math.min(1.2, flatOf(dx, dz) / Math.cos(pitch) / tools.charge.speed)
    const yaw = yawTo(dx - r.vx * 0.5 * time, dz - r.vz * 0.5 * time) + aside, off = this.missesBy(ey, yaw, pitch, lob)
    if (off < lob.off && space.sees(shot.x, shot.y + 0.15, shot.z, lob.x, lob.y + 1, lob.z)) { lob.off = off; lob.yaw = yaw; lob.pitch = pitch; lob.aside = aside }
  }

  /** A charge that is shot goes off. Whether one flies where the next shot goes, before it is of use there. */
  private wastes(ey: number, foe: Contact): boolean {
    const { r, hand } = this, flat = Math.cos(hand.pitch), ux = -Math.sin(hand.yaw) * flat, uy = Math.sin(hand.pitch), uz = -Math.cos(hand.yaw) * flat
    for (const p of this.world.projectiles) {
      if (p.kind !== 'charge') continue
      const x = p.x - r.x, y = p.y - ey, z = p.z - r.z, along = x * ux + y * uy + z * uz, far = Math.sqrt(x * x + y * y + z * z)
      if (along < 0 || far * far - along * along > 0.4 || (p.owner !== r.slot && far > 4.5)) continue
      if (Math.sqrt((p.x - foe.x) ** 2 + (p.y - foe.y - 0.9) ** 2 + (p.z - foe.z) ** 2) > 2.6) return true
    }
    return false
  }

  private missesBy(ey: number, yaw: number, pitch: number, at: { x: number; y: number; z: number }): number {
    const { r } = this
    burst(this.world.space, r, ey, yaw, pitch, shot)
    // Not at the own feet.
    if (Math.sqrt((shot.x - r.x) ** 2 + (shot.y - ey) ** 2 + (shot.z - r.z) ** 2) < tools.charge.radius + 0.6) return Infinity
    return Math.sqrt((shot.x - at.x) ** 2 + (Math.abs(shot.y - at.y - 0.6) * 0.8) ** 2 + (shot.z - at.z) ** 2)
  }

  private throwCharge(ey: number, now: number) {
    const { hand, lob, r } = this
    if (!lob) { this.throwUntil = 0; return }
    // The feet go on meanwhile, so the hand has to follow.
    lob.off = this.missesBy(ey, lob.yaw, lob.pitch, lob)
    this.tryThrow(ey, lob)
    hand.aim(lob.yaw, lob.pitch, 0, 0, 3 * DEG, 0.8)
    if (hand.off(lob.yaw, lob.pitch) > 11 * DEG || (now + r.slot) % 2 || this.missesBy(ey, hand.yaw, hand.pitch, lob) > (this.throwUntil - now < 60 ? 3.1 : 2.6)) return
    this.buttons |= Button.charge
    this.throwUntil = 0
    this.lob = null
    this.throwRest = now + steps(2 + this.random() * 3)
  }

  /** Turns the wish into the keys that fingers would hold for this view. */
  private keys() {
    const { cmd, hand, r, link, drive, crew } = this
    this.duck()
    cmd.buttons = this.buttons
    const flying = (link >= 0 || this.landing >= 0) && this.pilot.phase > 0, now = this.world.tick, held = this.keyAhead !== 0 || this.keyRight !== 0
    const wary = !flying && link < 0 && crew.routes !== null && r.grounded && r.ride < 0 && r.water < 2, look = 0.5 + flatOf(r.vx, r.vz) * 0.07
    const s = Math.sin(hand.yaw), c = Math.cos(hand.yaw)
    // Whether a pair of keys leads over an edge or into a wall.
    const safe = (f: number, k: number) => {
      if (!wary) return true
      const size = flatOf(f, k)
      return size === 0 || this.leads(crew.routes!.nav, (-s * f + c * k) / size, (-c * f - s * k) / size, look)
    }
    // Fingers do not change keys faster than this.
    if (now - this.keyAt < 7 && safe(this.keyAhead, this.keyRight)) { cmd.forward = this.keyAhead; cmd.right = this.keyRight; return }
    if (this.wishX || this.wishZ) {
      const ahead = -s * this.wishX - c * this.wishZ, right = c * this.wishX - s * this.wishZ, wish = Math.atan2(right, ahead)
      // In flight on a link only forward or back, because that is what steers.
      if (flying) keysFor(this.wishX, this.wishZ, hand.yaw, drive.face && this.risky && !r.grounded, cmd)
      // They stay where they are while that leads about the right way.
      else if (held && Math.abs(turnTo(Math.atan2(this.keyRight, this.keyAhead), wish)) < 0.58 && safe(this.keyAhead, this.keyRight)) { cmd.forward = this.keyAhead; cmd.right = this.keyRight }
      else {
        keysFor(this.wishX, this.wishZ, hand.yaw, false, cmd)
        if (!safe(cmd.forward, cmd.right)) {
          // The pair next to it may be better.
          const eighth = Math.PI / 4, near = Math.round(wish / eighth), other = (near + (wish / eighth > near ? 1 : -1)) * eighth
          const f = Math.round(Math.cos(other)), k = Math.round(Math.sin(other))
          if (safe(f, k)) { cmd.forward = f; cmd.right = k }
        }
      }
    }
    if (cmd.forward === this.keyAhead && cmd.right === this.keyRight) return
    this.keyAhead = cmd.forward; this.keyRight = cmd.right; this.keyAt = now
  }

  get stuck(): boolean { return this.stuckCount > 0 }
}

/** Without a shield, as far as one sees. */
const senseWeak = (senses: Senses, foe: Contact) => senses.shield(foe) === 0
