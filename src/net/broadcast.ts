// What the host tells everybody who only watches. Nobody confirms anything, so each message stands alone. It holds the whole world
// as it was in the last twelve steps, in pictures two steps apart that build on each other, and what happened in the last half second.
// So the picture of a viewer goes on over one lost message as if it had come, and no shot, death or sound is missing after nine.
// A viewer sees everything. Nothing in here may go to somebody who plays.
import type { GameEvent } from '../sim/types.ts'
import { steps } from '../sim/tuning.ts'
import type { World } from '../sim/world.ts'
import { Bits } from './bits.ts'
import { readEvent, writeEvent } from './events.ts'
import { anchor, blank, capture, course, earlier, inventory, pose, projectile, readProjectile, rules, stats, type Snapshot } from './snapshot.ts'

/** Steps between two messages, which makes the 20 a second that the lobby passes on, and between two pictures in one. */
export const every = 6, apart = 2
/** Pictures in a message: those since the last one, and those of the last one again. */
const pictures = 2 * every / apart
/** For so long each event is told again. */
const memory = steps(0.5)
/** The lobby passes on no more bytes than this in one message. */
export const most = 16384
const version = 0xc0
/** Nobody's own slot. */
const nobody = -1

export interface Broadcast { pictures: Snapshot[]; /** In order, up to the step of the last picture. */ events: GameEvent[] }

/** Reads or writes all but the projectiles. */
function whole(b: Bits, s: Snapshot, fields: Record<string, number>, base?: Snapshot) {
  course(b, s, base)
  s.runners.forEach((r, i) => {
    const old = base?.runners[i]
    pose(b, r, old)
    if (r.tether) for (const k of anchor) r[k] = b.delta(r[k], old?.[k], 1024)
    inventory(b, r, old)
  })
  rules(b, s, fields, base)
  s.tally.forEach((t, i) => { for (const k of stats) t[k] = b.delta(t[k], base?.tally[i][k]) })
}

const writer = new Bits(undefined, most)

/** `events` may hold more than fit. The oldest stay out then, because earlier messages had them. */
export function pack(list: readonly Snapshot[], events: readonly GameEvent[], { fields, announcements }: World['rules']): Uint8Array {
  const b = writer, last = list.at(-1)!
  b.pos = 0
  b.uint(8, version)
  b.uint(24, last.tick)
  b.uint(3, list.length)
  let base: Snapshot | undefined
  for (const s of list) {
    whole(b, s, fields, base)
    let prev = 0, count = 0
    for (const p of s.projectiles) {
      b.flag(true)
      b.delta(p.id, prev)
      projectile(b, p, earlier(base, count++, p.id), s.tick - (base?.tick ?? 0), nobody)
      prev = p.id
    }
    b.flag(false)
    base = s
  }
  for (let i = events.length - 1; i >= 0; i--) {
    // The longest event has less than 64 bytes.
    if (b.pos > (most - 64) * 8) break
    b.flag(true)
    writeEvent(b, events[i], last.tick, nobody, announcements)
  }
  b.flag(false)
  return b.packet()
}

/** Null for anything that is no message of this game. */
export function unpack(data: Uint8Array, world: World): Broadcast | null {
  if (!(data instanceof Uint8Array) || data.length > most) return null
  const b = new Bits(data)
  try {
    if (b.uint(8) !== version) return null
    const tick = b.uint(24), count = b.uint(3), { fields, announcements } = world.rules, list: Snapshot[] = []
    for (let i = 0; i < count; i++) {
      const s = blank(world, tick - (count - 1 - i) * apart), base = list.at(-1)
      whole(b, s, fields, base)
      for (let id = 0; b.flag();) readProjectile(b, s, id = b.delta(0, id), base, nobody)
      list.push(s)
    }
    const events: GameEvent[] = []
    while (b.flag()) events.push(readEvent(b, tick, announcements) as GameEvent)
    b.end()
    return count ? { pictures: list, events: events.reverse() } : null
  } catch { return null }
}

/** The side of the host. It lives only while somebody watches, and only reads the world. */
export class Broadcaster {
  private readonly list: Snapshot[] = []
  private readonly spare: Snapshot[] = []
  private events: GameEvent[] = []

  /** Call it after each step. Returns the message when one is due. */
  step(w: World): Uint8Array | undefined {
    const { announcements } = w.rules
    for (const event of w.events) {
      if (event.type !== 'map' || announcements?.includes(event.name)) this.events.push(event)
    }
    if (w.tick % apart) return
    if (this.list.length === pictures) this.spare.push(this.list.shift()!)
    this.list.push(capture(w, this.spare.pop()))
    if (w.tick % every) return
    this.events = this.events.filter(event => event.tick > w.tick - memory)
    // A world too full for a message is no reason to stop the round. The next one that fits brings the viewers back.
    try { return pack(this.list, this.events, w.rules) } catch { return }
  }
}
