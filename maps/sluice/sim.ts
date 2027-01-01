import type { Goal, Level, Machine, MapSim, Outcome, Rules, RulesOptions } from '../../src/map/contract.ts'
import type { Runner } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { TURN, cos, snap } from '../../src/sim/math.ts'
import data from './generated/level.json' with { type: 'json' }
import { deep, high, piston, raftAt, sea, stair, water, wheel } from './plan.ts'

// A match is a series of floods on the same map. A flood starts with equal water and ends when one chamber
// reaches the red line. The amount of water is constant and counted in whole units. `full` units separate
// equal levels from the red line. Positive means that team 0 is drier.

export const level = data as unknown as Level

const PUMPS = 3
const flows: Record<string, number> = { slow: 12, normal: 16, fast: 24 }
/** Two runners alone meet less often. More water per pump gives every turn of a wheel more weight. */
const duel = 1.5
/** The pumps speed up during a flood, for both sides alike, so that a balanced one still finds its end. */
export const gears = [{ from: 0, speed: 2 }, { from: 60, speed: 3 }, { from: 120, speed: 5 }, { from: 180, speed: 8 }, { from: 240, speed: 12 }]
/** The gear at a step of a flood that began at step `begun`. */
export function gearAt(tick: number, begun: number): number {
  let gear = 0
  while (gear + 1 < gears.length && tick - begun >= gears[gear + 1].from * TICK) gear++
  return gear
}
/** All pumps at normal flow in first gear bring a chamber from equal to the red line in this many seconds. */
const CLEAN = 90
/** From this part of the way on the water rises at half the speed, so whoever is losing has time for a last try. */
const brink = 0.8
export const full = CLEAN * TICK * PUMPS * flows.normal * gears[0].speed / (2 - brink)

export const clock = {
  /** After a flood the Storm Gate falls and the water runs back: a moment to see it, then everybody starts again and waits while the gate goes up. */
  look: 3 * TICK, wait: 3 * TICK,
  /** Equal in everything at the time limit: this much longer, and the first side that gets drier wins. */
  overtime: 90 * TICK,
}
/**
 * Two teams that strike one wheel within this many steps could not know of each other: nobody reacts that fast, and a guest is up to an eighth
 * of a second behind. The second blow undoes the first, both have spent their Ram, and whoever wins the fight has the next turn.
 */
export const tie = TICK / 4
/** With an enemy this near to a wheel its opening is called only after that time, so nobody hears of a pump that a second blow shuts at once. */
const rival = 8
/** Points of one runner. The teams play for floods alone. */
export const worth = { wheel: 2, kill: 1 }

/** Part of the way to the red line at which everybody is warned. */
export const warnings = [0.5, 0.75, 0.9]
const states = ['idle', 'ember', 'tide'] as const
const owners = ['pump0', 'pump1', 'pump2'] as const
const teamNames = ['ember', 'tide'] as const

const mark = (name: string) => level.marks[name].at
const pumps = owners.map((_, i) => mark('pump/' + i))
const stairs = teamNames.map(team => ({ at: mark(team + '/stair'), index: level.movers.findIndex(m => m.id === team + '/stair') }))
const pistons = ['piston/west', 'piston/east'].map(id => ({ at: mark(id), index: level.movers.findIndex(m => m.id === id) }))
const pools = level.water.map(w => w.id.endsWith('/sea') ? 2 : w.id.startsWith('ember/') ? 0 : 1)

/** Height of the surface in a chamber when the balance stands at `balance` units. */
const levelOf = (team: number, balance: number) => water.middle + (team === 0 ? -1 : 1) * water.swing * balance / full
/** The way back, seen from that chamber: how many units it holds less than at equal water. */
export const spare = (height: number) => Math.round((water.middle - height) * full / water.swing)
/** 1 when a chamber with so many spare units is the drier one, -1 when the other is. Less than a hundredth of the way to the red line is equal. The result and the panel both ask here. */
export const drier = (spare: number) => Math.abs(spare) * 100 < full ? 0 : Math.sign(spare)

function rules({ settings, slots }: RulesOptions): Rules {
  const flow = (flows[String(settings.flow)] ?? flows.normal) * (slots > 2 ? 1 : duel)
  const limit = Math.round((Number(settings.minutes) || 15) * 60 * TICK)
  const goal = Math.max(1, Math.min(3, Math.round(Number(settings.floods) || 2)))
  // `balance` holds at step `since` and changes only with a pump, so a snapshot predicts the water exactly.
  // `begun` is the first step of this flood, `over` the step at which it ended, or 0.
  const state: Record<string, number> = { balance: 0, since: 0, pump0: -1, pump1: -1, pump2: -1, beat: 0, begun: 0, over: 0, ends: 0, overtime: 0 }
  const warned = [0, 0]
  /** Who opened each wheel last, when, and whether everybody was told. */
  const opened = owners.map(() => ({ slot: -1, team: 0, tick: -Infinity, called: true }))
  const announce = (world: World, target: number, name: string, value: number, slot: number) => {
    const [x, y, z] = pumps[target]
    world.announce(name, value, x, y + wheel.height, z, slot)
  }
  const call = (world: World, target: number) => {
    const { slot, team } = opened[target]
    opened[target].called = true
    announce(world, target, `valve.${target}.${teamNames[team]}`, team, slot)
  }

  const open = (team: number) => owners.reduce((sum, key) => sum + (state[key] === team ? 1 : 0), 0)
  const balance = (tick: number) => {
    if (state.over) {
      const part = Math.min(1, Math.max(0, tick - state.over) / (clock.look + clock.wait))
      return Math.round(state.balance * (1 - part * part * (3 - 2 * part)))
    }
    const push = (open(0) - open(1)) * flow
    let sum = state.balance, now = state.since
    while (push && now < tick) {
      const gear = gearAt(now, state.begun), next = gears[gear + 1], left = full * brink - Math.sign(push) * sum
      let rate = push * gears[gear].speed, until = next ? Math.min(tick, state.begun + next.from * TICK) : tick
      if (left <= 0) rate /= 2
      else until = Math.min(until, now + Math.ceil(left / Math.abs(rate)))
      sum += rate * (until - now)
      now = until
    }
    return Math.max(-full, Math.min(full, sum))
  }
  /** Steps the pistons have run, within one stroke up and down. They stop where the pump is closed. */
  const beat = (tick: number) => {
    const until = state.over ? Math.min(tick, state.over + clock.look) : tick
    return state.pump0 === -1 ? state.beat : (state.beat + Math.max(0, until - state.since)) % piston.beat
  }
  /** Closes all pumps. */
  const stop = (tick: number) => {
    state.beat = beat(tick)
    state.since = tick
    for (const key of owners) state[key] = -1
  }

  const self: Rules = {
    state,
    fields: { balance: 1, since: 1, pump0: 1, pump1: 1, pump2: 1, beat: 1, begun: 1, over: 1, ends: 1, overtime: 1 },
    announcements: ['flood', 'horn', 'surge', 'overtime', ...owners.flatMap((_, i) => [...states.map(s => `valve.${i}.${s}`), `tie.${i}`])],
    points: Array(slots).fill(0),
    work: Array(slots).fill(0),
    teamPoints: [0, 0],
    score: { goal, unit: goal > 1 ? 'floods' : 'flood', ends: 'ends' },
    targets: pumps.map(([x, y, z], id) => ({ id, x, y: y + wheel.height, z, radius: wheel.radius })),

    machine(tick: number, out: Machine) {
      const now = balance(tick)
      pools.forEach((team, i) => { out.water[i] = team === 2 ? sea : levelOf(team, now) })
      stairs.forEach(({ at, index }, team) => {
        const pose = out.poses[index]
        pose.x = at[0]; pose.z = at[2]; pose.yaw = 0
        // On the grid of the runners who stand on it.
        pose.y = snap(raftAt(levelOf(team, now)))
      })
      const rise = (1 - cos(TURN * beat(tick) / piston.beat)) / 2
      for (const { at, index } of pistons) {
        const pose = out.poses[index]
        pose.x = at[0]; pose.z = at[2]; pose.yaw = 0
        pose.y = snap(piston.low + (piston.high - piston.low) * rise)
      }
    },

    affect(r: Runner, _command, tick) {
      // The water that a sinking raft displaces carries a diver out from under it, by the nearest side.
      const now = balance(tick)
      for (let team = 0; team < 2; team++) {
        const { at } = stairs[team], bottom = raftAt(levelOf(team, now)) - stair.hull
        const dx = r.x - at[0], dz = r.z - at[2]
        if (bottom - deep > 2.3 || r.y > bottom || Math.abs(dx) > 7.35 || Math.abs(dz) > 2.85) continue
        if (7.35 - Math.abs(dx) < 2.85 - Math.abs(dz)) r.vx = push(r.vx, dx)
        else r.vz = push(r.vz, dz)
        // Over the rim of the cradle as well. It would hold on to whoever lies in there until the raft comes down.
        if (r.y < deep) r.vy = Math.max(r.vy, 2)
      }
    },

    step(world: World) {
      const { tick } = world, { teamPoints } = self
      opened.forEach((last, target) => { if (!last.called && tick - last.tick > tie) call(world, target) })
      if (!state.ends) { state.ends = tick + limit; state.begun = state.since = tick }
      if (state.over) {
        if (tick < state.over + clock.look) return
        if (tick < state.over + clock.look + clock.wait) { stop(tick); world.restart(clock.wait); return }
        // Play goes on with this step.
        state.over = state.balance = 0
        state.begun = state.since = tick
        warned.fill(0)
      }
      const now = balance(tick)
      for (let team = 0; team < 2; team++) {
        const part = (team === 0 ? -now : now) / full
        const [x, , z] = mark(teamNames[team] + '/chamber')
        while (warned[team] < warnings.length && part >= warnings[warned[team]]) world.announce('flood', Math.round(warnings[warned[team]++] * 100), x, 0, z)
        while (warned[team] && part < warnings[warned[team] - 1] - 0.15) warned[team]--
        if (part < 1) continue
        teamPoints[1 - team]++
        world.announce('horn', 1 - team, x, 0, z)
        if (teamPoints[1 - team] < goal) { state.balance = now; state.over = tick }
        return
      }
      if (gearAt(tick, state.begun) > gearAt(tick - 1, state.begun)) world.announce('surge', gearAt(tick, state.begun), 0, high, 0)
      if (tick >= state.ends && teamPoints[0] === teamPoints[1] && !drier(balance(tick)) && !state.overtime) {
        state.overtime = 1
        state.ends = tick + clock.overtime
        world.announce('overtime', clock.overtime / TICK, 0, high, 0)
      }
    },

    rammed(target: number, r: Runner, world: World) {
      const [x, y, z] = pumps[target], key = owners[target], last = opened[target]
      if (state[key] === r.team || state.over || world.overAt) return
      const opens = state[key] === -1
      state.balance = balance(world.tick)
      state.beat = beat(world.tick)
      state.since = world.tick
      state[key] = opens ? r.team : -1
      self.points[r.slot] += worth.wheel
      self.work![r.slot]++
      if (opens) {
        Object.assign(last, { slot: r.slot, team: r.team, tick: world.tick, called: false })
        if (!world.runners.some(o => o.alive && o.team !== r.team && Math.hypot(o.x - x, o.y - y, o.z - z) < rival)) call(world, target)
        return
      }
      const tied = world.tick - last.tick <= tie
      if (!tied && !last.called) call(world, target)
      last.called = true
      // The event of a tie names both who struck.
      if (tied) announce(world, target, `tie.${target}`, last.slot, r.slot)
      else announce(world, target, `valve.${target}.idle`, -1, r.slot)
    },

    died(_victim: Runner, killer: Runner | null) {
      if (killer) self.points[killer.slot] += worth.kill
    },

    outcome(world: World): Outcome | null {
      const [a, b] = self.teamPoints
      if (a >= goal || b >= goal) return { winner: a > b ? 0 : 1 }
      if (state.over || (world.tick < state.ends && !state.overtime)) return null
      const ahead = a - b || drier(balance(world.tick))
      if (ahead) return { winner: ahead > 0 ? 0 : 1 }
      return world.tick >= state.ends ? { winner: null } : null
    },

    goals(world: World, r: Runner): Goal[] {
      return pumps.map(([x, y, z], i) => {
        const owner = state[owners[i]]
        const mine = away(r, x, y, z)
        // One runner less for every friend who is nearer.
        let nearer = 0
        for (const other of world.runners) if (other !== r && other.alive && other.team === r.team && away(other, x, y, z) < mine) nearer++
        if (owner === r.team) return { x, y, z, radius: 5, value: Math.max(0.3, 1.4 - nearer), act: 'hold' as const }
        return { x, y, z, radius: 2.4, value: Math.max(0.5, (owner === -1 ? 4 : 3.6) - nearer * 1.3), act: 'ram' as const }
      })
    },
  }
  return self
}

/** A speed that leads out on this side, at least. */
const push = (speed: number, side: number) => side < 0 ? Math.min(speed, -4) : Math.max(speed, 4)
const away = (r: Runner, x: number, y: number, z: number) => Math.sqrt((r.x - x) * (r.x - x) + (r.y - y) * (r.y - y) * 4 + (r.z - z) * (r.z - z))

export const sim: MapSim = { id: 'sluice', teams: 2, level, rules }

/**
 * The water at its start, half way and nearly at the red line, for both sides, for the navigation of bots.
 * The navigation counts them in this order, so a change of the order needs a new one.
 */
export const scenes = [0, -0.5, 0.5, -0.9, 0.9].map(part => ({ state: { balance: Math.round(full * part) } }))
