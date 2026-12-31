// The score table: what gives points and what the number of a team counts, in the words of the map.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
import { steps } from '../../src/sim/tuning.ts'
import { Page } from './page.ts'

const maps: [string, (kit: ViewKit) => { earns: string; teamScoreLabel?: string }, typeof pumps.sim, Record<string, number>][] = [
  ['Sluice', sluice.createPanel, pumps.sim, pumps.worth],
  ['Heliostat', heliostat.createPanel, light.sim, light.worth],
  ['Counterweight', counterweight.createPanel, winches.sim, winches.worth],
]
/** The panel of a map without a screen, with its words. */
function words(createPanel: typeof maps[number][1], level: ViewKit['level']) {
  const panel = Object.assign(new Page(), { querySelectorAll: () => Array.from({ length: 9 }, () => new Page()) })
  return createPanel({ panel, newsLine: () => () => () => {}, slot: 0, team: 0, names: ['Me', 'Flint'], colors: ['#888', '#c33'], level } as unknown as ViewKit)
}
const numbers = (text: string) => (text.match(/\d+/g) ?? []).map(Number).sort((a, b) => a - b)

test('Every map says what gives points, with all numbers of its rules and no others', () => {
  for (const [name, createPanel, { level }, worth] of maps) {
    const line = () => words(createPanel, level).earns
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

test('The row of a team names what its number counts, and that number stands in no column', () => {
  const four = [0, 1, 2, 3].map(i => ({ id: `${i}`, name: `Runner ${i}`, team: i >> 1, bot: i > 0 }))
  const teams = { ...options, slots: four, colors: ['#e53', '#e53', '#39f', '#39f'], teamNames: ['Ember', 'Tide'] } as unknown as typeof options
  const cells = (label: string | undefined, phase: 'live' | 'over') => {
    const root = new Page(), table = createTable(root as never, teams)
    if (label) table.teamScoreLabel = label
    table.update({ ...frame(phase), points: [33, 2, 31, 22], teamPoints: [0, 102], tally: four.map(() => ({ kills: 1, deaths: 0, damage: 0 })) } as unknown as Frame, true)
    const rows = root.all('table')[0]!.children.at(-1)!.children
    for (const row of rows) assert.equal(row.children.length, phase === 'over' ? 5 : 4, 'every row has all columns')
    return rows.filter(row => row.is('total')).map(row => row.children.map(cell => cell.textContent.trim()))
  }
  const said = Object.fromEntries(maps.map(([name, createPanel, { level }]) => [name, words(createPanel, level).teamScoreLabel]))
  assert.deepEqual(said, { Sluice: 'Floods', Heliostat: undefined, Counterweight: 'Rounds won' })
  // The lobby shows the same word beside the result.
  const { maps: listed } = JSON.parse(readFileSync(new URL('../../game.json', import.meta.url), 'utf8')) as { maps: { name: string; teamScoreLabel?: string }[] }
  assert.deepEqual(Object.fromEntries(listed.map(map => [map.name, map.teamScoreLabel])), said)
  for (const phase of ['live', 'over'] as const) {
    const rest = phase === 'over' ? ['', '', '', ''] : ['', '', '']
    for (const label of [said.Sluice!, said.Counterweight!]) assert.deepEqual(cells(label, phase), [[`Ember ${label} 0`, ...rest], [`Tide ${label} 102`, ...rest]])
    // A map that says nothing keeps the number with the points.
    assert.deepEqual(cells(undefined, phase), [['Ember', '0', ...rest.slice(1)], ['Tide', '102', ...rest.slice(1)]])
  }
})

test('The sentence below the countdown is written once, and again when it or the key in it changes', () => {
  const root = new Page(), slots = [{ id: 'Me', name: 'Me', team: -1, bot: false }]
  const hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888'], teamNames: [], preferences: readPreferences({ ram: 'KeyV' }), sound: true })
  const note = root.all('count')[0]!.children[1]!, { replaceChildren } = note
  let written = 0
  note.replaceChildren = () => { written++; replaceChildren.call(note) }
  for (let i = 0; i < 60; i++) hud.goal = 'Open pumps with {ram}'
  assert.deepEqual([note.textContent, written], ['Open pumps with V', 1])
  hud.configure(readPreferences({ ram: 'KeyB' }))
  assert.equal(note.textContent, 'Open pumps with B')
  hud.goal = 'Climb'
  assert.deepEqual([note.textContent, written], ['Climb', 3])
})

test('Whoever comes back in the middle of a round finds the sentence of the map in the score table, with their key, and not after the end', () => {
  const root = new Page(), hud = createHud(root as never, { ...options, preferences: readPreferences({ ram: 'KeyV' }) })
  hud.goal = 'Open pumps with {ram}'
  hud.earns = 'A pump is 1 point'
  assert.equal(root.all('goal').length, 1)
  assert.equal(root.all('goal')[0]!.textContent, 'Open pumps with V')
  for (const [phase, first] of [['live', 'goal'], ['over', 'earns']] as const) {
    const parent = new Page(), own = createTable(parent as never, options)
    own.goal.textContent = 'Climb'; own.earns = 'A kill is 1 point'
    own.update(frame(phase), true)
    assert.ok(parent.all('table')[0]!.children[1]!.is(first), phase)
  }
})

test('Nothing with words stands below the open table. What it covers and nobody wants to miss is beside its title', () => {
  const root = new Page(), hud = createHud(root as never, options)
  const seen = (phase: string, wait: number, scores: boolean, self: object = {}) => {
    hud.update({
      ...frame('live'), phase, tick: 1200, liveFrom: 1200 + wait, net: { loss: 0, rttMs: 0, silentMs: 0 }, bodies: [], events: [], time: 1 + ++pictures,
      self: { alive: true, health: 100, shield: 100, shieldWait: 0, tool: 0, toolNext: 0, owned: 1, ammo: [0, 0, 0, 0, 0], charges: 0, respawnLeft: 0, x: 0, y: 0, z: 0, ...self },
    } as unknown as Frame, 0, scores, { fps: 60, backend: '', picture: true })
    return [root.all('hud')[0]!.is('reading'), root.all('table')[0]!.children[0]!.children[1]?.textContent.trim()]
  }
  let pictures = 0
  hud.goal = 'Open the pumps'
  assert.equal(seen('countdown', steps(4), false)[0], false)
  assert.ok(!root.all('count')[0]!.is('hidden'))
  assert.deepEqual(seen('countdown', steps(3.5), true), [true, 'Starts in 4'])
  assert.deepEqual(seen('live', 0, true), [true, ''])
  assert.deepEqual(seen('live', 0, true, { alive: false, respawnLeft: steps(1.2) }), [true, 'Back in 2'])
  // The next round is too far away for a number.
  assert.deepEqual(seen('live', 0, true, { alive: false, respawnLeft: steps(600) }), [true, ''])
  assert.deepEqual(seen('live', 0, false), [false, ''])
})

test('The end of a round is in the open table at once, with no countdown left beside the title', () => {
  const root = new Page(), table = createTable(root as never, options)
  const side = () => root.all('table')[0]!.children[0]!.children[1]!.textContent.trim()
  table.update(frame('live'), true, 'Back in 2')
  assert.equal(side(), 'Back in 2')
  table.update(frame('over'), true)
  assert.equal(side(), 'Victory')
})
