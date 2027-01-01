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

test('where the panel has no content one plate in the middle is for everybody, and the next line takes the place of the last', () => {
  const running = new Set<object>(), panel = new Page(), node = panel.querySelector('.news.all p')
  node.animate = () => { const one = { cancel() { running.delete(one) } }; running.add(one); return one }
  node.replaceChildren = (...rows: Page[]) => { node.children = rows }
  const say = createNews(panel as never, 0, teams), shows = () => [node.textContent, node.style.color, running.size], first = say('We lead', 0)
  assert.deepEqual(shows(), ['We lead', 'ember', 1])
  const second = say('They lead', 1)
  assert.deepEqual(shows(), ['They lead', 'tide', 1])
  first()
  assert.deepEqual(shows(), ['They lead', 'tide', 1], 'only its own words')
  second()
  assert.deepEqual([node.textContent, running.size], ['', 0])
  say('One minute left')
  assert.deepEqual(shows(), ['One minute left', '', 1])
})

test('a line taken back goes at once, and leaves alone what has been said since', () => {
  const running = new Set<object>(), panel = new Page()
  panel.append(new Page())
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
    assert.equal(sluice(event('flood', 50), own, 0, drowns), null, 'the own stair has a sign from then on')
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
  for (const slot of [0, 1, 2]) for (const who of [0, 1, 2]) {
    const [message, about] = heliostat(event('last', 50, who), slot, names)!, line = news(message, slot, colors, about)
    assert.deepEqual([line.side, line.color, message.split(' ')[0]], who === slot ? ['us', colors[slot], 'You'] : ['them', colors[who], names[who]])
    assert.equal(heliostat(event('call', 2, who), slot, names), null, 'the panel names the next light')
  }
  assert.equal(heliostat(event('down', 5, 1), 0, names), null)
  assert.equal(heliostat(event('last', 50, -1), 0, names), null)
})

test('in Counterweight one reads what a loss of the own side brings and whose the round is, for both teams, and the panel shows the rest', () => {
  const state = { ember: 3, tide: 3, crew: 3, lift: 0, fall: 0, begun: 1, drop: 26 * TICK } as ViewFrame['state']
  for (const own of [0, 1]) {
    let rises = 0
    // The rules have written down what the word is about when it comes.
    const read = (e: ReturnType<typeof event>, now = state) => {
      const [name, side] = e.name.split('.'), after = { ...now, ...side && { [side]: e.value }, ...name === 'brake' && { lift: e.value ? -1 : 1 }, over: name === 'round' ? 9 : 0 }
      const line = counterweight({ ...e, tick: 9 }, own, after)
      return line && news(line[0], own, teams, line[1])
    }
    for (const lift of [-1, 0, 1]) for (const [i, side] of teams.entries()) for (const left of [1, 2]) {
      const line = read(event('weight.' + side, left), { ...state, lift })
      if (i !== own) assert.equal(line, null)
      if (!line) continue
      rises++
      assert.deepEqual([line.side, line.color, line.rows[1]], ['us', teams[own], 'Shields return sooner'])
      assert.match(line.rows[0], /^Our deck rises/)
    }
    assert.ok(rises > 1)
    for (const by of [0, 1]) {
      const whose = by === own ? ['us', teams[own]] : ['them', teams[1 - own]], round = read(event('round', by))!
      assert.equal(read(event('brake', by)), null)
      assert.deepEqual([round.side, round.color, round.rows[0]], [...whose, by === own ? 'The round is ours' : 'The round is theirs'])
    }
    assert.deepEqual(read(event('round', -1)), { side: 'us', color: '', rows: ['Nobody gets the round'] })
    assert.deepEqual(read(event('weight.ember', 1), { ...state, tide: 1 }), { side: 'us', color: '', rows: ['One against one'] })
    assert.equal(read(event('weight.' + teams[own], 2), { ...state, fall: 1 }), null)
  }
})
