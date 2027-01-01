// The end of a match: the last blow stays in sight for a second, then the results come. Only the display waits.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import type { Frame } from '../../src/net/client.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { Page } from './page.ts'

/** Pictures a second. All their times are exact. */
const rate = 64
/** The end comes in the picture of this second. */
const end = 11

/** Plays pictures around the end of a match that the own blow decides, or that of the rival. `keys` says when somebody holds the key for the scores. */
function finish({ alive = true, motion = true, keys = (_time: number): boolean => false } = {}) {
  const root = new Page(), slots = ['Me', 'Flint'].map((name, i) => ({ id: name, name, team: -1, bot: i > 0 }))
  const hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({ motion }), sound: true })
  const box = root.all('hud')[0]!, table = root.all('table')[0]!, score = root.all('score')[0]!
  let fades = 0
  table.animate = () => { fades++; return { cancel() {} } }
  const seen: { time: number; table: string; results: boolean; score: string }[] = []
  for (let i = -rate; i <= 3 * rate; i++) {
    const time = end + i / rate, over = i >= 0, points = !over ? [2, 2] : alive ? [3, 2] : [2, 3]
    const self = Object.assign(createRunner(0, -1), { alive: alive || !over, owned: 31, ammo: [0, 9, 110, 6, 5], health: 100 }), rival = Object.assign(createRunner(1, -1), { alive: !alive || !over })
    hud.update({
      practice: false, self, authorityAlive: self.alive, runners: [self, rival], dt: 1 / rate, time, tick: time * 120, liveFrom: 0, overAt: over ? end * 120 : 0, outcome: over ? { winner: alive ? 0 : 1 } : null, phase: over ? 'over' : 'live',
      projectiles: [], items: [], space: { sees: () => true }, state: {}, targets: [], score: { goal: 3, unit: 'kills' }, points, teamPoints: [], tally: points.map(kills => ({ kills, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0, best: 0 })), events: [], cues: [], net: { rttMs: 60, pending: 0, loss: 0 },
    } as unknown as Frame, 0, keys(time), { fps: 60, backend: '', picture: true })
    seen.push({ time, table: table.is('hidden') ? '' : table.children[0]!.textContent, results: box.is('results'), score: score.all('side').map(side => side.children[1]!.textContent).join(' ') })
  }
  /** What stands on the screen, each with the time from which on it does. */
  const turns = (what: 'table' | 'results' | 'score') => seen.filter((now, i) => i === 0 || now[what] !== seen[i - 1]![what]).map(now => [now.time - end, now[what]])
  return { turns, fades: () => fades }
}

test('The results come a second after the end, for whoever won and for whoever fell, and the score says it at once', () => {
  const won = finish(), fell = finish({ alive: false })
  assert.deepEqual(won.turns('table'), [[-1, ''], [1, 'Me wins Victory']])
  assert.deepEqual(fell.turns('table'), [[-1, ''], [1, 'Flint wins You came 2nd']])
  for (const { turns } of [won, fell]) assert.deepEqual(turns('results'), [[-1, false], [1, true]], 'what the results take away stays as long as they are not there')
  assert.deepEqual(won.turns('score'), [[-1, '2 2'], [0, '3 2']])
  assert.deepEqual(fell.turns('score'), [[-1, '2 2'], [0, '2 3']])
})

test('Whoever holds the key for the scores at the end, or presses it then, has the results at once, and they stay', () => {
  const held = finish({ keys: time => time >= end - 0.5 && time < end + 0.25 })
  assert.deepEqual(held.turns('table'), [[-1, ''], [-0.5, 'Scores '], [0, 'Me wins Victory']])
  assert.deepEqual(held.turns('results'), [[-1, false], [0, true]])
  const pressed = finish({ alive: false, keys: time => time >= end + 0.25 && time < end + 0.375 })
  assert.deepEqual(pressed.turns('table'), [[-1, ''], [0.25, 'Flint wins You came 2nd']])
  assert.deepEqual(pressed.turns('results'), [[-1, false], [0.25, true]])
  // Whoever let go before the end sees the last blow as everybody does.
  assert.deepEqual(finish({ keys: time => time < end - 0.5 }).turns('table'), [[-1, 'Scores '], [-0.5, ''], [1, 'Me wins Victory']])
})

test('The results fade in when they come by themselves, and stand there at once with less motion or with the key', () => {
  assert.deepEqual([finish().fades(), finish({ motion: false }).fades(), finish({ keys: time => time >= end + 0.25 }).fades()], [1, 0, 0])
})
