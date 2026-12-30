// Film strips of the own hands: what a player sees while a tool is drawn, fired, used up, put away and carried through every movement.
// node tools/forge/tools/strips.mjs <folder> [--tool riveter ...] [--act fire ...] [--whole]
// Everything runs in the rules of the game on a real map. Without --whole the pictures show the lower right part, where the tool is.
// --from <folder> takes the files that lie there instead of ours: an older map while somebody works on it, or older hands to compare with.
// It is laid out like the repository, for example by `git archive HEAD maps/sluice src/client/firstperson | tar -x -C <folder>`.
// The number is milliseconds since the first picture, the green dot is the crosshair.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../../..', import.meta.url)), args = process.argv.slice(2), inside = args[0] === '--inside'
const { values, positionals } = parseArgs({
  args: inside ? args.slice(1) : args, allowPositionals: true,
  options: { tool: { type: 'string', multiple: true }, act: { type: 'string', multiple: true }, whole: { type: 'boolean', default: false }, from: { type: 'string' } },
})
if (!positionals.length) { console.error('node tools/forge/tools/strips.mjs <folder> [--tool riveter ...] [--act fire ...] [--whole] [--from folder]'); process.exit(2) }

/** Seconds after the start at which the action begins. Before that the tool comes up and settles. */
const T = 1, look = [4.6, 1.7, -17], hall = [-3.4, 0.02, -9.4], COUNT = 24
/** Sixtieths between two pictures, so that they cover the pause after a shot. */
const pause = { riveter: 1, breaker: 3, arc: 1, piledriver: 3, plumbline: 5 }
const once = press => [{ from: T, press: [press] }, { from: T + 1 / 60, press: [] }]
const hold = (press, seconds) => [{ from: T, press: [press] }, { from: T + seconds, press: [] }]
/** What happens, when the first picture is taken and how many sixtieths lie between two. */
const acts = {
  draw: tool => ({ start: tool === 'riveter' ? 'breaker' : 'riveter', does: [{ from: T, tool }] }),
  fire: tool => ({ does: ['riveter', 'arc'].includes(tool) ? hold('fire', 1) : once('fire') }),
  pause: tool => ({ does: ['riveter', 'arc'].includes(tool) ? hold('fire', 0.3) : once('fire'), from: ['riveter', 'arc'].includes(tool) ? T + 0.25 : T, every: pause[tool] }),
  second: tool => ({
    riveter: { does: once('alt'), every: 2 }, breaker: { does: once('alt'), every: 3 }, arc: { does: hold('alt', 0.25) }, plumbline: { does: hold('alt', 0.2) },
    piledriver: { does: [...once('fire'), { from: T + 0.25, press: ['alt'] }, { from: T + 0.27, press: [] }], from: T + 0.2 },
  })[tool],
  last: tool => tool === 'riveter' ? null : { ammo: tool === 'arc' ? 3 : 1, does: hold('fire', 0.2), every: Math.max(2, pause[tool]) },
  away: tool => ({ does: [{ from: T, tool: tool === 'riveter' ? 'breaker' : 'riveter' }] }),
  ram: () => ({ does: once('ram') }),
  throw: () => ({ does: once('charge') }),
  run: () => ({ at: [12, 0.02, -6], look: [-24, 1.7, -6], does: [{ from: 0, forward: 1 }], every: 2 }),
  jump: () => ({ does: once('jump'), every: 2 }),
  land: () => ({ at: [-3, 8.5, -6], does: [], from: 0.85 }),
  slide: () => ({ at: [12, 0.02, -6], look: [-24, 1.7, -6], does: [{ from: 0, forward: 1 }, { from: T, press: ['slide'] }], every: 2 }),
  turn: () => ({ does: [{ from: T, turn: [-720, 0] }, { from: T + 0.25, turn: [0, 0] }] }),
}
const tools = values.tool ?? Object.keys(pause), wanted = values.act ?? Object.keys(acts), out = resolve(positionals[0])
mkdirSync(out, { recursive: true })
const place = values.from ? resolve(values.from) : root, files = { covers: join(out, '.covers.js'), sluice: join(out, '.sluice.js') }
if (!inside) {
  // The code is taken as it is now, also when the pictures have to wait for their turn.
  const { build } = await import('esbuild'), options = { bundle: true, format: 'iife', target: 'es2022', logLevel: 'error', define: { 'import.meta.url': '"https://stage.invalid/"' } }
  // Files that lie in that folder take the place of ours, all others are those of today.
  const overlay = { name: 'overlay', setup(b) { b.onResolve({ filter: /^\./ }, ({ path, resolveDir }) => {
    const full = resolve(resolveDir, path), way = relative(full.startsWith(place + sep) ? place : root, full), older = join(place, way)
    return { path: existsSync(older) ? older : join(root, way) }
  }) } }
  const plugins = values.from ? [overlay] : []
  await Promise.all([build({ ...options, plugins, entryPoints: [join(root, 'tools/stage/covers.ts')], outfile: files.covers }), build({ ...options, plugins, entryPoints: [join(place, 'maps/sluice/index.ts')], outfile: files.sluice })])
  const { status } = spawnSync(process.execPath, [join(root, 'tools/heavy.mjs'), '--light', '5', '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...args], { stdio: 'inherit', windowsHide: true })
  for (const file of Object.values(files)) rmSync(file, { force: true })
  process.exit(status ?? 1)
}
const { chromium } = await import('playwright-core')
const { startStage } = await import('../../stage/server.mjs')
const server = await startStage({ files }), browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--mute-audio', '--hide-scrollbars'] })
let failed = false
async function take(tool) {
  const list = wanted.map(name => [name, acts[name](tool)]).filter(([, act]) => act).map(([name, act]) => ({
    name, from: act.from ?? T, every: act.every ?? 1, count: COUNT,
    cover: { map: 'sluice', state: { balance: -850000, pump0: 1, pump1: 1, pump2: -1 }, lead: 0.1, bare: true, own: { at: act.at ?? hall, tool: act.start ?? tool, team: 0, ammo: act.ammo, does: [{ from: 0, aim: act.look ?? look }, ...act.does] } },
  }))
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } }), told = new Set()
  page.on('console', m => { const text = m.text(); if (!/powerPreference|Multiple instances/.test(text) && !told.has(text)) { told.add(text); console.log(tool, text.slice(0, 300)) } })
  page.on('pageerror', e => { failed = true; console.log(tool, String(e.stack ?? e).slice(0, 900)) })
  if (values.from) await page.route(/\/maps\//, route => { const path = join(place, new URL(route.request().url()).pathname); return existsSync(path) ? route.fulfill({ path }) : route.continue() })
  await page.goto(server.url)
  await page.addScriptTag({ url: '/file/covers' })
  const sheets = await page.evaluate(([list, size]) => window.covers.film(list, size), [list, values.whole ? {} : { columns: 4, tile: 480, part: [0.42, 0.44, 0.58, 0.56] }])
  for (const [name, url] of Object.entries(sheets)) writeFileSync(join(out, `${tool}_${name}.jpg`), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
  await page.close()
}
try {
  const queue = [...tools]
  await Promise.all([0, 1, 2].map(async () => { for (let tool; (tool = queue.shift());) await take(tool) }))
} catch (error) { failed = true; console.log(String(error.stack ?? error).slice(0, 1500)) } finally {
  await browser.close()
  server.close()
}
process.exit(failed ? 1 : 0)
