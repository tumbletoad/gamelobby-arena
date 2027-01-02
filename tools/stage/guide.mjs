// Takes the pictures of the guide that the lobby shows: every tool from the models of the game, on a transparent background.
// node tools/stage/guide.mjs [name ...]            writes art/guide-<name>.webp
// node tools/stage/guide.mjs --out <folder> ...    writes there instead
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../..', import.meta.url))
const args = process.argv.slice(2), inside = args[0] === '--inside'
if (!inside) process.exit(spawnSync(process.execPath, [join(root, 'tools/heavy.mjs'), '--light', '5', '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...args], { stdio: 'inherit', windowsHide: true }).status ?? 1)
const { values, positionals } = parseArgs({ args: args.slice(1), allowPositionals: true, options: { out: { type: 'string' } } })

/** Every tool points the same way, so the list reads as one set. */
const side = { azimuth: 64, elevation: 12, roll: -34 }
const portraits = {
  riveter: { glb: 'tools/riveter.glb', ...side },
  breaker: { glb: 'tools/breaker.glb', ...side },
  arc: { glb: 'tools/arc.glb', ...side },
  piledriver: { glb: 'tools/piledriver.glb', ...side },
  plumbline: { glb: 'tools/plumbline.glb', ...side },
  charge: { glb: 'tools/pickups.glb', node: 'charge', azimuth: 35, elevation: 18 },
  ram: { glb: 'runner/arms.glb', ram: '#ff5a36', azimuth: 262, elevation: 8, roll: 206, light: 1.5 },
}
const names = positionals.length ? positionals : Object.keys(portraits), folder = values.out ? resolve(values.out) : join(root, 'art')
mkdirSync(folder, { recursive: true })

const { build } = await import('esbuild'), { chromium } = await import('playwright-core'), { default: sharp } = await import('sharp'), { startStage } = await import('./server.mjs')
const size = 512, drawn = 4 * size, script = join(folder, `.guide-${process.pid}.js`)
let server, browser, failed = false
try {
  await build({ entryPoints: [join(root, 'tools/stage/guide.ts')], outfile: script, bundle: true, format: 'iife', target: 'es2022', logLevel: 'error', define: { 'import.meta.url': '"https://stage.invalid/"' } })
  server = await startStage({ files: { guide: script } })
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio', '--hide-scrollbars'] })
  for (const name of names) {
    if (!portraits[name]) throw new Error(`No picture "${name}". There are: ${Object.keys(portraits).join(', ')}`)
    const page = await browser.newPage({ viewport: { width: 800, height: 800 } })
    page.on('pageerror', error => { failed = true; console.log(`${name}: ${error.stack ?? error}`) })
    page.on('console', message => { if (message.type() === 'error') console.log(`${name}: ${message.text().slice(0, 600)}`) })
    await page.goto(server.url)
    await page.addScriptTag({ url: '/file/guide' })
    const [picture, outline] = (await page.evaluate(([portrait, size]) => window.guide.shoot(portrait, size), [portraits[name], drawn])).map(url => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
    await page.close()
    // The sky behind the tool has coloured its last pixels, so the outline moves in by about one of them.
    const alpha = await sharp(await sharp(outline).blur(1.5).toBuffer()).linear(4, -2.6 * 255).extractChannel(0).raw().toBuffer()
    const colors = await sharp(picture).removeAlpha().raw().toBuffer(), pixels = Buffer.alloc(4 * drawn * drawn)
    for (let i = 0; i < drawn * drawn; i++) { colors.copy(pixels, 4 * i, 3 * i, 3 * i + 3); pixels[4 * i + 3] = alpha[i] }
    const done = await sharp(pixels, { raw: { width: drawn, height: drawn, channels: 4 } }).resize(size, size, { kernel: 'lanczos3' }).webp({ quality: 88, alphaQuality: 95, effort: 6 }).toFile(join(folder, `guide-${name}.webp`))
    console.log(`guide-${name}.webp ${Math.round(done.size / 1000)} kB`)
  }
} catch (error) { failed = true; console.log(String(error.stack ?? error).slice(0, 1500)) } finally {
  // Each on its own, so one that fails does not keep the others open. The bundle first, as it lies beside the pictures.
  for (const release of [() => rmSync(script, { force: true }), () => server?.close(), () => browser?.close()]) {
    try { await release() } catch (error) { failed = true; console.log(String(error.stack ?? error).slice(0, 1500)) }
  }
}
process.exit(failed ? 1 : 0)
