import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import type { Skill } from '../../src/bots/index.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { ensureNav, loadMap, readNav } from './maps.ts'
import { playRound } from './round.ts'

// How safe and how near to the next fight the places are where runners return. Openings do not count.

const help = `node tools/play/returns.ts --map <id> [--bots 2,4,8] [--rounds 36] [--seed 1] [--skill hard] [--threads 6]`

/** One new life. Times are seconds after the return, Infinity for never. */
interface Life { start: number; near: number; seen: boolean; hit: number; fight: number; dead: number; /** The round still lasted five seconds. */ whole: boolean }

if (isMainThread) await main()
else {
  const { id, skill } = workerData as { id: string; skill: Skill }, map = await loadMap(id), nav = readNav(id)
  parentPort!.on('message', ([bots, seed]: [number, number]) => {
    const lives: (Life & { at: number })[] = [], now: (Life & { at: number } | undefined)[] = []
    let end = 0
    playRound({ map, nav, bots, seed, skills: [skill], settings: {}, trace: false, watch(world) {
      end = world.tick
      for (const e of world.events) {
        const age = (life?: { at: number }) => life ? (world.tick - life.at) / TICK : Infinity
        if (e.type === 'spawn') {
          now[e.slot] = undefined
          if (world.tick <= world.liveFrom) continue
          const r = world.runners[e.slot], foes = world.runners.filter(o => o.alive && world.enemies(o, r))
          const from = (map.spawns ?? map.level.spawns).map(({ at: [x, y, z] }) => Math.hypot(x - r.x, y - r.y, z - r.z))
          lives.push(now[e.slot] = {
            at: world.tick, start: from.indexOf(Math.min(...from)), near: Math.min(...foes.map(o => Math.hypot(o.x - r.x, o.y - r.y, o.z - r.z))),
            seen: foes.some(o => world.space.sees(o.x, o.y + 1.62, o.z, r.x, r.y + 1.5, r.z)), hit: Infinity, fight: Infinity, dead: Infinity, whole: false,
          })
        } else if (e.type === 'hit' && e.attacker >= 0 && e.attacker !== e.slot) {
          const hurt = now[e.slot]
          if (hurt) hurt.hit = Math.min(hurt.hit, age(hurt))
          for (const life of [hurt, now[e.attacker]]) if (life) life.fight = Math.min(life.fight, age(life))
        } else if (e.type === 'death' && now[e.slot]) { now[e.slot]!.dead = age(now[e.slot]); now[e.slot] = undefined }
      }
    } })
    for (const life of lives) life.whole = life.at + 5 * TICK <= end
    parentPort!.postMessage({ bots, lives })
  })
}

async function main() {
  const { values: v } = parseArgs({ options: {
    map: { type: 'string' }, bots: { type: 'string', default: '2,4,8' }, rounds: { type: 'string', default: '36' }, seed: { type: 'string', default: '1' }, skill: { type: 'string', default: 'hard' }, threads: { type: 'string', default: '6' },
  } })
  if (!v.map) { console.log(help); process.exitCode = 2; return }
  await ensureNav(v.map, Number(v.threads), text => console.error(text))
  const counts = v.bots.split(',').map(Number), all = new Map(counts.map(bots => [bots, [] as Life[]]))
  const jobs = counts.toSorted((a, b) => b - a).flatMap(bots => Array.from({ length: Number(v.rounds) }, (_, i) => [bots, Number(v.seed) + i]))
  await Promise.all(Array.from({ length: Math.min(jobs.length, Number(v.threads)) }, () => new Promise<void>((done, fail) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { id: v.map, skill: v.skill } })
    const go = () => { const job = jobs.shift(); if (job) worker.postMessage(job); else { void worker.terminate(); done() } }
    worker.on('error', fail)
    worker.on('message', ({ bots, lives }: { bots: number; lives: Life[] }) => { all.get(bots)!.push(...lives); go() })
    go()
  })))
  console.log(`${v.map}, ${v.rounds} rounds each, ${v.skill}`)
  console.log('runners  returns  fight in 5 s  hit in 3 s  enemy in 12 m  in view  down in 4 s  metres to the nearest enemy (10%, middle, 90%)')
  for (const [bots, lives] of all) {
    const share = (of: Life[], is: (life: Life) => boolean) => (of.filter(is).length / Math.max(1, of.length) * 100).toFixed(1) + '%'
    const whole = lives.filter(l => l.whole), near = lives.map(l => l.near).filter(Number.isFinite).sort((a, b) => a - b), at = (q: number) => near[Math.floor(near.length * q)]?.toFixed(0) ?? '-'
    console.log([String(bots).padStart(7), String(lives.length).padStart(7), share(whole, l => l.fight <= 5).padStart(12), share(lives, l => l.hit <= 3).padStart(10), share(lives, l => l.near < 12).padStart(13), share(lives, l => l.seen).padStart(7), share(lives, l => l.dead <= 4).padStart(11), `${at(0.1)} ${at(0.5)} ${at(0.9)}`.padStart(12)].join('  '))
    const starts = [...new Set(whole.map(l => l.start))].sort((a, b) => a - b)
    console.log('         fights per start ' + starts.map(i => { const of = whole.filter(l => l.start === i); return `${i}: ${of.filter(l => l.fight <= 5).length} of ${of.length}` }).join(', '))
  }
}
