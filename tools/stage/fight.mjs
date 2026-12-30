// What a picture costs in a fight between bots in the real game, for every pass and every quality level.
// node tools/stage/fight.mjs [--webgpu | --webgl] [--map sluice] [--size 1920x1080] [--levels low,medium,high,ultra] [--seconds 4] [--crowd] [--entry view.ts] [--quiet]
// --size takes several, one after another in the same match: 1920x1080,2560x1440
// --crowd puts all eight runners in front of the camera, which is the most that a picture can ask for.
// node tools/stage/fight.mjs --watch 40 [--players 2]   What quality `auto` picks and when it changes, with that many players on one card.
// node tools/stage/fight.mjs --worst 60 [--levels ultra]   The slowest single pictures of a match of that many seconds, and what was new in them.
// --weak draws on the slowest chip of the computer, such as the one inside the processor. Nobody else uses that one, so it needs no --quiet.
// The pass times need the whole card, so numbers for a decision need --quiet. Without it other jobs make them larger.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const input = process.argv.slice(2), inside = input[0] === '--inside'
const { values: options } = parseArgs({
  args: inside ? input.slice(1) : input,
  options: {
    webgpu: { type: 'boolean', default: false }, webgl: { type: 'boolean', default: false }, map: { type: 'string', default: 'sluice' }, size: { type: 'string', default: '1920x1080' },
    levels: { type: 'string', default: 'low,medium,high,ultra' }, seconds: { type: 'string', default: '4' }, entry: { type: 'string' }, quiet: { type: 'boolean', default: false },
    watch: { type: 'string' }, players: { type: 'string', default: '1' }, worst: { type: 'string' }, crowd: { type: 'boolean', default: false }, weak: { type: 'boolean', default: false },
  },
})
if (!inside) {
  const heavy = fileURLToPath(new URL('../heavy.mjs', import.meta.url))
  process.exit(spawnSync(process.execPath, [heavy, options.quiet ? '--quiet' : '--light', String(2 + options.size.split(',').length), '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...input], { stdio: 'inherit', windowsHide: true }).status ?? 1)
}

const { chromium } = await import('playwright-core')
const { startMatch } = await import('../match/server.mjs')
const sizes = options.size.split(',').map(size => size.split('x').map(Number)), [[width, height]] = sizes, levels = options.levels.split(',')
const server = await startMatch({ map: options.map, entry: options.entry })

const flags = webgl => ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...webgl ? ['--disable-features=WebGPU'] : [], ...options.weak ? ['--use-webgpu-power-preference=force-low-power', '--force_low_power_gpu'] : []]
async function open(browser, webgl, level, problems) {
  const page = await browser.newPage({ viewport: { width, height } })
  page.setDefaultTimeout(150_000)
  page.on('console', message => { if (['error', 'warning'].includes(message.type())) problems.add(message.text()) })
  page.on('pageerror', error => problems.add(String(error)))
  await page.addInitScript(webgl => {
    if (webgl) delete Navigator.prototype.gpu
    // How long the page works on a picture, from the first to the last line of the game.
    const request = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = draw => request(now => { const start = performance.now(); draw(now); window.onpicture?.(now, performance.now() - start) })
    window.arenaTools = { engine(engine) { window.engine = engine } }
  }, webgl)
  // One seat that a bot plays, so the picture moves as in a real match.
  await page.goto(`${server.url}?map=${options.map}&bots=7&pilots=regular&set=quality:${level}`)
  await page.evaluate(async () => { await window.match }).catch(error => { throw new Error([error.message.split('\n')[0], ...problems].join('\n')) })
  return page
}
function report(problems) {
  for (const problem of problems) if (!/powerPreference|WebGPU is not available/.test(problem)) { console.log('! ' + problem.slice(0, 400)); process.exitCode = 1 }
}

async function watch(webgl) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: flags(webgl) }), problems = new Set()
  try {
    const pages = await Promise.all(Array.from({ length: Number(options.players) }, () => open(browser, webgl, 'auto', problems)))
    const seen = await Promise.all(pages.map(page => page.frames()[1].evaluate(seconds => new Promise(done => {
      const { engine } = window, { stats } = engine, start = performance.now(), changes = [], paces = [], card = []
      let last = '', before = start, calm = 0, pictures = 0
      const look = now => {
        const level = `${stats.quality} ${engine.scale.toFixed(2)}`, at = (now - start) / 1000
        if (level !== last) changes.push({ at, level, calm: engine.calm, gpu: stats.gpu })
        last = level
        paces.push(now - before); before = now; pictures++
        if (engine.calm) calm++
        if (stats.gpu) card.push(stats.gpu)
        if (at < seconds) return requestAnimationFrame(look)
        const middle = (list, part) => list.toSorted((a, b) => a - b)[Math.floor(list.length * part)] ?? 0
        done({ changes, calm: calm / pictures, pace: middle(paces, 0.5), slow: middle(paces, 0.99), card: middle(card, 0.5) })
      }
      requestAnimationFrame(look)
    }), Number(options.watch))))
    for (const [i, { changes, calm, pace, slow, card }] of seen.entries()) {
      console.log(`${webgl ? 'webgl' : 'webgpu'} ${options.size} player ${i + 1} of ${options.players}: card ${card.toFixed(1)} ms, a picture every ${pace.toFixed(1)} ms, 1 % slower than ${slow.toFixed(1)} ms, calm ${(calm * 100).toFixed(0)} % of the time`)
      for (const { at, level, calm, gpu } of changes) console.log(`  ${at.toFixed(1).padStart(5)} s  ${level}${at > 0.2 ? calm ? '  while calm' : '  IN A FIGHT' : ''}  card ${gpu?.toFixed(1) ?? '-'} ms`)
    }
  } finally { await browser.close() }
  report(problems)
}

async function worst(webgl) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: flags(webgl) }), problems = new Set()
  try {
    const page = await open(browser, webgl, levels[0], problems)
    await browser.startTracing(page, { categories: ['gpu.dawn', 'blink.user_timing', '__metadata'] })
    const { slow, count, middle, late } = await page.frames()[1].evaluate(seconds => new Promise(done => {
      performance.mark('worst')
      const { engine } = window, { memory } = engine.renderer.info, start = performance.now(), list = []
      const kinds = ['programs', 'geometries', 'textures'], have = () => kinds.map(kind => memory[kind] ?? 0)
      let before = 0, had = have()
      window.onpicture = (now, page) => {
        if (now === before) return
        const has = have(), fresh = kinds.map((kind, i) => has[i] > had[i] ? `${has[i] - had[i]} ${kind}` : '').filter(Boolean)
        had = has
        if (before) list.push({ at: (now - start) / 1000, pace: now - before, page, fresh: fresh.join(', '), calls: engine.stats.drawCalls })
        before = now
        if (now - start < seconds * 1000) return
        window.onpicture = null
        const sorted = list.map(({ pace }) => pace).sort((a, b) => a - b)
        const slow = new Set([...list.toSorted((a, b) => b.pace - a.pace).slice(0, 8), ...list.toSorted((a, b) => b.page - a.page).slice(0, 8), ...list.filter(one => one.fresh).slice(0, 12)])
        done({ slow: list.filter(one => slow.has(one)), count: list.length, middle: sorted[list.length >> 1], late: sorted.filter(pace => pace > sorted[list.length >> 1] * 1.5).length })
      }
    }), Number(options.worst))
    // The browser draws the HTML of the game with shaders of its own. It builds one at the first look of its kind, and every picture waits for it.
    const { traceEvents } = JSON.parse(String(await browser.stopTracing())), zero = traceEvents.find(({ name, cat }) => name === 'worst' && /user_timing/.test(cat))?.ts ?? 0
    const built = traceEvents.filter(({ name, dur }) => /CreatePipeline/.test(name) && dur > 5000).map(({ ts, dur, args }) => ({ from: (ts - zero) / 1e6, to: (ts + dur - zero) / 1e6, what: args.label ?? '' }))
    console.log(`${webgl ? 'webgl' : 'webgpu'} ${options.size} ${levels[0]}: ${count} pictures, one every ${middle.toFixed(1)} ms, ${late} came late`)
    for (const { at, pace, page, fresh, calls } of slow) {
      console.log(`  ${at.toFixed(1).padStart(5)} s  after ${pace.toFixed(1).padStart(5)} ms, page ${page.toFixed(1).padStart(5)} ms, ${String(calls).padStart(4)} calls${fresh ? '  new: ' + fresh : ''}`)
      for (const { from, to, what } of pace > middle * 1.5 ? built : []) if (to > at - pace / 1000 && from < at) console.log(`           the browser built in ${((to - from) * 1000).toFixed(0)} ms: ${what}`)
    }
  } finally { await browser.close() }
  report(problems)
}

async function measure(webgl) {
  const browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: [...flags(webgl), '--disable-frame-rate-limit', '--disable-gpu-vsync'],
  })
  const problems = new Set()
  try {
    const page = await open(browser, webgl, levels[0], problems), frame = page.frames()[1]
    if (options.crowd) await frame.evaluate(() => {
      const { engine } = window, render = engine.render
      // The game places the runners right before each picture, so they stand here only while it is drawn.
      engine.render = function (view, dt) {
        const crowd = engine.scene.children.filter(child => child.userData.runner)
        for (const [i, root] of crowd.entries()) {
          const side = (i % 4 - 1.5) * 1.1, far = i < 4 ? 3.2 : 5.5, sin = Math.sin(view.yaw), cos = Math.cos(view.yaw)
          root.visible = true
          root.position.set(view.x - sin * far + cos * side, view.y - 1.62, view.z - cos * far - sin * side)
        }
        window.crowd = crowd.length
        return render.call(this, view, dt)
      }
    })
    await page.waitForTimeout(2500)
    for (const [width, height] of sizes) {
      const rows = {}
      await page.setViewportSize({ width, height })
      for (const level of levels) {
        rows[level] = await frame.evaluate(async ({ level, seconds }) => {
          const { engine } = window, wait = s => new Promise(done => setTimeout(done, s * 1000))
          await engine.setQuality(level)
          engine.profile = false
          await wait(seconds / 2)
          const { gpu, cpu, drawCalls, triangles } = engine.stats
          // A mean over the fight, since each pass changes with the view.
          const sums = {}
          let rounds = 0
          engine.stats.parts = {}
          engine.profile = true
          await wait(0.5)
          for (const until = performance.now() + seconds * 1000; performance.now() < until; rounds++) {
            await wait(0.05)
            for (const [name, ms] of Object.entries(engine.stats.parts)) sums[name] = (sums[name] ?? 0) + ms
          }
          engine.profile = false
          return { gpu, cpu, drawCalls, triangles, parts: Object.fromEntries(Object.entries(sums).map(([name, sum]) => [name, sum / rounds])) }
        }, { level, seconds: Number(options.seconds) })
      }
      await page.screenshot({ path: `.audit/fight-${webgl ? 'webgl' : 'webgpu'}${options.crowd ? '-crowd' : ''}.png` })
      const names = [...new Set(levels.flatMap(level => Object.keys(rows[level].parts)))]
      const line = (label, cells) => console.log(label.padEnd(24) + cells.map(cell => String(cell).padStart(10)).join(''))
      line(`${webgl ? 'webgl' : 'webgpu'} ${width}x${height}, ms`, levels)
      for (const name of names) line(name, levels.map(level => rows[level].parts[name]?.toFixed(2) ?? '-'))
      line('all parts', levels.map(level => Object.values(rows[level].parts).reduce((sum, ms) => sum + ms, 0).toFixed(2)))
      line('first to last pass', levels.map(level => rows[level].gpu?.toFixed(2) ?? '-'))
      line('page, per picture', levels.map(level => rows[level].cpu.toFixed(2)))
      line('draw calls', levels.map(level => rows[level].drawCalls))
      line('triangles', levels.map(level => rows[level].triangles))
    }
    if (options.crowd) console.log(`${await frame.evaluate(() => window.crowd)} runners in front of the camera`)
  } finally { await browser.close() }
  report(problems)
}
try { for (const webgl of [false, true]) if (options.webgpu === options.webgl || options.webgl === webgl) await (options.watch ? watch : options.worst ? worst : measure)(webgl) } finally { server.close() }
