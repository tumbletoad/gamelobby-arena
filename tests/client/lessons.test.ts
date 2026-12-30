// The one line on the second fire of a tool: once per match, in a quiet moment, and never to somebody who knows it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import type { Frame } from '../../src/net/client.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { Button, Tool, type EventBody, type Projectile, type Runner } from '../../src/sim/types.ts'
import { Page } from './page.ts'

const slots = ['Me', 'Rival'].map((name, i) => ({ id: name, name, team: -1, bot: i > 0 }))

function play(alt = 'Mouse2') {
  const root = new Page(), hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({ alt }), sound: true })
  const self = Object.assign(createRunner(0, -1), { alive: true, owned: 31, ammo: [0, 9, 110, 6, 5], health: 100 }), rival = Object.assign(createRunner(1, -1), { alive: true, x: 40 })
  const box = root.all('notice')[0]!, projectiles: Projectile[] = []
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
      const frame = { practice: false, self, authorityAlive: true, runners: [self, rival], dt: 1 / 60, time: clock, tick: clock * 120, liveFrom: 0, overAt: 0, outcome: null, phase: 'live', projectiles, items: [], space, state: {}, targets: [], points: [0, 0], teamPoints: [], tally: [0, 1].map(() => ({ kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0, best: 0 })), events: [], cues: [], net: { rttMs: 60, pending: 0, loss: 0 } } as unknown as Frame
      if (!i) for (const e of events) hud.event({ tick: 0, ...e }, frame)
      hud.update(frame, 0, false, { fps: 60, gpu: 0, backend: '', picture: true })
    }
    return shown.size ? [...box.children.map(node => node.textContent), box.own].join(' ') : ''
  }
  run(3)
  return { run, hud, projectiles, rival, space }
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
    assert.equal(run(5), '')
  }
  const { run } = play()
  assert.notEqual(run(0, { tool: Tool.breaker }, shot(6)), '', 'a shot far away does not matter')
})

test('An own fight comes first, but own shots end no line', () => {
  const { run } = play()
  assert.equal(run(1, { tool: Tool.arc }, hit(1, 0)), '')
  assert.notEqual(run(1.1), '')
  assert.notEqual(run(0, {}, hit(1, 0)), '')
})

test('Whoever uses it needs no line, before it or during it', () => {
  const fire = { slot: 0, type: 'fire', tool: Tool.breaker, alt: true } as const
  const before = play()
  before.run(0, {}, fire); before.run(0, { tether: true }); before.projectiles.push({ kind: 'slug', owner: 0 } as Projectile)
  before.run(0, { tether: false, tool: Tool.piledriver, toolWait: 9, held: Button.alt })
  before.projectiles.length = 0
  for (const [tool] of lines) assert.equal(before.run(4, { tool, toolWait: 0, held: 0 }), '')
  const during = play()
  assert.notEqual(during.run(1, { tool: Tool.breaker }), '')
  assert.equal(during.run(0, {}, fire), '')
  assert.notEqual(during.run(1, { tool: Tool.arc }), '')
  assert.equal(during.run(0, { tether: true }), '')
  assert.notEqual(during.run(1, { tether: false, tool: Tool.piledriver, held: Button.alt }), '', 'nothing of the own is in the air yet')
  during.projectiles.push({ kind: 'slug', owner: 0 } as Projectile)
  assert.equal(during.run(0), '')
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
