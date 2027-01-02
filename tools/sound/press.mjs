// A recorder flattens a shot: its front is cut off, and the room behind it comes up. Here each take gets back what a dry
// microphone close by would hear. The recording gives the grain, and the pressure of the front and of its echo off the ground is computed.
import { filter, rate } from './desk.mjs'

/** Milliseconds between which a plan holds, and the octaves it holds for. */
const times = [1, 2, 4, 8, 16, 32, 64, 130], octaves = [60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
/** Where the front is, in seconds: nothing before it, and recipes can start right at it. */
export const lead = .0013

/** `tip`: how high the edge of a push stands over its body. `wave`: pushes of the air as [ms behind the front, strength, ms until it turns]. `plan`: a row for each octave, with its level in dB in each stretch of time. */
const plans = {
  pistol: { wave: [[0, 1, .9], [4.6, .8, 1.3]], plan: [
    [-57, -44, -42, -41, -42, -55, -74], [-45, -31, -29, -31, -40, -62, -75], [-35, -21, -17, -21, -39, -58, -73],
    [-28, -13, -14, -24, -36, -57, -75], [-23, -12, -16, -22, -37, -56, -71], [-17, -13, -20, -24, -37, -54, -66],
    [-18, -22, -25, -29, -41, -56, -69], [-23, -28, -32, -34, -45, -59, -72], [-30, -37, -41, -45, -56, -69, -80]] },
  // The rod of air that a fast bullet drags along cracks a second time.
  crack: { wave: [[0, 1, 1], [4.2, .7, 1.6]], plan: [
    [-58, -41, -37, -35, -35, -50, -75], [-46, -28, -22, -24, -31, -54, -73], [-37, -19, -11, -14, -36, -56, -71],
    [-29, -12, -12, -17, -37, -57, -79], [-26, -13, -19, -25, -38, -59, -73], [-24, -18, -22, -29, -38, -59, -74],
    [-21, -26, -25, -32, -43, -60, -78], [-25, -29, -29, -36, -47, -67, -81], [-32, -37, -33, -42, -57, -76, -91]] },
  rifle: { wave: [[0, 1, 1.1], [3.8, 1, 1.5]], plan: [
    [-55, -41, -39, -37, -35, -49, -72], [-43, -28, -23, -25, -34, -58, -73], [-33, -19, -12, -14, -38, -54, -70],
    [-25, -12, -13, -21, -36, -57, -76], [-23, -11, -17, -25, -37, -58, -76], [-22, -18, -23, -28, -39, -57, -72],
    [-24, -23, -26, -32, -42, -57, -72], [-25, -28, -30, -38, -46, -60, -74], [-32, -38, -39, -46, -57, -71, -84]] },
  heavy: { tip: 2.5, wave: [[0, 1, 1.4], [3.9, 1, 2]], plan: [
    [-54, -35, -30, -28, -25, -37, -57], [-41, -24, -18, -21, -30, -51, -59], [-30, -18, -10, -10, -28, -42, -62],
    [-22, -12, -16, -17, -29, -49, -71], [-22, -9, -13, -22, -31, -50, -67], [-20, -14, -21, -22, -30, -49, -66],
    [-22, -18, -21, -25, -36, -52, -68], [-25, -25, -25, -30, -38, -55, -72], [-33, -35, -33, -37, -49, -65, -84]] },
  deep: { tip: 2.5, wave: [[0, 1, 3.4], [5, .9, 9]], plan: [
    [-52, -41, -26, -15, -14, -24, -53], [-40, -30, -17, -13, -25, -44, -51], [-30, -18, -11, -18, -37, -45, -54],
    [-23, -8, -10, -25, -35, -47, -56], [-22, -10, -23, -22, -30, -44, -46], [-20, -15, -26, -22, -33, -46, -50],
    [-22, -19, -28, -23, -34, -47, -54], [-24, -22, -32, -26, -37, -47, -58], [-30, -30, -41, -37, -45, -55, -66]] },
  shotgun: { tip: 2.5, wave: [[0, 1, 1.8], [5, .95, 2.6]], plan: [
    [-51, -35, -39, -31, -33, -44, -61], [-40, -26, -23, -21, -31, -53, -59], [-31, -15, -12, -12, -27, -48, -64],
    [-24, -12, -10, -16, -30, -48, -68], [-22, -13, -19, -19, -32, -48, -62], [-19, -12, -23, -21, -34, -47, -61],
    [-20, -15, -29, -25, -38, -53, -64], [-25, -21, -33, -31, -42, -54, -69], [-32, -30, -42, -39, -51, -63, -77]] },
  heel: { wave: [], plan: [
    [-45, -39, -32, -30, -30, -35, -42], [-34, -31, -25, -26, -37, -38, -48], [-26, -23, -25, -40, -42, -42, -54],
    [-20, -17, -29, -46, -43, -43, -56], [-14, -10, -25, -43, -41, -41, -56], [-20, -15, -26, -45, -44, -45, -58],
    [-28, -32, -43, -53, -54, -55, -66], [-38, -40, -49, -58, -60, -62, -70], [-52, -54, -61, -68, -70, -72, -80]] },
}

/** A wall of pressure that falls at once and swings a little below the stillness of the air. Most of its brightness is in the first tenth of a millisecond. */
function push(x, at, strength, turn, tip) {
  for (let i = Math.round(at * rate), n = i; i < x.length; i++) {
    const s = (i - n) * 1000 / rate / turn
    x[i] += strength * ((1 - s) * Math.exp(-1.4 * s) + tip * Math.exp((n - i) / 3))
  }
}

/** `x` begins `lead` before its front. `key` makes two cuts of one plan differ. */
export function press(x, name, key) {
  const { tip = 1, wave, plan } = plans[name]
  let seed = 2166136261
  for (const c of key) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619)
  const between = (lo, hi) => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
    return lo + (hi - lo) * (seed >>> 0) / 4294967296
  }
  for (let i = 0; i < 8; i++) between(0, 1)
  const loud = x.reduce((a, b) => Math.max(a, Math.abs(b)), 1e-9), mixed = Float64Array.from(x, v => v / loud)
  for (let i = 0; i < lead * rate; i++) mixed[i] = 0
  // The echo comes back from as far as the gun is high, so never at quite the same time.
  const size = between(.88, 1.14), pushes = wave.map(([at, strength, turn], i) => [lead + at / 1000 * (i ? between(.84, 1.16) : 1), strength, turn * size])
  for (const [at, strength, turn] of pushes) push(mixed, at, strength, turn, tip)

  const edge = times.map(ms => Math.round(ms * rate / 1000))
  const octave = (from, hz) => filter(filter(Float64Array.from(from), 'band', hz, 1.41), 'band', hz, 1.41)
  const bands = octaves.map(hz => octave(mixed, hz)), want = plan.map(row => { const lift = between(-2.5, 2.5); return row.map(db => db + lift + between(-1.5, 1.5)) })
  const lifts = want.map(row => row.map(() => 0))
  let sum = bands[0]
  // The stretches and the octaves run into each other, so what is still wrong is set right a few times.
  for (let turn = 0; turn < 5; turn++) {
    sum = new Float64Array(x.length)
    for (const [k, band] of bands.entries()) {
      for (let i = 0, j = 0; i < x.length; i++) {
        while (j < times.length - 3 && i > middle(j + 1)) j++
        const way = Math.min(1, Math.max(0, Math.log(Math.max(1, i) / middle(j)) / Math.log(middle(j + 1) / middle(j))))
        sum[i] += band[i] * 10 ** ((lifts[k][j] + (lifts[k][j + 1] - lifts[k][j]) * way) / 20)
      }
    }
    for (const [at, strength, length] of pushes) push(sum, at, strength, length, tip)
    // The ear and the microphone both round off the sharpest tip.
    const top = pushes.length ? tip > 1 ? 2 : 1.5 : sum.reduce((a, b) => Math.max(a, Math.abs(b)), 1e-9) / 2
    for (let i = 0; i < x.length; i++) sum[i] = top * Math.tanh(sum[i] / top)
    for (const [k, hz] of octaves.entries()) {
      const band = octave(sum, hz)
      for (const [j, db] of want[k].entries()) {
        const part = band.subarray(edge[j], edge[j + 1])
        if (part.length) lifts[k][j] = Math.max(-60, Math.min(40, lifts[k][j] + .8 * (db - 10 * Math.log10(part.reduce((a, b) => a + b * b, 1e-12) / part.length))))
      }
    }
  }
  return sum

  function middle(j) { return Math.sqrt(edge[j] * Math.min(edge[j + 1], x.length)) }
}
