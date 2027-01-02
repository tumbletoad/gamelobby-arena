import type { GameEvent, Runner } from '../sim/types.ts'
import type { World } from '../sim/world.ts'
import { eyeHeight } from '../sim/move.ts'
import { strain, TICK, vitals } from '../sim/tuning.ts'
import { turnTo } from './hand.ts'
import type { Ability } from './skill.ts'

// What a bot knows about the others: only what a player in its place could see or hear.

export interface Contact {
  slot: number
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  low: boolean; grounded: boolean
  /** Where it stood at the last look that reached it. Also known of somebody who is not noticed yet. */
  seenX: number; seenY: number; seenZ: number
  /** Step at which this was true, or -Infinity. */
  tick: number
  /** Size of the area it may be in. 0 when seen. */
  blur: number
  /** In view with nothing between. */
  visible: boolean
  /** Seen for long enough to act on. */
  noticed: boolean
  /** Attention, from 0 to 1. */
  notice: number
  /** Step at which the current view of it began. */
  since: number
  /** Its shield broke in front of us at this step. */
  brokeAt: number
  /** Its shield as its cracks show it, and the step at which they did. */
  shield: number
  shieldAt: number
  /** What our hits took from the body lately, and the step of the last one. */
  dealt: number
  dealtAt: number
  /** It hurt us at this step. */
  hurtAt: number
}

export interface Sound { tick: number; slot: number; x: number; y: number; z: number; reach: number }

const KEEP = 64
interface Moment { x: Float32Array; y: Float32Array; z: Float32Array; vx: Float32Array; vy: Float32Array; vz: Float32Array; low: Uint8Array; grounded: Uint8Array }

/** Metres at which a sound is still noticed on open ground. */
const loud: Partial<Record<GameEvent['type'], number>> = {
  fire: 42, explode: 55, ram: 30, land: 15, jump: 9, slide: 13, kick: 13, pickup: 18, throw: 12, bounce: 12, splash: 22, tether: 22, death: 30, 'shield-break': 26,
}

/** What happened to everybody, remembered for a moment. Shared by all bots of a world. */
export class Watch {
  readonly world: World
  private readonly past: Moment
  private readonly count: number
  /** Sounds of the last step. */
  sounds: Sound[] = []
  /** Step at which each runner was last protected. */
  readonly safeAt: Float64Array
  private readonly stride: Float32Array

  constructor(world: World) {
    this.world = world
    const n = this.count = world.runners.length
    const f = () => new Float32Array(n * KEEP), b = () => new Uint8Array(n * KEEP)
    this.past = { x: f(), y: f(), z: f(), vx: f(), vy: f(), vz: f(), low: b(), grounded: b() }
    this.stride = new Float32Array(n)
    this.safeAt = new Float64Array(n).fill(-Infinity)
  }

  step(): void {
    const { world, past, count } = this, k = world.tick % KEEP
    this.sounds = []
    for (const r of world.runners) {
      const i = r.slot * KEEP + k
      if (r.safeLeft > 0) this.safeAt[r.slot] = world.tick
      past.x[i] = r.x; past.y[i] = r.y; past.z[i] = r.z
      past.vx[i] = r.vx; past.vy[i] = r.vy; past.vz[i] = r.vz
      past.low[i] = r.low ? 1 : 0; past.grounded[i] = r.grounded ? 1 : 0
      if (!r.alive || !r.grounded || r.low) continue
      const speed = Math.sqrt(r.vx * r.vx + r.vz * r.vz)
      if (speed < 3) continue
      this.stride[r.slot] += speed / TICK
      if (this.stride[r.slot] > 2.4) { this.stride[r.slot] = 0; this.sounds.push({ tick: world.tick, slot: r.slot, x: r.x, y: r.y, z: r.z, reach: 14 }) }
    }
    for (const e of world.events) {
      const reach = loud[e.type]
      if (!reach || e.slot < 0 || e.slot >= count) continue
      const r = world.runners[e.slot]
      // An explosion tells where it was, not who set it off.
      if (e.type === 'explode' || e.type === 'bounce' || e.type === 'death' || e.type === 'shield-break') continue
      this.sounds.push({ tick: world.tick, slot: e.slot, x: r.x, y: r.y, z: r.z, reach: e.type === 'fire' && e.tool === 2 ? 26 : reach })
    }
  }

  /** Where somebody was at a look a number of steps ago, or some steps `on` from there, on a straight line to where the next look found them. */
  recall(slot: number, back: number, on: number, out: Contact): void {
    const { past, world } = this, part = on / LOOK
    const a = slot * KEEP + (world.tick - back + KEEP * 4) % KEEP, b = on ? slot * KEEP + (world.tick - back + LOOK + KEEP * 4) % KEEP : a
    const between = (of: Float32Array) => of[a] + (of[b] - of[a]) * part
    out.x = between(past.x); out.y = between(past.y); out.z = between(past.z)
    out.vx = between(past.vx); out.vy = between(past.vy); out.vz = between(past.vz)
    out.low = past.low[a] === 1; out.grounded = past.grounded[a] === 1
  }
}

const HALF_WIDE = 52 / 180 * Math.PI, HALF_HIGH = 34 / 180 * Math.PI
/** Steps between two looks at the same runner. */
export const LOOK = 6

export class Senses {
  readonly contacts: Contact[]
  private readonly watch: Watch
  private readonly me: Runner
  private readonly skill: Ability
  private readonly random: () => number
  private readonly late: { at: number; sound: Sound }[] = []

  constructor(watch: Watch, me: Runner, skill: Ability, random: () => number) {
    this.watch = watch; this.me = me; this.skill = skill; this.random = random
    this.contacts = watch.world.runners.map(r => ({
      slot: r.slot, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, seenX: 0, seenY: 0, seenZ: 0, low: false, grounded: true, tick: -Infinity, blur: 0,
      visible: false, noticed: false, notice: 0, since: 0, brokeAt: -Infinity, shield: vitals.shield, shieldAt: -Infinity, dealt: 0, dealtAt: -Infinity, hurtAt: -Infinity,
    }))
  }

  forget(): void {
    for (const c of this.contacts) this.lose(c)
    this.late.length = 0
  }

  /** Nothing of an old life says where the next one is, not even a glimpse that nobody had noticed yet. */
  private lose(c: Contact) {
    c.tick = -Infinity; c.visible = c.noticed = false; c.notice = 0; c.dealt = 0; c.brokeAt = c.shieldAt = c.hurtAt = c.dealtAt = -Infinity
  }

  private gone(slot: number) {
    this.lose(this.contacts[slot])
    for (let i = this.late.length; i--;) if (this.late[i].sound.slot === slot) this.late.splice(i, 1)
  }

  /** One step. `yaw` and `pitch` are where the bot looks. */
  step(yaw: number, pitch: number): void {
    const { watch, me, skill } = this, { world } = watch, now = world.tick
    // A new round puts everybody somewhere else in one step, and nobody is seen dead before.
    for (const e of world.events) if (e.type === 'spawn' && e.tick === now && e.slot !== me.slot) this.gone(e.slot)
    for (const other of world.runners) {
      if (other === me || !world.enemies(me, other)) continue
      const c = this.contacts[other.slot]
      if (!other.alive) {
        // Everybody reads who fell.
        this.gone(other.slot)
        continue
      }
      const phase = other.slot + me.slot * 2
      if ((now + phase) % LOOK === 0) {
        this.look(other, c, yaw, pitch, now)
        // Only the look itself sees the cracks. What happens to a shield until the next one may happen behind cover.
        if (c.visible && c.noticed) { c.shield = strain.shield(strain.of(other.shield)); c.shieldAt = now }
      }
      if (c.visible && c.noticed) {
        // Followed with the delay of the eye and the hand. Only what a look has reached is known, and every look since `since` has. What was between two looks stays unknown.
        const back = Math.min(Math.round(skill.lag * TICK), now - c.since), on = (now - back + phase) % LOOK
        watch.recall(other.slot, back + on, on, c)
        c.tick = now; c.blur = 0
      }
      if (now - c.dealtAt > 5 * TICK) c.dealt = 0
    }
    this.listen(now)
    this.feel(now, yaw, pitch)
  }

  /** Whether the eyes have somebody before them in this step, how far off and how far beside the middle. All that a bot sees of others goes by this. */
  private glance(other: Runner, yaw: number, pitch: number) {
    const { me } = this, { space } = this.watch.world
    const ex = me.x, ey = me.y + eyeHeight(me), ez = me.z
    const dx = other.x - ex, dy = other.y + other.eye * 0.74 - ey, dz = other.z - ez
    const flat = Math.sqrt(dx * dx + dz * dz), far = Math.sqrt(flat * flat + dy * dy)
    const aside = Math.abs(turnTo(yaw, Math.atan2(-dx, -dz))), above = Math.abs(Math.atan2(dy, flat) - pitch)
    let visible = (aside < HALF_WIDE || flat < 0.6) && above < HALF_HIGH
    if (visible) {
      visible = space.sees(ex, ey, ez, other.x, other.y + other.eye * 0.7, other.z) ||
        space.sees(ex, ey, ez, other.x, other.y + other.eye, other.z)
    }
    return { visible, far, aside }
  }

  private look(other: Runner, c: Contact, yaw: number, pitch: number, now: number) {
    const { skill } = this, { visible, far, aside } = this.glance(other, yaw, pitch)
    if (visible && !c.visible) c.since = now
    c.visible = visible
    if (visible) {
      c.seenX = other.x; c.seenY = other.y; c.seenZ = other.z
      const known = now - c.tick < 1.5 * TICK
      // What stands far off, at the edge of view or still is noticed later.
      const motion = Math.sqrt(other.vx * other.vx + other.vz * other.vz)
      let time = skill.reaction * (1 + aside / HALF_WIDE * 0.7 + Math.max(0, far - 18) / 40) * (motion < 2 ? 1.25 : 1)
      if (known) time *= 0.45
      // Whoever fills a good part of the picture catches the eye much sooner. No eye needs less than 0.2 s for that.
      if (far < 5) time = Math.max(Math.min(time, 0.2), time * Math.max(0.35, far / 5))
      c.notice = Math.min(1.2, c.notice + LOOK / TICK / time)
      if (c.notice >= 1) c.noticed = true
    } else {
      c.notice = Math.max(0, c.notice - LOOK / TICK / 0.5)
      if (c.notice < 0.4) c.noticed = false
    }
  }

  private listen(now: number) {
    const { me, watch, skill } = this, { world } = watch
    for (const s of watch.sounds) {
      const other = world.runners[s.slot]
      if (other === me || !world.enemies(me, other)) continue
      const dx = s.x - me.x, dy = (s.y - me.y) * 1.6, dz = s.z - me.z
      const far = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (far > s.reach) continue
      const c = this.contacts[s.slot]
      if (c.visible && c.noticed) continue
      // Walls muffle.
      if (far > s.reach * 0.5 && !world.space.sees(me.x, me.y + 1.5, me.z, s.x, s.y + 1.2, s.z)) continue
      this.late.push({ at: now + Math.round((skill.reaction + 0.05) * TICK * (0.8 + this.random() * 0.5)), sound: s })
    }
    while (this.late.length && this.late[0].at <= now) {
      const { sound: s } = this.late.shift()!
      const c = this.contacts[s.slot]
      if (c.visible && c.noticed || s.tick < c.tick || !world.runners[s.slot].alive) continue
      const dx = s.x - me.x, dz = s.z - me.z, far = Math.sqrt(dx * dx + dz * dz)
      const blur = 0.6 + far * (0.2 - 0.11 * skill.timing)
      c.x = s.x + (this.random() - 0.5) * 2 * blur; c.y = s.y; c.z = s.z + (this.random() - 0.5) * 2 * blur
      c.vx = c.vy = c.vz = 0
      c.low = false; c.grounded = true
      c.tick = s.tick; c.blur = blur
    }
  }

  /** Hits tell where they came from, and what one's own hits did. */
  private feel(now: number, yaw: number, pitch: number) {
    const { me, watch } = this, { world } = watch
    // The last look can be older than this step, and what happens to a shield shows only on somebody in sight now.
    const shows = (slot: number) => slot !== me.slot && this.contacts[slot].visible && this.contacts[slot].noticed && this.glance(world.runners[slot], yaw, pitch).visible
    for (const e of world.events) {
      if (e.type === 'hit') {
        if (e.slot === me.slot && e.attacker >= 0 && e.attacker !== me.slot) {
          const c = this.contacts[e.attacker], by = world.runners[e.attacker]
          c.hurtAt = now
          // Like the red arrow of a player: it points at somebody in the open, also behind one's back. What comes from behind a wall gives nobody away.
          if (!(c.visible && c.noticed) && by.alive && world.space.shows(me, by)) {
            const far = Math.sqrt((by.x - me.x) ** 2 + (by.z - me.z) ** 2), blur = 1 + far * 0.2
            c.x = by.x + (this.random() - 0.5) * 2 * blur; c.y = by.y; c.z = by.z + (this.random() - 0.5) * 2 * blur
            c.vx = c.vy = c.vz = 0
            c.tick = now; c.blur = blur
          }
        } else if (e.attacker === me.slot && e.slot !== me.slot) {
          const c = this.contacts[e.slot]
          const through = e.broke && shows(e.slot) ? e.through ?? 0 : 0
          c.dealt += e.shield ? 0 : e.broke ? through : e.amount; c.dealtAt = now
          // Every hit tells whether there is still a shield, also behind a wall.
          if (!e.shield) { c.shield = 0; c.shieldAt = now }
        }
      } else if (e.type === 'shield-break' && shows(e.slot)) this.contacts[e.slot].brokeAt = now
      else if (e.type === 'shield-return' && shows(e.slot)) this.contacts[e.slot].brokeAt = -Infinity
    }
  }

  /** What a friend sees, told a moment later. */
  told(c: Contact, now: number): void {
    const mine = this.contacts[c.slot]
    if (mine.visible && mine.noticed || c.tick - TICK <= mine.tick) return
    mine.x = c.x + (this.random() - 0.5) * 4; mine.y = c.y; mine.z = c.z + (this.random() - 0.5) * 4
    mine.vx = mine.vy = mine.vz = 0
    mine.tick = now - TICK; mine.blur = 4
  }

  /** Rough shield of an opponent. What was seen counts for as long as a broken one stays off. */
  shield(c: Contact): number { return this.watch.world.tick - c.shieldAt < vitals.off + 0.5 * TICK ? c.shield : vitals.shield }

  /** Rough health and shield left of an opponent, from what was seen and from the own hits on the body. */
  left(c: Contact): number { return this.shield(c) + Math.max(6, vitals.health - c.dealt) }
}
