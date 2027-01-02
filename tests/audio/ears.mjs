// Opens the engine in a silent browser and reads what its ears got. Shared by the checks beside it.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

export const rate = 48000
/** Every map of this checkout. */
export const maps = readdirSync('maps').filter(id => existsSync(`maps/${id}/sim.ts`))
const dB = v => 10 * Math.log10(Math.max(1e-14, v))

let browser, closing, pages = 0, ended = false
/** One more page of the one browser of this check, which ends with its last page. Two at a time are enough for any computer. */
async function newPage() {
  if (pages === 2) throw Error('No more than two pages at a time')
  pages++
  await closing
  if (ended) await new Promise(() => {})
  browser ??= chromium.launch({ channel: 'chrome', headless: true, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false, args: ['--disable-gpu', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] })
  return (await browser).newPage()
}
const soon = (what, name) => Promise.race([what, new Promise((_, fail) => setTimeout(() => fail(Error(name + ' does not close')), 5000).unref())])
async function closePage(page) {
  await soon(page.close(), 'The page')
  // A page that opens meanwhile waits for this, so there are never two browsers.
  if (!--pages) { const last = browser; browser = undefined; await (closing = soon(last.then(b => b.close()), 'The browser')) }
}
// Whoever ends the check ends its browser as well, and nothing opens another one.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, async () => {
  ended = true
  await soon((async () => (await browser)?.close())(), 'The browser').catch(error => console.error(error.message))
  process.exit(1)
})

/** `root` holds the engine and the sounds, this checkout or an older copy of it. */
export async function open(root = '.') {
  const { outputFiles } = await build({ entryPoints: ['tests/audio/rooms-page.mjs'], bundle: true, format: 'iife', globalName: 'page', write: false,
    alias: { audio: resolve(root, 'src/audio/index.ts') },
    plugins: [{ name: 'maps', setup(b) {
      b.onResolve({ filter: /^maps$/ }, () => ({ path: 'maps', namespace: 'maps' }))
      b.onLoad({ filter: /./, namespace: 'maps' }, () => ({ resolveDir: resolve('.'), contents: maps.map(id => `export { sim as '${id}' } from './maps/${id}/sim.ts'`).join('\n') }))
    } }] })
  const files = {}
  for (const name of ['core', ...maps]) {
    const folder = root + (name === 'core' ? '/assets/sound' : '/maps/' + name + '/sound')
    if (!existsSync(folder)) continue
    for (const file of readdirSync(folder).filter(f => /\.(ogg|json)$/.test(f))) files[name + '/sound/' + file] = readFileSync(folder + '/' + file).toString('base64')
    const rooms = root + '/maps/' + name + '/generated/rooms.json'
    if (existsSync(rooms)) files[name + '/sound/rooms.json'] = readFileSync(rooms).toString('base64')
  }
  const page = await newPage()
  page.on('console', m => { if (m.type() !== 'log') console.error(m.text()) })
  page.on('pageerror', e => console.error(e.message))
  await page.evaluate(outputFiles[0].text + '\nwindow.page = page; void 0')
  await page.evaluate(list => window.page.receive(list), files)
  return {
    page,
    async hear(what) {
      // Now and then a render of Chrome stands still for ever.
      let timer
      const late = new Promise((_, fail) => { timer = setTimeout(() => fail(Error('The render stands still')), 8000) })
      const { ms, pcm } = await Promise.race([page.evaluate(w => window.page.hear(w), what), late]).finally(() => clearTimeout(timer))
      const bytes = Buffer.from(pcm, 'base64'), all = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)), n = all.length / 2
      return { ms, ears: [all.subarray(0, n), all.subarray(n)] }
    },
    close: () => closePage(page),
  }
}

/** How much louder the right ear gets the first 100 ms of a sound, or as many seconds as asked, in dB, or null when nothing came. */
export function lean(ears, seconds = .1) {
  const from = Math.min(...ears.map(ear => { const i = ear.findIndex(v => Math.abs(v) > 1e-5); return i < 0 ? Infinity : i }))
  if (from === Infinity) return null
  const [l, r] = ears.map(ear => 1e-12 + power(ear, from, from + seconds * rate))
  return 10 * Math.log10(r / l)
}
/** One octave around `hz`, two bandpasses in a row. */
export function octave(data, hz, q = 1.41) {
  const out = Float32Array.from(data)
  for (let pass = 0; pass < 2; pass++) {
    const w = 2 * Math.PI * hz / rate, a = Math.sin(w) / (2 * q), b = a / (1 + a), c = 2 * Math.cos(w) / (1 + a), d = (a - 1) / (1 + a)
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0
    for (let i = 0; i < out.length; i++) { const x = out[i], y = b * (x - x2) + c * y1 + d * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; out[i] = y }
  }
  return out
}
const power = (data, from, to) => { let sum = 0; for (let i = Math.max(0, Math.round(from)); i < Math.min(data.length, to); i++) sum += data[i] ** 2; return sum }

/** Reads a room from the answer to a click. Times in ms, levels in dB. */
export function read([left, right]) {
  let peak = 0
  for (const ear of [left, right]) for (const x of ear) peak = Math.max(peak, Math.abs(x))
  if (peak < 1e-6) return null
  const first = Math.min(...[left, right].map(ear => { const i = ear.findIndex(x => Math.abs(x) > peak * .1); return i < 0 ? Infinity : i }))
  // The ears and the shoulders need about 2.5 ms for the direct sound.
  const split = first + .0026 * rate, both = (from, to) => power(left, from, to) + power(right, from, to)
  const direct = both(first - 20, split), early = both(split, first + .08 * rate), late = both(first + .08 * rate, Infinity)
  const decay = {}
  for (const hz of [250, 500, 1000, 2000, 4000, 8000]) {
    const bands = [octave(left, hz), octave(right, hz)], n = left.length, left10 = []
    let sum = 0
    for (let i = n - 1; i >= first; i--) { sum += bands[0][i] ** 2 + bands[1][i] ** 2; if (i % 48 === 0) left10.push([i, sum]) }
    const from = Math.round(split), total = left10.findLast(([i]) => i >= from)?.[1] ?? 0, at = level => left10.find(([, v]) => dB(v / total) >= level)?.[0]
    const a = at(-5), b = at(-25)
    decay[hz] = total > 1e-12 && a !== undefined && b !== undefined ? Math.round(3 * (b - a) / rate * 100) / 100 : null
  }
  const ild = dB(power(right, first - 20, split)) - dB(power(left, first - 20, split))
  let best = -Infinity, itd = 0
  for (let lag = -48; lag <= 48; lag++) {
    let sum = 0
    for (let i = first - 10; i < split; i++) sum += (left[i] ?? 0) * (right[i + lag] ?? 0)
    if (sum > best) { best = sum; itd = lag }
  }
  return { onset: first / rate * 1000, level: dB(direct), direct: dB(direct / (early + late)), early: dB(early / direct), late: dB(late / direct), decay, ild, itd: itd / rate * 1000, first, split }
}
/** Arrivals after the direct sound, strongest first: ms after it and dB beside it. */
export function arrivals([left, right], { first, split }, most = 6) {
  const win = 14, n = Math.round(first + .2 * rate), energy = i => { let s = 0; for (let k = i; k < i + win; k++) s += left[k] ** 2 + right[k] ** 2; return s }
  let direct = 0
  for (let i = first - 4; i < split; i++) direct = Math.max(direct, energy(i))
  const found = []
  for (let i = Math.round(split); i < n; i += 2) found.push({ i, e: energy(i) })
  found.sort((a, b) => b.e - a.e)
  const out = []
  for (const f of found) if (out.length < most && out.every(o => Math.abs(o.i - f.i) > 60)) out.push(f)
  return out.map(({ i, e }) => ({ ms: (i - first) / rate * 1000, dB: dB(e / direct) })).sort((a, b) => a.ms - b.ms)
}
