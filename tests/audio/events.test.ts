import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { createHearing, type HearingView, type Params } from '../../src/audio/index.ts'
import { attenuation, doppler } from '../../src/audio/mix.ts'
import { Tool, toolNames } from '../../src/sim/types.ts'
import { items } from '../../src/sim/tuning.ts'

function recorder() {
  const calls: { id: string; params?: Params }[] = []
  const active = new Set<string>()
  const hearing = createHearing({
    play(id, params) { calls.push({ id, params }) },
    loop(id) {
      active.add(id)
      return { update() {}, stop() { active.delete(id) } }
    },
  })
  const runner = { slot: 1, x: 0, y: 0, z: 0, vx: 8, vy: 0, vz: 0, grounded: true, alive: true,
    sliding: false, water: 0, surface: 'grate' as const, tether: false }
  const view: HearingView = { self: 0, runners: [runner] }
  return { calls, active, hearing, runner, view }
}

test('footfalls follow ground travel, ignore stair corrections, slides, teleports and air', () => {
  const { calls, hearing, runner, view } = recorder()
  const run = () => {
    for (let i = 0; i < 15; i++) { runner.x += .133; hearing.frame(view, 1 / 60) }
  }
  hearing.frame(view, 1 / 60)
  hearing.hear({ slot: 1, tick: 20, type: 'step', rise: .2 }, view)
  run()
  assert.equal(calls[0].params?.position?.x, runner.x)
  assert.ok(calls[0].params!.position!.y > runner.y)
  runner.x = 51
  hearing.frame(view, 1 / 60)
  runner.sliding = true
  run()
  runner.sliding = false
  runner.grounded = false
  run()
  runner.water = 2
  run(); run()
  assert.deepEqual(calls.map(c => c.id), ['step.grate', 'swim'])
})

test('salvo confirms once and only for the attacker, following aggregate damage', () => {
  const { calls, hearing, view } = recorder()
  for (const n of [1, 3, 9]) {
    for (let i = 0; i < n; i++) {
      hearing.hear({ slot: 1, tick: 4, type: 'hit', amount: 10, attacker: 0, head: false, shield: true,
        x: 0, y: 2, z: 3 }, view)
    }
    hearing.frame(view, .016)
  }
  hearing.hear({ slot: 0, tick: 10, type: 'hit', attacker: 1, amount: 90, head: true, shield: false,
    x: 4, y: 1, z: 0 }, view)
  hearing.frame(view, .016)
  assert.deepEqual(calls.filter(c => c.id === 'confirm' || c.id === 'head').map(c => c.params?.pitch), [.86, 1.07, 1.34])
  assert.equal(calls.at(-1)?.id, 'armour')
})

test('the Arc holds one beam across ticks and stops when the shooter disappears', () => {
  const { calls, active, hearing, view } = recorder()
  for (let i = 0; i < 7; i++) {
    hearing.hear({ slot: 1, tick: i * 6, type: 'fire', tool: Tool.arc, alt: false }, view)
    hearing.frame(view, .05)
  }
  assert.deepEqual([...active], ['beam'])
  assert.deepEqual(calls.map(c => c.id), ['arc.fire'])
  hearing.frame({ ...view, runners: [] }, .016)
  assert.equal(active.size, 0)
})

test('a machine carries across the map, a distant step fades, pitch follows closing speed', () => {
  assert.ok(attenuation('machine', 100) > 0)
  assert.ok(attenuation('feet', 4) > attenuation('feet', 12))
  assert.equal(attenuation('feet', 28), 0)
  const ear = { x: 0, y: 0, z: 0 }, source = { x: 0, y: 0, z: 26 }
  assert.ok(doppler(0, 0, -4, 4, source, ear) > 1)
  assert.ok(doppler(0, 0, 4, 4, source, ear) < 1)
  assert.equal(doppler(0, 0, 4, 4, source, source), 1)
})

test('banks fit their packages and cover the simulation inventory', () => {
  for (const folder of ['assets/sound', 'maps/sluice/sound', 'maps/heliostat/sound']) {
    const bytes = readdirSync(folder).filter(name => /\.(json|ogg)$/.test(name))
      .reduce((n, file) => n + statSync(folder + '/' + file).size, 0)
    assert.ok(bytes > 0 && bytes < (folder.startsWith('assets') ? 12e6 : 6e6))
  }
  const bank = JSON.parse(readFileSync('assets/sound/bank.json', 'utf8'))
  for (const tool of toolNames) {
    for (const action of ['fire', 'alt', 'dry', 'raise']) assert.ok(bank[tool + '.' + action].starts.length >= 4)
  }
  for (const item in items) {
    if (item === 'radius') continue
    for (const action of ['pickup', 'return']) assert.ok(bank[action + '.' + item].starts.length >= 4)
  }
})
