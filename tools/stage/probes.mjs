// Collects the indirect light of a map in the running game and writes it to a file, so no player has to wait for it.
// node tools/stage/probes.mjs <map> [--out maps/<map>/assets/light.probes] [--entry view.ts]
// The map asks for it with `engine.light.gather(area, bounces, await file('light.probes').catch(() => null))`. Run this again when its walls, colours or light change.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const input = process.argv.slice(2), inside = input[0] === '--inside'
const { values: { out, entry }, positionals: [map] } = parseArgs({ args: inside ? input.slice(1) : input, allowPositionals: true, options: { out: { type: 'string' }, entry: { type: 'string' } } })
if (!map) { console.error('node tools/stage/probes.mjs <map> [--out file] [--entry view.ts]'); process.exit(2) }
if (!inside) {
  const heavy = fileURLToPath(new URL('../heavy.mjs', import.meta.url))
  process.exit(spawnSync(process.execPath, [heavy, '--light', '4', '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...input], { stdio: 'inherit', windowsHide: true }).status ?? 1)
}

const { chromium } = await import('playwright-core')
const { startMatch } = await import('../match/server.mjs')
const server = await startMatch({ map, entry })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--mute-audio'] })
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
  page.setDefaultTimeout(180_000)
  await page.addInitScript(() => {
    window.arenaTools = { probes(file) { window.probes = btoa(Array.from(new Uint8Array(file), byte => String.fromCharCode(byte)).join('')) } }
  })
  await page.goto(`${server.url}?map=${map}&bots=0&auto=false&set=quality:high`)
  await page.evaluate(async () => { await window.match })
  const probes = await page.frames()[1].evaluate(() => window.probes)
  if (!probes) throw new Error(`${map} does not call engine.light.gather, so there is nothing to write`)
  const file = Buffer.from(probes, 'base64'), path = out ?? `maps/${map}/assets/light.probes`
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, file)
  console.log(`${path}: ${[8, 12, 16].map(at => file.readUInt32LE(at)).join(' x ')} probes, ${(file.length / 1000).toFixed(0)} kB`)
} finally {
  await browser.close()
  server.close()
}
