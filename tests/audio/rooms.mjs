// Measures what the walls of each map do to a click: node tests/audio/rooms.mjs [label] [folder of another engine]
import { writeFileSync, mkdirSync } from 'node:fs'
import { open, read } from './ears.mjs'
import { places } from './places.mjs'

const [label = 'now', root = '.'] = process.argv.slice(2)
const ears = await open(root), rows = []
try {
  for (const [map, list] of Object.entries(places)) for (const [name, { ear, ...shots }] of Object.entries(list)) {
    for (const [kind, sound] of [['own', undefined], ...Object.entries(shots)]) {
      const { ears: both, ms } = await ears.hear({ map, click: true, seconds: 2.6, path: [{ t: 0, ...ear }], sounds: [{ t: 0, id: 'riveter.fire', at: sound }] })
      rows.push({ map, place: name, kind, ms, ...read(both) })
    }
  }
} finally { await ears.close() }
mkdirSync('.audit/sound', { recursive: true })
writeFileSync(`.audit/sound/rooms-${label}.json`, JSON.stringify(rows))
const n = (v, d = 1) => v == null ? '-' : v.toFixed(d)
console.log(label + '\n' + 'map place shot'.padEnd(30) + 'onset ms  level  D/R   early  late   RT250  500   1k    2k    4k    8k   ILD   ITD   cost ms')
for (const r of rows) console.log(`${r.map} ${r.place} ${r.kind}`.padEnd(30) + [n(r.onset), n(r.level), n(r.direct), n(r.early), n(r.late), ...Object.values(r.decay ?? {}).map(v => n(v, 2)), n(r.ild), n(r.itd, 2), n(r.ms, 0)].map(t => t.padStart(6)).join(''))
