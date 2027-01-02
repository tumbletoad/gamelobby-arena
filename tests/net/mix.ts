/** node tests/net/mix.ts. Each replay uses real input, queues and hitscan.
 * Suppress only the test rifle's push and refill the shield to keep paths comparable. */
import { LevelBuilder } from '../../src/map/build.ts'
import { ANGLE, clampPitch, wrapYaw, type Vec } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { idle } from '../../src/sim/runner.ts'
import { meetRunner } from '../../src/sim/shapes.ts'
import { createTrace } from '../../src/sim/solids.ts'
import { Button } from '../../src/sim/types.ts'
import { TICK, body } from '../../src/sim/tuning.ts'
import type { Frame, VisibleRunner } from '../../src/net/client.ts'
import { course, put } from '../sim/yard.ts'
import { play } from './links.ts'

const modes = ['steady', 'turn', 'peek', 'jump', 'ram'] as const
const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

function trial(mode: typeof modes[number], rtt: number, every: number, seed: number) {
  const b = new LevelBuilder()
  if (mode === 'peek') b.box([0, 0, -6], [30, 5, -5])
  const solids = [course.level.solids[0], ...b.finish(-20).solids]
  const map = { ...course, level: { ...course.level, solids } }
  const truth: Vec[] = [], pictures: { at: number; pos: VisibleRunner; eye: Vec; wall: number }[] = []
  const trace = createTrace()
  const random = createRandom(seed)
  let frame: Frame | undefined, hits = 0, shots = 0, hidden = 0
  let turn = 4500, sign = -1
  play({ map, steps: 1560, paths: [{ rtt, every }, { rtt: 50 }],
    input: i => ({ take(ms) {
      if (i) {
        if (ms < 4500) return idle(1)
        if (ms >= turn) { turn += 250 + 350 * random(); sign *= -1 }
        const right = mode === 'steady' ? 1 : mode === 'peek' ? (Math.floor((ms - 4500) / 450) % 2 ? 1 : -1) : sign
        const buttons = mode === 'jump' && (ms - 4500) % 920 < 60 ? Button.jump : 0
        return { ...idle(1), right, buttons }
      }
      const p = frame?.runners[1]
      if (!frame || !p?.alive || ms < 5000 || ms > 12300) return idle(1)
      const a = frame.self
      if (!frame.space.sees(a.x, a.y + a.eye, a.z, p.x, p.y + 1.18, p.z)) return idle(1)
      const x = p.x - a.x, z = p.z - a.z, y = p.y + 1.18 - a.y - a.eye
      const yaw = wrapYaw(Math.atan2(-x, -z) / ANGLE)
      const pitch = clampPitch(Math.atan2(y, Math.hypot(x, z)) / ANGLE)
      return { ...idle(1, yaw, pitch), buttons: Button.fire }
    } }),
    afterTick(w) {
      const r = w.runners[1]
      // A shot without damage counts as no hit, so the shield is always full.
      r.shield = 100
      if (w.tick === 480) {
        w.restart(1)
        put(w, 0, 0, .004, 0)
        put(w, 1, mode === 'steady' ? -32 : mode === 'peek' ? 1.65 : 0, .004, -10)
        const hurt = w.hurt.bind(w), line = w.line.bind(w)
        w.hurt = (...args) => {
          if (args[3] === 'riveter') args[4] = args[5] = args[6] = 0
          hurt(...args)
        }
        w.line = (a, c, ...args) => {
          const v = w.at(1, c.view)
          if (!w.space.sees(a.x, a.y + a.eye, a.z, v.x, v.y + 1.18, v.z)) hidden++
          line(a, c, ...args)
        }
      }
      if (mode === 'ram' && w.tick >= 600 && w.tick % 115 === 30) {
        const d = Math.floor(w.tick / 115) % 2 ? -1 : 1
        w.shove({ ...w.runners[0], x: r.x - d * 2, z: r.z }, idle(0, 0, 0, w.tick), d, 0, 0)
        r.shield = 100
      }
      truth[w.tick] = { x: r.x, y: r.y, z: r.z }
      for (const e of w.events) if (e.type === 'shot') {
        shots++
        if (e.victim === 1) hits++
      }
    },
    picture(i, f, tick) {
      if (i) return
      frame = f
      if (tick < 600 || tick > 1500 || !f.runners[1]) return
      const p = f.runners[1], a = { x: f.self.x, y: f.self.y + f.self.eye, z: f.self.z }
      const wall = f.space.ray(trace, a.x, a.y, a.z, 2 * p.x - a.x, 2 * (p.y + 1.18) - a.y, 2 * p.z - a.z).t
      pictures.push({ at: f.view, pos: p, eye: a, wall })
    },
  })
  function actual(t: number) {
    const n = Math.floor(t), a = truth[n], b = truth[n + 1], f = t - n
    return { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), z: a.z + f * (b.z - a.z) }
  }
  let excess = 0, drawn = 0, ghosts = 0
  const hit = { t: 0, head: false }
  // Is the drawn torso ray backed by a body at the displayed time, before
  // any rewind clamp or transport delay on the click?
  for (const { at, pos: p, eye: a, wall } of pictures) if (wall > .5) {
    drawn++
    const r = actual(at)
    if (!meetRunner(a.x, a.y, a.z, 2 * (p.x - a.x), 2 * (p.y + 1.18 - a.y), 2 * (p.z - a.z),
      { ...p, ...r, eye: body.eye }, 0, hit) || hit.t >= wall) ghosts++
  }
  for (let i = 1; i < pictures.length; i++) {
    const a = pictures[i - 1], b = pictures[i]
    if (b.at - a.at > every + 2) continue
    excess = Math.max(excess, distance(a.pos, b.pos) - distance(actual(a.at), actual(b.at)))
  }
  return { mode, rtt, fps: TICK / every, seed, hits, shots, hidden, ghosts, drawn, excess }
}

for (const rtt of [100, 150, 180, 210, 250]) for (const every of [2, 6]) {
  for (const mode of modes) for (const seed of [7, 51, 811]) console.log(JSON.stringify(trial(mode, rtt, every, seed)))
}
