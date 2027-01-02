// Plays a match of the real game on a graphics device that draws nothing, checks every draw, counts the draw calls of a picture, and shows which shader texts are new. No card, no driver and no browser take part.
// node tools/shaders.mjs [folder] [--map heliostat | all] [--against HEAD] [--list] [--check]
// `folder` holds a source tree with `src` and `maps`, for example a private copy. Without it this checkout is read.
// --against takes the commit to compare with. --list names the new shaders. --check plants one error of each kind first and fails unless each is found by its own name.
// The texts lie in .audit/shaders/<tree>/<map>/, those of a commit in .audit/shaders/<commit>/<map>/. It cannot see errors that a driver makes on its own while it translates them.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..'), kept = join(root, '.audit/shaders')
const { values: options, positionals: [folder = root] } = parseArgs({
  allowPositionals: true,
  options: {
    map: { type: 'string', default: 'all' }, against: { type: 'string', default: 'HEAD' }, list: { type: 'boolean', default: false }, check: { type: 'boolean', default: false },
    inside: { type: 'string' }, plant: { type: 'string', default: '' },
  },
})
const tree = resolve(folder)
if (options.inside) await inside(options.inside)
else outside()

function outside() {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  const commit = git('rev-parse', '--short', options.against), name = tree === root ? 'here' : tree.slice(root.length).startsWith('\\.audit') || tree.startsWith(join(root, '.audit')) ? tree.slice(join(root, '.audit').length + 1).replace(/[\\/]/g, '-') : basename(tree)
  const tool = createHash('sha1').update([fileURLToPath(import.meta.url), ...readdirSync(join(here, 'shaders')).map(file => join(here, 'shaders', file))].map(file => readFileSync(file, 'utf8')).join('')).digest('hex')
  const maps = options.map === 'all' ? readdirSync(join(tree, 'maps')).filter(id => existsSync(join(tree, 'maps', id, 'map.json'))) : options.map.split(',')
  const run = (from, map, out, plant = '') => {
    rmSync(out, { recursive: true, force: true })
    mkdirSync(out, { recursive: true })
    const { status, stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(import.meta.url), from, '--map', map, '--inside', out, '--plant', plant], { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 300_000 })
    if (status !== 0) throw new Error(`${map}: ${stderr.trim().split('\n').slice(-12).join('\n') || 'no answer'}`)
    return JSON.parse(stdout.trim().split('\n').at(-1))
  }
  // Another problem may hide that a planted one is not found, so each has to come with its own words.
  if (options.check) for (const [plant, words] of Object.entries({ size: /wants \d+ bytes and gets/, kind: /is texture_2d<f32> and its layout/, destroyed: /the buffer .* is used after its end/, time: /pass asks the card for a time/, sum: /begins anew in every round/ })) {
    const { problems } = run(tree, maps[0], join(kept, name, 'check'), plant), found = problems.find(([text]) => words.test(text))
    console.log(`planted ${plant}: ${found ? 'found, ' + found[0] : 'NOT FOUND'}`)
    if (!found) process.exitCode = 1
  }
  for (const map of maps) {
    const out = join(kept, name, map), old = join(kept, commit, map), made = join(old, 'made.json')
    try {
      const now = run(tree, map, out)
      console.log(`${map}: ${now.problems.length || 'no'} problem${now.problems.length === 1 ? '' : 's'}. ${now.pipelines} pipelines, ${now.draws} draws and ${now.groups} groups checked in ${now.seconds} s. At most ${now.textures} textures in one shader.`)
      for (const [text, times] of now.problems.slice(0, 30)) { console.log(`  ! ${times} x ${text}`); process.exitCode = 1 }
      const spread = list => { list.sort((a, b) => a - b); return `${list[list.length >> 1]}, at most ${list.at(-1)}` }
      console.log(`  Draw calls of a picture: ${Object.entries(now.calls).map(([level, list]) => `${level} ${spread(list)}`).join('. ')}.`)
      if (now.late.length) console.log(`  built during play: ${now.late.join(', ')}`)
      if (!git('ls-tree', '--name-only', commit, `maps/${map}/map.json`)) { console.log(`  ${now.texts} shader texts. The map is not in ${commit}.`); continue }
      if (!existsSync(made) || readFileSync(made, 'utf8') !== tool) {
        const copy = mkdtempSync(join(kept, 'copy-'))
        try {
          // Keep the reference game out of Node's stdout buffer, regardless of asset size.
          const archive = join(copy, 'reference.tar')
          execFileSync('git', ['archive', '--format=tar', '--output', archive, commit, '--', 'src', 'assets', 'game.json', 'package.json', `maps/${map}`], { cwd: root })
          execFileSync('tar', ['-xf', 'reference.tar'], { cwd: copy })
          rmSync(archive)
          run(copy, map, join(copy, 'texts'))
          writeFileSync(join(copy, 'texts/made.json'), tool)
          // Another run may have made the same meanwhile.
          rmSync(old, { recursive: true, force: true })
          mkdirSync(dirname(old), { recursive: true })
          renameSync(join(copy, 'texts'), old)
        } finally { rmSync(copy, { recursive: true, force: true }) }
      }
      // The name of a file ends with a sign of its text, so the same text has the same end.
      const texts = path => new Map(readdirSync(path).filter(file => file.endsWith('.wgsl')).map(file => [file.slice(-15), file])), before = texts(old), after = texts(out)
      const fresh = [...after].filter(([sign]) => !before.has(sign)).map(([, file]) => file), gone = [...before].filter(([sign]) => !after.has(sign)).length
      const counts = new Map()
      for (const file of fresh.sort()) { const name = file.replace(/ \w+ \w+\.wgsl$/, ''); counts.set(name, (counts.get(name) ?? 0) + 1) }
      console.log(`  ${after.size} shader texts, ${fresh.length} of them new against ${commit}, ${gone} gone.${counts.size ? ' New: ' + [...counts].map(([name, n]) => `${name} ${n}`).join(', ') + '.' : ''}`)
      if (options.list && fresh.length) console.log(`  ${join(out).slice(root.length + 1)}\n${fresh.map(file => `    ${file}  ${readFileSync(join(out, file), 'utf8').length}`).join('\n')}`)
    } catch (error) { console.log(`${map}: FAILED. ${error.message}`); process.exitCode = 1 }
  }
}

async function inside(out) {
  const { build } = await import('esbuild'), { createDevice } = await import('./shaders/device.mjs'), { restarted } = await import('./shaders/sums.ts'), { map } = options
  const from = performance.now(), { log, gpu, context, Pass, Encoder } = createDevice(options.plant)
  // The match of this tool runs on the files of the other tree.
  const redirect = {
    name: 'tree',
    setup(b) {
      b.onResolve({ filter: /^\.\.\/\.\.\/src\// }, ({ path, importer }) => dirname(importer) === join(here, 'shaders') ? { path: join(tree, path.slice(6)) } : null)
      // The panel of a map only writes on the screen.
      b.onResolve({ filter: /^\.\/panel\.ts$/ }, () => ({ path: 'panel', namespace: 'stand-in' }))
      b.onLoad({ filter: /.*/, namespace: 'stand-in' }, () => ({ contents: 'export const createPanel = () => ({ signs: [], update() {}, event() {}, dispose() {} })' }))
      b.onResolve({ filter: /KTX2Loader\.js$/ }, () => ({ path: join(here, 'shaders/textures.ts') }))
    },
  }
  const file = join(out, 'match.mjs')
  await build({
    stdin: { contents: `export { play } from ${JSON.stringify(join(here, 'shaders/match.ts'))}\nimport ${JSON.stringify(join(tree, 'maps', map, 'index.ts'))}`, resolveDir: tree },
    bundle: true, format: 'esm', platform: 'node', outfile: file, plugins: [redirect], nodePaths: [join(root, 'node_modules')], logLevel: 'error', define: { 'import.meta.url': '"file:///match"' },
  })

  // What a page has and Node does not. An element takes everything and gives nothing.
  const nothing = () => new Proxy(function () {}, {
    get: (own, key) => key in own && key !== 'name' && key !== 'length' ? own[key] : key === Symbol.toPrimitive ? () => 0 : key === Symbol.iterator ? function* () {} : key === 'then' ? undefined : own[key] = nothing(),
    set: (own, key, value) => { own[key] = value; return true },
    apply: () => nothing(),
  })
  const canvas = Object.assign(Object.create({ addEventListener() {}, removeEventListener() {}, setAttribute() {} }), { width: 1280, height: 720, style: {}, getContext(kind) { return kind === 'webgpu' ? this.picture ??= context(this) : null } })
  Object.defineProperty(globalThis, 'navigator', { value: { gpu, userAgent: 'node', platform: 'node', hardwareConcurrency: 4 }, configurable: true })
  let pack
  Object.assign(globalThis, {
    self: globalThis, window: globalThis, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {}, arena: found => { pack = found },
    ProgressEvent: class { constructor(_, what) { Object.assign(this, what) } }, requestAnimationFrame: then => setTimeout(() => then(performance.now()), 0), cancelAnimationFrame: clearTimeout,
    document: { createElement: nothing, createElementNS: nothing, addEventListener() {}, removeEventListener() {}, body: nothing(), head: nothing(), documentElement: nothing() },
    GPUShaderStage: { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 }, GPUMapMode: { READ: 1, WRITE: 2 }, GPUColorWrite: { ALL: 15 },
    GPUBufferUsage: { MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128, INDIRECT: 256, QUERY_RESOLVE: 512 },
    GPUTextureUsage: { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 },
    GPURenderPassEncoder: Pass, GPUComputePassEncoder: Pass, GPUCommandEncoder: Encoder, GPURenderBundleEncoder: class {}, GPUDevice: class {}, GPUTexture: class {}, GPUCanvasContext: class {},
  })
  const { play } = await import(pathToFileURL(file).href)
  const read = async (kind, path) => {
    // The decoder has a stand-in.
    if (path.startsWith('basis/')) return new ArrayBuffer(0)
    const places = kind === 'core' ? [`assets/${path}`] : [`maps/${map}/assets/${path}`, `assets/${path}`, `maps/${map}/${path}`]
    // A small copy may leave out files that did not change.
    const found = [tree, root].flatMap(base => places.map(place => join(base, place))).find(existsSync)
    if (!found) throw new Error('No file ' + path)
    const bytes = readFileSync(found)
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  }
  const title = label => label.replace(/^renderPipeline_/, '').replace(/_\d+$/, '').replace(/[^\w -]/g, '_') || 'unnamed'
  let mark = 0, on = false
  const late = new Set()
  const playing = next => { if (on) for (const { label } of log.pipelines.slice(mark)) late.add(title(label)); mark = log.pipelines.length; on = next }
  const say = console.log
  // The last line belongs to the answer.
  console.log = console.info = () => {}
  const calls = await play(pack, { canvas, nav: JSON.parse(readFileSync(join(tree, 'maps', map, 'generated/nav.json'), 'utf8')), read, playing })
  playing(false)
  rmSync(file)

  // The numbers in names follow the order in which things are made and mean nothing.
  const plain = code => { const names = new Map(); return code.replace(/\b((?:node|buffer|Node)\w*?_?)(\d+)\b/g, (all, kind) => { if (!names.has(all)) names.set(all, kind + names.size); return names.get(all) }) }
  const signs = new Set()
  let textures = 0
  for (const { label, stages } of log.pipelines) for (const { stage, code } of stages) {
    const text = plain(code), sign = createHash('sha1').update(text).digest('hex').slice(0, 10)
    if (signs.has(sign)) continue
    signs.add(sign)
    for (const name of restarted(code)) { const what = `${title(label)} ${stage}: the sum ${name} begins anew in every round of a loop`; log.problems.set(what, (log.problems.get(what) ?? 0) + 1) }
    textures = Math.max(textures, code.match(/:\s*texture_/g)?.length ?? 0)
    writeFileSync(join(out, `${title(label)} ${stage} ${sign}.wgsl`), text)
  }
  say(JSON.stringify({
    problems: [...log.problems], pipelines: log.pipelines.length, draws: log.draws, groups: log.groups, texts: signs.size, textures, late: [...late], calls,
    seconds: ((performance.now() - from) / 1000).toFixed(1),
  }))
  process.exit(0)
}
