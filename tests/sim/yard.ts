import { LevelBuilder } from '../../src/map/build.ts'
import type { Level, MapSim, Rules, RulesOptions } from '../../src/map/contract.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { energy } from '../../src/sim/tuning.ts'
import { createRandom } from '../../src/sim/random.ts'
import { World } from '../../src/sim/world.ts'
import type { Command } from '../../src/sim/types.ts'

/** A plain course with everything the movement has to handle. */
export function yard(): Level {
  const b = new LevelBuilder()
  b.box([-60, -1, -60], [60, 0, 60], { name: 'floor' })
  b.box([20, 0, -30], [21, 8, 30], { name: 'wall east' })
  b.box([17, 0, -40], [17.6, 8, -34], { name: 'narrow west' })
  b.box([19.4, 0, -40], [20, 8, -34], { name: 'narrow east' })
  b.box([-10, 0, -20], [-6, 0.4, -16], { name: 'kerb' })
  b.box([-20, 0, -20], [-16, 1.1, -16], { name: 'crate' })
  b.box([-30, 0, -20], [-26, 1.6, -16], { name: 'ledge' })
  b.ramp([0, 0, 20], [0, 4, 28], 6, 0.5, { name: 'ramp' })
  b.box([-3, 3.5, 28], [3, 4, 36], { name: 'deck' })
  b.box([-40, 1.3, 0], [-30, 1.8, 10], { name: 'low roof' })
  for (let i = 0; i < 6; i++) b.box([40, 0, 10 + i * 0.35], [44, 0.18 * (i + 1), 20], { name: 'stair ' + i })
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.water('pool', [30, -1, -30], [40, 6, -20])
  b.spawn([0, 0, 0], 0)
  b.spawn([0, 0, 12], 180)
  b.item('piledriver', [10, 0, 0])
  return b.finish(-20)
}

export function plainRules({ slots }: RulesOptions): Rules {
  return {
    state: { lift: 0 }, fields: { lift: 1 / 1024 },
    points: Array(slots).fill(0), teamPoints: [], targets: [],
    machine(_, out) { out.poses[0] = { x: 0, y: this.state.lift, z: 50, yaw: 0 }; out.water[0] = 3 },
    step() {}, outcome: () => null, goals: () => [],
  }
}

export const course: MapSim = { id: 'yard', teams: 0, level: yard(), rules: plainRules }

export function start(teams = [-1, -1], map = course): World {
  return new World(map, { teams, settings: {}, random: createRandom(7), countdown: 0 })
}

export const degrees = (value: number) => Math.round(((value % 360) + 360) % 360 / 360 * ANGLE_STEPS) % ANGLE_STEPS
export const pitchDegrees = (value: number) => Math.round(value / 360 * ANGLE_STEPS)

let seq = 0
export function press(more: Partial<Command> = {}): Command {
  return { seq: seq++, yaw: 0, pitch: 0, forward: 0, right: 0, buttons: 0, tool: -1, view: 1e9, ...more }
}

/** Places a living runner somewhere, rested. */
export function put(world: World, slot: number, x: number, y: number, z: number, more: object = {}) {
  const r = world.runners[slot]
  if (!r.alive) world.spawn(r)
  Object.assign(r, { x, y, z, vx: 0, vy: 0, vz: 0, safeLeft: 0, energy: energy.full, spent: 0, ...more })
  return r
}

export const flat = (r: { vx: number; vz: number }) => Math.sqrt(r.vx * r.vx + r.vz * r.vz)
