// Which way leads up, for somebody who stands a floor or more below what they need, and how to walk there. panel.ts puts a sign there.
import type { Runner } from '../../src/sim/types.ts'
import { move } from '../../src/sim/tuning.ts'
import { bridge, crown, deck, head, rake, shaft, sump, weight, winch } from './plan.ts'

/** A slope from one floor to the next one: along s at one u, or along u at one s. */
export interface Way {
  name: 'ramp' | 'stair' | 'back ramp'
  /** 0 is Ember's half. */
  side: 0 | 1
  foot: readonly [number, number, number]
  top: readonly [number, number, number]
}
/** What is needed: the winch, or the bridge while everybody climbs. */
export type Need = 'winch' | 'bridge'

const { wall, edge, rear, end, side: far, pit } = shaft, front = (wall + edge) / 2, back = (rear + end) / 2
/** One half, as u, y and s. The ramps of layout.ts in two parts, each with a landing at its end. */
const half: [Way['name'], [number, number, number], [number, number, number]][] = [
  ['ramp', [front, sump, rake.foot], [front, winch, rake.landing]],
  // Its end lies beside the tower, for straight ahead the floor is open, and whoever hops up there would fall back into the pit.
  ['ramp', [front, winch, -rake.landing], [wall + 0.6, head, -rake.foot]],
  ['stair', [9.4, sump, 12.4], [0.4, winch, 12.4]],
  ['back ramp', [back, sump, rake.foot], [back, winch, rake.landing]],
  ['back ramp', [back, winch, -rake.landing], [back, head, -rake.foot]],
]
export const ways: readonly Way[] = ([0, 1] as const).flatMap(side => {
  const at = ([u, y, s]: [number, number, number]) => side ? [u, y, -s] as const : [-u, y, s] as const
  return half.map(([name, foot, top]) => ({ name, side, foot: at(foot), top: at(top) }))
})

const gone = (x: number, z: number, x2: number, z2: number) => Math.hypot(x2 - x, z2 - z)
type Spot = readonly [x: number, z: number]
type Box = readonly [u: number, u2: number, s: number, s2: number]

/**
 * A floor from above, with one goal on it. A sign is seen through walls, so one that hangs over the goal leads whoever walks straight at it into a wall
 * or an opening. `shut` is what nobody walks through or over, on both halves, and `stops` are the places to turn at.
 */
class Floor {
  private readonly shut: Box[]
  private readonly stops: Spot[]
  /** How far it is from every stop to the goal. */
  private readonly rest: number[]
  private readonly goal: Spot
  private kept = -1
  /** Set by `look`: where to walk, and how far it is in all. */
  to: Spot
  long = 0

  constructor(goal: Spot, shut: Box[], stops: Spot[]) {
    this.goal = this.to = goal
    this.shut = [-1, 1].flatMap(k => shut.map(([a, b, c, d]): Box => k > 0 ? [a, b, -d, -c] : [-b, -a, c, d]))
    const list = this.stops = [-1, 1].flatMap(k => stops.map(([u, s]): Spot => [u * k, -s * k]))
    const rest = this.rest = list.map(([x, z]) => this.open(x, z, goal) ? gone(x, z, ...goal) : Infinity)
    const pairs = list.flatMap(([x, z], i) => list.flatMap((to, j) => i !== j && this.open(x, z, to) ? [[i, j, gone(x, z, ...to)] as const] : []))
    for (let changed = true; changed;) { changed = false; for (const [i, j, way] of pairs) if (way + rest[j]! < rest[i]! - 1e-6) { rest[i] = way + rest[j]!; changed = true } }
  }

  /** Whether one can walk straight from here to there, with room to both sides. Whoever stands close to a wall already may come no closer, and a box does not count for whoever is on it. */
  private open(x: number, z: number, [x2, z2]: Spot, need = 0.6): boolean {
    for (const [a, b, c, d] of this.shut) {
      if (x > a && x < b && z > c && z < d) continue
      const room = Math.max(0, Math.min(need, Math.max(a - x, x - b, c - z, z - d) - 0.02))
      // The part of the way that lies between the two sides of the box, first along x and then along z.
      let from = 0, to = 1
      if (x === x2) { if (x <= a - room || x >= b + room) continue } else {
        const one = (a - room - x) / (x2 - x), two = (b + room - x) / (x2 - x)
        from = Math.max(from, Math.min(one, two)); to = Math.min(to, Math.max(one, two))
      }
      if (z === z2) { if (z <= c - room || z >= d + room) continue } else {
        const one = (c - room - z) / (z2 - z), two = (d + room - z) / (z2 - z)
        from = Math.max(from, Math.min(one, two)); to = Math.min(to, Math.max(one, two))
      }
      if (from < to) return false
    }
    return true
  }

  look(x: number, z: number): this {
    this.long = gone(x, z, ...this.goal); this.to = this.goal
    // What was shown a moment ago stays until something really is in between, or the sign would jump to and fro beside a corner.
    if (this.open(x, z, this.goal, this.kept === -1 ? 0.41 : 0.6)) { this.kept = -1; return this }
    let best = -1, least = Infinity
    // A way as narrow as a runner counts a metre more than one with an arm's length to each side. If there is neither, at least the right direction.
    for (const needs of [[0.6, 0.41], [0]]) if (best < 0) for (let i = 0; i < this.stops.length; i++) {
      const at = this.stops[i]!, near = gone(x, z, at[0], at[1])
      // Whoever is at a stop goes on.
      if (near < 0.5) continue
      // A stop is reached a step before it, and whoever stands between two ways keeps the one they have.
      const long = near + this.rest[i]! + (near < 1 ? 1 : i === this.kept ? -1.5 : 0)
      if (long >= least) continue
      const narrow = needs.findIndex(need => this.open(x, z, at, i === this.kept ? Math.min(need, 0.41) : need))
      if (narrow >= 0 && long + narrow < least) { least = long + narrow; best = i }
    }
    this.kept = best
    if (best >= 0) { this.to = this.stops[best]!; this.long = least }
    return this
  }
}

const hole: Box = [weight.u - 1.8, weight.u + 1.8, weight.s - 1.8, weight.s + 1.8]
const both = (list: Spot[]) => list.flatMap(([u, s]): Spot[] => s ? [[u, s], [u, -s]] : [[u, s]])
/** What stands on a deck, and where one walks between it. */
const cargo: Box[] = [[18.4, 20.6, 3.4, 5.8], [19.6, 21.4, 8.2, 10], [23.3, 24.7, 5.2, 7.6], [27.2, 29.4, 5, 8.2]].flatMap(([a, b, c, d]): Box[] => [[a!, b!, c!, d!], [a!, b!, -d!, -c!]]).concat([[28.8, 30.2, -1.6, 1.6]])
const aisles = both([[17.7, 0], [17.7, 7], [17.7, 9.3], [22, 2.6], [22.2, 7], [26, 3], [26, 8.9], [30.6, 3.3], [30.4, 9]])

/** The sump: its piers, the pump, the stairs and the ramps. */
const below: Box[] = [
  [2, 6.4, 2, 6.2], [2, 6.4, -6.2, -2], [weight.u - 1.5, weight.u + 1.5, weight.s - 1.5, weight.s + 1.5], [8.9, 11.5, -11.3, -8.7], [0.4, 9.4, 10.8, far],
  [wall, edge, rake.landing, 10.4], [15.4, 16.2, -12.2, -11.4], [edge, rear, -pit, pit], [edge, end, -far, -pit], [rear, end, -pit, 10.4],
]
const beside: Spot[] = [
  [0, 0], [0, 8.4], [7.25, 0], [9, 4.4], [9, 8.6], [4.2, 8.4], [4.2, -8.4], [7.7, -7.8], [7.25, -4.4], [7.6, -12.4], [12.6, -12.8], [13, -8], [13.4, -4.4], [13.6, 0], [10.8, 9.8], [10.8, 11.6], [17.4, 12.2], [30.8, 12.2], [back, 11.8],
]
/** The floor of the winch with the landings and the decks before it. */
const walls: Box[] = [
  [wall - 0.6, wall, rake.landing, 7.2], [wall - 0.6, wall, 10.4, far], [wall - 0.6, wall, -far, -10.4], [wall - 0.6, wall, -7.2, -rake.landing], [7, 7.8, 2.4, 6.8], [7, 7.8, -6.8, -2.4], [0, 7.8, 6, 6.8], [4.6, wall, -6.8, -6], [0, 1, -6.8, -6],
  hole, [5, 6.8, -10.6, -8.2], [3.4, 4.8, 3.2, 4.6], [0.4, 6.6, 10.8, far], [wall, edge + 0.6, rake.landing, far], [wall, edge + 0.6, -far, -rake.landing - 1], ...cargo,
]
const doors: Spot[] = [
  [9.6, 0], [6, 0], [2.6, 0], [2.6, -4], [1, 3.8], [1, -3.8], [9.6, 4.6], [9.6, 8.4], [2.8, -5], [2.8, -7.6], [3.6, -9.4], [3.6, -12.4], [8.4, -7.5], [8.4, -12.3], [0, 8.8], [front, 0], ...aisles,
]
const housing: Box[] = [[0, 1.7, -1.7, 1.7], [0, 0.7, -2.7, 2.7]]
/** The head with the shelf beside each deck: the well, the holes, the drums and the steps. In front of the tower is nothing to stand on. */
const above: Box[] = [
  [0, bridge.long, -5.2, 5.2], hole, [0, 3.8, -12.4, -8.2], [5.6, 7.6, 7.6, 8.8], [1.6, 5.2, 7.6, 11.6], [wall - 0.4, wall, 4.5, 11], [wall, edge, 1.4 - rake.foot, far], [13.2, edge, -far, -12.4],
  [deck.u - deck.long, deck.u + deck.long - 0.4, 0.5 - deck.wide, deck.wide - 0.5], [deck.u - 1.4, deck.u + 1.4, -12.4, -pit], [rear, rear + 1.6, -13.4, -pit - 0.2],
]
const around: Spot[] = [
  [6.7, -7.3], [6.7, 6.3], [0, 6.4], [4.6, -6.6], [9.4, 7.8], [6.4, 10], [6.4, 12.8], [4.9, -13.2], [0, 13.2], [11, -11.7], [17.4, -11.7], [21.4, -13.1], [26.6, -13.1], [30.4, -11.2], [31.3, -10.1], [34.2, -10],
]

/** To every foot of a way: over the sump, or over the floor of the winch. */
const feet = new Map(ways.map(w => [w, w.foot[1] === sump ? new Floor([w.foot[0] * (w.name === 'stair' ? 1.08 : 1), w.foot[2]], below, beside) : w.name === 'ramp' ? new Floor([w.foot[0], w.foot[2]], [...walls, ...housing], doors) : null]))
const wheel = new Floor([0, 0], walls, doors), ends = [-1, 1].map(k => new Floor([(bridge.long + 1.4) * k, 0], above, around))
/** Down the well, to the free side of the housing. */
const falls = [-1, 1].map(k => new Floor([2.8 * k, 3.8 * k], above.slice(1), around))
const middle: Spot = [0, 0]

/** Along an aisle to the slot in its roof. */
const slots = [-1, 1].map(k => new Floor([-3.4 * k, 9.6 * k], walls, doors))
/** Where the tower is open above whoever is on the floor of the winch: the slot over an aisle, or the nearest place inside the rim of the well that the bridge does not cover. */
function opening(x: number, y: number, z: number): Spot {
  // With the head over the ceiling one holds on to the rim, and climbs over it as soon as the water is there.
  const over = y > winch + 2.5, k = Math.sign(z) || 1
  if (Math.abs(z) > 6.4) return over ? [x, 6.4 * k] : slots[+(z > 0)]!.look(x, z).to
  // The counterweight has sunk by then, and leaves its hole over the gate room.
  if (Math.abs(x) > 7.4) return over ? [x, 0] : [weight.u * Math.sign(x), -weight.s * Math.sign(x)]
  const long = bridge.long - 1.2, wide = 5.2 - 1.2, u = Math.min(long, Math.abs(x)), s = Math.max(bridge.wide + 0.8, Math.min(wide, Math.abs(z))), end = long - u < wide - s
  if (over && Math.abs(z) > bridge.wide + 0.4) return end ? [(bridge.long + 1.4) * Math.sign(x), z] : [x, 6.4 * k]
  return [(end ? long : u) * (x < 0 ? -1 : 1), (end ? s : wide) * k]
}

/**
 * How high the feet of a swimmer may be, with a metre more for every ten that are left, because the water rises a metre while one swims ten. Under the doors
 * they pass up to 1.6 m over the floor, and the way counts to the foot of the ramp behind the last one. The window over the lower ramp is lower and has nothing behind it.
 * A few tenths more or less make no difference.
 */
const late = 2.2, sill = 1.3
/** Over the ground, and high enough to be seen past somebody who stands there. */
export const hang = 2.1

export interface Guide {
  /** Where to go up from here, or null when the need is on this floor or below it. The same object every time. */
  next(self: Pick<Runner, 'x' | 'y' | 'z' | 'alive' | 'grounded'> & { water?: number; airborne?: number }, need: Need): { way: Way; x: number; y: number; z: number; /** Not by the way but straight up, where the tower is open: the doors are under water. */ up: boolean } | null
  /** Where to go on the floor of the need: through the doors to the winch, or on the head around the openings to the nearer end of the bridge, and from there to its middle. */
  onto(self: Pick<Runner, 'x' | 'y' | 'z'>, need: Need): Spot
}

export function createGuide(): Guide {
  const out = { way: ways[0]!, x: 0, y: 0, z: 0, up: false }
  let way: Way | null = null, stood = 0, on = false, side = 0, over = false

  return {
    next(self, need) {
      const goal = need === 'winch' ? winch : head
      // A jump must not make the sign hop, and a step on a ramp must not move it back. Whoever swims has the ramp at their own height before them.
      // Whoever holds Space never stands, so a new floor right before the jump counts as well.
      const lands = self.grounded || (self.airborne ?? 99) < move.coyote + 4 && self.y > stood + 0.4 || self.y < stood || (self.water ?? 0) >= 2
      if (lands) stood = self.y
      // From a deck that is not quite up yet one can jump. A ramp is over at its end and not before, or the sign would lead through the wall beside it.
      if (!self.alive || stood > goal - (way && on ? 0.1 : 1.3)) { way = null; on = false; return null }

      // Between the walls of the tower, over the floor of the winch. A straight line leads through a wall there, also for whoever swims.
      const u = Math.abs(self.x), aisle = Math.abs(self.z) > 6.4, inside = u < wall && stood > winch - 0.6
      const roof = need === 'bridge' && inside && u < wall - 0.6 && (self.water ?? 0) >= (out.up ? 1 : 2)
      out.up &&= roof
      // A ramp can also be entered from the side, from a deck that stands beside it.
      const enter = (w: Way) => {
        const part = Math.max(0, Math.min(1, (stood - w.foot[1]) / (w.top[1] - w.foot[1])))
        return [0, 1, 2].map(i => w.foot[i]! + (w.top[i]! - w.foot[i]!) * part)
      }
      /** The floor that leads to the foot of this way, for whoever stands on it. */
      const floor = (w: Way) => (Math.abs(stood - w.foot[1]) < 0.6 || inside && w.foot[1] === winch || w.foot[1] === sump && Math.abs(self.x) > rear && stood < winch - 0.6) ? feet.get(w)! : null
      const length = (w: Way) => {
        const [x, , z] = enter(w), [tx, ty, tz] = w.top
        // What lies before the feet counts more than what comes later: it is a sign for the next few seconds.
        const rest = ty > goal - 1 ? gone(tx, tz, 0, 0) : rake.landing + rake.foot + gone(tx, rake.foot, 0, 0)
        return 1.5 * (floor(w)?.look(self.x, self.z).long ?? gone(self.x, self.z, x!, z!)) + gone(x!, z!, tx, tz) + rest
      }
      // The ramp behind a deck leads to the head only. The stair ends inside, away from the next ramp.
      const usable = ways.filter(w => w.foot[1] < stood + 1.8 && w.top[1] > stood + (w === way ? 0.1 : 1) && (need === 'winch' ? w.name !== 'back ramp' : w.name !== 'stair'))
      if (!usable.length) return null
      const best = usable.reduce((a, b) => length(b) < length(a) ? b : a)
      const other = !way || !usable.includes(way) || length(best) < length(way) - 8
      if (other) way = best
      // On the ramp itself the sign waits at its upper end, also for whoever hops up there.
      const [x, y, z] = enter(way!)
      const wide = way!.name === 'ramp' ? u < edge : way!.name === 'stair' || u > rear
      if (!wide) on = false
      else if (other || lands) on = gone(self.x, self.z, x!, z!) < 2.4 && Math.abs(stood - y!) < 0.8
      // Whoever still stands in the door sees the ramp from the side.
      const [topX, topY, topZ] = way!.top
      const by = on ? null : floor(way!)
      let to = by?.look(self.x, self.z).to
      // Whoever swims is carried past any place in a room, so they aim into the door or the window before them, and in it already at what lies behind.
      const afloat = (self.water ?? 0) >= 1 && stood > winch + 0.3, side = Math.sign(self.x), window = afloat && aisle && self.x * self.z < 0 && stood + (wall - u) / 10 < sill
      if (window) to = u > wall - 1.5 && Math.abs(Math.abs(self.z) - 8.8) < 1.6 ? undefined : [wall * side, -8.8 * side]
      else if (to && inside && !aisle && u > 7.8 && afloat) to = Math.abs(self.z) > 1.4 ? [wall * side, 0] : [front * side, Math.sign(topZ)]
      // The flood closes the doors under their lintels, and whoever swims on along the ceiling drowns there. The tower is open above the well, the two slots and the holes of the counterweights.
      out.up = !window && (out.up || roof && !!by && stood + by.long / 10 > late)
      if (out.up) { [out.x, out.z] = opening(self.x, self.y, self.z); out.y = head + hang; return out }
      out.way = way!; out.x = on ? topX : to ? to[0] : x!; out.y = Math.min(crown + 1, (on ? topY : y!) + hang); out.z = on ? topZ : to ? to[1] : z!
      // The upper ramps are thin, and whoever swims past the place where one leaves the water comes under it. They get out by its open side, and back along it.
      const k = Math.sign(topZ), free = (way!.name === 'ramp' ? edge + 1.2 : rear - 1.2) * Math.sign(topX)
      if (!on && !to && topY === head && (self.z - z!) * k > 0.8) { out.x = free; out.z = wide ? self.z - k : z! - k }
      // The last steps to the head already lead round its corner. Over the end of the ramp the sign would hang before the bare wall of the shaft.
      if (on && way!.name === 'ramp' && topY === head && gone(self.x, self.z, topX, topZ) < 2.4) out.x -= Math.sign(topX) * 1.8
      return out
    },

    onto({ x, y, z }, need) {
      if (Math.abs(x) > 2.5 || !side) side = x < 0 ? -1 : 1
      // Whoever stands above the winch can fall down the well.
      if (need === 'winch') return y < winch + 1 || Math.abs(x) > wall && y < head - 0.5 ? wheel.look(x, z).to : falls[+((z || side) > 0)]!.look(x, z).to
      // Before its end and on it the bridge itself is the goal, and it stays that as long as the straight way there leads onto it. Whoever turns late has run a little past.
      const beside = Math.abs(z) * Math.min(1, bridge.long / Math.abs(x))
      over = Math.abs(x) < bridge.long + (over ? 3.4 : 2.4) && beside < (over ? bridge.wide : 1.2)
      return over ? middle : ends[+(side > 0)]!.look(x, z).to
    },
  }
}
