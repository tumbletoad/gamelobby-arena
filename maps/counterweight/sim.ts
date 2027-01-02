import type { Goal, Level, Machine, MapSim, Outcome, Point, Rules, RulesOptions, Spawn } from '../../src/map/contract.ts'
import type { Command, Runner } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { move, quiet, TICK, vitals } from '../../src/sim/tuning.ts'
import { snap } from '../../src/sim/math.ts'
import data from './generated/level.json' with { type: 'json' }
import { berth, bridge, crown, winch, deck, dry, head, shaft, sump, water, weight, wheel } from './plan.ts'

// Two crews stand on two decks that hang from one wheel. Whoever loses somebody gets lighter and goes up, the
// others go down by as much. One number holds both: the height of the deck of team 0. Nobody returns before
// the next round. High up the shields of a crew return sooner, far down later. Whoever rams the winch in the middle of the
// tower lifts the own deck one more step, until the others do the same. After 22 seconds the great wheel lets go. Everything that hangs sinks, and
// the water rises over the head of the tower. From then on everybody loses life, wherever they are, except a crew that holds the bridge alone.

export const level = data as unknown as Level
// A second row three metres nearer the door, only for the fifth through eighth runners on a deck.
const overflow = level.spawns.map(({ at: [x, y, z], team, yaw }): Spawn => ({ at: [x + (team ? -3 : 3), y, z], team, yaw }))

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
  /** The great wheel lets go after this much of a round, later in a duel, for two need longer to find each other than eight. It says so before. */
  drop: steps(22), duel: steps(26), notice: steps(8),
  /** Every loss brings that closer by so much, but never closer than the notice. So whoever falls first does not watch for long. */
  loss: steps(8),
  flood: steps(flood),
  /** From letting go until the water reaches the floor of the head. Then the last stand begins. */
  under: steps(flood + (head - water.dry) / rise.speed + rise.speed / rise.pull / 2),
  /** Nobody lives this long after the head went under. A limit for the rules, not for people. */
  last: steps(40),
  /** A crew with nobody left in the match has this long to come back. */
  away: steps(30),
  /** A look at the end of a round, then everybody is back on their deck and waits. */
  look: steps(2.5), wait: steps(3),
}
/** With at most this many on a side a round is small. Its starts lie nearer to each other. */
export const few = 2
/** Metres from the middle of the tower to a start in a small round, a step behind the front edge of a deck. */
const front = deck.u - deck.long + 0.7
/** Steps from the start of a round until the great wheel lets go, with `crew` in the larger team. */
export const wheelTime = (crew: number) => crew > 1 ? clock.drop : clock.duel
/** From the warning on everybody climbs. The winch still turns, but nobody is sent there any more, neither a player nor a bot. */
export const climbing = (state: State, tick: number) => state.begun > 0 && !state.over && (state.fall > 0 || tick >= state.drop - clock.notice)
/** Steps for a move of `d` metres: slow start, slow end, in time for the next fight. */
export const travel = (d: number) => steps(0.8 + 0.33 * Math.abs(d))
/**
 * The shields of a crew run on the height of its deck. Seconds without a hit before they return, with the deck at its lowest,
 * level and at its highest place. A broken one takes a second longer. All the way up they charge to `most`.
 */
export const charge = { low: 9, level: 4, high: 0.5, most: vitals.shield + vitals.plate }
/** Steps before the shields of a crew return when its deck stands at `h`. */
export const patience = (h: number) => steps(charge.level + Math.abs(h) / deck.most * ((h > 0 ? charge.high : charge.low) - charge.level))
/**
 * What deep water takes, twice a second, from whoever got into it and does not stand again. The first bite comes after half a second, and the eighteenth
 * is the last for a whole runner. That makes nine seconds to climb out.
 */
export const drown = 10
/** Steps between two bites of the water. */
const beat = steps(0.5)
/** What the last stand takes, twice a second, from everybody whose crew does not hold the bridge alone: `first`, and `more` each time. A whole runner has eleven seconds. */
export const drain = { first: 3.5, more: 0.45 }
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
/** Height of the top of a counterweight. When the wheel lets go it sinks as well, so nobody waits up there. */
export const topOf = (state: State, team: number, tick: number) =>
  Math.max(winch, winch + deck.most - (team ? -1 : 1) * swing(state, tick) - (state.fall ? start(tick - state.fall, sink) : 0))
/** How far the rim of the great wheel has run since it let go. Only the picture asks. */
export const unwound = (state: State, tick: number) => state.fall ? start(tick - state.fall, { speed: 9, pull: 2.5 }) : 0
export const waterAt = (state: State, tick: number) =>
  state.fall ? Math.min(water.full, water.dry + start(tick - state.fall - clock.flood, rise)) : water.dry

function rules({ settings, slots }: RulesOptions): Rules {
  const goal = Math.max(1, Math.min(9, Math.round(Number(settings.rounds) || 5)))
  /** Draws cannot make a match endless. */
  const most = goal * 2 + 1
  // `from`, `to`, `left`: one move of the decks. `lift` is 1 while Ember has the winch, -1 while Tide has it, and 0 until
  // somebody turns it. From `rest` on whoever does not have it can.
  // `drop` is the step at which the great wheel means to let go, `fall` the step at which it did, or 0.
  // `ends` is what the clock at the top counts down to.
  // `ember` and `tide` count the living, `crew` is the larger team at the start of the round.
  // `last` is the step at which the last stand began. `hold` is 1 while Ember has the bridge alone and -1 while Tide has it.
  // `away` is the step at which a crew without anybody in the match has lost it, and `gone` is that team.
  const state: State = { from: 0, to: 0, left: 0, lift: 0, rest: 0, drop: clock.drop, fall: 0, last: 0, hold: 0, over: 0, winner: -1, begun: 0, ends: 0, round: 0, crew: 0, ember: 0, tide: 0, away: 0, gone: -1 }
  let warned = false, met = false
  /** Who has the bridge, as everybody heard it last. */
  let told = 0
  /** Who got into deep water and has not stood since. Whoever hops at the surface is still in it. */
  const adrift = Array<boolean>(slots).fill(false)
  /** Steps since somebody was in deep water. */
  const out = Array<number>(slots).fill(0)
  /** Steps that somebody has been adrift since the last bite. It runs back as long as they stand, so nobody gains by stepping in and out. */
  const soaked = Array<number>(slots).fill(0)
  let left: Outcome | null = null

  const reset = (from: number, drop = clock.drop) => {
    Object.assign(state, { from: 0, to: 0, left: from, lift: 0, rest: 0, fall: 0, last: 0, hold: 0, over: 0, winner: -1, begun: 0, ends: 0, drop: from + drop, away: 0, gone: -1 })
    warned = false
    told = 0
    adrift.fill(false)
    out.fill(0)
    soaked.fill(0)
  }
  const count = (world: World, played = false) => {
    let ember = 0, tide = 0
    for (const r of world.runners) if (r.alive && (!played || world.played(r.slot))) { if (r.team === 0) ember++; else tide++ }
    return [ember, tide]
  }
  /** Where the decks belong with these living, and with the winch as it stands. */
  const wanted = () => berth(state.ember, state.tide, state.crew, state.lift)

  /** What the clock at the top counts down to. It stops just before, because whoever sees the picture a little ahead would read zero. */
  const countdown = (to: number, tick: number) => tick < to - TICK / 2 ? to : 0

  const self: Rules = {
    state,
    fields: { from: 1 / 1024, to: 1 / 1024, left: 1, lift: 1, rest: 1, drop: 1, fall: 1, last: 1, hold: 1, over: 1, winner: 1, begun: 1, ends: 1, round: 1, crew: 1, ember: 1, tide: 1, away: 1, gone: 1 },
    // A turn of the winch is called "brake" in the sound bank.
    announcements: ['creak', 'drop', 'last', 'bridge', 'brake', 'round', ...teamNames.map(team => 'weight.' + team)],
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
        stands.y = snap(topOf(state, team, tick))
        const pose = out.poses[index]
        pose.x = side * deck.u; pose.z = 0; pose.yaw = 0
        // On the grid of the runners who stand on it.
        pose.y = snap(heightOf(state, team, tick))
      })
    },

    // Everything about shields that follows from the machine alone. The browser runs this too, so its shield goes step by step like the one of the
    // authority. What a hit does to the wait is in `step`, for only the authority knows of hits.
    affect(r: Runner, _: Command, tick: number) {
      if (!state.fall) {
        // The end of the hold is known before it is announced.
        if (state.over || tick > state.drop) return
        const h = heightOf(state, r.team, tick)
        // The wait goes with the deck, so a deck that rises brings the shield sooner also to whoever was hit before.
        if (r.shieldWait) r.shieldWait = Math.max(1, r.shieldWait + patience(h) - patience(heightOf(state, r.team, tick - 1)))
        else if (r.shield >= vitals.shield && r.shield < charge.most && h > deck.most - 0.1) r.shield = snap(Math.min(charge.most, r.shield + vitals.refill))
        return
      }
      // In deep water no shield returns, and what a high deck charged on top is gone. So everybody has the same time in it, wherever their deck stands.
      const deep = r.water >= 2
      if (deep) r.shieldWait = quiet(r.shield)
      // With the last stand the charge goes for everybody, because it is no reason to hide.
      if (deep || tick === state.fall + clock.under) r.shield = Math.min(r.shield, vitals.shield)
    },

    step(world: World) {
      const { tick } = world
      if (state.over) {
        if (tick < state.over + clock.look) return
        again(world)
        return
      }
      if (state.away) return missing(world)
      const [ember, tide] = count(world)
      // The wait after a hit is as long as the deck of the victim is low. `affect` takes it along from here.
      if (!state.fall) for (const e of world.events) if (e.type === 'hit') { const r = world.runners[e.slot]; r.shieldWait = patience(heightOf(state, r.team, tick)) + quiet(r.shield) - vitals.wait }
      if (!state.begun) {
        state.crew = Math.max(ember, tide)
        reset(tick, wheelTime(state.crew))
        state.begun = tick
        met = ember > 0 && tide > 0
      } else {
        for (const [team, now, was] of [[0, ember, state.ember], [1, tide, state.tide]]) if (now < was) {
          state.drop = Math.min(state.drop, Math.max(tick + clock.notice, state.drop - (was - now) * clock.loss))
          world.announce('weight.' + teamNames[team], now, decks[team].side * deck.u, head + 6, 0)
        }
      }
      state.ember = ember; state.tide = tide
      met ||= ember > 0 && tide > 0
      if (met ? !ember || !tide : !ember && !tide) return finish(world, ember ? 0 : tide ? 1 : -1)
      if (state.fall) return sinking(world)
      state.ends = countdown(state.drop, tick)
      if (!warned && tick >= state.drop - clock.notice) { warned = true; world.announce('creak', clock.notice / TICK, 0, head + 8, 0) }
      if (tick >= state.drop) {
        state.fall = tick
        shut(world)
        // From this step on the clock counts to the water on the head.
        state.ends = tick + clock.under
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

    // One or two on a side begin at the front of their deck, between both ramps, with the wall beside the door one step away.
    // Whoever comes back into a round begins on the deck as it stands now. A body whose player has left still takes its place.
    start(r: Runner, world: World) {
      const { tick, runners } = world, crews = [0, 1].map(team => runners.filter(o => o.team === team && world.played(o.slot))), crew = crews[r.team]
      const h = Math.max(...[tick, tick + 1].map(at => heightOf(state, r.team, at))), k = r.team ? -1 : 1, places: Pick<Spawn, 'at' | 'yaw'>[] = []
      if (crews.every(all => all.length <= few)) for (const s of crew.length < 2 ? [0, -1.6, 1.6] : crew[0] === r ? [-1.6, 1.6, 0] : [1.6, -1.6, 0]) places.push({ at: [-front * k, winch + h, s * k], yaw: r.team ? 90 : 270 })
      if (h || places.length) for (const { team, at: [x, y, z], yaw } of [...level.spawns, ...overflow]) if (team === r.team) places.push({ at: [x, y + h, z], yaw })
      return places.find(({ at: [x, , z] }) => runners.every(o => o === r || !o.alive || Math.hypot(o.x - x, o.z - z) > 1.4))
    },

    outcome(): Outcome | null {
      const [a, b] = self.teamPoints
      if (left) return left
      if (a >= goal || b >= goal) return { winner: a > b ? 0 : 1 }
      return state.round >= most ? { winner: a === b ? null : a > b ? 0 : 1 } : null
    },

    goals(world, r) {
      const list = goals(world, r)
      // Bots do not see the water, so they are told that nothing down there is worth it.
      if (state.fall) for (const goal of list) goal.urgent = true
      return list
    },
  }

  /** Everybody returns and play waits a moment. Without anybody in one of the crews there is nothing to start. */
  function again(world: World) {
    reset(world.tick + clock.wait)
    world.restart(clock.wait)
    // Whoever is not here may still come into this round, until the great wheel lets go.
    for (const r of world.runners) if (!r.alive) r.respawnLeft = 0
    const [ember, tide] = count(world)
    Object.assign(state, { ember, tide })
    const crews = [ember, tide], gone = crews.findIndex((n, team) => !n && world.runners.some(r => r.team === team))
    if (gone < 0) return
    // Those who are here may walk around while they wait.
    world.liveFrom = world.tick
    state.gone = gone
    state.ends = state.away = world.tick + clock.away
  }

  /** A crew has left. The round starts when somebody of it is back, and after a while the match belongs to the others. */
  function missing(world: World) {
    // The core brings back who may return, and that is nobody without a player.
    for (const r of world.runners) if (!r.alive) r.respawnLeft = 0
    // A body whose player has left does not start a round either.
    const [ember, tide] = count(world, true), crews = [ember, tide]
    Object.assign(state, { ember, tide })
    if (ember && tide) return again(world)
    if (world.tick >= state.away) left = { winner: ember ? 0 : tide ? 1 : null }
    else if (crews[state.gone] && !crews[1 - state.gone]) { state.gone = 1 - state.gone; state.away = world.tick + clock.away }
    state.ends = countdown(state.away, world.tick)
  }

  /** The end of a round: first the water comes up the tower, then it takes everybody, and the bridge is the only way out. */
  function sinking(world: World) {
    const { tick } = world, under = state.fall + clock.under
    // What the water is about to cover is gone for this round, so nobody dives for it. What lies on the head stays.
    const wet = waterAt(state, tick) + 2
    for (const item of world.items) if (item.y < Math.min(wet, head - 0.5)) item.wait = never
    // Whoever jumps again right after a landing hardly stands. After a jump the time in the air starts right above the coyote time.
    // The floor must have come after the water: pushing off from the flooded ground is still swimming.
    for (const { slot, alive, water: wet, airborne } of world.runners) {
      out[slot] = wet >= 2 ? 0 : out[slot] + 1
      adrift[slot] = alive && (wet >= 2 || adrift[slot] && (airborne > move.coyote + 1 || out[slot] < 2 * move.coyote))
      soaked[slot] = adrift[slot] ? soaked[slot] + 1 : Math.max(0, soaked[slot] - 1)
    }
    state.ends = countdown(under, tick)
    if (tick >= under && !state.last) {
      state.last = tick
      world.announce('last', 0, 0, crown + 0.4, 0)
    }
    if (state.last) {
      // Whoever stands on the part above the water, or hops there.
      const on = [0, 0]
      for (const r of world.runners) if (r.alive && Math.abs(r.x) <= dry && Math.abs(r.z) <= bridge.wide + 0.3 && r.y > water.full - 0.05 && r.y < crown + 2) on[r.team]!++
      state.hold = on[0] && !on[1] ? 1 : on[1] && !on[0] ? -1 : 0
      if (tick >= state.last + clock.last) return finish(world, -1)
    }
    // Until the last stand everybody has their own time in the water. Then all of it comes in one bite.
    if (!state.last) world.together(() => { for (const r of world.runners) if (soaked[r.slot] >= beat) { soaked[r.slot] = 0; world.hurt(r, drown, null, 'water', 0, 0, 0) } })
    if (!state.last || tick % beat) return
    // Not more than twice a second, for two who push each other around on its edge.
    if (state.hold !== told) { told = state.hold; world.announce('bridge', told ? told > 0 ? 0 : 1 : -1, 0, crown + 0.4, 0) }
    const cold = drain.first + drain.more * Math.floor((tick - state.last) / beat)
    world.together(() => { for (const r of world.runners) {
      const lost = (state.hold === (r.team ? -1 : 1) ? 0 : cold) + (adrift[r.slot] ? drown : 0)
      if (r.alive && lost) world.hurt(r, lost, null, 'water', 0, 0, 0)
    } })
  }

  /** Nobody comes in fresh for the last stand, nor into the picture of a victory. */
  const shut = (world: World) => { for (const r of world.runners) if (!r.alive) r.respawnLeft = never }

  function finish(world: World, winner: number) {
    shut(world)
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
    // One or two on a side would walk past each other in a tower for eight. See below.
    const small = state.crew > 0 && state.crew <= few
    const age = tick - state.begun, turn = place + state.round + Math.floor(age / steps(9))
    /** One of them is meant, the others are worth less. */
    const pick = (list: Goal[], from = turn) => { const chosen = list[from % list.length]; for (const g of list) if (g !== chosen) g.value *= 0.55; return list }
    // The last stand is about the bridge. Two stand on it, the others beside it. The way there leads over its own end, for a jump
    // across the well falls short in water, and whoever swims below the bridge loses time.
    if (state.fall && tick >= state.fall + clock.under - steps(5)) {
      const near = r.y > head - 0.3 && Math.abs(r.z) < bridge.wide && Math.abs(r.x) < bridge.long + 2.4
      if (place < 2) return near ? [at(r.team, 1.2 + place * 1.4, crown, place ? 0.5 : -0.5, 9, 1)] : [at(r.x * (r.team ? 1 : -1) < -1 ? other : r.team, bridge.long + 1.2, head, 0, 9, 1)]
      return [at(r.team, 7, head, place === 2 ? -4 : 4, 8, 2)]
    }
    // From the warning on it is time to climb, and nothing else counts. Everybody keeps one place, on the side of the head without the
    // hole of a counterweight, so that the way to the bridge is dry and straight.
    // So few climb to the bridge itself. Whoever is still below goes to the nearer end of it first: from the winch they jumped at the bridge again and again until the water came.
    if (climbing(state, tick) && small) {
      if (place) return [at(r.team, 7, head, 6, 5)]
      return [r.y > head - 0.3 ? at(r.team, bridge.long - bridge.ramp, crown, 0, 5) : at(r.x * (r.team ? 1 : -1) < -1 ? other : r.team, bridge.long + 1.2, head, 0, 5, 2)]
    }
    if (climbing(state, tick)) return pick([at(r.team, 7, head, 10, 5), at(other, 7, head, 10, 5), at(r.team, 10, head, 4.5, 5), at(other, 10, head, 4.5, 5)], place + state.round)
    const list: Goal[] = []
    const own = heightOf(state, r.team, tick), foe = heightOf(state, other, tick)
    // A step up is good for everybody, unless the own deck is at the top and nobody pulls it down.
    if (state.lift !== (r.team ? -1 : 1) && (state.lift || own < deck.most - 0.1) && tick >= state.rest && r.ramWait < TICK) list.push(at(0, 0, winch, 0, 9, 1.8, 'ram'))
    if (small && mine >= theirs) {
      // First beside the winch, the first of both teams on one side of it and the second on the other, and the sides change with the round.
      // Whoever has not come by then is somewhere else, and nobody knows where. Bots look for them on their own.
      if (age < steps(5)) list.push(at((state.round + place) % 2, 0, winch, 4.4, 6))
    } else if (mine < theirs) {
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
      list.push(...pick([at(r.team, 0, crown, 0, 5, 4), at(r.team, 0, sump, 0, 5, 3.5), at(r.team, 3, winch, 8.8, 5), at(r.team, 8, head, -9, 5)]))
    }
    return list
  }
  return self
}

export const sim: MapSim = { id: 'counterweight', teams: 2, level, overflow, rules }

/** The decks at rest at every height, and sunk, for the navigation of bots. */
export const scenes = [0, 0.5, -0.5, 1, -1, 2, -2].map((n): { state: State; tick?: number } => { const h = n * deck.notch; return { state: { from: h, to: h } } })
  .concat({ state: { fall: 1 }, tick: steps(5.7) })
