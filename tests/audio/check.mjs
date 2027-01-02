// Run from the repository root under tools/heavy.mjs. No speakers or network.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { build } from 'esbuild'
import { chromium, firefox } from 'playwright-core'
import { lean, open } from './ears.mjs'
import { chart, image, inspect, masking, measure, output } from '../../tools/sound/analyse.mjs'

mkdirSync(output, { recursive: true })
const { outputFiles } = await build({ entryPoints: ['tests/audio/render.mjs'], bundle: true,
  format: 'iife', globalName: 'drill', write: false, platform: 'browser' })
const files = {}
const sizes = new Set()
for (const name of ['core', 'sluice', 'heliostat', 'counterweight']) {
  const path = name === 'core' ? 'assets/sound' : 'maps/' + name + '/sound'
  for (const file of readdirSync(path).filter(f => /\.(ogg|json)$/.test(f))) {
    const data = readFileSync(path + '/' + file)
    if (file.endsWith('.ogg')) {
      assert.ok(!sizes.has(data.length), 'Probe cache needs distinct bank lengths')
      sizes.add(data.length)
    }
    files[name + '/sound/' + file] = data.toString('base64')
  }
  if (name !== 'core') files[name + '/sound/rooms.json'] = readFileSync('maps/' + name + '/generated/rooms.json').toString('base64')
}
function unpack(data) {
  const bytes = Buffer.from(data, 'base64')
  const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
  return [pcm.filter((_, i) => !(i % 2)), pcm.filter((_, i) => i % 2)]
}

async function draw(page, file, panels, fight) {
  const png = await page.evaluate(chart, { panels, fight })
  writeFileSync(output + '/' + file + '.png', Buffer.from(png, 'base64'))
}

async function match(page, host) {
  const render = async mute => {
    return unpack(await host.evaluate(mute => drill.fight(mute), mute))
  }
  const full = await render(''), buffer = Buffer.alloc(full[0].length * 8)
  full.forEach((data, ear) => data.forEach((x, i) => buffer.writeFloatLE(x, (2 * i + ear) * 4)))
  const wav = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'info', '-y', '-f', 'f32le', '-ar', '48000', '-ac', '2',
    '-i', 'pipe:0', '-af', 'ebur128=peak=true', '-c:a', 'pcm_s24le', output + '/fight.wav'],
  { input: buffer, windowsHide: true })
  assert.equal(wav.status, 0, String(wav.stderr))
  const panels = [{ name: 'Full stereo mix', data: image(full, 1240, 6.4) }]
  const loudness = String(wav.stderr).split('Summary:').at(-1).split('[out#')[0].trim()
  assert.ok(loudness.includes('LUFS') && loudness.includes('True peak'))
  const report = { mix: measure(full), loudness }
  const masks = [
    ['step.concrete.soft', 'Slow approach from the right', [[1.66, 1.74], [2.22, 2.3], [2.76, 2.84], [3.32, 3.4]], 3100, 4200],
    ['shield.low', 'Pressure warning', [[2.15, 2.25], [2.31, 2.41]], 1180, 1460],
    ['valve.1.tide', 'Centre pump changes owner', [[2.59, 2.72], [2.84, 2.94], [2.95, 3.06]], 760, 920],
  ]
  for (const [id, name, windows, lo, hi] of masks) {
    const other = await render(id)
    report[id] = masking(full, other, windows, lo, hi)
    report[id].individual = windows.map(pair => masking(full, other, [pair], lo, hi).betterEar)
    const diff = full.map((ch, ear) => ch.map((x, i) => x - other[ear][i]))
    panels.push({ name: name + '   /   difference from muted take', data: image(diff, 1240, 6.4) })
  }
  console.log(JSON.stringify(report))
  writeFileSync(output + '/fight.json', JSON.stringify(report, null, 2))
  await draw(page, 'fight', panels, true)
  for (const [id] of masks) assert.ok(report[id].betterEar >= 3, id + ' is masked')
}

/** What reviewers heard on the wrong side, in the finished sound: a shot around a corner whose echo was louder on the other side, and a head that turns while a step is still on its way. */
async function corners() {
  const ears = await open(process.env.ARENA_ENGINE)
  try {
    const told = { x: -5.5784, y: 6.0078, z: 3.0784 }, ear = { x: -2.75, y: 1.6278, z: .25 }
    for (const yaw of [175, 185, 195, 203, 210]) for (const headphones of [true, false]) {
      const heard = await ears.hear({ map: 'heliostat', headphones, seconds: .6, path: [{ t: 0, ...ear, yaw }, { t: 9, ...ear, yaw }], sounds: [{ t: .2, id: 'riveter.fire', at: told, obscured: true }] })
      assert.ok(lean(heard.ears) > 0, `hidden shot, ${yaw} degrees, ${headphones ? 'headphones' : 'speakers'}: ${lean(heard.ears)} dB`)
    }
    const from = { x: -6.25, y: 1.6278, z: 3.75 }, at = { x: -12.75, y: 4.6478, z: 1.75 }, to = Math.atan2(from.x - at.x, from.z - at.z) * 180 / Math.PI
    for (const headphones of [true, false]) {
      const path = [{ t: 0, ...from, yaw: to - 15 }, { t: .2, ...from, yaw: to - 15 }, { t: .201, ...from, yaw: to + 15 }, { t: 9, ...from, yaw: to + 15 }]
      const heard = await ears.hear({ map: 'sluice', headphones, seconds: .5, path, sounds: [{ t: .2, id: 'step.concrete', at }] })
      assert.ok(lean(heard.ears) > 0, `step during a turn, ${headphones ? 'headphones' : 'speakers'}: ${lean(heard.ears)} dB`)
    }
  } finally { await ears.close() }
}

const engines = { chrome: chromium, msedge: chromium, firefox }
const selected = process.argv.slice(2)
for (const [name, engine] of Object.entries(engines)) {
  if (selected.length && !selected.includes(name)) continue
  const browser = await engine.launch(name === 'firefox'
    ? { headless: true, executablePath: process.env.ARENA_FIREFOX, firefoxUserPrefs: { 'media.volume_scale': '0.0' } }
    : { channel: name === 'chrome' && process.env.BROWSER_CHANNEL || name, headless: true, args: ['--disable-gpu', '--mute-audio'] })
  try {
    const page = await browser.newPage()
    page.on('pageerror', e => console.error(e.message))
    await page.route('**/*', route => route.request().url() === 'https://arena.invalid/'
      ? route.fulfill({ contentType: 'text/html', body:
        '<iframe name="host" sandbox="allow-scripts" srcdoc="host"></iframe>' +
        '<iframe name="guest" sandbox="allow-scripts" srcdoc="guest"></iframe>' })
      : route.abort())
    await page.goto('https://arena.invalid/')
    const sides = page.mainFrame().childFrames()
    assert.equal(sides.length, 2)
    const report = { browser: browser.version(), sides: [] }
    for (const side of sides) {
      console.log(name, side.name(), 'loading in the opaque frame')
      await side.evaluate(outputFiles[0].text + '\nwindow.drill = drill; void 0')
      await side.evaluate(data => drill.receive(data), files)
      await side.evaluate(() => drill.unlockProbe())
      await side.getByRole('button').click()
      await side.waitForFunction(() => window.latency)
      const latency = await side.evaluate(() => window.latency)
      assert.equal(latency.state, 'running', JSON.stringify(latency))
      assert.equal(latency.callerRetained, true)
      assert.equal(latency.origin, 'null')
      const ownership = await side.evaluate(() => drill.ownership())
      assert.deepEqual(ownership, { audible: true, disposed: 1, rejected: true, released: 1, total: 2 })
      const host = side === sides[0]
      console.log(name, side.name(), 'unlocked')
      const probes = []
      for (let trial = 0; trial < 5; trial++) for (const headphones of [false, true]) {
        for (const blocked of [false, true]) {
          const values = await side.evaluate(options => drill.probe(options), { host, headphones, blocked })
          const [left, right] = values.energy
          assert.ok(left + right > 0 && (host ? right > left : left > right), JSON.stringify({ host, headphones, blocked, values }))
          if (blocked) assert.ok(left + right < probes.at(-1).energy.reduce((a, b) => a + b) * .5)
          probes.push({ trial, headphones, blocked, ...values })
        }
      }
      console.log(name, side.name(), 'checking hidden runner handoff')
      const handoff = await side.evaluate(headphones => drill.handoff(headphones), host)
      assert.deepEqual([handoff.first, handoff.reveal, handoff.stride], [1, 1, 2])
      // Two decoders for the bank of the game and two for the one of the map.
      assert.equal(handoff.simultaneous, 4)
      assert.ok(handoff.energy[1] > handoff.energy[0])
      const away = await side.evaluate(() => drill.away())
      if (away) {
        const [gone, there] = away, same = k => Math.abs(gone[k] / there[k] - 1) < .02
        assert.ok(there.every(level => level > .001) && same(0) && gone[1] < 1e-6 && gone[2] < 1e-6 && same(3), 'a page put away is heard, or comes back at another volume: ' + away.join(' | '))
      }
      report.sides.push({ host, latency, ownership, probes, handoff })
    }
    writeFileSync(output + '/' + name + '.json', JSON.stringify(report, null, 2))
    console.log(name, report.browser, 'both seats passed, 40 renders')
    if (name === 'chrome') {
      await draw(page, 'attacks', inspect(), false)
      await match(page, sides[0])
      await corners()
    }
  } finally { await browser.close() }
}
