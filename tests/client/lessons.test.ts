// The one line on the second fire of a tool: in a quiet moment, until somebody has read it once in a match, and never to somebody who knows it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import { createLessons } from '../../src/hud/lessons.ts'
import { createClient, type Frame } from '../../src/net/client.ts'
import { capture, packSnapshot } from '../../src/net/snapshot.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { TICK, tools } from '../../src/sim/tuning.ts'
import { Button, Tool, toolNames, type EventBody, type Runner } from '../../src/sim/types.ts'
import { match } from '../net/match.ts'
import { course, pitchDegrees, press, put, start } from '../sim/yard.ts'
import { Page } from './page.ts'

const slots = ['Me', 'Rival'].map((name, i) => ({ id: name, name, team: -1, bot: i > 0 }))

function play(alt = 'Mouse2') {
  const root = new Page(), hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({ alt }), sound: true })
  const self = Object.assign(createRunner(0, -1), { alive: true, owned: 31, ammo: [0, 9, 110, 6, 5], health: 100 }), rival = Object.assign(createRunner(1, -1), { alive: true, x: 40 })
  const box = root.all('notice')[0]!
  const shown = new Set<object>()
  const space = { sees: () => true }
  let clock = 0
  box.animate = () => { const one = { cancel() { shown.delete(one) } }; shown.add(one); return one }
  hud.mouse('held')
  /** Plays on. Returns the line that stands there, or nothing. */
  function run(seconds: number, fields: Partial<Runner> = {}, ...events: ({ slot: number } & EventBody)[]) {
    Object.assign(self, fields)
    for (let i = 0; i < Math.max(1, Math.round(seconds * 60)); i++) {
      clock += 1 / 60
      const frame = { practice: false, self, authorityAlive: true, runners: [self, rival], dt: 1 / 60, time: clock, tick: clock * 120, liveFrom: 0, overAt: 0, outcome: null, phase: 'live', projectiles: [], items: [], space, state: {}, targets: [], points: [0, 0], teamPoints: [], tally: [0, 1].map(() => ({ kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0, best: 0 })), events: [], cues: [], net: { rttMs: 60, pending: 0, loss: 0 } } as unknown as Frame
      if (!i) for (const e of events) hud.event({ tick: 0, ...e }, frame)
      hud.update(frame, 0, false, { fps: 60, backend: '', picture: true })
    }
    return shown.size ? [...box.children.map(node => node.textContent), box.own].join(' ') : ''
  }
  run(3)
  return { run, hud, rival, space }
}
const hit = (slot: number, attacker: number) => ({ slot, type: 'hit', attacker, cause: 'riveter', amount: 16, shield: true, broke: false, head: false, x: 0, y: 1, z: 0 }) as const
const shot = (z: number) => ({ slot: 1, type: 'shot', tool: Tool.riveter, x: 40, y: 1, z, tx: -40, ty: 1, tz: z, surface: null, victim: -1, nx: 0, ny: 0, nz: 0 }) as const

const lines = [[Tool.breaker, 'Fire a bouncing shot'], [Tool.arc, 'Hold to grapple'], [Tool.piledriver, 'Burst your shot midair']] as const
for (const [tool, line] of lines) test(`${line}: for three seconds, once`, () => {
  const { run } = play()
  assert.equal(run(0, { tool, toolWait: 20 }), '', 'not before the tool is up')
  assert.equal(run(0, { toolWait: 0 }), `Right click ${line}`)
  assert.notEqual(run(2.8), '')
  assert.equal(run(0.3), '')
  assert.equal(run(0, { tool: Tool.riveter }), '')
  assert.equal(run(5, { tool }), '', 'only once')
})

test('The line names the bound key, and without a key there is no line', () => {
  assert.equal(play('KeyV').run(0, { tool: Tool.arc }), 'V Hold to grapple')
  assert.equal(play('').run(1, { tool: Tool.arc }), '')
})

test('Nobody reads while being shot at', () => {
  for (const event of [hit(0, 1), shot(1.5)]) {
    const { run } = play()
    assert.equal(run(1.9, { tool: Tool.breaker }, event), '')
    assert.notEqual(run(0.2), '', 'after two quiet seconds')
    assert.equal(run(0, {}, event), '', 'gone at once')
    assert.equal(run(1.9), '')
    assert.notEqual(run(0.2), '', 'back after two more quiet seconds')
    assert.notEqual(run(1), '')
    assert.equal(run(0, {}, event), '', 'gone at once')
    assert.equal(run(5), '', 'read by now')
  }
  const { run } = play()
  assert.notEqual(run(0, { tool: Tool.breaker }, shot(6)), '', 'a shot far away does not matter')
})

test('A line that nobody had time to read comes back with its full time. After a second it counts as read', () => {
  for (const [seconds, back] of [[0, true], [0.8, true], [1.5, false]] as const) {
    const { run } = play()
    assert.notEqual(run(seconds, { tool: Tool.arc }), '')
    assert.equal(run(0, { tool: Tool.riveter }), '', 'gone at once')
    assert.equal(run(0, { tool: Tool.arc }) !== '', back, `${seconds} s`)
    assert.equal(run(2.8) !== '', back, `${seconds} s`)
    assert.equal(run(4), '', 'and never again')
  }
  const { run } = play()
  assert.notEqual(run(0, { tool: Tool.arc }), '')
  assert.equal(run(0, { tool: Tool.riveter }), '')
  run(0, {}, { slot: 0, type: 'tether', on: true, x: 0, y: 0, z: 0 })
  assert.equal(run(4, { tool: Tool.arc }), '', 'used before it could come back')
})

test('An own fight comes first, but own shots end no line', () => {
  const { run } = play()
  assert.equal(run(1, { tool: Tool.arc }, hit(1, 0)), '')
  assert.notEqual(run(1.1), '')
  assert.notEqual(run(0, {}, hit(1, 0)), '')
})

test('Whoever uses it needs no line, before it or during it', () => {
  const fire = { slot: 0, type: 'fire', tool: Tool.breaker, alt: true } as const, hook = { slot: 0, type: 'tether', on: true, x: 0, y: 0, z: 0 } as const
  const before = play()
  before.run(0, {}, fire, hook); before.run(0, { setOff: true })
  for (const [tool] of lines) assert.equal(before.run(4, { tool, setOff: false }), '')
  const during = play()
  assert.notEqual(during.run(1, { tool: Tool.breaker }), '')
  assert.equal(during.run(0, {}, fire), '')
  assert.notEqual(during.run(1, { tool: Tool.arc }), '')
  assert.equal(during.run(0, {}, hook), '')
  assert.notEqual(during.run(1, { tool: Tool.piledriver }), '')
  assert.equal(during.run(0, { setOff: true }), '')
})

test('Nobody reads in front of an opponent', () => {
  const { run, rival, space } = play()
  rival.x = 20
  assert.equal(run(1, { tool: Tool.arc }), '')
  space.sees = () => false
  assert.notEqual(run(0), '', 'who stands behind a wall does not matter')
})

test('A notice goes first', () => {
  const { run, hud } = play()
  hud.say('Something else', 1000)
  assert.match(run(0.5, { tool: Tool.arc }), /^Something else/)
  assert.match(run(0.6), /Hold to grapple/)
  hud.say('Something else', 1000)
  assert.match(run(0.5), /^Something else/)
})

test('No line for the dead, for empty tools, or when the hands change', () => {
  const { run } = play()
  assert.equal(run(1, { tool: Tool.arc, alive: false }), '')
  assert.equal(run(1, { tool: Tool.arc, alive: true, ammo: [0, 9, 0, 6, 5] }), '')
  assert.notEqual(run(1, { tool: Tool.piledriver }), '')
  assert.equal(run(0, { tool: Tool.riveter }), '')
})

/** Plays the real client against a real host that answers 8 steps later, two steps per picture. Says which tool still needs its line afterwards, or -1. */
function learn(tool: number, up: number, buttons: (step: number) => number, first = 0): number {
  const host = start(), lag = 8
  host.tick = 600
  const r = put(host, 0, -40, 0, -40, { owned: 31, tool, toolNext: tool, ammo: [0, 9, 110, 6, 5] })
  put(host, 1, 50, 0, 50)
  const client = createClient({ map: course, match: match(2), selfId: 'p0', send() {} }), teacher = createLessons(0)
  // `first` moves the pictures by one step against the buttons.
  const at = (seq: number) => press({ seq, pitch: pitchDegrees(up), buttons: buttons(seq - first) })
  let seq = 0, needs = -1
  const input = { take: () => at(++seq) }
  for (let picture = 0; picture < 260; picture++) {
    const ack = Math.max(0, seq - lag) & ~1, now = picture * 2 * 1000 / TICK
    while (host.tick < 600 + ack) host.step([at(host.tick - 599)])
    client.receive(packSnapshot({ ...capture(host), epoch: 1, visible: 3, ack }, 0, host.rules.fields), now)
    const frame = client.frame(now, input)!
    for (const e of frame.events) teacher.event(e, frame)
    // There is room for the line only at the end, when everything has come down.
    needs = teacher.update(frame, picture > 255)
  }
  assert.ok(r.alive && seq > 500)
  return needs
}
const during = (from: number, to: number, button: number) => (step: number) => step >= from && step < to ? button : 0
const both = (...parts: ((step: number) => number)[]) => (step: number) => parts.reduce((sum, part) => sum | part(step), 0)
const shoot = during(40, 42, Button.fire), arm = tools.piledriver.alt.arm

test('Whoever sets off a slug knows it, also when it is gone before the next picture', () => {
  for (const first of [0, 1]) {
    assert.equal(learn(Tool.piledriver, 60, shoot, first), Tool.piledriver, 'a shot alone teaches nothing')
    assert.equal(learn(Tool.piledriver, 60, both(shoot, during(80, 81, Button.alt)), first), -1)
    assert.equal(learn(Tool.piledriver, 60, both(shoot, during(44, 45, Button.alt)), first), -1, 'pressed before it was armed')
  }
})

test('Second fire without a burst teaches nothing', () => {
  assert.equal(learn(Tool.piledriver, 60, both(shoot, during(10, 400, Button.alt))), Tool.piledriver, 'held since before the shot')
  assert.equal(learn(Tool.piledriver, 60, during(80, 81, Button.alt)), Tool.piledriver, 'nothing in the air')
  assert.equal(learn(Tool.piledriver, -60, both(shoot, during(43, 44, Button.alt))), Tool.piledriver, `it hit the floor within ${arm} steps, before it was armed`)
})

test('The bouncing shot and the grapple count when they happen, however short', () => {
  for (const first of [0, 1]) {
    assert.equal(learn(Tool.arc, -45, during(40, 41, Button.alt), first), -1, 'one step on the line')
    assert.equal(learn(Tool.arc, 60, during(40, 60, Button.alt), first), Tool.arc, 'nothing to hold on to')
    assert.equal(learn(Tool.breaker, 60, both(shoot, during(60, 100, Button.alt)), first), Tool.breaker, `the ${toolNames[Tool.breaker]} was not ready`)
    assert.equal(learn(Tool.breaker, 60, during(40, 41, Button.alt), first), -1)
  }
})

test('No snapshot carries what only the own screen needs', () => {
  const host = start(), r = put(host, 0, 0, 0, 0), pack = () => packSnapshot({ ...capture(host), epoch: 1, visible: 3 }, 0, host.rules.fields)
  const before = pack()
  r.setOff = true
  assert.deepEqual(pack(), before)
})
