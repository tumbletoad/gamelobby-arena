// What the yard looks like. Every wall and floor is drawn from the solids of layout.ts, so the picture can never leave what shots and feet meet.
import type { Mesh, MeshStandardNodeMaterial } from 'three/webgpu'
import type { ViewKit } from '../../src/map/view.ts'
import type { SurfaceLook } from '../../src/render/engine.ts'
import type { Solid, Surface } from '../../src/sim/solids.ts'
import { deck, line, marks, plate, posts, rise, sample, samples, shaft, stair, wheel, yard } from './plan.ts'

/** The library surface of each material, for the samples and for whatever has no paint of its own. */
const of: Record<Surface, string> = {
  concrete: 'concrete_cast', stone: 'limestone_block', tile: 'tile_cream', iron: 'iron_green', grate: 'steel_tread', wood: 'timber', sand: 'sand', rubber: 'rubber_stud', glass: 'vault_light',
}
/** Paint by the start of the name. The first that fits counts. */
const paints: [string, string][] = [['floor', 'concrete_cast'], ['wall', 'concrete_board'], ['deck', 'concrete_precast'], ['room', 'concrete_board'], ['slope/plate', 'concrete_precast'], ['slope', 'concrete_precast'], ['wheel/pier', 'concrete_precast'], ['shaft/plate', 'steel_dark']]
/** The floor and the slope lie in the full sun for most of the yard, so they are darker than the walls and chalk shows on them. */
const looks: Record<string, SurfaceLook> = { concrete_cast: { tint: '#dcd8d0', brightness: 0.62 }, concrete_precast: { brightness: 0.8 }, timber: { tint: '#f6dcb4', brightness: 1.25 } }
/** Which of the seven strokes of a number are drawn: top, upper left, upper right, middle, lower left, lower right, bottom. */
const strokes = ['1110111', '0010010', '1011101', '1011011', '0111010', '1101011', '1101111', '1010010', '1111111', '1111011']

export async function createScenery({ THREE, engine, level }: ViewKit) {
  const { materials } = engine
  engine.light.set({
    // From behind whoever shoots, so that targets stand in the light and the line in the shade of the wall.
    sun: { azimuth: 212, elevation: 46, color: '#fff0dc', power: 5.6, softness: 1.1 },
    sky: { brightness: 1.3, haze: 1.9, clouds: 0.25, cloudColor: '#ffffff', streaks: 0.6, ground: '#7c7a72' },
    air: { density: 0.0015, height: 26, glow: 0.35 },
    picture: { exposure: 1.05, contrast: 1.03, saturation: 1.03, shadows: '#fbfcff', highlights: '#fffaf2', bloom: 0.06 },
    bounds: { min: [yard.west - 1, -1, yard.north - 1], max: [yard.east + 1, 9, yard.south + 1] },
  })

  const groups = new Map<string, Solid[]>()
  for (const solid of level.solids) {
    // What stops only runners is a border nobody sees. The stair is a slope for the feet and steps for the eye.
    if (solid.name?.startsWith('border') || solid.name === 'stair') continue
    const name = paints.find(([start]) => solid.name?.startsWith(start))?.[1] ?? of[solid.surface]
    groups.set(name, [...groups.get(name) ?? [], solid])
  }
  await Promise.all([...groups].map(async ([name, solids]) => {
    const mesh = materials.greybox(solids)
    mesh.material = await materials.surface(name, looks[name])
    mesh.name = name
    engine.still.add(mesh)
  }))

  const still = (mesh: Mesh) => { mesh.castShadow = mesh.receiveShadow = true; engine.still.add(mesh) }
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, material: MeshStandardNodeMaterial) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material)
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    return mesh
  }
  const tread = await materials.surface('steel_tread'), dark = await materials.surface('steel_dark'), iron = await materials.surface('iron_green')
  const chalk = materials.lit({ color: '#ddd8c9', roughness: 0.85, name: 'Chalk' })

  const count = 20, high = deck.height / count, deep = (stair.foot - deck.south) / count
  for (let i = 0; i < count; i++) still(box(stair.west, 0, stair.foot - (i + 1) * deep, stair.east, (i + 1) * high - high / 2, stair.foot - i * deep, tread))

  // Marks across the lane, and their numbers on the plates.
  const west = yard.west + sample.deep, paint = 0.006
  for (const [far, wide] of [[0, 0.2], ...marks.map(mark => [mark, 0.1])]) still(box(west, 0, line - far - wide / 2, shaft.x - 0.7, paint, line - far + wide / 2, chalk))
  for (const far of marks) {
    const text = String(far), size = 0.5, wide = size * 0.52, gap = 0.16, z = line - far - 0.79, thick = 0.075, y = plate.y, h = size / 2
    const widths = [...text].map(digit => digit === '1' ? 0 : wide)
    let x = shaft.x - (widths.reduce((sum, width) => sum + width, gap * (text.length - 1))) / 2
    ;[...text].forEach((digit, n) => {
      const a = widths[n] / 2
      x += a
      const lines = [[-a, h, a, h], [-a, 0, -a, h], [a, 0, a, h], [-a, 0, a, 0], [-a, -h, -a, 0], [a, -h, a, 0], [-a, -h, a, -h]] as const
      lines.forEach(([x0, y0, x1, y1], i) => {
        if (strokes[+digit][i] === '1') still(box(x + x0 - thick / 2, y + y0 - thick / 2, z, x + x1 + thick / 2, y + y1 + thick / 2, z + 0.012, chalk))
      })
      x += a + gap
    })
  }
  // Joints between the samples.
  for (let i = 0; i <= samples.length; i++) {
    const z = sample.first + sample.wide / 2 - i * sample.wide
    still(box(yard.west, 0, z - 0.03, west, paint, z + 0.03, dark))
  }
  // A rail under the way of every target shows where it walks before it does.
  for (const { from, to, at } of posts) {
    const foot = (z: number) => at[0] > deck.west && !at[1] ? rise(z) : at[1], y0 = foot(from[2]), y1 = foot(to[2])
    const a = new THREE.Vector3(from[0], y0, from[2]), b = new THREE.Vector3(to[0], y1, to[2]), rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2 * paint, a.distanceTo(b) + 0.3), dark)
    rail.position.copy(a).add(b).multiplyScalar(0.5)
    rail.lookAt(b)
    still(rail)
  }

  // The wheel, the belt up to the shaft, and the shaft with a collar at every post. Its flat sides show that it turns.
  const yellow = materials.lit({ color: '#ffd02e', roughness: 0.5, name: 'Yellow' }), [x, y, z] = wheel.at
  const turning: InstanceType<typeof THREE.Object3D>[] = []
  const turns = (mesh: Mesh, at: [number, number, number]) => { mesh.position.set(...at); mesh.castShadow = mesh.receiveShadow = true; engine.scene.add(mesh); turning.push(mesh) }
  turns(new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.08, 12, 32), yellow), [x, y, z])
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 0.06), yellow)
    turns(spoke, [x, y, z])
    spoke.rotation.z = i * Math.PI / 3
  }
  const round = (radius: number, length: number, sides: number) => new THREE.CylinderGeometry(radius, radius, length, sides).rotateX(Math.PI / 2)
  turns(new THREE.Mesh(round(0.14, 0.5, 20), dark), [x, y, z - 0.2])
  turns(new THREE.Mesh(round(0.1, shaft.from - shaft.to, 6), dark), [shaft.x, shaft.y, (shaft.from + shaft.to) / 2])
  turns(new THREE.Mesh(round(0.34, 0.16, 6), iron), [shaft.x, shaft.y, shaft.from])
  for (const far of marks) turns(new THREE.Mesh(round(0.2, 0.3, 6), iron), [shaft.x, shaft.y, line - far - 1])
  return { turn(angle: number) { for (const mesh of turning) mesh.rotation.z -= angle } }
}
