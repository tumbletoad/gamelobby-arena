// The shape of the yard, in code. tools/map.mjs turns it into generated/level.json.
import { LevelBuilder } from '../../src/map/build.ts'
import type { Point } from '../../src/map/contract.ts'
import { Blocks } from '../../src/sim/solids.ts'
import { crates, deck, duct, line, marks, perch, plate, posts, rise, sample, samples, shaft, slope, stair, stones, wheel, yard } from './plan.ts'

/** Everything that lies here is back almost at once, in steps of 1/120 s. Long enough to hear that it was taken. */
const soon = 60

export function build() {
  const b = new LevelBuilder(), { west, east, north, south, wall } = yard

  // The floor. Along the west side it is cut into one plate of each material.
  const edge = west + sample.deep, from = sample.first + sample.wide / 2, to = from - samples.length * sample.wide
  b.box([edge, -1, north], [east, 0, south], { name: 'floor' })
  b.box([west, -1, from], [edge, 0, south], { name: 'floor/south-west' })
  b.box([west, -1, north], [edge, 0, to], { name: 'floor/north-west' })
  samples.forEach((surface, i) => {
    const z = from - i * sample.wide
    b.box([west, -1, z - sample.wide], [edge, 0, z], { name: `sample/${surface} floor`, surface })
    b.box([west, 0, z - sample.wide], [west + 0.3, sample.high, z], { name: `sample/${surface} wall`, surface })
  })

  b.box([west - 1, -1, north - 1], [east + 1, wall, north], { name: 'wall/north' })
  b.box([west - 1, -1, south], [east + 1, wall, south + 1], { name: 'wall/south' })
  b.box([west - 1, -1, north], [west, wall, south], { name: 'wall/west' })
  b.box([east, -1, north], [east + 1, wall, south], { name: 'wall/east' })
  // Piers and a coping. Over the samples the piers stand on their frames, so nothing sticks out where somebody runs along the wall.
  for (const z of [from, from - 3 * sample.wide, from - 6 * sample.wide, to]) b.box([west, sample.high, z - 0.25], [west + 0.3, wall - 0.4, z + 0.25], { name: 'pier/west' })
  for (const x of [-9, -4, 1]) b.box([x - 0.4, 0, north], [x + 0.4, wall - 0.4, north + 0.3], { name: 'pier/north' })
  for (const x of [6.5, 11.5]) b.box([x - 0.4, deck.height, north], [x + 0.4, wall - 0.4, north + 0.3], { name: 'pier/north' })
  const cope = (name: string, a: [number, number], c: [number, number]) => b.box([a[0], wall - 0.4, a[1]], [c[0], wall, c[1]], { name: 'coping/' + name })
  cope('north', [west, north], [east, north + 0.4])
  cope('south', [west, south - 0.4], [east, south])
  cope('west', [west, north + 0.4], [west + 0.4, south - 0.4])
  cope('east', [east - 0.4, north + 0.4], [east, south - 0.4])
  // Nobody leaves over the walls. Shots and eyes do.
  const air = { blocks: Blocks.runners }, high = 26
  b.box([west - 1, wall, north - 1], [east + 1, high, north], { ...air, name: 'border/north' })
  b.box([west - 1, wall, south], [east + 1, high, south + 1], { ...air, name: 'border/south' })
  b.box([west - 1, wall, north], [west, high, south], { ...air, name: 'border/west' })
  b.box([east, wall, north], [east + 1, high, south], { ...air, name: 'border/east' })
  b.box([west - 1, high, north - 1], [east + 1, high + 1, south + 1], { ...air, name: 'border/lid' })

  // The room in the corner and the floor on top of it.
  const under = deck.height - deck.thick
  b.box([deck.west, under, north], [east, deck.height, deck.south], { name: 'deck' })
  b.box([deck.west, 0, north], [deck.west + 0.4, under, -23], { name: 'room/north post' })
  b.box([deck.west, 0, -20], [deck.west + 0.4, under, deck.south], { name: 'room/south post' })
  b.box([deck.west, 3, -23], [deck.west + 0.4, under, -20], { name: 'room/lintel' })

  b.hull([stair.west, stair.east].flatMap((x): Point[] => [[x, 0, stair.foot], [x, 0, deck.south], [x, deck.height, deck.south]]), { name: 'stair', surface: 'iron' })
  // One smooth plate over the whole slope, and blocks below it that leave the duct open.
  const middle = (slope.west + slope.east) / 2
  b.ramp([middle, 0, slope.foot], [middle, deck.height, deck.south], slope.east - slope.west, 0.3, { name: 'slope' })
  const block = (name: string, z0: number, z1: number, bottom: number) =>
    b.hull([slope.west, slope.east].flatMap((x): Point[] => [z0, z1].flatMap((z): Point[] => [[x, bottom, z], [x, Math.max(bottom, rise(z) - 0.31), z]])), { name: `slope/${name}` })
  block('foot', slope.foot - 1, duct.south, 0)
  block('lintel', duct.south, duct.north, duct.height)
  block('head', duct.north, deck.south, 0)

  crates.heights.forEach((height, i) => {
    const z = crates.first - i * crates.every
    b.box([crates.west, 0, z - crates.size], [crates.west + crates.size, height, z], { name: `crate/${i}`, surface: 'wood' })
  })

  stones.at.forEach(([x1, x0], i) => b.box([x0, 0, stones.north], [x1, stones.height, south], { name: `stone/${i}`, surface: 'stone' }))
  const ledge = perch.height - perch.thick
  b.box([west, ledge, perch.north], [perch.east, perch.height, perch.south], { name: 'perch' })
  // Two knees carry it. They end above every head.
  for (const z of [perch.south - 0.5, perch.north + 0.5])
    b.hull([z - 0.1, z + 0.1].flatMap((z): Point[] => [[west, ledge - 0.7, z], [west, ledge, z], [perch.east - 0.2, ledge, z]]), { name: 'perch/knee', surface: 'iron' })

  // The wheel on its pier, and the shaft that it drives along the yard.
  const [x, , z] = wheel.at
  b.box([x - 0.7, 0, z - 1.3], [x + 0.7, 2.5, z - 0.4], { name: 'wheel/pier' })
  b.mark('wheel', wheel.at)
  marks.forEach((far, i) => {
    const at = line - far, half = plate.wide / 2
    // The first post is the pier of the wheel.
    b.box([shaft.x - 0.15, i ? 0 : 2.5, at - 1.15], [shaft.x + 0.15, shaft.y - 0.2, at - 0.85], { name: `shaft/post ${far}`, surface: 'iron' })
    b.box([shaft.x - half, plate.y - plate.high / 2, at - 0.85], [shaft.x + half, plate.y + plate.high / 2, at - 0.79], { name: `shaft/plate ${far}`, surface: 'iron' })
  })

  // Where the targets walk. The recipe of the picture lays a rail there.
  posts.forEach(({ from, to, at }, i) => {
    const foot = (z: number) => at[1] || (at[0] > slope.west ? rise(z) : 0)
    b.mark(`way/${i}/from`, [from[0], foot(from[2]), from[2]])
    b.mark(`way/${i}/to`, [to[0], foot(to[2]), to[2]])
  })

  // The tools lie side by side before whoever starts, with room to walk between them.
  const rack = 19.5
  b.item('breaker', [-9.25, 0, rack], soon)
  b.item('arc', [-6.25, 0, rack], soon)
  b.item('piledriver', [-3.25, 0, rack], soon)
  b.item('plumbline', [-0.25, 0, rack], soon)
  b.item('charges', [-12, 0, rack], soon)
  b.item('plate', [2.75, 0, rack], soon)
  b.item('health-large', [-12, 0, 21.7], soon)
  b.item('health', [2.75, 0, 21.7], soon)

  // One behind the rack for each of the four who can play.
  for (const start of [-4.75, -7.75, -1.75, 0.9]) b.spawn([start, 0, 21.7], 0)
  return b.finish(-10)
}
