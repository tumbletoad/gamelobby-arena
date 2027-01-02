// The client of somebody who only watches. It sends nothing and guesses nothing: it shows what the host told, a moment later.
// That moment is long enough for a message that is late or lost, because the next one tells the same again. See broadcast.ts.
import type { Match } from 'gamelobby-sdk'
import type { MapSim } from '../map/contract.ts'
import { clamp } from '../sim/math.ts'
import { createRunner } from '../sim/runner.ts'
import { steps } from '../sim/tuning.ts'
import type { GameEvent, Projectile, Runner } from '../sim/types.ts'
import { World } from '../sim/world.ts'
import { unpack } from './broadcast.ts'
import type { Client, Frame, NetStats, VisibleRunner } from './client.ts'
import { pose, stepMs, tread } from './playback.ts'
import { isPractice, slotsFor } from './slots.ts'
import { checkMap, type Snapshot } from './snapshot.ts'

/** Steps that the picture is behind the newest one. */
export const delay = steps(0.15)
/** Further off than this the picture jumps there, for example in a page that was out of sight. Otherwise it goes a little faster or slower, by `hurry` at most. */
const jump = steps(0.5), hurry = 0.2
/** What is older than this nobody needs any more. */
const memory = steps(2)
/** Steps between two pictures up to which everybody glides from one to the other. */
const glide = steps(0.1)

/** Everybody in the frame is a whole runner. `self` is nobody: a dead runner without a slot, whom the camera takes along. */
export function createViewer({ map, match }: { map: MapSim; match: Match }): Client {
  const slots = slotsFor(match, map), practice = !!map.practice || isPractice(slots), slot = slots.length
  // Never steps. It lends its place, its machine and the names of its rules.
  const world = new World(map, { teams: slots.map(s => s.team), settings: match.mapSettings, random: () => 0 })
  checkMap(world)
  const self = Object.assign(createRunner(slot, -1), { alive: false }), { rules, space, items } = world
  const net: NetStats = { rttMs: 0, jitterMs: 0, delayMs: delay * stepMs, loss: 0, silentMs: 0, error: 0, corrections: 0,
    maxError: 0, sent: 0, received: 0, ack: 0, pending: 0, serverTick: 0, unconfirmed: false, capacity: 1 }
  let history: Snapshot[] = [], due: GameEvent[] = []
  let arrived = 0, view = 0, prior = 0, start = 0, closed = false

  function receive(data: Uint8Array, now = performance.now()) {
    const news = closed ? null : unpack(data, world), latest = history.at(-1)
    if (!news) return
    const { pictures, events } = news, { tick } = pictures.at(-1)!
    // Whatever a late one tells was in the one that overtook it.
    if (latest && tick <= latest.tick) return
    if (!latest) { view = pictures[0].tick; prior = start = now }
    const known = latest?.tick ?? view
    history = [...history, ...pictures.filter(s => s.tick > known || !latest)].filter(s => s.tick > tick - memory)
    due = [...due, ...events.filter(e => e.tick > known)].filter(e => e.tick > tick - memory)
    arrived = now
    net.received += data.length
  }

  function between(a: Snapshot, b: Snapshot | undefined, f: number) {
    const whole = !!b && b.tick - a.tick <= glide
    const runners = a.runners.map((r, i): Runner & VisibleRunner => {
      const next = b?.runners[i]
      // Nobody runs this far between two pictures. It is a new life, a new round or a jump of the machine.
      const go = whole && Math.abs(next!.x - r.x) + Math.abs(next!.y - r.y) + Math.abs(next!.z - r.z) < 3
      // Only the body glides. What they have and do changes with the word of it, which comes with the picture that holds it.
      const { tool, tether, tetherX, tetherY, tetherZ, safeLeft, shield } = r
      const shown = { ...r, ...pose(r, go ? next! : r, f), tool, tether, tetherX, tetherY, tetherZ, safeLeft, shield }
      // The height of a stair comes with its event, as in the picture of whoever climbs it. Only then can a camera soften it.
      if (go) for (const e of due) if (e.type === 'step' && e.slot === i && e.tick > a.tick && e.tick <= b!.tick) shown.y -= e.rise * f
      return shown
    })
    const projectiles: Projectile[] = []
    for (const p of a.projectiles) {
      const next = whole ? b.projectiles.find(o => o.id === p.id) : p
      // It ends on the way to the next picture.
      if (!next) continue
      const on = runners[p.stuck]
      projectiles.push(on ? { ...p, x: on.x + p.ox, y: on.y + p.oy, z: on.z + p.oz }
        : { ...p, x: p.x + (next.x - p.x) * f, y: p.y + (next.y - p.y) * f, z: p.z + (next.z - p.z) * f })
    }
    return { runners, projectiles }
  }

  function frame(now: number): Frame | null {
    const latest = history.at(-1)
    if (!latest || closed) return null
    const elapsed = Math.max(0, now - prior)
    prior = now
    net.silentMs = now - arrived
    const goal = latest.tick + (now - arrived) / stepMs - delay, off = goal - view
    // After a long silence the host may be anywhere. Until then the picture stands still on the last thing it said.
    const skips = off > jump
    view = Math.min(latest.tick, skips ? goal : Math.max(view, view + elapsed / stepMs * (1 + clamp(off / jump, -hurry, hurry))))
    let at = history.length - 1
    while (at > 0 && history[at].tick > view) at--
    const a = history[at], b = history[at + 1]
    net.serverTick = a.tick
    const { runners, projectiles } = between(a, b, b ? clamp((view - a.tick) / (b.tick - a.tick), 0, 1) : 0)
    Object.assign(rules.state, a.state)
    rules.machine(view, space.machine)
    tread(runners, space)
    // They come with the first picture that holds what they did, because a map asks its state whether a word is still true.
    // Whatever a jump went over is gone, or whoever looks away for a minute would hear the end of it all at once.
    const events = skips ? [] : due.filter(e => e.tick <= a.tick)
    due = due.filter(e => e.tick > a.tick)
    return {
      practice, time: (now - start) / 1000, dt: elapsed / 1000, tick: view, view,
      liveFrom: a.liveFrom, overAt: a.overAt, outcome: a.outcome, phase: a.overAt ? 'over' : view > a.liveFrom ? 'live' : 'countdown',
      spawn: null, self, zoom: 1, authorityAlive: false, missedLife: false, runners, projectiles,
      items: items.map((item, i) => ({ ...item, wait: a.waits[i] })), machine: space.machine, space, state: a.state,
      targets: rules.targets, score: rules.score, points: a.points, teamPoints: a.teamPoints, tally: a.tally, events, cues: [], net,
    }
  }

  return { slot, slots, practice, receive, frame, dispose() { closed = true; history = []; due = [] } }
}
