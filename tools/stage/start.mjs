// Measures a launch, from the page of the lobby to the first complete picture, for the first time and for the second time.
// node tools/stage/start.mjs [--webgpu | --webgl] [--players 2] [--map sluice] [--next heliostat] [--set quality:high] [--size 1920x1080] [--entry view.ts] [--profile] [--known] [--covered] [--quiet] [--out .audit/start]
// Every launch is a new page in one browser with its own profile on the disk, so shaders are kept as they are for a player.
// Every shader gets a number that is new in each run, because the driver of this computer remembers shaders of earlier runs. --known leaves that out.
// --covered lays a picture over the game until it is ready, as the lobby does. Chrome then slows down the picture ticks of the game.
// With two players both pages load at the same time on one card. --profile keeps a profile of the functions of the page.
// It runs in the light lane, where other jobs make it slower. --quiet is for the one measurement that decides something.
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const input = process.argv.slice(2), inside = input[0] === '--inside'
const { values: options } = parseArgs({
  args: inside ? input.slice(1) : input,
  options: {
    webgpu: { type: 'boolean', default: false }, webgl: { type: 'boolean', default: false }, players: { type: 'string', default: '1' }, map: { type: 'string', default: 'sluice' }, next: { type: 'string' },
    set: { type: 'string', default: '' }, size: { type: 'string', default: '1920x1080' }, profile: { type: 'boolean', default: false }, out: { type: 'string', default: '.audit/start' },
    quiet: { type: 'boolean', default: false }, known: { type: 'boolean', default: false }, covered: { type: 'boolean', default: false }, entry: { type: 'string' }, launches: { type: 'string', default: '2' },
  },
})
if (!inside) {
  const heavy = fileURLToPath(new URL('../heavy.mjs', import.meta.url))
  process.exit(spawnSync(process.execPath, [heavy, options.quiet ? '--quiet' : '--light', '4', '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...input], { stdio: 'inherit', windowsHide: true }).status ?? 1)
}

const { chromium } = await import('playwright-core')
const { startMatch } = await import('../match/server.mjs')
const [width, height] = options.size.split('x').map(Number), players = Number(options.players)
const maps = [...Array(Number(options.launches)).fill(options.map), ...options.next ? [options.next] : []]
mkdirSync(options.out, { recursive: true })

/** Runs in every frame before its own scripts. Counts what the page asks of the graphics card, the sound decoder and its workers. */
function count({ webgl, salt }) {
  if (webgl) delete Navigator.prototype.gpu
  const seen = window.seen = { calls: {}, long: [] }
  const note = (name, start) => { const c = seen.calls[name] ??= { count: 0, ms: 0 }; c.count++; c.ms += performance.now() - start }
  const wrap = (owner, method, label = method, change = args => args) => {
    const own = owner?.prototype[method]
    if (own) owner.prototype[method] = function (...args) {
      const start = performance.now(), result = own.apply(this, change(args))
      if (result?.then) return result.finally(() => note(label, start))
      note(label, start)
      return result
    }
  }
  // A comparison with the number is part of every shader and never true.
  const wgsl = code => code.replace(/return varyings;(\s*\}\s*)$/, `varyings.builtinClipSpace.x += select( 0.0, 1.0, varyings.builtinClipSpace.y > ${salt}e9 );\nreturn varyings;$1`)
    .replace(/return output;(\s*\}\s*)$/, (all, end) => { const first = /struct OutputStruct \{[^@]*@location\(\s*0\s*\)\s*(\w+)\s*:\s*vec4/.exec(code)?.[1]; return first ? `output.${first}.x += select( 0.0, 1.0, output.${first}.x > ${salt}e9 );\nreturn output;${end}` : all })
  const glsl = code => {
    if (code.includes('gl_Position')) return code.replace(/\}\s*$/, `gl_Position.x += gl_Position.y > ${salt}e9 ? 1.0 : 0.0;\n}\n`)
    const [, whole, first] = /layout\s*\(\s*location\s*=\s*0\s*\)\s*out\s+(?:\w+\s+)?(u?)vec4\s+(\w+)/.exec(code) ?? []
    return first ? code.replace(/\}\s*$/, `${first}.x += ${whole ? 'gl_FragCoord' : first}.x > ${salt}e9 ? ${whole ? '1u : 0u' : '1.0 : 0.0'};\n}\n`) : code
  }
  const change = salt ? { wgsl: ([d]) => [{ label: d.label, code: wgsl(d.code) }], glsl: ([shader, code]) => [shader, glsl(code)] } : {}
  wrap(window.GPUDevice, 'createShaderModule', undefined, change.wgsl)
  for (const method of ['createRenderPipeline', 'createRenderPipelineAsync', 'createTexture']) wrap(window.GPUDevice, method)
  wrap(window.GPUQueue, 'submit'); wrap(window.GPUQueue, 'writeTexture'); wrap(window.GPUBuffer, 'mapAsync')
  wrap(window.WebGL2RenderingContext, 'shaderSource', undefined, change.glsl)
  for (const method of ['linkProgram', 'getProgramParameter', 'getParameter', 'drawElements', 'drawArrays', 'compressedTexSubImage2D', 'texStorage2D', 'checkFramebufferStatus']) wrap(window.WebGL2RenderingContext, method)
  wrap(window.BaseAudioContext, 'decodeAudioData')
  try { new PerformanceObserver(list => { for (const { startTime, duration } of list.getEntries()) seen.long.push([startTime, duration]) }).observe({ type: 'longtask', buffered: true }) } catch {}
}

async function measure(webgl) {
  const name = `${webgl ? 'webgl' : 'webgpu'}-${players}${options.entry ? '-' + basename(options.entry, '.ts') : ''}${options.covered ? '-covered' : ''}`
  const profile = resolve(options.out, 'browser-' + name), launches = []
  rmSync(profile, { recursive: true, force: true })
  const salt = options.known ? 0 : 1000 + Math.random() * 8999
  // A profile only sees the process of the lobby's page, so then the game has to live there as well.
  const without = [...webgl ? ['WebGPU'] : [], ...options.profile ? ['IsolateSandboxedIframes'] : []]
  const browser = await chromium.launchPersistentContext(profile, {
    channel: 'chrome', headless: true, viewport: { width, height },
    args: ['--enable-unsafe-webgpu', '--mute-audio', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...without.length ? ['--disable-features=' + without] : []],
  })
  try {
    for (const [index, map] of maps.entries()) {
      const pages = await Promise.all(Array.from({ length: players }, () => browser.newPage())), problems = []
      const results = await Promise.all(pages.map(async (page, player) => {
        page.setDefaultTimeout(100_000)
        await page.addInitScript(count, { webgl, salt })
        page.on('console', message => { if (['error', 'warning'].includes(message.type())) problems.push(message.text()) })
        page.on('pageerror', error => problems.push(String(error.stack ?? error)))
        let session
        if (options.profile && !player) page.on('frameattached', async frame => {
          session = await browser.newCDPSession(frame).catch(() => browser.newCDPSession(page))
          await session.send('Profiler.enable'); await session.send('Profiler.setSamplingInterval', { interval: 500 }); await session.send('Profiler.start')
        })
        await page.goto(`${servers[map].url}?map=${map}&bots=6&auto=false${options.set ? '&set=' + options.set : ''}`)
        const loaded = await page.evaluate(async covered => {
          const cover = document.createElement('div')
          cover.style.cssText = 'position:fixed;inset:0;background:#223'
          if (covered) document.body.append(cover)
          const { loaded } = await window.match
          cover.remove()
          return loaded
        }, options.covered)
        if (session) writeFileSync(join(options.out, `${name}-${index + 1}.cpuprofile`), JSON.stringify((await session.send('Profiler.stop')).profile))
        const inside = await page.frames()[1].evaluate(() => ({
          marks: performance.getEntriesByType('measure').filter(m => m.name.startsWith('arena ')).map(m => [m.name.slice(6), m.startTime, m.duration]),
          calls: window.seen.calls, long: window.seen.long,
        }))
        if (!player) await page.screenshot({ path: join(options.out, `${name}-${index + 1}.png`) })
        return { loaded, ...inside }
      }))
      await Promise.all(pages.map(page => page.close()))
      launches.push({ map, results, problems })
    }
  } finally { await browser.close() }
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  writeFileSync(join(options.out, name + '.json'), JSON.stringify(launches))

  const row = (label, cells) => console.log(label.slice(0, 40).padEnd(41) + cells.map(cell => String(cell ?? '').padStart(16)).join(''))
  const all = launches.flatMap(({ map, results }, i) => results.map((result, p) => ({ title: `${map} ${i + 1}${players > 1 ? ' p' + (p + 1) : ''}`, ...result })))
  row(name, all.map(({ title }) => title))
  row('page to ready, ms', all.map(({ loaded }) => loaded.toFixed(0)))
  const zero = ({ marks }) => marks.find(([mark]) => mark === 'start')?.[1] ?? 0
  const labels = [...new Set(all.flatMap(({ marks }) => [...marks].sort((a, b) => a[1] - b[1]).map(([mark]) => mark.replace(/^texture .*/, 'textures').replace(/^model .*/, 'models'))))]
  // Start and duration. Of textures and models, from the first start to the last end, and how many.
  for (const label of labels) row(label, all.map(result => {
    const found = result.marks.filter(([mark]) => mark === label || label === 'textures' && mark.startsWith('texture ') && mark !== 'texture decoder' || label === 'models' && mark.startsWith('model '))
    if (!found.length) return ''
    const from = Math.min(...found.map(mark => mark[1])), to = Math.max(...found.map(mark => mark[1] + mark[2]))
    return `${(from - zero(result)).toFixed(0)} + ${(to - from).toFixed(0)}${found.length > 1 ? ' x' + found.length : ''}`
  }))
  for (const label of [...new Set(all.flatMap(({ calls }) => Object.keys(calls)))].sort()) row('  ' + label, all.map(({ calls }) => calls[label] && `${calls[label].count} / ${calls[label].ms.toFixed(0)}`))
  row('  page busy over 50 ms', all.map(({ long }) => `${long.length} / ${long.reduce((sum, task) => sum + task[1], 0).toFixed(0)}`))
  for (const problem of new Set(launches.flatMap(({ problems }) => problems))) if (!/powerPreference|WebGPU is not available/.test(problem)) { console.log('! ' + problem.slice(0, 400)); process.exitCode = 1 }
}

const servers = Object.fromEntries(await Promise.all([...new Set(maps)].map(async map => [map, await startMatch({ map, entry: options.entry })])))
try {
  for (const webgl of [false, true]) if (options.webgpu === options.webgl || options.webgl === webgl) await measure(webgl)
} finally { for (const server of Object.values(servers)) server.close() }
