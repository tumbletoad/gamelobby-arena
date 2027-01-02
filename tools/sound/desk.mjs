// The desk on which a sound is laid together from recorded layers, pressure and air.
// Mono, 48 kHz. Times in seconds, levels in dB, pitch as a speed of the tape.
// Every take draws from its own random stream, so a change to one never moves another.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

export const rate = 48000
/** Silence behind every take in a file with layers. */
export const gap = .01
const tau = 2 * Math.PI
const at = seconds => Math.round(seconds * rate)
/** Seconds in which every take rises from silence: too short to soften an attack. */
const onset = .0005
export const gain = db => 10 ** (db / 20)

const index = JSON.parse(readFileSync('tools/sound/layers/index.json', 'utf8')).layers
const loaded = new Map()
function takes(name) {
  if (!loaded.has(name)) {
    if (!index[name]) throw Error('No layer ' + name)
    const { status, stdout, stderr } = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', `tools/sound/layers/${name}.flac`,
      '-f', 'f32le', 'pipe:1'], { maxBuffer: 1e9, windowsHide: true })
    if (status !== 0) throw Error('Cannot read the layer ' + name + ' ' + stderr)
    const all = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length))
    let start = 0
    loaded.set(name, index[name].map(([, , seconds]) => {
      const take = all.subarray(start, start + at(seconds))
      start += at(seconds) + at(gap)
      return take
    }))
  }
  return loaded.get(name)
}

/** Second-order filters after the audio EQ cookbook. `round` goes through a loop twice, so that it has no seam. */
export function filter(x, kind, hz, q = .71, db = 0, round = false) {
  const w = tau * Math.min(hz, rate * .47) / rate, c = Math.cos(w), a = Math.sin(w) / (2 * q), A = 10 ** (db / 40), r = 2 * Math.sqrt(A) * a
  const [b0, b1, b2, a0, a1, a2] = {
    low: [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a],
    high: [(1 + c) / 2, -1 - c, (1 + c) / 2, 1 + a, -2 * c, 1 - a],
    band: [a, 0, -a, 1 + a, -2 * c, 1 - a],
    bell: [1 + a * A, -2 * c, 1 - a * A, 1 + a / A, -2 * c, 1 - a / A],
    under: [A * (A + 1 - (A - 1) * c + r), 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - r), A + 1 + (A - 1) * c + r, -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - r],
    over: [A * (A + 1 + (A - 1) * c + r), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - r), A + 1 - (A - 1) * c + r, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - r],
  }[kind]
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let pass = round ? 0 : 1; pass < 2; pass++) {
    for (let i = 0; i < x.length; i++) {
      const y = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
      x2 = x1; x1 = x[i]; y2 = y1; y1 = y
      if (pass) x[i] = y
    }
  }
  return x
}

/** Loudest `seconds` of a signal, as an RMS value. */
function loudest(x, seconds) {
  const n = Math.min(x.length, at(seconds))
  let sum = 0, most = 0
  for (let i = 0; i < x.length; i++) {
    sum += x[i] ** 2 - (i >= n ? x[i - n] ** 2 : 0)
    most = Math.max(most, sum)
  }
  return Math.sqrt(most / n)
}
/** Loudness as an ear weighs it: the filter of ITU-R BS.1770 over the loudest tenth of a second. */
export function loudness(x) {
  const y = Float64Array.from(x)
  filter(y, 'over', 1682, .71, 4)
  filter(y, 'high', 38, .5)
  return 20 * Math.log10(loudest(y, Math.min(.1, x.length / rate)) + 1e-9) - .69
}

/** Follows the peaks: up at once, down with `release`. */
function envelope(x, release) {
  const fall = Math.exp(-1 / (rate * release)), e = new Float64Array(x.length)
  let now = 0
  for (let i = 0; i < x.length; i++) e[i] = now = Math.max(Math.abs(x[i]), now * fall)
  return e
}

export function desk(key, seconds, loop = false, n = 0) {
  let seed = 2166136261
  for (const c of key) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619)
  function random() {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4294967296
  }
  for (let i = 0; i < 8; i++) random()
  const between = (lo, hi) => lo + (hi - lo) * random()
  const size = at(seconds)
  const mix = new Float64Array(size)
  const used = new Map()

  /** Adds a part. In a loop what passes the end comes in again at the start. */
  function put(part, t, db, level = true) {
    const scale = gain(db) * (level ? .3 / (loudest(part, .01) + 1e-9) : 1), first = at(t)
    for (let i = 0; i < part.length; i++) {
      const k = first + i
      if (loop) mix[(k % size + size) % size] += part[i] * scale
      else if (k >= 0 && k < size) mix[k] += part[i] * scale
    }
  }

  function tape(source, pitch) {
    const out = new Float64Array(Math.floor((source.length - 3) / pitch))
    for (let i = 0; i < out.length; i++) {
      const p = i * pitch, k = Math.floor(p), f = p - k
      const a = source[k ? k - 1 : 0], b = source[k], c = source[k + 1], d = source[k + 2]
      out[i] = b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
    }
    return pitch > 1.2 ? filter(out, 'low', 20000 / pitch) : out
  }

  function shape(x, { high, low, bell, swell, fade, hold = 0, rise, drive, length }) {
    if (length) x = x.slice(0, at(length))
    if (high) filter(x, 'high', high)
    if (low) filter(x, 'low', low)
    if (bell) filter(x, 'bell', ...bell)
    if (swell) {
      // Lifts what follows the front of a close recording. The gas behind a shot is there, 30 dB down.
      const e = envelope(x, .008), top = e.reduce((a, b) => Math.max(a, b), 0)
      for (let i = 0; i < x.length; i++) x[i] *= Math.min(16, (e[i] / top + 1e-4) ** -swell)
    }
    if (drive) {
      const top = x.reduce((a, b) => Math.max(a, Math.abs(b)), 1e-9)
      for (let i = 0; i < x.length; i++) x[i] = Math.tanh(drive * x[i] / top)
    }
    const end = Math.min(at(.012), x.length)
    for (let i = 0; i < x.length; i++) {
      const t = i / rate
      if (fade && t > hold) x[i] *= Math.exp((hold - t) / fade)
      if (rise && t < rise) x[i] *= Math.sin(Math.PI / 2 * t / rise) ** 2
      if (x.length - i < end) x[i] *= (x.length - i) / end
    }
    return x
  }

  /** Two strikes of one kind, struck as one: peak on peak, each at its own speed. So no recording is ever heard alone. */
  function both(a, b) {
    const top = x => x.reduce((best, v, i) => Math.abs(v) > Math.abs(x[best]) ? i : best, 0)
    const shift = top(a) - top(b), from = Math.abs(shift) < at(.012) ? shift : 0
    const out = new Float64Array(Math.max(a.length, b.length + from)), scale = between(.66, .84)
    out.set(a)
    for (let i = Math.max(0, -from); i < b.length; i++) out[i + from] += b[i] * scale
    return out
  }

  /** A recorded take with a second one beneath it. Without `take` each variant gets others. */
  function lay(name, { at: t = 0, db = 0, pitch = 1, from = 0, take, ...rest } = {}) {
    const all = takes(name), turn = used.get(name) ?? 0
    used.set(name, turn + 1)
    const list = Array.isArray(take) ? take : take === undefined ? [...all.keys()] : [take]
    const k = take === undefined ? (n + turn * (1 + (all.length >> 1))) % all.length : (n + turn) % list.length
    const play = (i, speed) => tape(all[list[i % list.length]].subarray(at(from)), pitch * speed)
    const other = k + 1 + Math.floor(random() * (list.length - 1)), speed = between(.88, 1.14)
    const part = list.length > 1 ? both(play(k, 1), play(other, speed)) : play(k, 1)
    // A hand never lays two layers at exactly the same strength.
    put(shape(part, rest), t, db + between(-1.5, 1.5))
  }

  /** The push of the air itself. Falls from one pitch to another and is bent, so that small speakers show it too. */
  function thump({ at: t = 0, db = 0, from = 120, to = 50, slide = .03, fade = .07, rise = .0015, drive = 1.6 }) {
    const x = new Float64Array(at(fade * 7 + rise))
    let phase = 0
    for (let i = 0; i < x.length; i++) {
      const s = i / rate
      phase += tau * (to + (from - to) * Math.exp(-s / slide)) / rate
      x[i] = Math.tanh(drive * Math.sin(phase) * Math.min(1, s / rise) * Math.exp(-s / fade)) * Math.min(1, (x.length - i) / 480)
    }
    put(x, t, db)
  }

  /** Gas that leaves a hole: first bright, then dark, as its speed drops. */
  function gas({ at: t = 0, db = 0, bright = 6000, dark = 300, cool = .03, fade = .08, rise = .002, floor = 60 }) {
    const x = new Float64Array(at(fade * 6 + rise))
    let a = 0, b = 0, c = 0
    for (let i = 0; i < x.length; i++) {
      const s = i / rate, k = 1 - Math.exp(-tau * (dark + (bright - dark) * Math.exp(-s / cool)) / rate)
      a += k * (between(-1, 1) - a)
      b += k * (a - b)
      c += .00013 * floor * (b - c)
      x[i] = (b - c) * (s < rise ? s / rise : Math.exp((rise - s) / fade)) / Math.sqrt(k) * Math.min(1, (x.length - i) / 480)
    }
    put(x, t, db)
  }

  /** A narrow part of moving air. `sweep` moves its middle over the whole length. */
  function air({ at: t = 0, db = 0, hz = 800, sweep = 1, q = 1, length = .2, rise = .3, curve = 1 }) {
    const x = new Float64Array(at(length))
    let a = 0, b = 0
    for (let i = 0; i < x.length; i++) {
      const p = i / x.length, f = 2 * Math.sin(Math.PI * Math.min(7600, hz * sweep ** p) / rate)
      a += f * b
      b += f * (between(-1, 1) - a - b / q)
      x[i] = b * (p < rise ? Math.sin(Math.PI / 2 * p / rise) ** 2 : Math.cos(Math.PI / 2 * (p - rise) / (1 - rise)) ** (2 * curve))
    }
    put(x, t, db)
  }

  /**
   * Wind, from noise alone. A gust has a speed that wanders and never stands still. A wire or a gap sings in it, higher and much louder the faster it blows,
   * and a pipe or a chimney has notes of its own that the gust only wakes. `sings` and `moans` hold the pitch, the sharpness and the strength in dB of each.
   */
  function wind({ at: t = 0, db = 0, length = seconds, rise = .4, sings = [], moans = [], rush = -14 }) {
    const n = loop ? size : at(length), x = new Float64Array(n), noise = Float64Array.from({ length: n }, () => between(-1, 1))
    // Whole turns only, so that a loop closes.
    const waves = [1, 2, 3, 5, 8, 13, 21].map(k => [tau * k / n, between(0, tau), k ** -.6 * between(.7, 1.3)]), most = waves.reduce((sum, w) => sum + w[2], 0)
    const speed = i => {
      const p = i / n, wander = waves.reduce((sum, [w, turn, much]) => sum + much * Math.sin(w * i + turn), 0) / most
      return (loop ? .62 : p < rise ? Math.sin(Math.PI / 2 * p / rise) : Math.cos(Math.PI / 2 * (p - rise) / (1 - rise))) * (1 + .75 * wander)
    }
    const voices = [...sings.map(v => [...v, true]), ...moans.map(v => [...v, false]), [620, .5, rush, true]]
    for (const [hz, q, level, follows] of voices) {
      const part = new Float64Array(n), slow = between(.9, 1.1)
      let a = 0, b = 0
      for (let pass = loop ? 0 : 1; pass < 2; pass++) for (let i = 0; i < n; i++) {
        const v = Math.max(0, speed(i)), f = 2 * Math.sin(Math.PI * Math.min(7000, hz * slow * (follows ? .45 + .75 * v : 1 + .04 * v)) / rate)
        a += f * b
        b += f * (noise[i] - a - b / q)
        if (pass) part[i] = b * v ** (follows ? 2.6 : 1.8)
      }
      const even = gain(level) / (loudest(part, .1) + 1e-9)
      for (let i = 0; i < n; i++) x[i] += part[i] * even
    }
    put(x, t, db)
  }

  /** A struck piece of metal as a few partials, each with its own life. For notes, never for the body of a blow. */
  function tone({ at: t = 0, db = 0, hz = 440, fade = .2, parts = [1, 2.76, 5.4], rise = .002, dull = .9, bend = 0 }) {
    const x = new Float64Array(at(fade * 6))
    for (const [k, part] of parts.entries()) {
      if (hz * part > 15000) continue
      const life = fade / part ** dull, level = 1 / (1 + k * 1.6), turn = between(0, tau), off = between(.998, 1.002)
      let phase = turn
      for (let i = 0; i < x.length; i++) {
        const s = i / rate
        phase += tau * hz * part * off * (1 + bend * Math.exp(-s / .02)) / rate
        x[i] += level * Math.exp(-s / life) * (1 - Math.exp(-s / rise)) * Math.sin(phase)
      }
    }
    put(x, t, db)
  }

  /** An endless stretch of a recording: grains from random places, faded over each other. */
  function weave(name, { db = 0, pitch = 1, take = 0, grain = .12, high, low, bell, length = seconds, at: t = 0, rise, fade, hold } = {}) {
    const source = tape(takes(name)[take], pitch), step = at(grain), total = loop ? size : at(length)
    const count = Math.max(2, Math.round(total / step)), hop = total / count, wide = Math.ceil(hop * 2)
    const x = new Float64Array(total)
    for (let g = 0; g < count; g++) {
      const from = Math.floor(random() * Math.max(1, source.length - wide)), start = Math.round(g * hop)
      // Every grain gets the same strength, so that a pause in the recording leaves no hole.
      let power = 1e-9
      for (let i = 0; i < wide && from + i < source.length; i++) power += source[from + i] ** 2
      const even = Math.sqrt(wide / power)
      for (let i = 0; i < wide && from + i < source.length; i++) {
        const k = start + i
        if (!loop && k >= total) break
        x[k % total] += source[from + i] * even * Math.sin(Math.PI * i / wide)
      }
    }
    if (high) filter(x, 'high', high, .71, 0, loop)
    if (low) filter(x, 'low', low, .71, 0, loop)
    if (bell) filter(x, 'bell', ...bell, loop)
    put(loop ? x : shape(x, { rise, fade, hold }), t, db)
  }

  /** Multiplies the whole mix so far, for a beat or a swell inside a loop. */
  function ride(level) {
    for (let i = 0; i < size; i++) mix[i] *= level(i / rate)
  }
  function tune(kind, hz, q, db) { filter(mix, kind, hz, q, db, loop) }

  /** `level` is the loudness of the loudest tenth of a second. Peaks above the ceiling are first rounded, then held. */
  function finish(level, press = 1.5) {
    filter(mix, 'high', 30, .71, 0, loop)
    const top = mix.reduce((a, b) => Math.max(a, Math.abs(b)), 0)
    if (!(top > 0) || !Number.isFinite(top)) throw Error('Nothing on the desk for ' + key)
    for (let i = 0; i < size; i++) {
      if (!loop) mix[i] *= Math.min(1, (size - 1 - i) / at(Math.min(.06, seconds * .2)))
      mix[i] = Math.tanh(press * mix[i] / top)
    }
    const scale = gain(level - loudness(mix)), ceiling = .79, ahead = at(.0015), fall = Math.exp(-1 / (rate * .045))
    const pcm = new Float32Array(size)
    let hold = 1
    for (let pass = loop ? 0 : 1; pass < 2; pass++) {
      for (let i = 0; i < size; i++) {
        let need = 1
        for (let k = 0; k <= ahead; k += 2) {
          const x = Math.abs(mix[loop ? (i + k) % size : Math.min(size - 1, i + k)]) * scale
          if (x * need > ceiling) need = ceiling / x
        }
        hold = need < hold ? hold + (need - hold) * .12 : Math.min(need, 1 - (1 - hold) * fall)
        pcm[i] = Math.max(-ceiling, Math.min(ceiling, mix[i] * scale * hold))
      }
    }
    // Recordings are cut in the middle of a blow. From silence straight into that would click.
    if (!loop) for (let i = 0, n = at(onset); i < n; i++) pcm[i] *= .5 - .5 * Math.cos(Math.PI * i / n)
    return pcm
  }
  return { n, seconds, random, between, lay, thump, gas, air, wind, tone, weave, ride, tune, finish }
}
