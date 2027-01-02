// Finds the maps and writes what follows from them. A folder in maps/ with a map.json is a map of the game.
import { build } from 'esbuild'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { cp, mkdir, writeFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const root = fileURLToPath(new URL('..', import.meta.url))
const read = path => readFileSync(join(root, path), 'utf8')
/** Writes only what changed, so nothing that watches a file wakes up for nothing. */
export function write(path, text) {
  if (existsSync(join(root, path)) && read(path) === text) return false
  writeFileSync(join(root, path), text)
  return true
}

/** The core knows these two crews by name and colour. */
const teams = [{ id: 'ember', name: 'Ember', color: '#FF5A36' }, { id: 'tide', name: 'Tide', color: '#2F9BFF' }]

const format = count => count ? 'Two teams' : 'No teams'
// The lobby says how many bots join. With teams they also even them out, so it does not warn of those.
const joins = count => count ? { teamBalance: { target: 'equal', fill: 'bots' } } : { fill: 'bots' }
const number = (id, label, value, min, max, step, unit) => ({ id, label, kind: 'number', default: value, min, max, step, ...unit && { unit } })
/** What every map has beside its own rules. src/map/modes.ts plays them. */
const modes = [
  ['deathmatch', 'Deathmatch', 'Everybody against everybody. One point for each kill, and the machine rests.', 0, number('kills', 'Kills to win', 15, 5, 50, 5)],
  ['team-deathmatch', 'Team deathmatch', 'Two teams. One point for each kill, and the machine rests.', 2, number('kills', 'Kills to win', 25, 10, 100, 5)],
].map(([id, name, description, count, kills]) => ({
  id, name, description, format: format(count), minutes: [5, 10], teams: teams.slice(0, count), settings: [kills, number('minutes', 'Time limit', 10, 3, 20, 1, 'min')], ...joins(count),
}))

/** What the lobby reads about a map. */
function entry(id) {
  const about = JSON.parse(read(`maps/${id}/map.json`))
  return {
    id, name: about.name, description: about.description, format: format(about.teams), image: id + '.webp',
    minPlayers: about.players[0], maxPlayers: about.players[1], minutes: about.minutes, guide: about.guide, teams: teams.slice(0, about.teams), settings: about.settings,
    // Nothing but targets on a map to practise on, so no bots and no kills to count.
    ...about.practice ? { practice: true } : joins(about.teams),
    ...about.teamScoreLabel && { teamScoreLabel: about.teamScoreLabel },
    ...about.work && { stats: [{ id: 'machine', label: about.work }] },
    modeName: about.modeName, ...!about.practice && { modes },
  }
}

/** The files that follow from the folders: the maps in game.json, the list for the authority and the table in README.md. */
export function derived() {
  const game = JSON.parse(read('game.json')), before = game.maps.map(map => map.id)
  const place = id => before.includes(id) ? before.indexOf(id) : before.length
  // The lobby shows this order. A new map comes last.
  const ids = readdirSync(join(root, 'maps')).filter(id => existsSync(join(root, 'maps', id, 'map.json'))).sort((a, b) => place(a) - place(b) || (a < b ? -1 : 1))
  game.maps = ids.map(entry)
  const name = id => id.replace(/-+(.?)/g, (_, letter) => letter.toUpperCase())
  const list = [
    '// Written by tools/maps.mjs from the folders in maps/.', `import type { MapSim } from './map/contract.ts'`, `import type { NavData } from './bots/index.ts'`,
    ...ids.flatMap(id => [`import { sim as ${name(id)}Sim } from '../maps/${id}/sim.ts'`, `import ${name(id)}Nav from '../maps/${id}/generated/nav.json' with { type: 'json' }`]), '',
    '/** Only the host needs the navigation data. Keep it out of the map packages. */', 'export const maps = new Map<string, { sim: MapSim; nav: NavData }>([',
    ...ids.map(id => `  ['${id}', { sim: ${name(id)}Sim, nav: ${name(id)}Nav }],`), '])', '',
  ]
  const table = game.maps.map(map => `| [${map.name}](maps/${map.id}) | ${map.format} | ${map.description} |\n`).join('')
  return {
    maps: game.maps,
    files: {
      'game.json': JSON.stringify(game, null, 2) + '\n',
      'src/maps.ts': list.join('\n'),
      'README.md': read('README.md').replace(/(\| Map \|.*\n\|[-|]+\n)(?:\|.*\n)*/, (_, head) => head + table),
    },
  }
}

export function collect() {
  const { maps, files } = derived()
  for (const [path, text] of Object.entries(files)) if (write(path, text)) console.log('Wrote ' + path)
  return maps
}

/** Turns layout.ts into generated/level.json. Nine decimals keep every plane well inside the skin of the sweep and the file small. */
export async function writeLevel(id, folder = 'maps/' + id) {
  const level = (await import(pathToFileURL(join(root, folder, 'layout.ts')).href)).build()
  await mkdir(join(root, folder, 'generated'), { recursive: true })
  const compact = (_, v) => typeof v === 'number' ? Math.round(v * 1e9) / 1e9 + 0 : v
  return write(folder + '/generated/level.json', JSON.stringify(level, compact).replaceAll('{"planes"', '\n{"planes"') + '\n')
}

export const limit = 100_000_000
export const bundle = {
  bundle: true, minify: !process.argv.includes('--debug'), legalComments: 'inline', target: 'es2022',
  metafile: true, logLevel: 'warning', loader: { '.wasm': 'binary' }, absWorkingDir: root,
}
/** Everything that ships next to a script. Recipes and notes stay behind, and so do the folders in `except`. */
export async function copy(from, to, except = []) {
  const left = except.map(name => join(from, name))
  if (existsSync(from)) await cp(from, to, { recursive: true, filter: path => !left.includes(path) && !/\.(ts|md|py|mjs|blend\d*|psd)$/.test(path) })
}
/** Bytes of a file or a folder. */
export function size(path) {
  if (!existsSync(path)) return 0
  const info = statSync(path)
  return info.isDirectory() ? readdirSync(path).reduce((sum, name) => sum + size(join(path, name)), 0) : info.size
}

/** What makes a package heavy, in bytes. `out` is its path without `.js`. */
export function weigh(out) {
  const code = size(out + '.js'), surfaces = size(join(out, 'surfaces')), sound = size(join(out, 'sound')), all = code + size(out)
  return { code, 'models and light': all - code - surfaces - sound, surfaces, sound, all }
}
export function report(name, { all, ...parts }) {
  const mb = bytes => (bytes / 1e6).toFixed(1).padStart(5)
  console.log(`${name.padEnd(16)}${mb(all)} MB  ${Object.entries(parts).map(([part, bytes]) => part + mb(bytes)).join('   ')}`)
  if (all > limit) throw new Error(`${name} is larger than ${limit / 1e6} MB, the most that the lobby takes`)
}

/** The materials in a .glb file: their names, and whether there is more to them than a name and the grey of a new material. */
function materials(file) {
  const bytes = readFileSync(file), { materials = [] } = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
  return materials.map(({ name, emissiveFactor, emissiveTexture, normalTexture, pbrMetallicRoughness: { baseColorFactor = [0.8], baseColorTexture } = {} }) =>
    ({ name, bare: !(emissiveFactor || emissiveTexture || normalTexture || baseColorTexture) && baseColorFactor.slice(0, 3).every(part => Math.abs(part - 0.8) < 1e-3) }))
}
/** Gives a map the surfaces it names in its models and in what it wrote itself, and nothing else of the library. */
async function packSurfaces(id, written, out) {
  const library = JSON.parse(read('assets/surfaces/surfaces.json')), folder = join(root, 'maps', id, 'assets'), used = new Set()
  const changed = new Set(), known = `There are: ${Object.keys(library).filter(name => library[name].maps.base).join(', ')}`
  for (const path of written) {
    for (const [, asked, name] of read(path).matchAll(/(\.surface\(\s*)?['"`](\w+)['"`]/g)) {
      if (asked && !library[name]) throw new Error(`${path} asks for the surface "${name}". ${known}`)
      used.add(name)
    }
    for (const [, name] of read(path).matchAll(/(\w+)['"`]?\s*:/g)) changed.add(name)
  }
  if (existsSync(folder)) for (const file of readdirSync(folder, { recursive: true })) if (file.endsWith('.glb')) for (const { name, bare } of materials(join(folder, file))) {
    // A material without a colour of its own must be a surface, or a name in the looks of the map.
    if (bare && !library[name] && !changed.has(name)) throw new Error(`maps/${id}/assets/${file.replaceAll('\\', '/')} has the material "${name}", which is no surface and has no colour. ${known}`)
    used.add(name)
  }
  const index = {}
  for (const name of used) if (library[name]) index[name] = library[name]
  for (const { look } of Object.values(index)) {
    const fine = look?.detail?.surface
    // Of a second relief only the relief is read.
    if (fine) index[fine] ??= { ...library[fine], maps: { normal: library[fine].maps.normal } }
  }
  // The slow stains over many metres belong to every surface.
  if (Object.keys(index).length) index.macro = library.macro
  await mkdir(join(out, 'surfaces'), { recursive: true })
  await writeFile(join(out, 'surfaces/surfaces.json'), JSON.stringify(index))
  for (const file of new Set(Object.values(index).flatMap(({ maps }) => Object.values(maps)))) await cp(join(root, 'assets/surfaces', file), join(out, 'surfaces', file))
}

/** Where the scripts of a map make a material of three.js that waits for the lights of three.js. The engine has none of those, so it draws black. */
export function unlit(paths, load = read) {
  return paths.flatMap(path => load(path).split('\n').flatMap((line, i) => {
    const name = /new\s+(?:[\w.]+\.)?(Mesh(?:Standard|Physical|Lambert|Phong|Toon)(?:Node)?Material)\b/.exec(line)?.[1]
    return name ? [`${path}:${i + 1} makes a ${name}, which draws black. Make it with kit.engine.materials.lit({ color, roughness, metalness }).`] : []
  }))
}

// The few pure helpers a map may carry itself. Anything else would pack the core twice.
const lent = new Set(['src/sim/math.ts', 'src/sim/tuning.ts'])
/** Writes the package of one map to `<out>.js` and the folder `<out>`, and returns what it weighs. */
export async function packMap(id, out) {
  const { metafile } = await build({ ...bundle, entryPoints: [`maps/${id}/index.ts`], outfile: out + '.js', format: 'iife' })
  const inputs = Object.keys(metafile.inputs), own = posix.join('maps', id) + '/'
  for (const input of inputs) {
    if (!input.startsWith(own) && !lent.has(input)) throw new Error(`${id} packs ${input}. A map imports only types from the core, and the helpers in ${[...lent].join(' and ')}.`)
  }
  const scripts = inputs.filter(input => input.endsWith('.ts')), [dark] = unlit(scripts)
  if (dark) throw new Error(dark)
  if (!existsSync(join(root, 'maps', id, 'sound/bank.json'))) throw new Error(`maps/${id}/sound/bank.json is missing. For a map without sounds of its own it holds {}.`)
  await copy(join(root, 'maps', id, 'assets'), out)
  await copy(join(root, 'maps', id, 'sound'), join(out, 'sound'))
  // A map that nobody listened to plays without an echo. One that changed since then would get the echo of other walls.
  const rooms = join(root, 'maps', id, 'generated/rooms.json')
  if (existsSync(rooms)) {
    const { fresh } = await import('./sound/rooms.ts'), { sim } = await import(pathToFileURL(join(root, 'maps', id, 'sim.ts')).href)
    if (!fresh(readFileSync(rooms, 'utf8'), sim)) throw new Error(`maps/${id} changed since it was heard. Run: node tools/map.mjs make ${id}`)
    await cp(rooms, join(out, 'sound/rooms.json'))
  }
  // Looks may stand in a .json file, which Blender reads too.
  await packSurfaces(id, inputs.filter(input => /\.(ts|json)$/.test(input) && !input.includes('/generated/')), out)
  return weigh(out)
}
