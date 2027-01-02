// Writes dist/: the core package, one package per map, the authority for the host and the lobby artwork.
import { build } from 'esbuild'
import { beginGameBuild } from 'gamelobby-sdk/build'
import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { basisFiles, readBasis } from './basis.mjs'
import { bundle, collect, copy, packMap, report, root, weigh } from './maps.mjs'

// three.js r188 credits github.com/cabbibo/glsl-tri-noise-3d for this
// unused node. That repository gives no redistribution terms. Drop just
// its exports from THREE.TSL and three/tsl so esbuild omits the function.
// Leave the installed library intact, including MaterialX noise for maps.
const mapShaders = {
  name: 'arena-map-shaders',
  setup(build) {
    build.onLoad({ filter: /[/\\]three[/\\]build[/\\]three\.(nodes|tsl)\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8')
      const contents = source.replace(/\btriNoise3D(?:: triNoise3D)?,/g, '')
      // Only the unused declaration in three.nodes.js should remain.
      const expected = path.endsWith('.nodes.js') ? 1 : 0
      if (source === contents || (contents.match(/\btriNoise3D\b/g) ?? []).length !== expected) {
        throw new Error('Review the triNoise3D exports before building with this version of three.js.')
      }
      return { contents }
    })
  },
}

const maps = collect(), dist = join(root, 'dist')
// Before the first bundle, because the lobby checks that the game was built with its present SDK. After `collect`, which may write game.json.
const finish = await beginGameBuild(root)
// Include notices in the core, which travels with every map. Some notices
// contain file globs, so a single block comment would end early.
const sources = ['LICENSE', 'node_modules/three/LICENSE', 'licenses/graphics.txt']
const notices = await Promise.all(sources.map(path => readFile(join(root, path), 'utf8')))
const banner = { js: notices.join('\n').replace(/^/gm, '// ') }

await rm(dist, { recursive: true, force: true })
await mkdir(join(dist, 'art'), { recursive: true })
// A loader of three.js wants an address at start. The game has none and reads its files through the lobby.
await build({ ...bundle, entryPoints: ['src/core.ts'], outfile: 'dist/core.js', format: 'iife', banner,
  plugins: [mapShaders], define: { 'import.meta.url': '"https://arena.invalid/"' } })
await build({ ...bundle, entryPoints: ['src/authority.ts'], outfile: 'dist/authority.mjs', format: 'esm', platform: 'node', target: 'node22',
  banner: { js: '/*\n' + notices[0] + '\n*/' } })

// Every map brings the surfaces it uses. The kit is for those who make maps. `RUNNER` in src/render/runner/model.ts names the set that runners wear, the other stays here.
await copy(join(root, 'assets'), join(dist, 'core'), ['surfaces', 'kit', 'runner'])
await mkdir(join(dist, 'core/basis'), { recursive: true })
for (const name of basisFiles) await writeFile(join(dist, 'core/basis', name), await readBasis(name))
report('core', weigh(join(dist, 'core')))

const picture = join(root, 'art/arena.webp')
await cp(picture, join(dist, 'art/arena.webp'))
for (const name of await readdir(join(root, 'art'))) if (name.startsWith('guide-')) await cp(join(root, 'art', name), join(dist, 'art', name))
for (const { id, image } of maps) {
  report(id, await packMap(id, join(dist, 'maps', id)))
  // A map without a picture of its own shows that of the game.
  const own = join(root, 'maps', id, 'lobby.webp')
  await cp(existsSync(own) ? own : picture, join(dist, 'art', image))
}
await writeFile(join(dist, 'index.html'), (await readFile(join(root, 'src/index.html'), 'utf8')).replaceAll('\r\n', '\n'))
await finish(dist)
