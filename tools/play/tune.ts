import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import type { Skill } from '../../src/bots/skill.ts'
import { change, run } from './arms.ts'

// Scores sets of tool numbers against what each tool is for. Each target is a share of won fights
// between two tools at one distance. Prints how far each set is from all of them.
//
//   node tools/play/tune.ts --skills hard,expert --duels 100 "breaker.damage=18" "breaker.damage=20,arc.damage=6"

const [R, B, A, P, L] = [0, 1, 2, 3, 4]
/** Name, tool, its opponent, distance, and the wanted share in %. */
const targets: [string, number, number, number, number, number][] = [
  ['B>R 3', B, R, 3, 65, 75], ['B>R 5', B, R, 5, 58, 75], ['B>R 9', B, R, 9, 0, 45],
  ['A>R 5', A, R, 5, 62, 75], ['A>R 9', A, R, 9, 65, 75], ['A>R 12', A, R, 12, 58, 75],
  ['P>R 5', P, R, 5, 60, 75], ['P>R 9', P, R, 9, 62, 75], ['P>R 14', P, R, 14, 55, 75], ['P>R 27', P, R, 27, 0, 45],
  ['L>R 12', L, R, 12, 0, 48], ['L>R 24', L, R, 24, 62, 75], ['L>R 40', L, R, 40, 65, 80],
  ['B>A 3', B, A, 3, 50, 75], ['B>P 3', B, P, 3, 50, 75], ['B>P 5', B, P, 5, 25, 70], ['A>B 6', A, B, 6, 30, 75], ['A>P 9', A, P, 9, 30, 70], ['L>P 24', L, P, 24, 55, 90],
]

interface Job { set: number; skill: number; target: number }

if (!isMainThread && workerData?.tune) {
  const { sets, skills, duels } = workerData as { sets: string[]; skills: Skill[]; duels: number }
  parentPort!.on('message', (job: Job) => {
    const [, a, b, range] = targets[job.target]
    const undo = change(sets[job.set])
    const r = run({ a, b, range, harmless: false }, skills[job.skill], duels)
    undo()
    const decided = r.wins + r.losses
    parentPort!.postMessage({ ...job, share: decided < duels * 0.1 ? NaN : r.wins / decided * 100 })
  })
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { skills: { type: 'string', default: 'hard' }, duels: { type: 'string', default: '60' }, threads: { type: 'string', default: '6' } } })
  const sets = positionals.length ? positionals : [''], skills = values.skills.split(',') as Skill[]
  const jobs: Job[] = sets.flatMap((_, set) => skills.flatMap((_, skill) => targets.map((_, target) => ({ set, skill, target }))))
  const share = sets.map(() => skills.map(() => targets.map(() => NaN)))
  await Promise.all(Array.from({ length: Number(values.threads) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { tune: true, sets, skills, duels: Number(values.duels) } })
    const next = () => { const job = jobs.shift(); if (job) w.postMessage(job); else { done(); void w.terminate() } }
    w.on('message', (m: Job & { share: number }) => { share[m.set][m.skill][m.target] = m.share; next() })
    w.on('error', fail)
    next()
  })))
  const result = sets.map((set, s) => {
    let sum = 0
    const lines = skills.map((skill, k) => '    ' + skill.padEnd(8) + targets.map(([name, , , , low, high], t) => {
      const v = share[s][k][t], off = Number.isNaN(v) ? 0 : v < low ? low - v : v > high ? v - high : 0
      sum += off * off
      return `${name} ${Number.isNaN(v) ? '-' : v.toFixed(0)}${off > 5 ? v < low ? '↓' : '↑' : ''}`
    }).join('  '))
    return { set, off: Math.sqrt(sum / targets.length / skills.length), lines }
  }).sort((a, b) => a.off - b.off)
  for (const { set, off, lines } of result) console.log(`${off.toFixed(1)} points off on average: ${set || 'the numbers of the game'}\n${lines.join('\n')}`)
}
