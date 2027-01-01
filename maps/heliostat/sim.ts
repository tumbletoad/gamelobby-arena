import type { Goal, Level, Machine, MapSim, Outcome, Point, Rules, RulesOptions } from '../../src/map/contract.ts'
import type { Command, Runner } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { PI, TURN } from '../../src/sim/math.ts'
import { TICK, move as pace, steps } from '../../src/sim/tuning.ts'
import data from './generated/level.json' with { type: 'json' }
import { light, mirrors, stationNames, stations, tower, track, vents } from './plan.ts'

export const level = data as unknown as Level

/** How long things take, in steps. */
export const clock = {
  /** At Go the light is still on its way down. Nobody holds it and no tool harms anybody before it lands, so everybody can look around and take a tool. */
  fall: steps(7),
  /** The light rests between these at a station nobody touches. */
  rest: [steps(21), steps(27)],
  /** The next station is known, and its shutters turn, this long before the light leaves. */
  notice: steps(7),
  /** A called light leaves after this, but never before it has stayed for `stay`. */
  call: steps(3.5), stay: steps(14),
  /** Rest of a wheel, from the moment the light leaves its station. */
  wheel: steps(20),
  /** One quarter turn of a shutter. It starts a moment after the word, so that everybody hears of it before it moves. */
  shutter: steps(3), lag: steps(0.25),
  /** Mirrors finish their turn this long after the light has arrived. */
  settle: steps(1.5),
  /** The holder may be out of the light this long, or a step over the edge would save their head. */
  grace: steps(0.5),
  /** With a tie on top at the end the round goes on until somebody leads alone. A draw when this passes too. */
  overtime: steps(90),
}
/** Hold the light alone for a point a second, and bring its holder down for five. Nothing else counts. */
export const worth = { second: 1, holder: 5 }
/** Where a round begins. On foot every start is nearer to these than the light is. */
export const landings = ['dish', 'kiln', 'throat'] as const
/** In the light the Ram returns this many times as fast. */
const RAM = 3

const COUNT = stationNames.length
const places = stationNames.map(name => stations[name])
export const NOBODY = -1, CONTESTED = -2

// Angles. The functions of Math differ between engines, these do not.

function atan(x: number): number {
  if (x < 0) return -atan(-x)
  if (x > 1) return PI / 2 - atan(1 / x)
  // Two halvings of the angle bring the series into its best range.
  const a = x / (1 + Math.sqrt(1 + x * x)), b = a / (1 + Math.sqrt(1 + a * a)), z = b * b
  return 4 * b * (1 - z * (1 / 3 - z * (1 / 5 - z * (1 / 7 - z * (1 / 9 - z / 11)))))
}
/** The yaw that looks along a direction. */
export function facing(x: number, z: number): number {
  if (z === 0) return x > 0 ? -PI / 2 : PI / 2
  const a = atan(x / z)
  return z < 0 ? a : a > 0 ? a - PI : a + PI
}
const part = (value: number) => value < 0 ? 0 : value > 1 ? 1 : value
const ease = (t: number) => t * t * (3 - 2 * t)

// The course of the light between every two stations: the shortest way along the track.

export interface Course { points: Point[]; /** Distance from the start at each point. */ far: number[]; steps: number }

function lay(from: string, to: string): Course {
  // At the beginning of a round it comes from no other station, but down its own beam from the head of the tower.
  if (from === to) {
    const at = track.places[to], [dx, dy, dz] = [tower.x - at[0], tower.head - at[1], tower.z - at[2]].map(d => d * 0.75)
    return { points: [[at[0] + dx, at[1] + dy, at[2] + dz], at], far: [0, Math.sqrt(dx * dx + dy * dy + dz * dz)], steps: clock.fall }
  }
  const far = new Map<string, number>([[from, 0]]), back = new Map<string, string>(), done = new Set<string>()
  const between = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]))
  while (!done.has(to)) {
    let at = '', least = Infinity
    for (const [name, value] of far) if (!done.has(name) && value < least) { least = value; at = name }
    if (!at) throw new Error(`The track does not join ${from} and ${to}`)
    done.add(at)
    for (const [a, b] of track.lines) {
      const next = a === at ? b : b === at ? a : ''
      if (!next) continue
      const value = least + between(track.places[at], track.places[next])
      if (value < (far.get(next) ?? Infinity)) { far.set(next, value); back.set(next, at) }
    }
  }
  const names = [to]
  while (names[0] !== from) names.unshift(back.get(names[0])!)
  return { points: names.map(name => track.places[name]), far: names.map(name => far.get(name)!), steps: Math.max(1, steps(far.get(to)! / light.speed)) }
}
export const courses: Course[][] = stationNames.map(a => stationNames.map(b => lay(a, b)))

// Where every frame stands for every station.

const mirrorYaw = mirrors.map(([x, , z]) => places.map(({ at }) => facing(at[0] - x, at[2] - z)))
const shutters = places.flatMap(({ at, shutters }, station) => shutters.map(p => ({ at: p, station, yaw: facing(at[0] - p[0], at[2] - p[2]) })))

export interface Light { x: number; y: number; z: number; /** Height above the floor that is lit. */ above: number; moving: boolean }
type State = Record<string, number>

/** The trip that counts at a step. A known departure happens on time without a word from the authority. */
function trip(state: State, tick: number) {
  return state.next >= 0 && tick >= state.go
    ? { from: state.to, to: state.next, left: state.go }
    // Until the round starts it waits at the top.
    : { from: state.from, to: state.to, left: state.go ? state.left : tick }
}
/** Steps until the first light of a round lands, zero from then on. */
export const landing = (state: State, tick: number): number => state.from === state.to ? Math.max(0, clock.fall + (state.go ? state.left - tick : 0)) : 0

/** Whether the wheel of a station calls the light to it now. */
export const answers = (state: State, tick: number, id: number): boolean => !landing(state, tick) && !state.called && state.to !== id && tick >= state['wheel' + id]

export function lightAt(state: State, tick: number, out: Light): Light {
  const { from, to, left } = trip(state, tick)
  const course = courses[from][to], last = course.points.length - 1
  const t = part((tick - left) / course.steps)
  let [x, y, z] = course.points[last]
  if (t < 1) {
    // It leaves and arrives softly.
    const soft = t * (1.25 - 0.75 * t + 0.5 * t * t), at = soft * course.far[last]
    let i = 0
    while (i < last - 1 && course.far[i + 1] <= at) i++
    const a = course.points[i], b = course.points[i + 1], f = part((at - course.far[i]) / (course.far[i + 1] - course.far[i]))
    x = a[0] + (b[0] - a[0]) * f; y = a[1] + (b[1] - a[1]) * f; z = a[2] + (b[2] - a[2]) * f
  }
  const dx = x - tower.x, dz = z - tower.z
  out.x = x; out.y = y; out.z = z; out.moving = t < 1
  // On its way down it lights nobody.
  out.above = from === to && t < 1 ? -light.below - 0.1 : dx * dx + dz * dz < 9 ? light.throat : light.above
  return out
}

export function lit(at: Light, r: { x: number; y: number; z: number }): boolean {
  const dx = r.x - at.x, dz = r.z - at.z
  return dx * dx + dz * dz <= light.radius * light.radius && r.y >= at.y - light.below && r.y <= at.y + at.above
}

/** How far the shutters of a station have turned to it, from 0 to 1. */
export function shut(state: State, station: number, tick: number): number {
  // The station that the light leaves opens on time, without a word from the authority.
  if (station === state.to && state.next >= 0 && tick >= state.go) return 1 - part((tick - state.go - clock.lag) / clock.shutter)
  const t = part((tick - state['turn' + station]) / clock.shutter)
  return state['shut' + station] ? t : 1 - t
}

const columns = Object.values(vents)
/** The vents carry whoever is in them, whatever the round is about. */
function lift(r: Runner): void {
  for (const v of columns) {
    if (r.y >= v.high || r.y < v.low - 0.5) continue
    const dx = r.x - v.x, dz = r.z - v.z
    if (dx * dx + dz * dz > v.radius * v.radius) continue
    // Falling is caught hard, rising is carried up to the speed of the air.
    r.vy = r.vy < 0 ? r.vy + 1.5 : Math.min(Math.max(v.speed, r.vy), Math.max(r.vy, 4.8) + 0.42)
    if (r.vy > 0) { r.grounded = false; r.ride = -1; r.jumped = true; r.kicks = 0 }
    if (r.y < v.high - 1.5) { const keep = 1 - v.hold / TICK; r.vx *= keep; r.vz *= keep }
  }
}

function rules({ settings, slots, random }: RulesOptions): Rules {
  const target = Number(settings.target) || 60
  const limit = Math.round((Number(settings.minutes) || 8) * 60 * TICK)
  const first = stationNames.indexOf(landings[Math.min(landings.length - 1, Math.floor(random() * landings.length))])
  // Steps are counted on the clock of the world. `go` and `end` are zero until the round starts.
  const state: State = {
    from: first, to: first, left: -100000, next: -1, go: 0, end: 0,
    /** 1 from a call until the light leaves. The wheels do not answer then. */
    called: 0,
    /** Slot that is alone in the light, NOBODY or CONTESTED. `who` is the holder: the last one alone in it, until they leave it or die. `beat` counts steps towards their next point. */
    holder: NOBODY, who: NOBODY, beat: 0,
  }
  for (let i = 0; i < COUNT; i++) { state['shut' + i] = i === first ? 1 : 0; state['turn' + i] = -100000; state['wheel' + i] = 0 }

  const now: Light = { x: 0, y: 0, z: 0, above: 0, moving: false }
  const seen: Light = { ...now }
  // Only the authority uses what follows.
  /** Whether the last hit on each slot met the holder. A fall counts by that. */
  const pushed: boolean[] = Array(slots).fill(false)
  /** Started seconds are kept, also when somebody else holds the light in between. */
  const begun: number[] = Array(slots).fill(0)
  /** When the holder last stood in the light. */
  let held = 0
  /** When the light last was at each station. It starts in a random order. */
  const visited = places.map((_, i) => i === first ? 0 : random() - 2)
  let quarrel = -100000, warned = Infinity, hurry = false, extra = false

  /** More than one on top. */
  const tied = () => { const best = Math.max(...self.points); return self.points.indexOf(best) !== self.points.lastIndexOf(best) }
  const arrival = () => state.left + courses[state.from][state.to].steps
  const swing = (station: number, close: boolean, tick: number) => {
    if (state['shut' + station] === (close ? 1 : 0)) return
    const done = shut(state, station, tick)
    state['shut' + station] = close ? 1 : 0
    const ahead = close ? done : 1 - done
    state['turn' + station] = ahead === 0 ? tick + clock.lag : tick - Math.round(ahead * clock.shutter)
  }
  const say = (world: World, name: string, value: number, at: Point, slot = -1) => world.announce(name, value, at[0], at[1], at[2], slot)

  const self: Rules = {
    state,
    fields: Object.fromEntries(Object.keys(state).map(key => [key, 1])),
    announcements: ['time', 'overtime', 'last', 'call', 'next', 'travel', 'arrive', 'contest', 'down'],
    points: Array(slots).fill(0),
    teamPoints: [],
    score: { goal: target, ends: 'end' },
    work: Array(slots).fill(0),
    targets: places.map(({ wheel }, id) => ({ id, x: wheel.at[0], y: wheel.at[1], z: wheel.at[2], radius: 0.8 })),

    machine(tick: number, out: Machine) {
      const { from, to, left } = trip(state, tick)
      const turned = ease(part((tick - left) / (courses[from][to].steps + clock.settle)))
      mirrors.forEach(([x, y, z], i) => {
        const a = mirrorYaw[i][from]
        let way = mirrorYaw[i][to] - a
        if (way > PI) way -= TURN
        else if (way < -PI) way += TURN
        const pose = out.poses[i]
        pose.x = x; pose.y = y; pose.z = z; pose.yaw = a + way * turned
      })
      shutters.forEach(({ at, station, yaw }, i) => {
        const pose = out.poses[mirrors.length + i]
        pose.x = at[0]; pose.y = at[1]; pose.z = at[2]
        pose.yaw = yaw + (1 - ease(shut(state, station, tick))) * PI / 2
      })
    },

    affect(r: Runner, _: Command, tick: number) {
      // An attack ends the protection of a start, so it is given anew for every step.
      if (landing(state, tick)) r.safeLeft = Math.max(r.safeLeft, 2)
      if (r.ramWait > 0 && lit(lightAt(state, tick, seen), r)) r.ramWait = Math.max(0, r.ramWait - (RAM - 1))
      lift(r)
    },

    step(world: World) {
      const { tick } = world
      if (!state.end) { state.end = tick + limit; state.left = tick; state.go = arrival() + clock.rest[1] }
      move(world, tick)
      lightAt(state, tick, now)
      for (const event of world.events) {
        if (event.type !== 'hit' || event.attacker < 0 || event.attacker === event.slot) continue
        pushed[event.slot] = state.who === event.slot
      }
      // The next step harms again. What was fired without danger must not wait for it.
      if (landing(state, tick) === 1) world.projectiles = []
      hold(world, tick)
      const left = state.end - tick
      if (!hurry && left <= steps(30)) { hurry = true; say(world, 'time', 30, stations.throat.at) }
      if (!extra && left <= 0 && tied()) { extra = true; say(world, 'overtime', clock.overtime / TICK, stations.throat.at) }
      const best = target - Math.max(...self.points)
      for (const mark of [10, 5]) if (best <= mark && warned > mark) { warned = mark; say(world, 'last', target - mark, stations.throat.at, self.points.indexOf(target - best)) }
    },

    rammed(id: number, runner: Runner, world: World) {
      const { tick } = world
      if (!world.live || !answers(state, tick, id)) return
      const there = arrival()
      const soon = Math.max(tick + clock.call, there + clock.stay)
      // The station that was next anyway only gets the light earlier.
      state.go = state.next === id ? Math.min(state.go, soon) : soon
      if (state.next >= 0 && state.next !== id) swing(state.next, false, tick)
      state.next = id; state.called = 1
      swing(id, true, tick)
      say(world, 'call', id, places[id].wheel.at, runner.slot)
    },

    died(victim: Runner, killer: Runner | null, world: World) {
      if (!killer) return
      if (state.who !== victim.slot && !(victim.y < level.floor && pushed[victim.slot])) return
      self.points[killer.slot] += worth.holder
      say(world, 'down', worth.holder, [victim.x, victim.y, victim.z], killer.slot)
    },

    outcome(world: World): Outcome | null {
      const best = Math.max(...self.points)
      if (best < target && world.tick < state.end) return null
      if (!tied()) return { winner: self.points.indexOf(best) }
      return world.tick >= state.end + clock.overtime ? { winner: null } : null
    },

    goals: (world, runner) => goals(world, runner),
  }

  /** The light rests, tells where it goes, and goes. */
  function move(world: World, tick: number) {
    if (state.next < 0 && tick >= state.go - clock.notice) {
      // One of the two stations that have waited longest, so each gets its turn and good players can guess.
      const [a, b] = visited.map((_, i) => i).filter(i => i !== state.to).sort((i, k) => visited[i] - visited[k])
      state.next = random() < 0.5 ? a : b
      swing(state.next, true, tick)
      say(world, 'next', state.next, places[state.next].at)
    }
    if (tick >= state.go) {
      visited[state.to] = tick
      state['wheel' + state.to] = tick + clock.wheel
      state.from = state.to; state.to = state.next; state.left = state.go; state.next = -1; state.called = 0
      const [short, long] = clock.rest
      state.go = arrival() + short + Math.floor(random() * (long - short + 1))
      swing(state.from, false, tick)
      say(world, 'travel', state.to, places[state.from].at)
    }
    if (tick === arrival()) say(world, 'arrive', state.to, places[state.to].at)
  }

  /** Alone in the light: a point each second. */
  function hold(world: World, tick: number) {
    let count = 0, slot = -1
    for (const r of world.runners) if (r.alive && lit(now, r)) { count++; slot = r.slot }
    const holder = count === 0 ? NOBODY : count > 1 ? CONTESTED : slot
    if (holder === CONTESTED && state.holder !== CONTESTED && tick - quarrel > steps(1.5)) {
      quarrel = tick
      say(world, 'contest', count, [now.x, now.y, now.z])
    }
    state.holder = holder
    if (state.who >= 0) {
      const last = world.runners[state.who]
      if (lit(now, last)) held = tick
      if (!last.alive || tick - held > clock.grace) { state.who = NOBODY; state.beat = 0 }
    }
    if (holder < 0) return
    if (state.who !== holder) { state.who = holder; state.beat = begun[holder]; held = tick }
    begun[holder] = state.beat = (state.beat + 1) % TICK
    if (state.beat) return
    self.points[holder] += worth.second
    self.work![holder]++
  }

  /** Where good play happens. */
  function goals(world: World, r: Runner): Goal[] {
    const { tick } = world
    lightAt(state, tick, now)
    const { to } = trip(state, tick)
    const span = (p: Point) => Math.sqrt((p[0] - r.x) * (p[0] - r.x) + (p[1] - r.y) * (p[1] - r.y) + (p[2] - r.z) * (p[2] - r.z))
    /** Inside the circle of a station, beside whatever stands in its middle. */
    const spot = (i: number, value: number, act: Goal['act']): Goal => {
      const { at, stand } = places[i], [x, y, z] = stand ?? at
      return { x, y, z, radius: stand ? 1.5 : light.radius - 0.8, value, act }
    }
    // Most bots take a tool first and leave when the light lands. Now and then one is there before it, so nobody can be sure to be alone.
    if (landing(state, tick)) return [spot(to, 9, 'reach')]
    const away = span([now.x, now.y, now.z])
    const list = [now.moving ? { x: now.x, y: now.y, z: now.z, radius: light.radius - 0.8, value: 10, act: 'hold' as const } : spot(to, 10, 'hold')]
    // Be there first.
    if (now.moving) list.push(spot(to, 9, 'reach'))
    if (state.next >= 0 && state.holder !== r.slot) {
      const time = (state.go - tick + courses[to][state.next].steps) / TICK
      if (span(places[state.next].at) / pace.run > time - 3) list.push(spot(state.next, 8, 'reach'))
    }
    // Whoever holds the light can be shot from above, best by those who already stand up there. A ride in a vent does not count.
    if (state.holder >= 0 && state.holder !== r.slot && !now.moving) for (const [x, y, z] of places[to].perches) list.push({ x, y, z, radius: 1.5, value: r.grounded && r.y > y - 1 ? 14 : 7, act: 'reach' })
    // A wheel near by takes the light away from them.
    if (state.holder !== r.slot && state.holder !== NOBODY && !state.called && away > 10 && r.ramWait < steps(1)) places.forEach(({ wheel }, i) => {
      if (i === to || tick < state['wheel' + i]) return
      const far = span(wheel.at)
      if (far < 14) list.push({ x: wheel.at[0], y: wheel.at[1], z: wheel.at[2], radius: 1.6, value: 7.5, act: 'ram' })
    })
    return list
  }
  return self
}

/**
 * For the ways to play that only count kills. The light came down to the Throat long ago and stays there in every match: inside the tower it dazzles nobody
 * on open ground. It protects nobody and makes no Ram faster, no wheel calls it and no frame turns. The vents carry as ever.
 */
function rest(options: RulesOptions): ReturnType<NonNullable<MapSim['rest']>> {
  const throat = stationNames.indexOf('throat'), { state: whole, machine } = rules(options)
  // This much the picture asks for. The frames also need `shut` and `turn`, but those are the same for everybody and never change, so nobody sends them.
  const state: State = { from: throat, to: throat, left: -100000, next: -1, go: 1 }
  Object.assign(whole, state)
  for (let i = 0; i < COUNT; i++) whole['shut' + i] = i === throat ? 1 : 0
  return { state, fields: Object.fromEntries(Object.keys(state).map(key => [key, 1])), machine, affect: lift }
}

export const sim: MapSim = { id: 'heliostat', teams: 0, level, rules, rest }

/** The machine with the light at rest at each station, for the navigation of bots. */
export const scenes = stationNames.map((_, at) => ({
  state: Object.fromEntries([['from', at], ['to', at], ['next', -1], ...stationNames.map((_, i): [string, number] => ['shut' + i, i === at ? 1 : 0])]),
}))
