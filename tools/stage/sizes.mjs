// Changes the size, the quality and the resolution scale while the game draws, and looks for errors, wrong pictures and lost memory.
// node tools/stage/sizes.mjs [changes] [--webgpu | --webgl]     Prints one line per scene and way to draw. The exit code is 1 when something is wrong.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const input = process.argv.slice(2)
if (input[0] !== '--inside') {
  const heavy = fileURLToPath(new URL('../heavy.mjs', import.meta.url))
  process.exit(spawnSync(process.execPath, [heavy, '--light', '5', '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...input], { stdio: 'inherit', windowsHide: true }).status ?? 1)
}
const changes = Math.max(50, Number(input.find(text => /^\d+$/.test(text)) ?? 60))
const { chromium } = await import('playwright-core')
const { startStage } = await import('./server.mjs')
const server = await startStage()
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features', '--mute-audio', '--hide-scrollbars'] })
let failed = false
try {
  for (const webgl of [false, true].filter(way => !input.includes(way ? '--webgpu' : '--webgl'))) for (const scene of ['hooks', 'effects']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const problems = new Map()
    const note = text => problems.set(text.slice(0, 400), (problems.get(text.slice(0, 400)) ?? 0) + 1)
    // A file that is not made yet is worth a line, but it says nothing about sizes.
    const missing = new Set()
    page.on('console', message => {
      const text = message.text()
      if (!['error', 'warning'].includes(message.type()) || text.includes('powerPreference')) return
      if (text.includes('404')) missing.add(new URL(message.location().url).pathname)
      else note(text)
    })
    page.on('pageerror', error => note(String(error.stack ?? error)))
    let result
    try {
      await page.addInitScript(count)
      await page.goto(server.url)
      await page.evaluate(request => window.stage.open(request), { scene, webgl, quality: 'high', width: 1440, height: 852, ground: false })
      result = await page.evaluate(play, { scene, changes })
    } catch (error) { note(error.message) }
    await page.close()
    const wrong = problems.size > 0 || !result || result.wrong.length > 0 || result.grown.length > 0
    failed ||= wrong
    console.log(JSON.stringify({ scene, backend: webgl ? 'webgl2' : 'webgpu', ok: !wrong, ...result, missing: [...missing], problems: [...problems].map(([text, times]) => `${times}x ${text}`) }))
  }
} finally {
  await browser.close()
  server.close()
}
process.exit(failed ? 1 : 0)

/** Runs before the page. Counts everything that takes memory on the card and has not been given back. */
function count() {
  const live = window.live = { count: {}, bytes: 0 }
  const track = (kind, object, bytes) => { live.count[kind] = (live.count[kind] ?? 0) + 1; live.bytes += bytes; sizes.set(object, { kind, bytes }) }
  const untrack = object => { const known = sizes.get(object); if (known) { sizes.delete(object); live.count[known.kind]--; live.bytes -= known.bytes } }
  const sizes = new WeakMap()
  const wrap = (type, name, after) => { const before = type?.prototype[name]; if (before) type.prototype[name] = function (...args) { const result = before.apply(this, args); after.call(this, result, args); return result } }
  const depth = format => /^(bc|astc|etc)/.test(format) ? 1 : { r8: 1, rg8: 2, r16: 2, r32: 4, rg16: 4, rgba8: 4, bgra8: 4, rg11b10: 4, depth24: 4, depth32: 4, rgba16: 8, rg32: 8, rgba32: 16 }[/^[a-z]+\d+(b10)?/.exec(format)[0]] ?? 4
  wrap(window.GPUDevice, 'createTexture', (texture, [{ size, format, mipLevelCount = 1 }]) => {
    const [width, height = 1, layers = 1] = Symbol.iterator in Object(size) ? [...size] : [size.width, size.height, size.depthOrArrayLayers]
    track('texture', texture, Math.round(width * height * layers * depth(format) * (mipLevelCount > 1 ? 4 / 3 : 1)))
  })
  wrap(window.GPUDevice, 'createBuffer', (buffer, [{ size }]) => track('buffer', buffer, size))
  for (const type of [window.GPUTexture, window.GPUBuffer]) wrap(type, 'destroy', function () { untrack(this) })
  const gl = window.WebGL2RenderingContext
  for (const kind of ['Texture', 'Buffer', 'Framebuffer', 'Renderbuffer', 'VertexArray', 'Program']) {
    wrap(gl, 'create' + kind, object => track(kind.toLowerCase(), object, 0))
    wrap(gl, 'delete' + kind, (_, [object]) => object && untrack(object))
  }
}

/** Runs in the page. */
async function play({ scene, changes }) {
  const engine = stage.engine(), canvas = document.querySelector('canvas'), base = [1440, 852, 1]
  const gl = engine.stats.backend === 'webgl2' ? canvas.getContext('webgl2') : null
  const small = Object.assign(document.createElement('canvas'), { width: 24, height: 24 }), pen = small.getContext('2d', { willReadFrequently: true })
  const turn = () => new Promise(done => { const { port1, port2 } = new MessageChannel(); port1.onmessage = done; port2.postMessage(0) })
  const wrong = [], say = text => { if (wrong.length < 12) wrong.push(text) }
  let seed = 7
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, between = (low, high) => Math.round(low + random() * (high - low))

  // The angle of view is fixed in height, so the square in the middle shows the same at every size.
  let reference = null, worst = 0, looked = 0, darkest = 1
  const look = what => {
    const { width, height } = canvas, side = Math.min(width, height)
    if (gl) for (let error; (error = gl.getError());) say(`${what}: WebGL error ${error}`)
    if (side < 120 || width < height) return
    pen.drawImage(canvas, (width - side) / 2, 0, side, side, 0, 0, 24, 24)
    const { data } = pen.getImageData(0, 0, 24, 24), now = Array.from({ length: 576 }, (_, i) => data[i * 4 + 1])
    const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length
    if (!reference) { reference = now; return }
    looked++
    const difference = mean(now.map((value, i) => Math.abs(value - reference[i]))), light = mean(now) / mean(reference)
    darkest = Math.min(darkest, light)
    worst = Math.max(worst, difference)
    // Effects change the picture by themselves, so there only a dark one is wrong.
    if (scene === 'hooks' ? difference > 9 : light < 0.6) say(`${what}: ${width}x${height} differs by ${difference.toFixed(1)}, light ${light.toFixed(2)}`)
  }

  // Every frame is looked at right after it was drawn, while the canvas still holds it.
  const render = engine.render.bind(engine)
  let drawn = 0, latest = 'start', watch = false
  engine.render = (view, dt) => { const before = engine.graph.temporal.turn; render(view, dt); if (engine.graph.temporal.turn !== before) { drawn++; if (watch) look(latest) } }
  const frames = async count => { for (let i = 0; i < count; i++) { if (scene === 'hooks') await stage.shoot({ camera: 'near' }, { time: 1, dt: 0, frames: 1, type: 'image/jpeg' }); await turn() } }

  const levels = ['low', 'ultra', 'medium', 'high']
  const settle = async () => { engine.resize(...base); await engine.setQuality('high'); engine.scale = 1; engine.resize(...base); await frames(12) }
  const size = () => {
    const kind = random()
    if (kind < 0.08) return [0, 0, 1]
    if (kind < 0.16) return [between(1, 90), between(1, 90), 1]
    if (kind < 0.24) return [3840, 1600, 1]
    return [between(320, 2200), between(240, 1300), [1, 1, 1.25, 1.5, 2][between(0, 4)]]
  }
  let resized = 0, switched = 0, scaled = 0
  const run = async times => {
    let last = base
    for (let i = 0; i < times; i++) {
      const next = i === 0 ? [1440, 900, 1] : i % 6 === 5 ? last : size()
      latest = `change ${i}, ${next.join(' ')}, ${engine.stats.quality}, scale ${engine.scale}`
      if (i % 6 === 4) for (let k = 0; k < 4; k++) { engine.resize(...size()); resized++ }
      if (i % 6 !== 2) { last = next; engine.resize(...next); resized++ }
      if (i % 5 === 2) { engine.scale = [1, 0.88, 0.76, 0.55][i % 4]; engine.resize(...last); scaled++ }
      if (i % 4 === 3) { const done = engine.setQuality(levels[(i >> 2) % 4]); switched++; if (i % 8 === 3) await done; else { engine.resize(...size()); await turn(); engine.resize(...last); resized += 2 } }
      await frames(3)
    }
    await settle()
  }
  const storm = async work => {
    if (scene === 'hooks') return work()
    let over = false
    const fight = effects.storm(60).catch(error => say(String(error)))
    const now = performance.now.bind(performance)
    await frames(30)
    await work().finally(() => { over = true; performance.now = () => now() + 1e6 })
    await fight
    performance.now = now
  }

  // The first round fills caches and makes what is made on first use. The second one may not add anything.
  await storm(async () => { await settle(); watch = scene === 'effects'; latest = 'first'; await frames(1); await run(24) })
  if (scene === 'hooks') { await frames(30); watch = true; reference = null; await frames(2) }
  resized = switched = scaled = looked = 0
  await settle()
  const copy = () => structuredClone(live), before = copy()
  await storm(() => run(changes))
  const after = copy(), grown = []
  for (const kind of Object.keys(after.count)) if (after.count[kind] > (before.count[kind] ?? 0)) grown.push(`${after.count[kind] - (before.count[kind] ?? 0)} ${kind}`)
  if (after.bytes > before.bytes) grown.push(`${after.bytes - before.bytes} bytes`)
  return { resized, switched, scaled, drawn, looked, worst: Math.round(worst * 10) / 10, darkest: Math.round(darkest * 100) / 100, memory: { before, after }, wrong, grown }
}
