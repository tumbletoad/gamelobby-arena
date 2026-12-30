import type { Sign, ViewFrame, ViewKit } from '../../src/map/view.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { move, TICK } from '../../src/sim/tuning.ts'
import { berth, bridge, crown, winch, deck, dry, head, sump, wheel } from './plan.ts'
import { clock, heightOf } from './sim.ts'
import { createGuide } from './ways.ts'

// A small section through the shaft: two decks on one chain, at their real height, with the living on top of them, and the
// tower with its winch between them. The own side is on the left, like the score above it. The winch
// has the colour of the crew that turned it last. The ring around it fills until the others can turn it back.
// A line under it says what the clock at the top counts to.

const teams = ['Ember', 'Tide'], colors = ['#ff8a6f', '#6fb8ff'], yellow = '#ffd23f', cold = '#c9d0d0'
const stay = 2.8
/** Seconds before the last stand from which the way up is a way to the bridge. */
const early = 5
/** Drawn in the signs, because a letter looks like a key: the wheel of the winch as in the section, the way up, and the bridge with the water below it. */
const icons = {
  wheel: 'M12 1.5a10.5 10.5 0 0 1 0 21a10.5 10.5 0 0 1 0-21zM12 5a7 7 0 0 0 0 14a7 7 0 0 0 0-14zM10.5 4h3v16h-3zM4 10.5h16v3h-16z',
  up: 'M12 2.5l9 9.5h-5.5v9.5h-7v-9.5h-5.5z',
  bridge: 'M1 6.5h22v4h-2v9h-3.5v-2.5a5.5 5.5 0 0 0-11 0v2.5h-3.5v-9h-2z',
}
/** Metres to the units of the drawing. */
const scale = 2.9, level = 36, floor = 64
const up = (y: number) => level - y * scale
const ring = 2 * Math.PI * 7.5, axle = up(winch + wheel.height)

const style = `
.hoist { display: flex; flex-direction: column; align-items: center }
.hoist svg { width: 14.6em; height: 4.75em; overflow: visible; filter: drop-shadow(0 0 .12em rgba(8,12,14,.9)) }
.hoist .tower { fill: rgba(12,16,18,.72) }
.hoist .chain { fill: none; stroke: #c9d0d0; stroke-width: 1.6; stroke-dasharray: 3 1.6 }
.hoist .loose .chain { stroke: #ff4a30 }
.hoist .block { fill: rgba(12,16,18,.62) }
.hoist .top { stroke-width: 3 }
.hoist .one { fill: currentColor }
.hoist .one.out { fill: none; stroke: currentColor; stroke-width: 1; opacity: .45 }
.hoist .shield { fill: currentColor; opacity: .5 }
.hoist .high .shield { opacity: 1; fill: #fff }
.hoist .low .shield { opacity: .22 }
.hoist .sea { fill: #a8d9de; opacity: .5 }
.hoist .rim, .hoist .left { fill: none; stroke-width: 3.4 }
.hoist .rim { stroke: rgba(201,208,208,.3) }
.hoist .left { stroke: currentColor }
.hoist .spokes { stroke: currentColor; stroke-width: 1.8 }
.hoist .soon .chain { animation: hoist-soon .5s ease-in-out infinite alternate }
@keyframes hoist-soon { to { stroke: #ff4a30 } }
.hoist b { margin: .35em 0 0; padding: .1em .6em .15em; background: var(--plate); text-shadow: none; font-weight: 600; font-size: 1.05em; white-space: nowrap }
.hoist b:empty { visibility: hidden }
.hoist p { margin: .4em 0 0; padding: .2em .7em .25em; background: var(--plate); text-shadow: none; font-size: 1.12em; white-space: nowrap; opacity: 0 }
`

/**
 * What a loss of `loss` means for the deck of `own`, when `now` still live. The winch counts too, so the rules say where the decks go and not the numbers.
 */
export function news(own: number, loss: number, now: readonly number[], crew: number, lift: number): string {
  const stands = (team: number, before: number) => (team ? -1 : 1) * berth(now[0]! + (loss ? 0 : before), now[1]! + (loss ? before : 0), crew, lift) + 0
  const from = stands(own, 1), to = stands(own, 0), whose = loss === own ? 'Our' : 'Their'
  const end = Math.abs(to) > deck.most - 0.1 ? to > 0 ? ' to the top' : ' to the bottom' : Math.abs(to) < 0.1 ? ' to level' : ''
  if (from === to) { const h = loss === own ? to : -to; return `${whose} deck stays ${h > deck.most - 0.1 ? 'at the top' : h < 0.1 - deck.most ? 'at the bottom' : 'where it is'}` }
  return loss === own ? `Our deck rises${end}. Shields return sooner` : `Our deck sinks${end}. Theirs rises`
}

export function createPanel({ panel, team, names, level: { marks } }: Pick<ViewKit, 'panel' | 'team' | 'names' | 'level'>) {
  const own = Math.max(0, team), sides = [own, 1 - own], at = [32, 168]
  const people = (x: number) => [0, 1, 2, 3].map(i => `<path class="one" d="M${x - 17.3 + i * 11.4} -14.2a2.5 2.5 0 0 1 1.5 4.5c1.6 .5 2.3 1.7 2.3 3.2v4.2h-7.6v-4.2c0-1.5 .7-2.7 2.3-3.2a2.5 2.5 0 0 1 1.5-4.5z"/>`).join('')
  const block = (i: number) => `<g class="deck" style="color:${colors[sides[i]]}"><rect class="block" x="${at[i] - 27}" y="0" width="54" height="80"/><path class="top" stroke="currentColor" d="M${at[i] - 27} 0h54"/><path class="shield" d="M${at[i]} 4.5l5.5 2v4.5c0 3.4-2.6 5.4-5.5 6.600c-2.9-1.2-5.5-3.2-5.5-6.600v-4.5z"/>${people(at[i])}</g>`
  panel.innerHTML = `<style>${style}</style><div class="hoist"><svg viewBox="0 0 200 65"><clipPath id="hoist-pit"><rect x="0" y="-9" width="200" height="${floor + 9}"/></clipPath><g clip-path="url(#hoist-pit)"><path class="chain"/><path class="tower" d="M72 ${up(head)}h56v${floor - up(head)}h-56z"/>${block(0)}${block(1)}<rect class="sea" x="0" y="0" width="200" height="80"/></g><g class="winch" transform="translate(100 ${axle}) rotate(-90)"><circle class="rim" r="7.5"/><circle class="left" r="7.5" stroke-dasharray="${ring}"/><path class="spokes" d="M-5 0h10M0-5v10"/></g></svg><b></b><p></p></div>`
  const svg = panel.querySelector('svg')!, chain = panel.querySelector('.chain')!, sea = panel.querySelector('.sea')!
  const blocks = [...panel.querySelectorAll<SVGElement>('.deck')], living = blocks.map(g => [...g.querySelectorAll('.one')])
  const mark = panel.querySelector<SVGElement>('.winch')!, left = panel.querySelector<SVGElement>('.left')!, word = panel.querySelector('p')!, phase = panel.querySelector('b')!

  const [x, y, z] = marks.winch.at
  const wheelSign: Sign = { x, y: y + wheel.height, z, color: yellow, full: true, text: 'Winch', icon: icons.wheel }
  const high: Sign = { x: 0, y: crown + 1.1, z: 0, color: yellow, full: true, text: 'Climb', icon: icons.up, hidden: true }
  /** The foot of the next ramp, for whoever stands a floor below what they need. It takes the place of the other two. */
  const step: Sign = { x: 0, y: 0, z: 0, color: yellow, full: true, text: 'Winch', icon: icons.up, close: true, hidden: true }
  const guide = createGuide()
  /** Whether the own runner got into deep water and has not stood since, as the rules see it, and what this player was told already. */
  let adrift = false, deepAt = 0, toldRamp = 0, toldDeep = 0
  const drawn: Record<string, unknown> = {}
  /** Touches the page only when something changed. */
  const set = (key: string, value: unknown, apply: () => void) => { if (drawn[key] !== value) { drawn[key] = value; apply() } }
  /** The step up counts for Ember as 1 and for Tide as -1. */
  const mine = own ? -1 : 1
  const ready = (state: ViewFrame['state'], tick: number) => state.begun > 0 && state.lift !== mine && !state.fall && !state.over && tick >= state.rest && tick < state.drop
  let fades: Animation | undefined, counts = [0, 0]

  function say(message: string, color = '') {
    word.textContent = message
    word.style.color = color
    fades?.cancel()
    fades = word.animate([{ opacity: 0 }, { opacity: 1, offset: 0.06 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], stay * 1000)
  }

  return {
    goal: 'Be the last team standing. Every loss lifts your deck',
    signs: [wheelSign, high, step],
    prompt(_target: number, { state, tick }: ViewFrame) {
      return ready(state, tick) ? 'Lift our deck' : null
    },
    update({ state, machine, tick, runners, self }: ViewFrame) {
      const tops = sides.map(side => heightOf(state, side, tick)).map(h => Math.round(Math.min(floor, up(h)) * 10) / 10)
      counts = [state.ember, state.tide]
      // Before the first round nobody has been weighed. The others are out of sight then, but they have names.
      if (!state.begun && !state.ember && !state.tide) { counts[own] = runners.filter(r => r.team === own).length; counts[1 - own] = Math.min(4, names.length - counts[own]) }
      sides.forEach((side, i) => {
        set('top' + i, tops[i], () => blocks[i].setAttribute('transform', `translate(0 ${tops[i]})`))
        const crew = Math.max(state.begun ? state.crew : 0, counts[side])
        set('crew' + i, counts[side] * 10 + crew, () => living[i].forEach((one, n) => {
          one.setAttribute('class', n < counts[side] ? 'one' : 'one out')
          one.setAttribute('visibility', n < crew ? 'visible' : 'hidden')
        }))
        const h = heightOf(state, side, tick), place = state.fall ? 'low' : h > deck.most - 0.1 ? 'high' : h < -0.1 ? 'low' : ''
        set('place' + i, place, () => blocks[i].setAttribute('class', 'deck ' + place))
      })
      set('chain', tops.join(), () => chain.setAttribute('d', `M${at[0]} ${tops[0]}V-6H${at[1]}V${tops[1]}`))
      const wet = Math.round(up(machine.water[0]) * 10) / 10
      set('sea', wet, () => sea.setAttribute('y', String(wet)))
      set('chains', state.fall ? 'loose' : tick >= state.drop - clock.notice ? 'soon' : '', () => svg.setAttribute('class', String(drawn.chains)))
      const { lift } = state, can = ready(state, tick), color = lift ? colors[lift > 0 ? 0 : 1] : can ? yellow : cold
      const part = state.fall ? 0 : state.begun ? 1 - (state.rest - tick) / clock.rest : 1
      const length = Math.round(Math.max(0, Math.min(1, part)) * ring * 4) / 4
      set('ring', length, () => left.setAttribute('stroke-dashoffset', String(ring - length)))
      set('winch', color, () => { mark.style.color = color })
      wheelSign.color = can ? yellow : color
      wheelSign.full = can
      // From the warning on the way up is what matters, and the winch no longer.
      const climb = !!state.fall || state.begun > 0 && !state.over && tick >= state.drop - clock.notice
      const need = climb ? 'bridge' : 'winch', next = state.over ? null : guide.next(self, need)
      step.hidden = !next || !!state.away
      if (next) {
        step.x = next.x; step.y = next.y; step.z = next.z
        step.text = climb ? 'Climb' : 'Winch'
        step.color = climb ? yellow : wheelSign.color
        step.full = climb || can
      }
      wheelSign.hidden = climb || !!state.away || !!next
      const holder = state.hold > 0 ? 0 : 1, rest = Math.max(1, Math.ceil((state.ends - tick) / TICK))
      // The sign shows the way up, and in time the place that everybody needs, in the colour of who has it.
      const close = !!state.last || !!state.fall && rest <= early
      high.text = close ? 'Bridge' : 'Climb'
      high.icon = close ? icons.bridge : icons.up
      high.color = state.last && state.hold ? colors[holder] : yellow
      // Somebody beside the bridge needs the sign as well. Whoever stands on the dry part has what it points to.
      high.close = close
      const there = Math.abs(self.x) <= dry && Math.abs(self.z) <= bridge.wide + 0.3 && self.y > crown - 0.2
      high.hidden = !climb || !!state.over || !!next || close && there
      // As in the rules, whoever hops at the surface is still in the water, until they touch a floor. A picture can miss that step, so a moment longer counts.
      if (self.water >= 2) deepAt = tick
      adrift = self.alive && !!state.fall && (self.water >= 2 || adrift && (self.airborne > 2 * move.coyote || tick - deepAt < 3 * move.coyote))
      const wading = self.alive && !!state.fall && !state.over && (adrift || !state.last && self.water > 0)
      if (adrift && toldDeep !== state.begun) { toldDeep = state.begun; say('Deep water takes your life', yellow) }
      if (next && !climb && state.begun && self.grounded && self.y < sump + 1 && toldRamp !== state.begun) { toldRamp = state.begun; say('A ramp leads up to the winch', yellow) }
      const [line, tint] = state.away ? [`Waiting for ${teams[state.gone]}. ${rest} s`, '']
        : !state.begun || state.over ? ['', '']
        // What to do next, and never as if one were out already.
        : wading ? [state.last || !next ? adrift ? 'Swim to the bridge' : 'Onto the bridge' : adrift ? 'Swim to a green ramp' : 'Follow the green line up', yellow]
        : state.last ? state.hold ? holder === own ? ['We hold the bridge', colors[own]] : [`${teams[holder]} holds the bridge. Take it back`, colors[holder]] : [there ? 'Hold the bridge alone or drown' : 'Onto the bridge', yellow]
        : [close ? rest > 1 ? `Get on the bridge. ${rest} s` : 'The water comes' : state.fall ? `Tower under water in ${rest} s` : rest > 1 ? `Flood in ${rest} s` : 'The wheel lets go', state.fall || rest <= clock.notice / TICK ? yellow : '']
      set('phase', line, () => { phase.textContent = line })
      set('tint', tint, () => { phase.style.color = tint })
    },
    event(e: GameEvent, { state }: ViewFrame) {
      if (e.type !== 'map') return
      const loss = ['weight.ember', 'weight.tide'].indexOf(e.name)
      if (loss >= 0 && e.value > 0) {
        const now = [state.ember, state.tide]
        now[loss] = e.value
        if (now[0] === 1 && now[1] === 1) say('One against one')
        else if (!state.fall) say(news(own, loss, now, state.crew, state.lift), colors[loss])
      } else if (e.name === 'brake') say(e.value === own ? 'We lift our deck' : 'They lift their deck. Turn the wheel back', colors[e.value])
      else if (e.name === 'creak') say('Flood soon. Climb the tower', yellow)
      else if (e.name === 'round') say(e.value < 0 ? 'Nobody is left. Play it again' : e.value === own ? 'The round is ours' : 'The round is theirs', colors[e.value] ?? '')
    },
  }
}
