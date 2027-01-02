import type { Sign, ViewFrame, ViewKit } from '../../src/map/view.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { createMark } from './mark.ts'
import { stationNames, stations } from './plan.ts'
import { CONTESTED, NOBODY, answers, clock, landing, lightAt, worth, type Light } from './sim.ts'

// Says who scores, what one can do about it and where the light goes next. The place stands there only while nobody holds the light.
// The ring around the sun is the way to the next point of the holder and wears their colour, also while somebody else in the light pauses them, because they stay worth five.
// Two signs in the picture show the same two stations: a full one where the light is, an empty one where it goes next.
// Before the first light of a round lands there is only the empty one.
// The first one rides on the head of the holder while the eyes of the picture see them, and says who that is. It wears a target then, because a letter always
// stands for a place. The host sends a runner a moment before they come into view, so being in the frame is not enough. Out of sight it is back over the light.
// A third one marks a wheel that can call the light.

const sun = '#fff1d2', quiet = '#c9d0d0', around = 2 * Math.PI * 15
const target = 'M3 12a9 9 0 1 1 18 0a9 9 0 1 1-18 0zM5.7 12a6.3 6.3 0 1 0 12.6 0a6.3 6.3 0 1 0-12.6 0zM9.1 12a2.9 2.9 0 1 1 5.8 0a2.9 2.9 0 1 1-5.8 0z'
const names = stationNames.map(name => name[0].toUpperCase() + name.slice(1))
/** Metres from the eyes to the top of the helmet, seconds in which a sign goes from the light to a runner or back, and metres to a light that one has to climb to. */
const helmet = 0.18, swap = 0.15, climb = 3
type Word = Extract<GameEvent, { type: 'map' }>
const readable = (color: string) => `color-mix(in oklab, ${color} 72%, white)`

const style = `
.sun, .sun .now { display: inline-flex; align-items: center; gap: .55em; text-align: left; white-space: nowrap }
.sun { padding: .25em .9em .3em .5em }
.sun svg { width: 2.7em; height: 2.7em; flex: none; color: ${quiet} }
.sun circle { fill: none; stroke-width: 4 }
.sun .disc { fill: currentColor; transform-origin: 50% 50% }
.sun.split .disc { fill: ${quiet} }
.sun .rest { stroke: rgba(255,255,255,.2) }
.sun .beat { stroke: currentColor; stroke-dasharray: ${around}; transform: rotate(-90deg); transform-origin: 50% 50% }
.sun .where, .sun .who { display: flex; max-width: 17em; line-height: 1.15; white-space: pre }
.sun .where { font-size: 1.12em; font-weight: 700; color: ${sun} }
.sun .who { min-width: 6.2em }
.sun i { flex: none; font-style: normal }
.sun i + b { font-weight: inherit; overflow: hidden; text-overflow: ellipsis }
.sun .next { margin-left: .4em; padding-left: .8em; border-left: 2px solid rgba(255,255,255,.22); color: ${sun} }
.sun .next.none { visibility: hidden }
.sun .next span { display: block; line-height: 1.15 }
`

/** What the runner in `slot` reads about an event, and which runner it is about. The panel names the next light in the picture of the call, and the clock at the top says that it is overtime. */
export function lineOf(e: { name: string; value: number; slot: number }, slot: number, runners: readonly string[]): [message: string, about?: number] | null {
  const mine = e.slot === slot, who = mine ? 'You' : runners[e.slot]
  if (e.name === 'down') return mine ? [`Holder down, +${e.value}`, slot] : null
  // The points go on while the line stands. What was reached stays true.
  if (e.name === 'last') return e.slot < 0 ? null : [`${who} reached ${e.value} points`, e.slot]
  return e.name === 'overtime' ? ['Take the lead to win'] : null
}

/** The same for a viewer, for whom everybody is somebody else. */
export function toldOf(e: { name: string; value: number; slot: number }, runners: readonly string[]): [message: string, about?: number] | null {
  if (e.name === 'down') return [`${runners[e.slot]} took the holder down, +${e.value}`, e.slot]
  return e.name === 'overtime' ? ['The next to lead wins'] : lineOf(e, runners.length, runners)
}

export function createPanel({ panel, newsLine, slot, names: runners, colors, viewer = false }: Pick<ViewKit, 'panel' | 'newsLine' | 'slot' | 'names' | 'colors' | 'viewer'>) {
  panel.innerHTML = `<style>${style}</style><div class="sun plate"><div class="now fades"><svg viewBox="0 0 40 40"><circle class="rest" cx="20" cy="20" r="15"/><circle class="beat" cx="20" cy="20" r="15"/><circle class="disc" cx="20" cy="20" r="8"/></svg><div>${['where', 'who'].map(name => `<span class="${name}"><i></i><b></b><i class="after"></i></span>`).join('')}</div></div><div class="next none"><span>Next light</span><b></b></div></div>`
  const part = <T extends Element = HTMLElement>(name: string) => panel.querySelector<T>(name)!
  const box = part('.sun'), face = part<SVGElement>('svg'), beat = part<SVGElement>('.beat'), disc = part<SVGElement>('.disc'), who = part('.who'), next = part('.next'), to = part('.next b'), say = newsLine()
  /** A line that may have the name of a runner in it. A name that is too long gives way to what is said about it. */
  function line(at: string) {
    const nodes = [part(at + ' i'), part(at + ' b'), part(at + ' .after')]
    let shown = ''
    return (...words: string[]) => { if (shown !== (shown = words.join('\n'))) nodes.forEach((node, i) => { node.textContent = words[i] ?? '' }) }
  }
  const first = line('.where'), second = line('.who')
  const light: Light = { x: 0, y: 0, z: 0, above: 0, moving: false }
  const here: Sign = { x: 0, y: 0, z: 0, color: sun, full: true, text: '' }, there: Sign = { ...here, full: false, hidden: true }, mark = createMark(slot)
  /** Whom the first sign rides on, or -1 for the light, since when, and how far it was from there at that moment. On its way back it follows nobody. */
  let rides = -1, since = -Infinity, offX = 0, offY = 0, offZ = 0
  let holder = -9, owner = -9, ring = -1, soon = '', own = 0, early = false
  /** Height of the floor on which the own feet stood last. A jump changes nothing. */
  let feet: number | undefined
  /** What stands beside the panel because of a word of the rules, and how to take it back. */
  const words = new Set<{ e: Word; back(): void }>()
  /** Whether a word is still true. One that got lost on the way is sent again, so it can come when things have gone on. */
  function holds(e: Word, { points, phase }: ViewFrame) {
    // What it brought stays theirs, also when it decided the match.
    if (e.name === 'down') return true
    if (phase === 'over') return false
    // Five points later comes the next word about them, or the end.
    return e.name !== 'last' || points[e.slot] < e.value + 5
  }

  return {
    goal: viewer ? `Whoever stands alone in the light scores. Taking its holder down brings ${worth.holder} points` : `Stand alone in the light to score, or bring its holder down for ${worth.holder} points`,
    earns: `Hold the light alone +${worth.second} per second · Take down its holder +${worth.holder}`,
    signs: [here, there, mark.sign] as const,
    prompt(target: number, { state, tick }: ViewFrame) {
      return answers(state, tick, target) ? 'Call the light here' : null
    },
    update(frame: ViewFrame) {
      mark.update(frame)
      for (const word of words) if (!holds(word.e, frame)) { word.back(); words.delete(word) }
      const { state, tick, time, points, runners: seen, self, phase } = frame
      const gone = state.next >= 0 && tick >= state.go, at = gone ? state.next : state.to, falls = landing(state, tick), coming = falls ? state.to : gone ? -1 : state.next
      lightAt(state, tick, light)
      const body = state.who >= 0 && state.who !== slot ? seen.find(r => r.slot === state.who && r.alive && frame.sees?.(r) !== false) : undefined
      const { x, z } = body ?? light, y = body ? body.y + body.eye + helmet : light.y + 2.6, on = body ? state.who : -1
      // Only the change from one to the other takes a moment. After that the sign sits exactly on its place, also on a runner at full speed.
      if (on !== rides) { rides = on; since = time; offX = here.x - x; offY = here.y - y; offZ = here.z - z }
      const rest = Math.hypot(offX, offY, offZ) < 12 ? Math.max(0, 1 - (time - since) / swap) ** 2 : 0
      here.x = x + offX * rest; here.y = y + offY * rest; here.z = z + offZ * rest
      here.above = !!body; here.on = rest ? -1 : on
      here.ground = body ? undefined : light.y
      here.text = body ? runners[state.who] : names[at]
      here.icon = body ? target : ''
      // Among several in the light only one is worth five, so their sign stays on also from close by.
      here.close = !!body && state.holder !== state.who
      here.hidden = falls > 0

      if (falls > 0 !== early) {
        early = falls > 0
        if (!early) say('The light is down. Now shots count')
        holder = -9
      }
      // Half a second outside the light saves no holder. Nothing is held then, and they are worth as much as before.
      const split = state.holder === CONTESTED, left = state.who >= 0 && state.holder === NOBODY
      if (state.holder !== holder || state.who !== owner) {
        holder = state.holder; owner = state.who
        const color = owner >= 0 ? readable(colors[owner]) : split ? quiet : sun
        here.color = owner >= 0 ? color : sun
        box.classList.toggle('split', split || left)
        face.style.color = color
        who.style.color = owner >= 0 ? color : quiet
      }
      if (self.grounded || feet === undefined) feet = self.y
      // The brass in the floor knows the way up. As soon as the next place is known it leads there, and no longer to this one.
      const below = stations[stationNames[at]].at[1] - feet > climb && (gone || state.next < 0)
      if (early) second('No shot counts yet')
      else if (split && (owner < 0 || owner === slot)) second(viewer ? 'Several stand in it' : 'Be alone in the light')
      else if (owner < 0) second(below && !viewer ? 'Follow the floor arrows' : 'Empty')
      else if (owner === slot) second('Stay alone in the light')
      else if (split || left) second(`+${worth.holder} for taking `, runners[owner], ' down')
      else second(`+${worth.holder} for taking them down`)
      if (falls) first('The light is coming')
      else if (holder === CONTESTED) first('Contested, nobody scores')
      else if (holder === NOBODY) first(light.moving ? 'To ' + names[at] : names[at])
      else if (holder === slot) first('You score')
      else first('', runners[holder], ' scores')
      // The sun beats once for every own point.
      if (points[slot] > own) disc.animate([{ transform: 'scale(1.7)' }, { transform: 'none' }], { duration: 450, easing: 'ease-out' })
      own = points[slot]
      const way = owner >= 0 ? state.beat / TICK : 0
      if (way !== ring) beat.style.strokeDashoffset = String(around * (1 - (ring = way)))

      there.hidden = coming < 0
      if (coming >= 0) {
        lightAt({ ...state, from: coming, to: coming, next: -1, go: 1, left: -clock.rest[1] }, tick, light)
        there.x = light.x; there.y = light.y + 2.6; there.z = light.z; there.ground = light.y
        there.text = names[coming]
      }
      // During the countdown no sign stands over it yet, and a name alone tells nobody where it is.
      const text = coming < 0 || phase === 'countdown' ? '' : `${names[coming]}, ${Math.max(1, Math.ceil((falls || state.go - tick) / TICK))} s`
      if (text !== soon) {
        if (text) to.textContent = text
        next.classList.toggle('none', !(soon = text))
      }
    },
    event(e: GameEvent, frame: ViewFrame) {
      mark.event(e)
      if (e.type !== 'map' || !holds(e, frame)) return
      const line = viewer ? toldOf(e, runners) : lineOf(e, slot, runners)
      if (line) words.add({ e, back: say(...line) })
    },
  }
}
