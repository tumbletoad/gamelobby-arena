import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { createBots } from '../../src/bots/index.ts'
import { skillNames, type Skill } from '../../src/bots/skill.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { MapSim, Rules } from '../../src/map/contract.ts'
import { createRandom } from '../../src/sim/random.ts'
import { TICK, items, tools, vitals } from '../../src/sim/tuning.ts'
import { World } from '../../src/sim/world.ts'

// Measures the tools against each other: two bots of the same skill on open ground, one tool each,
// at a distance that both hold. No Ram, no charges, no cover.
//
//   node tools/play/arms.ts --skill hard --duels 100
//   node tools/play/arms.ts --set breaker.damage=15,plumbline.wait=150   tries other numbers, times in steps

const names = ['riveter', 'breaker', 'arc', 'piledriver', 'plumbline'] as const
const LIMIT = 25 * TICK

const field: MapSim = (() => {
  const b = new LevelBuilder()
  b.box([-70, -1, -70], [70, 0, 70], { name: 'floor' })
  for (const s of [-1, 1]) {
    b.box([Math.min(70 * s, 71 * s), 0, -70], [Math.max(70 * s, 71 * s), 20, 70], { name: 'wall x' })
    b.box([-70, 0, Math.min(70 * s, 71 * s)], [70, 20, Math.max(70 * s, 71 * s)], { name: 'wall z' })
  }
  b.spawn([-20, 0, 0], 270); b.spawn([20, 0, 0], 90)
  const level = b.finish(-10)
  const rules = (): Rules => ({
    state: {}, fields: {}, points: [0, 0], teamPoints: [], targets: [], machine() {}, step() {}, died() {}, outcome: () => null, goals: () => [],
  })
  return { id: 'field', teams: 0, level, rules }
})()

/** Tries other numbers for this run only. The game keeps its own. Returns the way back. */
export function change(text: string): () => void {
  const undo: (() => void)[] = []
  for (const part of text.split(',').filter(Boolean)) {
    const [path, value] = part.split('='), keys = path.split('.'), last = keys.pop()!
    // `items.arc.wait` reaches the pads, everything else the tools.
    const root = keys[0] === 'items' ? { items } : tools
    const at = keys.reduce<Record<string, unknown> | undefined>((o, k) => o?.[k] as Record<string, unknown>, root as unknown as Record<string, unknown>)
    if (!at || typeof at[last] !== 'number' || !Number.isFinite(Number(value))) throw new Error(`No number "${path}" in tools, or "${value}" is no number`)
    const old = at[last]
    undo.push(() => { at[last] = old })
    at[last] = Number(value)
  }
  return () => { for (const back of undo.reverse()) back() }
}

interface Duel { winner: number; /** Seconds from the start of the fight. */ time: number; used: [number, number]; hurt: [number, number] }

/** One fight. A `harmless` second bot only moves. */
function duel(a: number, b: number, range: number, skill: Skill, seed: number, harmless: boolean): Duel {
  const random = createRandom(seed)
  const world = new World(field, { teams: [-1, -1], settings: {}, random: createRandom(seed + 1), countdown: 1 })
  const crew = createBots(world, { slots: [0, 1], skill, random, nav: null })
  const turn = random() * Math.PI * 2, tool = [a, b]
  const place = () => world.runners.forEach((r, i) => {
    const side = i ? 1 : -1
    r.x = Math.cos(turn) * range / 2 * side; r.z = Math.sin(turn) * range / 2 * side; r.y = 0
    r.yaw = Math.round(Math.atan2(r.x, r.z) / (Math.PI * 2) * (1 << 20)) & (1 << 20) - 1
    r.owned = 1 << tool[i]; r.tool = r.toolNext = tool[i]; r.charges = 0; r.safeLeft = 0
    r.health = vitals.health; r.shield = vitals.shield
    crew.bots.get(i)!.orders = { tool: tool[i], range, harmless: harmless && i === 1 }
  })
  const used: [number, number] = [0, 0]
  world.step([crew.command(0), crew.command(1)])
  place()
  const start = world.tick
  while (world.tick - start < LIMIT) {
    // Ammunition never ends here, or the Riveter would finish the fight.
    world.runners.forEach((r, i) => { if (tool[i]) r.ammo[tool[i]] = 9 })
    world.step([crew.command(0), crew.command(1)])
    for (const e of world.events) {
      if (e.type === 'fire' && e.tool === tool[e.slot]) used[e.slot]++
      if (e.type === 'death') return { winner: 1 - e.slot, time: (world.tick - start) / TICK, used, hurt: [world.tally[0].damage, world.tally[1].damage] }
    }
  }
  return { winner: -1, time: LIMIT / TICK, used, hurt: [world.tally[0].damage, world.tally[1].damage] }
}

interface Job { a: number; b: number; range: number; harmless: boolean }
interface Result extends Job { wins: number; losses: number; none: number; times: number[]; used: number; hurt: number; seconds: number }

export function run(job: Job, skill: Skill, duels: number): Result {
  const out: Result = { ...job, wins: 0, losses: 0, none: 0, times: [], used: 0, hurt: 0, seconds: 0 }
  for (let i = 0; i < duels; i++) {
    // Swap the seats every other fight, so no order of play helps one tool.
    const swap = !job.harmless && i % 2 === 1
    const d = duel(swap ? job.b : job.a, swap ? job.a : job.b, job.range, skill, i * 977 + job.a * 31 + job.b * 7 + job.range, job.harmless)
    const me = swap ? 1 : 0
    if (d.winner < 0) out.none++
    else if (d.winner === me) out.wins++
    else out.losses++
    if (d.winner >= 0) out.times.push(d.time)
    out.used += d.used[me]; out.hurt += d.hurt[me]; out.seconds += d.time
  }
  return out
}

if (!isMainThread && workerData?.arms) {
  const { jobs, skill, duels, set } = workerData as { jobs: Job[]; skill: Skill; duels: number; set: string }
  change(set)
  parentPort!.postMessage(jobs.map(job => run(job, skill, duels)))
} else if (process.argv[1] === fileURLToPath(import.meta.url)) await main()

async function main() {
  const { values } = parseArgs({ options: { skill: { type: 'string', default: 'hard' }, duels: { type: 'string', default: '100' }, threads: { type: 'string', default: '6' }, ranges: { type: 'string', default: '3,5,12,25,40' }, set: { type: 'string', default: '' }, help: { type: 'boolean' } } })
  if (values.help || !skillNames.includes(values.skill as Skill)) {
    console.log('node tools/play/arms.ts [--skill easy|regular|hard|expert] [--duels 100] [--ranges 3,5,12,25,40] [--set breaker.damage=15,...] [--threads 6]')
    process.exit(values.help ? 0 : 1)
  }
  const skill = values.skill as Skill, duels = Number(values.duels), threads = Math.max(1, Number(values.threads))
  const ranges = values.ranges.split(',').map(Number)
  change(values.set)
  const jobs: Job[] = []
  for (const range of ranges) for (let a = 0; a < 5; a++) {
    jobs.push({ a, b: 0, range, harmless: true })
    for (let b = a + 1; b < 5; b++) jobs.push({ a, b, range, harmless: false })
  }
  const began = performance.now()
  const parts = await Promise.all(Array.from({ length: threads }, (_, t) => new Promise<Result[]>((done, fail) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { arms: true, jobs: jobs.filter((_, i) => i % threads === t), skill, duels, set: values.set } })
    w.once('message', done); w.once('error', fail)
  })))
  const all = parts.flat()
  const middle = (list: number[]) => list.length ? [...list].sort((p, q) => p - q)[list.length >> 1] : NaN
  const cell = (text: string, width = 11) => text.padStart(width)
  if (values.set) console.log('With ' + values.set)
  console.log(`Tools against each other, ${skill} bots, ${duels} fights per number, both start with ${vitals.health} health and ${vitals.shield} shield, endless ammunition, ${((performance.now() - began) / 1000).toFixed(0)} s\n`)
  console.log('SECONDS TO KILL a runner that moves but does not shoot (median, share of tries that worked, damage per shot)')
  console.log(cell('', 12) + ranges.map(r => cell(r + ' m', 18)).join(''))
  names.forEach((name, a) => console.log(name.padEnd(12) + ranges.map(range => {
    const r = all.find(x => x.harmless && x.a === a && x.range === range)!
    return cell(r.wins ? `${middle(r.times).toFixed(1)}s ${Math.round(r.wins / duels * 100)}% ${(r.hurt / Math.max(1, r.used)).toFixed(1)}` : `none ${(r.hurt / Math.max(1, r.used)).toFixed(1)}`, 18)
  }).join('')))
  console.log('\nDAMAGE IN ONE LOAD at the hit rates above')
  names.forEach((name, a) => {
    const ammo = (tools[name] as { ammo?: number }).ammo
    if (ammo) console.log(name.padEnd(12) + ranges.map(range => { const r = all.find(x => x.harmless && x.a === a && x.range === range)!; return cell(String(Math.round(r.hurt / Math.max(1, r.used) * ammo)), 18) }).join(''))
  })
  for (const range of ranges) {
    console.log(`\nFIGHTS WON at ${range} m, row against column, in % of decided fights`)
    console.log(cell('', 12) + names.map(n => cell(n)).join('') + cell('average'))
    names.forEach((name, a) => {
      const shares: number[] = []
      const row = names.map((_, b) => {
        if (a === b) return cell('-')
        const r = all.find(x => !x.harmless && x.range === range && x.a === Math.min(a, b) && x.b === Math.max(a, b))!
        const decided = r.wins + r.losses
        if (decided < duels * 0.1) return cell('no end')
        const share = (a < b ? r.wins : r.losses) / decided
        shares.push(share)
        return cell(Math.round(share * 100) + '%')
      })
      console.log(name.padEnd(12) + row.join('') + cell(shares.length ? Math.round(shares.reduce((s, v) => s + v, 0) / shares.length * 100) + '%' : '-'))
    })
  }
}
