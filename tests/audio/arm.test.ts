import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createArm, weight } from '../../src/audio/arm.ts'
import type { Params } from '../../src/audio/engine.ts'

function recorder() {
  const played: { id: string; params?: Params }[] = [], running = new Map<string, { pitch: number; gain: number }>()
  const arm = createArm({
    play(id, params) { played.push({ id, params: { ...params } }) },
    loop(id, first) {
      const set = (p?: Params) => running.set(id, { pitch: p?.pitch ?? 1, gain: p?.gain ?? 1 })
      assert.ok(!running.has(id), 'two loops of ' + id)
      set(first)
      return { update: set, stop() { running.delete(id) } }
    },
  }, 1)
  return { arm, played, running }
}
const place = { x: 4, y: 1, z: 0 }

test('a charge climbs evenly, marks full once and holds on under a growing strain', () => {
  for (const at of [undefined, place]) {
    const { arm, played, running } = recorder()
    const climb = []
    for (let i = 0; i < 20; i++) { arm.update(i / 20, 0, at); climb.push({ ...running.get('ram.charge')! }) }
    const step = Math.log2(climb[1].pitch / climb[0].pitch)
    assert.ok(step * 20 > 1, 'more than an octave from nothing to full')
    for (let i = 1; i < 20; i++) {
      assert.ok(Math.abs(Math.log2(climb[i].pitch / climb[i - 1].pitch) - step) < 1e-9)
      assert.ok(climb[i].gain > climb[i - 1].gain)
    }
    assert.equal(played.length, 0)
    arm.update(1, 0, at)
    const calm = { ...running.get('ram.hold')! }
    for (let i = 1; i <= 10; i++) arm.update(1, i / 10, at)
    assert.deepEqual(played.map(p => [p.id, p.params?.position]), [['ram.full', at]])
    assert.deepEqual([...running.keys()], ['ram.hold'])
    assert.ok(running.get('ram.hold')!.pitch > calm.pitch && running.get('ram.hold')!.gain > calm.gain)
  }
})

test('a charge that breaks off is silent in the same picture, and the next one climbs from the start', () => {
  const { arm, played, running } = recorder()
  for (const force of [.4, 1]) {
    arm.update(.1); arm.update(force)
    arm.update(undefined)
    assert.equal(running.size, 0)
  }
  assert.equal(played.length, 1)
  arm.update(0)
  assert.deepEqual([...running.keys()], ['ram.charge'])
  arm.stop()
  assert.equal(running.size, 0)
})

test('whoever comes into view with a full charge has passed the mark before', () => {
  const { arm, played, running } = recorder()
  arm.update(1, .5, place)
  assert.equal(played.length, 0)
  assert.deepEqual([...running.keys()], ['ram.hold'])
})

test('a blow grows with its charge without a step back, and each weight is recorded', () => {
  const bank = JSON.parse(readFileSync('assets/sound/bank.json', 'utf8'))
  let last = -Infinity
  for (let i = 0; i <= 300; i++) {
    const { id, gain, pitch } = weight(i / 300)
    // The recordings lie 2.5 dB apart.
    const level = 20 * Math.log10(gain) + 2.5 * +id.slice(1)
    assert.ok(level >= last - 1e-9 && level - last < .1 || i === 0, 'level at ' + i)
    assert.ok(pitch > .9 && pitch < 1.1)
    last = level
  }
  assert.deepEqual([weight(-1).id, weight(.5).id, weight(1).id, weight(2).id], ['.1', '.2', '.3', '.3'])
  for (const on of ['air', 'surface', 'runner', 'projectile', 'caught']) for (const n of [1, 2, 3]) assert.ok(bank[`ram.${on}.${n}`]?.starts.length >= 4, on + n)
  for (const id of ['ram.charge', 'ram.hold', 'finish.load']) assert.ok(bank[id]?.loop, id)
  for (const id of ['ram.arm', 'ram.full', 'ram.target', 'punch.air', 'punch.runner', 'punch.surface', 'finish.grab', 'finish.blow',
    'ram.gather.1', 'ram.gather.2', 'ram.gather.3', 'ram.gather.4']) assert.equal(bank[id]?.loop, false, id)
})
