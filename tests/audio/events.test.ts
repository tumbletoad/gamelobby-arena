import { strict as assert } from 'node:assert'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { createHearing, type HearingView, type Params } from '../../src/audio/index.ts'
import { attenuation, doppler } from '../../src/audio/mix.ts'
import { Tool, toolNames, feats } from '../../src/sim/types.ts'
import { items, move, steps, tools } from '../../src/sim/tuning.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { landingGain } from '../../src/audio/events.ts'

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
      hearing.hear({ slot: 1, tick: 4, type: 'hit', cause: 'riveter', amount: 10, attacker: 0, broke: false, head: false, shield: true,
        x: 0, y: 2, z: 3 }, view)
    }
    hearing.frame(view, .016)
  }
  hearing.hear({ slot: 0, tick: 10, type: 'hit', cause: 'riveter', attacker: 1, amount: 90, broke: false, head: true, shield: false,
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

test('only the attacker hears a run and its single feat, even if the victim is hidden', () => {
  const { calls, hearing, view } = recorder()
  view.runners = []
  for (const [i, feat] of feats.entries()) {
    const death = { slot: 1, tick: i * 120, type: 'death', attacker: 0, cause: 'ram', vx: 0, vy: 0, vz: 0, run: i + 1, feat } as const
    hearing.hear(death, view)
    hearing.hear({ ...death, attacker: 2 }, view)
  }
  assert.deepEqual(calls.map(c => c.id), feats.flatMap(f => ['eliminate', 'feat.' + f]))
  const runs = calls.filter(c => c.id === 'eliminate')
  for (const key of ['gain', 'pitch'] as const) {
    const values = runs.map(c => c.params![key]!)
    assert.ok(values.every((v, i) => !i || (i <= 5 ? v > values[i - 1] : v === values[5])))
  }
})

test('landing load rises through six metres, with quieter self feedback', () => {
  let previous = 0
  for (let h = 1; h <= 6; h++) {
    const speed = Math.sqrt(2 * move.gravity * h)
    const level = landingGain(speed, false)
    assert.ok(level > previous && level <= 1.1)
    assert.equal(landingGain(speed, true), level * .72)
    previous = level
  }
})

test('only repeated entries of the listener into water soften, then recover', () => {
  const { hearing, view, calls } = recorder()
  for (const [slot, tick, elapsed] of [[0, 0, 0], [1, 21, .175], [0, 69, .4], [0, 189, 1]]) {
    hearing.frame(view, elapsed)
    hearing.hear({ slot, tick, type: 'splash' }, view)
  }
  assert.deepEqual(calls.map(c => c.params?.gain), [.8, 1, .52, .8])
})

test('a rupture owns its attack and another runner keeps a full first bounce', () => {
  const { hearing, view, calls } = recorder()
  for (const [slot, tick] of [[0, 0], [0, 5], [1, 7], [0, 27]]) {
    hearing.hear({ slot, tick, type: 'bounce', kind: 'charge', surface: 'tile', x: 0, y: 1, z: 2, nx: 0, ny: 1, nz: 0 }, view)
  }
  assert.deepEqual(calls.filter(c => c.id === 'bounce.charge').map(c => c.params?.gain), [1, .48, 1, 1])
  calls.length = 0
  for (const tick of [0, 6, 12, 35]) {
    hearing.hear({ slot: 0, tick, type: 'hit', cause: 'riveter', amount: 20, attacker: 1, broke: tick === 12,
      head: false, shield: tick < 12, x: 0, y: 1, z: 2 }, view)
  }
  assert.deepEqual(calls.map(c => c.params?.gain), [1, .69, .33, 1])
  for (const slot of [0, 1]) hearing.hear({ type: 'shield-break', slot, tick: 45 }, view)
  assert.deepEqual(calls.slice(-2).map(c => c.params?.gain), [1, .76])
})

test('one latch leads the ready step even if automatic fire immediately resets the counter', () => {
  const { hearing, view, calls } = recorder()
  const r = view.body = createRunner(0, 0)
  r.alive = true
  for (const tool of [Tool.piledriver, Tool.breaker, Tool.plumbline] as const) {
    r.tool = tool
    const wait = tools[toolNames[tool]].wait
    for (const ammo of [1, 0]) {
      r.ammo[tool] = ammo
      for (let tick = 0; tick < wait; tick++) {
        r.ready[tool] = wait - tick
        hearing.frame(view, 1 / 120)
        if (calls.length) {
          assert.ok(ammo && tick === wait - steps(.1))
          assert.equal(calls.shift()!.id, toolNames[tool] + '.ready')
          assert.equal(calls.length, 0)
        } else assert.ok(!ammo || tick !== wait - steps(.1))
      }
    }
  }
})

test('coarse flight and beam reports expire and visibility starts a new stride', () => {
  const { hearing, runner, view, calls, active } = recorder()
  hearing.frame(view, .016)
  runner.x = 1.76
  hearing.frame(view, .21)
  const at = { x: 4, y: .4, z: 0 }
  hearing.cue({ ...at, id: 'fly.slug' })
  for (let i = 0; i < 4; i++) {
    hearing.cue({ ...at, id: 'arc.fire' })
    hearing.frame({ ...view, runners: [] }, .05)
  }
  assert.deepEqual([...active], ['fly.slug', 'beam'])
  hearing.cue({ ...at, id: 'step.concrete' })
  runner.x += .25
  hearing.frame(view, .04)
  runner.x += .99
  hearing.frame(view, .13)
  assert.equal(active.size, 0)
  assert.deepEqual(calls.map(c => c.id), ['arc.fire', 'step.concrete'])
  assert.equal(calls.at(-1)?.params?.obscured, true)
  runner.x += .99
  hearing.frame(view, .13)
  assert.equal(calls.at(-1)?.id, 'step.grate')
})

test('banks fit their packages and cover the simulation inventory', () => {
  for (const folder of ['assets/sound', ...readdirSync('maps').map(id => `maps/${id}/sound`).filter(existsSync)]) {
    const bytes = readdirSync(folder).filter(name => /\.(json|ogg)$/.test(name))
      .reduce((n, file) => n + statSync(folder + '/' + file).size, 0)
    assert.ok(bytes > 0 && bytes < (folder.startsWith('assets') ? 12e6 : 6e6))
  }
  const bank = JSON.parse(readFileSync('assets/sound/bank.json', 'utf8'))
  for (const feat of feats) assert.ok(bank['feat.' + feat].starts.length >= 4)
  for (const tool of toolNames) {
    for (const action of ['fire', 'alt', 'dry', 'raise']) assert.ok(bank[tool + '.' + action].starts.length >= 4)
  }
  for (const item in items) {
    if (item === 'radius') continue
    for (const action of ['pickup', 'return']) assert.ok(bank[action + '.' + item].starts.length >= 4)
  }
})
