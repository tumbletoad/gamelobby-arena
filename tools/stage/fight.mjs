// What a picture costs in a fight between bots in the real game, for every pass and every quality level.
// node tools/stage/fight.mjs [--webgpu | --webgl] [--map sluice] [--size 1920x1080] [--levels low,medium,high,ultra] [--seconds 4] [--entry view.ts] [--quiet]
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
  },
})
if (!inside) {
  const heavy = fileURLToPath(new URL('../heavy.mjs', import.meta.url))
  process.exit(spawnSync(process.execPath, [heavy, options.quiet ? '--quiet' : '--light', '3', '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...input], { stdio: 'inherit', windowsHide: true }).status ?? 1)
}

const { chromium } = await import('playwright-core')
const { startMatch } = await import('../match/server.mjs')
const [width, height] = options.size.split('x').map(Number), levels = options.levels.split(',')
const server = await startMatch({ map: options.map, entry: options.entry })

async function measure(webgl) {
  const browser = await chromium.launch({
    channel: 'chrome', headless: true,
    args: ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-frame-rate-limit', '--disable-gpu-vsync', ...webgl ? ['--disable-features=WebGPU'] : []],
  })
  const problems = new Set()
  try {
    const page = await browser.newPage({ viewport: { width, height } })
    page.setDefaultTimeout(90_000)
    page.on('console', message => { if (['error', 'warning'].includes(message.type())) problems.add(message.text()) })
    page.on('pageerror', error => problems.add(String(error)))
    await page.addInitScript(webgl => {
      if (webgl) delete Navigator.prototype.gpu
      window.arenaTools = { engine(engine) { window.engine = engine } }
    }, webgl)
    // One seat that a bot plays, so the picture moves as in a real match.
    await page.goto(`${server.url}?map=${options.map}&bots=7&pilots=regular&set=quality:${levels[0]}`)
    await page.evaluate(async () => { await window.match })
    const frame = page.frames()[1], rows = {}
    await page.waitForTimeout(4000)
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
    await page.screenshot({ path: `.audit/fight-${webgl ? 'webgl' : 'webgpu'}.png` })
    const names = [...new Set(levels.flatMap(level => Object.keys(rows[level].parts)))]
    const line = (label, cells) => console.log(label.padEnd(24) + cells.map(cell => String(cell).padStart(10)).join(''))
    line(`${webgl ? 'webgl' : 'webgpu'} ${options.size}, ms`, levels)
    for (const name of names) line(name, levels.map(level => rows[level].parts[name]?.toFixed(2) ?? '-'))
    line('all parts', levels.map(level => Object.values(rows[level].parts).reduce((sum, ms) => sum + ms, 0).toFixed(2)))
    line('first to last pass', levels.map(level => rows[level].gpu?.toFixed(2) ?? '-'))
    line('page, per picture', levels.map(level => rows[level].cpu.toFixed(2)))
    line('draw calls', levels.map(level => rows[level].drawCalls))
    line('triangles', levels.map(level => rows[level].triangles))
  } finally { await browser.close() }
  for (const problem of problems) if (!/powerPreference|WebGPU is not available/.test(problem)) { console.log('! ' + problem.slice(0, 400)); process.exitCode = 1 }
}
try { for (const webgl of [false, true]) if (options.webgpu === options.webgl || options.webgl === webgl) await measure(webgl) } finally { server.close() }
