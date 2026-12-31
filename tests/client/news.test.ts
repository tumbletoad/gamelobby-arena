import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createNews, news } from '../../src/hud/news.ts'
import { lineOf as sluice } from '../../maps/sluice/panel.ts'
import { lineOf as heliostat } from '../../maps/heliostat/panel.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { lineOf as counterweight } from '../../maps/counterweight/panel.ts'
import type { ViewFrame } from '../../src/map/view.ts'
import { Page } from './page.ts'

const teams = ['ember', 'tide'], event = (name: string, value = 0, slot = -1) => ({ name, value, slot })

test('news of the own side stands on its side and in its colour, for both teams, and what concerns everybody has no colour of a team', () => {
  for (const own of [0, 1]) {
    assert.deepEqual(news('We did', own, teams, own), { side: 'us', color: teams[own], rows: ['We did'] })
    assert.deepEqual(news('They did', own, teams, 1 - own), { side: 'them', color: teams[1 - own], rows: ['They did'] })
    assert.deepEqual(news('All of us', own, teams), { side: 'us', color: '', rows: ['All of us'] })
    assert.equal(news('The water comes', own, teams, undefined, 'yellow').color, 'yellow')
  }
})

test('each sentence begins its own row, and a number stays whole', () => {
  assert.deepEqual(news('Both struck Middle at once. Nobody got it', 0, teams).rows, ['Both struck Middle at once.', 'Nobody got it'])
  assert.deepEqual(news('Holder down, +5', 0, teams).rows, ['Holder down, +5'])
})

test('a line taken back goes at once, and leaves alone what has been said since', () => {
  const running = new Set<object>(), panel = new Page()
  for (const side of ['us', 'them']) panel.querySelector(`.news.${side} p`).animate = () => { const one = { cancel() { running.delete(one) } }; running.add(one); return one }
  const say = createNews(panel as never, 0, teams), first = say('We did', 0), theirs = say('They did', 1)
  assert.equal(running.size, 2)
  first()
  assert.equal(running.size, 1)
  theirs()
  assert.equal(running.size, 0)
  const old = say('We did', 0)
  say('All of us')
  old()
  assert.equal(running.size, 1)
})

test('in Sluice the words, the side and the colour agree about whose chamber it is, for both teams', () => {
  for (const own of [0, 1]) for (const drowns of [0, 1]) {
    const mine = drowns === own, word = mine ? /^Our / : /^Their /
    // The horn names who won, a flood is called at the chamber that fills.
    for (const e of [event('flood', 75), event('flood', 90), event('horn', 1 - drowns)]) {
      const [message, about] = sluice(e, own, 0, drowns)!, line = news(message, own, teams, about)
      assert.match(message, word)
      assert.deepEqual([line.side, line.color], [mine ? 'us' : 'them', teams[drowns]], `${e.name} ${e.value} as ${teams[own]}`)
    }
    assert.equal(sluice(event('flood', 50), own, 0, drowns) !== null, mine, 'only the own stair matters')
  }
})

test('in Sluice a wheel speaks to whoever struck it, and a tie to both', () => {
  for (const own of [0, 1]) {
    for (const value of [own, -1]) assert.equal(sluice(event('valve.1.x', value, 3), own, 3, 0)![1], own)
    assert.equal(sluice(event('valve.1.x', own, 2), own, 3, 0), null)
    for (const slot of [2, 5]) assert.deepEqual(sluice(event('tie.0', 5, 2), own, slot, 0), ['Both struck Middle at once. Nobody got it'])
    assert.equal(sluice(event('tie.0', 5, 2), own, 4, 0), null)
  }
})

test('in Heliostat one reads about oneself on the left and about everybody else on the right', () => {
  const names = ['Bellows', 'Mika', 'Quench'], colors = ['amber', 'mint', 'rose']
  for (const slot of [0, 1, 2]) for (const who of [0, 1, 2]) for (const e of [event('call', 2, who), event('last', 50, who)]) {
    const [message, about] = heliostat(e, slot, names)!, line = news(message, slot, colors, about)
    assert.deepEqual([line.side, line.color, message.split(' ')[0]], who === slot ? ['us', colors[slot], 'You'] : ['them', colors[who], names[who]])
  }
  assert.equal(heliostat(event('down', 5, 1), 0, names), null)
  assert.equal(heliostat(event('last', 50, -1), 0, names), null)
})

test('in Counterweight the words, the side and the colour agree about whose deck it is, for both teams', () => {
  const state = { ember: 3, tide: 3, crew: 3, lift: 0, fall: 0, begun: 1, drop: 26 * TICK } as ViewFrame['state'], sides = new Set<string>()
  for (const own of [0, 1]) {
    // The rules have written down what the word is about when it comes.
    const read = (e: ReturnType<typeof event>, now = state) => {
      const [name, side] = e.name.split('.'), after = { ...now, ...side && { [side]: e.value }, ...name === 'brake' && { lift: e.value ? -1 : 1 }, over: name === 'round' ? 9 : 0 }
      const line = counterweight({ ...e, tick: 9 }, own, after, 0)
      return line && news(line[0], own, teams, line[1], line[2])
    }
    for (const lift of [-1, 0, 1]) for (const [i, side] of teams.entries()) for (const left of [1, 2]) {
      const line = read(event('weight.' + side, left), { ...state, lift })!, mine = line.rows[0].startsWith('Our ')
      assert.match(line.rows[0], /^(Our|Their) deck /)
      assert.deepEqual([line.side, line.color], mine ? ['us', teams[own]] : ['them', teams[1 - own]], line.rows[0])
      if (i === own) assert.ok(mine, 'a loss of ours is about us')
      sides.add(line.side)
    }
    for (const by of [0, 1]) {
      const whose = by === own ? ['us', teams[own]] : ['them', teams[1 - own]], turned = read(event('brake', by))!, round = read(event('round', by))!
      assert.deepEqual([turned.side, turned.color, turned.rows[0]], [...whose, by === own ? 'We lift our deck' : 'They lift their deck.'])
      assert.deepEqual([round.side, round.color, round.rows[0]], [...whose, by === own ? 'The round is ours' : 'The round is theirs'])
    }
    assert.deepEqual(read(event('round', -1)), { side: 'us', color: '', rows: ['Nobody is left.', 'Play it again'] })
    assert.deepEqual(read(event('weight.ember', 1), { ...state, tide: 1 }), { side: 'us', color: '', rows: ['One against one'] })
    const warning = read(event('creak', 9))!
    assert.deepEqual([warning.side, teams.includes(warning.color), warning.color !== ''], ['us', false, true])
    assert.equal(read(event('weight.ember', 2), { ...state, fall: 1 }), null)
  }
  assert.equal(sides.size, 2)
})
