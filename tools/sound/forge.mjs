// Mono pressure signal. Seconds, Hz and linear amplitude throughout.
// Every render gets its own random stream. Editing a cue cannot perturb the next one.
export const rate = 48000
const tau = 2 * Math.PI
const at = seconds => Math.round(seconds * rate)

export function forge(key, length, loop = false) {
  let seed = 2166136261
  for (const c of key) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619)
  function random() {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4294967296
  }
  const between = (lo, hi) => lo + (hi - lo) * random()
  const n = at(length)
  const overlap = loop ? at(Math.min(.25, length / 5)) : 0
  const samples = new Float64Array(n + overlap)
  const duration = samples.length / rate

  // Exponential relaxation of the striking tension plus a much slower drift under load.
  function mode(t, amp, hz, decay, rise = .0008, bend = 0, relax = .018, flutter = 0) {
    const start = at(t)
    const end = Math.min(samples.length, start + at(7 * decay + rise))
    const fall = Math.exp(-1 / (rate * decay))
    const attack = Math.exp(-1 / (rate * rise))
    const relaxRate = Math.exp(-1 / (rate * relax))
    const scale = tau * hz / rate
    const wobble = tau * between(.6, 4) / rate
    let phase = 0, fade = 1
    for (let i = start; i < end; i++) {
      phase += scale * (1 + bend + (flutter ? flutter * Math.sin(wobble * i) : 0))
      samples[i] += amp * (1 - fade) * Math.sin(phase)
      amp *= fall
      fade *= attack
      bend *= relaxRate
    }
  }

  // Constant-peak band-pass excited by turbulent air. Compensate for bandwidth
  // so a low thud and a narrow hiss take comparable level arguments.
  function air(t, amp, hz, q, decay, rise = .0007) {
    const w = tau * hz / rate
    const a = Math.sin(w) / (2 * q)
    const b = a / (1 + a)
    const c = 2 * Math.cos(w) / (1 + a)
    const d = (a - 1) / (a + 1)
    const start = at(t)
    const end = Math.min(samples.length, start + at(7 * decay + rise))
    const fall = Math.exp(-1 / (rate * decay))
    const attack = Math.exp(-1 / (rate * rise))
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, fade = 1
    amp *= Math.sqrt(1 / b)
    for (let i = start; i < end; i++) {
      const x = random() * 2 - 1
      const y = b * (x - x2) + c * y1 + d * y2
      samples[i] += y * amp * (1 - fade)
      x2 = x1
      x1 = x
      y2 = y1
      y1 = y
      amp *= fall
      fade *= attack
    }
  }

  // A struck plate or pipe. The high modes die first. Two slightly detuned
  // polarisations split the fundamental as the material cools.
  function strike(t, amp, hz, decay, ratios = [1, 1.57, 2.71, 4.12, 6.05], bend = .012) {
    hz *= between(.988, 1.012)
    for (const r of ratios) {
      if (hz * r > 15400) break
      const vol = amp * between(.79, 1.13) / r ** .86
      mode(t, vol, hz * r, decay / r ** .65, .00036, bend, .011)
      if (r === 1) mode(t, vol * .36, hz * 1.008, decay * .74, .001, bend)
    }
    air(t, amp * .55, Math.min(7800, 3 * hz), 1.4, .005)
  }

  // A cloud of short, progressively smaller collisions. For entrained water
  // bubbles the Minnaert frequency is about 3.26 / radius in metres.
  function grains(t, span, count, amp, hz, water = false) {
    for (let i = 0; i < count; i++) {
      const u = random()
      const onset = t + u * span
      const level = amp * between(.2, 1) * (1 - u * .77)
      if (water) {
        const radius = between(.0011, .0105) / (1 + u)
        mode(onset, level, 3.26 / radius, between(.004, .022), .001, -.32, .009)
      } else {
        const f = Math.min(13300, hz * between(.43, 2.28))
        air(onset, level, f, between(1.3, 5), between(.001, .009), .00025)
        mode(onset, level * .49, f, .003)
      }
    }
  }

  function finish(db, drive = 1.4) {
    // Remove subsonic energy, and leave the transients intact through a soft knee.
    let low = 0, peak = 0
    const lp = 1 - Math.exp(-tau * 36 / rate)
    for (let i = 0; i < samples.length; i++) {
      low += lp * (samples[i] - low)
      samples[i] -= low
      peak = Math.max(peak, Math.abs(samples[i]))
    }
    if (!peak || !Number.isFinite(peak)) throw Error('Invalid sample in ' + key)
    const pcm = new Float32Array(n)
    const window = at(.05)
    let energy = 0, maxEnergy = 0, ceiling = 0
    for (let i = 0; i < n; i++) {
      let x = samples[i]
      if (i < overlap) {
        const angle = Math.PI * .5 * i / overlap
        x = x * Math.sin(angle) + samples[i + n] * Math.cos(angle)
      }
      if (!loop) x *= Math.min(1, i / 16, (n - 1 - i) / at(.024))
      pcm[i] = Math.tanh(drive * x / peak)
      ceiling = Math.max(ceiling, Math.abs(pcm[i]))
      energy += pcm[i] ** 2 - (i >= window ? pcm[i - window] ** 2 : 0)
      maxEnergy = Math.max(maxEnergy, energy)
    }
    const gain = Math.min(.76 / ceiling, 10 ** (db / 20) / Math.sqrt(maxEnergy / window))
    for (let i = 0; i < n; i++) pcm[i] *= gain
    return pcm
  }
  return { mode, air, strike, grains, between, duration, finish }
}
