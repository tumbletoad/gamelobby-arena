import type { Goal, Level, Machine, MapSim, Outcome, Point, Rules, RulesOptions } from '../../src/map/contract.ts'
import type { Runner } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { TICK, vitals } from '../../src/sim/tuning.ts'
import { snap } from '../../src/sim/math.ts'
import data from './generated/level.json' with { type: 'json' }
import { berth, winch, deck, head, shaft, sump, water, weight, wheel } from './plan.ts'

// Two crews stand on two decks that hang from one wheel. Whoever loses somebody gets lighter and goes up, the
// others go down by as much. One number holds both: the height of the deck of team 0. Nobody returns before
// the next round. High up the shields of a crew return sooner, far down later. Whoever rams the winch in the middle of the
// tower lifts the own deck one more step, until the others do the same. After 32 seconds the great wheel lets go. Both decks sink, and the
// water rises until only the head of the tower is left, and then not even that.

export const level = data as unknown as Level

const steps = (seconds: number) => Math.round(seconds * TICK)

/** Metres per second and per second squared of the falling decks and the rising water. */
export const sink = { speed: 1.4, pull: 0.7 }, rise = { speed: 0.5, pull: 0.15 }
/** Seconds from letting go to the first rise of the water. */
const flood = 3

export const clock = {
  /** A weight drops off its chain, then the decks begin to move. */
  lag: steps(0.4),
  /** The winch pulls this long after the hit. The others can turn it back after `rest`. */
  bite: steps(0.25), rest: steps(3),
  /** The great wheel lets go after this much of a round, and says so before. */
  drop: steps(32), notice: steps(8),
  /** One against one leaves nothing to weigh. Then it does not wait longer than this. */
  duel: steps(10),
  flood: steps(flood),
  /** From letting go until the water reaches the floor of the head. */
  under: steps(flood + (head - water.dry) / rise.speed + rise.speed / rise.pull / 2),
  /** The last moment of a round, counted from letting go. Whoever still stands then stands in deep water. */
  end: steps(50),
  /** A look at the end of a round, then everybody is back on their deck and waits. */
  look: steps(2.5), wait: steps(3),
}
/** Steps for a move of `d` metres: slow start, slow end, in time for the next fight. */
export const travel = (d: number) => steps(0.8 + 0.33 * Math.abs(d))
/**
 * The shields of a crew run on the height of its deck. Seconds without a hit before they return, with the deck at its lowest,
 * level and at its highest place. All the way up they charge to `most`.
 */
export const charge = { low: 9, level: 4, high: 0.5, most: vitals.shield + vitals.plate }
/** Steps before the shields of a crew return when its deck stands at `h`. */
export const patience = (h: number) => steps(charge.level + Math.abs(h) / deck.most * ((h > 0 ? charge.high : charge.low) - charge.level))
/** What water too deep to stand in takes, twice a second. A whole runner has nine seconds to climb out. */
export const drown = 11
/** Points of one runner. The teams play for rounds alone. */
export const worth = { kill: 2, winch: 1 }
/** The dead stay out. `restart` brings them back. */
const never = steps(600)

const teamNames = ['ember', 'tide'] as const
const part = (id: string) => level.movers.findIndex(m => m.id === id)
const decks = teamNames.map((team, i) => ({ side: i ? 1 : -1, index: part(team + '/deck'), weight: part(team + '/weight') }))
const middle: Point = [0, winch + wheel.height, 0]

type State = Record<string, number>
const ease = (part: number) => { const p = Math.max(0, Math.min(1, part)); return p * p * (3 - 2 * p) }
/** Way made after `t` steps by something that starts from rest and does not get faster than `speed`. */
const start = (t: number, { speed, pull }: { speed: number; pull: number }) => {
  if (t <= 0) return 0
  const s = t / TICK, until = speed / pull
  return s < until ? pull * s * s / 2 : speed * (s - until / 2)
}

/** Height of the deck of team 0 while the wheel holds. The other one stands as far on the other side of zero. */
export const swing = (state: State, tick: number) => {
  const d = state.to - state.from
  return d ? state.from + d * ease((tick - state.left) / travel(d)) : state.to
}
/** Height of the deck of a team. Falling ends one jump below the sump, so nobody is left in a pit. */
export const heightOf = (state: State, team: number, tick: number) => {
  const h = (team ? -1 : 1) * swing(state, tick) + 0
  return state.fall ? Math.max(-deck.most, h - start(tick - state.fall, sink)) : h
}
export const waterAt = (state: State, tick: number) =>
  state.fall ? Math.min(water.full, water.dry + start(tick - state.fall - clock.flood, rise)) : water.dry

function rules({ settings, slots }: RulesOptions): Rules {
  const goal = Math.max(1, Math.min(9, Math.round(Number(settings.rounds) || 5)))
  /** Draws cannot make a match endless. */
  const most = goal * 2 + 1
  // `from`, `to`, `left`: one move of the decks. `lift` is 1 while Ember has the winch, -1 while Tide has it, and 0 until
  // somebody turns it. From `rest` on whoever does not have it can.
  // `drop` is the step at which the great wheel means to let go, `fall` the step at which it did, or 0.
  // `duel` is when it does so because only two are left. `ends` is what the clock at the top counts down to.
  // `ember` and `tide` count the living, `crew` is the larger team at the start of the round.
  const state: State = { from: 0, to: 0, left: 0, lift: 0, rest: 0, drop: clock.drop, fall: 0, over: 0, winner: -1, begun: 0, duel: 0, ends: 0, round: 0, crew: 0, ember: 0, tide: 0 }
  let warned = false, met = false

  const reset = (from: number) => {
    Object.assign(state, { from: 0, to: 0, left: from, lift: 0, rest: 0, fall: 0, over: 0, winner: -1, begun: 0, duel: 0, ends: 0, drop: from + clock.drop })
    warned = false
  }
  const count = (world: World) => {
    let ember = 0, tide = 0
    for (const r of world.runners) if (r.alive) { if (r.team === 0) ember++; else tide++ }
    return [ember, tide]
  }
  /** Where the decks belong with these living, and with the winch as it stands. */
  const wanted = () => berth(state.ember, state.tide, state.crew, state.lift)

  /** What the clock at the top counts down to. It stops just before, because whoever sees the picture a little ahead would read "Overtime". */
  const countdown = (to: number, tick: number) => tick < to - TICK / 2 ? to : 0

  const self: Rules = {
    state,
    fields: { from: 1 / 1024, to: 1 / 1024, left: 1, lift: 1, rest: 1, drop: 1, fall: 1, over: 1, winner: 1, begun: 1, duel: 1, ends: 1, round: 1, crew: 1, ember: 1, tide: 1 },
    // A turn of the winch is called "brake" in the sound bank.
    announcements: ['creak', 'drop', 'brake', 'round', ...teamNames.map(team => 'weight.' + team)],
    points: Array(slots).fill(0),
    work: Array(slots).fill(0),
    teamPoints: [0, 0],
    score: { goal, unit: goal > 1 ? 'rounds' : 'round', ends: 'ends', hurry: 10 },
    targets: [{ id: 0, x: middle[0], y: middle[1], z: middle[2], radius: wheel.radius }],

    machine(tick: number, out: Machine) {
      out.water[0] = waterAt(state, tick)
      decks.forEach(({ side, index, weight: column }, team) => {
        const stands = out.poses[column]
        stands.x = side * weight.u; stands.z = side * -weight.s; stands.yaw = 0
        stands.y = snap(winch + deck.most - (team ? -1 : 1) * swing(state, tick))
        const pose = out.poses[index]
        pose.x = side * deck.u; pose.z = 0; pose.yaw = 0
        // On the grid of the runners who stand on it.
        pose.y = snap(heightOf(state, team, tick))
      })
    },

    step(world: World) {
      const { tick } = world
      if (state.over) {
        if (tick < state.over + clock.look) return
        reset(tick + clock.wait)
        world.restart(clock.wait)
        ;[state.ember, state.tide] = count(world)
        return
      }
      const [ember, tide] = count(world)
      if (!state.fall) recharge(world)
      if (!state.begun) {
        reset(tick)
        state.begun = tick
        state.crew = Math.max(ember, tide)
        met = ember > 0 && tide > 0
      } else {
        for (const [team, now, was] of [[0, ember, state.ember], [1, tide, state.tide]]) if (now < was) world.announce('weight.' + teamNames[team], now, decks[team].side * deck.u, head + 6, 0)
      }
      state.ember = ember; state.tide = tide
      met ||= ember > 0 && tide > 0
      if (met ? !ember || !tide : !ember && !tide) return finish(world, ember ? 0 : tide ? 1 : -1)
      if (state.fall) {
        state.ends = countdown(state.fall + clock.under, tick)
        if (tick >= state.fall + clock.end) return finish(world, -1)
        if (tick % (TICK / 2) === 0) for (const r of world.runners) if (r.alive && r.water >= 2) world.hurt(r, drown, null, 'machine', 0, 0, 0)
        return
      }
      if (ember === 1 && tide === 1 && state.crew > 1) state.drop = Math.min(state.drop, Math.max(tick, state.duel ||= tick + clock.duel))
      state.ends = countdown(state.drop, tick)
      if (!warned && tick >= state.drop - clock.notice) { warned = true; world.announce('creak', clock.notice / TICK, 0, head + 8, 0) }
      if (tick >= state.drop) {
        state.fall = tick
        world.announce('drop', 0, 0, head + 8, 0)
        return
      }
      const to = wanted()
      if (to === state.to) return
      // A move that has not begun takes the new weights along. One that runs is finished first, like a tooth of the wheel.
      if (tick < state.left) state.to = to
      else if (tick >= state.left + travel(state.to - state.from) || state.from === state.to) Object.assign(state, { from: state.to, to, left: tick + clock.lag })
    },

    rammed(_target: number, r: Runner, world: World) {
      const { tick } = world
      const lift = r.team ? -1 : 1
      if (state.lift === lift || state.fall || state.over || !state.begun || tick < state.rest || tick >= state.drop) return
      Object.assign(state, { lift, rest: tick + clock.rest })
      // It answers at once, also in the middle of a move.
      const from = snap(swing(state, tick)), to = wanted()
      if (to !== state.to) Object.assign(state, { from, to, left: tick + clock.bite })
      self.points[r.slot] += worth.winch
      self.work![r.slot]++
      world.announce('brake', r.team, middle[0], middle[1], middle[2], r.slot)
    },

    died(_victim: Runner, killer: Runner | null) {
      if (killer) self.points[killer.slot] += worth.kill
    },

    respawn: () => never,

    outcome(): Outcome | null {
      const [a, b] = self.teamPoints
      if (a >= goal || b >= goal) return { winner: a > b ? 0 : 1 }
      return state.round >= most ? { winner: a === b ? null : a > b ? 0 : 1 } : null
    },

    goals: (world, r) => goals(world, r),
  }

  function recharge(world: World) {
    const heights = [0, 1].map(team => heightOf(state, team, world.tick))
    for (const e of world.events) if (e.type === 'hit') world.runners[e.slot].shieldWait = patience(heights[world.runners[e.slot].team])
    for (const r of world.runners) if (r.alive && !r.shieldWait && r.shield >= vitals.shield && r.shield < charge.most && heights[r.team] > deck.most - 0.1) r.shield = snap(Math.min(charge.most, r.shield + vitals.refill))
  }

  function finish(world: World, winner: number) {
    state.over = world.tick
    state.ends = 0
    state.winner = winner
    state.round++
    if (winner >= 0) self.teamPoints[winner]++
    world.announce('round', winner, 0, head + 8, 0)
  }

  /** Where good play happens. Everybody gets another task, and the tasks go round. */
  function goals(world: World, r: Runner): Goal[] {
    const { tick } = world, other = 1 - r.team
    /** A place seen by `team`, see layout.ts. */
    const at = (team: number, u: number, y: number, s: number, value: number, radius = 2.5, act: Goal['act'] = 'hold'): Goal => {
      const k = team ? -1 : 1
      return { x: -u * k, y, z: s * k, radius, value, act }
    }
    const mates = world.runners.filter(o => o.alive && o.team === r.team), place = mates.indexOf(r)
    const mine = mates.length, theirs = r.team ? state.ember : state.tide
    const age = tick - state.begun, turn = place + state.round + Math.floor(age / steps(9))
    /** One of them is meant, the others are worth less. */
    const pick = (list: Goal[], from = turn) => { const chosen = list[from % list.length]; for (const g of list) if (g !== chosen) g.value *= 0.55; return list }
    // Three seconds before the wheel lets go it is time to climb.
    if (state.fall || tick >= state.drop - steps(3)) return pick([at(r.team, 8, head, -9.5, 5), at(r.team, 8, head, 10, 5), at(other, 8, head, -9.5, 5), at(0, 0, head, 0, 5, 4)])
    const list: Goal[] = []
    const own = heightOf(state, r.team, tick), foe = heightOf(state, other, tick)
    // A step up is good for everybody, unless the own deck is at the top and nobody pulls it down.
    if (state.lift !== (r.team ? -1 : 1) && (state.lift || own < deck.most - 0.1) && tick >= state.rest && tick < state.drop && r.ramWait < TICK) list.push(at(0, 0, winch, 0, 9, 1.8, 'ram'))
    if (mine < theirs) {
      // Few against many: behind the counterweight, the own deck, the gate, and the shelf beside the deck. Never long in one place.
      list.push(...pick([at(r.team, weight.u, winch, weight.s + 2, 6), at(r.team, deck.u, own, 0, 6, 4), at(r.team, 10, winch, 3, 6), at(r.team, deck.u - 2, head, -12.3, 6)], place + Math.floor(age / steps(5))))
    } else if (mine > theirs) {
      // Nobody knows where the last ones are. Everybody searches another part, and the parts go round.
      const parts = [
        at(other, deck.u, foe, 0, 6, 4), at(other, 9, head, -9, 6), at(other, 0, sump, 0, 6, 4), at(other, shaft.rear + 1.8, winch, 0, 6, 3), at(other, 3, winch, 8.8, 6),
        at(other, deck.u, head, -12.3, 6), at(r.team, 8, head, -9, 6), at(other, 10, winch, 0, 6), at(other, 14, sump, -7, 6), at(other, deck.u, sump, 12.3, 6),
      ]
      list.push(...pick(parts, place * 3 + Math.floor(age / steps(4)) + state.round))
    } else {
      // Over, under, through and beside, one each.
      list.push(...pick([at(r.team, 0, head, 0, 5, 4), at(r.team, 0, sump, 0, 5, 3.5), at(r.team, 3, winch, 8.8, 5), at(r.team, 8, head, -9, 5)]))
    }
    return list
  }
  return self
}

export const sim: MapSim = { id: 'counterweight', teams: 2, level, rules }

/** The decks at rest at every height, and sunk, for the navigation of bots. */
export const scenes = [0, 0.5, -0.5, 1, -1, 2, -2].map((n): { state: State; tick?: number } => { const h = n * deck.notch; return { state: { from: h, to: h } } })
  .concat({ state: { fall: 1 }, tick: steps(5.7) })
