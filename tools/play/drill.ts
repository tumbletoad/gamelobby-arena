import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { LevelBuilder } from '../../src/map/build.ts'
import type { MapSim, Point } from '../../src/map/contract.ts'
import { Nav, STATIC, Way, wayNames } from '../../src/bots/nav.ts'
import { Routes } from '../../src/bots/routes.ts'
import { createRandom, seedFrom } from '../../src/sim/random.ts'
import * as tuning from '../../src/sim/tuning.ts'
import { Tool, type Runner } from '../../src/sim/types.ts'
import { plainRules } from '../../tests/sim/yard.ts'
import { Course, hands, mean, quantile, type Hand, type HandName, type Start, type Try } from './hand.ts'
import { leap, leaps, type Reach } from './leap.ts'
import { loadMap, readNav } from './maps.ts'
import { Traveller, plan, type Kit } from './route.ts'
import { Follower, type Style } from './runner.ts'

// What movement is worth: the plain way against the same way played well, with scripted hands.
//
//   node tools/play/drill.ts                                 lanes and single moves
//   node tools/play/drill.ts --map sluice --routes 40        real routes of a map
//   node tools/play/drill.ts --set slide.push=1,move.strafe=50   the same with other numbers

const run: Style = { name: 'run' }
/** The best of some hundred tried ways for a practised hand over 15 to 60 m. */
const styles: Style[] = [
  run,
  { name: 'run and slide', slide: true },
  { name: 'hop', hop: true, runUp: 0.5 },
  { name: 'slide hop', hop: true, slide: true, runUp: 0.15 },
  { name: 'strafe hop', hop: true, strafe: true, sweep: 110, swing: 20, runUp: 0.35, circle: 0.25, spin: 360, lead: 45 },
  { name: 'slide, strafe hop', hop: true, slide: true, strafe: true, sweep: 110, swing: 22, runUp: 0.2, circle: 0.1, spin: 320, lead: 40 },
]

interface Lane { name: string; path: Point[]; level(): MapSim; speed?: number }
const flat = (make: (b: LevelBuilder) => void): MapSim => {
  const b = new LevelBuilder()
  make(b)
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([0, 0, 0], 0); b.spawn([3, 0, 0], 0)
  return { id: 'lane', teams: 0, level: b.finish(-30), rules: plainRules }
}
const straight = (length: number): Lane => ({ name: `straight, ${length} m`, path: [[0, 0, 0], [0, 0, -length]], level: () => flat(b => b.box([-60, -1, -120], [60, 0, 20])) })
/** Rooms of 12 m and doors of 3 m that do not line up. */
const rooms: Lane = {
  name: 'five rooms, doors 6 m apart', path: [[0, 0, 0], [3, 0, -12], [-3, 0, -24], [3, 0, -36], [-3, 0, -48], [0, 0, -60]],
  level: () => flat(b => {
    b.box([-9, -1, -80], [9, 0, 10])
    b.box([-10, 0, -80], [-9, 6, 10]); b.box([9, 0, -80], [10, 6, 10])
    ;[3, -3, 3, -3].forEach((x, i) => { const z = -12 * (i + 1); b.box([-9, 0, z - 0.4], [x - 1.5, 6, z + 0.4]); b.box([x + 1.5, 0, z - 0.4], [9, 6, z + 0.4]) })
  }),
}
const down: Lane = { name: 'ramp down 4 m, then 20 m', path: [[0, 4, 0], [0, 4, -3], [0, 0, -13], [0, 0, -33]], level: () => flat(b => { b.box([-6, 3, -3], [6, 4, 10]); b.ramp([0, 0, -13], [0, 4, -3], 12, 0.5); b.box([-60, -1, -90], [60, 0, 20]) }) }
const up: Lane = { name: '10 m, then ramp up 4 m', path: [[0, 0, 0], [0, 0, -10], [0, 4, -20], [0, 4, -23]], level: () => flat(b => { b.box([-60, -1, -90], [60, 0, 20]); b.ramp([0, 0, -10], [0, 4, -20], 12, 0.5); b.box([-6, 3, -50], [6, 4, -20]) }) }
const lanes: Lane[] = [straight(15), straight(30), straight(60), rooms, down, up]

/** Tries of one way: how long, how often slower than the plain one, and what that costs. */
interface Score { time: number; low: number; high: number; slower: number; cost: number; dead: number; hurt: number; top: number }
function score(tries: Try[], plain: number): Score {
  const times = tries.map(t => t.time), slow = tries.filter(t => t.time > plain + 0.15)
  return {
    time: quantile(times, 0.5), low: quantile(times, 0.1), high: quantile(times, 0.9), slower: slow.length / tries.length, cost: slow.length ? mean(slow.map(t => t.time - plain)) : 0,
    dead: tries.filter(t => t.dead).length / tries.length, hurt: mean(tries.map(t => t.hurt)), top: mean(tries.map(t => t.top)),
  }
}
const times = (hand: Hand, n: number) => Array.from({ length: hand.slip ? n : 2 }, (_, i) => i + 1)

type Job = { kind: 'lane'; lane: number; tries: number } | { kind: 'leap'; move: number; tries: number } | { kind: 'route'; map: string; from: number; to: number; names: string; tries: number }
interface LaneResult { kind: 'lane'; name: string; rows: { style: string; hands: Record<string, Score> }[] }
interface LeapResult { kind: 'leap'; name: string; note: string; hands: Record<string, Reach & { sure: number; sureHigh: number }> }
interface Way1 { ways: string; style: string; hands: Record<string, Score> }
interface RouteResult { kind: 'route'; map: string; names: string; plain: number; plainWays: string; well: Way1; easy: Way1; short: Partial<Record<Kit, Way1>> }
type Result = LaneResult | LeapResult | RouteResult

const names = Object.keys(hands) as HandName[]

function runLane(job: Extract<Job, { kind: 'lane' }>): LaneResult {
  const lane = lanes[job.lane], course = new Course(lane.level()), last = lane.path[lane.path.length - 1], before = lane.path[lane.path.length - 2]
  // The path goes on behind the line, so nobody brakes for it.
  const more = Math.hypot(last[0] - before[0], last[2] - before[2]), path = [...lane.path, [last[0] + (last[0] - before[0]) / more * 12, last[1], last[2] + (last[2] - before[2]) / more * 12] as Point]
  const go = (style: Style, hand: Hand, seed: number) => course.run(new Follower(path, style), hand, seed, { x: path[0][0], y: path[0][1], z: path[0][2], yaw: 0 }, r => r.z < last[2], 20)
  const plain = go(run, hands.exact, 1).time
  return { kind: 'lane', name: lane.name, rows: styles.map(style => ({ style: style.name, hands: Object.fromEntries(names.map(n => [n, score(times(hands[n], job.tries).map(s => go(style, hands[n], s)), plain)])) })) }
}

function runLeap(job: Extract<Job, { kind: 'leap' }>): LeapResult {
  const move = leaps[job.move]
  return { kind: 'leap', name: move.name, note: move.note, hands: Object.fromEntries(names.map(n => {
    const all = times(hands[n], job.tries).map(s => leap(move, hands[n], s)), of = (key: keyof Reach, part = 0.5) => quantile(all.map(a => a[key]), part)
    return [n, { gap: of('gap'), sure: of('gap', 0.1), high: of('high'), sureHigh: of('high', 0.1), speed: of('speed'), hurt: of('hurt'), time: of('time') }]
  })) }
}

interface Place { map: MapSim; course: Course; nav: Nav; routes: Routes }
const places = new Map<string, Promise<Place>>()
const place = (id: string) => {
  let p = places.get(id)
  if (!p) places.set(id, p = (async () => {
    const map = await loadMap(id), data = readNav(id)
    if (!data) throw new Error('No navigation for ' + id + '. Run tools/play/nav.ts first')
    const course = new Course(map), nav = new Nav(data)
    return { map, course, nav, routes: new Routes(nav, course.world.space) }
  })())
  return p
}

const kits: Record<Kit, Partial<Runner>> = {
  plain: {}, body: {},
  slug: { owned: 1 | 1 << Tool.piledriver, ammo: [0, 0, 0, 8, 0], tool: Tool.piledriver, toolNext: Tool.piledriver },
  tether: { owned: 1 | 1 << Tool.arc, ammo: [0, 0, 140, 0, 0], tool: Tool.arc, toolNext: Tool.arc },
}

async function runRoute(job: Extract<Job, { kind: 'route' }>): Promise<RouteResult | null> {
  const { course, nav, routes } = await place(job.map), a = job.from, b = job.to, random = createRandom(seedFrom(job.names)), LIMIT = 16
  const to: Point = [nav.x[b], nav.y[b], nav.z[b]], pick = (...list: number[]) => list[Math.floor(random() * list.length)]
  const waysOf = (kit: Kit) => plan(routes, a, b, kit)?.links.map(k => nav.way[k]).filter(w => w > Way.fall).map(w => wayNames[w]).join(' ') ?? null
  const start = (kit: Kit): Start => {
    const first = plan(routes, a, b, kit)!.links[0], x = nav.x[nav.to[first]] - nav.x[a], z = nav.z[nav.to[first]] - nav.z[a]
    return { x: nav.x[a], y: nav.y[a], z: nav.z[a], yaw: Math.atan2(-x, -z) * 180 / Math.PI, more: kits[kit] }
  }
  const go = (kit: Kit, style: Style, hand: Hand, seeds: number[]) => {
    const player = new Traveller(routes, b, kit, style), from = start(kit)
    return seeds.map(s => course.run(player, hand, s, from, r => Math.hypot(r.x - to[0], r.z - to[2]) < 1.2 && Math.abs(r.y - to[1]) < 1.4, LIMIT))
  }
  const plainWays = waysOf('plain')
  if (plainWays === null) return null
  const first = go('plain', run, hands.practised, times(hands.practised, 12))
  const plain = quantile(first.map(t => t.time), 0.5)
  // Where the script itself loses its way, the comparison says nothing.
  if (plain > plan(routes, a, b, 'plain')!.time * 1.15 + 0.3 || first.filter(t => !t.done).length > 2) return null
  // Somebody who knows the route has found out what works on it.
  const tried = [...styles.slice(1), ...Array.from({ length: 48 }, (): Style => {
    const strafe = random() < 0.6
    return {
      name: strafe ? 'strafe' : 'slide hop', hop: true, strafe, slide: !strafe || random() < 0.7, sweep: pick(90, 110, 140, 180, 230), swing: pick(8, 14, 20, 28, 40), runUp: pick(0.1, 0.2, 0.35, 0.6),
      ...(strafe && random() < 0.6 && { circle: pick(0.1, 0.18, 0.25), spin: pick(200, 300, 360), lead: pick(0, 20, 45) }), bend: pick(0.3, 0.5, 0.75, 1.1), least: pick(3.5, 6, 9, 13),
    }
  })]
  const value = (tries: Try[]) => mean(tries.map(t => t.dead ? LIMIT : t.time))
  const ranked = tried.map(style => ({ style, v: value(go('plain', style, hands.practised, [101, 102, 103])) })).sort((x, y) => x.v - y.v).slice(0, 6)
    .map(({ style }) => ({ style, v: value(go('plain', style, hands.practised, Array.from({ length: 14 }, (_, i) => 200 + i))) })).sort((x, y) => x.v - y.v)
  const rate = (kit: Kit, style: Style, ways: string): Way1 => ({ ways, style: style.name, hands: Object.fromEntries(names.map(n => [n, score(go(kit, style, hands[n], times(hands[n], job.tries)), plain)])) })
  const best = ranked[0].style, short: RouteResult['short'] = {}
  for (const kit of ['body', 'slug', 'tether'] as const) {
    const ways = waysOf(kit)
    if (ways === null || ways === plainWays || !(kit === 'body' ? /kick|ram|jump/ : kit === 'slug' ? /slug/ : /tether/).test(ways)) continue
    const quick = [run, best].map(style => ({ style, v: value(go(kit, style, hands.practised, Array.from({ length: 10 }, (_, i) => 300 + i))) })).sort((x, y) => x.v - y.v)[0]
    short[kit] = rate(kit, quick.style, ways)
  }
  return { kind: 'route', map: job.map, names: job.names, plain, plainWays, well: rate('plain', best, plainWays), easy: rate('plain', styles[3], plainWays), short }
}

/** Changes numbers of the game for this run, such as slide.push=1. */
function change(text: string) {
  for (const part of text.split(',').filter(Boolean)) {
    const [path, value] = part.split('='), keys = path.split('.'), last = keys.pop()!
    const at = keys.reduce<Record<string, unknown> | undefined>((o, k) => o?.[k] as Record<string, unknown>, tuning as unknown as Record<string, unknown>)
    if (!at || typeof at[last] !== 'number' || !Number.isFinite(Number(value))) throw new Error(`No number "${path}" in the tuning, or "${value}" is no number`)
    at[last] = Number(value)
  }
}

/** Pairs of places that people go between: what the rules ask for, the things that lie around, the named places and the starts. */
async function pairs(id: string, count: number, seed: number): Promise<Job[]> {
  const { map, course, nav, routes } = await place(id), random = createRandom(seed), found: { name: string; node: number }[] = []
  const add = (name: string, [x, y, z]: Point) => {
    const node = nav.nodeAt(x, y, z)
    if (node < 0 || nav.base[node] !== STATIC || Math.hypot(nav.x[node] - x, nav.z[node] - z) > 2.5 || Math.abs(nav.y[node] - y) > 1.6) return
    if (!found.some(f => Math.hypot(nav.x[f.node] - nav.x[node], nav.y[f.node] - nav.y[node], nav.z[f.node] - nav.z[node]) < 3.5)) found.push({ name, node })
  }
  course.world.spawn(course.r)
  course.world.rules.goals(course.world, course.r).forEach((g, i) => add('goal ' + (i + 1), [g.x, g.y, g.z]))
  for (const [name, m] of Object.entries(map.level.marks)) add(name, m.at)
  for (const item of map.level.items) add(item.kind, item.at)
  map.level.spawns.forEach((s, i) => add('start ' + (i + 1), s.at))
  const all: Job[] = []
  for (const a of found) for (const b of found) {
    if (a === b) continue
    const way = plan(routes, a.node, b.node, 'plain')
    if (way && way.time > 2.5 && way.time < 9) all.push({ kind: 'route', map: id, from: a.node, to: b.node, names: `${a.name} to ${b.name}`, tries: 40 })
  }
  for (let i = all.length - 1; i > 0; i--) { const k = Math.floor(random() * (i + 1)); [all[i], all[k]] = [all[k], all[i]] }
  return all.slice(0, count)
}

const s2 = (v: number) => v.toFixed(2), s1 = (v: number) => v.toFixed(1), pc = (v: number) => (v * 100).toFixed(0) + '%'
function print(results: Result[]) {
  const lane = results.filter(r => r.kind === 'lane'), jump = results.filter(r => r.kind === 'leap'), route = results.filter(r => r.kind === 'route')
  if (lane.length) console.log('LANES, from standing. Seconds, saved against plain running, highest speed, and how often it was slower than plain running and by how much.')
  for (const { name, rows } of lane) {
    const plain = rows[0].hands.exact.time
    console.log(`\n${name}: ${s2(plain)} s plain`)
    for (const { style, hands: h } of rows.slice(1)) console.log('  ' + style.padEnd(20) + names.map(n => `${n} ${s2(h[n].time)} (${pc(1 - h[n].time / plain).padStart(3)}) ${s1(h[n].top)} m/s${h[n].slower ? `, slower ${pc(h[n].slower)} by ${s2(h[n].cost)} s` : ''}`.padEnd(48)).join(''))
  }
  if (jump.length) console.log('\nSINGLE MOVES. Widest gap to a floor of the same height, height of the feet, speed at the landing, damage to oneself. In brackets what 9 of 10 tries reach.')
  for (const { name, note, hands: h } of jump) console.log('  ' + name.padEnd(16) + names.map(n => `${n} ${s1(h[n].gap)} m (${s1(h[n].sure)}), high ${s1(h[n].high)} (${s1(h[n].sureHigh)}), ${s1(h[n].speed)} m/s${h[n].hurt > 0.5 ? ', costs ' + h[n].hurt.toFixed(0) : ''}`.padEnd(62)).join('') + note)
  for (const map of new Set(route.map(r => r.map))) {
    const mine = route.filter(r => r.map === map), saved = (w: Way1 | null | undefined, r: RouteResult, n: string) => w ? r.plain - w.hands[n].time : 0
    console.log(`\nROUTES of ${map}: ${mine.length} pairs of places, plain median ${s1(quantile(mine.map(r => r.plain), 0.5))} s`)
    for (const n of ['practised', 'learning']) {
      for (const [label, of] of [['best way found', (r: RouteResult) => r.well], ['slide hop everywhere', (r: RouteResult) => r.easy]] as const) {
        const gain = mine.map(r => saved(of(r), r, n) / r.plain), slow = mine.filter(r => of(r).hands[n].slower)
        console.log(`  same route, ${label}, ${n}: saves ${s2(quantile(mine.map(r => saved(of(r), r, n)), 0.5))} s in the median (${pc(quantile(gain, 0.5))}, best tenth ${pc(quantile(gain, 0.9))}). Slower than plain ${pc(mean(mine.map(r => of(r).hands[n].slower)))} of tries, then by ${slow.length ? s2(mean(slow.map(r => of(r).hands[n].cost))) : '0'} s. Deaths ${pc(mean(mine.map(r => of(r).hands[n].dead)))}`)
      }
      for (const kit of ['body', 'slug', 'tether'] as const) {
        const has = mine.filter(r => r.short[kit]), good = has.filter(r => saved(r.short[kit], r, n) > r.plain * 0.1)
        if (!has.length) continue
        const h = (r: RouteResult) => r.short[kit]!.hands[n]
        console.log(`  ${{ body: 'jumps, kicks and the Ram', slug: 'with the Piledriver', tether: 'with the Arc', plain: '' }[kit]}, ${n}: another way on ${has.length} of ${mine.length} routes, more than 10% quicker on ${good.length}. Those save ${good.length ? s2(quantile(good.map(r => saved(r.short[kit], r, n)), 0.5)) : '0'} s in the median, slower ${good.length ? pc(mean(good.map(r => h(r).slower))) : '-'} of tries by ${good.length ? s2(mean(good.map(r => h(r).cost))) : '-'} s, deaths ${good.length ? pc(mean(good.map(r => h(r).dead))) : '-'}, damage ${good.length ? mean(good.map(r => h(r).hurt)).toFixed(0) : '-'}`)
      }
    }
    const count = (key: string) => mine.filter(r => r.well.style.includes(key)).length
    console.log(`  the best way uses the strafe keys on ${count('strafe')} routes and only slides and jumps on ${mine.length - count('strafe')}`)
    const top = mine.flatMap(r => [['well', r.well] as const, ...Object.entries(r.short)].map(([kit, w]) => ({ r, kit, w, s: saved(w, r, 'practised') }))).sort((x, y) => y.s - x.s)
    console.log('  the most time saved by a practised hand:')
    for (const { r, kit, w, s } of top.slice(0, 12)) console.log(`    ${r.names.padEnd(40)} plain ${s2(r.plain)} s, ${kit} ${s2(r.plain - s)} s${w.hands.practised.slower ? `, slower ${pc(w.hands.practised.slower)} by ${s2(w.hands.practised.cost)}` : ''}  ${w.style}${w.ways ? ', ' + w.ways : ''}`)
  }
}

if (!isMainThread && (workerData as { drill?: string } | null)?.drill !== undefined) {
  change(workerData.drill)
  for (const hand of Object.values(hands)) hand.rate = workerData.rate
  parentPort!.on('message', async (job: Job) => parentPort!.postMessage(job.kind === 'lane' ? runLane(job) : job.kind === 'leap' ? runLeap(job) : await runRoute(job)))
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { map: { type: 'string' }, routes: { type: 'string', default: '40' }, tries: { type: 'string', default: '60' }, seed: { type: 'string', default: '1' }, threads: { type: 'string', default: '6' }, set: { type: 'string', default: '' }, rate: { type: 'string', default: '240' }, json: { type: 'boolean', default: false } } })
  change(values.set)
  const tries = Number(values.tries)
  const jobs: Job[] = values.map ? (await Promise.all(values.map.split(',').map(id => pairs(id, Number(values.routes), Number(values.seed))))).flat()
    : [...lanes.map((_, lane): Job => ({ kind: 'lane', lane, tries })), ...leaps.map((_, move): Job => ({ kind: 'leap', move, tries }))]
  const results: (Result | null)[] = jobs.map(() => null)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(jobs.length, Number(values.threads)) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { drill: values.set, rate: Number(values.rate) } })
    let at = -1
    const more = () => { if (next < jobs.length) w.postMessage(jobs[at = next++]); else { done(); void w.terminate() } }
    w.on('message', (r: Result | null) => { results[at] = r; more() })
    w.on('error', fail)
    more()
  })))
  const good = results.filter(r => r !== null)
  if (values.json) console.log(JSON.stringify(good)); else print(good)
  if (good.length < jobs.length) console.log(`\n${jobs.length - good.length} routes left out, because the script lost its way even when it only ran.`)
}
