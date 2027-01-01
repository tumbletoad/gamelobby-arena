import { LevelBuilder } from '../../src/map/build.ts'
import type { Goal, Level, MapSim, Rules, RulesOptions } from '../../src/map/contract.ts'
import type { World } from '../../src/sim/world.ts'

// A small arena with two floors, a pit, a low passage and a vent, for tests of bots.
// Free for all to a number of kills, with a ring in the middle that gives points to its holder.

export function loft(): Level {
  const b = new LevelBuilder()
  b.box([-20, -1, -15], [20, 0, 15], { name: 'floor' })
  // Outer walls.
  b.box([-21, 0, -16], [21, 12, -15], { name: 'wall north' })
  b.box([-21, 0, 15], [21, 12, 16], { name: 'wall south' })
  b.box([-21, 0, -15], [-20, 12, 15], { name: 'wall west' })
  b.box([20, 0, -15], [21, 12, 15], { name: 'wall east' })
  // The upper floor runs around the hall, open in the middle.
  b.box([-20, 3.6, -15], [20, 4, -9], { name: 'gallery north' })
  b.box([-20, 3.6, 9], [20, 4, 15], { name: 'gallery south' })
  b.box([-20, 3.6, -9], [-13, 4, 9], { name: 'gallery west' })
  b.box([-1.5, 3.6, -9], [1.5, 4, 9], { name: 'bridge' })
  // Two ways up on foot.
  b.ramp([18, 0, 6], [18, 4, -4], 3, 0.4, { name: 'ramp east' })
  b.box([16.5, 3.6, -9], [20, 4, -4], { name: 'landing east' })
  for (let i = 0; i < 10; i++) b.box([-12 + i * 0.4, 0, -8.6], [-8, 0.4 * (i + 1), -6], { name: 'stair ' + i })
  b.box([-13, 3.6, -9], [-8, 4, -8.6], { name: 'stair head' })
  // Cover.
  b.box([-6, 0, 3], [-4, 1.1, 6], { name: 'crate low' })
  b.box([6, 0, -5], [8, 2.6, -2], { name: 'crate high' })
  b.box([5, 0, 4], [7, 1.5, 7], { name: 'crate' })
  b.cylinder(10, 1, 0.6, 0, 9, 12, { name: 'column' })
  b.cylinder(-10, 3, 0.6, 0, 3.6, 12, { name: 'post' })
  // A passage that only a slide fits.
  b.box([-14, 1.2, 11], [-10, 3.6, 13], { name: 'low roof' })
  b.box([-14, 0, 10.4], [-10, 3.6, 11], { name: 'low side' })
  b.box([-14, 0, 13], [-10, 3.6, 15], { name: 'low back' })
  for (const [x, y, z, yaw] of [[-17, 0, -12, 230], [17, 0, 12, 60], [-17, 0, 0, 270], [12, 0, -12, 140], [-17, 4, 12, 300], [17, 4, -12, 120], [4, 4, 12, 0], [-5, 4, -12, 180]])
    b.spawn([x, y, z], yaw)
  b.item('breaker', [-17, 0, 7])
  b.item('arc', [14, 4, 12])
  b.item('piledriver', [0, 4, 0])
  b.item('plumbline', [-17, 4, -12])
  b.item('health', [2, 0, 12]); b.item('health', [12, 0, -8]); b.item('health-large', [-12, 0, 12])
  b.item('plate', [0, 0, -12])
  b.item('charges', [16, 0, 0])
  b.mark('ring', [0, 0, 0]); b.mark('vent', [3, 0, 10.5])
  return b.finish(-10)
}

const level = loft()

/** The vent lifts whoever steps over it. */
const vent = level.marks.vent.at

export function loftRules({ slots, settings }: RulesOptions): Rules {
  const limit = Number(settings.score) || 25, minutes = Number(settings.minutes) || 5
  const self: Rules = {
    state: {}, fields: {}, points: Array(slots).fill(0), teamPoints: [], targets: [],
    machine() {},
    affect(r) {
      const dx = r.x - vent[0], dz = r.z - vent[2]
      if (dx * dx + dz * dz < 1 && r.y < 3) { r.vy = Math.max(r.vy, 11.5); r.grounded = false; r.jumped = true }
    },
    step(world: World) {
      if (world.tick % 120) return
      const inside = world.runners.filter(r => r.alive && r.y < 2 && r.x * r.x + r.z * r.z < 9)
      if (inside.length === 1) self.points[inside[0].slot]++
    },
    died(_, killer) { if (killer) self.points[killer.slot]++ },
    outcome(world) {
      const best = Math.max(...self.points)
      if (best < limit && world.tick < minutes * 60 * 120) return null
      const first = self.points.filter(p => p === best)
      return { winner: first.length === 1 ? self.points.indexOf(best) : null }
    },
    goals: (): Goal[] => [{ x: 0, y: 0, z: 0, radius: 2.6, value: 1.5, act: 'hold' }],
  }
  return self
}

export const loftMap: MapSim = { id: 'loft', teams: 0, level, rules: loftRules }
