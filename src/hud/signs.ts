import type { Sign } from '../map/view.ts'
import type { View } from '../render/engine.ts'
import { arrowhead, over, type Seen } from './friends.ts'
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

/** Several at one edge stand apart, each as near to its own height as there is room above the `floor`. `em` is the font size of the screen in half screen heights. */
export function place(taken: number[], y: number, floor: number, em: number): number {
  const gap = Math.max(room.gap, 1.66 * em)
  y = Math.max(floor, y)
  for (let i = 0; i < 40; i++) {
    const at = y + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * gap
    if (at >= floor && at <= room.y && !taken.some(other => Math.abs(other - at) < gap * 0.99)) { y = at; break }
  }
  taken.push(y)
  return y
}

/** From the middle of a sign to its tips, how far the tip of its arrow stands out from there, and half the width of the arrow, in font sizes. */
const tip = 1.1, peak = 0.76, wing = 0.92
/** How far beside another sign one has to stand, in font sizes, when it is `up` higher or lower and so many of their arrows point at the other. */
const beyond = (up: number, arrows: number) => Math.max(2 * tip - up, arrows ? Math.min(tip + wing, 2 * tip + peak - up) : 0, arrows > 1 ? Math.min(2 * wing, 2 * (tip + peak) - up) : 0)

/** A sign in view, and on which side it has its arrow: 1 above, -1 below. */
interface Standing { x: number; y: number; floor?: number }
/**
 * Places in one direction stand beside each other. The later one gives way, to where it has the shortest way.
 * `em` is the font size of the screen in half screen heights. On a small screen the letters keep their size, so there the signs need more of it.
 */
export function part(taken: Standing[], at: Standing, em: number): void {
  const { x, y, floor = 0 } = at
  const apart = (other: Standing) => {
    const up = y - other.y, need = beyond(Math.abs(up) / em, +(floor * up < 0) + +((other.floor ?? 0) * up > 0))
    // A little air, which also takes what is lost when signs go to whole pixels.
    return Math.max(need > 0 ? (need + 0.17) * em : 0, Math.sqrt(Math.max(0, room.apart * room.apart - up * up)))
  }
  const fits = (to: number) => taken.every(other => Math.abs(to - other.x) >= apart(other) - 1e-9)
  if (!fits(x)) {
    let best = Infinity
    for (const other of taken) for (const to of [other.x + apart(other), other.x - apart(other)]) if (Math.abs(to - x) < Math.abs(best - x) - 1e-9 && fits(to)) best = to
    at.x = best
  }
  taken.push({ x: at.x, y, floor })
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

/** Whether somebody `far` away in metres stands so close that the thing itself says enough. `was` is the answer before. A sign is there or gone, and does not blink for whoever stands on the border. */
export const beside = (far: number, was: boolean) => far < (was ? 8 : 7)

/**
 * Whether a place lies a floor above (1) or below (-1) the feet and so near that nobody gets there straight ahead. `up` is how much higher its floor is
 * and `across` the way there on the flat, in metres. It takes 3 m of height and a rise of one in five, more than a walk uphill. `was` is the answer before:
 * it stays until less than 2.2 m are left or the rise is below one in seven, so it does not blink on a ramp or for whoever strafes at the border.
 */
export function storey(up: number, across: number, was: number): number {
  const side = Math.sign(up), on = side === was
  return Math.abs(up) >= (on ? 2.2 : 3) && Math.abs(up) >= across / (on ? 7 : 5) ? side : 0
}

/** From the top of somebody up to the middle of their sign: half the sign and a small gap, in the font size of the screen, and some air in metres, which counts close by and through a glass. */
export const lift = 1.35, air = 0.07

/** Where a sign lies on the picture, and half the width of its name, or 0. All in half screen heights. The name is below the sign, or `above` it. `covers` turns true when the name has to give way. */
export interface Lying { x: number; y: number; name: number; above?: boolean; /** On which side it has its arrow, 1 above and -1 below. */ floor?: number; /** A tag at the edge, which is a plain square. */ tag?: boolean; covers: boolean }

/** From the middle of a sign to the middle of its name, upward, and half the height of the name, in font sizes. */
const hangs = ({ above, floor }: Lying) => above ? 1.66 : floor === -1 ? -2.32 : -1.66, thick = 0.6
/**
 * Whether the name of one of the signs would lie on another sign, on its arrow, or on the name of one that comes before it. `was` is the answer before:
 * a name comes back only with some air around it, so it does not blink while two signs drift past each other.
 */
export function crowded(signs: readonly Lying[], i: number, em: number, was: boolean): boolean {
  const own = signs[i]!, air = was ? 0.35 : 0, wide = own.name / em + air, high = thick + air
  return signs.some((other, j) => {
    if (j === i) return false
    const across = Math.abs(own.x - other.x) / em, up = (own.y - other.y) / em + hangs(own), dx = Math.max(0, across - wide), dy = Math.max(0, Math.abs(up) - high)
    if (other.tag ? dx < 0.78 && dy < 0.78 : dx + dy < tip) return true
    const on = up * (other.floor ?? 0)
    if (other.floor && on + high > 0 && dx < wing && dx + Math.max(0, on - high) < tip + peak) return true
    return j < i && other.name > 0 && across < wide + other.name / em && Math.abs(up - hangs(other)) < high + thick
  })
}
/** Seconds a name stays away after the last arrowhead behind it, so that it does not flicker while friends run past. */
const hold = 0.3

/**
 * Whether there is room for the arrowhead whose tip is at a point. A sign wins over it. The name of a sign gives way, because the sign says enough
 * and nothing else tells a friend from an enemy without the colours. `em` is the font size of the screen in half screen heights.
 */
export function clear(signs: Lying[], x: number, y: number, em: number): boolean {
  const middle = y + 0.4 * em, half = 0.4 * em
  if (signs.some(({ x: at, y: height, floor = 0 }) => Math.abs(x - at) + Math.min(Math.abs(middle - height), Math.abs(middle - height - peak * floor * em)) < 1.1 * em + half * 1.4)) return false
  for (const sign of signs) {
    const away = sign.above ? middle - sign.y : sign.y - middle
    if (sign.name > 0 && Math.abs(x - sign.x) < sign.name + half && away > 0 && away < (sign.floor === -1 ? 3 : 2.3) * em + half) sign.covers = true
  }
  return true
}

/** The sign of the others, from its dark edge inwards. Straight sides, and filled like everything on the screen. */
const eight = `<svg class="eight" viewBox="-10 -10 20 20">${[8.2, 7.2, 5.9].map(a => { const b = (a * 0.4142).toFixed(2); return `<path d="M-${b}-${a}H${b}L${a}-${b}V${b}L${b} ${a}H-${b}L-${a} ${b}V-${b}Z"/>` }).join('')}</svg>`

/** The arrow of a place on another floor: a chevron along the edge of the sign, in its colour and with its dark edge. Below the sign it is the same upside down. */
const chevron = (() => {
  const shape = (from: number, to: number, wide: number) => `M${-wide} ${(wide - from).toFixed(2)}V${(wide - to).toFixed(2)}L0 ${-to}L${wide} ${(wide - to).toFixed(2)}V${(wide - from).toFixed(2)}L0 ${-from}Z`
  return `<svg class="floor" viewBox="-1 -1.9 2 1.7"><path d="${shape(1.16, tip + peak, wing)}"/><path d="${shape(1.3, 1.72, 0.78)}"/></svg>`
})()

type Way = '' | 'left' | 'right' | 'up' | 'down'

/** The places of a map that matter, drawn over the picture. What is out of view is a tag at the edge with an arrow, so that nobody takes it for something in front. */
export function createSigns(parent: HTMLElement, panel: HTMLElement, corners: readonly HTMLElement[], friends = 0) {
  const box = element(parent, 'signs')
  // Everything else lies over them.
  parent.prepend(box)
  // The signs of the goals lie over these.
  const heads = Array.from({ length: friends }, () => { const node = element(box, 'friend'); node.innerHTML = arrowhead; return { node, x: NaN, y: NaN, on: false } })
  const lying: (Lying & { far: number; mark: ReturnType<typeof make> })[] = [], spot: Spot = { x: 0, y: 0, far: 0, out: false, side: 0 }
  const shown: { node: HTMLElement; color: string; x: number; y: number; light: number; spot: Spot; way: (v: Way) => void; word: (v: string, icon?: string) => void; full: (v: boolean) => void; theirs: (v: boolean) => void; above: (v: boolean) => void; named: (v: boolean) => void; higher: (v: boolean) => void; lower: (v: boolean) => void; back: number; crowded: boolean; beside: boolean; floor: number }[] = []
  const left: number[] = [], right: number[] = [], inside: Standing[] = []
  let half = innerHeight / 2, wide = innerWidth / 2, em = 0.031, side = 0, low = 1, floor = -room.y
  // Read where the browser has the numbers anyway, never in a picture.
  const measure = () => { half = innerHeight / 2; wide = innerWidth / 2; em = parseFloat(getComputedStyle(box).fontSize) / half; side = panel.offsetWidth / 2 / half; low = 1 - (panel.offsetTop + panel.offsetHeight) / half; floor = lowest(corners.map(box => 1 - box.offsetTop / half)) }
  addEventListener('resize', measure)
  const watch = new ResizeObserver(measure)
  for (const box of [panel, ...corners]) watch.observe(box)

  function make() {
    const node = element(box, 'sign')
    element(node, '', 'i')
    node.insertAdjacentHTML('beforeend', eight + chevron)
    let pointed: Way = '', drawn = ''
    const way = (to: Way) => { if (to === pointed) return; pointed = to; if (to) node.dataset.way = to; else delete node.dataset.way }
    const head = element(node, '', 'b'), letter = text(element(head, '', 'em')), name = text(element(node, '', 'span'))
    head.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path/></svg>')
    const path = head.querySelector('path')!
    const word = (value: string, icon = '') => { name(value); letter(icon ? '' : value.slice(0, 1)); if (icon !== drawn) path.setAttribute('d', drawn = icon) }
    return { node, color: '', x: NaN, y: NaN, light: 1, spot: { x: 0, y: 0, far: 0, out: false, side: 0 }, way, word, full: toggle(node, 'full'), theirs: toggle(node, 'theirs'), above: toggle(node, 'above'), named: toggle(node, 'named'), higher: toggle(node, 'higher'), lower: toggle(node, 'lower'), back: 0, crowded: false, beside: false, floor: 0 }
  }

  // The browser builds shaders at the first look of each kind of sign, and a picture waits for them. This one goes through all of them during the countdown, too faint to see.
  let trial: ReturnType<typeof make> | null = make(), looks = 0
  if (friends) { const head = element(trial.node, 'friend'); head.innerHTML = arrowhead; head.style.opacity = '1' }
  function rehearse({ node, way, word, full, theirs, named, higher, lower }: ReturnType<typeof make>) {
    if (looks % 6 === 0) { const step = looks / 6; way((['', 'left', '', 'up'] as const)[step % 4]); named(step % 4 === 2); full(step > 3 && step < 12); theirs(step > 7); higher(step % 8 === 2 || step % 8 === 4); lower(step % 8 === 6); word('A' + step, step % 2 ? 'M4 12L12 4L20 12L12 20Z' : '') }
    node.style.color = '#fff'; node.style.opacity = '0.01'; node.style.transform = `translate(${looks}px,40px)`
    if (++looks > 96) { node.remove(); trial = null }
  }

  // On whole pixels the letters stay sharp, and the browser needs no extra shader for soft edges, which it would build during play.
  function move(mark: { node: HTMLElement; x: number; y: number }, x: number, y: number) {
    const grid = devicePixelRatio, px = Math.round((wide + x * half) * grid) / grid - wide, py = Math.round((half - y * half) * grid) / grid - half
    if (px !== mark.x || py !== mark.y) mark.node.style.transform = `translate(${mark.x = px}px,${mark.y = py}px)`
  }

  /** With `close` all of them stay on also near by. `seen` are the friends in sight, who get an arrowhead each. `feet` is the height of the floor under the player. */
  return function update(signs: readonly Sign[] = [], view: View, time: number, on: boolean, close = false, seen: readonly Pick<Seen, 'x' | 'y' | 'z' | 'eye'>[] = [], feet = NaN) {
    while (shown.length < signs.length) shown.push(make())
    if (trial) rehearse(trial)
    // Very wide screens keep the signs where the eye can reach them.
    const edgeX = Math.min(wide / half, 1.9) * room.x
    left.length = right.length = inside.length = lying.length = 0
    shown.forEach((mark, i) => {
      const sign = signs[i]
      let light = 0
      if (sign && on && !sign.hidden) {
        const spot = project(sign, view, edgeX, room.y, mark.spot), above = !!sign.above && !spot.out
        if (above) spot.y += lift * em + air / (Math.tan(view.fov / 2) * 9 / 16 / view.zoom * spot.far)
        mark.floor = sign.ground === undefined || above ? 0 : storey(sign.ground - feet, Math.hypot(sign.x - view.x, sign.z - view.z), mark.floor)
        const step = spot.out ? 0 : mark.floor
        // A name or an arrow on top needs its own room below the panel.
        if (!spot.out || !spot.side) under(spot, side, low - (above ? 0.4 : step > 0 ? 0.3 : 0) * em)
        const at = { x: spot.x, y: spot.y, floor: step }, { y: height, far, out, side: turn } = spot
        if (!out) part(inside, at, em)
        const { x } = at
        const y = out && turn ? place(turn < 0 ? left : right, height, floor, em) : height
        mark.way(!out ? '' : turn < 0 ? 'left' : turn ? 'right' : y < 0 ? 'down' : 'up')
        const middle = Math.hypot(x, y)
        mark.beside = beside(far, mark.beside)
        // Right below a place nothing else says that it is up there.
        light = mark.beside && !close && !sign.close && mark.floor < 1 ? 0 : out ? 1 : middle < 0.1 ? 0.22 : middle < 0.2 ? 0.22 + (middle - 0.1) * 6 : 0.82
        move(mark, x, y)
        if (sign.color !== mark.color) mark.node.style.color = mark.color = sign.color
        mark.word(sign.text, sign.icon); mark.full(sign.full); mark.theirs(!!sign.theirs); mark.above(above); mark.higher(step > 0); mark.lower(step < 0)
        if (light) lying.push({ x, y, name: !out && middle < 0.55 ? (0.24 * sign.text.length + 0.4) * em : 0, above, floor: step, tag: out, covers: false, far: far + +mark.crowded, mark })
      } else { mark.beside = false; mark.floor = 0 }
      if (Math.abs(light - mark.light) > 0.015 || (light === 0) !== (mark.light === 0)) mark.node.style.opacity = String(mark.light = light)
    })
    // The nearest place keeps its name. One without counts as a metre farther, so two at one distance do not take turns.
    lying.sort((a, b) => a.far - b.far)
    lying.forEach((sign, i) => { if (sign.name && (sign.mark.crowded = crowded(lying, i, em, sign.mark.crowded))) sign.name = 0 })
    heads.forEach((head, i) => {
      const friend = on && seen[i]
      let shows = false
      if (friend) {
        const { x, y, z, eye } = friend, { x: right, y: up, out } = project({ x, y: y + eye + over, z }, view, wide / half, 1, spot)
        shows = !out && clear(lying, right, up, em)
        if (shows) move(head, right, up)
      }
      if (shows !== head.on) head.node.style.opacity = (head.on = shows) ? '1' : '0'
    })
    for (const { name, covers, mark } of lying) {
      if (covers) mark.back = time + hold
      mark.named(name > 0 && time >= mark.back)
    }
  }
}
