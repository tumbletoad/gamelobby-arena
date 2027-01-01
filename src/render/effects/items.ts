// Things that lie in the arena. While one is away, a ring on its place fills up. When it is back, a collar of air says so.
import type { Frame } from '../../net/client.ts'
import { items as rules, DT } from '../../sim/tuning.ts'
import type { GameEvent } from '../../sim/types.ts'
import type { Kit } from './kit.ts'
import { air, light } from './looks.ts'
import { sheet } from './sheet.ts'
import type { SpriteLook } from './sprites.ts'

const track = light('#dfe9ea', 1.1)
const breath: SpriteLook = { cells: sheet.jet, life: [0.25, 0.4], size: [0.05, 0.15], from: air.plain, cover: 0.4, lit: 1, erode: 0.5, root: 0.1, fade: 0.8, soft: 0.1 }

export class Items {
  private readonly kit: Kit
  /** Seconds left when last seen, per item. */
  private readonly left: number[]

  constructor(kit: Kit) {
    this.kit = kit
    this.left = kit.options.level.items.map(() => 0)
  }

  update(frame: Frame): void {
    frame.items.forEach((item, i) => {
      const left = item.wait * DT
      // A gauge starts once, when the item goes. It runs on the card from then on.
      if (left > 0 && (this.left[i] === 0 || left > this.left[i]! + 0.5)) {
        const all = rules[item.kind].wait * DT
        this.kit.rings.add('gauge', item.x, item.y + 0.02, item.z, 0, 1, 0, 0.46, 0.46, all, 0.035, track, 0.35, left - all)
      }
      this.left[i] = left
    })
  }

  event(e: Extract<GameEvent, { type: 'pickup' | 'return' }>, frame: Frame): void {
    const item = frame.items[e.item]
    if (!item) return
    const { rings, sprites } = this.kit, { x, y, z } = item
    if (e.type === 'return') {
      rings.add('air', x, y + 0.05, z, 0, 1, 0, 0.46, 0.95, 0.34, 0.03, air.bright)
      rings.add('air', x, y + 0.75, z, 0, 1, 0, 0.75, 0.3, 0.3, 0.025, air.bright, 0, 0.05)
      sprites.spray(breath, 9, x, y + 0.1, z, 0, 0.35, 0, 1.8, 3, 1)
      this.kit.flash(x, y + 0.8, z, '#eef6f7', 2, 4, 0.3)
    } else if (e.slot !== this.kit.options.self) {
      rings.add('air', x, y + 0.75, z, 0, 1, 0, 0.5, 0.1, 0.18, 0.025, air.bright)
    }
  }
}
