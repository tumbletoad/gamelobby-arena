// Plays a scripted match in a headless browser and keeps pictures of it.
// node tools/match/run.mjs <script.mjs> [--out .audit/match] [--map sluice] [--size 1920x1080] [--browser chrome|firefox|webkit] [--webgl] [--light] [--query "bots=6&delay=30"]
// Firefox and WebKit are the builds of Playwright, looked up in PLAYWRIGHT_BROWSERS_PATH. They have no film.
// --light takes a light place of tools/heavy.mjs, for a look. --quiet has the machine for itself, for timing.
// The script exports `default async ({ page, seat, shot, film, wait, info })`.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const input = process.argv.slice(2), inside = input[0] === '--inside'
const { values: options, positionals: [script] } = parseArgs({
  args: inside ? input.slice(1) : input, allowPositionals: true,
  options: {
    out: { type: 'string', default: '.audit/match' }, map: { type: 'string', default: 'sluice' }, size: { type: 'string', default: '1920x1080' }, browser: { type: 'string', default: 'chrome' },
    webgl: { type: 'boolean', default: false }, built: { type: 'boolean', default: false }, query: { type: 'string', default: 'bots=6' }, minutes: { type: 'string', default: '5' }, entry: { type: 'string' }, authority: { type: 'string' }, light: { type: 'boolean', default: false }, quiet: { type: 'boolean', default: false },
  },
})
if (!script) { console.error('node tools/match/run.mjs <script.mjs> [options]'); process.exit(2) }
if (!inside) {
  const heavy = fileURLToPath(new URL('../heavy.mjs', import.meta.url))
  process.exit(spawnSync(process.execPath, [heavy, ...options.quiet ? ['--quiet'] : options.light ? ['--light'] : [], options.minutes, '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...input], { stdio: 'inherit', windowsHide: true }).status ?? 1)
}

const playwright = await import('playwright-core')
const { startMatch } = await import('./server.mjs')
const { default: run } = await import(pathToFileURL(resolve(script)).href)
const [width, height] = options.size.split('x').map(Number)
mkdirSync(options.out, { recursive: true })
const server = await startMatch({ map: options.map, built: options.built, entry: options.entry, authority: options.authority })
const browser = options.browser !== 'chrome' ? await playwright[options.browser].launch() : await playwright.chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--mute-audio', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...options.webgl ? ['--disable-features=WebGPU'] : []],
})
const problems = []
try {
  const page = await browser.newPage({ viewport: { width, height } })
  if (options.webgl) await page.addInitScript(() => { delete Navigator.prototype.gpu })
  page.on('console', message => { if (message.type() !== 'log' || message.text().startsWith('!')) problems.push(`${message.type()}: ${message.text()}`) })
  page.on('pageerror', error => problems.push('error: ' + (error.stack ?? error)))
  page.setDefaultTimeout(90_000)
  await page.goto(`${server.url}?map=${options.map}&${options.query}`)
  const loaded = await page.evaluate(async () => (await window.match).loaded)
  console.log(`Loaded in ${(loaded / 1000).toFixed(1)} s`)
  if (/\bpilots=/.test(options.query) && !/\bbody=bot\b/.test(options.query)) console.log('Pilots play worse than bots, because their hand arrives late. Take no numbers from this match.')
  const wait = ms => page.waitForTimeout(ms)
  const seat = (index = 0) => ({
    key: (code, down) => page.evaluate(async ([i, code, down]) => (await window.match).seats[i].key(code, down), [index, code, down]),
    tap: (code, ms) => page.evaluate(async ([i, code, ms]) => (await window.match).seats[i].tap(code, ms), [index, code, ms]),
    turn: (left, up, ms) => page.evaluate(async ([i, left, up, ms]) => (await window.match).seats[i].turn(left, up, ms), [index, left, up, ms]),
    frame: () => page.frames()[index + 1],
  })
  const shot = async name => { const path = join(options.out, name + '.png'); await page.screenshot({ path }); console.log(path); return path }
  /** Real time pictures in one strip or clip. */
  const film = async (name, seconds, fps = 30) => {
    const out = join(options.out, name + '.mp4')
    const encoder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', out], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true })
    const session = await page.context().newCDPSession(page)
    let last = null, frames = 0
    session.on('Page.screencastFrame', ({ data, sessionId }) => { last = Buffer.from(data, 'base64'); frames++; void session.send('Page.screencastFrameAck', { sessionId }) })
    await session.send('Page.startScreencast', { format: 'jpeg', quality: 92 })
    const start = performance.now()
    for (let i = 0; i < seconds * fps;) {
      const due = Math.min(seconds * fps, Math.floor((performance.now() - start) / 1000 * fps))
      for (; i < due; i++) if (last) encoder.stdin.write(last)
      await wait(4)
    }
    await session.send('Page.stopScreencast')
    encoder.stdin.end()
    await new Promise(done => encoder.on('exit', done))
    console.log(out, (frames / seconds).toFixed(0) + ' pictures/s')
    return out
  }
  const info = () => page.evaluate(async () => { const m = await window.match; return { late: m.late, result: m.result, problems: m.problems, seats: m.seats.map(s => ({ sent: s.sent, received: s.received })) } })
  await run({ page, seat, shot, film, wait, info })
  console.log(JSON.stringify(await info()))
} catch (error) {
  problems.push('error: ' + error.stack)
} finally {
  await browser.close()
  server.close()
}
for (const problem of new Set(problems)) console.log(problem.slice(0, 1200))
process.exit(problems.some(text => text.startsWith('error')) ? 1 : 0)
