// Pictures of the first-person tools and the things in the arena, as the game draws them.
// node tools/forge/tools/show.mjs <shots.json> <folder> [--size 1600x900] [--scene greybox|corner|place|yard] [--light coast|desert|studio] [--webgl]
// The file holds a list of shots, see `Shot` in show.ts, each with a `name`. Several pictures of one shot become <name>_0.jpg, <name>_1.jpg ...
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const args = process.argv.slice(2), inside = args[0] === '--inside'
const { values, positionals } = parseArgs({
  args: inside ? args.slice(1) : args, allowPositionals: true,
  options: { size: { type: 'string', default: '1600x900' }, scene: { type: 'string', default: 'greybox' }, light: { type: 'string' }, webgl: { type: 'boolean', default: false } },
})
if (positionals.length < 2) { console.error('node tools/forge/tools/show.mjs <shots.json> <folder> [--size WxH] [--scene name] [--light name] [--webgl]'); process.exit(2) }
if (!inside) process.exit(spawnSync(process.execPath, [join(root, 'tools/heavy.mjs'), '--light', '4', '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...args], { stdio: 'inherit', windowsHide: true }).status ?? 1)

const { build } = await import('esbuild')
const { chromium } = await import('playwright-core')
const { startStage } = await import('../../stage/server.mjs')
const shots = JSON.parse(readFileSync(positionals[0], 'utf8')), out = resolve(positionals[1]), [width, height] = values.size.split('x').map(Number)
mkdirSync(out, { recursive: true })
const script = join(out, `.show-${process.pid}.js`)
await build({ entryPoints: [join(root, 'tools/forge/tools/show.ts')], bundle: true, outfile: script, format: 'iife', target: 'es2022', sourcemap: 'inline', logLevel: 'error', define: { 'import.meta.url': '"https://stage.invalid/"' } })
const server = await startStage({ files: { show: script } })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--mute-audio', '--hide-scrollbars'] })
let failed = false
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 }), told = new Set()
  const tell = text => { if (!told.has(text) && !text.includes('powerPreference')) { told.add(text); console.log(text.slice(0, 900)) } }
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) tell(`${m.type()}: ${m.text()}`) })
  page.on('pageerror', e => { failed = true; tell(`error: ${e.stack ?? e}`) })
  await page.goto(server.url)
  await page.addScriptTag({ url: '/file/show' })
  const opened = await page.evaluate(request => window.show.open(request), { width, height, scene: values.scene, light: values.light, webgl: values.webgl, items: shots.some(s => s.things || s.runners) })
  console.log(opened.backend, Object.keys(opened.cameras).join(', '))
  for (const { name, png, ...shot } of shots) {
    const pictures = await page.evaluate(([shot, type]) => window.show.shoot(shot, type), [shot, png ? 'image/png' : 'image/jpeg'])
    pictures.forEach((url, i) => writeFileSync(join(out, name + (pictures.length > 1 ? '_' + i : '') + (png ? '.png' : '.jpg')), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')))
  }
} catch (error) { failed = true; console.log(String(error.stack ?? error).slice(0, 1500)) } finally {
  await browser.close()
  server.close()
  rmSync(script, { force: true })
}
process.exit(failed ? 1 : 0)
