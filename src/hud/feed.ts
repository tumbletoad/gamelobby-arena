import type { Frame } from '../net/client.ts'
import type { Cause, GameEvent } from '../sim/types.ts'
import { newer, type Rank } from '../sim/volley.ts'
import { arrowhead } from './friends.ts'
import { element, readable, type HudOptions } from './index.ts'

export const causes: Record<Cause, string> = {
  riveter: 'Riveter', breaker: 'Breaker', arc: 'Arc', piledriver: 'Piledriver', plumbline: 'Plumbline',
  charge: 'Charge', ram: 'Ram', fall: 'Fall', machine: 'Machine', water: 'Water',
}

/** What took them down. The host says whether it counts. A friend who did it gets nothing, and the word says why. */
export const word = (e: Extract<GameEvent, { type: 'death' }>): string => e.attacker >= 0 && !e.run ? 'Team kill' : causes[e.cause]

/** The short list of who took down whom. */
export function createFeed(parent: HTMLElement, { slots, self, colors }: Pick<HudOptions, 'slots' | 'self' | 'colors'>) {
  const box = element(parent, 'feed'), team = slots[self]?.team ?? -1
  const fade = [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }]
  /** A line that is about others. All of it is this bright, the tool as well. */
  const faint = [{ opacity: 0.7 }, { opacity: 0.7, offset: 0.7 }, { opacity: 0 }]
  /** When each line happened. */
  const listed = new WeakMap<Element, Rank>()
  function named(slot: number) {
    const node = document.createElement('span')
    node.textContent = slots[slot]?.name ?? ''
    node.style.color = readable(colors[slot])
    if (slot !== self && team >= 0 && slots[slot].team === team) node.insertAdjacentHTML('afterbegin', arrowhead)
    return node
  }
  return {
    box,
    /** Writes a line, or returns false for a fall after the end, which counts for nobody. */
    fell(e: Extract<GameEvent, { type: 'death' }>, frame: Pick<Frame, 'overAt'>): boolean {
      if (frame.overAt && e.tick > frame.overAt) return false
      const own = e.slot === self || e.attacker === self, line = element(box, own ? 'own' : '')
      const how = document.createElement('em')
      how.textContent = word(e)
      if (e.attacker >= 0 && e.attacker !== e.slot) line.append(named(e.attacker), how, named(e.slot))
      else line.append(how, named(e.slot))
      // The word of an earlier fall can come later. The list goes by the steps of the host, and within one by the order in which it tells them.
      const when: Rank = { tick: e.tick, at: e.tick, kind: 0, amount: 0 }
      listed.set(line, when)
      ;[...box.children].find(other => newer(listed.get(other)!, when))?.before(line)
      while (box.children.length > 3) box.firstElementChild!.remove()
      line.animate(own ? fade : faint, { duration: own ? 5500 : 3500 }).onfinish = () => line.remove()
      return true
    },
  }
}
