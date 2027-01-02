import type { Outcome } from '../map/contract.ts'
import type { Projectile, Runner } from '../sim/types.ts'
import type { World, Tally } from '../sim/world.ts'
import { GRID, snap } from '../sim/math.ts'
import { DT, ram, strain } from '../sim/tuning.ts'
import { copyRunner, createRunner } from '../sim/runner.ts'
import { Bits } from './bits.ts'
import { kinds, readEvent, writeEvent, type Notice } from './events.ts'
import type { VisibleRunner } from './client.ts'

export const limit = 1376

/** Reserve the maximum widths of eight poses, local inventory, scores,
 * tallies and a full event. Each field or visible timer needs at most 36 bits. */
export function checkMap(w: World) {
  const { fields, state, announcements: names = [], points, teamPoints } = w.rules
  const id = w.map.id
  if (names.length > 256) throw new RangeError(id + ' exceeds 256 announcements')
  if (new Set(names).size !== names.length || names.some(name => !name)) {
    throw new RangeError(id + ' has an empty or duplicate announcement')
  }
  if (Object.keys(fields).length + w.items.length > 88) throw new RangeError(id + ' exceeds 88 fields and items combined')
  if (points.length !== w.runners.length || teamPoints.length > 2) throw new RangeError(id + ' has invalid score counts')
  for (const k in fields) {
    if (!(fields[k] > 0) || !Number.isFinite(1 / fields[k]) || !Number.isFinite(state[k] / fields[k])) {
      throw new RangeError(id + ' has invalid field ' + k)
    }
  }
}

export interface Snapshot {
  tick: number
  epoch: number
  ack: number
  rtt: number
  /** Suggested change to client command rate, per mille. */
  rate: number
  liveFrom: number
  overAt: number
  outcome: Outcome | null
  visible: number
  runners: Runner[]
  waits: number[]
  state: Record<string, number>
  points: number[]
  teamPoints: number[]
  tally: Tally[]
  projectiles: Projectile[]
  notices: Notice[]
  announcements?: readonly string[]
}

/** Only recycle a sample once all peers have retired it as a possible baseline. */
export function capture(w: World, reuse?: Snapshot): Snapshot {
  if (reuse) {
    reuse.tick = w.tick
    reuse.liveFrom = w.liveFrom
    reuse.overAt = w.overAt
    reuse.outcome = w.outcome
    Object.assign(reuse.state, w.rules.state)
    for (let i = 0; i < w.runners.length; i++) {
      copyRunner(w.runners[i], reuse.runners[i])
      Object.assign(reuse.tally[i], w.tally[i])
      reuse.points[i] = w.rules.points[i]
    }
    for (let i = 0; i < w.rules.teamPoints.length; i++) reuse.teamPoints[i] = w.rules.teamPoints[i]
    for (let i = 0; i < w.items.length; i++) reuse.waits[i] = w.items[i].wait
    for (let i = 0; i < w.projectiles.length; i++) {
      const p = w.projectiles[i], prior = reuse.projectiles[i]
      if (prior) {
        Object.assign(prior, p)
        // The next shot in this bucket may never have overlapped anybody.
        if (p.leaves === undefined && prior.leaves !== undefined) delete prior.leaves
      } else reuse.projectiles.push({ ...p })
    }
    reuse.projectiles.length = w.projectiles.length
    return reuse
  }
  return {
    tick: w.tick, liveFrom: w.liveFrom, overAt: w.overAt, outcome: w.outcome,
    announcements: w.rules.announcements,
    epoch: 0, ack: 0, rtt: 0, rate: 0, visible: 0,
    runners: w.runners.map(r => ({ ...r, ready: r.ready.slice(), ammo: r.ammo.slice() })),
    waits: w.items.map(i => i.wait),
    state: { ...w.rules.state }, points: w.rules.points.slice(), teamPoints: w.rules.teamPoints.slice(),
    tally: w.tally.map(t => ({ ...t })), projectiles: w.projectiles.map(p => ({ ...p })), notices: [],
  }
}

const motion = ['x', 'y', 'z', 'vx', 'vy', 'vz'] as const
const ends = ['tetherX', 'tetherY', 'tetherZ'] as const
const counters = [
  'ride', 'slideRest', 'loose', 'airborne', 'kicks', 'held', 'ramWait', 'shieldWait', 'safeLeft', 'toolNext',
  'toolWait', 'toolAltWait', 'owned', 'charges', 'chargeWait', 'respawnLeft', 'hop', 'blocked', 'landRest', 'lowRest', 'energy', 'spent',
] as const
export const stats = ['kills', 'deaths', 'damage', 'shots', 'hits', 'streak', 'best'] as const

export function pose(b: Bits, r: VisibleRunner, old: VisibleRunner | undefined) {
  r.alive = b.flag(r.alive)
  for (const k of motion) r[k] = b.delta(r[k], old?.[k], GRID)
  r.yaw = b.delta(r.yaw, old?.yaw)
  r.pitch = b.delta(r.pitch, old?.pitch)
  r.eye = b.delta(r.eye, old?.eye, GRID)
  r.low = b.flag(r.low)
  r.grounded = b.flag(r.grounded)
  r.sliding = b.flag(r.sliding)
  r.water = b.uint(2, r.water)
  r.tool = b.uint(3, r.tool)
  r.tether = b.flag(r.tether)
}

/** Where a tether holds. A picture without one does not tell, so nothing may build on what it has there. Only `own` tells always. */
export function anchor(b: Bits, r: VisibleRunner, old: VisibleRunner | undefined, own = false) {
  if (!r.tether && !own) return
  const was = own || old?.tether ? old : undefined
  for (const k of ends) r[k] = b.delta(r[k], was?.[k], GRID)
}

export function inventory(b: Bits, r: Runner, old?: Runner) {
  for (const k of counters) r[k] = b.delta(r[k], old?.[k])
  for (const k of ['kickX', 'kickZ', 'health', 'shield'] as const) r[k] = b.delta(r[k], old?.[k], GRID)
  r.jumped = b.flag(r.jumped)
  // The wait was just decoded, so both sides know when this bit exists.
  r.ramQueued = r.alive && r.ramWait > 0 && r.ramWait <= ram.buffer && b.flag(r.ramQueued)
  for (let i = 0; i < r.ready.length; i++) {
    r.ready[i] = b.delta(r.ready[i], old?.ready[i])
    r.ammo[i] = b.delta(r.ammo[i], old?.ammo[i])
  }
}

/** When the round begins, when it ended and who won it. */
export function course(b: Bits, s: Snapshot, base?: Snapshot) {
  s.liveFrom = b.delta(s.liveFrom, base?.liveFrom)
  s.overAt = b.delta(s.overAt, base?.overAt)
  if (s.overAt) {
    const winner = b.uint(4, (s.outcome?.winner ?? -1) + 1)
    s.outcome = { winner: winner ? winner - 1 : null }
  }
}

/** What everybody may know of the rules: the numbers of the map, the score and the items. */
export function rules(b: Bits, s: Snapshot, fields: Record<string, number>, base?: Snapshot) {
  for (const k in fields) s.state[k] = b.delta(s.state[k], base?.state[k], 1 / fields[k])
  for (let i = 0; i < s.points.length; i++) s.points[i] = b.delta(s.points[i], base?.points[i], GRID)
  for (let i = 0; i < s.teamPoints.length; i++) s.teamPoints[i] = b.delta(s.teamPoints[i], base?.teamPoints[i], GRID)
  for (let i = 0; i < s.waits.length; i++) {
    if (!b.flag(s.waits[i] >= 0)) { s.waits[i] = -1; continue }
    const predicted = base ? Math.max(0, base.waits[i] + base.tick - s.tick) : 0
    s.waits[i] = b.delta(s.waits[i], predicted)
  }
}

function state(b: Bits, s: Snapshot, self: number, fields: Record<string, number>, base?: Snapshot) {
  s.ack = b.uint(24, s.ack)
  s.rtt = b.uint(12, s.rtt)
  s.rate = b.uint(8, s.rate + 128) - 128
  course(b, s, base)
  s.visible = b.uint(8, s.visible)
  if (!(s.visible & (1 << self))) throw new RangeError('Missing local state')
  for (let i = 0; i < s.runners.length; i++) {
    if (!(s.visible & (1 << i))) continue
    const r = s.runners[i], prev = base && (base.visible & (1 << i)) ? base.runners[i] : undefined
    pose(b, r, prev)
    anchor(b, r, prev, i === self)
    if (i === self) inventory(b, r, prev)
    else {
      // Only whether the body can be contacted, and how strained a shield looks. The timer and the numbers stay private.
      const protectedNow = b.flag(r.safeLeft > 0), level = b.uint(3, strain.of(r.shield))
      if (b.reading) { r.safeLeft = Number(protectedNow); r.shield = strain.shield(level) }
    }
  }
  rules(b, s, fields, base)
  for (let i = 0; i < s.tally.length; i++) {
    // Kills and deaths are public announcements. Never delta a fresh combat
    // total against a private value that this listener could not have had.
    const known = s.overAt || (s.visible & (1 << i))
    const was = base && (base.overAt || (base.visible & (1 << i)))
    for (const k of stats) {
      const announced = k === 'kills' || k === 'deaths'
      if (!announced && !known) {
        if (b.reading) s.tally[i][k] = base?.tally[i][k] ?? 0
        continue
      }
      s.tally[i][k] = b.delta(s.tally[i][k], announced || was ? base?.tally[i][k] : 0)
    }
  }
}

export function projectile(b: Bits, p: Projectile, old: Projectile | undefined, age: number, self: number) {
  // Most long-lived rivets are pinned to masonry. The ID and one bit suffice
  // while nothing but age changes. A Ram can dislodge one between snapshots.
  if (old?.stuck === -2 && b.flag(p.stuck === -2 && p.owner === old.owner && p.seq === old.seq &&
      p.age === old.age + age && p.x === old.x && p.y === old.y && p.z === old.z)) {
    if (b.reading) { Object.assign(p, old); p.age += age }
    return
  }
  p.owner = b.uint(3, p.owner)
  p.kind = kinds[b.uint(3, kinds.indexOf(p.kind))]
  p.index = b.uint(4, p.index)
  if (p.owner === self) p.seq = b.delta(p.seq, old?.owner === self ? old.seq : -1)
  // 0 is masonry, 1 is flight, 2..9 are the eight runners. A shot leaving
  // several runners only tells this one whether it still passes through them.
  const leavingSelf = 10, bit = 1 << self
  const leaving = p.stuck === -1 && ((p.leaves ?? 0) & bit) !== 0
  const attachment = b.uint(4, leaving ? leavingSelf : p.stuck + 2)
  if (attachment === leavingSelf) {
    if (p.owner === self) throw new RangeError('Projectile leaving its owner')
    if (b.reading) p.leaves = bit
    p.stuck = -1
  } else p.stuck = attachment - 2
  p.age = b.delta(p.age, old ? old.age + age : 0)
  p.bounces = b.delta(p.bounces, old?.bounces)
  for (const k of ['x', 'y', 'z'] as const) {
    const v = `v${k}` as const
    const expected = old ? old[k] + (old.stuck === -1 ? snap(old[v] * DT) * age : 0) : 0
    p[k] = b.delta(p[k], expected, GRID)
    p[v] = b.delta(p[v], old?.[v], GRID)
  }
  if (p.stuck >= 0) {
    for (const k of ['ox', 'oy', 'oz'] as const) p[k] = b.delta(p[k], old?.stuck === p.stuck ? old[k] : 0, GRID)
  }
}

// Usually the same index, with a bounded scan when a launch, removal or
// visibility change moved it. No transient map of ID/object pairs per packet.
export function earlier(base: Snapshot | undefined, index: number, id: number) {
  if (!base) return
  const list = base.projectiles
  if (list[index]?.id === id) return list[index]
  for (const p of list) if (p.id === id) return p
}

// Packing is synchronous. packet() hands the transport a separate sized copy.
const writer = new Bits()

/** A baseline contains exactly the entities sent to this recipient. Leave room for fresh events. */
export function packSnapshot(s: Snapshot, self: number, fields: Record<string, number>, base?: Snapshot,
  extra?: Notice): Uint8Array {
  const b = writer
  b.pos = 0
  b.uint(8, 0xd2)
  b.uint(16, s.epoch)
  b.uint(24, s.tick)
  b.uint(24, base?.tick)
  state(b, s, self, fields, base)
  const budget = (s.notices.length ? limit - 280 : limit - 1) * 8
  let prev = 0, count = 0
  for (const p of s.projectiles) {
    const mark = b.pos
    b.flag(true)
    b.delta(p.id, prev)
    projectile(b, p, earlier(base, count, p.id), s.tick - (base?.tick ?? 0), self)
    if (b.pos > budget) { b.pos = mark; break }
    prev = p.id
    count++
  }
  s.projectiles.length = count
  b.flag(false)
  prev = count = 0
  // An early copy gets only the space left by visible projectiles and due events.
  if (extra) s.notices.push(extra)
  for (const n of s.notices) {
    if (n.event.type === 'map' && !s.announcements?.includes(n.event.name)) continue
    const mark = b.pos
    b.flag(true)
    b.delta(n.id, prev)
    writeEvent(b, n.event, s.tick, self, s.announcements)
    if (b.pos + 1 > limit * 8) { b.pos = mark; break }
    prev = n.id
    s.notices[count] = n
    count++
  }
  s.notices.length = count
  b.flag(false)
  if (b.pos > limit * 8) throw new RangeError('Map state exceeds snapshot budget')
  return b.packet()
}

/** To read a picture into. */
export const blank = (world: World, tick: number, epoch = 0): Snapshot => ({
  epoch, tick, liveFrom: 0, overAt: 0, outcome: null, visible: 0, ack: 0, rtt: 0, rate: 0,
  runners: world.runners.map(r => createRunner(r.slot, r.team)), waits: Array(world.items.length),
  state: {}, points: Array(world.rules.points.length), teamPoints: Array(world.rules.teamPoints.length),
  tally: world.runners.map(() => ({ kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0, best: 0 })),
  projectiles: [], notices: [],
})

/** Reads one projectile into place. Throws on one that cannot be. */
export function readProjectile(b: Bits, s: Snapshot, id: number, base: Snapshot | undefined, self: number) {
  const p: Projectile = { id, owner: 0, kind: 'rivet', index: 0, seq: -1, age: 0, bounces: 0, stuck: -1,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ox: 0, oy: 0, oz: 0 }
  projectile(b, p, earlier(base, s.projectiles.length, id), s.tick - (base?.tick ?? 0), self)
  if (!p.kind || !s.runners[p.owner] || p.stuck >= s.runners.length) throw new RangeError('Unknown projectile')
  s.projectiles.push(p)
}

export function unpackSnapshot(data: Uint8Array, self: number, world: World, history: Map<number, Snapshot>): Snapshot | null {
  if (!(data instanceof Uint8Array) || data.length > limit || data.length < 16) return null
  const b = new Bits(data)
  if (b.uint(8) !== 0xd2) return null
  const epoch = b.uint(16), tick = b.uint(24), from = b.uint(24)
  const base = history.get(from)
  if (!tick || (from && (!base || base.epoch !== epoch || from >= tick || ((tick - from) & 1)))) return null
  const s = blank(world, tick, epoch)
  state(b, s, self, world.rules.fields, base)
  let prev = 0
  while (b.flag()) {
    const id = b.delta(0, prev)
    readProjectile(b, s, id, base, self)
    prev = id
  }
  prev = 0
  while (b.flag()) {
    const id = b.delta(0, prev)
    s.notices.push({ id, event: readEvent(b, tick, world.rules.announcements), retry: 0 })
    prev = id
  }
  b.end()
  return s
}
