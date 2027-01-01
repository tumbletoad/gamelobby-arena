// The score at the top of the screen, for whoever plays alone against everybody.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createScore } from '../../src/hud/score.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { Page } from './page.ts'

/** So many steps the last word of the host is behind the own picture. */
const lag = TICK / 5
/** What the first of two reads at the top in one way to play, alone or in a team, so many seconds after the clock ran out: the clock, the goal, and how far both bars are. */
function top(way: object, teamNames: string[] = []) {
  const slots = ['Me', 'Flint'].map((name, i) => ({ id: name, name, team: teamNames.length ? i : -1, bot: i > 0 }))
  const root = new Page(), score = createScore(root as never, { slots, self: 0, colors: ['#888', '#c33'], teamNames } as never)
  return (seconds: number, sides: number[], more: object = {}) => {
    const tick = Math.round((600 + seconds) * TICK)
    score.update({ score: way, points: sides, teamPoints: teamNames.length ? sides : [], state: { end: 600 * TICK }, tick, phase: 'live', practice: false, overAt: 0, net: { serverTick: tick - lag }, ...more } as never)
    const [time, goal] = root.all('clock')[0]!.children
    return { time: time.textContent, goal: goal.is('hidden') ? '' : goal.textContent, bars: root.all('bar').map(bar => bar.children[0]!.style.transform) }
  }
}
const kills = { goal: 20, unit: 'kills', ends: 'end' }, light = { goal: 60, ends: 'end' }, teams = ['Ember', 'Tide']

test('Nobody has a place before the first point, and whoever shares one reads that', () => {
  const slots = ['Me', 'Flint', 'Ash'].map((name, i) => ({ id: name, name, team: -1, bot: i > 0 }))
  const root = new Page(), score = createScore(root as never, { slots, self: 0, colors: ['#888', '#c33', '#3c3'], teamNames: [] } as never)
  const label = (points: number[], practice = false) => {
    score.update({ score: { goal: 20 }, points, teamPoints: [], state: {}, tick: 0, phase: 'live', practice, overAt: 0 } as never)
    return root.all('own')[0]!.children[0]!.textContent
  }
  assert.deepEqual([[0, 0, 0], [3, 0, 0], [3, 3, 0], [3, 5, 3], [0, 5, 0], [3, 5, 1], [3, 5, 5]].map(points => label(points)),
    ['You', 'You, 1st', 'You, tied 1st', 'You, tied 2nd', 'You, tied 2nd', 'You, 2nd', 'You, 3rd'])
  assert.equal(label([3, 5, 5], true), 'You')
})

test('The clock stands at zero until the host is past the end too, and says overtime if the round is live then', () => {
  const ways: [way: object, names: string[]][] = [[kills, []], [kills, teams], [light, []]]
  for (const [way, names] of ways) {
    const read = top(way, names)
    assert.deepEqual([-61, -0.5, 0, 0.1, 0.2, 60].map(seconds => read(seconds, [31, 31]).time), ['1:01', '0:01', '0:00', '0:00', 'Overtime', 'Overtime'])
    assert.equal(top(way, names)(5, [31, 31], { net: { serverTick: 600 * TICK - 1 } }).time, '0:00', 'also when that word is late')
  }
})

test('Whoever gets the winning point in the last moment sees no overtime before it', () => {
  const ways: [way: object, names: string[], goal: string, unit: string][] = [[kills, [], 'First to 20 kills', 'kills'], [kills, teams, 'First to 20 kills', 'kills'], [light, [], 'First to 60', ''], [{ goal: 5, unit: 'rounds', ends: 'end' }, teams, 'First to 5 rounds', 'rounds']]
  for (const [way, names, aim, unit] of ways) {
    const read = top(way, names), before = read(0.1, [11, 11]), after = read(0.2, [12, 11], { phase: 'over', overAt: 600 * TICK })
    // The own picture is past the end, and the points in it are from before it.
    assert.deepEqual([before.time, before.goal], ['0:00', aim])
    assert.deepEqual([after.time, after.goal], ['0:00', unit])
  }
})

test('In Sluice and Counterweight the clock is that of a phase, so it never says overtime and the goal stays', () => {
  for (const unit of ['floods', 'rounds']) for (const sides of [[1, 1], [1, 0]]) {
    const read = top({ goal: 2, unit, ends: 'end' }, teams)
    for (const seconds of [0, 1, 60]) { const { time, goal } = read(seconds, sides); assert.deepEqual([time, goal], ['0:00', 'First to 2 ' + unit]) }
  }
})

test('The goal goes from the screen in the picture that says overtime and does not come back behind the results, where only its unit stands, and no bar runs over its end', () => {
  const read = top(kills), full = ['scaleX(1)', 'scaleX(1)']
  assert.deepEqual(read(-10, [5, 10]), { time: '0:10', goal: 'First to 20 kills', bars: ['scaleX(0.25)', 'scaleX(0.5)'] })
  assert.deepEqual(read(0.1, [20, 20]), { time: '0:00', goal: 'First to 20 kills', bars: full })
  assert.deepEqual(read(1, [22, 22]), { time: 'Overtime', goal: '', bars: full })
  assert.deepEqual(read(2, [23, 22], { phase: 'over', overAt: 602 * TICK }), { time: '0:00', goal: 'kills', bars: full })
  const early = top(kills)(-10, [20, 5], { phase: 'over', overAt: 590 * TICK })
  assert.deepEqual([early.time, early.goal], ['0:10', 'kills'], 'also when somebody gets there before the time is up')
})

test('Practice has a clock and asks for no kills, alone and with one team, and a map still asks for its own goal', () => {
  for (const teamNames of [[], teams]) {
    const slots = (teamNames.length ? ['Me', 'Flint'] : ['Me']).map(name => ({ id: name, name, team: teamNames.length ? 0 : -1, bot: false })), none = slots.map(() => 0)
    /** The clock at this step of a round of ten minutes, the small line below it, and whether there is a bar. */
    const read = (practice: boolean, way: object, tick = 0) => {
      const root = new Page()
      createScore(root as never, { slots, self: 0, colors: ['#888', '#888'], teamNames } as never)
        .update({ score: way, points: none, teamPoints: teamNames.map(() => 0), state: { end: 600 * TICK }, tick, phase: 'live', practice, overAt: 0, net: { serverTick: tick - lag } } as never)
      return [...root.all('clock')[0]!.children.map(node => node.textContent), root.all('bar').some(bar => !bar.is('hidden'))]
    }
    assert.deepEqual(read(true, kills), ['10:00', '', false])
    assert.deepEqual(read(true, kills, 600 * TICK + 1), ['0:00', '', false], 'the host ends it with its next word')
    assert.deepEqual(read(false, kills), ['10:00', 'First to 20 kills', true])
    assert.deepEqual(read(true, light), ['10:00', 'First to 60', true])
  }
})

test('A yard to practise in, which counts nothing, has no score on the screen', () => {
  const root = new Page(), score = createScore(root as never, { slots: [{ team: -1, name: 'Mika' }, { team: -1, name: 'Kettle' }], self: 0, colors: ['#fff', '#eee'], teamNames: [] } as never)
  const shown = (practice: boolean, way?: object) => {
    score.update({ score: way, points: [0, 0], teamPoints: [], state: {}, tick: 0, phase: 'live', practice, overAt: 0, net: { serverTick: 0 } } as never)
    return !root.all('score')[0]!.is('hidden')
  }
  assert.deepEqual([shown(true), shown(true, { goal: 20 }), shown(false)], [false, true, true])
})
