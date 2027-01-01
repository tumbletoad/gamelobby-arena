// No shader over the whole screen reads beside its texture, in any size of picture. The real engine draws on a device that draws nothing, and every read is worked out for every pixel.
import assert from 'node:assert/strict'
import { during, test } from './clock.ts'
import { open } from './device.ts'
import { watch } from './loads.ts'

const pictures = watch(), view = { x: 0, y: 2, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 }
const sizes = [[1, 1], [1, 2], [2, 1], [3, 3], [1279, 719], [1281, 721]] as const

test('Every pixel of every pass reads inside its textures, in small, odd and usual sizes', async t => {
  for (const kind of ['log', 'info', 'warn'] as const) t.mock.method(console, kind, () => {})
  const engine = await open(t, 'medium'), seen = new Set<string>(), beside: string[] = []
  let reads = 0
  for (const quality of ['ultra', 'low'] as const) {
    await during(engine.setQuality(quality))
    for (const [width, height] of sizes) {
      pictures.clear()
      engine.resize(width, height)
      assert.ok(engine.render(view, 1 / 60))
      for (const { name, target, textures, found } of pictures.values()) {
        seen.add(name)
        assert.ok(textures.split(',').includes(`${width}x${height}`) || /blur/.test(name), `${name} reads ${textures} for a picture of ${width} x ${height}`)
        reads += found.length * target.width * target.height
        for (const { text, outside, guessed } of found) if (outside) beside.push(`${name} at ${width} x ${height}: ${outside} of ${target.width * target.height} pixels ${guessed ? 'could ' : ''}read beside it with ${text}`)
      }
    }
  }
  assert.deepEqual(beside.slice(0, 8), [], `${beside.length} reads`)
  for (const name of ['Distance', 'Corners', 'Corners blur', 'Mirror', 'Mirror blur', 'Composite', 'Temporal', 'Output', 'Tone']) assert.ok(seen.has(name), `${name} was not drawn, only ${[...seen].join()}`)
  assert.ok(reads > 1e8, `${reads} reads`)
})
