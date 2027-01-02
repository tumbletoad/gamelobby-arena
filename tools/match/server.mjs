// A stand-in for the lobby on one page: seats as sandboxed frames, the authority in a worker, a network with delay and loss between them.
// Builds from source in memory, so several people can use it at once. node tools/match/server.mjs [map] [port]
import { createServer } from 'node:http'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { basisFiles, readBasis } from '../basis.mjs'

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)))
// MATCH_SOURCE names another folder to compile, for example a copy that nobody is changing. The assets stay those of this folder.
const source = resolve(process.env.MATCH_SOURCE ?? root)
const trial = process.env.MATCH_ASSETS && resolve(process.env.MATCH_ASSETS)
// MATCH_DIST names another folder with finished packages than dist/.
const dist = process.env.MATCH_DIST ?? 'dist'

async function files(folder) {
  const found = []
  if (!await stat(resolve(root, folder)).catch(() => null)) return found
  for (const entry of await readdir(resolve(root, folder), { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && !/\.(ts|md|py|mjs)$/.test(entry.name)) found.push(relative(resolve(root, folder), join(entry.parentPath, entry.name)).replaceAll(sep, '/'))
  }
  return found
}

/**
 * `map` is the one to compile. `authority` can name another entry, for example one without bots. `built` plays what lies in dist/ instead of the source.
 * `before` is a match that this one takes the place of, once everything is compiled. A page that shows it starts again.
 */
export async function startMatch({ map = 'sluice', port = 0, before, built = false, authority = built ? dist + '/authority.mjs' : 'src/authority.ts', entry } = {}) {
  const options = { bundle: true, write: false, target: 'es2022', sourcemap: 'inline', logLevel: 'warning', absWorkingDir: source, define: { 'import.meta.url': '"https://arena.invalid/"' } }
  const plain = `import { sim } from './maps/${map}/sim.ts'\narena({ sim })`
  const own = entry ?? `maps/${map}/index.ts`
  const script = async input => (await build({ ...options, format: 'iife', ...input })).outputFiles[0].text
  const [core, mapScript, worker, host, puppet] = await Promise.all([
    built ? readFile(join(root, dist, 'core.js'), 'utf8') : script({ entryPoints: ['src/core.ts'] }),
    built ? readFile(join(root, dist, `maps/${map}.js`), 'utf8') : await stat(join(source, own)).then(() => script({ entryPoints: [own] }), () => script({ stdin: { contents: plain, resolveDir: source, loader: 'ts' } })),
    script({ stdin: { contents: `import { createAuthority } from '${built ? join(root, authority).replaceAll(sep, '/') : './' + authority}'\nimport { serve } from './tools/match/worker.ts'\nimport nav from './maps/${map}/generated/nav.json'\nserve(createAuthority, nav)`, resolveDir: source, loader: 'ts' } }),
    script({ entryPoints: ['tools/match/host.ts'] }),
    script({ entryPoints: ['tools/match/puppet.ts'] }),
  ])
  const pack = async folder => Object.fromEntries((await files(folder)).map(f => [f, `${folder}/${f}`]))
  const assets = built ? { core: await pack(dist + '/core'), map: await pack(`${dist}/maps/${map}`) } : {
    core: Object.fromEntries([...(await files('assets')).filter(f => !/^(surfaces|kit)\//.test(f)).map(f => [f, 'assets/' + f]), ...(trial ? await files(trial) : []).map(f => [f, 'assets/' + f]), ...basisFiles.map(f => ['basis/' + f, f])]),
    map: Object.fromEntries([...(await files(`maps/${map}/assets`)).map(f => [f, `maps/${map}/assets/${f}`]), ...(await files(`maps/${map}/sound`)).map(f => ['sound/' + f, `maps/${map}/sound/${f}`]), ...(await files(`maps/${map}/generated`)).filter(f => f === 'rooms.json').map(f => ['sound/' + f, `maps/${map}/generated/${f}`]),
      // The build gives a map only the surfaces it uses. From source it may have all of them.
      ...(await files('assets/surfaces')).map(f => ['surfaces/' + f, 'assets/surfaces/' + f])]),
  }
  const frame = (await readFile(join(source, 'src/index.html'), 'utf8')).replace('<!--gamelobby-->', () => `<script>${puppet.replaceAll('</script', '<\\/script')}</script>`)
  const page = `<!doctype html><html data-map="${map}"><meta charset="utf-8"><title>Match</title><link rel="icon" href="data:,"><style>html,body{margin:0;height:100%;background:#111;overflow:hidden}body{display:flex}iframe{flex:1;border:0;min-width:0}</style><script src="/host.js"></script>`
  const made = {
    '/': [page, 'text/html'], '/host.js': [host, 'text/javascript'], '/worker.js': [worker, 'text/javascript'],
    '/scripts.json': [JSON.stringify([core, mapScript]), 'application/json'], '/assets.json': [JSON.stringify({ core: Object.keys(assets.core), map: Object.keys(assets.map) }), 'application/json'],
    '/game.json': [await readFile(join(root, 'game.json'), 'utf8'), 'application/json'],
  }
  // The same limits as in the lobby, apart from the script that stands in for its loader.
  const policy = "default-src 'none'; sandbox allow-scripts allow-pointer-lock; script-src 'unsafe-inline' 'wasm-unsafe-eval'; worker-src blob:; img-src blob: data:; connect-src blob: data:; media-src blob: data:; font-src blob: data:; style-src 'unsafe-inline'"

  const server = createServer(async (request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://match').pathname)
    const send = (body, type, more = {}) => response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', ...more }).end(body)
    try {
      if (path === '/frame') return send(frame, 'text/html', { 'content-security-policy': policy })
      if (made[path]) return send(...made[path])
      // An open line. It breaks when another match takes over, and the page calls again.
      if (path === '/alive') return response.writeHead(200, { 'content-type': 'text/event-stream' }).write('retry: 200\n\n')
      const [, pkg, ...rest] = path.split('/')
      const file = Object.hasOwn(assets, pkg) && assets[pkg][rest.join('/')]
      // Unfinished core assets can be tried from another folder.
      if (file && trial && pkg === 'core' && await stat(join(trial, ...rest)).catch(() => null)) return send(await readFile(join(trial, ...rest)), 'application/octet-stream')
      if (file) return send(await (basisFiles.includes(file) ? readBasis(file) : readFile(join(root, file))), 'application/octet-stream')
      response.writeHead(404).end()
    } catch (error) { response.writeHead(500).end(String(error.message)) }
  })
  await before?.close()
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done))
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise(done => { server.close(done); server.closeAllConnections() }) }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { url } = await startMatch({ map: process.argv[2] ?? 'sluice', port: Number(process.argv[3] ?? 8130) })
  console.log(url + '?play&seats=1&bots=6')
}
