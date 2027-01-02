import { LevelBuilder, type Look } from '../../src/map/build.ts'
import type { Level, Point } from '../../src/map/contract.ts'
import type { Surface } from '../../src/sim/solids.ts'
import { Blocks } from '../../src/sim/solids.ts'
import { deep, high, piston, sidePump, stair } from './plan.ts'

// Sluice. Two chambers with a pump hall between them, equal after half a turn.
//
// Everything that belongs to a team is written once, seen by a runner who stands in the own
// chamber and faces the hall:
//   u  metres from the centre of the map towards the own base
//   y  height
//   s  metres to the right
// Names read `team/area/part`. The art recipe uses them, so rename with care.

export const teams = ['ember', 'tide'] as const
type Team = 0 | 1

/** From the view of a team to the map. Team 1 is team 0 after half a turn. */
export const place = (team: Team, u: number, y: number, s: number): Point => {
  const k = team === 0 ? 1 : -1
  return [-u * k + 0, y, s * k + 0]
}

/** Deeper than the bed of the sea, so nobody dives under the quays. */
const earth = -9

function side(b: LevelBuilder, team: Team) {
  const name = (part: string) => `${teams[team]}/${part}`
  const look = (part: string, surface: Surface, blocks: number = Blocks.all): Look => ({ name: name(part), surface, blocks })
  const at = (u: number, y: number, s: number) => place(team, u, y, s)

  /** Box between u, y and s ranges. */
  const box = (part: string, surface: Surface, u: [number, number], y: [number, number], s: [number, number], blocks?: number) =>
    b.box(at(u[0], y[0], s[0]), at(u[1], y[1], s[1]), look(part, surface, blocks))
  /** A slope along u or s. Solid down to `under` when given, else a slab. */
  const slope = (part: string, surface: Surface, from: Point, to: Point, width: number, under?: number, thickness = 0.4) => {
    const along = Math.abs(from[0] - to[0]) > Math.abs(from[2] - to[2]) ? 0 : 2
    const w = width / 2, points: Point[] = []
    for (const p of [from, to]) for (const k of [-w, w]) {
      const u = p[0] + (along === 2 ? k : 0), s = p[2] + (along === 0 ? k : 0)
      points.push(at(u, p[1], s))
      const low = under ?? p[1] - thickness
      if (p[1] - low > 1e-6) points.push(at(u, low, s))
    }
    b.hull(points, look(part, surface))
  }
  const column = (part: string, surface: Surface, u: number, s: number, radius: number, y: [number, number], sides = 12) => {
    const p = at(u, 0, s)
    b.cylinder(p[0], p[2], radius, y[0], y[1], sides, look(part, surface))
  }
  /** A wall in the plane u = const or s = const with rectangular holes, cut into boxes. */
  const wall = (part: string, surface: Surface, plane: 'u' | 's', depth: [number, number], run: [number, number], y: [number, number],
    holes: { run: [number, number]; y: [number, number] }[] = []) => {
    const cuts = [...new Set([run[0], run[1], ...holes.flatMap(h => h.run)])].filter(v => v >= run[0] && v <= run[1]).sort((a, c) => a - c)
    let n = 0
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [a, c] = [cuts[i], cuts[i + 1]], middle = (a + c) / 2
      const open = holes.filter(h => h.run[0] < middle && h.run[1] > middle).sort((p, q) => p.y[0] - q.y[0])
      let foot = y[0]
      for (const h of [...open, { y: [y[1], y[1]] as [number, number] }]) {
        if (h.y[0] - foot > 1e-6) {
          if (plane === 'u') box(`${part}/${n++}`, surface, depth, [foot, h.y[0]], [a, c])
          else box(`${part}/${n++}`, surface, [a, c], [foot, h.y[0]], depth)
        }
        foot = Math.max(foot, h.y[1])
      }
    }
  }

  // ---------------------------------------------------------------- earth and quays
  const slot = [-6.5, -1.5] as [number, number]
  box('hall/floor/left', 'tile', [0, 14], [earth, 0], [-19, slot[0]])
  box('hall/floor/right', 'tile', [0, 14], [earth, 0], [slot[1], 19])
  box('hall/floor/middle', 'tile', [0, 4.5], [earth, 0], slot)
  box('hall/floor/lintel', 'tile', [11.5, 14], [-1.2, 0], slot)
  slope('slot/ramp', 'stone', [4.5, 0, -4], [12, deep, -4], 5, earth)
  box('culvert/floor', 'stone', [12, 19], [earth, deep], slot)
  box('apron/over-culvert', 'stone', [14, 19], [-1.2, 0], slot)
  box('apron/left', 'stone', [14, 19], [earth, 0], [-21.5, slot[0]])
  box('apron/right', 'stone', [14, 19], [earth, 0], [slot[1], 19])
  box('quay-left/ground', 'stone', [19, 35], [earth, 0], [-21.5, -8])
  box('quay-right/ground', 'stone', [19, 35], [earth, 0], [8, 19])
  box('base/ground', 'stone', [35, 46.6], [earth, 0], [-21.5, 19])

  // ---------------------------------------------------------------- chamber
  const cradle = { u: [19.9, 34.1] as [number, number], s: [1.9, 7.1] as [number, number] }
  box('chamber/floor/left', 'stone', [19, 35], [-8, deep], [-8, -0.9])
  box('chamber/floor/strip', 'stone', [19, 35], [-8, deep], [0.9, cradle.s[0]])
  box('chamber/floor/right', 'stone', [19, 35], [-8, deep], [cradle.s[1], 8])
  box('chamber/floor/front', 'stone', [19, cradle.u[0]], [-8, deep], cradle.s)
  box('chamber/floor/back', 'stone', [cradle.u[1], 35], [-8, deep], cradle.s)
  box('chamber/floor/cradle', 'stone', cradle.u, [-8, deep - 0.45], cradle.s)
  box('chamber/drain/bottom', 'stone', [19, 35], [-8, -7], [-0.9, 0.9])
  box('chamber/drain/grate', 'grate', [19, 35], [deep - 0.12, deep], [-0.9, 0.9], Blocks.runners | Blocks.shots)
  slope('chamber/steps', 'stone', [26, deep, -6.7], [34, 0, -6.7], 2.6, -8)
  box('chamber/steps/landing', 'stone', [34, 35], [-8, 0], [-8, -5.4])

  // ---------------------------------------------------------------- hall
  // A nave between two lower aisles. The side pumps stand in the arcade and leave through the roof.
  const front: { run: [number, number]; y: [number, number] }[] = [
    { run: [-17.5, -13.5], y: [0, 3.6] }, { run: [-16.5, -12.5], y: [high, 7.6] },
    { run: [1.5, 8.5], y: [0, 4.1] }, { run: [1.5, 8.5], y: [high, 9.5] },
    { run: [13.2, 17.8], y: [0, 3.6] }, { run: [13.2, 17.8], y: [high, 8.1] },
    { run: [-10.5, -1.5], y: [5.5, 11] },
  ]
  wall('hall/front/aisle-left', 'concrete', 'u', [14, 15], [-19, -12], [0, 9.5], front.filter(h => h.run[1] < -12))
  wall('hall/front/nave', 'concrete', 'u', [14, 15], [-12, 12], [0, 13], front.filter(h => h.run[0] > -12 && h.run[1] < 12))
  wall('hall/front/aisle-right', 'concrete', 'u', [14, 15], [12, 19], [0, 9.5], front.filter(h => h.run[0] > 12))
  b.hull([14, 15].flatMap(u => [at(u, 13, -12), at(u, 13, 12), at(u, 18, 0)]), look('hall/front/gable', 'concrete'))
  box('hall/front/window', 'glass', [14.4, 14.6], [5.5, 11], [-10.5, -1.5], Blocks.runners | Blocks.shots)
  wall('hall/left', 'concrete', 's', [-19, -18], [0, 14], [0, 9.5], [{ run: [3.5, 7.5], y: [high, 7.6] }, { run: [9, 13], y: [5.5, 8.7] }])
  box('hall/left/window', 'glass', [9, 13], [5.5, 8.7], [-19, -18.8], Blocks.runners | Blocks.shots)
  wall('hall/right', 'concrete', 's', [18, 19], [0, 14], [0, 9.5], [{ run: [1, 13], y: [5.5, 8.7] }])
  box('hall/right/window', 'glass', [1, 13], [5.5, 8.7], [18.8, 19], Blocks.runners | Blocks.shots)
  for (const k of [-1, 1]) {
    const wing = k < 0 ? 'left' : 'right'
    slope(`hall/roof/aisle-${wing}`, 'iron', [7.5, 9.5, 19 * k], [7.5, 11, 12 * k], 15)
    box(`hall/roof/clerestory-${wing}`, 'glass', [0, 14], [11, 13], k < 0 ? [-12.2, -12] : [12, 12.2], Blocks.runners | Blocks.shots)
    slope(`hall/roof/nave-${wing}`, 'glass', [7.5, 13, 12 * k], [7.5, 18, 0], 15, undefined, 0.3)
    column(`hall/pillar-${wing}`, 'iron', 7.2, 12.3 * k, 0.35, [0, 13], 8)
    box(`hall/plinth-${wing}`, 'concrete', [6.4, 8], [0, 2.4], k < 0 ? [-13.1, -11.5] : [12, 13.1])
  }

  box('hall/gallery-left', 'iron', [0, 14], [4.1, high], [-18, -12])
  box('hall/gallery-right', 'iron', [0, 14], [4.1, high], [12, 18])
  box('hall/catwalk', 'iron', [11, 14], [4.1, high], [-12, 12])
  box('hall/bastion-left', 'iron', [0, 4], [4.1, high], [-12, -8.5])
  box('hall/bastion-right', 'iron', [0, 4], [4.1, high], [8.5, 12])
  slope('hall/stair/upper', 'iron', [8, 2.25, 10.5], [4, high, 10.5], 3)
  slope('hall/stair/lower', 'iron', [12, 0, 10.5], [8, 2.25, 10.5], 3, 0)
  // The sight glass of the own chamber, as tall as the hall. It also breaks the view from portal to portal.
  column('hall/gauge', 'iron', 9.8, 1.2, 1.05, [0, 12], 16)
  box('hall/cabinet', 'iron', [9, 11], [0, 2.4], [-18, -14.4])
  box('hall/switchboard', 'iron', [8.4, 9.2], [high, high + 2.3], [-16.6, -13.2])
  box('hall/chest', 'iron', [6.4, 8.6], [0, 1.15], [-0.9, 0.6])

  // Half of the twin engine over the low pump.
  column('hall/engine/cylinder', 'iron', 4.3, 0, 1.3, [0, piston.low - 0.1], 16)

  // ---------------------------------------------------------------- front of the hall, outside
  box('balcony', 'iron', [14, 19.5], [4.1, high], [1.5, 8.5])

  // The stair in the wind, up the outer wall to the pump of the enemy.
  box('sea-stair/foot', 'stone', [15.2, 19], [earth, 0], [-23, -21.5])
  slope('sea-stair/flight', 'stone', [15.5, 0, -21], [7.5, high, -21], 3.6, -8)
  box('sea-stair/landing', 'stone', [3.2, 7.5], [-8, high], [-22.8, -19.2])
  box('sea-stair/parapet', 'stone', [3.2, 7.5], [high, high + 1], [-23.2, -22.8])

  // ---------------------------------------------------------------- left: breakwater, quay in the wind, sea
  wall('breakwater', 'concrete', 's', [-13.5, -12], [15, 40], [0, 3], [{ run: [17.5, 21], y: [0, 3] }, { run: [26, 29.5], y: [0, 3] }])
  wall('sea-quay/parapet', 'stone', 's', [-21.5, -21], [19, 46.6], [0, 1], [{ run: [23, 26], y: [0, 1] }, { run: [33.2, 38], y: [0, 1] }])
  box('sea-quay/hut', 'concrete', [30.5, 34], [0, 3.2], [-18.2, -13.5])
  column('sea-quay/beacon', 'concrete', 32.6, -16.8, 1, [3.2, 11])
  box('slip/stage', 'stone', [34, 38.5], [-8, 0], [-25, -21.5])
  slope('slip/ramp', 'stone', [34, 0, -23.25], [24, -4.5, -23.25], 3.5, -8)
  box('sea/bed', 'stone', [-3.2 + 0, 50], [-9, -8], [-30, -21.5])
  b.water(name('sea'), at(50, -8, -21.5).map((v, i) => Math.min(v, at(-3.2, 2, -30)[i])) as Point, at(50, -8, -21.5).map((v, i) => Math.max(v, at(-3.2, 2, -30)[i])) as Point)

  // ---------------------------------------------------------------- right: pipe duct below, machine gallery above
  // A hatch over the pipes joins the two.
  box('gallery/floor/front', 'iron', [15, 24.3], [4.1, high], [12.5, 18.4])
  box('gallery/floor/hatch', 'iron', [24.3, 27.7], [4.1, high], [14.9, 18.4])
  box('gallery/floor/back', 'iron', [27.7, 40.6], [4.1, high], [12.5, 18.4])
  wall('gallery/inner', 'concrete', 's', [12.5, 13.2], [15, 40.6], [0, 9.1], [
    { run: [18.5, 22], y: [0, 3.4] }, { run: [31, 34.5], y: [0, 3.4] },
    { run: [17, 20.5], y: [5.3, 7.9] }, { run: [24, 28], y: [5.3, 7.9] }, { run: [32, 36], y: [5.3, 7.9] },
  ])
  wall('gallery/outer', 'concrete', 's', [18, 19], [15, 46.6], [0, 9.1])
  box('gallery/roof', 'concrete', [15, 46.6], [8.7, 9.1], [12.5, 19])
  box('gallery/motor/0', 'iron', [20.5, 23.5], [high, 6.6], [16.3, 18])
  box('gallery/motor/1', 'iron', [28.5, 31.5], [high, 6.6], [13.2, 14.9])
  box('duct/main', 'iron', [15, 40.6], [0, 1.6], [16.4, 18])
  box('duct/cross/0', 'iron', [24, 25.2], [1.15, 2.2], [13.2, 16.4])
  box('duct/cross/1', 'iron', [28, 29.2], [1.15, 2.2], [14.8, 16.4])

  // ---------------------------------------------------------------- base
  wall('base/front', 'concrete', 'u', [40, 40.6], [-14.6, 13.2], [0, 9.1], [
    { run: [-9, -5], y: [0, 3.4] }, { run: [3, 7], y: [0, 3.4] },
    { run: [-13.8, -10.5], y: [high, 7.9] }, { run: [-6, -2], y: [high, 7.9] }, { run: [2, 6], y: [5.3, 7.9] }, { run: [8.5, 11.5], y: [high, 7.9] },
  ])
  wall('base/left', 'concrete', 's', [-14.6, -14], [40.6, 46.6], [0, 9.1], [{ run: [41.5, 45], y: [0, 3.4] }])
  box('base/rear', 'concrete', [46, 46.6], [0, 9.1], [-14, 18])
  box('base/roof', 'concrete', [40, 46.6], [8.7, 9.1], [-14.6, 12.5])
  box('base/upper/front', 'concrete', [40.6, 42.9], [4.1, high], [-14, 13.2])
  box('base/upper/rear-left', 'concrete', [42.9, 46], [4.1, high], [-14, -1])
  box('base/upper/rear-right', 'concrete', [42.9, 46], [4.1, high], [5, 13.2])
  box('base/upper/end', 'concrete', [40.6, 46], [4.1, high], [13.2, 18])
  slope('base/stair', 'concrete', [44.7, 0, -3.4], [44.7, high, 5], 2.6, 0)
  // Nobody looks past it from the hall at those who start behind it.
  box('base/switchboard', 'iron', [42.3, 42.6], [high, high + 3], [7.6, 12.4])

  // ---------------------------------------------------------------- where nobody goes
  box('clip/sea', 'stone', [-3.2, 51], [-9, 40], [-31, -29], Blocks.runners)
  box('clip/sea-end', 'stone', [46.6, 48], [-9, 40], [-29, -21], Blocks.runners)
  box('clip/quay-end', 'stone', [46.6, 48], [-9, 40], [-21, 19], Blocks.runners)
  box('clip/sea-hall', 'stone', [-3.2, 3.2], [-9, 40], [-29, -19], Blocks.runners)
  box('clip/outer', 'stone', [15, 46.6], [9.1, 40], [12.5, 19], Blocks.runners)
  for (const k of [-1, 1]) {
    // Glass and sheet iron are not a floor.
    b.hull([0, 15].flatMap(u => [at(u, 9.5, 19 * k), at(u, 11, 12 * k), at(u, 30, 19 * k), at(u, 30, 12 * k)]), look('clip/roof/aisle', 'stone', Blocks.runners))
    b.hull([0, 15].flatMap(u => [at(u, 13, 12 * k), at(u, 18, 0), at(u, 30, 12 * k), at(u, 30, 0)]), look('clip/roof/nave', 'stone', Blocks.runners))
  }
  box('clip/base', 'stone', [40, 46.6], [9.1, 40], [-14.6, 12.5], Blocks.runners)
  box('sea-quay/end', 'concrete', [46, 46.6], [0, 3], [-21.5, -14.6])

  // ---------------------------------------------------------------- the floating stair
  b.mover(name('stair'), () => {
    // Around its pivot in the middle of the raft.
    box('stair/raft', 'grate', [-7, 7], [-stair.hull, 0], [-2.5, 2.5])
    // Closed below as far as nobody fits under it, so there is no wedge to get caught in.
    const middle = -0.8, rise = stair.deck * (4 - middle) / 8.5
    slope('stair/flight/lower', 'grate', [4, 0, 0], [middle, rise, 0], 4, 0)
    slope('stair/flight/upper', 'grate', [middle, rise, 0], [-4.5, stair.deck, 0], 4)
    box('stair/deck', 'grate', [-7, -4.5], [stair.deck - 0.4, stair.deck], [-2, 2])
    for (const k of [-1.7, 1.7]) column('stair/leg', 'iron', -6, k, 0.25, [0, stair.deck - 0.4], 8)
  })

  // ---------------------------------------------------------------- water
  const pool = (part: string, u: [number, number], s: [number, number]) => {
    const p = at(u[0], -8, s[0]), q = at(u[1], 2, s[1])
    b.water(name(part), [Math.min(p[0], q[0]), -8, Math.min(p[2], q[2])], [Math.max(p[0], q[0]), 2, Math.max(p[2], q[2])])
  }
  pool('chamber', [19, 35], [-8, 8])
  pool('slot', [4.5, 19], slot)

  // ---------------------------------------------------------------- spawns, things and names
  const face = team === 0 ? 270 : 90
  const spawn = (u: number, y: number, s: number, turn = 0, opening = false) => b.spawn(at(u, y, s), (face + turn) % 360, team, opening)
  // A flood begins before the own lock house, in a wedge that looks over the chamber at the hall. Whoever stands farther back looks past the others.
  for (const k of [-1, 1]) for (const [u, s] of [[37.2, 8.4], [37.8, 6.8], [38.4, 5.2], [39, 3.6]]) spawn(u, 0, k * s, k * 30, true)
  // Everybody returns on the axis of a way out. Holding forward leads somewhere. No place in the half of the enemy looks at these.
  // Only the one beside the stair looks past it to the pumps, or it would begin before a bare wall.
  const [left, right] = [90, 270]
  spawn(42, 0, -1, left); spawn(42, 0, 1, right); spawn(44.7, 0, -13, right + 36); spawn(38.4, 0, -18.1, 8)
  spawn(42, high, -8.7, right); spawn(41.7, high, 0.3, right); spawn(44.7, high, 11.4, left); spawn(44.7, high, 8.8, left)

  // Where everybody returns when only kills count, at equal water. Each looks along a way out, no two of them see each other, and none lies on the long lines
  // through the portals, over the balcony or down the middle of the hall.
  const free = (u: number, y: number, s: number, turn: number) => b.free(at(u, y, s), (face + turn) % 360)
  // Behind the hut on the sea quay, and upstairs in the lock house, along its floor past the head of the stair.
  free(39.9, 0, -18, 8)
  free(43.6, high, -9.1, 276)
  // In the duct before its door to the quay, and over it behind the second motor of the machine gallery.
  free(36.8, 0, 15.3, 32)
  free(38.6, high, 14, 348)
  // Before the hall, between the balcony and the duct. Along its front, past the great portal.
  free(16, 0, 10.6, 90)
  // In the hall: between the cabinet and the left portal, over it behind the switchboard, and in the other aisle below the stair.
  free(12.5, 0, -16.9, 272)
  free(11.2, high, -16.9, 266)
  free(8.8, 0, 17, 49)

  b.item('breaker', at(20, 0, 14.8))
  b.item('arc', at(17, high, 5))
  b.item('plumbline', at(5.5, high, -20.8))
  b.item('plate', at(24, deep, -4))
  b.item('health-large', at(8, 0, 15.5))
  // Small help lies where people leave the hall, not where they start.
  b.item('health', at(17, 0, 6)); b.item('health', at(18.5, high, 15.6)); b.item('health', at(24.5, 0, -19.5)); b.item('health', at(16.5, 0, -16.5))
  b.item('charges', at(13.5, deep, -4)); b.item('charges', at(12.5, high, 5))

  const mark = (part: string, u: number, y: number, s: number, more = {}) => b.mark(name(part), at(u, y, s), more)
  mark('chamber', 27, deep, 0); mark('stair', 27, 0, 4.5); mark('slot', 8, deep, -4); mark('apron', 17, 0, 0)
  mark('base', 43, 0, 0); mark('sea-quay', 28, 0, -20); mark('sea-stair', 5.5, high, -21); mark('duct', 27, 0, 14.6)
  mark('gallery', 27, high, 15.6); mark('balcony', 17.5, high, 5); mark('catwalk', 12.5, high, 0)
}

export function build(): Level {
  const b = new LevelBuilder()
  side(b, 0); side(b, 1)
  const look = (name: string, surface: Surface, blocks: number = Blocks.all): Look => ({ name, surface, blocks })

  // The hall between the teams.
  b.box([-1.6, 4.1, -8.5], [1.6, high, 8.5], look('hall/bridge', 'iron'))
  b.cylinder(0, 0, 1.3, 0, 1, 16, look('pump/0/base', 'iron'))
  // Each side pump stands a little nearer to the team whose machine gallery ends there.
  for (const [i, x, z] of [[1, 2.5, -13.2], [2, -2.5, 13.2]]) {
    b.cylinder(x, z, 1.5, high, high + sidePump.base, 16, look(`pump/${i}/base`, 'iron'))
    b.cylinder(x, z, sidePump.spindle, high + sidePump.base, high + sidePump.pipe, 8, look(`pump/${i}/spindle`, 'iron'))
    b.cylinder(x, z, 1, high + sidePump.pipe, 21, 12, look(`pump/${i}/column`, 'iron'))
    b.cylinder(x, z, 1.3, 0, 4.1, 12, look(`pump/${i}/foot`, 'iron'))
    b.mark('pump/' + i, [x, high, z])
  }
  b.box([-14, 9, -0.6], [14, 9.8, 0.6], look('hall/crane/beam', 'iron'))
  // The beam is there to hang from. Its sides are too steep to stand on, and only a Ram from the bridge brings one onto its narrow back, in view of half the map.
  b.hull([-14, 14].flatMap(x => [[x, 9.8, -0.6], [x, 9.8, 0.6], [x, 10.9, 0]] as Point[]), look('hall/crane/ridge', 'iron'))
  for (const part of ['west', 'east']) b.mover('piston/' + part, () => b.cylinder(0, 0, 1.1, -2.6, 0, 16, look('hall/engine/piston', 'iron')))
  b.item('piledriver', [0, high, 0])
  b.mark('piston/west', [-4.3, 0, 0]); b.mark('piston/east', [4.3, 0, 0])
  b.mark('pump/0', [0, 0, 0])
  b.box([-14, 30, -30], [14, 31, 30], look('clip/sky', 'stone', Blocks.runners))
  return b.finish(-20)
}
