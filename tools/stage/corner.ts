// The full-quality test: a corner of an old pump room by the sea. Everything is made here, so it shows what the renderer does and not what a model hides.
import {
  BoxGeometry, BufferAttribute, CylinderGeometry, Euler, LatheGeometry, Matrix4, Mesh, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, CatmullRomCurve3, Vector2, Vector3,
  type BufferGeometry, type Material
} from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Engine, Environment } from '../../src/render/engine.ts'
import type { StageScene } from './scenes.ts'

type Point = [number, number, number]
const morning: Environment = {
  sun: { azimuth: 292, elevation: 33, color: '#ffe2bd', power: 4.8, softness: 1.2 },
  sky: { brightness: 0.85, haze: 2.4, clouds: 0.42, cloudColor: '#dfe2e2', streaks: 0.5, ground: '#4b4a44' },
  air: { density: 0.011, height: 40, glow: 1.1 },
  picture: { exposure: 2.9, contrast: 1.03, saturation: 1.03, shadows: '#eef7ff', highlights: '#fff9f0', bloom: 0.07 }
}

/** Collects shapes per material, so the whole corner is a dozen draw calls. */
class Parts {
  private readonly lists = new Map<Material, BufferGeometry[]>()
  add(material: Material, shape: BufferGeometry, at: Point = [0, 0, 0], turn: Point = [0, 0, 0], marks?: (p: Vector3, n: Vector3) => Point): void {
    const geometry = shape.index ? shape.toNonIndexed() : shape.clone()
    geometry.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(1, 1, 1)))
    for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name)
    const { position, normal } = geometry.attributes as any, colors = new Float32Array(position.count * 4), p = new Vector3(), n = new Vector3()
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i); n.fromBufferAttribute(normal, i)
      const [worn, dirt, wet] = marks?.(p, n) ?? [0, 0, 0]
      colors.set([worn, dirt, wet, 1], i * 4)
    }
    geometry.setAttribute('color', new BufferAttribute(colors, 4))
    let list = this.lists.get(material)
    if (!list) this.lists.set(material, list = [])
    list.push(geometry)
  }
  into(engine: Engine): void {
    for (const [material, list] of this.lists) {
      const mesh = new Mesh(mergeGeometries(list), material)
      mesh.name = material.name
      mesh.castShadow = !material.transparent
      engine.still.add(mesh)
    }
  }
}
/** Rounded edges are where paint and concrete give way first. */
const edges = (strength: number, floor = 0) => (p: Vector3, n: Vector3): Point =>
  [Math.min(1, (1 - Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z))) * 6) * strength, floor && p.y < floor ? 1 - p.y / floor : 0, 0]

export async function corner(engine: Engine): Promise<StageScene> {
  const { materials, light } = engine, parts = new Parts()
  const concrete = { color: '#8d8a83', roughness: 0.95, metalness: 0 }, steelWear = { color: '#8f9190', roughness: 0.42, metalness: 1 }
  const [board, cast, floor, tile, iron, dark, zinc, tread, brass, polished, stone] = await Promise.all([
    materials.surface('concrete_board', { marks: true, wear: concrete, dirt: { stains: 0.5, color: '#b9b1a2' } }),
    materials.surface('concrete_cast', { marks: true, wear: concrete, dirt: { stains: 0.5, color: '#bdb6aa' } }),
    materials.surface('concrete_precast', { marks: true, wear: concrete, dirt: { stains: 0.55, color: '#aea797' } }),
    materials.surface('tile_cream', { marks: true, dirt: { stains: 0.3, color: '#cfc3a8' } }),
    materials.surface('iron_green', { map: 'blend', marks: true, tile: 1.4, brightness: 2.6, wear: steelWear, dirt: { stains: 0.35, color: '#b59f7e' } }),
    materials.surface('steel_dark', { map: 'blend', marks: true, wear: steelWear }),
    materials.surface('steel_galvanised', { map: 'blend', marks: true }),
    materials.surface('steel_tread', { marks: true, wear: steelWear, dirt: { stains: 0.3 } }),
    materials.surface('brass_brushed', { map: 'blend', marks: true, dirt: { stains: 0.35, color: '#a08a5e' } }),
    materials.surface('brass_polished', { map: 'blend', marks: true }),
    materials.surface('limestone_block', { marks: true })
  ])
  const glass = materials.glass({ density: 0.16, roughness: 0.05 })
  const lamp = materials.lit({ color: '#fff2dc', roughness: 0.4, name: 'lamp' })
  lamp.emissive.set('#ffc37a')
  lamp.emissiveIntensity = 9

  const wall = (material: Material, min: Point, max: Point, marks: (p: Vector3, n: Vector3) => Point = p => [0, 0.7 * Math.max(0, 1 - p.y / 0.35), 0]) => {
    const [w, h, d] = max.map((v, i) => v - min[i]!) as Point
    parts.add(material, new BoxGeometry(w, h, d, Math.ceil(w / 0.5), Math.ceil(h / 0.17), Math.ceil(d / 0.5)), [min[0] + w / 2, min[1] + h / 2, min[2] + d / 2], [0, 0, 0], marks)
  }
  const block = (material: Material, min: Point, max: Point, radius = 0.012, marks = edges(1)) => {
    const [w, h, d] = max.map((v, i) => v - min[i]!) as Point
    parts.add(material, new RoundedBoxGeometry(w, h, d, 3, radius), [min[0] + w / 2, min[1] + h / 2, min[2] + d / 2], [0, 0, 0], marks)
  }

  // Shell. The windows look to the sunny side, the doorway to the yard.
  const H = 4.6, puddle = (p: Vector3): Point => {
    const near = (x: number, z: number, r: number) => Math.max(0, 1 - Math.hypot(p.x - x, (p.z - z) * 1.4) / r)
    return [0, 0.45 * Math.max(0, 1 - Math.min(p.x + 4, p.z + 5) / 0.5), 1.15 * Math.max(near(-0.1, 0.5, 2.3), near(-2.7, 2.3, 1.4), near(3, -3.4, 1.6))]
  }
  // Slabs that have settled a little, over a dark bed.
  parts.add(dark, new BoxGeometry(9.7, 0.2, 9.7), [0.5, -0.115, -0.5])
  for (let i = 0; i < 6; i++) for (let k = 0; k < 6; k++) {
    const sunk = (n: number) => Math.sin(i * 12.9898 * n + k * 78.233) * 43758.5453 % 1
    parts.add(floor, new BoxGeometry(1.605, 0.1, 1.605, 16, 1, 16), [-3.54 + i * 1.615, -0.05 - Math.abs(sunk(1)) * 0.003, -4.54 + k * 1.615], [sunk(2) * 0.0012, 0, sunk(3) * 0.0012], puddle)
  }
  wall(board, [-4.35, 1.55, -5.35], [2.1, H, -5])
  wall(tile, [-4.35, 0, -5.35], [2.1, 1.5, -4.985])
  wall(board, [2.1, 2.95, -5.35], [4.3, H, -5])
  wall(board, [4.3, 0, -5.35], [5.35, H, -5])
  wall(tile, [-4.35, 0, -5], [-3.985, 1.3, 4.35])
  wall(board, [-4.35, 3.85, -5], [-4, H, 4.35])
  const windows: [number, number][] = [[-4.1, -2.75], [-2.05, -0.7], [0, 1.35]]
  let from = -5
  for (const [a, b] of [...windows, [4.35, 4.35] as [number, number]]) { wall(board, [-4.35, 1.3, from], [-4, 3.85, a]); from = b }
  wall(board, [5, 0, -5], [5.35, H, 4.35])
  wall(board, [-4.35, 0, 4], [5.35, H, 4.35])
  wall(cast, [-4.35, H, -5.35], [5.35, H + 0.3, 4.35], () => [0, 0, 0])
  for (const [a, b] of windows) block(stone, [-4.42, 1.24, a - 0.08], [-3.9, 1.32, b + 0.08], 0.015)

  // Windows in iron frames.
  for (const [a, b] of windows) {
    const x = -4.17, bar = (min: Point, max: Point) => block(dark, min, max, 0.006)
    for (const z of [a, a + (b - a) / 3, a + (b - a) * 2 / 3, b]) bar([x - 0.03, 1.32, z - 0.02], [x + 0.03, 3.85, z + 0.02])
    for (const y of [1.34, 1.96, 2.59, 3.21, 3.83]) bar([x - 0.025, y - 0.018, a], [x + 0.025, y + 0.018, b])
    parts.add(glass, new BoxGeometry(0.008, 2.5, b - a), [x, 2.585, (a + b) / 2])
  }
  // The trim over the tiles and a kerb below them.
  block(iron, [-3.99, 1.5, -4.99], [2.1, 1.56, -4.93], 0.01, edges(0.8))
  block(cast, [-3.985, 0, -4.985], [2.1, 0.12, -4.9], 0.02, edges(1, 0.1))
  block(cast, [-3.985, 0, -4.9], [-3.9, 0.12, 4], 0.02, edges(1, 0.1))

  // Beams of rolled steel under the ceiling.
  for (const z of [-3.4, -0.9, 1.6]) {
    block(iron, [-4, H - 0.03, z - 0.11], [5, H, z + 0.11], 0.004)
    block(iron, [-4, H - 0.36, z - 0.11], [5, H - 0.33, z + 0.11], 0.004)
    wall(iron, [-4, H - 0.34, z - 0.012], [5, H - 0.02, z + 0.012], () => [0, 0, 0])
  }
  // A pillar in front and the frame of the doorway.
  block(board, [2.35, 0, -1.6], [2.85, H - 0.36, -1.1], 0.025, edges(1, 0.3))
  for (const [min, max] of [[[2.04, 0, -5.4], [2.2, 3.02, -4.94]], [[4.2, 0, -5.4], [4.36, 3.02, -4.94]], [[2.04, 2.88, -5.4], [4.36, 3.04, -4.94]]] as [Point, Point][]) block(iron, min, max, 0.012)

  // A covered channel through the floor.
  block(tread, [-4, 0, -2.5], [1.9, 0.012, -1.75], 0.003, edges(0.5))
  for (const z of [-2.53, -1.72]) block(dark, [-4, 0, z - 0.03], [1.93, 0.022, z + 0.03], 0.004)
  for (let x = -3.6; x < 1.9; x += 0.9) for (const z of [-2.42, -1.83]) parts.add(dark, new CylinderGeometry(0.014, 0.017, 0.012, 6), [x, 0.018, z], [0, 0, 0], edges(1))

  // Pipes, flanges and their bolts.
  const bolts = (centre: Point, radius: number, count: number, axis: 'x' | 'y' | 'z', half: number) => {
    for (let i = 0; i < count; i++) for (const side of [-1, 1]) {
      const a = (i + 0.5) / count * Math.PI * 2, u = Math.cos(a) * radius, v = Math.sin(a) * radius, w = side * (half + 0.012)
      const at: Point = axis === 'y' ? [u, w, v] : axis === 'x' ? [w, u, v] : [u, v, w]
      parts.add(zinc, new CylinderGeometry(0.019, 0.019, 0.026, 6), at.map((value, k) => value + centre[k]!) as Point, axis === 'y' ? [0, a, 0] : axis === 'x' ? [a, 0, Math.PI / 2] : [Math.PI / 2, a, 0], edges(0.6))
    }
  }
  const turned = (axis: 'x' | 'y' | 'z'): Point => axis === 'y' ? [0, 0, 0] : axis === 'x' ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0]
  const flange = (centre: Point, radius: number, axis: 'x' | 'y' | 'z', material: Material = iron) => {
    const r = radius + 0.085, h = 0.032
    const profile = [[radius * 0.9, -h], [r - 0.008, -h], [r, -h + 0.008], [r, -0.003], [r - 0.006, -0.0015], [r - 0.006, 0.0015], [r, 0.003], [r, h - 0.008], [r - 0.008, h], [radius * 0.9, h]].map(([x, y]) => new Vector2(x, y))
    parts.add(material, new LatheGeometry(profile, 64).toNonIndexed(), centre, turned(axis), edges(1))
    parts.add(material, new CylinderGeometry(radius + 0.022, radius + 0.022, 0.12, 48, 1, true), centre, turned(axis))
    bolts(centre, radius + 0.052, Math.round(8 + radius * 14), axis, h)
  }
  const pipe = (radius: number, points: Point[], material: Material = iron) => {
    const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)), false, 'catmullrom', 0.02)
    parts.add(material, new TubeGeometry(curve, points.length * 24, radius, 40, false))
  }
  parts.add(iron, new CylinderGeometry(0.34, 0.34, H, 64, 24, true), [-2.9, H / 2, -4.3], [0, 0, 0], p => [0, Math.max(0, 1 - p.y / 0.5), 0])
  for (const y of [0.06, 1.75, 3.35]) flange([-2.9, y, -4.3], 0.34, 'y')
  // The branch with its valve.
  const Y = 1.02, Z = -4.3
  parts.add(iron, new CylinderGeometry(0.17, 0.17, 2.9, 48, 1, true), [-1.45, Y, Z], [0, 0, Math.PI / 2])
  flange([-2.38, Y, Z], 0.17, 'x')
  flange([-1.5, Y, Z], 0.17, 'x')
  flange([-0.72, Y, Z], 0.17, 'x')
  parts.add(iron, new SphereGeometry(0.27, 48, 32), [-1.11, Y, Z])
  parts.add(iron, new CylinderGeometry(0.13, 0.17, 0.34, 40), [-1.11, Y + 0.3, Z])
  flange([-1.11, Y + 0.46, Z], 0.11, 'y')
  parts.add(polished, new CylinderGeometry(0.026, 0.026, 0.5, 24), [-1.11, Y + 0.74, Z])
  parts.add(iron, new TorusGeometry(0.25, 0.026, 20, 72), [-1.11, Y + 0.93, Z], [Math.PI / 2, 0, 0], edges(0.35))
  parts.add(brass, new CylinderGeometry(0.06, 0.07, 0.07, 32), [-1.11, Y + 0.93, Z])
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; parts.add(iron, new CylinderGeometry(0.013, 0.018, 0.22, 16), [-1.11 + Math.cos(a) * 0.14, Y + 0.93, Z + Math.sin(a) * 0.14], [0, -a, Math.PI / 2]) }
  // The pump: a cast body on a plinth, with a brass band and a dial.
  block(cast, [-0.62, 0, -4.75], [1.75, 0.32, -3.5], 0.03, edges(1, 0.3))
  const body: [number, number][] = [[0, -0.78], [0.12, -0.78], [0.13, -0.7], [0.3, -0.62], [0.43, -0.5], [0.47, -0.36], [0.47, 0.36], [0.43, 0.5], [0.3, 0.62], [0.13, 0.7], [0.12, 0.78], [0, 0.78]]
  parts.add(iron, new LatheGeometry(new CatmullRomCurve3(body.map(([x, y]) => new Vector3(x, y, 0)), false, 'catmullrom', 0.2).getPoints(80).map(p => new Vector2(Math.max(p.x, 0), p.y)), 96), [0.52, 0.94, -4.12], [0, 0, Math.PI / 2])
  for (const x of [0.12, 0.92]) flange([x, 0.94, -4.12], 0.42, 'x')
  parts.add(brass, new CylinderGeometry(0.485, 0.485, 0.09, 96, 1, true), [0.52, 0.94, -4.12], [0, 0, Math.PI / 2])
  for (const x of [0.14, 0.9]) { block(iron, [x - 0.06, 0.3, -4.5], [x + 0.06, 0.62, -3.74], 0.02); block(iron, [x - 0.14, 0.3, -4.6], [x + 0.14, 0.345, -3.64], 0.01) }
  pipe(0.12, [[0.52, 1.36, -4.12], [0.52, 1.9, -4.12], [0.52, 2.45, -4.12], [0.56, 2.62, -4.16], [0.62, 2.7, -4.3], [0.62, 2.72, -4.6], [0.62, 2.72, -5.05]])
  flange([0.52, 1.52, -4.12], 0.12, 'y')
  flange([0.62, 2.72, -4.94], 0.12, 'z')
  parts.add(brass, new CylinderGeometry(0.13, 0.13, 0.05, 48), [0.52, 1.02, -3.62], [Math.PI / 2, 0, 0], edges(1))
  parts.add(polished, new TorusGeometry(0.125, 0.014, 16, 64), [0.52, 1.02, -3.59])
  const face = materials.lit({ color: '#e9e4d6', roughness: 0.5, name: 'dial' })
  parts.add(face, new CylinderGeometry(0.116, 0.116, 0.004, 48), [0.52, 1.02, -3.592], [Math.PI / 2, 0, 0])
  const ink = materials.lit({ color: '#20211f', roughness: 0.6, name: 'ink' })
  for (let i = 0; i <= 10; i++) { const a = Math.PI * (1.25 - i * 0.15); parts.add(ink, new BoxGeometry(i % 5 ? 0.012 : 0.02, 0.0035, 0.001), [0.52 + Math.cos(a) * 0.095, 1.02 + Math.sin(a) * 0.095, -3.589], [0, 0, a]) }
  parts.add(ink, new BoxGeometry(0.1, 0.005, 0.002), [0.55, 1.045, -3.587], [0, 0, 0.7])
  parts.add(glass, new CylinderGeometry(0.118, 0.118, 0.004, 48), [0.52, 1.02, -3.578], [Math.PI / 2, 0, 0])

  // Thin pipes along the walls, a rail that hands have polished, and a lamp.
  for (const [i, x] of [4.86, 4.72, 4.6].entries()) pipe(0.028 + i * 0.006, [[x, 0.1, -4.86], [x, 1.5, -4.86], [x, 3, -4.86], [x, 3.9 - i * 0.1, -4.86], [x, 4 - i * 0.1, -4.76], [x, 4 - i * 0.1, -2], [x, 4 - i * 0.1, 3.9]], zinc)
  for (const y of [0.7, 1.9, 3.1]) block(dark, [4.54, y - 0.02, -4.92], [4.92, y + 0.02, -4.82], 0.004)
  for (const x of [-3.7, -2.45, -1.2, 0.05, 1.3]) {
    parts.add(dark, new CylinderGeometry(0.02, 0.02, 1.02, 24), [x, 0.51, -1.5], [0, 0, 0])
    parts.add(dark, new CylinderGeometry(0.045, 0.05, 0.02, 24), [x, 0.01, -1.5], [0, 0, 0], edges(1))
    parts.add(brass, new SphereGeometry(0.032, 24, 16), [x, 1.03, -1.5])
  }
  parts.add(polished, new CylinderGeometry(0.021, 0.021, 5.1, 32), [-1.2, 1.05, -1.5], [0, 0, Math.PI / 2])
  parts.add(dark, new CylinderGeometry(0.012, 0.012, 5.1, 20), [-1.2, 0.55, -1.5], [0, 0, Math.PI / 2])
  parts.add(iron, new CylinderGeometry(0.11, 0.13, 0.07, 32), [1.35, 3.2, -4.96], [Math.PI / 2, 0, 0], edges(1))
  parts.add(lamp, new SphereGeometry(0.075, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), [1.35, 3.2, -4.92], [Math.PI / 2, 0, 0])
  for (let i = 0; i < 4; i++) parts.add(dark, new TorusGeometry(0.095, 0.005, 10, 32, Math.PI), [1.35, 3.2, -4.92], [Math.PI / 2, 0, i * Math.PI / 4].map((v, k) => k === 0 ? 0 : k === 1 ? -Math.PI / 2 : v) as Point)

  // Outside: a yard, a sea wall and blocks that lose themselves in the haze.
  wall(cast, [-60, -0.45, -90], [60, -0.3, -5.35], () => [0, 0, 0.35])
  wall(stone, [-30, -0.3, -20], [30, 1.4, -19], p => [0, Math.max(0, 1 - p.y), 0])
  for (const [x, z, w, h] of [[-14, -42, 9, 8], [6, -55, 14, 6], [18, -46, 7, 12], [1, -76, 10, 17], [-30, -70, 16, 10]] as const) wall(board, [x, -0.3, z - 8], [x + w, h, z], () => [0, 0, 0])
  for (const z of [-9, -13]) { block(board, [4.6, -0.3, z - 0.3], [5.2, 3.4, z + 0.3], 0.03); block(cast, [1, 3.4, z - 0.35], [6, 3.75, z + 0.35], 0.02) }

  parts.into(engine)
  light.set(morning)
  light.spots([
    { at: [0.3, 1.9, -0.8], min: [-4, 0, -5], max: [5, H, 4] },
    { at: [2.6, 1.7, -12], min: [-30, -0.3, -19], max: [30, 30, -5.35] }
  ])
  const inside = (x: number, y: number, z: number, min: Point, max: Point) => x > min[0] && x < max[0] && y > min[1] && y < max[1] && z > min[2] && z < max[2]
  light.gather({
    min: [-4.2, -0.2, -6.4], max: [5.2, 4.8, 4.2], spacing: 0.78,
    free: (x, y, z) => inside(x, y, z, [-3.95, 0.05, -4.95], [4.95, H - 0.05, 3.95]) ? !inside(x, y, z, [2.3, 0, -1.65], [2.9, H, -1.05]) && Math.hypot(x + 2.9, z + 4.3) > 0.36 : z < -5.4 && y > 0
  })
  light.flash(new Vector3(1.35, 3.18, -4.72), { color: '#ffb066', power: 2.2, radius: 5, life: Infinity })
  const eye = (x: number, y: number, z: number, tx: number, ty: number, tz: number, fov = 1.45) =>
    ({ x, y, z, yaw: Math.atan2(x - tx, z - tz), pitch: Math.atan2(ty - y, Math.hypot(tx - x, tz - z)), roll: 0, fov, zoom: 1 })
  return {
    cameras: {
      room: eye(2.5, 1.62, 2.3, -1.1, 1.45, -4.3),
      pump: eye(0.9, 1.35, -2.2, 0.1, 1.05, -4.3, 1.2),
      windows: eye(1.6, 1.6, -3.4, -4, 1.7, 0.2, 1.5),
      door: eye(0.4, 1.62, 0.9, 3.1, 1.5, -5.2, 1.5),
      floor: eye(2.6, 1.5, 1.6, 0.4, 0, -1.2, 1.3),
      wide: eye(4.2, 1.62, 3.4, -2.2, 1.6, -4.2, 1.85)
    }
  }
}
