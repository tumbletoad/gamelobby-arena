import type { Sign } from '../map/view.ts'
import type { View } from '../render/engine.ts'
import { element, text, toggle } from './index.ts'

/** Part of half the screen that signs stay within. The corners and the score stay free. */
const room = { x: 0.84, y: 0.64 }

/** Where a point lies on the picture, in half screen heights from the middle, `y` upward. What is out of view goes to the edge on its side. */
export function project(at: { x: number; y: number; z: number }, view: Pick<View, 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'fov' | 'zoom'>, edgeX: number, edgeY: number, to: { x: number; y: number; far: number; out: boolean }) {
  const c = Math.cos(view.yaw), s = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch)
  const dx = at.x - view.x, dy = at.y - view.y, dz = at.z - view.z
  const right = dx * c - dz * s, flat = -dx * s - dz * c, ahead = flat * cp + dy * sp, up = dy * cp - flat * sp
  const scale = 1 / (Math.tan(view.fov / 2) * 9 / 16 / view.zoom) / Math.abs(ahead)
  to.far = Math.hypot(dx, dy, dz)
  to.x = right * scale; to.y = up * scale
  to.out = ahead < 0.1 || Math.hypot(to.x / edgeX, to.y / edgeY) > 1
  if (to.out) {
    const way = Math.hypot(right / edgeX, up / edgeY) || 1
    to.x = right / way; to.y = up / way
  }
  return to
}

/** The places of a map that matter, drawn over the picture. */
export function createSigns(parent: HTMLElement) {
  const box = element(parent, 'signs')
  const shown: { node: HTMLElement; color: string; x: number; y: number; light: number; word: (v: string) => void; full: (v: boolean) => void; named: (v: boolean) => void }[] = []
  const spot = { x: 0, y: 0, far: 0, out: false }
  let half = innerHeight / 2, wide = innerWidth / 2
  addEventListener('resize', () => { half = innerHeight / 2; wide = innerWidth / 2 })

  function make() {
    const node = element(box, 'sign')
    element(node, '', 'i')
    const letter = text(element(node, '', 'b')), name = text(element(node, '', 'span'))
    return { node, color: '', x: NaN, y: NaN, light: 1, word: (value: string) => { name(value); letter(value.slice(0, 1)) }, full: toggle(node, 'full'), named: toggle(node, 'named') }
  }

  /** With `close` they stay on also near by. */
  return function update(signs: readonly Sign[] = [], view: View, on: boolean, close = false) {
    while (shown.length < signs.length) shown.push(make())
    // Very wide screens keep the signs where the eye can reach them.
    const edgeX = Math.min(wide / half, 1.9) * room.x
    shown.forEach((mark, i) => {
      const sign = signs[i]
      let light = 0
      if (sign && on && !sign.hidden) {
        const { x, y, far, out } = project(sign, view, edgeX, room.y, spot)
        const middle = Math.hypot(x, y)
        // Near by, the thing itself says enough.
        light = (close ? 1 : Math.min(1, Math.max(0, (far - 6) / 4))) * (out ? 0.55 : middle < 0.1 ? 0.22 : middle < 0.2 ? 0.22 + (middle - 0.1) * 6 : 0.82)
        const px = x * half, py = -y * half
        if (!(Math.abs(px - mark.x) + Math.abs(py - mark.y) < 0.2)) mark.node.style.transform = `translate(${(mark.x = px).toFixed(1)}px,${(mark.y = py).toFixed(1)}px)`
        if (sign.color !== mark.color) mark.node.style.color = mark.color = sign.color
        mark.word(sign.text); mark.full(sign.full); mark.named(!out && middle < 0.55)
      }
      if (Math.abs(light - mark.light) > 0.015 || (light === 0) !== (mark.light === 0)) mark.node.style.opacity = String(mark.light = light)
    })
  }
}
