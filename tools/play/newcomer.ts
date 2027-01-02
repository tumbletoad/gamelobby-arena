import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { Nav, STATIC, Way, type NavData } from '../../src/bots/nav.ts'
import { Routes } from '../../src/bots/routes.ts'
import { createBots, type Skill } from '../../src/bots/index.ts'
import type { Goal, Target } from '../../src/map/contract.ts'
import { ANGLE, clampPitch, wrapYaw } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { TICK, ram, steps, vitals } from '../../src/sim/tuning.ts'
import { Button, toolNames, type Command, type Runner } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { loadMap, readNav } from './maps.ts'
import { worldFor } from './round.ts'

// Somebody in their first evening, alone among bots: how often do they win, and what is their share?
//
//   node tools/play/newcomer.ts --map sluice --skill easy --rounds 30 [--hands middle] [--bots 6] [--threads 6] [--seed 1]
//   node tools/play/newcomer.ts --map counterweight --hands first --bots 2        alone against one bot, in their first match
//
// `--bots` counts everybody, the newcomer as well.
// They see 100 degrees, notice late, follow late, wobble, and use no charges, second functions or tricks. They look at the signs every
// few seconds and overlook some, take a wrong turn now and then, stop to look around, and fight whoever is near before anything else.
// They find stairs and doors, and walk, drop and jump plainly. The bots know nothing of them.
//
// `first` is somebody in their first minutes: goes straight to the largest sign, whatever it is, stops often to look around, and takes a
// moment before the first shot. How often and how long is a guess. `steps` is measured: a player who looked at a picture, held keys for
// 1.6 s and looked again, every 6.3 s (22 pictures of one match, 30 December 2026). Read it as the slowest case.
// `shooter` is somebody who has played other shooters for years and never this one: their eyes and hands are quick, but the ways, the
// signs, the tools and the tricks are as new to them as to the others. A guess as well.

/** Steps to notice somebody, looks by which they follow late, how much of that they foresee, and the wobble of the aim. */
interface Hand {
  notice: number; back: number; lead: number; wobble: number
  /** Steps on the target before the first shot. */
  late?: number
  /** Seconds from one stop to look around to the next, and how long it lasts, each with as much again by chance. */
  stops?: [number, number]
  /** Chance per look at the signs to walk off somewhere else. */
  astray?: number
  /** Follows the largest sign, also when it hangs over a wheel. */
  plain?: boolean
  /** Holds keys only for the first of so many steps out of so many. */
  pace?: [number, number]
  /** Degrees by which the view turns in a step at most. */
  turn?: number
}
const hands = {
  shooter: { notice: 24, back: 2, lead: 0.85, wobble: 0.6, stops: [8, 0.3], astray: 0.06, turn: 5 },
  steady: { notice: 30, back: 3, lead: 0.72, wobble: 1 },
  middle: { notice: 36, back: 3, lead: 0.6, wobble: 1.7 },
  shaky: { notice: 42, back: 4, lead: 0.5, wobble: 2.5 },
  first: { notice: 60, back: 5, lead: 0.4, wobble: 3, late: 48, stops: [2.5, 0.9], astray: 0.2, plain: true },
  steps: { notice: 60, back: 5, lead: 0.4, wobble: 3, late: 48, astray: 0.2, plain: true, pace: [192, 756] },
} satisfies Record<string, Hand>
export type Hands = keyof typeof hands

type Place = { x: number; y: number; z: number }
interface Seen extends Place { slot: number; yaw: number; pitch: number; far: number; cost: number }

const around = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), limit = (v: number, most: number) => Math.max(-most, Math.min(most, v))
/** How much somebody new wants each tool, in the order of the tools. */
const wish = [0, 2, 3, 4, 1]

export function createNewcomer(world: World, slot: number, data: NavData, random: () => number, kind: Hands = 'middle'): () => Command {
  const hand: Hand = hands[kind], r = world.runners[slot], nav = new Nav(data), routes = new Routes(nav, world.space)
  // Wheels are the whole game where each team has several. Elsewhere it takes two minutes to understand them.
  const wheels = r.team >= 0 && world.rules.targets.length > 1
  const seen = new Map<number, number>()
  let history: Seen[][] = [], target = -1, yaw = 0, pitch = 0, forward = 0, right = 0, buttons = 0, tool = -1
  let goal: Place & { act: Goal['act']; urgent?: boolean } | null = null, wheel: Target | null = null, item = -1, glance = 0
  let chase: Seen | null = null, chaseUntil = 0, stopAt = 0, stopUntil = 0, astrayUntil = 0, astray = 0
  let shore = -1, shoreAt = 0, ready = 0
  let link = -1, linkUntil = 0, idle = 0, idleX = 0, idleZ = 0, freeUntil = 0, side = 1

  const to = (p: Place) => { const x = p.x - r.x, z = p.z - r.z, far = Math.hypot(x, z); return { yaw: Math.atan2(-x, -z), pitch: Math.atan2(p.y - r.y - r.eye, far), far } }
  const sees = (p: Place) => {
    const at = to(p)
    return Math.abs(around(at.yaw - r.yaw * ANGLE)) < 0.87 && Math.abs(at.pitch - r.pitch * ANGLE) < 0.58 && world.space.sees(r.x, r.y + r.eye, r.z, p.x, p.y, p.z)
  }
  const isWheel = (g: Goal, t: Target) => g.act === 'ram' && Math.hypot(g.x - t.x, g.y - t.y, g.z - t.z) < 1.5

  /** What the signs say, and what lies about. */
  function choose(now: number) {
    glance = now + steps(2 + random() * 4)
    if (random() < (hand.astray ?? 0.12)) { astrayUntil = now + steps(1.5 + random() * 1.5); astray = random() * Math.PI * 2 }
    const goals = world.goals(r), { targets } = world.rules
    wheel = null; goal = null
    if (wheels) {
      // The nearest one that is not ours. Three of ten are overlooked.
      let least = Infinity
      for (const t of targets) {
        const cost = to(t).far + Math.abs(t.y - r.y - r.eye) * 2 + (goals.some(g => isWheel(g, t)) ? 0 : 36) + (random() < 0.3 ? 30 : 0)
        if (cost < least) { least = cost; wheel = t }
      }
    } else {
      // The largest sign.
      // One wheel has its sign on the screen all the time, until everything worth going to lies a floor above it. Other places to be are known to bots only.
      const [wheelAt] = targets, up = wheelAt && goals.length > 0 && goals.every(g => g.y > wheelAt.y + 2)
      const [best] = hand.plain && wheelAt && !up ? [] : goals.filter(g => hand.plain || g.act === 'hold' || g.urgent || (g.act === 'ram' ? r.team >= 0 && now > steps(120) : g.value === 9)).sort((a, b) => b.value - a.value)
      if (best?.act === 'ram' || (hand.plain && wheelAt && !up)) wheel = targets[0]
      else goal = best ?? null
    }
    if (wheel) goal = { ...before(wheel), act: 'ram' }
    item = -1
    if (goal?.urgent) return
    let near = 13
    world.items.forEach((o, i) => {
      const { kind } = o, at = { x: o.x, y: o.y + 0.6, z: o.z }, { far } = to(at)
      const useful = kind === 'health' ? r.health < 0.75 * vitals.health : kind === 'health-large' ? r.health < 0.7 * vitals.health : kind === 'plate' ? r.shield < 0.9 * vitals.shield : kind !== 'charges' && r.ammo.every((n, t) => !t || !n)
      if (!o.wait && useful && far < near && Math.abs(o.y - r.y) < 3 && sees(at)) { near = far; item = i }
    })
  }

  /** The nearest floor from which a wheel can be turned. */
  function before(t: Target): Place {
    let best: Place = t, least = Infinity
    for (let n = 0; n < nav.size; n++) {
      if (nav.base[n] !== STATIC) continue
      const x = nav.x[n], y = nav.y[n], z = nav.z[n], dx = x - t.x, dy = y + 1.62 - t.y, dz = z - t.z, d = Math.hypot(dx, dy, dz)
      if (d > ram.grip + t.radius - 0.6) continue
      const k = Math.min(1, (t.radius + 0.6) / d), far = Math.hypot(x - r.x, z - r.z) + Math.abs(y - r.y) * 3
      if (far < least && world.space.sees(x, y + 1.62, z, t.x + dx * k, t.y + dy * k, t.z + dz * k)) { least = far; best = { x, y, z } }
    }
    return best
  }

  /** Whoever swims looks for the nearest dry floor they can climb on. */
  function ashore(now: number): number {
    if (now < shoreAt) return shore
    shoreAt = now + steps(0.5); shore = -1
    let least = Infinity
    for (let n = 0; n < nav.size; n++) {
      const x = nav.x[n], y = nav.y[n], z = nav.z[n], far = Math.hypot(x - r.x, z - r.z) + Math.abs(y - r.y) * 2
      if (far < least && y - r.y < 2 && world.space.water(x, y, z) <= y && world.space.sees(r.x, r.y + r.eye, r.z, x, y + 1, z)) { least = far; shore = n }
    }
    return shore
  }

  /** Direction to walk to get somewhere. Jumps where the way goes up or across. */
  function way(p: Place, now: number): number {
    const straight = to(p).yaw, edge = r.water >= 2 ? ashore(now) : -1
    if (edge >= 0) { link = -1; return to({ x: nav.x[edge], y: nav.y[edge], z: nav.z[edge] }).yaw }
    if (nav.direct(r.x, r.y, r.z, p.x, p.y, p.z)) { link = -1; return straight }
    const end = nav.nodeAt(p.x, p.y + 0.2, p.z), here = nav.nodeAt(r.x, r.y, r.z, world.space, r.ride)
    const field = end < 0 || here < 0 ? null : routes.to(end, 0, 0)
    if (!field || field.dist[here] === Infinity) return straight
    const node = (n: number): Place => ({ x: nav.x[n], y: nav.y[n], z: nav.z[n] })
    if (link >= 0 && now < linkUntil) {
      const b = node(nav.to[link])
      if (Math.hypot(b.x - r.x, b.z - r.z) >= 0.7 || Math.abs(b.y - r.y) >= 1) return to(b).yaw
    }
    link = -1
    let at = here, next = node(here)
    for (let hop = 0; hop < 7; hop++) {
      const k = field.next[at]
      if (k < 0) break
      const a = nav.from[k], b = nav.to[k]
      if (nav.way[k] !== Way.walk || nav.base[a] !== STATIC || nav.base[b] !== STATIC) {
        next = node(a)
        if (Math.hypot(next.x - r.x, next.z - r.z) < 0.8 && r.grounded) {
          link = k; linkUntil = now + steps(1.25)
          if (nav.way[k] >= Way.jump) buttons |= Button.jump
          return to(node(b)).yaw
        }
        break
      }
      if (hop && !nav.direct(r.x, r.y, r.z, nav.x[b], nav.y[b], nav.z[b])) break
      at = b; next = node(b)
    }
    return Math.hypot(next.x - r.x, next.z - r.z) < 0.15 ? r.yaw * ANGLE : to(next).yaw
  }

  /** Twenty looks a second. */
  function look(now: number) {
    const facing = r.yaw * ANGLE, list: Seen[] = []
    if (now >= glance) choose(now)
    for (const o of world.runners) {
      if (o === r || !world.enemies(r, o)) continue
      const body = { x: o.x, y: o.y + (o.low ? 0.62 : 1.13), z: o.z }
      if (!o.alive || !sees(body)) { seen.delete(o.slot); continue }
      if (!seen.has(o.slot)) seen.set(o.slot, now)
      const at = to(body)
      if (now - seen.get(o.slot)! >= hand.notice) list.push({ ...body, ...at, slot: o.slot, cost: at.far + 8 * Math.abs(around(at.yaw - facing)) - (target === o.slot ? 10 : 0) })
    }
    history.push(list)
    const old = history.length > hand.back ? history.shift()! : [], foe = [...list].sort((a, b) => a.cost - b.cost)[0]
    if (foe?.slot !== target) ready = 0
    target = foe?.slot ?? -1
    buttons = 0

    const grip = wheel && (!wheels || world.goals(r).some(g => isWheel(g, wheel!))) && Math.hypot(wheel.x - r.x, wheel.y - r.y - r.eye, wheel.z - r.z) < ram.grip + wheel.radius - 0.25 &&
      world.space.sees(r.x, r.y + r.eye, r.z, (wheel.x + r.x) / 2, wheel.y + 0.4, (wheel.z + r.z) / 2)
    const place = item >= 0 && !world.items[item].wait ? world.items[item] : goal
    // When the water comes everybody understands the sign. They shoot on the way, and no longer stop for a fight.
    const flees = place !== null && place === goal && goal.urgent === true
    const holds = place !== null && place === goal && (grip || (goal.act === 'hold' && to(goal).far < 1.4 && Math.abs(goal.y - r.y) < 2))
    let stands = holds || !place, walk = facing
    if (foe) { chase = foe; chaseUntil = now + steps(1.5) }
    const hunts = !holds && !flees && !foe && chase !== null && now < chaseUntil && chase.far < 18 && Math.hypot(chase.x - r.x, chase.z - r.z) > 1.5
    if (place && !holds) walk = hunts ? way({ x: chase!.x, y: chase!.y - 1.1, z: chase!.z }, now) : now < astrayUntil ? astray : way(place, now)
    if (now >= stopAt) {
      stopUntil = stopAt && !foe && !hunts && !flees && r.grounded && link < 0 ? now + steps(hand.stops ? hand.stops[1] * (1 + random()) : 0.5 + random() * 0.75) : 0
      stopAt = now + steps(hand.stops ? hand.stops[0] * (1 + random()) : 5 + random() * 4)
    }
    if (now < stopUntil && !foe && !r.water) stands = true
    if (r.water) buttons |= Button.jump
    if (idle > 1 && !stands && !foe && now >= freeUntil) { side = random() < 0.5 ? 1 : -1; freeUntil = now + 70; buttons |= Button.jump; link = -1 }
    if (now < freeUntil) { walk += 1.3 * side; if (now % 60 < 12) buttons |= Button.jump }

    // Looks around a little on the way, and more where they wait.
    if (!stands) yaw = walk + 0.35 * Math.sin(now * 0.011 + slot)
    else if (now % 150 < 6) yaw = facing + (random() - 0.5) * 3
    pitch = 0
    const sway = Math.sin(now * 0.028) > 0 ? 1 : -1
    if (grip && (!foe || r.ramWait < 18)) {
      const at = to(wheel!)
      yaw = at.yaw; pitch = at.pitch
      if (Math.abs(around(facing - yaw)) < 0.32 && !r.ramWait && now % 42 < 6) buttons |= Button.ram
    } else if (foe) {
      const was = old.find(o => o.slot === foe.slot) ?? foe, k = hand.lead
      const at = to({ x: was.x + k * (foe.x - was.x), y: was.y + k * (foe.y - was.y), z: was.z + k * (foe.z - was.z) })
      yaw = at.yaw + 0.018 * hand.wobble * Math.sin(now * 0.036); pitch = at.pitch + 0.014 * hand.wobble * Math.sin(now * 0.055)
      const on = Math.abs(around(yaw - facing)) < 0.14 && Math.abs(pitch - r.pitch * ANGLE) < 0.15
      if (on && ready >= (hand.late ?? 0)) buttons |= Button.fire
      if (on) ready += 6
      // First the fight: nearer when it is far, to the sides when it is near.
      if (foe.far < 10 && (holds || (foe.far <= 9 && !flees))) { forward = 0; right = sway; return }
      if (foe.far < 18 && !holds && !flees) { stands = false; walk = foe.yaw + (foe.far < 10 ? 0.95 * sway : 0) }
    }
    forward = stands ? 0 : Math.round(Math.cos(walk - facing)); right = stands ? 0 : -Math.round(Math.sin(walk - facing))
  }

  return () => {
    const now = world.tick
    if (now % 6 === 0) routes.update()
    routes.work(400)
    if (!r.alive || !world.live) { seen.clear(); history = []; buttons = forward = right = 0; yaw = r.yaw * ANGLE; pitch = 0; glance = 0; link = -1; idle = 0 }
    else {
      if (now % 6 === 0) look(now)
      if (now % 30 === 0) {
        if (Math.hypot(r.x - idleX, r.z - idleZ) > 1 || (!forward && !right) || buttons & Button.fire) { idleX = r.x; idleZ = r.z; idle = 0 } else idle += 0.25
      }
      for (const e of world.events) if (e.type === 'pickup' && e.slot === slot && !(r.held & Button.fire)) {
        const i = (toolNames as readonly string[]).indexOf(e.kind)
        if (i > 0 && wish[i] >= wish[r.toolNext]) tool = i
      }
      if (r.tool && !r.ammo[r.tool] && tool < 0) tool = 0
    }
    // Between two short moves they only look at the picture.
    if (hand.pace && now % hand.pace[1] >= hand.pace[0]) {
      const still: Command = { yaw: r.yaw, pitch: r.pitch, seq: now, view: now, forward: 0, right: 0, buttons: 0, tool: -1 }
      return still
    }
    // A turn of the view takes its time.
    const turn = (from: number, by: number, most: number) => from + limit(by * 0.23, most) / ANGLE
    const command: Command = {
      yaw: wrapYaw(turn(r.yaw, around(yaw - r.yaw * ANGLE), hand.turn ? hand.turn * Math.PI / 180 : 0.046)), pitch: clampPitch(r.pitch + limit(pitch - r.pitch * ANGLE, 0.04) / ANGLE), seq: now, view: now, forward, right, buttons, tool,
    }
    tool = -1
    return command
  }
}

/** One round of a match, for the newcomer. Seconds from its start to the first time a rival stood free in their view, and to the first hit between them and a rival. `water` and `fell` say what took them, `lost` how often a rival got the kill, whatever it was. */
interface Part { dealt: number; took: number; seen: number | null; met: number | null; wheel: number | null; water: number; fell: number; lost: number }
interface Round { parts: Part[]; won: number; seconds: number; alive: number; kills: number; deaths: number; damage: number; others: number; work: number; friends: number; foes: number; early: number; place: number; points: number; theirs: number }

const inView = (world: World, r: Runner, o: Runner) => {
  const x = o.x - r.x, y = o.y + (o.low ? 0.62 : 1.13), z = o.z - r.z
  return Math.abs(around(Math.atan2(-x, -z) - r.yaw * ANGLE)) < 0.87 && Math.abs(Math.atan2(y - r.y - r.eye, Math.hypot(x, z)) - r.pitch * ANGLE) < 0.58 && world.space.sees(r.x, r.y + r.eye, r.z, o.x, y, o.z)
}

function play(world: World, skill: Skill, seed: number, data: NavData, kind: Hands): Round {
  const teams = world.runners.map(r => r.team), me = world.runners[0], step = createNewcomer(world, 0, data, createRandom(seed + 5), kind)
  const crew = createBots(world, { slots: teams.map((_, i) => i).slice(1), skill, random: createRandom(seed + 77), nav: data })
  const parts: Part[] = []
  let worked = 0
  let live = 0, alive = 0, early = 0, from = -2, was = 0
  while (!world.overAt && world.tick < steps(1800)) {
    world.step(teams.map((_, i) => i ? crew.command(i) : step()))
    if (!world.live) continue
    live++; alive += +me.alive
    if (world.tick !== was + 1) { from = world.tick; parts.push({ dealt: 0, took: 0, seen: null, met: null, wheel: null, water: 0, fell: 0, lost: 0 }) }
    was = world.tick
    const part = parts[parts.length - 1], since = (world.tick - from) / TICK
    if (part.seen === null && me.alive && world.tick % 6 === 0 && world.runners.some(o => o.alive && world.enemies(me, o) && inView(world, me, o))) part.seen = since
    if (part.wheel === null && world.rules.work && world.rules.targets.length && world.rules.work[0] > worked) part.wheel = since
    worked = world.rules.work?.[0] ?? 0
    for (const e of world.events) {
      if (e.type === 'hit' && e.attacker >= 0 && e.attacker !== e.slot && (e.slot === 0 || e.attacker === 0)) { part[e.slot ? 'dealt' : 'took'] += e.amount; part.met ??= since }
      if (e.type === 'death' && e.slot === 0) { part.water += +(e.cause === 'water'); part.fell += +(e.cause === 'fall'); part.lost += +(e.run > 0) }
    }
    if (live < steps(10) && world.events.some(e => e.type === 'death' && e.slot === 0)) early = 1
  }
  const { winner } = world.outcome ?? { winner: null }, mine = me.team < 0 ? 0 : me.team, work = world.rules.work ?? world.rules.points
  const mean = (of: (r: Runner) => boolean, value: (slot: number) => number) => { const list = world.runners.filter(r => r !== me && of(r)); return list.reduce((s, r) => s + value(r.slot), 0) / Math.max(1, list.length) }
  const own = world.tally[0]
  const { points } = world.rules, theirs = points.slice(1)
  return {
    // The place by the points of everybody in the match, half a place for each one with the same.
    place: 1 + theirs.filter(p => p > points[0]).length + theirs.filter(p => p === points[0]).length / 2, points: points[0], theirs: theirs.reduce((a, b) => a + b, 0) / Math.max(1, theirs.length),
    parts, won: winner === null ? 0.5 : +(winner === mine), seconds: live / TICK, alive: alive / TICK, kills: own.kills, deaths: own.deaths, damage: own.damage, others: mean(() => true, i => world.tally[i].damage),
    work: work[0], friends: mean(r => !world.enemies(me, r), i => work[i]), foes: mean(r => world.enemies(me, r), i => work[i]), early,
  }
}

const main = isMainThread && process.argv[1] === fileURLToPath(import.meta.url)
if (main) await run()
else if (workerData?.newcomer) {
  const { id, skill, bots, kind } = workerData as { id: string; skill: Skill; bots: number; kind: Hands }, map = await loadMap(id), nav = readNav(id)!
  // Every second round they play on the other side.
  parentPort!.on('message', (seed: number) => parentPort!.postMessage(play(worldFor(map, Array.from({ length: bots }, (_, i) => map.teams ? (i + seed) % 2 : -1), {}, seed), skill, seed, nav, kind)))
  parentPort!.postMessage(null)
}

async function run() {
  const { values } = parseArgs({ options: {
    map: { type: 'string' }, skill: { type: 'string', default: 'easy' }, rounds: { type: 'string', default: '30' }, hands: { type: 'string', default: 'middle' },
    bots: { type: 'string', default: '6' }, threads: { type: 'string', default: '6' }, seed: { type: 'string', default: '1' },
  } })
  const total = Number(values.rounds), rounds: Round[] = []
  if (!values.map || !(values.hands! in hands)) { console.log('node tools/play/newcomer.ts --map <id> [--skill easy] [--rounds 30] [--hands shooter|steady|middle|shaky|first|steps] [--bots 6] [--threads 6] [--seed 1]'); process.exitCode = 2; return }
  let next = 0
  await Promise.all(Array.from({ length: Math.min(total, Number(values.threads)) }, () => new Promise<void>((done, fail) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { newcomer: true, id: values.map, skill: values.skill, bots: Number(values.bots), kind: values.hands } })
    worker.on('error', fail)
    worker.on('message', (round: Round | null) => {
      if (round) rounds.push(round)
      if (next < total) worker.postMessage(Number(values.seed) + next++)
      else void worker.terminate().then(() => done())
    })
  })))
  const sum = (of: (r: Round) => number) => rounds.reduce((s, r) => s + of(r), 0), mean = (of: (r: Round) => number) => sum(of) / total, won = mean(r => r.won)
  console.log(`${values.map}, ${values.skill}, ${values.hands} hands, ${total} rounds: wins ${(won * 100).toFixed(0)}% ± ${(Math.sqrt(won * (1 - won) / total) * 100).toFixed(0)}, ${mean(r => r.seconds).toFixed(0)} s, ` +
    `${(sum(r => r.kills) / Math.max(1, sum(r => r.deaths))).toFixed(2)} kills per death, damage a minute ${(sum(r => r.damage) / sum(r => r.alive) * 60).toFixed(0)} (a bot ${(sum(r => r.others) / sum(r => r.seconds) * 60).toFixed(0)}), ` +
    `work ${mean(r => r.work).toFixed(1)} (a friend ${mean(r => r.friends).toFixed(1)}, a foe ${mean(r => r.foes).toFixed(1)}), dead within 10 s of Go ${(mean(r => r.early) * 100).toFixed(0)}%, place ${mean(r => r.place).toFixed(1)} of ${values.bots} with ${mean(r => r.points).toFixed(1)} points (a bot ${mean(r => r.theirs).toFixed(1)})`)
  const parts = rounds.flatMap(r => r.parts), share = (of: (p: Part) => boolean) => `${(parts.filter(of).length / parts.length * 100).toFixed(0)}%`
  const middle = (of: (p: Part) => number | null) => { const list = parts.map(of).filter(v => v !== null).sort((a, b) => a - b); return list.length ? `${list[list.length >> 1].toFixed(1)} s in ${(list.length / parts.length * 100).toFixed(0)}%` : 'never' }
  console.log(`  ${parts.length} parts of matches: dealt nothing ${share(p => !p.dealt)}, took nothing ${share(p => !p.took)}, neither ${share(p => !p.dealt && !p.took)}; a rival in view after ${middle(p => p.seen)}, first hit after ${middle(p => p.met)}` +
    `${parts.some(p => p.wheel !== null) ? `, first work after ${middle(p => p.wheel)}` : ''}; deaths per part that a rival got ${(parts.reduce((s, p) => s + p.lost, 0) / parts.length).toFixed(2)}, and of all deaths by water ${(parts.reduce((s, p) => s + p.water, 0) / parts.length).toFixed(2)}, a fall ${(parts.reduce((s, p) => s + p.fell, 0) / parts.length).toFixed(2)}`)
}
