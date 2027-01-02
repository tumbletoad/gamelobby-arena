// The crosshair tells when the trigger works. The rules of that are in tests/sim/ready.test.ts, this plays the display.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import { style } from '../../src/hud/style.ts'
import type { Frame } from '../../src/net/client.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { ram, tools, vitals } from '../../src/sim/tuning.ts'
import { Tool, type Runner } from '../../src/sim/types.ts'
import { Page } from './page.ts'

/** What the style says about a crosshair that waits. A dot alone has nothing beside it that could change, so it has a rule of its own. */
const waiting = [...style.matchAll(/^(.*\.waits\b[^{]*)\{(.*)\}/gm)].map(([, who, what]) => ({ who: who!.trim(), what: what!.trim() })).filter(({ who }) => !who.endsWith('.dot:only-child'))

function display() {
  const root = new Page(), slots = [{ id: 'Me', name: 'Me', team: -1, bot: false }]
  const hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888'], teamNames: [], preferences: readPreferences({}), sound: true })
  const self = Object.assign(createRunner(0, -1), { alive: true, owned: 31, ammo: [0, 9, 110, 6, 5], health: 100 }), aim = root.all('hud')[0]!.querySelector('.aim')
  /** Whether the crosshair is closed in the picture of this step. */
  const whole = (fields: Partial<Runner> = {}, tick = 1000, liveFrom = 0) => {
    Object.assign(self, fields)
    hud.update({ practice: false, self, authorityAlive: true, runners: [self], dt: 1 / 60, time: tick / 120, tick, liveFrom, overAt: 0, outcome: null, phase: tick > liveFrom ? 'live' : 'countdown', projectiles: [], items: [], space: { sees: () => true }, state: {}, targets: [], points: [0], teamPoints: [], tally: [{ kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0, best: 0 }], events: [], cues: [], net: { rttMs: 60, pending: 0, loss: 0 } } as unknown as Frame, 0, false, { fps: 60, backend: '', picture: true })
    return !aim.is('waits')
  }
  return Object.assign(whole, { health: root.all('health')[0]!, rams: () => !aim.querySelector('.ramming').is('wait') })
}

test('the crosshair is closed from the step in which the trigger works, and open before', () => {
  const whole = display()
  assert.equal(whole(), true)
  assert.equal(whole({ tool: Tool.breaker, toolNext: Tool.breaker, toolWait: tools.swap }), false, 'a change')
  assert.equal(whole({ toolWait: 2 }), false)
  assert.equal(whole({ toolWait: 1 }), true, 'a click now fires in the next step')
  assert.equal(whole({ toolWait: 0, ready: [0, 60, 0, 0, 0] }), false, 'after a shot')
  assert.equal(whole({ ready: [0, 1, 0, 0, 0] }), true)
  assert.equal(whole({ ammo: [0, 0, 110, 6, 5] }), false, 'an empty tool')
})

test('while it is open only its arms or its circle change, and the dot between them keeps its place, its size, its light and its dark rim', () => {
  assert.ok(waiting.length)
  for (const { who, what } of waiting) {
    assert.ok(who.endsWith('> :not(.dot)'), `${who} changes the dot as well`)
    assert.match(what, /^(scale|stroke-opacity): [\d.]+$/, `${who} changes more than the place and the light of a line`)
  }
})

test('while it is open its arms stand further out together with their dark rim, and only their line is dimmer', () => {
  const only = (name: string) => {
    const [rule, ...more] = waiting.filter(({ what }) => what.startsWith(name + ': '))
    assert.ok(rule && !more.length, `not exactly one rule for ${name}`)
    return { who: rule.who, much: Number(rule.what.split(': ')[1]) }
  }
  const out = only('scale'), dim = only('stroke-opacity')
  assert.equal(out.who, '.hud .waits :is(.edge, .cross) > :not(.dot)')
  assert.ok(out.much > 1, `${out.much}`)
  assert.equal(dim.who, '.hud .waits .cross > :not(.dot)')
  assert.ok(dim.much > 0.3 && dim.much < 0.8, `${dim.much}`)
})

test('it waits through the countdown and is closed with the word Go', () => {
  const whole = display()
  assert.equal(whole({}, 100, 480), false)
  assert.equal(whole({}, 479.9, 480), false)
  assert.equal(whole({}, 480, 480), true)
})

test('the arc of the Ram is full when the Ram works, not when somebody has pressed it early', () => {
  const whole = display()
  whole({ ramWait: ram.wait })
  assert.equal(whole.rams(), false)
  whole({ ramWait: ram.buffer, ramQueued: true })
  assert.equal(whole.rams(), false, 'pressed early')
  assert.equal(whole({ ramWait: 1 }), true, 'and it says nothing about the tool')
  assert.equal(whole.rams(), false)
  whole({ ramWait: 0, ramQueued: false })
  assert.equal(whole.rams(), true)
})

test('a shot on the shield, on the body and the one that breaks the shield each have their own mark, and the break stands alone', () => {
  const root = new Page(), slots = ['Me', 'Rival'].map(name => ({ id: name, name, team: -1, bot: false }))
  const hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({}), sound: true }), svg = root.all('hud')[0]!.querySelector('.aim')
  const marks = ['shield', 'hit', 'head', 'broke', 'kill'], running = new Map<string, number>()
  for (const id of marks) Object.assign(svg.querySelector('.' + id), {
    animate() { running.set(id, (running.get(id) ?? 0) + 1); return { cancel() {} } },
    getAnimations: () => Array.from({ length: running.get(id) ?? 0 }, () => ({ cancel() { running.delete(id) } })),
  })
  const runners = [0, 1].map(slot => Object.assign(createRunner(slot, -1), { alive: true }))
  const tell = (tick: number, fields: object) => { hud.event({ type: 'hit', tick, slot: 1, attacker: 0, cause: 'breaker', amount: 18, shield: false, broke: false, head: false, x: 0, y: 1, z: 0, ...fields } as never, { self: runners[0], runners, time: 1 } as never); return marks.filter(id => running.has(id)) }
  assert.deepEqual(tell(1, { shield: true, left: 4 }), ['shield'])
  running.clear()
  assert.deepEqual(tell(2, {}), ['hit'])
  running.clear()
  assert.deepEqual(tell(3, { head: true }), ['head'])
  // One blast: a fragment on the shield, one that breaks it, and one that goes on into the body.
  tell(4, { shield: true, left: 1 })
  assert.deepEqual(tell(4, { broke: true, through: 6 }), ['broke'])
  assert.deepEqual(tell(4, {}), ['broke'])
  assert.deepEqual(tell(5, {}), ['broke'], 'its pieces land in several steps')
  assert.deepEqual(tell(3, { shield: true, left: 1, cause: 'riveter' }), ['broke'], 'word of an earlier shot came late')
  assert.deepEqual(tell(20, {}), ['hit', 'broke'], 'the next shot is told again')
  running.clear()
  assert.deepEqual(tell(21, { slot: 0, attacker: 1, broke: true }), [], 'the own shield makes no mark')
})

test('the word of a break that comes after that of a piece of its blast still has its mark, and after that of the kill it has none', () => {
  const root = new Page(), slots = ['Me', 'Rival'].map(name => ({ id: name, name, team: -1, bot: false })), made: string[] = []
  const hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({}), sound: true }), svg = root.all('hud')[0]!.querySelector('.aim')
  for (const id of ['shield', 'hit', 'head', 'broke', 'kill']) Object.assign(svg.querySelector('.' + id), { animate() { made.push(id); return { cancel() {} } } })
  const runners = [0, 1].map(slot => Object.assign(createRunner(slot, -1), { alive: true }))
  const tell = (e: object) => hud.event({ slot: 1, attacker: 0, cause: 'breaker', amount: 18, shield: false, broke: false, head: false, x: 0, y: 1, z: 0, ...e } as never, { self: runners[0], runners, time: 1 } as never)
  tell({ type: 'hit', tick: 68 }); tell({ type: 'hit', tick: 67, broke: true }); tell({ type: 'hit', tick: 67 })
  assert.deepEqual(made.splice(0), ['hit', 'broke'])
  tell({ type: 'death', tick: 168, vx: 0, vy: 0, vz: 0, feat: null, run: 1 }); tell({ type: 'hit', tick: 168, broke: true }); tell({ type: 'hit', tick: 167, head: true })
  assert.deepEqual(made.splice(0), ['kill'], 'the kill says it alone')
  tell({ type: 'hit', tick: 184, shield: true })
  assert.deepEqual(made, ['shield'], 'the next shot is told again')
})

test('health is shown as a danger when a heavy hit ends it, and not yet after the most that a break lets through', () => {
  const whole = display(), danger = (health: number) => { whole({ health }); return whole.health.is('danger') }
  assert.deepEqual([vitals.health, vitals.health - vitals.through, vitals.faint + 1, vitals.faint, 1].map(danger), [false, false, false, true, true])
})
