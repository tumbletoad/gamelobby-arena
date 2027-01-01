// What the screen says in a round where only kills count. Few lines, each of them true, and none twice in a short time.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createKills } from '../../src/client/kills.ts'
import { news } from '../../src/hud/news.ts'
import { TICK } from '../../src/sim/tuning.ts'

const names = ['Me', 'Mika', 'Ash', 'Kettle', 'Quench', 'Bellows', 'Wicket', 'Gasket']

/** So many steps the last word of the host is behind the own picture. */
const lag = TICK / 5
/**
 * A round as one of its players reads and hears it, ten pictures a second. It begins `from` seconds after the start.
 * `at` is the step in which a line came, `gone` the one in which it was taken away, and `rang` the one with the sound of the last minute.
 */
function round({ team = -1, slot = 0, goal = 20, minutes = 10, from = 0, practice = false } = {}) {
  const points = names.map(() => 0), teamPoints = [0, 0], sides = team < 0 ? points : teamPoints
  const said: { at: number; message: string; about: number; leader: number; gone?: number }[] = [], heard: number[] = [], rang: number[] = []
  let tick = from * TICK, until = minutes * 60 * TICK
  const words = createKills({
    newsLine: () => (message, about = -1) => {
      const line: typeof said[number] = { at: tick, message, about, leader: sides.indexOf(Math.max(...sides)) }
      said.push(line)
      return () => { line.gone = tick }
    },
    audio: {
      score(now: number, ends: number, margin: number) {
        if (heard.at(-1) !== margin) heard.push(margin)
        // As the engine does it: once, when a minute or less is left.
        if (ends > now && ends - now <= 60 * TICK && !rang.length) rang.push(now)
      },
    } as never, slot, team, names, practice,
  })
  const picture = (phase: 'live' | 'over' = 'live') => { tick += TICK / 10; words.update({ points, teamPoints, state: { until }, tick, phase, net: { serverTick: tick - lag } }, goal) }
  const wait = (seconds: number) => { for (let i = 0; i < seconds * 10; i++) picture() }
  /** Each of these slots, or teams, takes somebody down, and then nothing happens for so many seconds. */
  const kill = (killers: number[], apart = 5) => { for (const side of killers) { sides[side]++; wait(apart) } }
  /** The first two take each other down in one step, with which both have the goal. The rules bring the end forward to that step. Returns when the next picture comes, the first to know of it. */
  const trade = () => { sides[0]++; sides[1]++; until = tick - lag; return tick + TICK / 10 }
  return { words, said, heard, rang, picture, wait, kill, trade, lines: () => said.map(({ message }) => message) }
}
const times = (count: number, ...sides: number[]) => Array.from({ length: count }, () => sides).flat()

test('Who of the others leads is no news. Only the end is', () => {
  const { said, heard, kill } = round()
  kill(times(14, 1, 2))
  assert.deepEqual(said, [])
  kill([1])
  assert.deepEqual(said.map(({ message, about }) => [message, about]), [['Mika needs 5 more', 1]])
  assert.deepEqual(heard, [0], 'whoever never led has lost nothing')
})

test('Alone one reads of the own lead when it comes and when it goes, and hears the same', () => {
  const { said, heard, kill, lines } = round()
  kill(times(4, 0))
  assert.deepEqual(lines(), [], 'the first good fight is no lead')
  kill([0])
  kill(times(5, 1))
  assert.deepEqual(lines(), ['You lead'], 'nobody leads while two are equal')
  kill([1])
  assert.deepEqual(lines(), ['You lead', 'Mika leads'])
  kill(times(7, 2))
  assert.equal(lines().length, 2, 'from one of the others to the next')
  kill(times(3, 0))
  assert.deepEqual(said.map(({ message, about }) => [message, about]), [['You lead', 0], ['Mika leads', 1], ['You lead', 0]])
  assert.deepEqual(heard, [0, 1, -1, 1])
})

test('In a close race the lead is told twice a minute at most, never when it is not true, and the last word is right', () => {
  const { said, kill, wait } = round({ goal: 50 })
  kill(times(13, 0, 1), 1)
  // The lead changes every six seconds.
  kill([1, 1, ...times(9, 0, 0, 0, 1, 1, 1)], 2)
  wait(31)
  assert.ok(said.length >= 3 && said.length <= 5, `${said.length} lines`)
  for (const [i, line] of said.entries()) {
    assert.equal(line.about, line.leader, line.message)
    const since = i ? (line.at - said[i - 1].at) / TICK : Infinity
    assert.ok(since >= 30, `${since} s`)
  }
  assert.equal(said.at(-1)!.message, 'Mika leads')
})

test('A team reads the same, about us and them, on both sides', () => {
  for (const own of [0, 1]) {
    const them = 1 - own, { said, kill } = round({ team: own, slot: own, goal: 40 })
    kill(times(10, own)); kill(times(11, them)); kill(times(25, own))
    assert.deepEqual(said.map(({ message, about }) => [message, about]), [['We lead', own], ['They lead', them], ['We lead', own], ['We need 5 more', own]])
    const other = round({ team: own, slot: own, goal: 40 })
    other.kill(times(35, them))
    assert.deepEqual(other.lines(), ['They need 5 more'])
  }
})

test('In a short round nobody hears of the last five kills, for they are half of it', () => {
  const { kill, lines } = round({ goal: 10 })
  kill(times(9, 0))
  assert.deepEqual(lines(), ['You lead'])
})

test('The last minute is told once, and overtime only when two are equal', () => {
  const alone = round({ minutes: 3 })
  alone.wait(240)
  // The own clock runs ahead of the host. The word comes when the host is there too and the round goes on.
  assert.deepEqual(alone.said.map(({ message, at }) => [message, at]), [['One minute left', 120 * TICK], ['Take the lead to win', 180 * TICK + lag]])
  const team = round({ minutes: 3, team: 1, slot: 1 })
  team.wait(240)
  assert.deepEqual(team.lines(), alone.lines())
  // The own clock is past the end, and the host has only not said yet that somebody won. They led for long, or got the point in the last moment.
  for (const early of [true, false]) {
    const won = round({ minutes: 3 })
    if (early) won.kill([2], 0)
    won.wait(180)
    won.picture()
    if (!early) won.kill([2], 0)
    won.picture('over')
    assert.deepEqual(won.lines(), ['One minute left'])
  }
})

test('The sound of the last minute comes with the line, and not to whoever comes later', () => {
  const { said, rang, wait } = round({ minutes: 3 })
  wait(200)
  assert.deepEqual(rang, [said[0].at])
  const late = round({ minutes: 3, from: 150 })
  late.wait(60)
  assert.deepEqual([late.lines(), late.rang], [['Take the lead to win'], []], 'they read the clock')
})

test('When two reach the goal at once overtime begins, long before the time is up and without a last minute', () => {
  for (const team of [-1, 0]) {
    const { said, rang, kill, trade, wait } = round({ team })
    kill(times(19, 0, 1), 1)
    const before = said.length, at = trade()
    wait(80)
    assert.deepEqual(said.slice(before).map(({ message, at }) => [message, at]), [['Take the lead to win', at]])
    assert.deepEqual(rang, [])
  }
  // The same while the word about the last minute still stands there.
  const { said, trade, wait, lines } = round({ goal: 1, minutes: 3 })
  wait(121)
  const at = trade()
  wait(2)
  assert.deepEqual(lines(), ['One minute left', 'Take the lead to win'])
  assert.deepEqual([said[0].gone, said[1].at], [at, at])
})

test('A line goes with the next picture when it stops being true, and what is still true stays', () => {
  const need = round()
  need.kill(times(14, 1))
  need.kill([1, 2], 1)
  assert.deepEqual(need.said.map(({ message, gone }) => [message, gone]), [['Mika needs 5 more', undefined]], 'a kill of somebody else changes nothing')
  need.kill([1], 1)
  assert.equal(need.said[0].gone! - need.said[0].at, 2 * TICK, 'now it is four')
  const lead = round()
  lead.kill(times(4, 0, 1))
  lead.kill([0, 1], 1)
  assert.equal(lead.said[0].message, 'You lead')
  assert.equal(lead.said[0].gone! - lead.said[0].at, TICK, 'two are equal')
  const over = round({ team: 0, goal: 40 })
  over.kill(times(10, 0), 1)
  over.picture('over')
  assert.equal(over.said[0].message, 'We lead')
  assert.equal(over.said[0].gone! - over.said[0].at, TICK, 'the round is over')
})

test('What has faded by itself is left alone', () => {
  const { said, kill, picture } = round()
  kill(times(5, 0)); kill(times(6, 1))
  picture('over')
  assert.deepEqual(said.map(({ message }) => message), ['You lead', 'Mika leads'])
  assert.ok(said.every(({ gone }) => gone === undefined))
})

test('A line stays until it is read, and the next one waits for it', () => {
  const { said, kill, wait } = round({ minutes: 3 })
  kill(times(4, 0), 29)
  wait(2)
  // The lead comes two seconds before the last minute.
  kill([0], 10)
  assert.deepEqual(said.map(({ message }) => message), ['You lead', 'One minute left'])
  assert.ok(said[1].at - said[0].at >= 3 * TICK)
})

test('Before the start and after the end there is no word and no sound', () => {
  const { words, said, heard } = round()
  for (const [phase, until] of [['countdown', 0], ['live', 0], ['over', 9000]] as const) words.update({ points: times(1, 0, 9, 0), teamPoints: [], state: { until }, tick: 600, phase, net: { serverTick: 600 } }, 20)
  assert.deepEqual([said, heard], [[], []])
})

test('Without anybody on the other side the countdown says that it is practice', () => {
  for (const team of [-1, 0]) assert.deepEqual([true, false].map(practice => round({ team, practice }).words.goal === 'Practice'), [true, false])
})

test('No word is about a machine, and every row is short', () => {
  for (const team of [-1, 0]) {
    const { words, kill, lines } = round({ team, minutes: 6, goal: team < 0 ? 20 : 40 }), side = team < 0 ? 5 : 1
    kill(times(10, 0)); kill(times(12, side)); kill(times(12, side)); kill(times(2, 0)); kill(times(12, side), 20)
    assert.ok(lines().length > 2)
    for (const text of [words.goal, ...lines()]) {
      assert.doesNotMatch(text, /machine|wheel|pump|winch|deck|light|mirror|flood|sign|\{ram\}/i)
      for (const row of news(text, 0, names).rows) assert.ok(row.length <= 26, row)
    }
  }
})
