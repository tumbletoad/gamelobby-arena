// Works out where a bang was from nothing but the two ears: node tests/audio/where.mjs [label] [folder of another engine]
// It hears as well as a person: 2.5 dB is the least change of an echo that people notice, and what lies 20 dB below drowns. Places are random, the same ones in every run.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { Shape } from '../../src/audio/shape.ts'
import { octave, open, read } from './ears.mjs'

const [label = 'now', root = '.'] = process.argv.slice(2), COUNT = 60, dB = v => 10 * Math.log10(Math.max(1e-14, v))
let seed = 77
const random = () => { seed = Math.imul(seed, 1664525) + 1013904223 | 0; return (seed >>> 0) / 4294967296 }
/** A level in dB as an ear gets it. */
const ear = v => Math.max(-20, Math.min(20, v)) + 2.5 * Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
const cases = [], pairs = []
for (const map of ['sluice', 'heliostat', 'counterweight']) {
  const { sim } = await import(`../../maps/${map}/sim.ts`), shape = new Shape(sim.level)
  const { probes } = JSON.parse(readFileSync(`maps/${map}/generated/rooms.json`, 'utf8')), pick = () => probes[Math.floor(random() * probes.length)], kinds = { same: 0, above: 0, below: 0 }
  for (let tries = 0; tries < 40000 && cases.filter(c => c.map === map).length < COUNT; tries++) {
    const a = pick(), b = pick(), high = b[1] - a[1], far = Math.hypot(b[0] - a[0], high, b[2] - a[2])
    const floor = Math.abs(high) < 1.2 ? 'same' : high > 2.6 ? 'above' : high < -2.6 ? 'below' : ''
    if (!floor || far < 4 || far > 32 || Math.abs(high) > far * .8 || kinds[floor] >= COUNT / 3) continue
    kinds[floor]++
    const yaw = Math.floor(random() * 360), turn = yaw * Math.PI / 180, x = b[0] - a[0], z = b[2] - a[2]
    // How far to the right of the nose, from -90 to 90. Front and back are the same to the time between the ears.
    const at = { x: b[0], y: b[1], z: b[2] }, place = { x: a[0], y: a[1], z: a[2], yaw }
    cases.push({ map, floor, far, seen: shape.open(...a.slice(0, 3), ...b.slice(0, 3)), side: Math.asin(Math.max(-1, Math.min(1, (x * Math.cos(turn) - z * Math.sin(turn)) / far))) * 180 / Math.PI, place, at })
  }
  // Two bangs for the same pair of ears, both in view, one much farther than the other.
  while (pairs.filter(p => p.map === map).length < COUNT) {
    const a = pick(), far = p => Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]), two = [pick(), pick()].sort((p, q) => far(p) - far(q))
    if (far(two[0]) < 4 || far(two[1]) > 36 || far(two[1]) < 1.7 * far(two[0]) || two.some(p => !shape.open(...a.slice(0, 3), ...p.slice(0, 3)))) continue
    pairs.push({ map, place: { x: a[0], y: a[1], z: a[2], yaw: 0 }, two: two.map(([x, y, z]) => ({ x, y, z })) })
  }
}

/** Least squares with a little damping, solved for each case from all the others. */
function guess(rows, want) {
  return rows.map((_, left) => {
    const n = rows[0].length + 1, m = Array.from({ length: n }, (_, i) => Array.from({ length: n + 1 }, (_, j) => +(i === j) * .01))
    rows.forEach((r, k) => { if (k === left) return; const x = [1, ...r]; for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) m[i][j] += x[i] * x[j]; m[i][n] += x[i] * want[k] } })
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (j !== i) { const f = m[j][i] / m[i][i]; for (let k = i; k <= n; k++) m[j][k] -= f * m[i][k] }
    return [1, ...rows[left]].reduce((sum, v, i) => sum + v * m[i][n] / m[i][i], 0)
  })
}
const middle = list => list.sort((a, b) => a - b)[list.length >> 1]

const ears = await open(root), results = {}
try {
  for (const headphones of [true, false]) {
    const heard = [], listen = async (map, place, at) => (await ears.hear({ map, headphones, click: true, seconds: 1.3, path: [{ t: 0, ...place }], sounds: [{ t: 0, id: 'riveter.fire', at }] })).ears
    for (const { map, place, at, ...truth } of cases) {
      const both = await listen(map, place, at), r = read(both)
      if (!r) continue
      const band = hz => { let sum = 0; for (const data of both) { const part = octave(data.subarray(Math.max(0, r.first - 200), r.split + 100), hz); for (const x of part) sum += x * x } return dB(sum) }
      heard.push({ ...truth, itd: r.itd, ild: r.ild, tone: [250, 1000, 2000, 4000, 8000].map(band), echo: ear(r.direct), level: ear(r.level + 20) })
    }
    const farther = []
    for (const { map, place, two } of pairs) {
      const [near, far] = [await listen(map, place, two[0]), await listen(map, place, two[1])].map(both => ear(read(both).direct))
      farther.push(far < near)
    }
    // Side: from the time between the ears, or from the levels of two speakers.
    const side = headphones ? heard.map(h => Math.asin(Math.max(-1, Math.min(1, -h.itd / .68))) * 180 / Math.PI) : heard.map(h => { const g = 10 ** (h.ild / 20); return Math.atan(g) * 360 / Math.PI - 90 })
    // Floor: from the tone. Distance: from level, treble and echo for a tool one knows, and for any bang which of two was farther from the echo alone.
    const tone = heard.map(({ tone: [low, mid, upper, high, top], itd }) => [ear(low - mid), ear(upper - mid), ear(high - mid), ear(top - mid), Math.abs(itd)])
    const known = guess(heard.map((h, i) => [h.echo, ...tone[i], h.level]), heard.map(h => Math.log2(h.far)))
    const high = guess(tone, heard.map(h => ({ below: -1, same: 0, above: 1 })[h.floor]))
    const floor = high.map(v => v < -.5 ? 'below' : v > .5 ? 'above' : 'same')
    const share = list => list.filter(Boolean).length / list.length
    results[headphones ? 'headphones' : 'speakers'] = {
      heard: heard.length,
      'side off by, in view': middle(heard.flatMap((h, i) => h.seen ? Math.abs(h.side - side[i]) : [])),
      'right side': share(heard.flatMap((h, i) => h.seen && Math.abs(h.side) > 15 ? h.side * side[i] > 0 : [])),
      'distance off by, known tool': 2 ** middle(heard.map((h, i) => Math.abs(Math.log2(h.far) - known[i]))) - 1,
      'farther of two by echo alone': share(farther),
      'right floor': share(heard.map((h, i) => h.floor === floor[i])),
      'wrong way up': share(heard.map((h, i) => (h.floor === 'above' && floor[i] === 'below') || (h.floor === 'below' && floor[i] === 'above'))),
    }
  }
} finally { await ears.close() }
mkdirSync('.audit/sound', { recursive: true })
writeFileSync(`.audit/sound/where-${label}.json`, JSON.stringify(results))
console.log(label); for (const [ears, r] of Object.entries(results)) console.log(ears.padEnd(11), Object.entries(r).map(([k, v]) => `${k} ${v > 3 ? v.toFixed(1) : v.toFixed(2)}`).join('   '))
