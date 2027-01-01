// A small arrowhead over every friend in sight, so that nobody needs the colour of a suit to know a friend from an enemy.
// It says no more than the eyes do: a friend behind a wall has none, and neither has anybody where there are no teams.
import type { Frame } from '../net/client.ts'
import type { View } from '../render/engine.ts'

/** Seconds it outlives the last free line to a friend, so that it does not flicker behind a railing. It waits where the friend was seen then, so it does not tell where somebody runs behind a wall. */
const linger = 0.15
/** Metres from the eyes up to a clear gap over the helmet, whose top is 0.18 m above the eyes of whoever stands upright. */
export const over = 0.22
/** In the font size of the screen: how wide it is, 8 pixels at 1080p, its dark edge, and the gap below its tip, on top of the one in metres. */
const wide = 0.48, edge = 0.09, gap = 0.27

/** Light with a dark edge, so it holds against the sun and in shade. Two plain filled shapes, as everything on the screen. */
export const arrowhead = (() => {
  const w = wide / 2, h = wide * 0.66, left = w + edge * 1.8, top = h + edge
  const at = (n: number) => +n.toFixed(3)
  return `<svg viewBox="${at(-left)} ${at(-top)} ${at(2 * left)} ${at(top + edge * 1.6)}" style="left:${at(-left)}em;bottom:${at(gap - edge * 1.6)}em;width:${at(2 * left)}em;height:${at(top + edge * 1.6)}em"><path fill="rgba(12,16,18,.9)" d="M${at(-left)} ${at(-top)}H${at(left)}L0 ${at(edge * 1.6)}Z"/><path fill="#f6f2ea" d="M${at(-w)} ${at(-h)}H${at(w)}L0 0Z"/></svg>`
})()

export type Scene = Pick<Frame, 'self' | 'runners' | 'time'> & { space: Pick<Frame['space'], 'sees'> }

/** Where a friend was when last in sight. */
export interface Seen { slot: number; x: number; y: number; z: number; eye: number; time: number }

/** Answers which friends are in sight of whoever's eyes the picture has: the own ones, or those of the runner in the slot `watching`. */
export function createFriends() {
  /** One for each slot. */
  const seen: Seen[] = [], found: Seen[] = []
  let owner = -1
  return ({ self, runners, time, space }: Scene, eye: Pick<View, 'x' | 'y' | 'z'>, watching = -1): readonly Seen[] => {
    found.length = 0
    const eyes = watching < 0 ? self : runners.find(r => r.slot === watching)
    // Beside a fallen body the picture has nobody's eyes.
    if (!eyes?.alive || eyes.team < 0) { owner = -1; return found }
    if (eyes.slot !== owner) { owner = eyes.slot; seen.length = 0 }
    for (const r of runners) {
      if (r.slot === eyes.slot || r.team !== eyes.team) continue
      const last = seen[r.slot] ??= { slot: r.slot, x: 0, y: 0, z: 0, eye: 0, time: -Infinity }
      if (!r.alive) { last.time = -Infinity; continue }
      // The helmet, then the chest.
      if (space.sees(eye.x, eye.y, eye.z, r.x, r.y + r.eye, r.z) || space.sees(eye.x, eye.y, eye.z, r.x, r.y + r.eye * 0.72, r.z)) { last.x = r.x; last.y = r.y; last.z = r.z; last.eye = r.eye; last.time = time }
      if (time - last.time <= linger) found.push(last)
    }
    return found
  }
}
