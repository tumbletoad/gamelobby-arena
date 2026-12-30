// The score and the panel of a map stand where the head of somebody goes by who jumps close in front or stands on a floor above.
// While somebody in sight is behind them they fade. The clock and the lines beside the panel lose only their plate.
import type { Frame } from '../net/client.ts'
import type { View } from '../render/engine.ts'
import { project, type Spot } from './signs.ts'

/** Seconds between two looks for a free line, and from the last free one until the block is back. */
const pause = 0.1, hold = 0.3
/** What has to show: the helmet and the chest. Their height in parts of the one of the eyes, and half their size in metres. */
const parts = [{ up: 1, half: 0.2 }, { up: 0.72, half: 0.26 }]

/** A box on the screen, in half screen heights from the middle, `y` upward. */
export interface Box { left: number; right: number; top: number; bottom: number }

/** The score, the panel and what stands on a plate beside it. Read where the browser has the numbers anyway, never in a picture. */
export function boxes(score: HTMLElement, panel: HTMLElement): readonly Box[] {
  const found: Box[] = [], known = new Set<Element>()
  const measure = () => {
    found.length = 0
    const half = innerHeight / 2, middle = innerWidth / 2
    // The map puts its lines into the panel later.
    for (const node of [score, panel, ...panel.querySelectorAll('.plate, .news')]) {
      if (!known.has(node)) { known.add(node); watch.observe(node) }
      const { left, right, top, bottom, width } = node.getBoundingClientRect()
      if (width) found.push({ left: (left - middle) / half, right: (right - middle) / half, top: 1 - top / half, bottom: 1 - bottom / half })
    }
  }
  const watch = new ResizeObserver(measure)
  addEventListener('resize', measure)
  measure()
  return found
}

export type Scene = Pick<Frame, 'self' | 'runners' | 'time'> & { space: Pick<Frame['space'], 'sees' | 'water'> }

const touches = (box: Box, x: number, y: number, half: number) => x > box.left - half && x < box.right + half && y > box.bottom - half && y < box.top + half

/**
 * Answers whether the block has to fade. It asks for a free line to the very part that is behind it, so the fading never tells of anybody whom the picture does not show.
 * `runners` are those whom the picture may show, and `watching` is the slot of the one whose eyes it uses, or -1 for the own ones.
 */
export function createAside() {
  const spot: Spot = { x: 0, y: 0, far: 0, out: false, side: 0 }
  let next = -Infinity, last = -Infinity
  return ({ self, runners, time, space }: Scene, view: Pick<View, 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'fov' | 'zoom'>, boxes: readonly Box[], watching = -1): boolean => {
    if (time < next) return time - last < hold
    let below: boolean | undefined
    for (const r of runners) {
      if (!r.alive || r.slot === self.slot || r.slot === watching) continue
      for (const { up, half } of parts) {
        const y = r.y + r.eye * up, { x: right, y: height, far, out } = project({ x: r.x, y, z: r.z }, view, Infinity, Infinity, spot)
        if (out) continue
        const size = half / (Math.tan(view.fov / 2) * 9 / 16 / view.zoom * far)
        if (!boxes.some(box => touches(box, right, height, size))) continue
        next = time + pause
        // Water hides whoever dives from everybody above it.
        below ??= space.water(view.x, view.y, view.z) > view.y
        if (space.water(r.x, y, r.z) > y !== below || !space.sees(view.x, view.y, view.z, r.x, y, r.z)) continue
        last = time
        return true
      }
    }
    return time - last < hold
  }
}
