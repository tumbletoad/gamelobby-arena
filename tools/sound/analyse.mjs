import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { rate } from './desk.mjs'

const db = power => 10 * Math.log10(Math.max(1e-14, power))
const rounded = n => Math.round(n * 10) / 10

// Hann-windowed FFT. Integrate power over both ears, with no phase cancellation.
const size = 1024
const hann = Float64Array.from({ length: size }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / size))
const real = new Float64Array(size), imag = new Float64Array(size)
const reverse = Uint16Array.from({ length: size }, (_, i) => {
  let index = 0
  for (let b = 1; b < size; b *= 2) index = index * 2 + ((i & b) !== 0 ? 1 : 0)
  return index
})
function spectrum(data, at) {
  const bins = new Float64Array(size / 2)
  for (const channel of data) {
    for (let i = 0; i < size; i++) {
      real[reverse[i]] = hann[i] * (channel[i + at] || 0)
      imag[i] = 0
    }
    for (let width = 2; width <= size; width *= 2) {
      const cs = Math.cos(-2 * Math.PI / width), sn = Math.sin(-2 * Math.PI / width)
      let c = 1, s = 0
      for (let i = 0; i < width / 2; i++) {
        for (let j = i; j < size; j += width) {
          const k = j + width / 2
          const a = c * real[k] - s * imag[k], b = s * real[k] + c * imag[k]
          real[k] = real[j] - a
          imag[k] = imag[j] - b
          real[j] += a
          imag[j] += b
        }
        const next = cs * c - sn * s
        s = sn * c + cs * s
        c = next
      }
    }
    for (let k = 0; k < bins.length; k++) bins[k] += (real[k] ** 2 + imag[k] ** 2) * 8 / (size * size * data.length)
  }
  return bins
}
export function band(data, first, last, lo, hi) {
  let total = 0
  for (let i = Math.round(first * rate); i < last * rate; i += 240) {
    const bins = spectrum(data, i - size / 2)
    for (let f = Math.ceil(lo * size / rate); f <= hi * size / rate; f++) total += bins[f]
  }
  return total
}

export function measure(data) {
  let peak = 0, power = 0, onset = Infinity, peakAt = 0, front = Infinity
  for (const ch of data) {
    for (let i = 0; i < ch.length; i++) {
      const value = Math.abs(ch[i])
      if (value > peak) { peak = value; peakAt = i }
      if (value >= .01 && i < onset) onset = i
      power += value * value
    }
  }
  assert.ok(Number.isFinite(power) && power > 0 && peak < 1, 'Silent or clipped')
  const rms = db(power / (data.length * data[0].length))
  // Time from a twentieth to half of the peak. A blow or a shot needs less than 2 ms.
  for (const ch of data) {
    const rise = ch.findIndex(x => Math.abs(x) >= peak * .5)
    if (rise >= 0) front = Math.min(front, rise - ch.findIndex(x => Math.abs(x) >= peak * .05))
  }
  return { peak: rounded(db(peak * peak)), rms: rounded(rms), crest: rounded(db(peak * peak) - rms),
    onset: rounded(1000 * onset / rate), front: rounded(1000 * front / rate), peakAt: rounded(1000 * peakAt / rate) }
}

export const output = '.audit/sound'
export const shortlist = ['riveter.fire', 'breaker.fire', 'arc.fire', 'piledriver.fire', 'plumbline.fire',
  'confirm', 'head', 'step.concrete', 'step.grate', 'land.concrete', 'ram.surface', 'ram.runner',
  'shield.break', 'shield.return', 'explode.slug', 'eliminate']

/** The first 50 ms in 20 bands from 60 Hz to 16 kHz, as an ear would compare them. */
function print(pcm) {
  const first = Math.max(0, pcm.findIndex(x => Math.abs(x) >= .01))
  const attack = [pcm.subarray(first, first + Math.round(.05 * rate))], edge = k => 60 * (16000 / 60) ** (k / 20)
  const bands = Array.from({ length: 20 }, (_, k) => db(band(attack, 0, .05, edge(k) - (k < 4 ? 20 : 0), edge(k + 1)) + 1e-9))
  const middle = bands.reduce((a, b) => a + b, 0) / 20
  return bands.map(x => x - middle)
}
/** Hold one take out. Does its first 50 ms still find its own family, and how far is it from the nearest other take? */
function tell(name, takes) {
  const far = (a, b) => a.reduce((sum, x, i) => sum + Math.abs(x - b[i]), 0) / a.length
  const wrong = [], alike = {}
  for (const [id, prints] of Object.entries(takes)) {
    prints.forEach((own, n) => {
      const found = Object.entries(takes).map(([other, all]) => {
        const rest = all.filter(p => p !== own)
        return [other, far(own, own.map((_, i) => rest.reduce((sum, p) => sum + p[i], 0) / rest.length))]
      }).sort((a, b) => a[1] - b[1])[0][0]
      if (found !== id) wrong.push(id + '/' + n + ' sounds like ' + found)
    })
    alike[id] = rounded(Math.min(...prints.flatMap((a, i) => prints.slice(i + 1).map(b => far(a, b)))))
  }
  console.log(name, Object.values(takes).flat().length - wrong.length, 'of', Object.values(takes).flat().length, 'takes told apart.', wrong.join(', '))
  console.log('  nearest pair of takes, dB per band:', JSON.stringify(alike))
  return { wrong, alike }
}

/** Decode one file at a time outside the package. A long bank need not fit in
 * a process pipe or a JS array. Edge checks read only the two end samples. */
export function* decoded(root, { select = () => true, edgesOnly = false } = {}) {
  const index = JSON.parse(readFileSync(root + '/bank.json'))
  const files = new Map()
  for (const [id, cue] of Object.entries(index)) {
    if (!select(id, cue)) continue
    if (!files.has(cue.file)) files.set(cue.file, [])
    files.get(cue.file).push([id, cue])
  }
  mkdirSync(output, { recursive: true })
  for (const [file, entries] of files) {
    const dir = mkdtempSync(output + '/decode-'), path = dir + '/mono.f32'
    try {
      const result = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-xerror',
        '-i', root + '/' + file + '.ogg', '-f', 'f32le', '-ar', String(rate), '-ac', '1', path],
      { windowsHide: true })
      if (result.error) throw result.error
      assert.equal(result.status, 0, String(result.stderr) || 'Could not decode ' + file)
      const fd = openSync(path, 'r')
      try {
        const bytes = fstatSync(fd).size
        assert.ok(Number.isSafeInteger(bytes) && bytes > 0 && bytes % 4 === 0, file)
        for (const [id, cue] of entries) {
          const length = Math.round(cue.length * rate)
          const takes = cue.starts.map(start => {
            const first = Math.round(start * rate), end = first + length
            assert.ok(first >= 0 && length > 0 && end <= bytes / 4, 'Invalid take in ' + id)
            if (edgesOnly) return [samples(fd, first, 1)[0], samples(fd, end - 1, 1)[0]]
            return samples(fd, first, length)
          })
          yield { id, cue, takes }
        }
      } finally { closeSync(fd) }
    } finally { rmSync(dir, { recursive: true }) }
  }
}

function samples(fd, start, count) {
  const pcm = new Float32Array(count)
  for (let offset = 0; offset < pcm.byteLength;) {
    const read = readSync(fd, pcm, offset, pcm.byteLength - offset, start * 4 + offset)
    assert.ok(read > 0, 'Unexpected end of decoded sound')
    offset += read
  }
  return pcm
}

/** `core` may be an older copy of the bank, to compare with. */
export function inspect(core = 'assets/sound') {
  mkdirSync(output, { recursive: true })
  const results = {}, gallery = [], shots = {}, floors = {}
  for (const root of [core, ...readdirSync('maps').map(id => `maps/${id}/sound`).filter(existsSync)]) {
    for (const { id, cue, takes } of decoded(root)) {
      // Map packages can use the same local name, such as overtime.
      const key = root.startsWith('maps/') ? root.split('/')[1] + '/' + id : id
      results[key] = takes.map((pcm, n) => {
        const data = [pcm]
        const stats = measure(data)
        if (cue.loop) {
          let sum = 0
          for (let i = 1; i < pcm.length; i++) sum += (pcm[i] - pcm[i - 1]) ** 2
          stats.seamInRmsDeltas = rounded(Math.abs(pcm[0] - pcm.at(-1)) / Math.sqrt(sum / pcm.length))
        }
        if (id.endsWith('.fire')) (shots[id] ??= []).push(print(pcm))
        if (/^step\.\w+$/.test(id)) (floors[id] ??= []).push(print(pcm))
        if (shortlist.includes(id)) {
          // Share of the first 50 ms in sub, body, presence and air.
          const lanes = [[0, 210], [210, 900], [900, 3200], [3200, 16000]]
          const attack = [pcm.subarray(0, Math.round(.05 * rate))]
          const energy = lanes.map(([lo, hi]) => band(attack, 0, .05, lo, hi))
          const total = energy.reduce((a, b) => a + b, 0)
          stats.attack = energy.map(x => rounded(100 * x / total))
          stats.tail = rounded(db(band(data, .085, .135, 0, 16000) / total))
          if (!n) gallery.push({ name: id, data: image(data, 290, .34) })
        }
        return stats
      })
    }
  }
  writeFileSync(output + '/takes.json', JSON.stringify(results, null, 2))
  writeFileSync(output + '/identity.json', JSON.stringify({ tools: tell('Tools', shots), floors: tell('Floors', floors) }, null, 2))
  const rows = Object.values(results).flat()
  console.log(rows.length, 'decoded takes. Max peak', Math.max(...rows.map(s => s.peak)), 'dBFS. Largest loop seam',
    Math.max(...rows.map(s => s.seamInRmsDeltas ?? 0)), 'RMS first differences')
  console.table(Object.fromEntries(shortlist.map(id => [id, { ...results[id][0], attack: results[id][0].attack.join('/') }])))
  return gallery
}

export function masking(full, other, windows, lo, hi) {
  const target = full.map((ch, ear) => ch.map((value, i) => value - other[ear][i]))
  const dbByEar = target.map((ch, ear) => {
    let desired = 0, competing = 0
    for (const [a, b] of windows) {
      desired += band([ch], a, b, lo, hi)
      competing += band([other[ear]], a, b, lo, hi)
    }
    return rounded(db(desired) - db(competing))
  })
  return { windows, hz: [lo, hi], dbByEar, betterEar: Math.max(...dbByEar) }
}

export function image(data, width, length) {
  const height = 152
  const pixels = new Uint8Array(width * height)
  for (let x = 0; x < width; x++) {
    const bins = spectrum(data, Math.floor(x * length * rate / width) - size / 2)
    for (let y = 0; y < height; y++) {
      const bin = Math.round(64 * 160 ** ((height - y) / height) * size / rate)
      pixels[y * width + x] = Math.max(0, Math.min(255, (db(bins[bin]) + 77) * 4.12))
    }
  }
  return Buffer.from(pixels).toString('base64')
}

// Draw in the same headless browser as the render. No external fonts or images.
export function chart({ panels, fight, title }) {
  const width = fight ? 1240 : 290, height = 152, columns = fight ? 1 : 4
  const canvas = document.createElement('canvas')
  canvas.width = columns * (width + 51) + 32
  canvas.height = Math.ceil(panels.length / columns) * (height + 58) + 71
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#0c111b'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.font = 'bold 19px sans-serif'
  ctx.fillStyle = '#fff6dc'
  ctx.fillText(title ?? (fight ? 'Sluice   /   Eight runners in the pump hall' : 'Arena   /   Attack and decay after Opus'), 22, 30)
  ctx.fillStyle = '#abc1d5'
  ctx.font = '13px sans-serif'
  ctx.fillText('48 kHz     ·     1024-sample Hann     ·     logarithmic Hz     ·     dark blue −77 dB to yellow −15 dB', 22, 51)
  for (let j = 0; j < panels.length; j++) {
    const { name, data } = panels[j]
    const x = 52 + j % columns * (width + 51), y = 90 + Math.floor(j / columns) * (height + 58)
    const field = ctx.createImageData(width, height)
    const raw = atob(data)
    for (let i = 0; i < raw.length; i++) {
      const a = raw.charCodeAt(i) / 255
      field.data[i * 4] = 13 + 251 * a ** 2.2
      field.data[i * 4 + 1] = 21 + 226 * a
      field.data[i * 4 + 2] = 36 + 139 * Math.sin(a * 2.87)
      field.data[i * 4 + 3] = 255
    }
    ctx.putImageData(field, x, y)
    ctx.font = 'bold 14px sans-serif'
    ctx.fillStyle = '#fff6dc'
    ctx.fillText(name, x, y - 9)
    ctx.font = '11px sans-serif'
    ctx.fillStyle = '#abc1d5'
    for (const f of [100, 400, 1300, 3600, 9000]) {
      const h = Math.round(y + height * (1 - Math.log(f / 64) / Math.log(160)))
      ctx.fillText(String(f), x - 33, h + 4)
      ctx.fillStyle = '#ffffff19'
      ctx.fillRect(x, h, width, 1)
      ctx.fillStyle = '#abc1d5'
    }
    const seconds = panels[j].seconds
    const ticks = seconds ? Array.from({ length: 10 }, (_, i) => i * seconds * 100)
      : fight ? [0, 1000, 2000, 3000, 4000, 5000, 6000] : [0, 50, 150, 300]
    for (const ms of ticks) {
      const at = x + Math.round(ms * width / (seconds ? seconds * 1000 : fight ? 6400 : 340))
      ctx.fillText(seconds ? Math.round(ms) / 1000 + ' s' : ms + ' ms', at, y + height + 15)
      ctx.fillStyle = '#ffffff31'
      ctx.fillRect(at, y, 1, height)
      ctx.fillStyle = '#abc1d5'
    }
  }
  return canvas.toDataURL('image/png').split(',')[1]
}

if (process.argv[1]?.endsWith('analyse.mjs')) inspect(process.argv[2])
