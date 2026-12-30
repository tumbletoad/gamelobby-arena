// Film strips of effects: eight moments of one act, against a bright and a dark wall, at the real size in pixels.
// node tools/stage/strips.mjs --out <folder> [--act riveter ...] [--distance 3 --distance 12] [--bay bright] [--webgl] [--big] [--grey] [--calm] [--behind] [--dark] [--victim ember] [--crop 0.4] [--at 0.1 ... eight times] [--storm 6] [--flashes 3]
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const input = process.argv.slice(2), inside = input[0] === '--inside'
const { values: job } = parseArgs({ args: inside ? input.slice(1) : input, options: {
  out: { type: 'string', default: '.audit/effects/strips' }, act: { type: 'string', multiple: true }, bay: { type: 'string', multiple: true }, distance: { type: 'string', multiple: true },
  webgl: { type: 'boolean', default: false }, big: { type: 'boolean', default: false }, grey: { type: 'boolean', default: false }, calm: { type: 'boolean', default: false },
  behind: { type: 'boolean', default: false }, dark: { type: 'boolean', default: false }, victim: { type: 'string', multiple: true }, crop: { type: 'string' }, at: { type: 'string', multiple: true }, storm: { type: 'string' }, flashes: { type: 'string' }, size: { type: 'string', default: '1920x1080' }, quality: { type: 'string', default: 'high' }, minutes: { type: 'string', default: '4' }
} })
if (!inside) {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../heavy.mjs', import.meta.url)), '--light', job.minutes, '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...input], { stdio: 'inherit', windowsHide: true })
  process.exit(run.status ?? 1)
}

const { chromium } = await import('playwright-core')
const { default: sharp } = await import('sharp')
const { startStage } = await import('./server.mjs')
const server = await startStage()
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features', '--mute-audio', '--hide-scrollbars'] })
const [width, height] = job.size.split('x').map(Number)
const problems = []
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  page.on('console', message => {
    const text = `${message.type()}: ${message.text()}`
    if (['error', 'warning'].includes(message.type()) && !text.includes('powerPreference') && !problems.includes(text)) problems.push(text)
  })
  page.on('response', response => { if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`) })
  page.on('pageerror', error => problems.push(`error: ${error.stack ?? error}`))
  await page.goto(server.url)
  const opened = await page.evaluate(request => window.stage.open(request), { scene: 'effects', webgl: job.webgl, quality: job.quality, width, height, ground: false })
  console.log(`${opened.backend}, pipelines in ${opened.compiled} ms`)
  if (job.dark) await page.evaluate(() => window.effects.dark())
  if (job.storm) console.log(JSON.stringify(await page.evaluate(seconds => window.effects.storm(seconds), Number(job.storm)), null, 1))
  // All tools together, then each one alone: Riveter, Breaker, Arc, Piledriver, Plumbline.
  if (job.flashes) {
    mkdirSync(resolve(job.out), { recursive: true })
    for (const [motion, tool] of [[true, 0], [true], [false], [true, 1], [true, 2], [true, 3], [true, 4]]) {
      const name = `${motion ? 'full' : 'calm'}-${tool ?? 'all'}`, { picture, ...count } = await page.evaluate(args => window.effects.flashes(...args), [Number(job.flashes), motion, tool ?? undefined])
      console.log(`flashes ${name}: ${JSON.stringify(count)}`)
      if (picture) await sharp(Buffer.from(picture.slice(picture.indexOf(',') + 1), 'base64')).resize(1920, 1080, { kernel: 'nearest' }).toFile(join(resolve(job.out), `flashes-${name}${job.dark ? '-dark' : ''}.png`))
    }
  }
  if (!job.storm && !job.flashes) {
    mkdirSync(resolve(job.out), { recursive: true })
    const names = job.act ?? await page.evaluate(() => window.effects.names)
    for (const act of names) for (const distance of job.distance ?? ['3']) for (const victim of job.victim ?? [undefined]) {
      const rows = []
      for (const bay of job.bay ?? ['bright', 'dark']) {
        // The crop keeps the pixels of the player. Far away less of the picture is needed.
        const crop = job.crop ? Number(job.crop) : job.big ? 1 : Number(distance) > 20 ? 0.16 : Number(distance) > 6 ? 0.25 : 1
        const result = await page.evaluate(async ([take, crop]) => {
          const source = document.querySelector('canvas'), canvas = document.createElement('canvas'), pen = canvas.getContext('2d'), pictures = []
          const w = Math.round(source.width * crop), h = Math.round(source.height * crop)
          canvas.width = crop === 1 ? 960 : w; canvas.height = crop === 1 ? 540 : h
          pen.imageSmoothingQuality = 'high'
          const done = await window.effects.play(take, () => {
            pen.drawImage(source, (source.width - w) / 2, (source.height - h) / 2, w, h, 0, 0, canvas.width, canvas.height)
            pictures.push(canvas.toDataURL('image/jpeg', 0.94))
          })
          return { ...done, pictures, width: canvas.width, height: canvas.height }
        }, [{ act, bay, distance: Number(distance), motion: !job.calm, behind: job.behind, victim, at: job.at?.map(Number) }, crop])
        rows.push(result)
      }
      const { width: w, height: h } = rows[0], across = job.big ? 2 : 4, down = Math.ceil(8 / across)
      const cells = rows.flatMap((row, r) => row.pictures.map((picture, i) => ({ input: Buffer.from(picture.slice(picture.indexOf(',') + 1), 'base64'), left: i % across * (w + 4), top: (r * down + Math.floor(i / across)) * (h + 4) })))
      let sheet = sharp({ create: { width: across * (w + 4) - 4, height: rows.length * down * (h + 4) - 4, channels: 3, background: '#d01090' } }).composite(cells)
      if (job.grey) sheet = sharp(await sheet.png().toBuffer()).greyscale()
      const file = join(resolve(job.out), `${act}${distance === '3' ? '' : '-' + distance}${victim ? '-' + victim : ''}${job.webgl ? '-webgl' : ''}${job.grey ? '-grey' : ''}${job.calm ? '-calm' : ''}${job.behind ? '-behind' : ''}${job.dark ? '-dark' : ''}.jpg`)
      await sheet.jpeg({ quality: 92 }).toFile(file)
      console.log(`${act} ${distance} m ${victim ?? ''}: ${rows[0].events.join(' ')}`)
    }
  }
} catch (error) {
  problems.push(`error: ${error.message}`)
} finally {
  await browser.close()
  server.close()
}
for (const text of problems.slice(0, 12)) console.log(text.slice(0, 1800))
process.exit(problems.some(text => text.startsWith('error')) ? 1 : 0)
