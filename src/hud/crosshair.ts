import type { Preferences } from '../client/preferences.ts'
import { Tool } from '../sim/types.ts'

const shapes: Record<Preferences['crosshair'], string> = {
  dot: '<circle class="dot" r="2.2"/>',
  cross: '<path d="M-13 0H-5M5 0H13M0-13V-5M0 5V13"/>',
  'dot-cross': '<path d="M-14 0H-7M7 0H14M0-14V-7M0 7V14"/><circle class="dot" r="1.7"/>',
  circle: '<circle r="9"/><circle class="dot" r="1.5"/>',
}
const mark = 'M-17-17L-9-9M17-17L9-9M-17 17L-9 9M17 17L9 9'
const arc = 'M-24.2 14A28 28 0 0 0 24.2 14'
const arcLength = 58.7

/** The middle of the screen: a crosshair, short hit marks and the return of the Ram. */
export function crosshair(parent: HTMLElement) {
  const box = document.createElement('div')
  parent.append(box)
  box.outerHTML = `<svg class="aim" viewBox="-60 -60 120 120"><g class="edge"></g><g class="cross"></g>
    <path class="mark" d="${mark}"/><path class="ramming" d="${arc}" stroke-dasharray="${arcLength}"/></svg>`
  const svg = parent.querySelector<SVGElement>('.aim')!
  const edge = svg.querySelector('.edge')!, cross = svg.querySelector('.cross')!
  const hits = svg.querySelector('.mark')!, ram = svg.querySelector<SVGElement>('.ramming')!
  let shown = -1, visible = true, wide = false

  return {
    configure(p: Preferences) {
      edge.innerHTML = cross.innerHTML = shapes[p.crosshair]
      svg.style.setProperty('--cross', p.crosshairColor)
    },
    hit(amount: number, head: boolean, kill: boolean) {
      const size = kill ? 1.5 : 0.8 + Math.min(0.5, amount / 140)
      hits.animate([
        { opacity: 1, transform: `scale(${size * 1.25})`, stroke: kill ? '#ff5038' : head ? '#ffd02e' : '#ffffff' },
        { opacity: 1, transform: `scale(${size})`, offset: 0.25 },
        { opacity: 0, transform: `scale(${size})` },
      ], { duration: kill ? 520 : 190 + amount * 1.5, easing: 'ease-out' })
    },
    clear() { for (const a of hits.getAnimations()) a.cancel() },
    update(ready: number, active: boolean, tool: number, wait: number) {
      if (active !== visible) svg.style.opacity = (visible = active) ? '' : '0'
      if (Math.abs(ready - shown) > 0.004 || (ready === 1 && shown !== 1)) {
        shown = ready
        ram.classList.toggle('wait', ready < 1)
        ram.style.strokeDashoffset = String(arcLength * (1 - ready))
      }
      // Slow tools show their next shot by closing the cross.
      const open = tool !== Tool.riveter && tool !== Tool.arc && wait > 0
      if (open || wide) cross.setAttribute('transform', `scale(${1 + wait * 0.7})`)
      if (open || wide) edge.setAttribute('transform', `scale(${1 + wait * 0.7})`)
      wide = open
    },
  }
}
