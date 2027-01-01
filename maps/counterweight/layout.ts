import { LevelBuilder, type Look } from '../../src/map/build.ts'
import type { Level, Point } from '../../src/map/contract.ts'
import { Blocks, type Surface } from '../../src/sim/solids.ts'
import { bridge, crown, deck, great, head, ledge, rake, shaft, sump, water, weight, wheel, winch } from './plan.ts'

// Counterweight. A tower in a shaft with a sliding deck on both sides, equal after half a turn.
//
// Everything that belongs to a team is written once, seen by a runner who stands on the own deck
// and faces the tower:
//   u  metres from the middle of the tower towards the own end
//   y  height
//   s  metres to the right
// Names read `team/area/part`. The art recipe uses them, so rename with care.

export const teams = ['ember', 'tide'] as const
type Team = 0 | 1
type Span = [number, number]

/** From the view of a team to the map. Team 1 is team 0 after half a turn. */
export const place = (team: Team, u: number, y: number, s: number): Point => {
  const k = team === 0 ? 1 : -1, tidy = (v: number) => Math.round(v * 1e6) / 1e6 + 0
  return [tidy(-u * k), y, tidy(s * k)]
}

const { wall, edge, rear, end, side: far, pit, bottom, top } = shaft
/** Thickness of a floor that has a room below it. */
const slab = 0.4
/** The well over the winch, open to the sky. A bridge crosses it. */
const well = { u: bridge.long, s: 5.2 }
/** The walls between the middle rooms and the two aisles, and the one between gate room and winch chamber. */
const aisle: Span = [6, 6.8], gate: Span = [7, 7.8]
/** A slot in the head over the Breaker: light for the aisle, and a way in for somebody from above. */
const slot = { u: [1.6, 5.2] as Span, s: [7.6, 11.6] as Span }
/** The inner stair, from the own side of the sump to the middle of the winch floor. */
const stair = { foot: 9.4, head: 0.4, s: [10.8, far] as Span }

function side(b: LevelBuilder, team: Team) {
  const look = (part: string, surface: Surface, blocks: number = Blocks.all): Look => ({ name: `${teams[team]}/${part}`, surface, blocks })
  const at = (u: number, y: number, s: number) => place(team, u, y, s)

  /** Box between u, y and s ranges. */
  const box = (part: string, surface: Surface, u: Span, y: Span, s: Span, blocks?: number) =>
    b.box(at(u[0], y[0], s[0]), at(u[1], y[1], s[1]), look(part, surface, blocks))
  /** A slope along u or s. Solid down to `under` when given, else a slab. */
  const slope = (part: string, surface: Surface, from: Point, to: Point, width: number, under?: number) => {
    const along = Math.abs(from[0] - to[0]) > Math.abs(from[2] - to[2]) ? 0 : 2
    const w = width / 2, points: Point[] = []
    for (const p of [from, to]) for (const k of [-w, w]) {
      const u = p[0] + (along === 2 ? k : 0), s = p[2] + (along === 0 ? k : 0)
      points.push(at(u, p[1], s))
      const low = under ?? p[1] - slab
      if (p[1] - low > 1e-6) points.push(at(u, low, s))
    }
    b.hull(points, look(part, surface))
  }
  const column = (part: string, surface: Surface, u: number, s: number, radius: number, y: Span, sides = 12) => {
    const p = at(u, 0, s)
    b.cylinder(p[0], p[2], radius, y[0], y[1], sides, look(part, surface))
  }

  // ---------------------------------------------------------------- the shaft
  const { back: stepBack, count } = ledge, rise = (top - ledge.from) / count
  for (let i = 0; i <= count; i++) {
    const near = stepBack * i, out = near + stepBack, y: Span = [i ? ledge.from + rise * (i - 1) : bottom, ledge.from + rise * i], level = i ? '/ledge-' + i : ''
    box('shaft/end' + level, 'concrete', [end + near, end + out], y, [-far - out, far + out])
    box('shaft/left' + level, 'concrete', [0, end + near], y, [-far - out, -far - near])
    box('shaft/right' + level, 'concrete', [0, end + near], y, [far + near, far + out])
  }
  const wide = stepBack * count, over: Span = [ledge.from, top]
  box('clip/end', 'stone', [end, end + wide], over, [-far - wide, far + wide], Blocks.runners)
  box('clip/left', 'stone', [0, end], over, [-far - wide, -far], Blocks.runners)
  box('clip/right', 'stone', [0, end], over, [far, far + wide], Blocks.runners)

  // ---------------------------------------------------------------- around the pit
  box('shelf', 'concrete', [edge, end], [bottom, head], [-far, -pit])
  box('gutter', 'concrete', [edge, end], [bottom, sump], [pit, far])
  const back = (rear + end) / 2
  slope('back-rake/lower', 'concrete', [back, sump, rake.foot], [back, winch, rake.landing], end - rear, bottom)
  box('back-rake/landing', 'concrete', [rear, end], [bottom, winch], [-rake.landing, rake.landing])
  slope('back-rake/upper', 'concrete', [back, winch, -rake.landing], [back, head, -rake.foot], end - rear, bottom)

  // The two places where one can climb onto a deck that stands over the head.
  box('shelf/step', 'iron', [deck.u - 1.4, deck.u + 1.4], [head, head + 1.1], [-12.4, -pit])
  box('back-rake/step', 'iron', [rear, rear + 1.6], [head, head + 1.1], [-13.4, -pit - 0.2])

  // ---------------------------------------------------------------- the ramp on the front of the tower
  const front = (wall + edge) / 2
  slope('rake/lower', 'concrete', [front, sump, rake.foot], [front, winch, rake.landing], edge - wall, sump)
  box('rake/landing', 'iron', [wall, edge], [winch - slab, winch], [-rake.landing, rake.landing])
  slope('rake/upper', 'iron', [front, winch, -rake.landing], [front, head, -rake.foot], edge - wall)
  // Open along the wall of the shaft: a way down for somebody on the shelf, and a way up for swimmers.
  box('rake/top', 'iron', [wall, edge], [head - slab, head], [-12.4, -rake.foot])
  box('rake/top-end', 'iron', [wall, wall + 1.2], [head - slab, head], [-far, -12.4])
  column('rake/post', 'iron', edge - 0.6, -11.8, 0.35, [sump, head - slab])

  // ---------------------------------------------------------------- the tower: sump
  box('sump/floor', 'concrete', [0, edge], [bottom, sump], [-far, far])
  box('sump/pier-left', 'concrete', [2, 6.4], [sump, winch - slab], [-6.2, -2])
  box('sump/pier-right', 'concrete', [2, 6.4], [sump, winch - slab], [2, 6.2])
  box('sump/pier-weight', 'concrete', [weight.u - 1.5, weight.u + 1.5], [sump, winch - slab], [weight.s - 1.5, weight.s + 1.5])
  column('sump/pump', 'iron', 10.2, -10, 1.27, [sump, sump + 2.4], 16)
  column('sump/main', 'iron', 10.2, -10, 0.3, [sump + 2.4, winch - slab])

  // ---------------------------------------------------------------- the tower: winch floor
  const mid = (stair.s[0] + far) / 2, ceiling = head - slab
  box('winch/floor', 'tile', [0, wall], [winch - slab, winch], [-stair.s[0], stair.s[0]])
  box('winch/floor/right', 'tile', [6.6, wall], [winch - slab, winch], stair.s)
  box('winch/floor/left', 'tile', [-stair.head, wall], [winch - slab, winch], [-far, -stair.s[0]])
  slope('stair', 'iron', [stair.foot, sump, mid], [stair.head, winch, mid], far - stair.s[0], sump)

  // The front wall: the door on the landing, a window over the lower ramp, a hatch under the upper one.
  const skin: Span = [wall - 0.6, wall]
  box('front/left-end', 'concrete', skin, [winch, ceiling], [-far, -10.4])
  box('front/hatch-lintel', 'concrete', skin, [winch + 2.8, ceiling], [-10.4, -7.2])
  box('front/left', 'concrete', skin, [winch, ceiling], [-7.2, -rake.landing])
  box('front/door-lintel', 'concrete', skin, [winch + 3.4, ceiling], [-rake.landing, rake.landing])
  box('front/middle', 'concrete', skin, [winch, ceiling], [rake.landing, 7.2])
  box('front/window-lintel', 'concrete', skin, [winch + 3, ceiling], [7.2, 10.4])
  box('front/right', 'concrete', skin, [winch, ceiling], [10.4, far])
  // Gate room and winch chamber share one axis, so the wheel can be seen from the deck. Their side doors do not line up.
  box('gate/left', 'concrete', gate, [winch, ceiling], [-aisle[0], -2.4])
  box('gate/right', 'concrete', gate, [winch, ceiling], [2.4, aisle[0]])
  box('gate/lintel', 'concrete', gate, [winch + 3.4, ceiling], [-2.4, 2.4])
  box('aisle/right', 'concrete', [0, gate[1]], [winch, ceiling], aisle)
  box('aisle/right-lintel', 'concrete', [gate[1], wall - 0.6], [winch + 3, ceiling], aisle)
  box('aisle/left', 'concrete', [4.6, wall - 0.6], [winch, ceiling], [-aisle[1], -aisle[0]])
  box('aisle/left-lintel', 'concrete', [1, 4.6], [winch + 3, ceiling], [-aisle[1], -aisle[0]])
  box('aisle/left-middle', 'concrete', [0, 1], [winch, ceiling], [-aisle[1], -aisle[0]])
  // Breaks the long view through the aisle, from pit to pit.
  box('aisle/pier', 'concrete', [5, 6.8], [winch, ceiling], [-10.6, -8.2])
  box('chamber/chest', 'iron', [3.4, 4.8], [winch, winch + 1.3], [3.2, 4.6])

  // ---------------------------------------------------------------- the tower: head
  // Around the hole for the counterweight, which leaves a gap that nobody falls through while it stands there.
  const reach = weight.half + weight.gap, hole = { u: [weight.u - reach, weight.u + reach] as Span, s: [weight.s - reach, weight.s + reach] as Span }
  box('head/floor/front', 'stone', [well.u, wall], [head - slab, head], [hole.s[1], far])
  box('head/floor/front-left', 'stone', [well.u, wall], [head - slab, head], [-far, hole.s[0]])
  box('head/floor/behind-weight', 'stone', [well.u, hole.u[0]], [head - slab, head], hole.s)
  box('head/floor/before-weight', 'stone', [hole.u[1], wall], [head - slab, head], hole.s)
  box('head/floor/left', 'stone', [0, well.u], [head - slab, head], [-far, -well.s])
  box('head/floor/right', 'stone', [0, well.u], [head - slab, head], [well.s, slot.s[0]])
  box('head/floor/right-end', 'stone', [0, well.u], [head - slab, head], [slot.s[1], far])
  box('head/floor/behind-slot', 'stone', [0, slot.u[0]], [head - slab, head], slot.s)
  box('head/floor/before-slot', 'stone', [slot.u[1], well.u], [head - slab, head], slot.s)
  const flat = bridge.long - bridge.ramp
  box('head/bridge', 'iron', [0, flat], [crown - slab, crown], [-bridge.wide, bridge.wide])
  slope('head/bridge-end', 'iron', [bridge.long, head, 0], [flat, crown, 0], 2 * bridge.wide)
  box('head/parapet', 'stone', [wall - 0.4, wall], [head, head + 1], [4.5, 11])
  box('head/drum', 'iron', [0, 3.8], [head, head + 2.6], [-12.4, -8.2])
  box('head/chest', 'iron', [5.6, 7.6], [head, head + 1.2], [7.6, 8.8])

  // ---------------------------------------------------------------- the deck, around its pivot in the middle of its floor
  b.mover(teams[team] + '/deck', () => {
    const k = team === 0 ? 1 : -1
    /** `ahead` metres nearer to the tower than the middle. */
    const on = (part: string, surface: Surface, ahead: Span, y: Span, s: Span) =>
      b.box([ahead[0] * k, y[0], s[0] * k], [ahead[1] * k, y[1], s[1] * k], look('deck/' + part, surface))
    on('block', 'iron', [-deck.long, deck.long], [-deck.hull, 0], [-deck.wide, deck.wide])
    // Two slings from the sides of the deck meet high over its middle, so the view to the tower stays open.
    for (const [part, k2] of [['left', -1], ['right', 1]] as const) {
      // The stool of a sling gets narrow to the top. Whoever stands behind it shows a shoulder, and that one can be hit.
      const stool: Point[] = [], bars: Point[] = []
      for (const i of [-0.68, 0.68]) for (const [j, y] of [[1.2, 0], [1.2, 0.5], [0.44, 2.05], [0.3, 2.25]]) for (const j2 of [-j, j]) stool.push([i, y, 6.4 * k2 + j2])
      b.hull(stool, look('deck/yoke-' + part, 'iron'))
      for (const [y, at2] of [[2, 6.4], [15.6, 0.42]]) for (const i of [-0.2, 0.2]) for (const j of [-0.1, 0.1]) bars.push([i, y, (at2 * k2 + j) * k])
      b.hull(bars, look('deck/sling-' + part, 'iron'))
    }
    // Four ropes in one row, no wider apart than a fist.
    on('ropes', 'iron', [-0.08, 0.08], [15.5, 34], [-0.53, 0.53])
    // Cargo taller than a runner, so nobody sees the whole deck at once. The middle stays open for the first look at the winch.
    for (const k3 of [-1, 1]) {
      const name = k3 < 0 ? 'left' : 'right', beside2 = (from: number, to: number): Span => k3 < 0 ? [-to, -from] : [from, to]
      on('cargo-front-' + name, 'iron', [3.4, 5.6], [0, 2.4], beside2(3.4, 5.8))
      on('cargo-corner-' + name, 'iron', [2.6, 4.4], [0, 2.4], beside2(8.2, deck.wide))
      on('cargo-rear-' + name, 'iron', [-5.4, -3.2], [0, 2.4], beside2(5, 8.2))
    }
    on('crate', 'iron', [-6.2, -4.8], [0, 1.3], [-1.6, 1.6])
  })

  // ---------------------------------------------------------------- the counterweight, around the middle of its top
  b.mover(teams[team] + '/weight', () => b.box([-weight.half, -weight.long, -weight.half], [weight.half, 0, weight.half], look('weight/column', 'iron')))

  // ---------------------------------------------------------------- spawns, things and names
  const face = team === 0 ? 270 : 90, start = deck.u + 2.4
  // All of them look at the door, so whoever just walks comes through it.
  const spawn = (u: number, s: number) => b.spawn(at(u, 0, s), face + Math.round(Math.atan2(s, u - wall) * 180 / Math.PI), team)
  spawn(start + 1.4, -2.5); spawn(start, -1); spawn(start, 1); spawn(start + 1.4, 2.5)

  const beside = pit + (far - pit) / 2
  b.item('arc', at(deck.u, sump, beside))
  b.item('plumbline', at(edge + 2.4, head, -beside))
  b.item('breaker', at(3.4, winch, 8.8))
  b.item('health', at(front, sump, -7)); b.item('health', at(9.6, head, 12.4))
  b.item('charges', at(back, sump, beside)); b.item('charges', at(end - 0.9, head, -beside))
  // The longest way behind the own deck pays best, late in a round, when few are left.
  b.item('health-large', at(back, winch, 0))

  // Where everybody returns when only kills count. The machine rests then, so both decks lie level and the dock is dry. `toU` and `toS` are a point to look at.
  // Each place has something tall or a floor between it and the middle of the head, and holding forward leads on. Chosen by hand from the numbers above,
  // not computed. None lies on the shelf: it is as high as the head, and nothing up there hides a runner.
  const free = (u: number, y: number, s: number, toU: number, toS: number) =>
    b.free(at(u, y, s), (Math.round(Math.atan2(toU - u, s - toS) * 180 / Math.PI) + (team ? 540 : 360)) % 360)
  free(30.2, winch, 7, 33.2, -14)         // Deck, behind the rear cargo on the right. Looks up the back ramp.
  free(30.2, winch, -7, 33.2, 14)         // Deck, behind the rear cargo on the left. Looks down the back ramp.
  free(21.5, winch, 4.6, edge, -6.8)      // Deck, behind the front cargo on the right. Looks between the boxes at the tower and its green ramp.
  free(34.6, sump, 13.3, deck.u, beside)  // The far end of the gutter, at the foot of the back ramp. Looks along the gutter to the inner stair.
  free(10.7, winch, 4.4, 2.6, -6.4)       // Gate room, in the corner beside the front door. Looks past the winch into the left aisle.
  free(10.3, winch, 12.6, 3.4, 9.4)       // Right aisle, in the corner beside the window. Looks across the stairwell along the aisle.
  free(9.4, winch, -7.6, -3.4, -8.05)     // Left aisle, behind the pier. Looks along the aisle at the Breaker of the other side.
  free(15, sump, -10.6, 6.7, beside)      // Sump, under the front ramp behind the pump. Looks past the foot of the ramp at the inner stair.
  free(11.35, sump, 6.6, -10.2, 10)       // Sump, between the front ramp and a pier. Looks at the pump of the other side.
  free(3.2, sump, -6.9, -9.4, -9.6)       // Sump, behind a pier. Looks at the foot of the ramp of the other side.
  free(2, head, -13.2, 13, -11.7)         // Head, between the drum and the wall of the shaft. Looks along the shelf.

  const mark = (part: string, u: number, y: number, s: number) => b.mark(`${teams[team]}/${part}`, at(u, y, s))
  mark('deck', deck.u, 0, 0); mark('rake', front, winch, 0); mark('back-rake', back, winch, 0)
  mark('shelf', deck.u, head, -12.3); mark('gutter', deck.u, sump, 12.3); mark('window', wall, winch, 8.8)
  mark('gate', 10, winch, 1); mark('weight', weight.u, winch, weight.s); mark('aisle', 4, winch, 8.8); mark('hatch', wall - 1.2, winch, -8.8)
  mark('head-left', 7, head, -10); mark('head-right', 7, head, 11); mark('sump-front', front, sump, -7)
}

export function build(): Level {
  const b = new LevelBuilder()
  side(b, 0); side(b, 1)
  const look = (name: string, surface: Surface, blocks: number = Blocks.all): Look => ({ name, surface, blocks })

  // The winch: a housing with a wheel on both faces, two rods up through the well, and the shoe under the great wheel.
  // Its foot is wider than the rest. Runners meet the width of the foot at every height, so nobody trips over it. A shot passes where the picture ends.
  const foot = 0.3, high = 2.9, still = Blocks.shots | Blocks.sight
  b.box([-0.7, winch, -2.7], [0.7, winch + high, 2.7], look('clip/winch', 'iron', Blocks.runners))
  b.box([-0.7, winch, -2.7], [0.7, winch + foot, 2.7], look('winch/foot', 'iron', still))
  b.prism([[0.69, 2.57], [0.65, 2.6], [-0.65, 2.6], [-0.69, 2.57], [-0.69, -2.57], [-0.65, -2.6], [0.65, -2.6], [0.69, -2.57]], winch + foot, winch + high, look('winch/housing', 'iron', still))
  // Runners meet a box around each wheel, shots a disc close to the housing that one sees through the spokes.
  for (const [part, x] of [['ember', -0.95], ['tide', 0.95]] as const) b.box([Math.min(x, x * 0.7), winch + 0.2, -1], [Math.max(x, x * 0.7), winch + 2.2, 1], look('clip/wheel-' + part, 'iron', Blocks.runners))
  for (const [part, k] of [['ember', -1], ['tide', 1]] as const) {
    const disc: Point[] = []
    for (let n = 0; n < 12; n++) for (const x of [0.7, 0.78]) disc.push([k * x, winch + wheel.height + Math.sin((n + 0.5) * Math.PI / 6) * 1.06, Math.cos((n + 0.5) * Math.PI / 6) * 1.06])
    b.hull(disc, look('winch/wheel-' + part, 'iron', still))
  }
  const shoe = great.y - great.radius - 1.4
  // For runners the screws are as wide as their collars, so nobody squeezes past them to stand on a corner of the housing.
  for (const [part, s] of [['near', 2.2], ['far', -2.2]] as const) {
    b.cylinder(0, s, 0.35, winch + 2.9, shoe, 8, look('clip/rod-' + part, 'iron', Blocks.runners))
    b.cylinder(0, s, 0.3, winch + 2.9, shoe, 10, look('winch/rod-' + part, 'iron', still))
  }
  // The shoe is a plate with four blocks on it, and in each of them runs a pinion.
  b.box([-1.6, shoe, -3.1], [1.6, shoe + 0.34, 3.1], look('winch/shoe', 'iron'))
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    const part = `${i < 0 ? 'ember' : 'tide'}-${i * j < 0 ? 'left' : 'right'}`, pinion: Point[] = []
    b.box([i * 0.95, shoe + 0.34, j * 2.05], [i * 1.25, shoe + 0.91, j * 2.95], look('winch/shoe/block-' + part, 'iron'))
    for (let n = 0; n < 8; n++) for (const z of [1.26, 1.74]) pinion.push([i * 1.1 + Math.cos((n + 0.5) * Math.PI / 4) * 0.43, shoe + 0.62 + Math.sin((n + 0.5) * Math.PI / 4) * 0.43, j * z])
    b.hull(pinion, look('winch/shoe/pinion-' + part, 'iron'))
  }

  // The part of the great wheel that somebody can touch or stand behind. Its rim is a trough for the ropes between two cheeks. A shot ends where the picture does,
  // within 2 cm. The wooden pegs turn, so shots pass between them and runners meet a band as wide as they are. That one narrows upwards to the sky, so nobody stands on the rim or between the spokes.
  const pieces = 12, step = 0.1, bulge = 1 + step * step / 16, rim = (a: number, r: number, z: number): Point => [Math.sin(a) * r * bulge, great.y - Math.cos(a) * r * bulge, z]
  for (let i = 0; i < pieces; i++) {
    const ends = [i - pieces / 2, i + 1 - pieces / 2].map(n => n * step), inner = great.radius - great.thick
    const arc = (part: string, r: number, z: Span, blocks: number, more: Point[] = []) =>
      b.hull([...ends.flatMap(a => [r, inner].flatMap(q => z.map(w => rim(a, q, w)))), ...more], look(`${part}/${i}`, 'iron', blocks))
    arc('great-wheel/trough', great.radius - 0.28, [-0.85, 0.85], still)
    arc('great-wheel/cheek-near', great.radius, [0.85, 1.05], still)
    arc('great-wheel/cheek-far', great.radius, [-1.05, -0.85], still)
    arc('clip/great-wheel', great.radius, [-1.35, 1.35], Blocks.runners, ends.map(a => rim(a, inner - 11, 0)))
  }
  const wide = ledge.back * (ledge.count + 1)
  b.box([-end - wide, top, -far - wide], [end + wide, top + 1, far + wide], look('clip/sky', 'stone', Blocks.runners))
  b.water('shaft', [-end, bottom, -far], [end, water.full + 1, far])

  b.item('piledriver', [0, crown, 0])
  b.item('plate', [0, sump, 0])
  b.mark('head', [0, crown, 0]); b.mark('winch', [0, winch, 0]); b.mark('sump', [0, sump, 0])
  return b.finish(bottom)
}
