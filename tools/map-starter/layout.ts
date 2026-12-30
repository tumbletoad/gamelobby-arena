// The shape of the hall, in code. tools/map.mjs turns it into generated/level.json.
import { LevelBuilder } from '../../src/map/build.ts'
import type { Point } from '../../src/map/contract.ts'
import { column, upper, wheels } from './plan.ts'

export function build() {
  const b = new LevelBuilder()
  b.box([-22, -1, -18], [22, 0, 18], { name: 'floor' })
  b.box([-23, 0, -19], [23, 13, -18], { name: 'wall/north' })
  b.box([-23, 0, 18], [23, 13, 19], { name: 'wall/south' })
  b.box([-23, 0, -18], [-22, 13, 18], { name: 'wall/west' })
  b.box([22, 0, -18], [23, 13, 18], { name: 'wall/east' })

  // The hall is the same on all four sides: `x` and `z` are 1 or -1.
  for (const z of [-1, 1]) {
    const side = z < 0 ? 'north' : 'south'
    b.box([-22, upper - 0.4, 12 * z], [22, upper, 18 * z], { name: `gallery/${side}`, surface: 'grate' })
    // A pier reaches for the column. The gap is a short jump, when the column is there.
    b.box([-1.5, upper - 0.4, 5 * z], [1.5, upper, 12 * z], { name: `pier/${side}`, surface: 'grate' })
    b.box([-0.6, 0, 9 * z], [0.6, upper - 0.4, 10.2 * z], { name: `pier/${side} post` })
    // These walls keep the starts out of sight of each other.
    b.box([-0.3, 0, 12 * z], [0.3, upper - 0.4, 18 * z], { name: `cloister/${side} middle` })
    b.box([-0.3, upper, 14.6 * z], [0.3, upper + 3, 18 * z], { name: `gallery/${side} middle` })
    for (const x of [-1, 1]) {
      const name = side + (x < 0 ? ' west' : ' east')
      b.box([8 * x, 0, 12 * z], [13 * x, upper - 0.4, 12.6 * z], { name: `cloister/${name}` })
      b.box([3.6 * x, upper, 12 * z], [13 * x, upper + 2.6, 12.4 * z], { name: `gallery/${name} screen`, surface: 'iron' })
      b.box([7 * x, 0, 6.4 * z], [11 * x, 2.6, 7.6 * z], { name: `cover/${name}` })
      // A ramp, closed below.
      const [from, to] = [1 * z, 12 * z]
      b.hull([18, 22].flatMap((far): Point[] => [[far * x, 0, from], [far * x, 0, to], [far * x, upper, to]]), { name: `ramp/${name}` })
    }
  }

  // The column reaches far into the ground, so nobody is ever below it.
  const { half, travel, low } = column
  b.mover('column', () => {
    b.box([-half, -travel - 1, -half], [half, low, half], { surface: 'iron' })
    // Posts at its corners give some cover on the way up.
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.box([(half - 0.8) * x, low, (half - 0.8) * z], [half * x, low + 1.9, half * z], { surface: 'iron' })
  })
  for (const [i, [x, y, z]] of wheels.entries()) {
    const back = Math.sign(x)
    b.box([x + 0.5 * back, 0, -2], [x + 1.7 * back, 2.8, 2], { name: `wheel/${i} block` })
    b.cylinder(x + 0.4 * back, z, 0.12, 0, y, 8, { name: `wheel/${i} post`, surface: 'iron' })
    b.mark(`wheel/${i}`, [x, y, z])
  }

  b.item('piledriver', [0, upper, -7])
  b.item('plumbline', [0, upper, 7])
  b.item('breaker', [-16, 0, 0])
  b.item('arc', [16, 0, 0])
  b.item('plate', [0, upper, 13.3])
  b.item('health-large', [0, upper, -13.3])
  for (const x of [-5, 5]) for (const z of [-14.5, 14.5]) b.item('health', [x, 0, z])
  b.item('charges', [15.5, upper, -14])
  b.item('charges', [-15.5, upper, 14])

  // Three starts in every corner. They look along the wall to a way out. Yaw 0 looks north, 90 west, 180 south, 270 east.
  for (const z of [-1, 1]) for (const x of [-1, 1]) {
    b.spawn([20 * x, 0, 15.4 * z], x < 0 ? 270 : 90)
    b.spawn([8.5 * x, upper, 16 * z], x < 0 ? 90 : 270)
    b.spawn([20 * x, upper, 16.4 * z], x < 0 ? 270 : 90)
  }
  // Whoever falls below this height is dead.
  return b.finish(-10)
}
