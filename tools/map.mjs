// Makes, plays and checks a map. docs/maps.md takes you through it.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, watch } from 'node:fs'
import { cp, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { collect, packMap, report, root, unlit, writeLevel } from './maps.mjs'

const help = `node tools/map.mjs new <id>      a new map in maps/<id>, ready to play
node tools/map.mjs play <id>     opens it with bots, and again after every change
node tools/map.mjs look <id>     draws its plan and four pictures at eye height
node tools/map.mjs check <id>    says what is wrong with it
node tools/map.mjs make <id>     only writes the files that follow from it

play takes --port 8130 and --bots 4, the number of all runners with you among them
look takes --from=x,y,z,yaw for places of your own, with the height of the feet, as often as you like`
const { values, positionals: [command, id] } = parseArgs({ allowPositionals: true, options: { bots: { type: 'string', default: '4' }, port: { type: 'string', default: '8130' }, from: { type: 'string', multiple: true, default: [] } } })
const folder = join(root, 'maps', id ?? ''), stop = text => { console.error(text); process.exit(1) }
if (!id || !['new', 'play', 'look', 'check', 'make'].includes(command)) stop(help)
if (!/^[a-z][a-z0-9-]{0,47}$/.test(id)) stop('An id has small letters, digits and hyphens, and starts with a letter.')
if (id === 'starter') stop('The starter is the template in tools/map-starter. Pick another id.')
if (!values.from.every(text => /^(-?[\d.]+,){3}-?[\d.]+$/.test(text))) stop('--from takes four numbers, for example --from=-12,0,8,90')
if (command !== 'new' && !existsSync(join(folder, 'map.json'))) stop(`There is no map in maps/${id}. Start one with: node tools/map.mjs new ${id}`)

/** The shape, the lists of the game, and the ways of the bots. */
async function make() {
  await writeLevel(id)
  collect()
  const { ensureRooms } = await import('./sound/rooms.ts')
  if (await ensureRooms(id)) console.log('Listened to the rooms.')
  const { ensureNav } = await import('./play/maps.ts')
  await ensureNav(id, 6, text => console.log(text.replace('PROBLEM ', '  ')))
}

/** What is wrong with the ways. They follow from the shape, the rules and the code that moves a runner, and are built again when any of that changed. */
async function ways() {
  const { navPath, writeNav } = await import('./play/maps.ts'), memory = join(root, '.audit/map', id + '.json')
  const { outputFiles: [{ contents }] } = await build({
    stdin: { contents: `export * from './maps/${id}/sim.ts'\nexport * from './src/bots/build.ts'`, resolveDir: root, loader: 'ts' }, bundle: true, write: false, format: 'esm', logLevel: 'silent',
  })
  const print = () => createHash('sha256').update(contents).update(existsSync(navPath(id)) ? readFileSync(navPath(id)) : '').digest('hex')
  const known = existsSync(memory) ? JSON.parse(readFileSync(memory, 'utf8')) : null
  if (known?.print === print()) return known.problems
  const { problems } = await writeNav(id, 6)
  await mkdir(join(root, '.audit/map'), { recursive: true })
  await writeFile(memory, JSON.stringify({ print: print(), problems }))
  return problems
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
  // The build stops at these, `play` does not. So say it here.
  const scripts = readdirSync(folder, { recursive: true }).filter(file => /(?<!\.test)\.ts$/.test(file)).map(file => `maps/${id}/${file.replaceAll('\\', '/')}`)
  for (const text of unlit(scripts)) console.log('  ' + text)
} else if (command === 'look') {
  await writeLevel(id)
  collect()
  const { look } = await import('./map-look.ts'), out = join(root, '.audit/look', id)
  await mkdir(out, { recursive: true })
  const { recipe, lines } = await look(id, out, values.from)
  await writeFile(join(out, 'view.json'), JSON.stringify({ view: recipe }, null, 1))
  const { status, stdout } = spawnSync(process.execPath, [join(root, 'tools/stage/covers.mjs'), '--try', join(out, 'view.json'), out, '--size', '1600x900'], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', windowsHide: true })
  // What the page complains about. The rest is about runners and seconds.
  for (const line of stdout.split('\n')) if (line && !/^view(: \[\[| [\d.]+ s)/.test(line)) console.log(line)
  if (!status) for (const i of lines.keys()) await rename(join(out, `view${lines.length > 1 ? '_' + i : ''}.jpg`), join(out, `${i + 1}.jpg`))
  if (!status) console.log(`In ${out}\n  plan.png  every floor from above\n${lines.join('\n')}`)
  process.exitCode = status
} else if (command === 'check') {
  await writeLevel(id)
  collect()
  const { check } = await import('./map-check.ts')
  process.exitCode = await check(id, root, ways, async out => report('  ' + id, await packMap(id, out))) ? 0 : 1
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
