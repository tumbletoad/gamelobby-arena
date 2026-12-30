// Writes dist/: the core package, one package per map, the authority for the host and the lobby artwork.
import { build } from 'esbuild'
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { basisFiles, readBasis } from './basis.mjs'

const game = JSON.parse(await readFile('game.json', 'utf8'))
const limit = 100_000_000
const notices = await Promise.all(['LICENSE', 'node_modules/three/LICENSE'].map(path => readFile(path, 'utf8')))
const shared = {
  bundle: true, minify: !process.argv.includes('--debug'), legalComments: 'inline', target: 'es2022',
  metafile: true, logLevel: 'warning', loader: { '.wasm': 'binary' },
}
const banner = { js: '/*\n' + notices.join('\n') + '\n*/' }

await rm('dist', { recursive: true, force: true })
await mkdir('dist/art', { recursive: true })
// A loader of three.js wants an address at start. The game has none and reads its files through the lobby.
await build({ ...shared, entryPoints: ['src/core.ts'], outfile: 'dist/core.js', format: 'iife', banner, define: { 'import.meta.url': '"https://arena.invalid/"' } })
await build({ ...shared, entryPoints: ['src/authority.ts'], outfile: 'dist/authority.mjs', format: 'esm', platform: 'node', target: 'node22' })

/** Everything that ships next to a script. Recipes and notes stay behind. */
async function copy(from, to) {
  if (!await stat(from).catch(() => null)) return
  await cp(from, to, { recursive: true, filter: path => !/\.(ts|md|py|mjs|blend\d*|psd)$/.test(path) })
}
await copy('assets', 'dist/core')
await mkdir('dist/core/basis', { recursive: true })
for (const name of basisFiles) await writeFile('dist/core/basis/' + name, await readBasis(name))
// The few pure helpers a map may carry itself. Anything else would pack the core twice.
const lent = new Set(['src/sim/math.ts', 'src/sim/tuning.ts'])
for (const { id } of game.maps) {
  const { metafile } = await build({ ...shared, entryPoints: [`maps/${id}/index.ts`], outfile: `dist/maps/${id}.js`, format: 'iife' })
  for (const input of Object.keys(metafile.inputs)) {
    if (!input.startsWith(`maps/${id}/`) && !lent.has(input)) throw new Error(`${id} packs ${input}. A map imports only types from the core.`)
  }
  await copy(`maps/${id}/assets`, `dist/maps/${id}`)
  await copy(`maps/${id}/sound`, `dist/maps/${id}/sound`)
}
for (const name of [game.image, ...game.maps.map(map => map.image)]) await cp(join('art', name), join('dist/art', name))
await writeFile('dist/index.html', (await readFile('src/index.html', 'utf8')).replaceAll('\r\n', '\n'))

async function size(path) {
  const info = await stat(path).catch(() => null)
  if (!info) return 0
  if (!info.isDirectory()) return info.size
  let sum = 0
  for (const name of await readdir(path)) sum += await size(join(path, name))
  return sum
}
for (const base of ['core', ...game.maps.map(map => 'maps/' + map.id)]) {
  const path = join('dist', base)
  const bytes = await size(path + '.js') + await size(path)
  if (bytes > limit) throw new Error(`${base} is larger than ${limit} bytes`)
  console.log(relative('dist', path).padEnd(16), (bytes / 1e6).toFixed(1).padStart(6) + ' MB')
}
