// Makes, plays and checks a map. docs/maps.md takes you through it.
import { spawn } from 'node:child_process'
import { existsSync, watch } from 'node:fs'
import { cp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { collect, packMap, report, root, writeLevel } from './maps.mjs'

const help = `node tools/map.mjs new <id>      a new map in maps/<id>, ready to play
node tools/map.mjs play <id>     opens it with bots, and again after every change
node tools/map.mjs check <id>    says what is wrong with it
node tools/map.mjs make <id>     only writes the files that follow from it

play takes --bots 3 and --port 8130`
const { values, positionals: [command, id] } = parseArgs({ allowPositionals: true, options: { bots: { type: 'string', default: '3' }, port: { type: 'string', default: '8130' } } })
const folder = join(root, 'maps', id ?? ''), stop = text => { console.error(text); process.exit(1) }
if (!id || !['new', 'play', 'check', 'make'].includes(command)) stop(help)
if (!/^[a-z][a-z0-9-]{0,47}$/.test(id)) stop('An id has small letters, digits and hyphens, and starts with a letter.')
if (command !== 'new' && !existsSync(join(folder, 'map.json'))) stop(`There is no map in maps/${id}. Start one with: node tools/map.mjs new ${id}`)

/** The shape, the lists of the game, and the ways of the bots. */
async function make() {
  const shape = await writeLevel(id)
  collect()
  const { ensureNav } = await import('./play/maps.ts')
  await ensureNav(id, 6, text => console.log(text.replace('PROBLEM ', '  ')))
  return shape
}

if (command === 'new') {
  if (existsSync(folder)) stop(`maps/${id} exists already.`)
  await cp(join(root, 'tools/map-starter'), folder, { recursive: true })
  const name = id[0].toUpperCase() + id.slice(1).replaceAll('-', ' ')
  for (const [file, from, to] of [['sim.ts', `id: 'starter'`, `id: '${id}'`], ['map.json', '"Starter"', `"${name}"`], ['README.md', '# Starter', '# ' + name]]) {
    const path = join(folder, file)
    await writeFile(path, (await readFile(path, 'utf8')).replace(from, () => to))
  }
  collect()
  console.log(`maps/${id} is a map now. Play it with: node tools/map.mjs play ${id}`)
} else if (command === 'make') {
  await make()
} else if (command === 'check') {
  await make()
  const { check } = await import('./map-check.ts')
  process.exitCode = await check(id, root, async out => report('  ' + id, await packMap(id, out))) ? 0 : 1
} else {
  const { startMatch } = await import('./match/server.mjs')
  // A new process reads the changed files. This one still has the old ones.
  const again = () => new Promise(done => spawn(process.execPath, [fileURLToPath(import.meta.url), 'make', id], { stdio: 'inherit' }).on('close', code => done(code === 0)))
  let server = null, busy = false, changed = true
  const refresh = async () => {
    changed = true
    if (busy) return
    busy = true
    while (changed) {
      changed = false
      try {
        if (!await again()) continue
        const first = !server
        server = await startMatch({ map: id, port: Number(values.port), before: server })
        console.log(first ? `Open ${server.url}?play&bots=${values.bots} in your browser. Change a file in maps/${id} and it starts again. Ctrl+C ends it.` : 'Ready again.')
      } catch (error) { console.error(error.message) }
    }
    busy = false
  }
  let soon
  // An editor writes a file in several steps. What the tools write themselves is no change.
  watch(folder, { recursive: true }, (_, file) => { if (!file?.startsWith('generated')) { clearTimeout(soon); soon = setTimeout(refresh, 150) } })
  await refresh()
}
