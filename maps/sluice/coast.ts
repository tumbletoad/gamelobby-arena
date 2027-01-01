// The other side of the bay: three ranges behind each other, each paler and bluer than the one before, and a small house on a rock that tells how far they are.
// All of it takes only light of the sky and the sun, so it needs no place in the bake.
import type { BufferGeometry, Mesh } from 'three/webgpu'
import type { ViewKit } from '../../src/map/view.ts'
import { sea } from './plan.ts'

// Shader code is untyped, as in the effects of the core.
type N = any

/** A summit: direction in degrees, height in metres, and how far its slopes run down to the smaller and the larger direction. */
type Summit = [at: number, height: number, before: number, behind: number]
/** Directions count from the way to the own base towards the sea quay, in the half of Tide. The coast ends in long slopes, so the horizon behind both bases stays open. */
interface Range { far: number; deep: number; haze: number; from: number; to: number; rough: number; summits: Summit[] }
const ranges: Range[] = [
  { far: 470, deep: 130, haze: 0.24, from: 30, to: 152, rough: 1, summits: [[66, 21, 34, 11], [92, 15, 14, 26], [131, 27, 32, 20]] },
  { far: 820, deep: 260, haze: 0.58, from: 20, to: 156, rough: 0.8, summits: [[57, 50, 34, 24], [83, 74, 24, 34], [116, 58, 26, 22], [138, 66, 22, 17]] },
  { far: 1330, deep: 420, haze: 0.8, from: 16, to: 160, rough: 0.6, summits: [[48, 74, 30, 20], [74, 128, 34, 24], [101, 104, 22, 30], [127, 122, 24, 30]] },
]
const STEP = 0.5, ROWS = [0, 0.14, 0.34, 0.56, 0.78, 1]
/** The rock with the house: direction, distance and turn. */
const rock = { at: 69, far: 268, turn: 0.35 }

/** What far things fade into: the sky a little above the horizon, a touch bluer. Close to the water it is the pale horizon itself. */
export function distance({ TSL, engine }: Pick<ViewKit, 'TSL' | 'engine'>) {
  const { cameraPosition, float, mix, positionWorld, vec3 } = TSL as unknown as Record<string, N>
  const reflections = engine.light.reflections as unknown as N
  const way = positionWorld.sub(cameraPosition).toConst(), flat = vec3(way.x, 0, way.z).normalize().toConst()
  const sky = (up: number) => reflections.sky(flat.add(vec3(0, up, 0)).normalize(), float(3))
  /** 0 is far haze, 1 the mist on the water. */
  return (low: N) => mix(sky(0.34).mul(vec3(0.9, 0.98, 1.06)), sky(0.05).mul(vec3(0.94, 0.98, 1.01)), low)
}

export function createCoast(kit: Pick<ViewKit, 'THREE' | 'TSL' | 'engine'>) {
  const { THREE, TSL, engine } = kit
  const { attribute, float, mix, mx_noise_float: noise, normalWorld, positionLocal, positionWorld, vec3, vec4 } = TSL as unknown as Record<string, N>
  const far = distance(kit)
  // The probes end at the walls of the works, so out here the light in the shade is that of the sky alone.
  const shade = (engine.light.reflections as unknown as N).sky(normalWorld, float(5))

  const land = engine.materials.lit({ name: 'coast', roughness: 1 }) as N
  {
    const haze = attribute('haze', 'float'), p = positionLocal.toConst(), height = positionWorld.y.sub(sea).toConst()
    // Heath on the flat, bare rock where it is steep. Broad patches only: at this distance nothing smaller has a shape.
    const patches = noise(p.mul(0.011)).mul(0.5).add(noise(p.mul(vec3(0.045, 0.09, 0.045))).mul(0.25)).toConst()
    const bare = normalWorld.y.add(patches.mul(0.16)).smoothstep(0.93, 0.8).toConst()
    const ground = mix(mix(vec3(0.115, 0.13, 0.075), vec3(0.19, 0.17, 0.105), patches.add(0.5).clamp(0, 1)), vec3(0.27, 0.255, 0.23), bare)
    // Near hills stand on a thin band of mist, far ones in a deep one.
    const mist = height.div(haze.mul(-11).sub(1.5)).exp().toConst(), lost = haze.max(mist.mul(0.92)).clamp(0, 1).toConst()
    land.colorNode = vec4(ground.mul(lost.oneMinus()), 1)
    land.emissiveNode = far(mist).mul(lost)
    land.baked = shade
  }
  const house = engine.materials.lit({ name: 'far house', roughness: 0.9 }) as N
  {
    const paint = attribute('paint', 'vec4'), lost = 0.2
    house.colorNode = vec4(paint.xyz.mul(1 - lost), 1)
    house.emissiveNode = far(positionWorld.y.sub(sea).div(-1.6).exp()).mul(lost).add(vec3(1, 0.72, 0.4).mul(paint.w).mul(2.2))
    house.baked = shade
  }

  const pair = (name: string, geometry: BufferGeometry, material: N) => {
    const mesh = new THREE.InstancedMesh(geometry, material, 2)
    mesh.setMatrixAt(0, new THREE.Matrix4())
    mesh.setMatrixAt(1, new THREE.Matrix4().makeRotationY(Math.PI))
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = false
    mesh.computeBoundingSphere()
    engine.scene.add(mesh)
    return mesh as unknown as Mesh
  }
  const parts = [pair('Coast', mountains(THREE), land), pair('Far house', station(THREE), house), pair('Surf', surf(THREE), foam(kit))]
  parts[2]!.renderOrder = 1
  return { dispose() { for (const part of parts) { part.geometry.dispose(); (part.material as N).dispose() } } }
}

/** Mixes light over what lies behind it, by its own cover. */
export const veiled = (THREE: ViewKit['THREE']) => ({
  transparent: true, depthWrite: false, fog: false, lights: false, blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
})
/** What white water sends back out here, under the open sky. */
export function whiteWater({ TSL, engine }: Pick<ViewKit, 'TSL' | 'engine'>) {
  const { float, vec3 } = TSL as unknown as Record<string, N>, light = engine.light as unknown as N
  return light.reflections.sky(vec3(0, 1, 0), float(5)).mul(0.85).add(vec3(light.color).mul(vec3(light.direction).y.max(0)).div(Math.PI).mul(0.62))
}

/** Foam that the swell leaves around everything that stands in the sea. */
function foam(kit: Pick<ViewKit, 'THREE' | 'TSL' | 'engine'>) {
  const { attribute, Fn, mix, mx_noise_float: noise, positionWorld, sin, time, vec3, vec4 } = kit.TSL as unknown as Record<string, N>
  const material = new kit.THREE.NodeMaterial() as N, far = distance(kit), light = kit.engine.light as unknown as N
  Object.assign(material, veiled(kit.THREE), { side: kit.THREE.DoubleSide })
  material.fragmentNode = Fn(() => {
    const out = attribute('reach', 'float').toConst(), at = positionWorld.xz.toConst()
    const swell = sin(time.mul(0.75).add(noise(vec3(at.mul(0.06), 1)).mul(5))).mul(0.5).add(0.5).toConst()
    const lace = noise(vec3(at.mul(0.55), time.mul(0.13))).mul(0.6).add(noise(vec3(at.mul(1.7), time.mul(0.2))).mul(0.45)).add(0.5)
    const reach = swell.mul(0.5).add(0.4).toConst()
    const cover = lace.add(out.div(reach).oneMinus().mul(0.5)).smoothstep(0.5, 0.95).mul(out.smoothstep(1, 0.45)).mul(0.8).toConst()
    const lost = positionWorld.sub(kit.TSL.cameraPosition as N).length().smoothstep(170, 1100).mul(0.62)
    const seen = light.air.apply(whiteWater(kit).mul(cover), positionWorld, cover)
    return vec4(mix(seen, far(kit.TSL.float(0.85)).mul(cover), lost), cover)
  })()
  return material
}

/** Flat frames on the water around the piers, the mole and the towers of the Storm Gate. The recipe has the same places. */
function surf(THREE: ViewKit['THREE']): BufferGeometry {
  // Middle, half length, half width and turn in degrees, with x and z of Tide's half.
  const feet: number[][] = [...Array.from({ length: 16 }, (_, i) => [0, 34 + 22 * i, 5.15, 2.05, 0]), [96, -22, 5.4, 4.9, 0], [96, 22, 5.4, 4.9, 0]]
  const lean = 11 * Math.PI / 180
  feet.push([165 * Math.cos(lean) - 78 * Math.sin(lean), 165 * Math.sin(lean) + 78 * Math.cos(lean), 85, 4.45, 11])
  const place: number[] = [], out: number[] = [], index: number[] = []
  for (const [x, z, long, wide, turn] of feet as [number, number, number, number, number][]) {
    const c = Math.cos(turn * Math.PI / 180), s = Math.sin(turn * Math.PI / 180), first = place.length / 3, width = 2.6
    // Around the corners the frame is round: eight steps for each quarter.
    const ring: [number, number, number, number][] = [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([i, j], q) => Array.from({ length: 5 }, (_, k): [number, number, number, number] => {
      const a = (q + k / 4) * Math.PI / 2
      return [i! * long, j! * wide, Math.cos(a), Math.sin(a)]
    }))
    for (const [px, pz, ax, az] of ring) for (const w of [0, 1]) {
      const u = px + ax * width * w, v = pz + az * width * w
      place.push(x + u * c - v * s, sea + 0.06, z + u * s + v * c)
      out.push(w)
    }
    const n = ring.length
    for (let k = 0; k < n; k++) { const a = first + k * 2, b = first + (k + 1) % n * 2; index.push(a, b, a + 1, a + 1, b, b + 1) }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(place), 3))
  geometry.setAttribute('reach', new THREE.BufferAttribute(new Float32Array(out), 1))
  geometry.setIndex(index)
  return geometry
}

/** Smooth noise on a line and on a plane, about -1 to 1, the same in every game. */
const grain = (x: number, y: number) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1 }
function rolling(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), u = ease(x - i), v = ease(y - j)
  const low = grain(i, j) * (1 - u) + grain(i + 1, j) * u, high = grain(i, j + 1) * (1 - u) + grain(i + 1, j + 1) * u
  return low * (1 - v) + high * v
}
const layered = (x: number, y: number, octaves = 4) => { let sum = 0, part = 0.55; for (let k = 0; k < octaves; k++) { sum += rolling(x, y) * part; x = x * 2.03 + 17; y = y * 2.03 + 5; part *= 0.5 } return sum }

export function mountains(THREE: ViewKit['THREE']): BufferGeometry {
  const place: number[] = [], haze: number[] = [], index: number[] = []
  ranges.forEach((range, seed) => {
    const count = Math.round((range.to - range.from) / STEP), first = place.length / 3, w = ROWS.length
    for (let i = 0; i <= count; i++) {
      const at = range.from + (range.to - range.from) * i / count, ends = Math.min(1, i / count * 7, (1 - i / count) * 7)
      // Summits with long hollow slopes flow into each other.
      let crest = 0
      for (const [top, height, before, behind] of range.summits) {
        const t = Math.min(1, Math.hypot((at - top) / (at < top ? before : behind), 0.05))
        crest += (height * (1 - t) ** 1.5) ** 3
      }
      crest = Math.cbrt(crest)
      crest *= 1 + range.rough * (0.3 * layered(at * 0.17, seed * 9 + 3) + 0.05 * layered(at * 0.75, seed * 7 + 1, 2))
      crest = Math.max(0, crest) * ends * ends * (3 - 2 * ends)
      const back = range.far + range.deep * (0.8 + 0.5 * layered(at * 0.07, seed + 40)), shore = range.far + range.deep * 0.35 * layered(at * 0.11, seed + 80)
      for (const t of ROWS) {
        // Spurs run down from the crest and fade towards the shore.
        const spur = layered(at * 0.34 + t * 0.5, seed * 5 + t * 1.6) * crest * 0.55 * Math.sin(Math.PI * Math.min(1, t * 1.05)) * t
        const r = shore + (back - shore) * t, a = at * Math.PI / 180
        place.push(Math.cos(a) * r, sea - 3 + (3 + crest) * t ** 1.25 + spur, Math.sin(a) * r)
        haze.push(range.haze)
      }
      if (i < count) for (let k = 0; k < w - 1; k++) { const a = first + i * w + k, b = a + w; index.push(a, b, a + 1, b, b + 1, a + 1) }
    }
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(place), 3))
  geometry.setAttribute('haze', new THREE.BufferAttribute(new Float32Array(haze), 1))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

/** A keeper's house on a rock: a door as high as a man, two lit windows, a landing stage and a signal mast. */
function station(THREE: ViewKit['THREE']): BufferGeometry {
  const place: number[] = [], paint: number[] = [], stone = [0.2, 0.19, 0.17, 0], lime = [0.62, 0.6, 0.55, 0], slate = [0.09, 0.1, 0.11, 0], wood = [0.13, 0.1, 0.07, 0], red = [0.42, 0.07, 0.035, 0], light = [0.5, 0.4, 0.25, 1]
  const face = (color: number[], ...points: number[][]) => { for (let i = 1; i + 1 < points.length; i++) for (const p of [points[0]!, points[i]!, points[i + 1]!]) { place.push(...p); paint.push(...color) } }
  const box = (color: number[], [x0, y0, z0]: number[], [x1, y1, z1]: number[]) => {
    face(color, [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0])
    face(color, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])
    face(color, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0])
    face(color, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1])
    face(color, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0])
  }
  // The rock, flat on top, in two steps.
  const rings = [[21, 11, -3], [18, 9, 0.6], [13.5, 6.6, 2.3], [12.5, 5.6, 2.7]], sides = 18
  const ring = (k: number, i: number) => { const [a, b, y] = rings[k]!, t = i % sides / sides * 2 * Math.PI, q = 1 + 0.16 * rolling(i % sides * 0.9, k * 0.6 + 2); return [Math.cos(t) * a! * q, y! + (k && k < 3 ? 0.5 * rolling(i % sides * 1.3, k + 9) : 0), Math.sin(t) * b! * q] }
  for (let i = 0; i < sides; i++) {
    for (let k = 0; k + 1 < rings.length; k++) face(stone, ring(k, i + 1), ring(k, i), ring(k + 1, i), ring(k + 1, i + 1))
    face(stone, [0, 2.7, 0], ring(3, i + 1), ring(3, i))
  }
  // House: 7 by 4.6 metres, eaves at 2.8, ridge at 5.
  const y = 2.6, [w, d, eaves, top] = [3.5, 2.3, y + 2.9, y + 5.1]
  box(lime, [-w, y, -d], [w, eaves, d])
  for (const s of [-1, 1]) {
    const gable = [[s * w, eaves, s * d], [s * w, eaves, -s * d], [s * w, top, 0]]
    face(lime, ...gable)
    const [a, b, c, e] = [[-w - 0.3, eaves - 0.2, s * (d + 0.3)], [w + 0.3, eaves - 0.2, s * (d + 0.3)], [w + 0.3, top, 0], [-w - 0.3, top, 0]]
    if (s > 0) face(slate, a, b, c, e); else face(slate, b, a, e, c)
    box(wood, [-0.5, y, s > 0 ? d : -d - 0.05], [0.5, y + 2.05, s > 0 ? d + 0.05 : -d])
    for (const x of [-2.1, 2.1]) box(light, [x - 0.45, y + 1, s > 0 ? d : -d - 0.05], [x + 0.45, y + 2.1, s > 0 ? d + 0.05 : -d])
  }
  box(red, [1.9, eaves, -0.4], [2.7, top + 0.9, 0.4])
  // Signal mast with a yard and a ball, and the landing stage.
  box(lime, [-8.1, y, -0.14], [-7.82, y + 13, 0.14])
  box(lime, [-9.9, y + 9.6, -0.08], [-6, y + 9.76, 0.08])
  box(red, [-9.9, y + 8.2, -0.5], [-8.9, y + 9.2, 0.5])
  box(wood, [11, 1.5, -0.9], [27, 1.75, 0.9])
  for (let x = 14; x <= 26.8; x += 3.2) for (const z of [-0.8, 0.8]) box(wood, [x - 0.13, -3, z - 0.13], [x + 0.13, 2.7, z + 0.13])
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(place), 3))
  geometry.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(paint), 4))
  geometry.computeVertexNormals()
  const a = rock.at * Math.PI / 180
  return geometry.rotateY(rock.turn).translate(Math.cos(a) * rock.far, sea, Math.sin(a) * rock.far)
}
