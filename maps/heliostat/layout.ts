// The shape of Heliostat. Collision, bots and art all read what this writes.
// Names are area/part, so the art recipe and the tests can find every piece.
import { LevelBuilder, type Look } from '../../src/map/build.ts'
import type { Level, Point } from '../../src/map/contract.ts'
import { Blocks } from '../../src/sim/solids.ts'
import { bowl, light, mirrors, pane, shutter, stationNames, stations, top, tower, track, upper, vents, ways } from './plan.ts'

type Flat = [number, number]

/** The great mirror is a part of a circle around this point. */
export const great = { x: -2, z: 13, face: 44, sill: 39.5, from: -42, to: 32, parts: 10, high: 27 }
/** The Kiln, a round tower of twelve sides without a roof. Its thick lower wall carries a balcony inside the thin upper one. */
export const kiln = { x: -21, z: 2, inner: 5.8, balcony: 7.5, outer: 8, high: 8.6 }
/** The rim of the Dish and its flat bottom. */
export const dish = { x: -2.5, z: -17, rim: 8.5, flat: 4.5 }
const deep = -26

const turn = (degrees: number): Flat => [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)]

export function build(): Level {
  const b = new LevelBuilder()
  const box = (name: string, a: Point, c: Point, look: Look = {}) => b.box(a, c, { ...look, name })
  const prism = (name: string, outline: Flat[], bottom: number, high: number, look: Look = {}) => b.prism(outline, bottom, high, { ...look, name })
  /** A straight climb that is solid down to `base`. */
  const wedge = (name: string, from: Point, to: Point, width: number, base: number, look: Look = {}) => {
    const dx = to[0] - from[0], dz = to[2] - from[2], size = Math.hypot(dx, dz)
    const sx = -dz / size * width / 2, sz = dx / size * width / 2
    const points: Point[] = []
    for (const p of [from, to]) for (const side of [1, -1]) for (const y of [p[1], base]) points.push([p[0] + sx * side, y, p[2] + sz * side])
    return b.hull(points, { ...look, name })
  }
  const ramp = (name: string, from: Point, to: Point, width: number, thick: number, look: Look = {}) => b.ramp(from, to, width, thick, { ...look, name })

  /**
   * A wall around a regular outline. Side i lies in the direction `i * 360 / sides`, from the east over the south.
   * An opening is a hole of `wide` metres in the middle of a side, up to `high`.
   */
  const ringWall = (name: string, x: number, z: number, sides: number, inner: number, outer: number, low: number, high: number,
    openings: Record<number, { wide: number; high: number; low?: number }>, look: Look = {}) => {
    const step = 360 / sides, half = Math.tan(Math.PI / sides)
    for (let i = 0; i < sides; i++) {
      const [ux, uz] = turn(i * step), tx = -uz, tz = ux
      const at = (r: number, t: number): Flat => [x + ux * r + tx * t, z + uz * r + tz * t]
      const wi = inner * half, wo = outer * half
      const hole = openings[i]
      if (!hole) { prism(`${name} ${i}`, [at(inner, -wi), at(inner, wi), at(outer, wo), at(outer, -wo)], low, high, look); continue }
      const h = hole.wide / 2
      if (h < wi - 0.05) for (const s of [1, -1]) prism(`${name} ${i} jamb`, [at(inner, h * s), at(inner, wi * s), at(outer, wo * s), at(outer, h * s)], low, high, look)
      const w = Math.min(h, wi)
      if (hole.high < high) prism(`${name} ${i} lintel`, [at(inner, -w), at(inner, w), at(outer, h < wi - 0.05 ? w : wo), at(outer, h < wi - 0.05 ? -w : -wo)], hole.high, high, look)
      if (hole.low) prism(`${name} ${i} sill`, [at(inner, -w), at(inner, w), at(outer, w), at(outer, -w)], low, hole.low, look)
    }
  }
  /** One side of a flat ring. */
  const ringPart = (x: number, z: number, sides: number, i: number, inner: number, outer: number): Flat[] => {
    const step = 360 / sides, half = Math.tan(Math.PI / sides), [ux, uz] = turn(i * step)
    return ([[inner, -1], [inner, 1], [outer, 1], [outer, -1]] as Flat[]).map(([r, s]) => [x + ux * r - uz * r * half * s, z + uz * r + ux * r * half * s])
  }

  // The plateau.

  const { x: dx, z: dz, rim, flat } = dish
  const west = -31.5, edge = 21.5
  box('yard/west', [west - 2.5, -3, -28], [dx - rim, 0, 17], { surface: 'stone' })
  box('yard/north', [dx - rim, -3, -28], [dx + rim, 0, dz - rim], { surface: 'stone' })
  box('yard/middle', [dx - rim, -3, dz + rim], [dx + rim, 0, 17], { surface: 'stone' })
  prism('yard/east', [[dx + rim, -28], [19.5, -28], [edge, -24], [edge, 17], [dx + rim, 17]], deep, 0, { surface: 'stone' })

  // The Dish: a shallow bowl of glazed stone.
  for (let i = 0; i < 16; i++) {
    const a = turn(i * 22.5), c = turn((i + 1) * 22.5)
    const onRim = (u: Flat): Flat => [dx + u[0] * rim, dz + u[1] * rim]
    const onSquare = (u: Flat): Flat => { const k = rim / Math.max(Math.abs(u[0]), Math.abs(u[1])); return [dx + u[0] * k, dz + u[1] * k] }
    const outline = [onRim(a), onRim(c), onSquare(c), onSquare(a)]
    prism(`dish/apron ${i}`, i % 4 === 0 || i % 4 === 3 ? outline.filter((p, k) => !outline.some((q, m) => m < k && Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01)) : outline, -3, 0, { surface: 'stone' })
    b.hull([a, c].flatMap((u): Point[] => [
      [dx + u[0] * rim, 0, dz + u[1] * rim], [dx + u[0] * flat, bowl, dz + u[1] * flat],
      [dx + u[0] * rim, -3, dz + u[1] * rim], [dx + u[0] * flat, -3, dz + u[1] * flat],
    ]), { surface: 'tile', name: `dish/slope ${i}` })
  }
  prism('dish/bottom', Array.from({ length: 16 }, (_, i): Flat => { const u = turn(i * 22.5); return [dx + u[0] * flat, dz + u[1] * flat] }), -3, bowl, { surface: 'tile' })
  // Cover on the rim. It can be jumped.
  box('dish/block low', [-13.4, 0, -22.2], [-10.7, 1.1, -20.4], { surface: 'stone' })

  // The great mirror with the Sill, the walk at its foot.
  const arc = (r: number, i: number): Flat => {
    const a = (great.from + (great.to - great.from) * i / great.parts) * Math.PI / 180
    return [great.x + r * Math.sin(a), great.z - r * Math.cos(a)]
  }
  for (let i = 0; i < great.parts; i++) {
    prism(`sill/floor ${i}`, [arc(great.sill, i), arc(great.sill, i + 1), arc(great.face + 0.4, i + 1), arc(great.face + 0.4, i)], -3, upper, { surface: 'concrete' })
    prism(`great/mirror ${i}`, [arc(great.face, i), arc(great.face, i + 1), arc(great.face + 2, i + 1), arc(great.face + 2, i)], upper, great.high, { surface: 'glass' })
  }
  prism('great/pier east', [arc(great.sill - 0.2, great.parts), arc(great.face + 2, great.parts), [23.6, -25.4], [20.6, -20.6]], deep, 16, { surface: 'concrete' })
  // Buttresses from the mirror and shields on the edge make the long curve a zigzag.
  for (const [i, name] of [[2.9, 'west'], [6.6, 'east']] as const) {
    prism(`sill/buttress ${name}`, [arc(great.face, i - 0.15), arc(great.face, i + 0.15), arc(great.face - 2, i + 0.15), arc(great.face - 2, i - 0.15)], upper, 12, { surface: 'concrete' })
  }
  for (const [i, name] of [[1.7, 'west'], [4.2, 'middle'], [7.8, 'east']] as const) {
    prism(`sill/shield ${name}`, [arc(great.sill + 0.5, i - 0.28), arc(great.sill + 0.5, i + 0.28), arc(great.sill, i + 0.28), arc(great.sill, i - 0.28)], upper, 7.1, { surface: 'concrete' })
  }

  // West: the ledge under the cliff joins the Sill, the Kiln and the Field.
  box('ledge/floor', [west - 2.5, -3, -22], [-28, upper, 17], { surface: 'stone' })
  // The rock is high in the north and low in the south west, where the late sun comes in.
  box('cliff/west high', [west - 4, -3, -28], [west, 13, -9], { surface: 'stone' })
  box('cliff/west', [west - 4, -3, -9], [west, 8.6, 9], { surface: 'stone' })
  box('cliff/west low', [west - 4, -3, 9], [west, 7, 33], { surface: 'stone' })
  prism('cliff/north west', [[west, -28], [west, -19], [-28.6, -23.4], [-28.6, -28]], -3, 17, { surface: 'stone' })
  // The stair of the court lies against the Sill. From its head one looks along the long line to the corner of the catwalk.
  wedge('court/stair', [-19.4, 0, -17.6], [-27, upper, -17.6], 4, -3, { surface: 'concrete' })
  box('court/stair head', [-28.4, -3, -19.6], [-27, upper, -15.6], { surface: 'concrete' })
  prism('court/rock', [[-19.4, -19.6], [-19.4, -21.4], [-26, -21.4], [-26, -19.6]], -3, upper, { surface: 'stone' })

  // The Kiln.
  // Sides: 0 east, 3 south, 6 west, 9 north.
  const door = { wide: 3.1, high: 3.3 }, window = { wide: 3, high: 7.8 }
  ringWall('kiln/wall', kiln.x, kiln.z, 12, kiln.inner, kiln.outer, 0, upper, { 0: door, 3: door, 9: door }, { surface: 'tile' })
  ringWall('kiln/shell', kiln.x, kiln.z, 12, kiln.balcony, kiln.outer, upper, kiln.high, { 0: window, 3: window, 5: window, 7: window, 9: window }, { surface: 'tile' })
  // The ledge runs through the balcony, not past it.
  prism('ledge/gate north', [[-28, -5.4], [-26.8, -3.8], [-29, -0.1], [west, -0.1], [west, -5.4]], -3, upper, { surface: 'stone' })
  prism('ledge/gate south', [[-28, 9.4], [-26.8, 7.8], [-29, 4.1], [west, 4.1], [west, 9.4]], -3, upper, { surface: 'stone' })
  box('ledge/rock', [west, upper, -0.1], [-28.8, kiln.high, 4.1], { surface: 'stone' })
  b.cylinder(kiln.x, kiln.z, 1.2, 0, 1.1, 12, { surface: 'tile', name: 'kiln/table' })

  // The tower: the Hearth on the ground, the Ring above it, the gallery outside.
  const { x: tx, z: tz } = tower
  const gate = { wide: 4.4, high: 3.5 }
  // Sides: 0 east, 1 south-east, 2 south, 3 south-west, 4 west, 5 north-west, 6 north, 7 north-east.
  ringWall('tower/hearth', tx, tz, 8, 6.1, 7.5, 0, 4, { 0: gate, 1: gate, 2: gate, 3: gate, 4: gate, 6: gate }, { surface: 'concrete' })
  for (let i = 0; i < 8; i++) prism(`tower/ring floor ${i}`, ringPart(tx, tz, 8, i, 2.7, 7.5), 4, upper, { surface: 'iron' })
  ringWall('tower/ring', tx, tz, 8, 6.7, 7.5, upper, 8.5, { 0: { wide: 3.6, high: 7.9 }, 2: { wide: 3.6, high: 7.9 }, 4: { wide: 3.2, high: 7.9 }, 6: { wide: 3.6, high: 7.9 } }, { surface: 'concrete' })
  const octagon = (r: number): Flat[] => Array.from({ length: 8 }, (_, i) => { const u = turn(22.5 + i * 45), k = r / Math.cos(Math.PI / 8); return [tx + u[0] * k, tz + u[1] * k] })
  prism('tower/shaft', octagon(7.5), 8.5, 13, { surface: 'concrete' })
  b.hull([...octagon(7.5).map(([x, z]): Point => [x, 13, z]), ...octagon(4.6).map(([x, z]): Point => [x, 30, z])], { surface: 'concrete', name: 'tower/neck' })

  // Two outer stairs climb around the tower, from the Dish in the north over the east to the side of the Crown.
  const on = (dir: Flat, r: number, along: number, y: number): Point => [tx + dir[0] * r - dir[1] * along, y, tz + dir[1] * r + dir[0] * along]
  const southEast = turn(45), northEast = turn(-45)
  // `along` grows from north over east to south.
  wedge('tower/stair low', on(northEast, 9.25, -4.1, 0), on(northEast, 9.25, 3.1, upper), 3.5, 0, { surface: 'concrete' })
  ramp('tower/stair high', on(southEast, 9.25, -4.1, upper), on(southEast, 9.25, 3.1, top), 3.5, 0.5, { surface: 'concrete' })
  const flatOf = (p: Point): Flat => [p[0], p[2]]
  const lowTop = [flatOf(on(northEast, 7.5, 3.1, 0)), flatOf(on(northEast, 11, 3.1, 0))]
  const highFoot = [flatOf(on(southEast, 7.5, -4.1, 0)), flatOf(on(southEast, 11, -4.1, 0))]
  const highTop = [flatOf(on(southEast, 7.5, 3.1, 0)), flatOf(on(southEast, 11, 3.1, 0))]
  // It lies against the whole side of the Ring, up to its corner.
  prism('tower/balcony', [...lowTop, [tx + 7.5, tz + 7.5 * Math.tan(Math.PI / 8)], ...highFoot, [tx + 11, tz - 4.56], [tx + 11, tz + 4.56]], 4, upper, { surface: 'iron' })
  // It rests on a column in the east crossing, with the wheel of the Lip.
  box('tower/column', [11.1, 0, -2.4], [11.9, 4, -1.2], { surface: 'concrete' })
  // The gallery runs from the head of the stair over the west to a balcony above the Dish.
  for (const i of [3, 4, 5, 6]) prism(`tower/gallery ${i}`, ringPart(tx, tz, 8, i, 7.5, 11), 8.5, top, { surface: 'iron' })
  prism('tower/gallery 2', [...ringPart(tx, tz, 8, 2, 7.5, 11), ...highTop], 8.5, top, { surface: 'iron' })
  // Waist-high shields on the gallery.
  for (const [i, name] of [[5, 'north west'], [3, 'south west']] as const) {
    const u = turn(i * 45), at = (r: number, t: number): Flat => [tx + u[0] * r - u[1] * t, tz + u[1] * r + u[0] * t]
    prism(`tower/shield ${name}`, [at(10.7, -1.8), at(10.7, 1.8), at(11, 1.8), at(11, -1.8)], top, top + 1.1, { surface: 'iron' })
  }
  // The Span to the Kiln.
  box('span/deck', [-13.1, 4.1, 0.5], [-6.4, upper, 3.5], { surface: 'iron' })

  // The Bellows: an iron house with a draught through its roof.
  const iron: Look = { surface: 'iron' }
  const bx = 13.5, ex = edge, nz = -13, sz = -4
  box('bellows/west a', [bx, 0, nz], [bx + 0.8, 4, -10.6], iron)
  box('bellows/west b', [bx, 0, -6.6], [bx + 0.8, 4, sz], iron)
  box('bellows/west lintel', [bx, 3.3, -10.6], [bx + 0.8, 4, -6.6], iron)
  for (const [name, z0, z1] of [['north', nz, nz + 0.8], ['south', sz - 0.8, sz]] as const) {
    box(`bellows/${name} a`, [bx + 0.8, 0, z0], [14.6, 4, z1], iron)
    box(`bellows/${name} b`, [17.8, 0, z0], [ex, 4, z1], iron)
    box(`bellows/${name} lintel`, [14.6, 3.3, z0], [17.8, 4, z1], iron)
  }
  box('bellows/east', [ex - 0.8, 0, nz + 0.8], [ex, 4, sz - 0.8], iron)
  const hole = { x0: 16.8, x1: 20, z0: -10.1, z1: -6.9 }
  box('bellows/roof west', [bx, 4, nz], [hole.x0, upper, sz], iron)
  box('bellows/roof east', [hole.x1, 4, nz], [ex, upper, sz], iron)
  box('bellows/roof north', [hole.x0, 4, nz], [hole.x1, upper, hole.z0], iron)
  box('bellows/roof south', [hole.x0, 4, hole.z1], [hole.x1, upper, sz], iron)
  // The machine fills the east side and leaves an alcove for the draught.
  box('bellows/machine north', [17.8, 0, nz + 0.8], [ex - 0.8, 4, -10.7], iron)
  box('bellows/machine south', [17.8, 0, -6.3], [ex - 0.8, 4, sz - 0.8], iron)
  // On the roof a hood catches it. The hood is open to the west.
  box('bellows/hood north', [17, upper, nz], [ex, 8.6, -10.4], iron)
  box('bellows/hood south', [17, upper, -6.6], [ex, 8.6, sz], iron)
  box('bellows/hood east', [20.4, upper, -10.4], [ex, 8.6, -6.6], iron)
  box('bellows/hood top', [17, 8.1, -10.4], [20.4, 8.6, -6.6], iron)
  // Too steep to stand on. From up there one runner would own the Dish, the Lip and the Crown.
  const ridge = (17 + ex) / 2
  wedge('bellows/gable west', [17, 8.6, (nz + sz) / 2], [ridge, 11.6, (nz + sz) / 2], sz - nz, 8.6, iron)
  wedge('bellows/gable east', [ex, 8.6, (nz + sz) / 2], [ridge, 11.6, (nz + sz) / 2], sz - nz, 8.6, iron)
  box('bellows/landing', [12, 4.1, sz], [17, upper, -0.5], { surface: 'iron' })
  box('bellows/screen south', [13, upper, -0.8], [17, 7.1, -0.5], iron)
  // From its roof over the yard to the Sill, with two screens against the west.
  box('bellows/span', [14.4, 4.1, -23], [17.6, upper, nz], { surface: 'iron' })
  for (const [name, z0, z1] of [['north', -22.4, -19.4], ['south', -16.4, -13]] as const) box(`bellows/screen ${name}`, [14.4, upper, z0], [14.7, 7.1, z1], iron)
  box('bellows/screen roof', [bx, upper, -10], [bx + 0.3, 7.1, -7], iron)

  // The Lip: a slab over the drop.
  prism('lip/slab', [[edge, -2.5], [29.2, -2.5], [31, -0.7], [31, 6.7], [29.2, 8.5], [edge, 8.5]], -0.9, 0, { surface: 'concrete' })
  prism('lip/stop north', [[29.2, -2.5], [31, -0.7], [30.8, -0.5], [29, -2.3]], 0, 1.1, { surface: 'concrete' })
  prism('lip/stop south', [[31, 6.7], [29.2, 8.5], [29, 8.3], [30.8, 6.5]], 0, 1.1, { surface: 'concrete' })
  box('lip/stop west', [23, 0, 7.6], [25.4, 1.1, 8.5], { surface: 'concrete' })
  // The catwalk around the Bellows, broken where the cliff breathes.
  box('catwalk/north', [edge, -0.25, -18.3], [28, 0, -16], { surface: 'iron' })
  box('catwalk/north leg', [25.8, -0.25, -16], [28, 0, -12.7], { surface: 'iron' })
  box('catwalk/south leg', [25.8, -0.25, -7], [28, 0, -2.5], { surface: 'iron' })
  ramp('catwalk/climb', [26.9, 0, 8.5], [26.9, upper, 17], 2.2, 0.25, { surface: 'iron' })

  // The edge of the east road and of the terrace above it.
  box('east road/parapet', [edge - 0.4, 0, 9.8], [edge, 1.1, 17], { surface: 'concrete' })
  box('field/end wall', [27.6, upper, 25.6], [28, 7, 30], { surface: 'concrete' })

  // The Field: a terrace of mirrors over a colonnade, cut by the long ramp.
  const cut = { x0: -1.75, x1: 3.75, z0: 13, z1: 24 }
  box('field/west', [west - 2.5, -3, 17], [cut.x0, upper, 33], { surface: 'concrete' })
  wedge('field/ramp', [1, 0, cut.z0], [1, upper, cut.z1], cut.x1 - cut.x0, -3, { surface: 'stone' })
  box('field/ramp base', [cut.x0, -3, 17], [cut.x1, 0, cut.z1], { surface: 'stone' })
  box('field/head', [cut.x0, -3, cut.z1], [cut.x1, upper, 33], { surface: 'concrete' })
  box('field/east', [cut.x1, deep, 23], [24, upper, 33], { surface: 'concrete' })
  box('field/east deck', [cut.x1, 4, 17], [28, upper, 23], { surface: 'concrete' })
  box('field/east end', [24, 4, 23], [28, upper, 30], { surface: 'concrete' })
  box('field/wall', [west - 2.5, upper, 30], [28, 7, 31], { surface: 'concrete' })
  // Baffles on its front edge give cover against the Sill and the gallery.
  for (const [name, x0, x1] of [['west', -23.4, -18.6], ['middle', -11.6, -7.4], ['east', 20.6, 24.6]] as const) box(`field/baffle ${name}`, [x0, upper, 17], [x1, 7.7, 17.5], { surface: 'concrete' })
  box('colonnade/floor', [cut.x1, deep, 17], [22, 0, 23], { surface: 'stone' })
  box('colonnade/west wall', [cut.x1, 0, 17], [cut.x1 + 0.8, 4, 23], { surface: 'concrete' })
  for (const [i, x] of [9, 14.6, 20.2].entries()) box(`colonnade/pier ${i}`, [x, 0, 17], [x + 1.4, 4, 18.4], { surface: 'concrete' })
  box('colonnade/parapet', [21.7, 0, 18.4], [22, 1.1, 23], { surface: 'concrete' })

  // The Crown: a deck above the Field.
  prism('crown/deck', [[7, 16.5], [17, 16.5], [19, 18.5], [19, 27.5], [7, 27.5]], 8.5, top, { surface: 'concrete' })
  // It reaches out to the draught, so a ride that is steered late still lands.
  box('crown/apron', [9, 8.5, 15], [14, top, 16.5], { surface: 'concrete' })
  // A tongue reaches for the gallery. The gap is a plain jump.
  box('crown/tongue', [4.2, 8.5, 15.4], [9, top, 17.4], { surface: 'concrete' })
  for (const [i, [x, z]] of ([[8.2, 17.8], [17, 18.6], [9.4, 26.2], [17.8, 26.2]] as Flat[]).entries()) box(`crown/pier ${i}`, [x - 0.6, upper, z - 0.6], [x + 0.6, 8.5, z + 0.6], { surface: 'concrete' })
  wedge('crown/stair east', [25.8, upper, 23.5], [19, top, 23.5], 4, upper, { surface: 'concrete' })
  // Whoever comes up the long ramp turns left and is on the way to the Crown.
  wedge('crown/stair west', [0.1, upper, 26], [7, top, 26], 3, upper, { surface: 'concrete' })
  // No shield towards the west. From the Field one can shoot at whoever stands in the light.

  // Loose stone on the west yard and the east road.
  // Two blocks make steps to the Field for those who jump well.
  box('west yard/step', [-16.8, 0, 15], [-14.4, 1.1, 17], { surface: 'stone' })
  box('west yard/step high', [-14.4, 0, 15], [-12.4, 2.75, 17], { surface: 'stone' })
  box('east road/block', [14.4, 0, 5.6], [16.4, 1.1, 7.2], { surface: 'stone' })

  // What moves.
  const post: Look = { surface: 'iron' }
  mirrors.forEach((_, i) => b.mover('mirror ' + i, () => {
    b.box([-pane.half, 0, -pane.thick / 2], [pane.half, pane.high, pane.thick / 2], { surface: 'glass', name: 'mirror/pane' })
  }))
  for (const name of stationNames) stations[name].shutters.forEach((_, i) => b.mover(`shutter ${name} ${i}`, () => {
    b.box([-shutter.half, 0, -shutter.thick / 2], [shutter.half, shutter.high, shutter.thick / 2], { surface: 'glass', name: 'shutter/pane' })
    if (name !== 'throat') b.box([-0.2, shutter.high, -0.2], [0.2, 7.5, 0.2], { ...post, name: 'shutter/mast' })
  }))

  // Runners stay in the arena. Shots do not care.
  const clip: Look = { surface: 'stone', blocks: Blocks.runners }
  box('clip/sky', [-36, 20, -34], [36, 21, 34], clip)
  box('clip/west', [west - 4, 7, -28], [west, 20, 33], clip)
  box('clip/south', [west - 2.5, 7, 30], [36, 20, 33], clip)
  box('clip/east', [35, deep, -34], [36, 20, 34], clip)
  box('clip/north', [-36, 17, -34], [36, 20, -32], clip)
  // Over the drop a viewer could fly around the end of the great mirror and of the south wall, and see all of it from behind.
  b.limits(() => {
    for (let i = 0; i < great.parts; i++) {
      const from = arc(great.face + 2, i), to = arc(great.face + 2, i + 1)
      prism(`limit/mirror ${i}`, [from, to, [to[0], -34], [from[0], -34]], deep, 20)
    }
    box('limit/north east', [arc(great.face + 2, great.parts)[0], deep, -34], [36, 20, -26])
    box('limit/south', [-36, deep, 31], [36, 20, 34])
  })

  // Things to take.
  b.item('piledriver', [1, 0, 11.6])
  b.item('plumbline', [26.9, 0, -17.1])
  b.item('plumbline', [-15.1, upper, 18.1])
  b.item('arc', [-2, upper, -28.6])
  b.item('breaker', [-20.5, 0, 15.2])
  b.item('breaker', [15.9, 0, -8.6])
  b.item('plate', [-2, top, 10.2])
  b.item('health-large', [-9.8, upper, 2])
  b.item('health', [-15.4, 0, -16.8])
  b.item('health', [18.8, 0, 12.8])
  b.item('health', [-29.8, upper, -5.6])
  b.item('health', [23, upper, 19.4])
  b.item('health', [5.9, upper, 1])
  b.item('health', [12.4, 0, 20.4])
  b.item('charges', [3.8, top, 11])
  b.item('charges', [-21, upper, 8.6])

  // Places to begin and to return to. Each looks along a way out, with the tower, the great mirror or a station in view, and has the ways to
  // as many of the three first lights in the picture as the walls around it allow.
  // At the opening the core takes eight of them that do not see each other. Yaw 0 looks north, 90 west.
  b.spawn([-13.3, upper, -28.2], 170)
  b.spawn([-24, upper, -21.3], 190)
  b.spawn([16.8, upper, -23.7], 175)
  b.spawn([19.8, 0, -18.2], 95)
  b.spawn([15.8, upper, -10.8], 60)
  b.spawn([-27.1, 0, -15], 215)
  b.spawn([10.8, 0, -9.7], 85)
  b.spawn([-12.7, 0, -8.7], 290)
  b.spawn([-26.7, 0, -6.3], 320)
  b.spawn([-17.6, 0, 16.2], 20)
  b.spawn([6.8, 0, 15.8], 35)
  b.spawn([26.5, upper, 21.9], 60)
  b.spawn([16.8, 0, 17.6], 330)
  b.spawn([-25.2, upper, 23.8], 355)
  b.spawn([7.6, upper, 25.5], 340)
  b.spawn([17.8, upper, 28.3], 60)

  // Names for rules, bots, sound and art.
  for (const name of stationNames) {
    const { at, wheel, shutters } = stations[name]
    b.mark('station/' + name, at, { size: [light.radius, light.above, light.radius] })
    b.mark('wheel/' + name, wheel.at, { yaw: wheel.face })
    shutters.forEach((p, i) => b.mark(`shutter/${name} ${i}`, p))
  }
  mirrors.forEach((p, i) => b.mark('mirror/' + i, p))
  for (const [name, v] of Object.entries(vents)) b.mark('vent/' + name, [v.x, v.low, v.z], { size: [v.radius, v.high - v.low, v.radius] })
  for (const [name, at] of Object.entries(track.places)) b.mark('track/' + name, at)
  // The rows of brass beside it, for the recipe. The width of a mark is the distance between two needles.
  ways.forEach(({ pitch, points }, i) => points.forEach((at, k) => b.mark(`way/${i}/${k}`, at, { size: [pitch, 0, 0] })))
  b.mark('tower/head', [tx, tower.head, tz])
  return b.finish(-17)
}
