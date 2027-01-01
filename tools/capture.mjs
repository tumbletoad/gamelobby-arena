// Pictures and clips of a model or a stage scene, rendered by headless Chrome. See tools/stage/README.md
// node tools/capture.mjs --glb <file> --out <file.png> [options] [--and --glb <file> --out <file.png> ...]
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const input = process.argv.slice(2)
const inside = input[0] === '--inside'
const jobs = split(inside ? input.slice(1) : input, '--and').map(args => parseArgs({
  args,
  options: {
    glb: { type: 'string' }, scene: { type: 'string' }, camera: { type: 'string', multiple: true }, out: { type: 'string' }, light: { type: 'string' },
    quality: { type: 'string', default: 'ultra' }, curve: { type: 'string' }, measure: { type: 'string' }, size: { type: 'string', default: '1600x900' },
    webgl: { type: 'boolean', default: false }, orbit: { type: 'string', multiple: true }, sheet: { type: 'boolean', default: false },
    distance: { type: 'string', default: '1.15' }, fov: { type: 'string', default: '35' }, target: { type: 'string' },
    turntable: { type: 'string' }, fps: { type: 'string', default: '30' }, clip: { type: 'string' }, time: { type: 'string', default: '0' },
    'no-ground': { type: 'boolean', default: false }, url: { type: 'string' }, wait: { type: 'string', default: '3' }
  }
}).values)
if (jobs.some(job => !job.out || !(job.glb || job.scene || job.url))) {
  console.error('node tools/capture.mjs --glb <file> | --scene <name>  --out <file.png|file.mp4> [options], see tools/stage/README.md')
  process.exit(2)
}

// Pictures take a light place of tools/heavy.mjs, timing takes the whole machine. Several captures joined with --and share one turn and one browser.
if (!inside) {
  const heavy = fileURLToPath(new URL('heavy.mjs', import.meta.url))
  const run = spawnSync(process.execPath, [heavy, jobs.some(job => job.measure) ? '--quiet' : '--light', '5', '--', process.execPath, fileURLToPath(import.meta.url), '--inside', ...input], { stdio: 'inherit', windowsHide: true })
  process.exit(run.status ?? 1)
}

const { chromium } = await import('playwright-core')
const { startStage } = await import('./stage/server.mjs'), { precise } = await import('./stage/precise.mjs')
const server = await startStage({ files: Object.fromEntries(jobs.flatMap((job, index) => job.glb ? [[String(index), resolve(job.glb)]] : [])) })
// Headless Chrome picks the real GPU by itself.
const flags = jobs.some(job => job.measure) ? precise : []
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: [...flags, '--mute-audio', '--hide-scrollbars'],
})
let failed = false
try {
  for (const [index, job] of jobs.entries()) {
    const report = await capture(job, String(index))
    failed ||= report.problems.some(text => text.startsWith('error'))
    console.log(JSON.stringify(report))
  }
} finally {
  await browser.close()
  server.close()
}
process.exit(failed ? 1 : 0)

async function capture(job, file) {
  const [width, height] = job.size.split('x').map(Number)
  const out = resolve(job.out)
  mkdirSync(dirname(out), { recursive: true })
  const problems = []
  let report = { gpu: await gpuName(job.webgl), ...flags.length && { flags } }
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  page.on('console', message => {
    const text = `${message.type()}: ${message.text()}`
    // Windows has no use for the preference. Every other problem is told once.
    if (['error', 'warning'].includes(message.type()) && !text.includes('powerPreference') && !problems.includes(text)) problems.push(text)
  })
  page.on('pageerror', error => problems.push(`error: ${error.stack ?? error}`))
  try {
    await page.goto(job.url ?? server.url)
    if (job.url) {
      await page.waitForTimeout(Number(job.wait) * 1000)
      await page.screenshot({ path: out })
      return { out, problems }
    }
    const shots = job.camera ? job.camera.map(camera => ({ camera })) : (job.orbit ?? (job.sheet ? ['0,10', '90,10', '180,10', '270,10', '35,25', '215,50'] : ['35,20'])).map(text => {
      const [azimuth, elevation] = text.split(',').map(Number)
      return { azimuth, elevation, distance: Number(job.distance), fov: Number(job.fov), target: job.target?.split(',').map(Number) }
    })
    const columns = Math.ceil(Math.sqrt(shots.length)), rows = Math.ceil(shots.length / columns)
    const cell = { width: Math.floor(width / columns / 2) * 2, height: Math.floor(height / rows / 2) * 2 }
    Object.assign(report, await page.evaluate(request => window.stage.open(request), {
      glb: job.glb && file, scene: job.scene, light: job.light, webgl: job.webgl, quality: job.quality, curve: job.curve, ...cell, ground: !job['no-ground'], clip: job.clip, time: Number(job.time)
    }))
    if (out.endsWith('.mp4')) await film(page, job, shots[0], out)
    else {
      const pictures = []
      for (const shot of shots) {
        pictures.push(bytes(await page.evaluate(([shot, time]) => window.stage.shoot(shot, { time }), [shot, Number(job.time)])))
      }
      if (pictures.length === 1) writeFileSync(out, pictures[0])
      else {
        const { default: sharp } = await import('sharp')
        await sharp({ create: { width: cell.width * columns, height: cell.height * rows, channels: 3, background: '#111' } })
          .composite(pictures.map((input, index) => ({ input, left: index % columns * cell.width, top: Math.floor(index / columns) * cell.height }))).png().toFile(out)
      }
    }
    if (job.measure) report.measured = await page.evaluate(([shot, seconds]) => window.stage.measure(shot, seconds), [shots[0], Number(job.measure)])
  } catch (error) {
    problems.push(`error: ${error.message}`)
  } finally {
    await page.close()
  }
  return { out, ...report, problems }
}

async function film(page, job, shot, out) {
  const seconds = Number(job.turntable ?? 6), fps = Number(job.fps), frames = Math.round(seconds * fps)
  const encoder = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-crf', '16', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true })
  const finished = new Promise((done, fail) => encoder.on('error', fail).on('exit', code => code ? fail(new Error('ffmpeg ' + code)) : done()))
  for (let frame = 0; frame < frames; frame++) {
    const turned = { ...shot, ...(job.turntable && { azimuth: shot.azimuth + 360 * frame / frames }) }
    const picture = await page.evaluate(([shot, options]) => window.stage.shoot(shot, options), [turned, { type: 'image/jpeg', time: Number(job.time) + frame / fps, dt: 1 / fps, frames: frame ? 1 : 40 }])
    if (!encoder.stdin.write(bytes(picture))) await new Promise(done => encoder.stdin.once('drain', done))
  }
  encoder.stdin.end()
  await finished
}
async function gpuName(webgl) {
  const page = await browser.newPage()
  await page.goto(server.url)
  const name = await page.evaluate(async webgl => {
    if (!webgl) { const adapter = await navigator.gpu?.requestAdapter(); return adapter?.info.description || adapter?.info.vendor }
    const gl = document.createElement('canvas').getContext('webgl2')
    return gl?.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  }, webgl)
  await page.close()
  return name
}
function bytes(url) { return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64') }
function split(list, mark) {
  const parts = [[]]
  for (const item of list) item === mark ? parts.push([]) : parts.at(-1).push(item)
  return parts
}
