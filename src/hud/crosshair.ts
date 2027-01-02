import type { Preferences } from '../client/preferences.ts'

const shapes: Record<Preferences['crosshair'], string> = {
  dot: '<circle class="dot" r="2.2"/>',
  cross: '<path d="M-13 0H-5M5 0H13M0-13V-5M0 5V13"/>',
  'dot-cross': '<path d="M-14 0H-7M7 0H14M0-14V-7M0 7V14"/><circle class="dot" r="1.7"/>',
  circle: '<circle r="9"/><circle class="dot" r="1.5"/>',
}
/** What a shot did. Each has its own shape, so nobody needs the colour. Around a shield four corners stay open, they spring apart when it breaks, and on the body the mark is closed. */
const marks = {
  shield: ['M-18-11L-11-18M18-11L11-18M-18 11L-11 18M18 11L11 18', '#d6f1f6'],
  hit: ['M-17-17L-9-9M17-17L9-9M-17 17L-9 9M17 17L9 9', '#ffffff'],
  head: ['M-17-17L-9-9M17-17L9-9M-17 17L-9 9M17 17L9 9M-6-24L0-18L6-24', '#ffffff'],
  broke: ['M-19-11L-15-15-11-19M19-11L15-15 11-19M-19 11L-15 15-11 19M19 11L15 15 11 19', '#ffffff'],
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
  let shown = -1, visible = true, whole = true

  /** `light` is how much of it one sees. */
  function flash(id: keyof typeof marks, size: number, ms: number, light = 1) {
    node[id].animate([
      { opacity: light, transform: `scale(${size * 1.25})` },
      { opacity: light, transform: `scale(${size})`, offset: 0.25 },
      { opacity: 0, transform: `scale(${size})` },
    ], { duration: ms, easing: 'ease-out' })
  }

  return {
    configure(p: Preferences) {
      edge.innerHTML = cross.innerHTML = shapes[p.crosshair]
      svg.style.setProperty('--cross', p.crosshairColor)
    },
    hit(amount: number, head: boolean, shield = false, light = 1) { flash(shield ? 'shield' : head ? 'head' : 'hit', 0.8 + Math.min(0.5, amount / 140), 190 + amount * 1.5, light) },
    /** The whole moment is its own, so no other mark stands in it. */
    broke(light = 1) {
      for (const id of ['shield', 'hit', 'head'] as const) for (const a of node[id].getAnimations()) a.cancel()
      node.broke.animate([{ opacity: light, transform: 'scale(.9)' }, { opacity: light, transform: 'scale(1.75)', offset: 0.3 }, { opacity: light, transform: 'scale(1.95)', offset: 0.55 }, { opacity: 0, transform: 'scale(2.05)' }], { duration: 380, easing: 'ease-out' })
    },
    /** Says it alone. The hit that did it steps back. */
    kill() {
      for (const id of ['shield', 'hit', 'head', 'broke'] as const) for (const a of node[id].getAnimations()) a.cancel()
      flash('kill', 1.1, 560)
    },
    miss() { flash('miss', 1, 240) },
    clear() { for (const a of svg.getAnimations({ subtree: true })) a.cancel() },
    /** `ready` is the return of the Ram. `fires` says whether the trigger works. Until then the arms of the crosshair stand further out and are dimmer, and a dot alone is open. */
    update(ready: number, active: boolean, fires: boolean) {
      if (active !== visible) svg.style.opacity = (visible = active) ? '' : '0'
      if (Math.abs(ready - shown) > 0.004 || (ready === 1 && shown !== 1)) {
        if (ready === 1 && shown > 0 && active) ram.animate([{ opacity: 1, transform: 'scale(1.12)' }, { opacity: 1, transform: 'none', offset: 0.4 }, { opacity: 0 }], 420)
        shown = ready
        ram.classList.toggle('wait', ready < 1)
        line.style.strokeDashoffset = String(arcLength * (1 - ready))
      }
      if (fires !== whole) svg.classList.toggle('waits', !(whole = fires))
    },
  }
}
