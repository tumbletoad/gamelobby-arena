// The line under the heading of the score table: what gives points, in the words and with the numbers of the map.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import { createTable } from '../../src/hud/table.ts'
import type { ViewKit } from '../../src/map/view.ts'
import type { Frame } from '../../src/net/client.ts'
import * as counterweight from '../../maps/counterweight/panel.ts'
import * as winches from '../../maps/counterweight/sim.ts'
import * as heliostat from '../../maps/heliostat/panel.ts'
import * as light from '../../maps/heliostat/sim.ts'
import * as sluice from '../../maps/sluice/panel.ts'
import * as pumps from '../../maps/sluice/sim.ts'
import { Page } from './page.ts'

const maps: [string, (kit: ViewKit) => { earns: string }, typeof pumps.sim, Record<string, number>][] = [
  ['Sluice', sluice.createPanel, pumps.sim, pumps.worth],
  ['Heliostat', heliostat.createPanel, light.sim, light.worth],
  ['Counterweight', counterweight.createPanel, winches.sim, winches.worth],
]
const numbers = (text: string) => (text.match(/\d+/g) ?? []).map(Number).sort((a, b) => a - b)

test('Every map says what gives points, with all numbers of its rules and no others', () => {
  for (const [name, createPanel, { level }, worth] of maps) {
    const line = () => {
      const panel = Object.assign(new Page(), { querySelectorAll: () => Array.from({ length: 9 }, () => new Page()) })
      return createPanel({ panel, newsLine: () => () => () => {}, slot: 0, team: 0, names: ['Me', 'Flint'], colors: ['#888', '#c33'], level } as unknown as ViewKit).earns
    }
    const now = line(), real = { ...worth }
    assert.deepEqual(numbers(now), Object.values(real).sort((a, b) => a - b), `${name}: ${now}`)
    assert.doesNotMatch(now, /\b1 points|\b([2-9]|\d\d+) point\b/, now)
    assert.ok(now.length < 70, `${name} needs more than one line`)
    // Other rules, other line. So nobody wrote a number down a second time.
    try {
      Object.keys(worth).forEach((what, i) => { worth[what] = 41 + i })
      assert.deepEqual(numbers(line()), Object.values(worth), name)
    } finally { Object.assign(worth, real) }
  }
})

const slots = ['Me', 'Flint'].map((name, i) => ({ id: name, name, team: -1, bot: i > 0 }))
const options = { slots, self: 0, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({}), sound: true } as unknown as Parameters<typeof createHud>[1]
const frame = (phase: 'live' | 'over') => ({
  phase, time: 1, outcome: phase === 'over' ? { winner: 0 } : null, points: [6, 2], teamPoints: [], runners: [], tally: slots.map(() => ({ kills: 1, deaths: 0, damage: 0 })),
}) as unknown as Frame

test('The line stands between the heading and the columns, during the round and after it, and is not there when the map says nothing', () => {
  for (const phase of ['live', 'over'] as const) {
    const root = new Page(), table = createTable(root as never, options), silent = new Page()
    table.earns = 'A kill is 1 point'
    table.update(frame(phase), true)
    const lines = root.all('table')[0]!.children
    assert.equal(lines.length, 3)
    assert.ok(lines[1]!.is('earns'), phase)
    assert.equal(lines[1]!.textContent, 'A kill is 1 point')
    createTable(silent as never, options).update(frame(phase), true)
    assert.equal(silent.all('table')[0]!.children.length, 2)
  }
})
