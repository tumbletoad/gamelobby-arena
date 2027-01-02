import type { Frame } from '../net/client.ts'
import { TICK } from '../sim/tuning.ts'
import { element, readable, scale, text, toggle, type HudOptions } from './index.ts'

const nth = (n: number) => n + (['st', 'nd', 'rd'][n - 1] ?? 'th')

/** Who is ahead, by how much and how long it lasts. The own side is always on the left. A viewer has none and sees Ember there, or the best of all. In practice it is the only side with somebody on it. */
export function createScore(parent: HTMLElement, { slots, self, colors, teamNames }: HudOptions) {
  const box = element(parent, 'score')
  element(box, 'back fades')
  const teams = teamNames.length > 0, viewer = !slots[self], team = slots[self]?.team ?? Math.min(...slots.map(s => s.team))
  const side = (name: string) => {
    const node = element(box, 'side ' + name)
    const label = element(node, 'fades', 'span'), number = element(node, '', 'b'), bar = element(node, 'bar fades')
    return { node, label, name: text(label), number: text(number), fill: scale(element(bar, '', 'i')), bar, pips: [] as ((on: boolean) => void)[] }
  }
  // A small arrow marks the own team.
  const own = side(teams && !viewer ? 'own team' : 'own'), clock = element(box, 'clock'), other = side('other')
  const time = text(element(clock, '', 'span')), aim = element(clock, 'fades', 'small'), first = text(aim), passed = toggle(aim, 'hidden'), hurry = toggle(clock, 'hurry')
  const hide = [toggle(own.node, 'hidden'), toggle(other.node, 'hidden')], hideAll = toggle(box, 'hidden')
  let goal = -1, unit = '', aims = ''

  /** Few points are drawn one by one, many as a bar. */
  function scaleTo(points: number) {
    goal = points
    aims = points > 0 ? `First to ${points}${unit && ' ' + unit}` : ''
    for (const part of [own, other]) {
      part.pips = []
      part.bar.querySelectorAll('u').forEach(node => node.remove())
      part.bar.classList.toggle('pips', points > 0 && points <= 7)
      part.bar.classList.toggle('hidden', points <= 0)
      if (points > 0 && points <= 7) part.pips = Array.from({ length: points }, () => toggle(element(part.bar, '', 'u'), 'on'))
    }
  }
  function show(part: typeof own, name: string, color: string, points: number) {
    part.name(name)
    part.node.style.color = color
    part.number(Math.round(points))
    part.fill(goal > 0 && !part.pips.length ? points / goal : 0)
    part.pips.forEach((pip, i) => pip(i < Math.round(points)))
  }

  return {
    box,
    update({ score, points, teamPoints, state, tick, phase, practice, overAt, net }: Frame) {
      // A yard to practise in counts nothing and has no clock.
      hideAll(practice && !score)
      // Without anybody on the other side nobody can take down so many.
      const kills = /^kills?$/.test(score?.unit ?? ''), most = practice && kills ? 0 : score?.goal ?? 0
      if (most !== goal) { unit = score?.unit ?? ''; scaleTo(most) }
      const ends = score?.ends ? state[score.ends] : 0
      const left = ends ? Math.max(0, Math.ceil((ends - (overAt || tick)) / TICK)) : 0
      // The own clock runs ahead of the host and stands at zero until the host is there too. A round that is live then has two equal on top, for anything else ends
      // it in that step. In the own way of a map for teams it is the clock of a phase, and another one follows.
      const extra = phase === 'live' && ends > 0 && (kills || !teams) && net.serverTick >= ends
      time(!ends ? '' : extra ? 'Overtime' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`)
      // The goal is gone then, and also behind the results. There only what the numbers count stays.
      const counts = phase === 'over' && goal > 0 && unit !== ''
      first(counts ? unit : aims)
      passed(extra || phase === 'over' && !counts)
      hurry(phase === 'live' && ends > 0 && left <= (score?.hurry ?? 30))
      hide[1](practice)
      if (teams) {
        const against = 1 - team
        show(own, teamNames[team], readable(colors[viewer ? slots.findIndex(s => s.team === team) : self]), teamPoints[team] ?? 0)
        const rival = slots.findIndex(s => s.team === against)
        if (rival >= 0) show(other, teamNames[against], readable(colors[rival]), teamPoints[against] ?? 0)
        return
      }
      if (viewer) {
        const [first, second] = slots.map((_, i) => i).sort((a, b) => points[b] - points[a] || a - b)
        show(own, slots[first].name, readable(colors[first]), points[first])
        if (second !== undefined) show(other, slots[second].name, readable(colors[second]), points[second])
        return
      }
      // Alone against everybody, the best of the others is the one who matters.
      let best = -1, place = 1, tied = false
      for (let slot = 0; slot < slots.length; slot++) {
        if (slot === self) continue
        if (points[slot] > points[self]) place++
        tied ||= points[slot] === points[self]
        if (best < 0 || points[slot] > points[best]) best = slot
      }
      // Nobody leads before the first point.
      show(own, practice || points.every(count => !count) ? 'You' : `You, ${tied ? 'tied ' : ''}${nth(place)}`, readable(colors[self]), points[self])
      if (best >= 0) show(other, slots[best].name, readable(colors[best]), points[best])
    },
  }
}
