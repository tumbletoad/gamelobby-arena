// Looks at the hands as a player sees them: the tool is the star, the arm supports it, and the crosshair stays free.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toolNames } from '../../src/sim/types.ts'
import { hasArms, measure, openHands } from './picture.ts'

const skip = !hasArms, hands = skip ? null! : await openHands()
/** In a wide picture the hands keep their distance to the middle, so `left` is counted as on 16:9. */
const sizes = [[320, 180], [420, 180]] as const
const seen = ([w, h]: readonly [number, number]) => { const m = measure(hands.draw(w, h)); return { ...m, left: (m.left - 0.5) * (w / h) * 9 / 16 + 0.5 } }

const states: Record<string, [Record<string, unknown>, (time: number) => { yaw?: number; pitch?: number }]> = {
  standing: [{}, () => ({})], running: [{ vz: -8 }, () => ({})], sliding: [{ vz: -12, sliding: true }, () => ({})], falling: [{ vy: -14, grounded: false }, () => ({})],
  'looking up': [{}, () => ({ pitch: 1.4 })], 'looking down': [{}, () => ({ pitch: -1.4 })], turning: [{ vz: -8 }, t => ({ yaw: -t * 6 })],
}

for (const [slot, name] of toolNames.entries()) test(`${name}: the arm leaves the tool, its lights and the crosshair free`, { skip }, () => {
  for (const [state, [fields, look]] of Object.entries(states)) {
    hands.hold(slot)
    for (let i = 0; i < 40; i++) hands.run(1 / 121, fields, look(i / 120))
    for (const size of sizes) {
      const m = seen(size), where = `${name}, ${state}, ${size.join(' x ')}`
      assert.ok(m.top > 0.62, `${where}: reaches up to ${(m.top * 100).toFixed(0)}%`)
      assert.ok(m.left > 0.48, `${where}: reaches left to ${(m.left * 100).toFixed(0)}%`)
      assert.ok(m.closest / 2 > 0.12, `${where}: ${(m.closest * 50).toFixed(0)}% from the crosshair`)
      assert.ok(m.hidden < 0.15, `${where}: ${(m.hidden * 100).toFixed(0)}% of the tool is hidden`)
      assert.ok(m.covered < 0.1, `${where}: ${(m.covered * 100).toFixed(0)}% of its lights and gauges are hidden`)
      if (state === 'standing') assert.ok(m.charge > 0.02, `${where}: the gauge of the Ram is not readable`)
    }
  }
})

test('Shots, hard landings, the Ram and a thrown charge leave the crosshair free', { skip }, () => {
  const acts = [{ type: 'fire', alt: false }, { type: 'land', speed: 19 }, { type: 'ram', on: 'wall' }, { type: 'throw' }]
  for (const [slot, name] of toolNames.entries()) for (const act of acts) {
    hands.hold(slot)
    hands.event({ tool: slot, ...act })
    let closest = 1
    for (let i = 0; i < 30; i++) { hands.run(1 / 121); if (i % 4 === 3) closest = Math.min(closest, measure(hands.draw(320, 180)).closest / 2) }
    assert.ok(closest > 0.14, `${name}, ${act.type}: ${(closest * 100).toFixed(0)}% from the crosshair`)
  }
})

test('At rest the ammunition panel covers no gauge', { skip }, () => {
  for (const [slot, name] of toolNames.entries()) {
    hands.hold(slot)
    const end = hands.gauge(1280, 720)
    assert.ok(end < 1130, `${name}: its gauge reaches ${end.toFixed(0)} of 1280`)
  }
})

for (const [name, event] of [['Ram', { type: 'ram', on: 'air' }], ['throw', { type: 'throw' }]] as const) test(`The ${name} is over within a quarter of a second and leaves the crosshair free`, { skip }, () => {
  hands.hold(0)
  const rest = seen(sizes[0])
  hands.event(event)
  let away = 0
  for (let i = 0; i < 60; i++) {
    hands.run(1 / 121)
    const m = seen(sizes[0])
    if (m.left < rest.left - 0.06 || m.top < 0.62) away += 1 / 120
    assert.ok(m.closest / 2 > 0.1, `${(m.closest * 50).toFixed(0)}% from the crosshair`)
  }
  assert.ok(away > 0.05 && away <= 0.255, `takes ${away.toFixed(3)} s`)
})
