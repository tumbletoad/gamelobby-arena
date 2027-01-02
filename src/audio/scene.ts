import type { Machine } from '../map/contract.ts'
import type { Vec } from '../sim/math.ts'
import type { ArenaAudio } from './engine.ts'

/** One thing in a map that makes a sound now and then. */
export interface Bit {
  id: string
  /** Where it is. With several in reach each time another one sounds. */
  at: Vec | readonly Vec[]
  /** Shortest and longest pause in seconds, from one start to the next. */
  every: readonly [number, number]
  gain?: number
  /** Below 1 is a larger thing of the same kind, above 1 a smaller one. */
  pitch?: number
  /** How far the pitch strays to both sides, as a share. */
  stray?: number
  /** Metres within which it sounds at all. */
  reach?: number
  /** Asked each time it is due, with the machine as it stands now. */
  when?: (machine: Machine) => boolean
}

/** What a map sounds like when nobody fights: single things, each in its place, with silence in between. No pause is like the one before, and nothing repeats in step with anything else. */
export function createScene(audio: Pick<ArenaAudio, 'play'>, bits: readonly Bit[], machine: () => Machine | undefined = () => undefined, random: () => number = Math.random) {
  // Most pauses are short and a few long, as with drops or gusts. The first ones start somewhere in the middle.
  const pause = ({ every: [least, most] }: Bit) => least + (most - least) * random() ** 1.7
  const list = bits.map(bit => ({ bit, places: Array.isArray(bit.at) ? bit.at as readonly Vec[] : [bit.at as Vec], left: pause(bit) * random(), last: -1 }))
  return {
    update(ear: Vec, dt: number) {
      for (const one of list) {
        const { bit, places } = one
        // A long frame must not make up for what it missed.
        if ((one.left -= Math.min(dt, .1)) > 0) continue
        one.left = pause(bit)
        const now = bit.when && machine()
        if (now && !bit.when!(now)) continue
        const reach = (bit.reach ?? 36) ** 2
        let found = -1, near = 0, again = false
        for (let i = 0; i < places.length; i++) {
          const p = places[i]
          if ((p.x - ear.x) ** 2 + (p.y - ear.y) ** 2 + (p.z - ear.z) ** 2 > reach) continue
          if (i === one.last) { again = true; continue }
          // Each of those in reach gets the same chance.
          if (random() * ++near < 1) found = i
        }
        // The last one only when it is alone in reach.
        if (found < 0 && again) found = one.last
        if (found < 0) continue
        one.last = found
        const stray = bit.stray ?? .06
        audio.play(bit.id, { position: places[found], gain: (bit.gain ?? 1) * (.7 + .3 * random()), pitch: (bit.pitch ?? 1) * (1 + stray * (2 * random() - 1)) })
      }
    },
  }
}
export type Scene = ReturnType<typeof createScene>
