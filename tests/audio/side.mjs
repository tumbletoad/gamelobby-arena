// Plays rivals in random places through this engine and through others, and counts on which side both ears hear them, echo and all:
// node tests/audio/side.mjs [--with folder of another engine]... [--pairs 60] [--seeds 77,5,23] [--maps sluice,heliostat] [--sounds step,shot,signal,beam,machine,explode.slug] [--pages 2] [--out file.json]
// Hidden rivals, and those in view whose feet are behind cover. Each with a still head, with one that turns from the other side in the picture of the sound, and with one that does so a picture later. The head looks level, down and up in turn.
// The right side is the one where the way of the sound comes in, or that of a rival in view. Signals, machines and blasts belong to nobody, and are in view when the eye sees them or a little above them. The side heard is that of the first 100 ms of the finished sound, or of the first second of one that goes on, and counts from 1 dB between the ears. The beam comes with its opening crack.
// Prints the furthest on the wrong side, and how far a hidden rival leans at least who is 30 degrees or more aside.
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { lean, maps, open } from './ears.mjs'
import { hide } from './hidden.ts'

const { values: o } = parseArgs({ options: {
  with: { type: 'string', multiple: true, default: [] }, pairs: { type: 'string', default: '60' }, seeds: { type: 'string', default: '77' }, maps: { type: 'string', default: maps.join() },
  sounds: { type: 'string', default: 'step,shot,signal,beam,machine' }, turns: { type: 'string', default: 'still,with it,later' }, kinds: { type: 'string', default: 'hidden,shown' }, pages: { type: 'string' }, out: { type: 'string' },
} })
// What reviewers found: a place, the feet of the rival, and the degrees of the head, to the side and up. Three numbers are x, z and how high it is.
const known = {
  sluice: { hidden: [[[22.5, 11], [22.5, 15], 90], [[-22.25, 1.5, -4.0957], [-.25, 15.75, .0039], -111, -48]], shown: [[[-8.75, 5.25], [-7.75, -10.75], 10], [[36.75, 1.75], [32.75, -14.25, 4.5], 5]] },
  heliostat: { hidden: [[[-18, -7], [-18, -11], 90]], shown: [[[5.25, 9.25], [10.25, 9.25, -1.11], -90]] },
}
const signals = { sluice: 'gate.hit', heliostat: 'down', counterweight: 'cw.creak', range: 'range.on' }
const machines = { sluice: 'pump.0.ember', heliostat: 'light', counterweight: 'cw.rope' }
const roots = [...o.with, '.'], jobs = []
for (const map of o.maps.split(',')) {
  const bank = Object.assign({}, ...['assets', 'maps/' + map].map(folder => JSON.parse(readFileSync(folder + '/sound/bank.json'))))
  const { sim } = await import(`../../maps/${map}/sim.ts`), { pair, pairs, comes, sees } = hide(sim, 'maps/' + map)
  for (const kind of o.kinds.split(',')) {
    const shown = kind === 'shown', first = known[map]?.[kind] ?? [], flat = ([x, z, y = 0]) => ({ x, y, z })
    const some = o.seeds.split(',').flatMap(seed => [...pairs(+o.pairs, shown, +seed)]), list = [...first.map(([ear, feet, yaw, pitch = 0]) => ({ ...pair(flat(ear), flat(feet), yaw, shown), pitch })), ...some.map((p, i) => ({ ...p, pitch: [0, -48, 30][i % 3] }))]
    if (some.length < +o.pairs * o.seeds.split(',').length) console.log(`${map} has only ${some.length} places for a rival who is ${kind}`)
    for (const sound of o.sounds.split(',')) { const id = { step: 'step.concrete', shot: 'riveter.fire', signal: signals[map], machine: machines[map] }[sound] ?? sound; if (bank[id]) for (const headphones of [true, false]) for (const turns of o.turns.split(',')) for (const pair of list) { const at = sound === 'shot' || bank[id].loop ? pair.shot : pair.told, owned = ['step', 'shot', 'beam'].includes(sound), obscured = !shown && !['signal', 'machine'].includes(sound), runner = owned ? pair.runner : undefined; jobs.push({ map, kind, sound, id, loop: bank[id].loop, headphones, turns, pair, at, obscured, runner, from: comes(pair.ear, at, obscured, runner ? true : !obscured && sees(pair.ear, at)) }) } }
  }
}
async function side(engine, job) {
  const { map, sound, id, loop, headphones, turns, pair: { ear, yaw, pitch }, at, obscured, runner, from: { x: dx, z: dz } } = job, a = yaw * Math.PI / 180, right = job.right = dx * Math.cos(a) - dz * Math.sin(a)
  // The mirror of this direction has the sound as far on the other side.
  const before = turns === 'still' ? yaw : 2 * (Math.atan2(-dx, -dz) * 180 / Math.PI) - yaw, t = .2
  const path = [{ t: 0, ...ear, yaw: before, pitch }, { t, ...ear, yaw: before, pitch }, { t: t + .001, ...ear, yaw, pitch }, { t: 9, ...ear, yaw, pitch }]
  const from = { t: turns === 'later' ? t : t + .02, at, obscured, runner }
  const { ears } = await engine.hear({ map, headphones, seconds: loop ? 1.3 : .5, path, sounds: [{ ...from, id, loop }, ...sound === 'beam' ? [{ ...from, id: 'arc.fire' }] : []] })
  const dB = lean(ears, loop ? 1 : .1)
  return dB === null ? null : Math.round(100 * dB * Math.sign(right)) / 100
}
let next = 0
await Promise.all(Array.from({ length: +(o.pages ?? Math.max(1, Math.floor(2 / roots.length))) }, async () => {
  const engines = []
  try {
    for (const root of roots) engines.push(await open(root))
    for (let job; (job = jobs[next++]);) {
      job.dB = []
      for (let i = 0; i < roots.length; i++) {
        // A browser that stands still makes room for a new one, and the sound plays again.
        for (let tries = 0; job.dB.length <= i; tries++) try { job.dB.push(await side(engines[i], job)) } catch (error) { if (tries > 2) throw error; console.error('again', job.map, job.sound, error.message.slice(0, 80)); await engines[i].close(); engines[i] = await open(roots[i]) }
      }
    }
  } finally { for (const engine of engines) await engine.close() }
}))
const groups = Map.groupBy(jobs.filter(j => j.dB.every(v => v !== null)), j => [j.map.padEnd(14), j.kind, j.sound.padEnd(6), j.headphones ? 'headphones' : 'speakers  ', j.turns.padEnd(7)].join(' '))
let wrong = 0
for (const [name, list] of groups) {
  const now = roots.length - 1, worst = list.reduce((a, b) => b.dB[now] < a.dB[now] ? b : a)
  const count = test => roots.map((_, i) => list.filter(j => test(j.dB[i])).length).join(' -> ')
  // The last is only for comparison: a part of the sound is over by then, and the headphones of Chrome take some time to follow.
  if (!name.includes('later')) wrong += list.filter(j => j.dB[now] < -1).length
  const clear = list.filter(j => j.obscured && Math.abs(j.right) >= .5 && j.turns !== 'later').map(j => j.dB[now]).sort((a, b) => a - b)
  const leans = clear.length ? `, clearly aside ${clear.length}, leaning at least ${clear[0]} dB, mostly over ${clear[Math.floor(clear.length / 10)]}, in the middle ${clear[clear.length >> 1]}` : ''
  console.log(`${name} ${String(list.length).padStart(4)} heard, on the wrong side ${count(dB => dB < -1)}, in the middle ${count(dB => Math.abs(dB) <= 1)}${leans}`, worst.dB[now] < -1 ? JSON.stringify({ dB: worst.dB[now], ...worst.pair }) : '')
}
for (const headphones of [true, false]) { const list = jobs.filter(j => j.headphones === headphones && j.dB.every(v => v !== null)); console.log(headphones ? 'headphones' : 'speakers', list.length, 'in all, on the wrong side', o.turns.split(',').map(t => t + ' ' + roots.map((_, i) => list.filter(j => j.turns === t && j.dB[i] < -1).length).join(' -> ')).join(', ')) }
if (o.out) writeFileSync(o.out, JSON.stringify(jobs))
process.exitCode = wrong ? 1 : 0
