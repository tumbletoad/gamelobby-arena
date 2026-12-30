import type { Sign } from '../map/view.ts'
import type { View } from '../render/engine.ts'
import { element, text, toggle } from './index.ts'

/** Part of half the screen that signs stay within. The corners and the score stay free. */
const room = { x: 0.92, y: 0.64, gap: 0.062, apart: 0.085 }

/** `side` is where the arrow of a place out of view points: -1 left, 1 right, 0 up or down. */
export interface Spot { x: number; y: number; far: number; out: boolean; side: number }

/**
 * Where a point lies on the picture, in half screen heights from the middle, `y` upward. What is out of view goes to the edge
 * to which one turns, at the height where it will come into view. What lies straight behind keeps its last side.
 */
export function project(at: { x: number; y: number; z: number }, view: Pick<View, 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'fov' | 'zoom'>, edgeX: number, edgeY: number, to: Spot) {
  const c = Math.cos(view.yaw), s = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch)
  const dx = at.x - view.x, dy = at.y - view.y, dz = at.z - view.z
  const right = dx * c - dz * s, flat = -dx * s - dz * c, away = Math.hypot(right, flat)
  const size = 1 / (Math.tan(view.fov / 2) * 9 / 16 / view.zoom)
  const ahead = flat * cp + dy * sp
  to.far = Math.hypot(away, dy)
  to.x = right * size / ahead; to.y = (dy * cp - flat * sp) * size / ahead
  to.out = ahead < 0.1 || Math.abs(to.x) > edgeX || Math.abs(to.y) > edgeY
  if (!to.out) return to
  if (ahead >= 0.1 && Math.abs(to.x) <= edgeX) to.side = 0
  else {
    if (!to.side || flat > -4 * Math.abs(right)) to.side = Math.sign(right) || 1
    const then = away * cp + dy * sp
    to.x = to.side * edgeX
    to.y = then > 0.1 ? (dy * cp - away * sp) * size / then : dy * edgeY
  }
  to.y = Math.max(-edgeY, Math.min(edgeY, to.y))
  return to
}

/** How far down a tag at the edge may stand: above the gauges in the corners, whose upper edges these are. */
export const lowest = (tops: number[]) => Math.min(0, Math.max(-room.y, ...tops.map(top => top + room.gap * 1.3)))

/** Several at one edge stand apart, each as near to its own height as there is room above the `floor`. */
export function place(taken: number[], y: number, floor: number): number {
  y = Math.max(floor, y)
  for (let i = 0; i < 40; i++) {
    const at = y + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * room.gap
    if (at >= floor && at <= room.y && !taken.some(other => Math.abs(other - at) < room.gap * 0.99)) { y = at; break }
  }
  taken.push(y)
  return y
}

/** Two places in one direction stand beside each other. The later one gives way. Returns whether there is room for its name. */
export function part(taken: { x: number; y: number }[], at: { x: number; y: number }): boolean {
  let free = true
  for (const other of taken) {
    const dx = at.x - other.x, dy = at.y - other.y, far = Math.hypot(dx, dy)
    if (far < room.apart) {
      const side = dx < 0 ? -1 : 1, more = Math.sqrt(room.apart * room.apart - dy * dy) - Math.abs(dx)
      at.x += side * more
    }
    if (Math.abs(at.x - other.x) < 0.2 && Math.abs(dy) < 0.12) free = false
  }
  taken.push({ x: at.x, y: at.y })
  return free
}

/**
 * Whatever lies behind the panel of the map stands right below it. `side` and `low` are the half width and the lower edge of the panel, in half screen heights from the middle.
 * On a small screen that is where one aims, so there it stands beside the crosshair.
 */
export function under(at: { x: number; y: number }, side: number, low: number): void {
  if (Math.abs(at.x) >= side + room.gap || at.y <= low - room.gap) return
  at.y = low - room.gap
  if (Math.hypot(at.x, at.y) < 0.12) at.x = 0.12
}

type Way = '' | 'left' | 'right' | 'up' | 'down'

/** The places of a map that matter, drawn over the picture. What is out of view is a tag at the edge with an arrow, so that nobody takes it for something in front. */
export function createSigns(parent: HTMLElement, panel: HTMLElement, corners: readonly HTMLElement[]) {
  const box = element(parent, 'signs')
  // Everything else lies over them.
  parent.prepend(box)
  const shown: { node: HTMLElement; color: string; x: number; y: number; light: number; spot: Spot; way: (v: Way) => void; word: (v: string, icon?: string) => void; full: (v: boolean) => void; named: (v: boolean) => void }[] = []
  const left: number[] = [], right: number[] = [], inside: { x: number; y: number }[] = []
  let half = innerHeight / 2, wide = innerWidth / 2, side = 0, low = 1, floor = -room.y
  // Read where the browser has the numbers anyway, never in a picture.
  const measure = () => { half = innerHeight / 2; wide = innerWidth / 2; side = panel.offsetWidth / 2 / half; low = 1 - (panel.offsetTop + panel.offsetHeight) / half; floor = lowest(corners.map(box => 1 - box.offsetTop / half)) }
  addEventListener('resize', measure)
  const watch = new ResizeObserver(measure)
  for (const box of [panel, ...corners]) watch.observe(box)

  function make() {
    const node = element(box, 'sign')
    element(node, '', 'i')
    let pointed: Way = '', drawn = ''
    const way = (to: Way) => { if (to !== pointed) node.dataset.way = pointed = to }
    const head = element(node, '', 'b'), letter = text(element(head, '', 'em')), name = text(element(node, '', 'span'))
    head.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path/></svg>')
    const path = head.querySelector('path')!
    const word = (value: string, icon = '') => { name(value); letter(icon ? '' : value.slice(0, 1)); if (icon !== drawn) path.setAttribute('d', drawn = icon) }
    return { node, color: '', x: NaN, y: NaN, light: 1, spot: { x: 0, y: 0, far: 0, out: false, side: 0 }, way, word, full: toggle(node, 'full'), named: toggle(node, 'named') }
  }

  // The browser builds shaders at the first look of each kind of sign, and a picture waits for them. This one goes through all of them during the countdown, too faint to see.
  let trial: ReturnType<typeof make> | null = make(), looks = 0
  function rehearse({ node, way, word, full, named }: ReturnType<typeof make>) {
    if (looks % 6 === 0) { const step = looks / 6; way((['', 'left', '', 'up'] as const)[step % 4]); named(step % 4 === 2); full(step > 3); word('A' + step, step % 2 ? 'M4 12L12 4L20 12L12 20Z' : '') }
    node.style.color = '#fff'; node.style.opacity = '0.01'; node.style.transform = `translate(${looks}px,40px)`
    if (++looks > 60) { node.remove(); trial = null }
  }

  /** With `close` all of them stay on also near by. */
  return function update(signs: readonly Sign[] = [], view: View, on: boolean, close = false) {
    while (shown.length < signs.length) shown.push(make())
    if (trial) rehearse(trial)
    // Very wide screens keep the signs where the eye can reach them.
    const edgeX = Math.min(wide / half, 1.9) * room.x
    left.length = right.length = inside.length = 0
    shown.forEach((mark, i) => {
      const sign = signs[i]
      let light = 0
      if (sign && on && !sign.hidden) {
        const spot = project(sign, view, edgeX, room.y, mark.spot)
        if (!spot.out || !spot.side) under(spot, side, low)
        const clear = spot.out || part(inside, spot), { x, y: height, far, out, side: turn } = spot
        const y = out && turn ? place(turn < 0 ? left : right, height, floor) : height
        mark.way(!out ? '' : turn < 0 ? 'left' : turn ? 'right' : y < 0 ? 'down' : 'up')
        const middle = Math.hypot(x, y)
        // Near by, the thing itself says enough.
        light = (close || sign.close ? 1 : Math.min(1, Math.max(0, (far - 6) / 4))) * (out ? 0.65 : middle < 0.1 ? 0.22 : middle < 0.2 ? 0.22 + (middle - 0.1) * 6 : 0.82)
        // On whole pixels the letters stay sharp, and the browser needs no extra shader for soft edges, which it would build during play.
        const grid = devicePixelRatio, px = Math.round((wide + x * half) * grid) / grid - wide, py = Math.round((half - y * half) * grid) / grid - half
        if (px !== mark.x || py !== mark.y) mark.node.style.transform = `translate(${mark.x = px}px,${mark.y = py}px)`
        if (sign.color !== mark.color) mark.node.style.color = mark.color = sign.color
        mark.word(sign.text, sign.icon); mark.full(sign.full); mark.named(!out && clear && middle < 0.55)
      }
      if (Math.abs(light - mark.light) > 0.015 || (light === 0) !== (mark.light === 0)) mark.node.style.opacity = String(mark.light = light)
    })
  }
}
