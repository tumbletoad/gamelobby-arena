// Run under tools/heavy.mjs. Give an optional label and directory containing
// a previous copy of src/audio, assets/sound and maps/*/{sound,generated} as a control.
// It may be older than the echo.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { spawnSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { places } from './places.mjs'
import { chart, image, measure, band, output } from '../../tools/sound/analyse.mjs'

const [label = 'after', root = '.', capture = 'match', excerpt] = process.argv.slice(2)
const machinery = capture === 'machines', tour = capture === 'tour'
const { frames, seed, settings, map = 'sluice' } = tour ? { map: excerpt } : machinery ? { frames: [], map: capture } :
  JSON.parse(gunzipSync(Buffer.from(readFileSync(output + '/' + capture + '.b64', 'utf8'), 'base64')))
const opening = excerpt === 'opening'
const whole = !opening && frames?.at(-1)?.phase === 'over'
if (opening) assert.equal(frames[0].phase, 'countdown')
else if (!whole && !machinery && !tour) assert.equal(frames.length, 1800)
const files = {}
// The original minute of Sluice also includes a separate Heliostat scene.
const banks = machinery ? ['core', 'sluice', 'counterweight'] :
  tour || whole || opening || map !== 'sluice' ? ['core', map] : ['core', 'sluice', 'heliostat']
for (const name of banks) {
  const path = root + (name === 'core' ? '/assets/sound' : '/maps/' + name + '/sound')
  for (const file of readdirSync(path).filter(f => /\.(ogg|json)$/.test(f))) {
    files[name + '/sound/' + file] = readFileSync(path + '/' + file).toString('base64')
  }
  const rooms = root + '/maps/' + name + '/generated/rooms.json'
  if (existsSync(rooms)) files[name + '/sound/rooms.json'] = readFileSync(rooms).toString('base64')
}
const { outputFiles } = await build({ entryPoints: ['tests/audio/replay.mjs'], bundle: true,
  format: 'iife', globalName: 'test', write: false, platform: 'browser',
  plugins: [{ name: 'meters', setup(bundle) {
    bundle.onLoad({ filter: /\.ts$/ }, args => {
      const file = relative('.', args.path).replaceAll('\\', '/')
      if (!file.startsWith('src/audio/') && !file.includes('/sound/')) return
      let contents = readFileSync(root + '/' + file, 'utf8')
      if (file.endsWith('/engine.ts')) {
        const main = 'mixer(ctx, options.destination ?? ctx.destination)'
        const dry = !contents.includes('createEcho'), voice = dry ? 'fade.connect(mix.buses[bus])' : 'reflect(v, t, late)'
        const echo = /createEcho\(ctx, mix\.back/
        assert.ok(contents.includes(main) && contents.includes(voice) && (dry || echo.test(contents)))
        contents = contents.replace(main, 'window.meterMix(mixer)')
          .replace(echo, 'window.meterEcho(createEcho, ctx, mix.back')
          .replace(voice, `window.meterVoice(id, params, ${dry ? 'fade, bus, distance, 0, fade' : 'last, bus, distance, late, fade'})\n    ` + voice)
      }
      return { contents, loader: 'ts' }
    })
  } }],
})
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu', '--mute-audio'] })
const panels = [], report = { seed, map, settings }
/** What a place sounds like by itself: how loud, how much the level moves, and the share of time in which hardly anything sounds. */
function still(data, names) {
  return Object.fromEntries(names.map((name, place) => {
    const levels = Array.from({ length: 120 }, (_, i) => db(band(data, place * 12 + i / 10, place * 12 + (i + 1) / 10, 120, 12000))).sort((a, b) => a - b)
    const loud = levels[114]
    return [name, { median: levels[60], loud, moves: Math.round(loud - levels[12]), rest: +(levels.filter(l => l < loud - 20).length / 120).toFixed(2) }]
  }))
}
const db = n => Math.round(100 * Math.log10(Math.max(1e-14, n))) / 10
try {
  const page = await browser.newPage()
  page.on('console', message => console.log(message.text()))
  await page.evaluate(outputFiles[0].text + '\nwindow.test = test; void 0')
  await page.evaluate(data => test.receive(data), files)
  const scenes = tour ? { tour: 6 * Object.keys(places[map]).length, still: 12 * Object.keys(places[map]).length } : machinery ? { gateChamber: 7, gateHall: 7, gateWindow: 7, gateAway: 7, winch: 8, reverse: 8, drop: 14, stand: 7 } :
    opening ? { opening: 14 } : whole ? { whole: frames.length / 30 } : map === 'heliostat' ? { match: 60, deadline: 12 } : map === 'counterweight' ? { match: 60 } :
    { match: 60, duel: 12, countdown: 5, end: 8, victory: 8, sluice: 7, heliostat: 7, arc: 6, wall: 5, land: 10 }
  for (const [scene, seconds] of Object.entries(scenes)) {
    console.log('Preparing', scene)
    const pictures = whole || scene === 'match' ? frames : opening || scene === 'deadline' ? frames.slice(0, seconds * 30) : null
    await page.evaluate(() => { window.framesIn = [] })
    if (pictures) {
      for (let i = 0; i < pictures.length; i += 240) {
        await page.evaluate(json => { window.framesIn.push(...JSON.parse(json)) }, JSON.stringify(pictures.slice(i, i + 240)))
      }
    }
    const { log, bytes } = await page.evaluate(data => test.render({ ...data, frames: window.framesIn.length ? window.framesIn : null }),
      { scene, seconds, mapId: map })
    const pcm = Buffer.alloc(bytes)
    for (let offset = 0; offset < bytes; offset += 1024 * 1024) {
      Buffer.from(await page.evaluate(i => test.chunk(i), offset), 'base64').copy(pcm, offset)
    }
    const wav = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'info', '-y', '-f', 'f32le', '-ar', '48000', '-ac', '2',
      '-i', 'pipe:0', '-af', 'ebur128=peak=true', '-c:a', 'pcm_s24le', output + '/' + label + '-' + scene + '.wav'],
    { input: pcm, windowsHide: true, maxBuffer: 8e6 })
    assert.equal(wav.status, 0, String(wav.stderr))
    const loudness = String(wav.stderr).split('Summary:').at(-1).match(/I:\s*([-.\d]+) LUFS/)[1]
    const raw = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4)
    const data = [0, 1].map(ear => Float32Array.from({ length: raw.length / 2 }, (_, i) => raw[i * 2 + ear]))
    const stats = report[scene] = { ...measure(data), loudness, voices: log.length }
    if (machinery) stats.events = log.filter(e => e.group)
    stats.truePeak = Number(String(wav.stderr).split('Summary:').at(-1).match(/Peak:\s*([-.\d]+) dBFS/)[1])
    if (machinery) {
      assert.ok(stats.truePeak < -2, scene + ' exceeds the machine peak budget')
      if (scene.startsWith('gate')) {
        assert.deepEqual(stats.events.filter(e => e.group === 'gate').map(e => e.id),
          ['gate.fall', 'gate.hit', 'gate.rise'])
        assert.equal(stats.events.filter(e => e.group === 'enemy').length, 4)
      } else if (scene === 'winch' || scene === 'reverse') {
        assert.deepEqual(stats.events.map(e => e.id),
          ['cw.brake.ember', 'cw.rope', 'cw.stop', 'cw.brake.tide', 'cw.rope', 'cw.stop'])
      }
      for (const e of stats.events) {
        const margin = Math.max(...e.ears.map(ear => ear.margin))
        assert.ok(margin > ({ 'gate.fall': 0, 'gate.hit': 12 }[e.id] ?? 3), scene + ' masked ' + e.id + ' at ' + e.at)
      }
    }
    if (whole) {
      const windows = Array.from(String(wav.stderr).matchAll(/t:\s*([\d.]+).*?M:\s*([-.\d]+)\s+S:\s*([-.\d]+)/g),
        m => ({ at: +m[1], momentary: +m[2], short: +m[3] }))
      assert.ok(windows.length > seconds * 9)
      writeFileSync(output + '/' + label + '-levels.json', JSON.stringify(windows))
    }
    panels.push({ name: scene + '     /     ' + loudness + ' LUFS', data: image(data, 1240, seconds), seconds })
    if (scene === 'still') stats.places = still(data, Object.keys(places[map]))
    if (!whole && !tour) {
      const total = band(data, 0, seconds, 0, 16000)
      stats.lowShare = db(band(data, 0, seconds, 0, 300) / total)
      stats.brightShare = db(band(data, 0, seconds, 1700, 6600) / total)
    }
    if (scene === 'duel') {
      const total = band(data, 0, seconds, 0, 15000)
      const share = (first, last, lo, hi) => {
        let value = 0
        for (let i = 1; i < seconds * 30; i += 4) value += band(data, i / 30 + first, i / 30 + last, lo, hi)
        return db(value / total)
      }
      stats.catch = share(.014, .029, 1700, 6600)
      stats.piston = share(0, .026, 46, 325)
    }
    if (pictures) {
      writeFileSync(output + '/' + label + (scene === 'deadline' ? '-deadline' : '') + '-events.json', JSON.stringify(log))
      stats.margins = {}
      const groups = new Set(log.map(e => e.group).filter(Boolean))
      if (groups.has('down')) groups.add('settle')
      for (const group of groups) {
        const events = log.filter(e => group === 'settle' ? e.settle : e.group === group)
        const ranges = ['enemy', 'hidden'].includes(group) ? [Infinity, 16, 8] : [Infinity]
        for (const range of ranges) {
          const values = events.filter(e => e.distance < range)
            .map(e => Math.max(...(group === 'settle' ? e.settle : e.ears).map(ear => ear.margin))).sort((a, b) => a - b)
          const n = values.length
          if (!n) continue
          const median = (values[n >> 1] + values[(n - 1) >> 1]) / 2
          const name = range === Infinity ? group : group + (range === 8 ? 'Closest' : 'Near')
          stats.margins[name] = { n, below: values.filter(v => v < 0).length,
            median: +median.toFixed(2), worst: +values[0].toFixed(2) }
        }
      }
    }
    if (scene === 'wall' || scene === 'land') {
      const wall = scene === 'wall'
      stats.ears = Array.from({ length: wall ? 8 : 12 }, (_, i) => data.map(ch => {
        const start = Math.round((.1 + i * (wall ? .6 : .8)) * 48000)
        return db(ch.subarray(start, start + 9600).reduce((a, x) => a + x * x, 0) / 9600)
      }))
    }
    console.log(scene, JSON.stringify(stats))
  }
  writeFileSync(output + '/' + label + '.json', JSON.stringify(report, null, 2))
  const png = await page.evaluate(chart, { panels, fight: true, title: 'Arena   /   Replay and isolated scenes   /   ' + label })
  writeFileSync(output + '/' + label + '.png', Buffer.from(png, 'base64'))
} finally { await browser.close() }
