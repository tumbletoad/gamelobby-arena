import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { rate } from './forge.mjs'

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
  let peak = 0, power = 0, onset = Infinity, peakAt = 0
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
  return { peak: rounded(db(peak * peak)), rms: rounded(rms), crest: rounded(db(peak * peak) - rms),
    onset: rounded(1000 * onset / rate), peakAt: rounded(1000 * peakAt / rate) }
}

export const output = '.audit/sound'
export const shortlist = ['riveter.fire', 'breaker.fire', 'arc.fire', 'piledriver.fire', 'plumbline.fire',
  'confirm', 'head', 'step.concrete', 'step.grate', 'land.concrete', 'ram.surface', 'ram.runner',
  'shield.break', 'shield.return', 'explode.slug', 'eliminate']

export function inspect() {
  mkdirSync(output, { recursive: true })
  const results = {}, gallery = []
  for (const root of ['assets/sound', ...readdirSync('maps').map(id => `maps/${id}/sound`).filter(existsSync)]) {
    const index = JSON.parse(readFileSync(root + '/bank.json'))
    const files = {}
    for (const [id, cue] of Object.entries(index)) {
      if (!files[cue.file]) {
        const { stdout, status, stderr } = spawnSync('ffmpeg', ['-nostdin', '-loglevel', 'error',
          '-i', root + '/' + cue.file + '.ogg', '-f', 'f32le', '-ar', String(rate), '-ac', '1', 'pipe:1'],
        { maxBuffer: 96e6, windowsHide: true })
        assert.equal(status, 0, String(stderr))
        files[cue.file] = new Float32Array(stdout.buffer, stdout.byteOffset, stdout.byteLength / 4)
      }
      const all = files[cue.file]
      // Map packages can use the same local name, such as overtime.
      const key = root.startsWith('maps/') ? root.split('/')[1] + '/' + id : id
      results[key] = cue.starts.map(start => {
        const first = Math.round(start * rate)
        const pcm = all.subarray(first, first + Math.round(cue.length * rate))
        const data = [pcm]
        const stats = measure(data)
        if (cue.loop) {
          let sum = 0
          for (let i = 1; i < pcm.length; i++) sum += (pcm[i] - pcm[i - 1]) ** 2
          stats.seamInRmsDeltas = rounded(Math.abs(pcm[0] - pcm.at(-1)) / Math.sqrt(sum / pcm.length))
        }
        if (shortlist.includes(id)) {
          // Share of the first 50 ms in sub, body, presence and air.
          const lanes = [[0, 210], [210, 900], [900, 3200], [3200, 16000]]
          const attack = [pcm.subarray(0, Math.round(.05 * rate))]
          const energy = lanes.map(([lo, hi]) => band(attack, 0, .05, lo, hi))
          const total = energy.reduce((a, b) => a + b, 0)
          stats.attack = energy.map(x => rounded(100 * x / total))
          stats.tail = rounded(db(band(data, .085, .135, 0, 16000) / total))
          if (start === cue.starts[0]) gallery.push({ name: id, data: image(data, 290, .34) })
        }
        return stats
      })
    }
  }
  writeFileSync(output + '/takes.json', JSON.stringify(results, null, 2))
  // Hold one take out. Can a nearest-centroid check distinguish the main
  // tool attacks using only these four broad energy fractions?
  const shots = Object.entries(results).filter(([id]) => id.endsWith('.fire'))
  const classification = {}
  for (const [id, takes] of shots) {
    classification[id] = takes.map(take => {
      const distances = shots.map(([name, all]) => {
        const rest = all.filter(t => t !== take)
        const diff = take.attack.map((x, i) => x - rest.reduce((sum, t) => sum + t.attack[i], 0) / rest.length)
        return { name, distance: Math.hypot(...diff) }
      })
      return distances.sort((a, b) => a.distance - b.distance)[0].name
    })
  }
  writeFileSync(output + '/identity.json', JSON.stringify(classification, null, 2))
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
