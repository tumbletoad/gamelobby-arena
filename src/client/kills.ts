import type { ViewFrame, ViewKit } from '../map/view.ts'
import type { NetStats } from '../net/client.ts'
import { TICK, steps } from '../sim/tuning.ts'

/** So many kills before the end somebody hears of it. */
const near = 5
/** Before this part of the goal is reached the lead changes with every good fight, and from then on nobody hears of it twice within `pause`. */
const settled = 1 / 4, pause = steps(30)
/** A line stays until it is read, and the next one waits for it. What is no longer true goes at once. */
const reading = steps(3)

/** Whether a line is still true, by who leads, or -1 while two are equal, with how many kills, and the seconds left. */
type Truth = (leader: number, best: number, left: number) => boolean

/**
 * What the score at the top does not say by itself: that the own side took the lead or lost it, and that the end is near.
 * Who of the others is ahead stands up there all the time, so it is no news. In `practice` nobody is on the other side.
 */
export function createKills({ newsLine, audio, slot, team, names, practice, viewer = false, sides: named = [] }: Pick<ViewKit, 'newsLine' | 'audio' | 'slot' | 'team' | 'names' | 'viewer'> & { practice: boolean; sides?: readonly string[] }) {
  const say = newsLine(), alone = viewer ? !named.length : team < 0, own = alone ? slot : team
  /** The line on the screen, and what takes it away. */
  let shown: { holds: Truth; take: () => void } | undefined
  /** The last word on the lead: 1 that it is ours, -1 that we lost it, 0 none so far. Whoever never led has lost nothing. */
  let lead = 0
  /** For a viewer: who led when somebody last heard of it. */
  let last = -1
  /** The end of the round for the sound of the last minute, from the word about it on. */
  let ends = 0
  let told = -Infinity, free = -Infinity, close = false, minute = false, extra = false
  return {
    goal: practice ? 'Practice' : viewer ? `${alone ? 'Everybody fights alone' : 'One team against the other'}. The most kills win` : alone ? 'Take down everybody else' : 'Take down the other team',
    update({ points, teamPoints, state, tick, phase, net }: Pick<ViewFrame, 'points' | 'teamPoints' | 'state' | 'tick' | 'phase'> & { net: Pick<NetStats, 'serverTick'> }, goal: number) {
      const live = phase === 'live' && state.until > 0
      const sides = alone ? points : teamPoints, best = Math.max(...sides), first = sides.indexOf(best), left = (state.until - tick) / TICK
      // Nobody leads while two are equal.
      const leader = first === sides.lastIndexOf(best) ? first : -1, ours = leader === own
      if (tick >= free) shown = undefined
      else if (shown && !(live && shown.holds(leader, best, left))) { shown.take(); shown = undefined; free = tick }
      if (!live) return
      const line = (message: string, holds: Truth, about?: number) => { shown = { holds, take: say(message, about) }; free = tick + reading }
      const who = viewer ? (alone ? names : named)[leader] : ours ? alone ? 'You' : 'We' : alone ? names[leader] : 'They', s = viewer || alone && !ours ? 's' : ''
      if (tick >= free) {
        if (left <= 0) {
          // The own clock runs ahead. A round that is live when the host is there too has two equal on top. The clock at the top names the overtime in the same
          // picture, so the line only says what to do.
          if (!extra && net.serverTick >= state.until) { extra = true; line(viewer ? 'The next to lead wins' : 'Take the lead to win', now => now < 0) }
        } else if (!minute && left <= 60) {
          minute = true
          // Whoever comes into a round later than that reads the clock, and hears nothing either.
          if (left > 55) { ends = state.until; line('One minute left', (_now, _count, more) => more > 0) }
        } else if (leader >= 0 && !close && goal > 2 * near && best >= goal - near) {
          close = true; told = tick; last = leader; lead = ours ? 1 : lead && -1
          line(`${who} need${s} ${goal - best} more`, (now, count) => now === leader && count === best, leader)
        } else if (leader >= 0 && best >= goal * settled && tick >= told + pause && (viewer ? leader !== last : ours ? lead < 1 : lead > 0)) {
          told = tick; last = leader; if (!viewer) lead = ours ? 1 : -1
          line(`${who} lead${s}`, now => now === leader, leader)
        }
      }
      // The sounds go with the words.
      audio.score(tick, ends, lead)
    },
  }
}
