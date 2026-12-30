import type { Sign, ViewFrame, ViewKit } from '../../src/map/view.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { createMark } from './mark.ts'
import { stationNames } from './plan.ts'
import { CONTESTED, NOBODY, answers, clock, landing, lightAt, worth, type Light } from './sim.ts'

// Says where the light is, who holds it and where it goes next. The ring around the sun is the way to the next
// point of the holder and wears their colour, also while somebody else in the light pauses them, because they stay worth five.
// Two signs in the picture show the same two stations: a full one where the light is, an empty one where it goes next.
// Before the first light of a round lands there is only the empty one.
// The first one rides above the holder while they are in sight. A third one marks a wheel that can call the light.

const sun = '#fff1d2', quiet = '#c9d0d0', around = 2 * Math.PI * 15
const names = stationNames.map(name => name[0].toUpperCase() + name.slice(1))
const readable = (color: string) => `color-mix(in oklab, ${color} 72%, white)`

const style = `
.sun { display: inline-flex; align-items: center; gap: .55em; padding: .25em .9em .3em .5em; background: var(--plate); text-align: left; white-space: nowrap }
.sun svg { width: 2.7em; height: 2.7em; flex: none; color: ${quiet} }
.sun circle { fill: none; stroke-width: 4 }
.sun .disc { fill: currentColor; transform-origin: 50% 50% }
.sun.split .disc { fill: ${quiet} }
.sun .rest { stroke: rgba(255,255,255,.2) }
.sun .beat { stroke: currentColor; stroke-dasharray: ${around}; transform: rotate(-90deg); transform-origin: 50% 50% }
.sun .where, .sun .who { display: block; line-height: 1.15 }
.sun .where { font-size: 1.12em; font-weight: 700; color: ${sun} }
.sun .who { min-width: 6.2em; max-width: 13em; overflow: hidden; text-overflow: ellipsis }
.sun .next { margin-left: .4em; padding-left: .8em; border-left: 2px solid rgba(255,255,255,.22); color: ${sun} }
.sun .next.none { visibility: hidden }
.sun .next span { display: block; line-height: 1.15 }
.sunword { margin: .5em auto 0; width: max-content; padding: .2em .7em .25em; background: var(--plate); text-shadow: none; font-size: 1.12em; white-space: nowrap; opacity: 0 }
`

export function createPanel({ panel, slot, names: runners, colors }: Pick<ViewKit, 'panel' | 'slot' | 'names' | 'colors'>) {
  panel.innerHTML = `<style>${style}</style><div class="sun"><svg viewBox="0 0 40 40"><circle class="rest" cx="20" cy="20" r="15"/><circle class="beat" cx="20" cy="20" r="15"/><circle class="disc" cx="20" cy="20" r="8"/></svg><div><span class="where"></span><span class="who"></span></div><div class="next none"><span>Next</span><b></b></div></div><p class="sunword"></p>`
  const part = <T extends Element = HTMLElement>(name: string) => panel.querySelector<T>(name)!
  const box = part('.sun'), face = part<SVGElement>('svg'), beat = part<SVGElement>('.beat'), disc = part<SVGElement>('.disc'), where = part('.where'), who = part('.who'), next = part('.next'), to = part('.next b'), word = part('.sunword')
  const light: Light = { x: 0, y: 0, z: 0, above: 0, moving: false }
  const here: Sign = { x: 0, y: 0, z: 0, color: sun, full: true, text: '' }, there: Sign = { ...here, full: false, hidden: true }, mark = createMark(slot)
  let fades: Animation | undefined, holder = -9, owner = -9, place = '', ring = -1, soon = '', own = 0, early = false

  function say(message: string, color = '') {
    word.textContent = message
    word.style.color = color
    fades?.cancel()
    fades = word.animate([{ opacity: 0 }, { opacity: 1, offset: 0.06 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], 2600)
  }

  return {
    goal: `Stand alone in the light to score, or bring its holder down for ${worth.holder} points`,
    signs: [here, there, mark.sign] as const,
    prompt(target: number, { state, tick }: ViewFrame) {
      return answers(state, tick, target) ? 'Call the light here' : null
    },
    update(frame: ViewFrame) {
      mark.update(frame)
      const { state, tick, dt, points, runners: seen } = frame
      const gone = state.next >= 0 && tick >= state.go, at = gone ? state.next : state.to, falls = landing(state, tick), coming = falls ? state.to : gone ? -1 : state.next
      lightAt(state, tick, light)
      const body = state.who >= 0 && state.who !== slot ? seen.find(r => r.slot === state.who && r.alive) : undefined
      const { x, y, z } = body ?? light, near = Math.hypot(x - here.x, y - here.y, z - here.z) < 12 ? 1 - Math.exp(-14 * dt) : 1
      here.x += (x - here.x) * near; here.y += (y + 2.6 - here.y) * near; here.z += (z - here.z) * near
      here.text = names[at]
      here.hidden = falls > 0

      const title = falls ? 'On its way' : light.moving ? 'To ' + names[at] : names[at]
      if (title !== place) where.textContent = place = title
      if (falls > 0 !== early) {
        early = falls > 0
        if (!early) say('The light is down. Now shots count')
        holder = -9
      }
      if (state.holder !== holder || state.who !== owner) {
        holder = state.holder; owner = state.who
        // Half a second outside the light saves no holder. Nothing is held then, and they are worth as much as before.
        const split = holder === CONTESTED, left = owner >= 0 && holder === NOBODY, color = owner >= 0 ? readable(colors[owner]) : split ? quiet : sun
        here.color = owner >= 0 ? color : sun
        box.classList.toggle('split', split || left)
        face.style.color = color
        who.style.color = owner >= 0 ? color : quiet
        const mine = owner === slot
        who.textContent = early ? 'No harm yet'
          : split ? owner < 0 ? 'Paused' : `Paused, ${mine ? 'you are ' : ''}worth ${worth.holder}`
          : left ? `Still worth ${worth.holder}`
          : owner < 0 ? 'Empty' : mine ? 'You hold it' : runners[owner]
      }
      // The sun beats once for every own point.
      if (points[slot] > own) disc.animate([{ transform: 'scale(1.7)' }, { transform: 'none' }], { duration: 450, easing: 'ease-out' })
      own = points[slot]
      const way = owner >= 0 ? state.beat / TICK : 0
      if (way !== ring) beat.style.strokeDashoffset = String(around * (1 - (ring = way)))

      there.hidden = coming < 0
      if (coming >= 0) {
        lightAt({ ...state, from: coming, to: coming, next: -1, go: 1, left: -clock.rest[1] }, tick, light)
        there.x = light.x; there.y = light.y + 2.6; there.z = light.z
        there.text = names[coming]
      }
      const text = coming < 0 ? '' : `${names[coming]} ${Math.max(1, Math.ceil((falls || state.go - tick) / TICK))} s`
      if (text !== soon) {
        if (text) to.textContent = text
        next.classList.toggle('none', !(soon = text))
      }
    },
    event(e: GameEvent) {
      mark.event(e)
      if (e.type !== 'map') return
      if (e.name === 'call') say(e.slot === slot ? `You call the light to the ${names[e.value]}` : `${runners[e.slot]} calls the light to the ${names[e.value]}`, readable(colors[e.slot]))
      else if (e.name === 'down' && e.slot === slot) say(`Holder down, +${e.value}`, readable(colors[slot]))
      else if (e.name === 'last' && e.slot >= 0) say(`${e.slot === slot ? 'You need' : runners[e.slot] + ' needs'} ${e.value} more`, readable(colors[e.slot]))
      else if (e.name === 'overtime') say('Overtime. The next point wins')
    },
  }
}
