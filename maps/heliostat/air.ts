// What shows moving air: the fans of the Bellows and of the breath, threads of hot dust that rise in every vent, and strips of cloth that stream in it.
// A vent carries whoever enters it, so one has to see it before one trusts it.
import type { ViewFrame, ViewKit } from '../../src/map/view.ts'
import place from './art/place.json' with { type: 'json' }
import { top, upper, vents } from './plan.ts'

// Shader code is untyped, as in the effects of the core.
type N = any

/** Threads per square metre of a vent and metre of its height. */
const THICK = 0.55
/** Where strips of cloth are tied, and how long they are: around the mouth of the breath, at the broken ends of the catwalk, under the Crown and at the roof of the Bellows. */
const [mx, my, mz] = place.breath as [number, number, number]
const cloths: [number, number, number, number][] = [
  ...Array.from({ length: 12 }, (_, i): [number, number, number, number] => [mx + Math.cos(i * Math.PI / 6) * 2.45, my + 0.05, mz + Math.sin(i * Math.PI / 6) * 2.45, 1.7 + (i * 7 % 5) * 0.25]),
  ...[26.0, 26.9, 27.8].flatMap((x, i): [number, number, number, number][] => [[x, -0.1, -12.68, 1.05 + i % 2 * 0.25], [x, -0.1, -7.02, 1.2 - i % 2 * 0.2]]),
  [9.6, top - 0.55, 14.96, 1.1], [10.5, top - 0.55, 14.96, 1.35], [11.4, top - 0.55, 14.96, 1.0],
  [17.2, upper - 0.1, -10.06, 1.0], [18.6, upper - 0.1, -10.06, 1.25],
]

export function createAir({ THREE, TSL, engine }: ViewKit) {
  const { attribute, cameraPosition, float, Fn, fract, instanceIndex, mix, positionGeometry, positionLocal, sin, uniform, uv, varying, vec3, vec4 } = TSL as unknown as Record<string, N>
  const time: N = uniform(0), warm = uniform(new THREE.Color('#ffe9cc')) as N

  // Threads. Each is a narrow strip that faces the eye and travels up through its vent again and again.
  const spots: number[] = [], ways: number[] = []
  let seed = 11
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (const { x, z, radius, low, high, speed } of Object.values(vents)) {
    const from = Math.max(low, my), count = Math.round(radius * radius * Math.PI * (high - from) * THICK)
    for (let i = 0; i < count; i++) {
      const a = random() * Math.PI * 2, r = Math.sqrt(0.15 + random() * 0.85) * radius
      spots.push(x + Math.cos(a) * r, z + Math.sin(a) * r, from, high + 1.2)
      ways.push(random(), speed * (0.55 + random() * 0.35), 0.35 + random() * 0.9, 0.009 + random() * 0.012)
    }
  }
  const strip = new THREE.PlaneGeometry(1, 1)
  strip.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(spots), 4))
  strip.setAttribute('way', new THREE.InstancedBufferAttribute(new Float32Array(ways), 4))
  const haze = new THREE.NodeMaterial() as N
  Object.assign(haze, {
    name: 'Vent threads', transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, lights: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquationAlpha: THREE.MaxEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
  })
  const spot = attribute('spot', 'vec4'), way = attribute('way', 'vec4'), tall = spot.w.sub(spot.z), rise = fract(way.x.add(time.mul(way.y).div(tall)))
  haze.positionNode = Fn(() => {
    const y = spot.z.add(rise.mul(tall)).toConst(), turn = y.mul(0.9).add(way.x.mul(40)).toConst()
    const middle = vec3(spot.x.add(sin(turn).mul(0.09)), y, spot.y.add(sin(turn.add(1.7)).mul(0.09))).toConst()
    const eye = cameraPosition.sub(middle).toConst(), far = eye.length().toConst(), right = vec3(eye.z, 0, eye.x.negate()).normalize()
    // A thread is never thinner than a pixel or so, it only becomes fainter.
    return middle.add(right.mul(uv().x.sub(0.5).mul(way.w.max(far.mul(0.0011))))).add(vec3(0, uv().y.sub(0.5).mul(way.z), 0))
  })()
  // Close to the eye a thread would be a broad ribbon, so there it is gone.
  const away = cameraPosition.sub(vec3(spot.x, spot.z.add(rise.mul(tall)), spot.y)).length()
  const shown = varying(rise.smoothstep(0, 0.12).mul(rise.smoothstep(1, 0.7)).mul(away.smoothstep(1.5, 5)))
  haze.fragmentNode = Fn(() => {
    const along = uv().y.mul(Math.PI).sin().toConst(), across = uv().x.mul(Math.PI).sin(), much = along.mul(along).mul(across).mul(shown).toConst()
    // The alpha tells the smoothing over time to forget quickly, or each thread leaves a row of dots.
    return vec4(warm.mul(much.mul(0.46)), much)
  })()
  const threads = new THREE.InstancedMesh(strip, haze, spots.length / 4)
  for (let i = 0, one = new THREE.Matrix4(); i < threads.count; i++) threads.setMatrixAt(i, one)

  // Cloth: pennants of worn linen, tied at the broad end. The wind pulls them straight, and their free half flutters and turns.
  const ribbon = new THREE.PlaneGeometry(0.17, 1, 2, 14).translate(0, 0.5, 0)
  const linen = engine.materials.lit({ name: 'linen', color: '#ffffff', roughness: 0.95 }) as N
  linen.side = THREE.DoubleSide
  linen.positionNode = Fn(() => {
    const h = uv().y.toConst(), phase = float(instanceIndex).mul(2.39).toConst(), beat = time.mul(9).add(phase).sub(h.mul(4.2)).toConst()
    // The place of a strip is already in `positionLocal`, so its form is added as a step away from the flat ribbon.
    const twist = phase.add(sin(beat.mul(0.61)).mul(h).mul(1.3)).toConst(), x = positionGeometry.x.toConst(), thin = x.mul(h.mul(-0.88).add(1)).toConst()
    const form = vec3(thin.mul(twist.cos()).sub(x), 0, thin.mul(twist.sin()))
    return positionLocal.add(form).add(vec3(sin(beat).mul(0.075), sin(beat.mul(1.7)).mul(-0.02), sin(beat.mul(0.83).add(1)).mul(0.1)).mul(h.mul(h)))
  })()
  // Bleached at the free end, grey with grease where it is tied, with a dark hem.
  linen.colorNode = Fn(() => {
    const h = uv().y, hem = uv().x.sub(0.5).abs().smoothstep(0.36, 0.44)
    return vec4(mix(vec3(0.17, 0.14, 0.1), vec3(0.62, 0.55, 0.43), h.smoothstep(0, 0.35)).mul(hem.mul(-0.45).add(1)), 1)
  })()
  const strips = new THREE.InstancedMesh(ribbon, linen, cloths.length), matrix = new THREE.Matrix4()
  cloths.forEach(([x, y, z, long], i) => strips.setMatrixAt(i, matrix.makeScale(1, long, 1).setPosition(x, y, z)))

  threads.name = 'Vent threads'
  strips.name = 'Vent cloth'
  for (const mesh of [threads, strips]) { mesh.frustumCulled = false; mesh.castShadow = false }
  engine.scene.add(threads, strips)
  return {
    update({ time: seconds }: ViewFrame) { time.value = seconds % 600 },
    dispose() { threads.removeFromParent(); strips.removeFromParent(); strip.dispose(); ribbon.dispose(); haze.dispose(); linen.dispose() },
  }
}
