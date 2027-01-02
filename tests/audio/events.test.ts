import { strict as assert } from 'node:assert'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { createHearing, type HearingView, type Params } from '../../src/audio/index.ts'
import { attenuation, doppler } from '../../src/audio/mix.ts'
import { Tool, toolNames, feats } from '../../src/sim/types.ts'
import { items, move, steps, tools } from '../../src/sim/tuning.ts'
import { createRunner } from '../../src/sim/runner.ts'
import type { Surface } from '../../src/sim/solids.ts'

function recorder() {
  const calls: { id: string; params?: Params }[] = []
  const active = new Set<string>(), places = new Set<Params['position']>()
  const hearing = createHearing({
    play(id, params) { calls.push({ id, params }) },
    loop(id) {
      active.add(id)
      return { update(params) { places.add(params.position) }, stop() { active.delete(id) } }
    },
  })
  const runner = { slot: 1, x: 0, y: 0, z: 0, vx: 8, vy: 0, vz: 0, grounded: true, alive: true,
    sliding: false, water: 0, surface: 'grate' as const, tether: false }
  const view: HearingView = { self: 0, runners: [runner] }
  return { calls, active, places, hearing, runner, view }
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

test('every landing is heard on one even curve, from a kerb to six metres', () => {
  const { calls, hearing, view } = recorder()
  // What the recipes give each of these, in LUFS of the loudest tenth of a second.
  const made: Record<string, number> = { 'land.iron': -13.5, gear: -23, 'gear.heavy': -18.5 }
  for (const slot of [1, 0]) {
    let before = -Infinity
    for (let speed = .7; speed <= 16; speed += .1) {
      hearing.hear({ slot, tick: 1, type: 'land', speed, surface: 'iron' }, view)
      const heard = calls.splice(0), sum = 10 * Math.log10(heard.reduce((n, c) => n + 10 ** (made[c.id] / 10) * c.params!.gain! ** 2, 0))
      assert.equal(heard[0].id, 'land.iron')
      assert.ok(sum > before && (before === -Infinity || sum - before < .3), `${speed.toFixed(1)} m/s: ${before} then ${sum}`)
      before = sum
    }
    assert.ok(before > -14 - (slot ? 0 : 4.5) && before < -12)
  }
  const fall = (speed: number) => { hearing.hear({ slot: 1, tick: 1, type: 'land', speed, surface: 'iron' }, view); return calls.splice(0)[0].params!.gain! }
  // The plain jump, 7.4 m/s, next to a step of the same runner.
  assert.ok(Math.abs(20 * Math.log10(fall(7.4)) + 15.3 - 13.5 - 20 * Math.log10(1.15)) < 3)
  assert.ok(fall(1) < fall(7.4) * .55, 'a kerb is soft')
})

test('a jump answers with the floor of the landing before it, also when no picture showed the runner there', () => {
  const { calls, hearing, view, runner } = recorder()
  const moving: { surface: Surface; grounded: boolean } = Object.assign(runner, { surface: 'iron' as Surface })
  hearing.frame(view, 1 / 60)
  moving.grounded = false
  hearing.frame(view, 1 / 60)
  hearing.hear({ slot: 1, tick: 5, type: 'land', speed: 7.4, surface: 'wood' }, view)
  hearing.hear({ slot: 1, tick: 6, type: 'jump' }, view)
  assert.deepEqual(calls.map(c => c.id), ['land.wood', 'step.wood', 'jump'])
})

test('hands take a ledge, not a stair, and whoever comes out of deep water drips once', () => {
  const { calls, hearing, view, runner } = recorder()
  hearing.hear({ slot: 1, tick: 1, type: 'step', rise: move.step }, view)
  hearing.hear({ slot: 1, tick: 2, type: 'step', rise: move.step + .1 }, view)
  hearing.hear({ slot: 5, tick: 2, type: 'step', rise: move.step + .1 }, view)
  assert.deepEqual(calls.splice(0).map(c => [c.id, c.params?.owner]), [['climb', 1]])
  runner.vx = 0
  for (const water of [0, 1, 0, 2, 1, 0, 0]) { runner.water = water; hearing.frame(view, 1 / 60) }
  assert.deepEqual(calls.map(c => c.id), ['emerge'])
})

test('lasting sounds stop when the news is old and start again with the next', () => {
  const { hearing, view, runner, active, places } = recorder()
  const own = { ...runner, slot: 0, x: 3, sliding: true }
  Object.assign(runner, { sliding: true, tether: true })
  view.runners = [runner, own]
  view.projectiles = [0, 1].map(owner => ({ id: owner, owner, kind: owner ? 'slug' : 'puck', index: 0, seq: 0, age: 0, bounces: 0, stuck: -1,
    x: 0, y: 1, z: 0, vx: 9, vy: 0, vz: 0, ox: 0, oy: 0, oz: 0 }))
  const all = ['grind.grate', 'tether', 'fly.slug', 'fly.puck']
  let now = 1000
  const pass = (seconds: number, here: number, there: number) => {
    for (let i = 0; i < seconds * 60; i++) {
      now += here
      // Without an answer the own moment wavers within a step.
      hearing.frame(Object.assign(view, { tick: now + (here ? 0 : i % 2 * .9), news: view.news! + there }), 1 / 60)
    }
  }
  view.news = 990
  pass(.5, 2, 2)
  assert.deepEqual(active, new Set(all))
  assert.equal(places.size, 5, 'a place for each loop of somebody else, none for the own, however long they last')
  pass(.06, 2, 0)
  assert.deepEqual(active, new Set(all), 'a few lost packets cut nothing off')
  own.sliding = false
  pass(.2, 2, 0)
  assert.deepEqual(active, new Set(['fly.puck']))
  pass(.05, 2, 2)
  assert.deepEqual(active, new Set(all))
  Object.assign(own, { sliding: true })
  runner.sliding = false
  pass(.05, 2, 2)
  assert.ok(active.has('grind.grate'))
  pass(.2, 0, 2)
  assert.deepEqual(active, new Set(['tether', 'fly.slug', 'fly.puck']))
  // The next match begins with an earlier moment.
  now = 10; view.news = 0
  pass(.05, 2, 2)
  assert.deepEqual(active, new Set(all))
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
    for (const action of ['fire', 'alt', 'raise']) assert.ok(bank[tool + '.' + action].starts.length >= 4)
    // Only the tether can find nothing to hold on to.
    assert.equal(tool + '.dry' in bank, tool === 'arc')
  }
  for (const item in items) {
    if (item === 'radius') continue
    for (const action of ['pickup', 'return']) assert.ok(bank[action + '.' + item].starts.length >= 4)
  }
})

test('a far shot has a report of its own, and the Arc carries no further than its beam', () => {
  const { hearing, view, runner, calls } = recorder()
  view.ear = { x: 0, y: 1.6, z: 0 }
  for (const x of [10, 40]) {
    runner.x = x
    for (const tool of [Tool.riveter, Tool.piledriver, Tool.arc]) hearing.hear({ slot: 1, tick: x, type: 'fire', tool, alt: false }, view)
    hearing.hear({ slot: 1, tick: x, type: 'explode', kind: 'slug', radius: 3, x, y: 0, z: 0 }, view)
    hearing.frame({ ...view, runners: [] }, .2)
    hearing.cue({ id: 'plumbline.fire', x, y: 1, z: 0 })
  }
  assert.deepEqual(calls.map(c => c.id), ['riveter.fire', 'piledriver.fire', 'arc.fire', 'explode.slug', 'plumbline.fire',
    'riveter.far', 'piledriver.far', 'arc.fire', 'explode.slug.far', 'plumbline.far'])
})

const shot = { tick: 1, slot: 1, type: 'shot', tool: Tool.riveter, x: -20, y: 1.6, z: 1, tx: 30, ty: 1.6, tz: 1,
  surface: null, victim: -1, nx: 0, ny: 0, nz: 0 } as const

test('a shot past the head is a near miss at the closest point, a hit or an own shot is not', () => {
  const { hearing, view, calls } = recorder()
  view.ear = { x: 0, y: 1.6, z: 0 }
  const wait = () => { for (let i = 0; i < 6; i++) hearing.frame(view, 1 / 60) }
  hearing.hear(shot, view)
  wait()
  assert.equal(calls[0].id, 'miss.rivet')
  assert.deepEqual(calls[0].params?.position, { x: 0, y: 1.6, z: 1 })
  for (const other of [{ slot: 0 }, { victim: 0 }, { z: 4, tz: 4 }, { tx: -4 }, { tool: Tool.arc }]) hearing.hear({ ...shot, ...other }, view)
  wait()
  assert.equal(calls.length, 1)
  hearing.hear({ ...shot, tool: Tool.plumbline, surface: 'iron' }, view)
  wait()
  assert.deepEqual(calls.slice(1).map(c => c.id), ['breach.iron', 'miss.rail'])
})

test('a near miss that still waits is not heard after the page was away, nor in the next life', () => {
  for (const end of ['rest', 'death', 'spawn', 'nothing'] as const) {
    const { hearing, view, calls } = recorder()
    view.ear = { x: 0, y: 1.6, z: 0 }
    hearing.hear(shot, view)
    hearing.frame(view, 1 / 60)
    if (end === 'rest') hearing.rest()
    if (end === 'death') hearing.hear({ slot: 0, tick: 2, type: 'death', attacker: 1, cause: 'plumbline', vx: 0, vy: 0, vz: 0, feat: null, run: 1 }, view)
    if (end === 'spawn') hearing.hear({ slot: 0, tick: 2, type: 'spawn', yaw: 0 }, view)
    for (let i = 0; i < 20; i++) hearing.frame(view, i ? 1 / 60 : 4)
    assert.equal(calls.filter(c => c.id === 'miss.rivet').length, end === 'nothing' ? 1 : 0, end)
  }
})

test('a shot passes the life in which it was fired, in whatever order the news of both comes', () => {
  const end = { slot: 0, tick: 600, type: 'death', attacker: 1, cause: 'plumbline', vx: 0, vy: 0, vz: 0, feat: null, run: 1 } as const
  const start = { slot: 0, tick: 600, type: 'spawn', yaw: 0 } as const, { tick: _, ...bare } = shot
  for (const turn of [end, start]) for (const pause of [0, 1, 2]) for (const late of [true, false]) {
    const { hearing, view, calls } = recorder()
    view.ear = { x: 0, y: 1.6, z: 0 }
    const fire = (tick: number) => hearing.hear({ ...bare, tick }, view), count = () => calls.filter(c => c.id === 'miss.rivet').length
    const play = (pictures: number) => { for (let i = 0; i < pictures; i++) hearing.frame(view, 1 / 120) }
    if (late) { hearing.hear(turn, view); play(pause) }
    for (const tick of [597, 603, 600, 599, 601]) fire(tick)
    if (!late) { play(pause); hearing.hear(turn, view) }
    play(20)
    assert.equal(count(), 2, `${turn.type}, ${late ? 'shots' : 'life'} last, ${pause} pictures apart`)
    // News of an earlier change that was lost on its way takes nothing back.
    fire(620)
    hearing.hear({ ...turn, tick: 590 }, view)
    fire(595)
    play(20)
    assert.equal(count(), 3)
  }
})

test('a near miss gives the hit forty milliseconds from the picture that heard the shot, however long a picture lasts', () => {
  for (const dt of [1 / 144, 1 / 60, 1 / 30, .05, .2]) {
    const { hearing, view, calls } = recorder()
    view.ear = { x: 0, y: 1.6, z: 0 }
    hearing.hear(shot, view)
    hearing.frame(view, dt)
    assert.equal(calls.length, 0, `${dt} s: the time before the shot does not count`)
    let waited = 0
    while (!calls.length) { hearing.frame(view, dt); waited += dt }
    assert.equal(calls[0].id, 'miss.rivet')
    assert.ok(waited > .04 - 1e-9 && waited < .04 + dt + 1e-9, `${dt} s: ${waited}`)
  }
})

test('a rod through somebody else into the listener is a hit, in whatever order and picture the news comes', () => {
  const rod = { ...shot, tool: Tool.plumbline, victim: 2 } as const
  const hit = { slot: 0, tick: 1, type: 'hit', cause: 'plumbline', amount: 80, attacker: 1, broke: false, head: false, shield: true, x: 0, y: 1.2, z: 0 } as const
  for (const pause of [0, 1 / 60, .03]) for (const first of [rod, hit]) {
    const { hearing, view, calls } = recorder()
    view.ear = { x: 0, y: 1.6, z: 0 }
    const play = (seconds: number) => { for (let i = 0; i < Math.round(seconds * 120); i++) hearing.frame(view, 1 / 120) }
    hearing.hear(first, view)
    play(pause)
    hearing.hear(first === rod ? hit : rod, view)
    play(.1)
    assert.deepEqual(calls.map(c => c.id), ['shield.hit'], `${first.type} first, ${pause} s apart`)
    // Another shooter in the same step, and the next rod of the same one, do miss.
    hearing.hear({ ...rod, slot: 3 }, view)
    hearing.hear({ ...rod, tick: 2 }, view)
    play(.1)
    assert.deepEqual(calls.slice(1).map(c => c.id), ['miss.rail', 'miss.rail'])
  }
})

test('armour moves with the own steps and those close by, and slow steps are softer', () => {
  const { hearing, view, runner, calls } = recorder()
  const own = { ...runner, slot: 0, z: 2 }, walk = (speed: number) => {
    runner.vx = own.vx = speed
    for (let i = 0; i < 60; i++) { runner.x += speed / 60; own.x += speed / 60; hearing.frame(view, 1 / 60) }
    return new Set(calls.splice(0).map(c => c.id + c.params!.owner))
  }
  view.runners = [runner, own]
  view.ear = own
  assert.deepEqual(walk(8), new Set(['step.grate0', 'gear0', 'step.grate1', 'gear1']))
  runner.z = 14
  assert.deepEqual(walk(4), new Set(['step.grate.soft0', 'gear0', 'step.grate.soft1']))
})

test('a slide grinds on its floor until it ends, and the next jump leaves that floor', () => {
  const { hearing, view, runner, calls, active } = recorder()
  const moving: { surface: 'grate' | 'sand'; sliding: boolean } = Object.assign(runner, { sliding: true })
  hearing.frame(view, 1 / 60)
  assert.deepEqual([...active], ['grind.grate'])
  moving.surface = 'sand'
  hearing.frame(view, 1 / 60)
  assert.deepEqual([...active], ['grind.sand'])
  moving.sliding = false
  hearing.frame(view, 1 / 60)
  assert.equal(active.size, 0)
  hearing.hear({ slot: 1, tick: 9, type: 'jump' }, view)
  assert.deepEqual(calls.map(c => c.id), ['step.sand', 'jump'])
  moving.sliding = true
  hearing.frame(view, 1 / 60)
  hearing.frame({ ...view, runners: [] }, 1 / 60)
  assert.equal(active.size, 0)
})

test('a slide goes on over the floor it lands on', () => {
  const { hearing, view, runner, active } = recorder()
  const moving: { surface: Surface } = Object.assign(runner, { surface: 'iron' as Surface, sliding: true })
  hearing.frame(view, 1 / 60)
  assert.deepEqual([...active], ['grind.iron'])
  // Off the edge and down again within one picture: the landing is the first to know the other floor.
  moving.surface = 'wood'
  hearing.hear({ slot: 1, tick: 5, type: 'land', speed: 3, surface: 'wood' }, view)
  hearing.frame(view, 1 / 60)
  assert.deepEqual([...active], ['grind.wood'])
})

test('a landing takes the place of the step that was due', () => {
  const { hearing, view, runner, calls } = recorder()
  view.ear = { x: 2, y: 1.6, z: 2 }
  const run = (metres: number) => { runner.x += metres; hearing.frame(view, metres / 8) }
  run(0)
  for (let i = 0; i < 18; i++) run(.1)
  assert.equal(calls.length, 0, 'the step is due within a tenth of a metre')
  hearing.hear({ slot: 1, tick: 5, type: 'land', speed: 3, surface: 'grate' }, view)
  for (let i = 0; i < 18; i++) run(.1)
  assert.deepEqual(calls.map(c => c.id), ['land.grate', 'gear'])
  run(.1)
  assert.deepEqual(calls.slice(2).map(c => c.id), ['step.grate', 'gear'])
})

test('a new life starts dry, on its own floor and with a whole step', () => {
  const { hearing, view, runner, calls, active } = recorder()
  const moving: { surface: Surface } = Object.assign(runner, { surface: 'iron' as Surface })
  const go = (metres: number) => { runner.x += metres; hearing.frame(view, 1 / 60) }
  go(0)
  for (let i = 0; i < 14; i++) go(.13)
  Object.assign(runner, { sliding: true, tether: true })
  go(.01)
  runner.water = 2
  go(.01)
  assert.deepEqual([...active], ['tether'])
  // The same picture shows the next life, on dry wood.
  Object.assign(runner, { x: 40, sliding: false, tether: false, water: 0 })
  moving.surface = 'wood'
  hearing.hear({ slot: 1, tick: 9, type: 'spawn', yaw: 0 }, view)
  assert.equal(active.size, 0)
  hearing.hear({ slot: 1, tick: 9, type: 'jump' }, view)
  for (let i = 0; i < 14; i++) go(.13)
  assert.deepEqual(calls.map(c => c.id), ['spawn', 'step.wood', 'jump'])
})

test('a swimmer who is set elsewhere without a spawn does not climb out of the water there', () => {
  const { hearing, view, runner, calls } = recorder()
  runner.water = 2
  hearing.frame(view, 1 / 60)
  Object.assign(runner, { x: 30, water: 0 })
  hearing.frame(view, 1 / 60)
  assert.deepEqual(calls, [])
})

test('a page that is put away is silent, and hears on what still lasts', () => {
  const { hearing, view, runner, active } = recorder()
  Object.assign(runner, { sliding: true, tether: true, vx: 14 })
  const own = { ...runner, slot: 0, sliding: false, tether: false }
  view.runners = [runner, own]
  view.projectiles = [{ id: 1, owner: 1, kind: 'puck', index: 0, seq: 0, age: 0, bounces: 0, stuck: -1, x: 0, y: 1, z: 0, vx: 9, vy: 0, vz: 0, ox: 0, oy: 0, oz: 0 }]
  hearing.cue({ id: 'fly.slug', x: 30, y: 1, z: 0 })
  hearing.hear({ slot: 1, tick: 1, type: 'fire', tool: Tool.arc, alt: false }, view)
  hearing.frame(view, 1 / 60)
  const all = ['fly.slug', 'beam', 'grind.grate', 'tether', 'rush', 'fly.puck']
  assert.deepEqual(active, new Set(all))
  hearing.rest()
  assert.equal(active.size, 0)
  hearing.frame(view, 1 / 60)
  assert.deepEqual(active, new Set(all.slice(2)))
})

test('every sound that an event can ask for is in the bank, and every recording has its papers', () => {
  const bank = JSON.parse(readFileSync('assets/sound/bank.json', 'utf8'))
  const floors = ['concrete', 'tile', 'iron', 'grate', 'stone', 'sand', 'wood', 'glass', 'rubber'] satisfies Surface[]
  for (const floor of [...floors, 'water']) for (const id of ['step.', 'land.', 'slide.', 'kick.', 'grind.']) assert.ok(bank[id + floor], id + floor)
  for (const floor of floors) for (const id of ['impact.' + floor, 'breach.' + floor, `step.${floor}.soft`]) assert.ok(bank[id], id)
  for (const tool of toolNames) if (tool !== 'arc') assert.ok(bank[tool + '.far'], tool)
  for (const kind of ['slug', 'charge', 'rivet']) assert.ok(bank[`explode.${kind}.far`], kind)
  for (const id of ['gear', 'gear.heavy', 'climb', 'emerge', 'miss.rivet', 'miss.rail', 'jump']) assert.ok(bank[id].starts.length >= 4, id)

  const { sources, layers } = JSON.parse(readFileSync('tools/sound/layers/index.json', 'utf8'))
  const used = new Set(Object.values(layers as Record<string, [string][]>).flatMap(takes => takes.map(([id]) => id)))
  assert.deepEqual(new Set(Object.keys(sources)), used)
  for (const [id, source] of Object.entries<Record<string, string>>(sources)) {
    assert.equal(source.licence, 'CC0-1.0', id)
    assert.match(source.sha256, /^[0-9a-f]{64}$/, id)
    for (const key of ['title', 'author', 'page', 'url', 'proof', 'checked']) assert.ok(source[key], id + ' ' + key)
  }
  assert.deepEqual(new Set(readdirSync('tools/sound/layers').filter(f => f !== 'index.json')), new Set(Object.keys(layers).map(l => l + '.flac')))
})
