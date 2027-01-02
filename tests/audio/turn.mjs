// Listens for clicks while the head turns fast beside a steady tone: node tests/audio/turn.mjs [folder of another engine]...
// A tone of 400 Hz has nothing above 3 kHz. What is there comes from jumps. Prints the strongest millisecond of it beside the tone, for a still head, a turn at 720 degrees a second and one jump by 120 degrees.
import { open, octave, rate } from './ears.mjs'

const ear = { x: 9, y: 1.62, z: 3 }, at = { x: 13, y: 1.5, z: 5 }, paths = {
  still: [{ t: 0, ...ear, yaw: 0 }],
  turn: [{ t: 0, ...ear, yaw: 0 }, { t: .2, ...ear, yaw: 0 }, { t: .7, ...ear, yaw: 360 }, { t: 9, ...ear, yaw: 360 }],
  jump: [{ t: 0, ...ear, yaw: -60 }, { t: .4, ...ear, yaw: -60 }, { t: .401, ...ear, yaw: 60 }, { t: 9, ...ear, yaw: 60 }],
}
for (const root of [...process.argv.slice(2), '.']) {
  const engine = await open(root)
  try {
    for (const headphones of [true, false]) {
      const out = []
      for (const [name, path] of Object.entries(paths)) {
        const { ears } = await engine.hear({ map: 'sluice', headphones, seconds: .85, path, tone: 400, sounds: [{ t: 0, id: 'explode.slug', at }] })
        // The start of the tone is a click of its own.
        const from = Math.round(.15 * rate), to = Math.round(.8 * rate), peak = Math.max(...ears.map(ear => ear.subarray(from, to).reduce((a, v) => Math.max(a, Math.abs(v)), 0)))
        const high = ears.map(ear => octave(ear, 6000, .9)), ms = rate / 1000
        let most = 0
        for (let i = from; i < to; i += ms) for (const ear of high) { let sum = 0; for (let k = i; k < i + ms; k++) sum += ear[k] ** 2; most = Math.max(most, sum / ms) }
        out.push(`${name} ${(10 * Math.log10(2 * most / peak ** 2)).toFixed(1)} dB`)
      }
      console.log(root.padEnd(12), headphones ? 'headphones' : 'speakers  ', out.join('   '))
    }
  } finally { await engine.close() }
}
