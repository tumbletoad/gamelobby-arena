// What others see of somebody in a world: the steps of the simulation, mixed for each picture as in the game, and the rig on top.
import { RunnerRig, type Anatomy, type Ground } from '../../src/render/runner/index.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import type { Space } from '../../src/sim/space.ts'
import type { GameEvent, Runner } from '../../src/sim/types.ts'

/** A runner after a step, with what happened to them in it. Null is a cut: another place or another life. */
export type Step = Runner & { events?: GameEvent[] } | null
export interface Picture { rig: RunnerRig; who: Runner; /** Its time in steps. */ time: number; /** How many pictures in a row they have been in view, from 1. */ shown: number }

/** The floor as the game feels it for the feet, by a little box. */
export const feel = (space: Space): Ground => {
  const under = createTrace()
  return (x, y, z, floor) => {
    space.sweep(under, x, y + 0.55, z, x, y - 0.6, z, 0.05, 0.05, 0.05, Blocks.runners)
    if (under.t >= 1 || under.inside) return false
    floor.y = y + 0.5 - 1.15 * under.t; floor.nx = under.nx; floor.ny = under.ny; floor.nz = under.nz
    return true
  }
}

/** Shows steps at so many pictures a second. Where `hides`, which is asked before each picture, says so nobody sees them, and afterwards they start from a fresh pose as in the game. */
export function watch(anatomy: Anatomy, track: readonly Step[], space: Space, fps: number, each: (picture: Picture) => void, hides: (time: number, rig: RunnerRig) => boolean = () => false, ground = feel(space)) {
  const rig = new RunnerRig(anatomy)
  rig.ground = ground
  let heard = 0, shown = 0
  for (let k = 0; ; k++) {
    const time = k * 120 / fps, step = Math.floor(time), f = time - step
    if (step + 1 >= track.length) return
    const a = track[step], b = track[step + 1]
    for (; heard <= step; heard++) if (shown) for (const e of track[heard]?.events ?? []) { if (e.type === 'jump') rig.jump(); else if (e.type === 'land') rig.land(e.speed); else if (e.type === 'kick') rig.kick(e.nx, e.nz) }
    if (!a || !b || hides(time, rig)) { if (shown) rig.reset(); shown = 0; continue }
    // What cannot be halfway belongs to the nearer one.
    const near = f < 0.5 ? a : b, who: Runner = { ...near }
    for (const key of ['x', 'y', 'z', 'eye', 'pitch'] as const) who[key] = a[key] + (b[key] - a[key]) * f
    const v = { vx: a.vx + (b.vx - a.vx) * f, vy: a.vy + (b.vy - a.vy) * f, vz: a.vz + (b.vz - a.vz) * f }
    rig.update({ ...who, ...v, yaw: who.yaw * ANGLE, pitch: who.pitch * ANGLE }, 1 / fps)
    each({ rig, who, time, shown: ++shown })
  }
}
