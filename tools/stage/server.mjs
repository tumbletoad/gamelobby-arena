// Serves the stage page from memory. Used by tools/capture.mjs, or alone: node tools/stage/server.mjs
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { basisFiles, readBasis } from '../basis.mjs'

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const trial = process.env.STAGE_ASSETS && resolve(process.env.STAGE_ASSETS)
const types = { '.js': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg' }

/** `files` maps a name to an absolute path. The page reads them as /file/<name>. Everything in assets/ and maps/ is readable as well. */
export async function startStage({ files = {}, port = 0 } = {}) {
  const bundle = await build({
    entryPoints: [join(root, 'tools/stage/stage.ts')], bundle: true, write: false, format: 'iife', target: 'es2022',
    sourcemap: 'inline', logLevel: 'silent',
    // KTX2Loader resolves its default decoder path while it loads. The engine never uses that path.
    define: { 'import.meta.url': '"https://stage.invalid/"' }
  })
  const page = '<!doctype html><meta charset="utf-8"><title>Stage</title><link rel="icon" href="data:,"><style>html,body{margin:0;background:#111;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style><canvas></canvas><script src="/stage.js"></script>'

  async function read(path) {
    if (path === '/') return [page, 'text/html']
    if (path === '/stage.js') return [bundle.outputFiles[0].contents, 'text/javascript']
    if (path.startsWith('/file/')) {
      const file = files[path.slice(6)]
      return file && [await readFile(file), 'application/octet-stream']
    }
    if (basisFiles.includes(path.slice(7)) && path.startsWith('/basis/')) return [await readBasis(path.slice(7)), types[extname(path)] ?? 'application/octet-stream']
    // Unfinished assets can be tried from another folder.
    if (trial && path.startsWith('/assets/')) {
      const file = inside(trial, path.slice(8))
      if (existsSync(file)) return [await readFile(file), types[extname(path)] ?? 'application/octet-stream']
    }
    if (/^\/(assets|maps)\//.test(path)) return [await readFile(inside(root, path.slice(1))), types[extname(path)] ?? 'application/octet-stream']
  }
  const server = createServer(async (request, response) => {
    try {
      const found = await read(decodeURIComponent(new URL(request.url, 'http://stage').pathname))
      if (!found) throw Object.assign(new Error('Not found'), { code: 'ENOENT' })
      response.writeHead(200, { 'content-type': found[1], 'cache-control': 'no-store' }).end(found[0])
    } catch (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500).end(String(error.message))
    }
  })
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done))
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() }
}

function inside(folder, path) {
  const full = resolve(folder, path)
  if (!full.startsWith(folder + sep)) throw Object.assign(new Error('Outside the folder'), { code: 'ENOENT' })
  return full
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { url } = await startStage({ port: Number(process.argv[2] ?? 8123) })
  console.log(url)
}
