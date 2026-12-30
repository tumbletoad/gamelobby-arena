// How safe the places are where runners start and return. node maps/heliostat/trial/returns.ts [runners] [rounds]
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadMap, readNav, ensureNav } from '../../../tools/play/maps.ts'
import { worldFor } from '../../../tools/play/round.ts'
import { createBots } from '../../../src/bots/index.ts'
import { createRandom } from '../../../src/sim/random.ts'
const [bots, rounds, part] = [Number(process.argv[2] ?? 8), Number(process.argv[3] ?? 36), process.argv[4]]
const map = await loadMap('heliostat')
if (part === undefined) {
  await ensureNav('heliostat', 6)
  // Openings alone are quick. Nobody moves.
  let views = 0, close = 99
  for (let seed = 1; seed <= 400; seed++) { const w = worldFor(map, Array(bots).fill(-1), {}, seed); w.step([]); const at = w.runners.map(r => [r.x, r.y, r.z] as [number, number, number]); if (w.runners.some(a => w.runners.some(b => a !== b && w.space.shows(a, b)))) views++; for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) close = Math.min(close, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])) }
  const sums = (await Promise.all(Array.from({ length: 6 }, (_, i) => new Promise<number[]>(done => { const p = spawn(process.execPath, [fileURLToPath(import.meta.url), String(bots), String(rounds), String(i)], { stdio: ['ignore', 'pipe', 'inherit'] }); let out = ''; p.stdout.on('data', d => out += d); p.on('close', () => done(JSON.parse(out))) })))).reduce((a, b) => a.map((v, i) => v + b[i]))
  const [all, hit, near, either, view, soon, dead] = sums, share = (n: number) => (n / all * 100).toFixed(1) + '%'
  console.log(`${bots} runners, ${views} of 400 openings with a view, closest ${close.toFixed(1)} m. ${all} returns: hit within 3 s ${share(hit)}, an enemy within 12 m ${share(near)}, either ${share(either)}, in view of an enemy ${share(view)}, hit within 2 s ${share(soon)}, down within 4 s ${share(dead)}`)
} else {
  const nav = readNav('heliostat'), sum = [0, 0, 0, 0, 0, 0, 0]
  for (let seed = 1 + Number(part); seed <= rounds; seed += 6) {
    const w = worldFor(map, Array(bots).fill(-1), {}, seed), crew = createBots(w, { slots: w.runners.map(r => r.slot), skill: 'hard', random: createRandom(seed ^ 0x5bd1e995), nav }), life = w.runners.map(() => ({ from: -1, near: false, hit: false }))
    while (!w.overAt && w.tick < w.liveFrom + 480 * 120) {
      w.step(w.runners.map((_, i) => crew.command(i)))
      for (const e of w.events) {
        const l = life[e.slot], age = l && l.from >= 0 ? (w.tick - l.from) / 120 : 99
        if (e.type === 'spawn' && w.tick > w.liveFrom + 60) { const r = w.runners[e.slot], foes = w.runners.filter(o => o !== r && o.alive); l.from = w.tick; l.hit = false; l.near = foes.some(o => Math.hypot(o.x - r.x, o.y - r.y, o.z - r.z) < 12); sum[0]++; if (l.near) { sum[2]++; sum[3]++ } if (foes.some(o => w.space.sees(o.x, o.y + 1.62, o.z, r.x, r.y + 1.5, r.z))) sum[4]++ }
        else if (e.type === 'hit' && !l.hit && age < 3 && e.attacker !== e.slot && e.attacker >= 0) { l.hit = true; sum[1]++; if (!l.near) sum[3]++; if (age < 2) sum[5]++ }
        else if (e.type === 'death' && age < 4) sum[6]++
      }
    }
  }
  console.log(JSON.stringify(sum))
}
