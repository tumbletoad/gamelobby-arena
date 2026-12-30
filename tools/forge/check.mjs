// Loads finished files in headless Chrome with three's own loaders and reports what the GPU received.
// node tools/heavy.mjs --light 3 -- node tools/forge/check.mjs <files or folders of .ktx2 and .glb>
import { createServer } from 'node:http'
import { readFile, readdir, stat } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = resolve(fileURLToPath(import.meta.url), '../../..')
const files = []
const visit = async path => {
  if ((await stat(path)).isDirectory()) for (const f of await readdir(path)) await visit(join(path, f))
  else if (/\.(ktx2|glb)$/.test(path)) files.push(resolve(path))
}
for (const path of process.argv.slice(2)) await visit(path)
const page_ = `<!doctype html><link rel="icon" href="data:,"><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
const renderer = new THREE.WebGLRenderer()
const ktx = new KTX2Loader().setTranscoderPath('/node_modules/three/examples/jsm/libs/basis/').detectSupport(renderer)
const gltf = new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder)
const names = Object.fromEntries(Object.entries(THREE).filter(([k]) => /_Format$/.test(k)).map(([k, v]) => [v, k]))
const describe = t => (names[t.format] ?? t.format) + ' ' + t.image.width + 'x' + t.image.height + ' ' + t.mipmaps.length + ' levels ' + (t.colorSpace || 'linear')
window.check = async (url, glb) => {
  if (!glb) { const t = await ktx.loadAsync(url); renderer.initTexture(t); const e = renderer.getContext().getError(); const d = describe(t); t.dispose(); return d + (e ? ' GL error ' + e : '') }
  const g = await gltf.loadAsync(url), materials = new Set(), maps = new Set(); let triangles = 0, nodes = 0
  g.scene.traverse(o => { if (!o.isMesh) return; nodes++; triangles += o.geometry.index.count / 3; materials.add(o.material.name); for (const k of ['map', 'normalMap', 'roughnessMap']) if (o.material[k]) maps.add(k + ' ' + describe(o.material[k])) })
  return nodes + ' meshes, ' + triangles + ' triangles, ' + [...materials].join(' ') + (maps.size ? ' | ' + [...maps].join(', ') : '')
}
window.ready = true
</script>`
const types = { '.js': 'text/javascript', '.wasm': 'application/wasm' }
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname)
  try {
    if (path === '/') { response.setHeader('content-type', 'text/html'); return response.end(page_) }
    const file = path.startsWith('/file/') ? files[Number(path.slice(6))] : path.startsWith('/node_modules/three/') ? join(root, path) : ''
    response.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream')
    response.end(await readFile(file))
  } catch { response.statusCode = 404; response.end() }
}).listen(0, '127.0.0.1')
await new Promise(done => server.once('listening', done))
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force_high_performance_gpu'] })
let failed = 0
try {
  const page = await browser.newPage()
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('  ' + m.text()) })
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  await page.waitForFunction('window.ready', null, { timeout: 20000 })
  for (const [i, file] of files.entries()) {
    const result = await page.evaluate(([url, glb]) => window.check(url, glb), ['/file/' + i, file.endsWith('.glb')]).catch(e => { failed++; return 'FAILED ' + e.message.split('\n')[0] })
    console.log(file.slice(root.length + 1).replaceAll('\\', '/') + '  ' + result)
  }
} finally { await browser.close(); server.close() }
process.exit(failed ? 1 : 0)
