import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { makeNav, navPath } from './maps.ts'

// node tools/play/nav.ts --map <id> [--threads 8]
// Builds the navigation of a map and checks that everything that matters can be reached.

const { values } = parseArgs({ options: { map: { type: 'string' }, threads: { type: 'string', default: '8' } } })
if (!values.map) { console.error('node tools/play/nav.ts --map <id> [--threads 8]'); process.exit(2) }
const { data, report } = await makeNav(values.map, Number(values.threads), text => console.log(text))
const file = navPath(values.map)
mkdirSync(dirname(file), { recursive: true })
const text = JSON.stringify(data) + '\n'
writeFileSync(file, text)
console.log(`${report.nodes} nodes, links ${JSON.stringify(report.links)}, ${(text.length / 1024).toFixed(0)} KB`)
for (const note of report.notes) console.log('  note: ' + note)
if (report.problems.length) {
  console.log(`${report.problems.length} problems`)
  for (const problem of report.problems) console.log('  ' + problem)
  process.exitCode = 1
} else console.log('Everything can be reached from everywhere.')
