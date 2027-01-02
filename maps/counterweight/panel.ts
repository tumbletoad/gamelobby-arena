import type { Sign, ViewFrame, ViewKit } from '../../src/map/view.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { move, quiet, TICK, vitals } from '../../src/sim/tuning.ts'
import { berth, bridge, crown, deck, dry, head, sump, water, wheel, winch } from './plan.ts'
import { climbing, clock, heightOf, worth } from './sim.ts'
import { createGuide, hang } from './ways.ts'

// A small section through the shaft: two decks on one chain, at their real height, with the living on top of them, and the
// tower with its winch between them. The own side is on the left, like the score above it. The winch
// has the colour of the crew that turned it last. The ring around it fills until the others can turn it back.
// A line on the own side of it says what the clock at the top counts to. News of the own side stands below that line.

const teams = ['Ember', 'Tide'], colors = ['#ff8a6f', '#6fb8ff'], yellow = '#ffd23f', cold = '#c9d0d0'
/** Steps for which the line says that a loss has brought the flood closer. */
const jump = 2.8 * TICK
/** Seconds before the last stand from which the way up is a way to the bridge. */
const early = 5
/** Drawn in the signs, because a letter looks like a key: the wheel of the winch as in the section, the way up, and the bridge with the water below it. */
const icons = {
  wheel: 'M12 1.5a10.5 10.5 0 0 1 0 21a10.5 10.5 0 0 1 0-21zM12 5a7 7 0 0 0 0 14a7 7 0 0 0 0-14zM10.5 4h3v16h-3zM4 10.5h16v3h-16z',
  up: 'M12 2.5l9 9.5h-5.5v9.5h-7v-9.5h-5.5z',
  bridge: 'M1 6.5h22v4h-2v9h-3.5v-2.5a5.5 5.5 0 0 0-11 0v2.5h-3.5v-9h-2z',
}
/** Metres to the units of the drawing. */
const scale = 2.31, level = 28, floor = 52
const up = (y: number) => level - y * scale
/**
 * The dry water lies at the lower edge, so that only a flood shows, and at the head of the tower the drawing is right, because that line decides.
 * In between the water is up to three metres lower than the decks beside it, most of all at the bottom. That is meant so.
 */
const wetAt = (y: number) => floor - (y - water.dry) / (head - water.dry) * (floor - up(head))
/** The ring stays within the tower, a little lower than the winch is. */
const ring = 2 * Math.PI * 7.5, axle = up(head) + 9.6

const style = `
.hoist { display: flex; flex-direction: column; align-items: center }
.hoist svg { width: 14.6em; height: 3.87em; overflow: visible; filter: drop-shadow(0 0 .12em rgba(8,12,14,.9)) }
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
.hoist + b { position: absolute; top: 0; right: calc(100% + .63em); padding: .1em .6em .15em; font-weight: 600; font-size: 1.05em; text-align: right; white-space: pre }
.hoist + b.them { right: auto; left: calc(100% + .63em); text-align: left }
.hoist + b:empty { display: none }
.hoist ~ .news.us { top: 1.7em }
`

/**
 * What a loss of the side `own` brings to whoever is left of it, when `now` still live, or nothing when the deck stays. The winch counts too, so the rules say where it goes and not the numbers.
 */
export function news(own: number, now: readonly number[], crew: number, lift: number, whose = 'Our'): string {
  const stands = (before: number) => (own ? -1 : 1) * berth(now[0]! + (own ? 0 : before), now[1]! + (own ? before : 0), crew, lift) + 0
  const from = stands(1), to = stands(0)
  return from === to ? '' : `${whose} deck rises${to > deck.most - 0.1 ? ' to the top' : Math.abs(to) < 0.1 ? ' to level' : ''}. Shields return sooner`
}

/** Whether whoever is sent to the winch now can still turn it before everybody climbs. It never turns back sooner than after `rest`. */
const worthIt = (state: ViewFrame['state'], tick: number) => tick + clock.rest < state.drop - clock.notice

/**
 * What a runner of the side `own` reads about an event, and which side it is about. The panel shows where the decks go and who has the winch.
 * A word that got lost on the way is sent again, so it can come after the round went on. Then nobody reads it.
 */
export function lineOf(e: { name: string; value: number; tick: number }, own: number, state: ViewFrame['state'], viewer = false): [message: string, about?: number] | null {
  const { ember, tide, crew, lift, fall, begun, over } = state, loss = ['weight.ember', 'weight.tide'].indexOf(e.name)
  if (e.name === 'round') return e.tick === over ? [e.value < 0 ? 'Nobody gets the round' : viewer ? teams[e.value] + ' wins the round' : e.value === own ? 'The round is ours' : 'The round is theirs', e.value] : null
  if (over || !begun || e.tick < begun) return null
  if (loss < 0 || e.value <= 0 || (loss ? tide : ember) !== e.value) return null
  if (ember === 1 && tide === 1) return ['One against one']
  const message = (viewer || loss === own) && !fall ? news(loss, [ember, tide], crew, lift, viewer ? teams[loss] + '\u2019s' : 'Our') : ''
  return message ? [message, loss] : null
}

/** Tells whether the flood came closer a moment ago. The clock at the top jumps then, and the line beside the panel says why. */
export function createHurry() {
  let begun = 0, drop = 0, at = -Infinity
  return (state: ViewFrame['state'], tick: number) => {
    if (state.begun !== begun) at = -Infinity
    else if (state.drop < drop) at = tick
    begun = state.begun; drop = state.drop
    return tick - at < jump
  }
}

/** What a player of a crew of `crew` reads before a round. `lost` is how the water took them in the last one: before they were up, after they fell off again, or up there. */
export const goalOf = (crew: number, lost: '' | 'below' | 'off' | 'above') =>
  lost === 'below' ? 'The water took you. Climb the green ramps sooner'
  : lost === 'off' ? 'The water took you. Stay up on the tower'
  : lost === 'above' ? 'The water took you. Hold the bridge with no rival on it'
  : crew > 1 ? 'Be the last team standing. Losing teammates can lift your deck' : 'Beat them, or climb to the bridge before the flood'

/** The same for a viewer, who has no crew. */
const watched = 'The last team standing wins the round, and the flood leaves only the bridge'

/** What the line says until the flood begins. The clock at the top has the seconds, for this line and all others but the one of the last moments. */
export const floodLine = (sooner: boolean) => sooner ? 'The flood comes sooner' : 'Flood when time runs out'

export function createPanel({ panel, newsLine, team, names, level: { marks }, viewer = false }: Pick<ViewKit, 'panel' | 'newsLine' | 'team' | 'names' | 'level' | 'viewer'>) {
  const own = Math.max(0, team), sides = [own, 1 - own], at = [32, 168]
  const people = names.map(() => '<path class="one" d="M0 -14.2a2.5 2.5 0 0 1 1.5 4.5c1.6 .5 2.3 1.7 2.3 3.2v4.2h-7.6v-4.2c0-1.5 .7-2.7 2.3-3.2a2.5 2.5 0 0 1 1.5-4.5z"/>').join('')
  const block = (i: number) => `<g class="deck" style="color:${colors[sides[i]]}"><rect class="block" x="${at[i] - 27}" y="0" width="54" height="80"/><path class="top" stroke="currentColor" d="M${at[i] - 27} 0h54"/><path class="shield" d="M${at[i]} 4.5l5.5 2v4.5c0 3.4-2.6 5.4-5.5 6.600c-2.9-1.2-5.5-3.2-5.5-6.600v-4.5z"/>${people}</g>`
  panel.innerHTML = `<style>${style}</style><div class="hoist"><svg viewBox="0 0 200 53"><clipPath id="hoist-pit"><rect x="0" y="-9" width="200" height="${floor + 9}"/></clipPath><g clip-path="url(#hoist-pit)"><path class="chain"/><path class="tower" d="M72 ${up(head)}h56v${floor - up(head)}h-56z"/>${block(0)}${block(1)}<rect class="sea" x="0" y="0" width="200" height="80"/></g><g class="winch" transform="translate(100 ${axle}) rotate(-90)"><circle class="rim" r="7.5"/><circle class="left" r="7.5" stroke-dasharray="${ring}"/><path class="spokes" d="M-5 0h10M0-5v10"/></g></svg></div><b class="plate"></b>`
  const svg = panel.querySelector('svg')!, chain = panel.querySelector('.chain')!, sea = panel.querySelector('.sea')!
  const blocks = [...panel.querySelectorAll<SVGElement>('.deck')], living = blocks.map(g => [...g.querySelectorAll('.one')])
  const mark = panel.querySelector<SVGElement>('.winch')!, left = panel.querySelector<SVGElement>('.left')!, phase = panel.querySelector('b')!, say = newsLine()

  const [x, y, z] = marks.winch.at
  const wheelSign: Sign = { x, y: y + wheel.height, z, color: yellow, full: true, text: 'Winch', icon: icons.wheel }
  /** For whoever is up. */
  const high: Sign = { x: 0, y: crown + 1.1, z: 0, color: yellow, full: true, text: 'Bridge', icon: icons.bridge, hidden: true }
  /** The foot of the next ramp, for whoever stands a floor below what they need. It takes the place of the other two. */
  const step: Sign = { x: 0, y: 0, z: 0, color: yellow, full: true, text: 'Winch', icon: icons.up, close: true, hidden: true }
  const guide = createGuide(), hurry = createHurry()
  /** Whether the own runner got into deep water and has not stood since, as the rules see it, and what this player was told already. */
  let adrift = false, deepAt = 0, whole = 0, struck = 0, bitten = 0, dryAt = 0, toldRamp = 0, toldDeep = 0
  /** The place that the sign shows, where it came from and how far it is on its way there. A sign that jumped to the next corner would be lost from sight. */
  const goal = { x: 0, y: 0, z: 0 }, last = { x: 0, y: 0, z: 0 }
  let part = 1
  const slide = (sign: Sign, x: number, y: number, z: number, dt: number) => {
    // A little step is somebody who walks along a ramp, and the first sign of a life has nowhere to come from.
    if (Math.hypot(x - goal.x, y - goal.y, z - goal.z) > 0.5 && dt) { const at = shown; last.x = at.x; last.y = at.y; last.z = at.z; part = 0 }
    goal.x = x; goal.y = y; goal.z = z
    part = Math.min(1, part + dt / 0.15)
    const k = dt ? part * part * (3 - 2 * part) : 1
    sign.x = shown.x = last.x + (x - last.x) * k; sign.y = shown.y = last.y + (y - last.y) * k; sign.z = shown.z = last.z + (z - last.z) * k
  }
  const shown = { x: 0, y: 0, z: 0 }
  const drawn: Record<string, unknown> = {}
  /** Touches the page only when something changed. */
  const set = (key: string, value: unknown, apply: () => void) => { if (drawn[key] !== value) { drawn[key] = value; apply() } }
  /** The step up counts for Ember as 1 and for Tide as -1. */
  const mine = own ? -1 : 1
  const ready = (state: ViewFrame['state'], tick: number) => state.begun > 0 && (viewer || state.lift !== mine) && !state.over && tick >= state.rest && !climbing(state, tick)
  /** What sends somebody to the winch, and everything else that stands beside the panel. The first goes with the warning, all of it with the end of the round. */
  let calls: (() => void)[] = [], words: (() => void)[] = []
  const crews = [0, 0]
  let counts = [0, 0]
  /** How the water took this player in the round that began at `round`, whether they got up to the head after the warning, when the last stand began, and whether they were in it at all. */
  let lost: Parameters<typeof goalOf>[1] = '', round = 0, aloft = false, stand = 0, played = false
  const follow = (state: ViewFrame['state']) => {
    if (state.begun && state.begun !== round) { round = state.begun; lost = ''; aloft = played = false; stand = 0 }
    if (state.last) stand = state.last
  }

  return {
    get goal() { return viewer ? watched : goalOf(counts[own], lost) },
    earns: `Take down a rival +${worth.kill} · Turn the winch +${worth.winch}`,
    teamScoreLabel: 'Rounds won',
    signs: [wheelSign, high, step],
    prompt(_target: number, { state, tick }: ViewFrame) {
      return ready(state, tick) ? 'Lift our deck' : null
    },
    update({ state, machine, tick, runners, self, dt = 0 }: ViewFrame) {
      const tops = sides.map(side => heightOf(state, side, tick)).map(h => Math.round(Math.min(floor, up(h)) * 10) / 10)
      // Teammates are always in the picture. The other crew can be out of sight, but everybody has a name.
      if (!crews[own]) {
        crews[own] = runners.filter(r => r.team === own).length
        crews[1 - own] = names.length - crews[own]
      }
      counts = !state.begun && !state.ember && !state.tide ? crews : [state.ember, state.tide]
      sides.forEach((side, i) => {
        set('top' + i, tops[i], () => blocks[i].setAttribute('transform', `translate(0 ${tops[i]})`))
        const crew = crews[side]
        set('crew' + i, counts[side] * 10 + crew, () => living[i].forEach((one, n) => {
          one.setAttribute('visibility', n < crew ? 'visible' : 'hidden')
          if (n >= crew) return
          const gap = Math.min(11.4, 54 / crew), x = at[i] + (n - (crew - 1) / 2) * gap
          one.setAttribute('transform', `translate(${x} 0) scale(${Math.min(1, gap / 9.5)})`)
          one.setAttribute('class', n < counts[side] ? 'one' : 'one out')
        }))
        const h = heightOf(state, side, tick), place = state.fall ? 'low' : h > deck.most - 0.1 ? 'high' : h < -0.1 ? 'low' : ''
        set('place' + i, place, () => blocks[i].setAttribute('class', 'deck ' + place))
      })
      set('chain', tops.join(), () => chain.setAttribute('d', `M${at[0]} ${tops[0]}V-6H${at[1]}V${tops[1]}`))
      follow(state)
      aloft ||= self.alive && climbing(state, tick) && self.grounded && self.y > head - 0.3
      if (self.alive) played = true
      // Whoever comes back after the wheel let go would look at a round without themselves and not know why. The notice of the core says until when.
      else if (!played && state.fall && !state.over) { played = true; words.push(say('The flood has begun')) }
      const wet = Math.round(wetAt(machine.water[0]) * 10) / 10
      set('sea', wet, () => sea.setAttribute('y', String(wet)))
      set('chains', state.fall ? 'loose' : tick >= state.drop - clock.notice ? 'soon' : '', () => svg.setAttribute('class', String(drawn.chains)))
      const { lift } = state, can = ready(state, tick), color = lift ? colors[lift > 0 ? 0 : 1] : can ? yellow : cold
      const part = state.fall ? 0 : state.begun ? 1 - (state.rest - tick) / clock.rest : 1
      const length = Math.round(Math.max(0, Math.min(1, part)) * ring * 4) / 4
      set('ring', length, () => left.setAttribute('stroke-dashoffset', String(ring - length)))
      set('winch', color, () => { mark.style.color = color })
      wheelSign.color = can ? yellow : color
      wheelSign.full = can
      wheelSign.theirs = !can && lift === -mine
      // From the warning on the way up is what matters, and the winch no longer.
      const climb = climbing(state, tick)
      // A loss can bring the warning at any moment, and end the round.
      if (climb || state.over) { for (const back of calls) back(); calls = [] }
      if (state.over) { for (const back of words) back(); words = [] }
      const need = climb ? 'bridge' : 'winch', next = state.over ? null : guide.next(self, need)
      step.hidden = !next || !!state.away
      // On the floor itself the sign hangs over the next thing to walk to, and only at the end over the goal.
      const [toX, toZ] = next || !self.alive ? [0, 0] : guide.onto(self, need), sign = climb ? high : wheelSign
      // Nothing stands at a corner on the way, so there the sign also stays for whoever is close. The goal says enough itself.
      const corner = !!(toX || toZ)
      if (!next) slide(sign, toX, corner ? (climb ? head : winch) + hang : climb ? crown + 1.1 : y + wheel.height, toZ, dt)
      if (next) {
        slide(step, next.x, next.y, next.z, dt)
        step.text = climb ? 'Climb' : 'Winch'
        step.color = climb ? yellow : wheelSign.color
        step.full = climb || can
        step.theirs = !climb && wheelSign.theirs
      }
      // Between two rounds nobody is asked for anything.
      wheelSign.hidden = climb || !!state.over || !!state.away || !!next
      const holder = state.hold > 0 ? 0 : 1, rest = Math.max(1, Math.ceil((state.ends - tick) / TICK))
      const close = !!state.last || !!state.fall && rest <= early
      // Whose the bridge is, while somebody alone holds it. The sign has their colour.
      const held = state.last && state.hold ? holder : -1
      high.color = held < 0 ? yellow : colors[held]
      high.theirs = held === 1 - own
      // At the end somebody beside the bridge needs the sign as well. Whoever stands on the dry part has what it points to.
      high.close = close || corner
      wheelSign.close = corner
      const there = Math.abs(self.x) <= dry && Math.abs(self.z) <= bridge.wide + 0.3 && self.y > crown - 0.2
      high.hidden = !climb || !!state.over || !!next || close && there
      // Whoever holds Space bobs with the chest out of the water and is deep in it for single steps only, which a picture can miss. Each of them starts the wait
      // of the shield again, so that tells. A shot does so as well, but it takes life. What was charged on top of a full shield is no life, deep water ends it.
      const life = self.health + self.shield
      if (life < whole && self.shield !== vitals.shield) struck = tick
      whole = life
      // The news of a bite can come late, when they already stand on dry ground again.
      if (self.grounded && !self.water) dryAt = tick
      const deep = self.water >= 2 || bitten > dryAt || self.water > 0 && quiet(self.shield) - self.shieldWait < 0.1 * TICK && tick - struck > 0.1 * TICK
      bitten = 0
      // As in the rules, whoever hops at the surface is still in the water, until they touch a floor. A picture can miss that step, so a moment longer counts.
      if (deep) deepAt = tick
      adrift = self.alive && !!state.fall && (deep || adrift && (self.airborne > 2 * move.coyote || tick - deepAt < 3 * move.coyote))
      const wading = self.alive && !!state.fall && !state.over && (adrift || !state.last && self.water > 0)
      if (adrift && !state.over && toldDeep !== state.begun) { toldDeep = state.begun; words.push(say('Deep water takes your life', -1, yellow)) }
      if (next && !climb && state.begun && self.grounded && self.y < sump + 1 && toldRamp !== state.begun && worthIt(state, tick)) { toldRamp = state.begun; calls.push(say('A ramp leads up to the winch', -1, yellow)) }
      const sooner = hurry(state, tick)
      const [line, tint] = state.away ? [`Waiting for ${teams[state.gone]}`, '']
        : !state.begun || state.over ? ['', '']
        : viewer ? held >= 0 ? [`${teams[held]} holds the bridge`, colors[held]]
          : state.last ? ['Nobody holds the bridge alone', yellow]
          : state.fall ? [close ? `The bridge decides in ${rest} s` : 'The flood rises', yellow]
          : [floodLine(sooner), sooner || rest <= clock.notice / TICK ? yellow : '']
        // What to do next, and never as if one were out already.
        : wading ? [state.last || !next ? adrift ? 'Swim to the bridge' : 'Onto the bridge' : adrift ? next.up ? 'Swim up through the opening' : 'Swim to a green ramp' : 'Follow the green line up', yellow]
        : held >= 0 ? [held === own ? 'We hold the bridge' : self.alive ? 'They hold the bridge.\nTake it back' : 'They hold the bridge', colors[held]]
        // Whoever watches can do nothing, but their crew can.
        : state.fall && !self.alive ? [state.last ? 'We need the bridge' : 'We need the bridge in time', '']
        : state.last ? [there ? 'Get them off the bridge or drown' : 'Onto the bridge', yellow]
        : [close ? `Get on the bridge. ${rest} s` : state.fall ? next ? 'Follow the green line up' : 'Be on the bridge in time' : (climb && next ? 'Climb. ' : '') + floodLine(sooner), state.fall || sooner || rest <= clock.notice / TICK ? yellow : '']
      set('phase', line, () => { phase.textContent = line })
      set('tint', tint, () => { phase.style.color = tint })
      set('side', held === 1 - own && !wading ? 'them' : '', () => { phase.className = `plate ${drawn.side}` })
    },
    event(e: GameEvent, { state, self }: ViewFrame) {
      follow(state)
      // Before the last stand the water takes life only from whoever is deep in it.
      if (e.type === 'hit' && e.slot === self.slot && e.cause === 'water' && !state.last) bitten = e.tick
      if (e.type === 'death' && e.slot === self.slot && e.tick >= round) { played = true; lost = e.cause !== 'water' ? '' : !aloft ? 'below' : stand && e.tick >= stand ? 'above' : 'off' }
      const line = e.type === 'map' && lineOf(e, own, state, viewer)
      if (!line) return
      const back = say(...line)
      if (!state.over) words.push(back)
    },
  }
}
