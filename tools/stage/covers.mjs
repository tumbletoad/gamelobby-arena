// Takes the covers that the lobby shows, in the engine of the game. The recipes stand in covers.json.
// node tools/stage/covers.mjs [name ...]                                    writes art/arena.webp and maps/<id>/lobby.webp
// node tools/stage/covers.mjs --try <recipes.json> <folder> [name ...]      small pictures of other recipes and nothing else
// node tools/stage/covers.mjs --sheet <sheet.jpg> <picture ...>             every picture in the cuts of the lobby, on a light and a dark card
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../..', import.meta.url))
const args = process.argv.slice(2), inside = args[0] === '--inside'
const { values, positionals } = parseArgs({
  args: inside ? args.slice(1) : args, allowPositionals: true,
  options: { try: { type: 'boolean', default: false }, sheet: { type: 'boolean', default: false }, size: { type: 'string' }, ratio: { type: 'string' } },
})
if (values.try && positionals.length < 2) { console.error('node tools/stage/covers.mjs --try <recipes.json> <folder> [name ...]'); process.exit(2) }
if (values.sheet) { await sheet(positionals[0], positionals.slice(1)); process.exit(0) }
if (!inside) process.exit(spawnSync(process.execPath, [join(root, 'tools/heavy.mjs'), '--light', '9', '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...args], { stdio: 'inherit', windowsHide: true }).status ?? 1)

const { build } = await import('esbuild')
const { chromium } = await import('playwright-core')
const { default: sharp } = await import('sharp')
const { startStage } = await import('./server.mjs')

const [file, folder, ...names] = values.try ? positionals : [join(root, 'tools/stage/covers.json'), '', ...positionals]
const recipes = JSON.parse(readFileSync(file, 'utf8')), wanted = Object.keys(recipes).filter(name => !names.length || names.includes(name))
const sizeOf = recipe => (values.size ?? (values.try ? '960x540' : recipe.size ?? '1600x900')).split('x').map(Number)
// Every pixel of a cover is made of four. For a larger one a bit more than two are enough, and the card holds half as much.
const ratioOf = width => Number(values.ratio ?? (values.try ? 1 : width > 1600 ? 1.5 : 2))
const work = values.try ? resolve(folder) : join(root, '.audit/covers')
mkdirSync(work, { recursive: true })

const options = { bundle: true, format: 'iife', target: 'es2022', sourcemap: 'inline', logLevel: 'error', define: { 'import.meta.url': '"https://stage.invalid/"' } }
const files = { covers: join(work, `.covers-${process.pid}.js`) }
await build({ ...options, entryPoints: [join(root, 'tools/stage/covers.ts')], outfile: files.covers })
for (const map of new Set(wanted.map(name => recipes[name].map))) {
  files[map] = join(work, `.${map}-${process.pid}.js`)
  await build({ ...options, entryPoints: [join(root, `maps/${map}/index.ts`)], outfile: files[map] })
}
const server = await startStage({ files })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio', '--hide-scrollbars'] })
let failed = false
async function take(name) {
  const started = Date.now(), { out, crop: [left, top, part] = [0, 0, 1], size, ...recipe } = recipes[name], [width, height] = sizeOf({ size }), ratio = ratioOf(width), limit = width > 1600 ? 500_000 : 300_000, page = await browser.newPage({ viewport: { width, height } }), told = new Set()
  const tell = text => { if (!told.has(text) && !/powerPreference|Multiple instances/.test(text)) { told.add(text); console.log(`${name}: ${text.slice(0, 900)}`) } }
  page.on('console', m => { if (['error', 'warning'].includes(m.type()) || values.try) tell(m.text()) })
  page.on('pageerror', e => { failed = true; tell(String(e.stack ?? e)) })
  await page.goto(server.url)
  await page.addScriptTag({ url: '/file/covers' })
  const pictures = await page.evaluate(([recipe, size]) => window.covers.shoot(recipe, size), [recipe, { width, height, ratio }])
  await page.close()
  for (const [i, url] of pictures.entries()) {
    const [w, h] = [width * ratio, height * ratio], kept = { left: Math.round(left * w), top: Math.round(top * h), width: Math.round(part * w), height: Math.round(part * h) }
    const picture = sharp(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')).removeAlpha().extract(kept).resize(width, height, { kernel: 'lanczos3' })
    if (values.try) { await picture.jpeg({ quality: 92 }).toFile(join(work, name + (pictures.length > 1 ? '_' + i : '') + '.jpg')); continue }
    const pixels = await picture.png().toBuffer()
    let quality = 94, bytes
    do bytes = await sharp(pixels).webp({ quality: quality -= 2, effort: 6, smartSubsample: true }).toBuffer(); while (bytes.length > limit && quality > 40)
    mkdirSync(dirname(join(root, out)), { recursive: true })
    writeFileSync(join(root, out), bytes)
    console.log(`${out} ${Math.round(bytes.length / 1000)} kB, quality ${quality}`)
  }
  console.log(`${name} ${((Date.now() - started) / 1000).toFixed(1)} s`)
}
try {
  const queue = [...wanted]
  /** Small tries share the card. A cover has it for itself. */
  await Promise.all(Array.from({ length: values.try ? 3 : 1 }, async () => { for (let name; (name = queue.shift());) await take(name) }))
} catch (error) { failed = true; console.log(String(error.stack ?? error).slice(0, 1500)) } finally {
  await browser.close()
  server.close()
  for (const path of Object.values(files)) if (existsSync(path)) rmSync(path)
}
if (!failed && !values.try) await sheet(join(work, 'sheet.jpg'), Object.values(recipes).map(({ out }) => join(root, out)).filter(existsSync))
process.exit(failed ? 1 : 0)

/** The lobby shows the middle of a picture in boxes between 283x320 and 300x119, which is twice as large here, and cuts off the rest. The smallest box of a map is 64x44. */
async function sheet(out, pictures) {
  const { default: sharp } = await import('sharp')
  const cuts = [[600, 238], [283, 320], [339, 208], [144, 88], [64, 44]], gap = 24, tall = Math.max(...cuts.map(([, h]) => h)), half = cuts.reduce((sum, [w]) => sum + w + gap, gap), row = tall + gap, parts = []
  for (const [i, picture] of pictures.entries()) for (const side of [0, 1]) {
    let left = side * half + gap
    for (const [w, h] of cuts) {
      parts.push({ input: await sharp(picture).resize(w, h, { fit: 'cover', kernel: 'lanczos3' }).toBuffer(), left, top: i * row + gap })
      left += w + gap
    }
    const name = relative(root, resolve(picture)).split(sep).slice(-2).join(' ').replace(/\.\w+$/, '')
    const label = `<svg width="260" height="30"><text y="22" font-family="sans-serif" font-size="20" fill="${side ? '#f4f5f6' : '#16181b'}">${name}</text></svg>`
    parts.push({ input: Buffer.from(label), left: left - gap - cuts[4][0] - gap - cuts[3][0], top: i * row + gap + tall - 30 })
  }
  const card = color => ({ width: half, height: pictures.length * row + gap, channels: 3, background: color })
  await sharp({ create: { ...card('#f4f5f6'), width: 2 * half } })
    .composite([{ input: await sharp({ create: card('#16181b') }).png().toBuffer(), left: half, top: 0 }, ...parts]).jpeg({ quality: 92 }).toFile(out)
}
