import type { Preferences } from '../client/preferences.ts'
import { Tool } from '../sim/types.ts'

const shapes: Record<Preferences['crosshair'], string> = {
  dot: '<circle class="dot" r="2.2"/>',
  cross: '<path d="M-13 0H-5M5 0H13M0-13V-5M0 5V13"/>',
  'dot-cross': '<path d="M-14 0H-7M7 0H14M0-14V-7M0 7V14"/><circle class="dot" r="1.7"/>',
  circle: '<circle r="9"/><circle class="dot" r="1.5"/>',
}
/** What a shot did. Each has its own shape, so nobody needs the colour. */
const marks = {
  hit: ['M-17-17L-9-9M17-17L9-9M-17 17L-9 9M17 17L9 9', '#ffffff'],
  head: ['M-17-17L-9-9M17-17L9-9M-17 17L-9 9M17 17L9 9M-6-24L0-18L6-24', '#ffffff'],
  broke: ['M-25-18L-18-25M25-18L18-25M-25 18L-18 25M25 18L18 25', '#8fe3f5'],
  kill: ['M0-21L21 0L0 21L-21 0Z', '#ff6a4d'],
  /** A line that found nothing to hold on to. */
  miss: ['M-9.900-9.900A14 14 0 0 1 9.900-9.900M9.900 9.900A14 14 0 0 1-9.900 9.900', '#ffffff'],
} as const
const arc = 'M-16.800 24.400A29.600 29.600 0 0 0 16.800 24.400', arcLength = 35.8

/** The middle of the screen: a crosshair, short marks for what a shot did, and the return of the Ram. */
export function crosshair(parent: HTMLElement) {
  const box = document.createElement('div')
  parent.append(box)
  const twice = (d: string, more = '') => `<path class="under" d="${d}"/><path d="${d}"${more}/>`
  box.outerHTML = `<svg class="aim" viewBox="-60 -60 120 120"><g class="edge"></g><g class="cross"></g>
    ${Object.entries(marks).map(([id, [d, color]]) => `<g class="mark ${id}" style="color:${color}">${twice(d)}</g>`).join('')}
    <g class="ramming">${twice(arc, ` stroke-dasharray="${arcLength}"`)}</g></svg>`
  const svg = parent.querySelector<SVGElement>('.aim')!
  const edge = svg.querySelector('.edge')!, cross = svg.querySelector('.cross')!
  const node = Object.fromEntries(Object.keys(marks).map(id => [id, svg.querySelector('.' + id)!])) as Record<keyof typeof marks, Element>
  const ram = svg.querySelector('.ramming')!, line = ram.querySelector<SVGElement>('path:last-child')!
  let shown = -1, visible = true, wide = false

  function flash(id: keyof typeof marks, size: number, ms: number) {
    node[id].animate([
      { opacity: 1, transform: `scale(${size * 1.25})` },
      { opacity: 1, transform: `scale(${size})`, offset: 0.25 },
      { opacity: 0, transform: `scale(${size})` },
    ], { duration: ms, easing: 'ease-out' })
  }

  return {
    configure(p: Preferences) {
      edge.innerHTML = cross.innerHTML = shapes[p.crosshair]
      svg.style.setProperty('--cross', p.crosshairColor)
    },
    hit(amount: number, head: boolean) { flash(head ? 'head' : 'hit', 0.8 + Math.min(0.5, amount / 140), 190 + amount * 1.5) },
    broke() { flash('broke', 1, 260) },
    /** Says it alone. The hit that did it steps back. */
    kill() {
      for (const id of ['hit', 'head', 'broke'] as const) for (const a of node[id].getAnimations()) a.cancel()
      flash('kill', 1.1, 560)
    },
    miss() { flash('miss', 1, 240) },
    clear() { for (const a of svg.getAnimations({ subtree: true })) a.cancel() },
    update(ready: number, active: boolean, tool: number, wait: number) {
      if (active !== visible) svg.style.opacity = (visible = active) ? '' : '0'
      if (Math.abs(ready - shown) > 0.004 || (ready === 1 && shown !== 1)) {
        if (ready === 1 && shown > 0 && active) ram.animate([{ opacity: 1, transform: 'scale(1.12)' }, { opacity: 1, transform: 'none', offset: 0.4 }, { opacity: 0 }], 420)
        shown = ready
        ram.classList.toggle('wait', ready < 1)
        line.style.strokeDashoffset = String(arcLength * (1 - ready))
      }
      // Slow tools show their next shot by closing the cross.
      const open = tool !== Tool.riveter && tool !== Tool.arc && wait > 0
      if (open || wide) cross.setAttribute('transform', `scale(${1 + wait * 0.7})`)
      if (open || wide) edge.setAttribute('transform', `scale(${1 + wait * 0.7})`)
      wide = open
    },
  }
}
