// The look of Counterweight: the baked shaft, the decks with their ropes, the counterweights, the great wheel that turns with them, the winch and the water.
import type { Material, Mesh, Object3D } from 'three/webgpu'
import type { Environment, LitMaterial, SurfaceLook } from '../../src/render/engine.ts'
import type { MapView, ViewKit } from '../../src/map/view.ts'
import place from './art/place.json' with { type: 'json' }
import { fadeJoints } from './joints.ts'
import { deck, great, head, ledge, weight, winch, wheel } from './plan.ts'
import { swing, unwound } from './sim.ts'
import { createWater } from './water.ts'

// Shader code is untyped, as in the effects of the core.
type N = any

const teams = ['ember', 'tide'] as const
/** Where the ropes begin over the floor of a deck and over a counterweight, and where the cord of a weight leaves its sheave. The recipe has the same numbers. */
const rope = { deck: 16.1, weight: 0.5, sheave: great.y - (great.y - ledge.from) * 9.6 / 17 }

/** What stands below the head, where the flood comes: everything that is not paint, light or glass. */
const stands = /^(limestone|granite|concrete|rock|iron|steel|timber|tile|plate)/

export async function scenery(kit: ViewKit): Promise<MapView> {
  const { THREE, engine, level } = kit, { materials, assets } = engine
  engine.light.set(place.environment as unknown as Environment)
  const looks = place.looks as Record<string, SurfaceLook & { surface?: string }>

  const meshes = (root: Object3D) => { const found: Mesh[] = []; root.traverse(o => { if (o instanceof THREE.Mesh) found.push(o as Mesh) }); return found }
  const nameOf = (mesh: Mesh) => (mesh.material as Material).name
  const parts = async () => {
    const { scene } = await assets.model(await kit.file('moving.glb'))
    await materials.dress(scene, looks)
    return scene
  }
  const [{ world, props }, moving, cast] = await Promise.all([engine.place(kit.file, looks), parts(), castPaint(kit)])
  /** The parts are built as Tide's. A copy for Ember is the same after half a turn. */
  const copy = (name: string, team: number, shadow = true) => {
    const found = moving.getObjectByName(name)
    if (!found) throw new Error(`Counterweight has no part "${name}"`)
    const object = found.clone()
    object.rotation.set(0, team ? 0 : Math.PI, 0)
    for (const mesh of meshes(object)) {
      if (nameOf(mesh) === 'wheel') mesh.material = cast
      mesh.castShadow = shadow && !/^enamel/.test(nameOf(mesh))
    }
    engine.scene.add(object)
    return object
  }

  const crews = teams.map((team, i) => {
    const side = i ? 1 : -1, floor = copy('deck', i), column = copy('weight', i), wire = copy('rope', i), cord = copy('cord', i), turner = copy('wheel', i)
    engine.contacts.follow(column)
    turner.position.set(side * 0.8, winch + wheel.height, 0)
    wire.position.set(side * deck.u, 0, 0)
    cord.position.set(side * weight.u, 0, side * -weight.s)
    return { floor, column, wire, cord, turner, deck: level.movers.findIndex(m => m.id === team + '/deck'), weight: level.movers.findIndex(m => m.id === team + '/weight') }
  })
  // Without the trestle on the side of the sun the shadow of the wheel lies clear on the long wall. It shows which way the decks go.
  copy('frame', 1, false); copy('frame', 0)
  // The undersides of the bridge and the upper ramps. The plates above them throw the shadow already.
  for (const team of [0, 1]) copy('under', team, false)
  const rim = copy('great', 1)
  rim.position.set(0, great.y, 0)

  const water = createWater(kit), wet = new Set<Material>()
  for (const root of [world, props, moving]) for (const mesh of meshes(root)) {
    const material = mesh.material as Material
    if (!stands.test(material.name) || wet.has(material)) continue
    wet.add(material)
    water.soak(material)
  }
  const named = (root: Object3D, name: string) => meshes(root).map(mesh => mesh.material as Material).find(material => material.name === name) as LitMaterial | undefined
  const stone = named(world, 'limestone'), glass = named(props, 'beacon')
  if (stone) fadeJoints(stone, kit)
  if (glass) frost(glass, kit)
  let turned = 0, speed = 0
  return {
    update(frame) {
      const { machine, state, tick, dt } = frame
      for (const { floor, column, wire, cord, turner, ...index } of crews) {
        const a = machine.poses[index.deck]!, b = machine.poses[index.weight]!
        floor.position.set(a.x, a.y, a.z)
        column.position.set(b.x, b.y, b.z)
        // Steel that runs over the wheel looks the same everywhere, so a rope may as well become longer.
        wire.position.y = a.y + rope.deck
        wire.scale.y = great.y - wire.position.y
        cord.position.y = b.y + rope.weight
        cord.scale.y = rope.sheave - cord.position.y
        turner.rotation.x = turned
      }
      speed *= Math.exp(-dt * 1.3)
      turned += speed * dt
      rim.rotation.z = -swing(state, tick) / great.radius - unwound(state, tick) / great.radius
      water.update(frame)
    },
    event(e) {
      if (e.type === 'map' && e.name === 'brake') speed = e.value ? 8 : -8
    },
    dispose() { water.dispose() },
  }
}

/**
 * The glass of the lamps, `beacon` in the recipe. From 5 m on it is as bright as the baked light says, so the bridge stays a landmark. The lanterns at its corners
 * hang at the height of the eyes. Close by they are frosted glass with a lamp behind it: a soft middle, a darker edge and pressed ribs.
 */
function frost(glass: LitMaterial, { TSL }: ViewKit): void {
  const { cameraPosition, cos, float, mix, normalWorldGeometry, positionWorld: at, vec3, vec4 } = TSL as unknown as Record<string, N>
  const way = at.sub(cameraPosition).toConst(), far = way.length().smoothstep(1.5, 5).toConst()
  const middle = normalWorldGeometry.dot(way.normalize()).abs().pow(2.5)
  // One rib every 2.5 cm. Only the lanterns hang this high.
  const ribs = at.y.greaterThan(head + 1.4).select(cos(at.y.mul(Math.PI * 80)).mul(0.18).add(1), float(1))
  glass.colorNode = vec4(vec3(...glass.color.toArray()).mul(mix(float(0.3), 1, far)), 1)
  glass.emissiveNode = vec3(...glass.emissive.toArray()).mul(mix(middle.mul(1.2).add(0.35).mul(ribs), glass.emissiveIntensity, far))
}

/** Signal yellow on cast iron, chipped where fists and boots meet it. The marks of the recipe say where, noise in its own metres how. Grey when nobody can turn the wheel. */
async function castPaint({ THREE, TSL, engine, still }: ViewKit): Promise<LitMaterial> {
  const { attribute, fwidth, mix, mx_noise_float: noise, positionLocal, vec3, vec4 } = TSL as unknown as Record<string, N>
  const material = await engine.materials.surface('iron_green', { map: 'uv', roughness: 0.8, relief: 1.1 })
  const paint = (hex: string, factor = 1) => vec3(...new THREE.Color(hex).multiplyScalar(factor).toArray())
  const marks = attribute('color', 'vec4').toConst(), at = positionLocal.toConst()
  const grey = (material.colorNode as N).rgb.dot(vec3(0.2126, 0.7152, 0.0722)).div(0.0499).toConst()
  const chips = noise(at.mul(9)).mul(0.3).add(noise(at.mul(37)).mul(0.3)).add(noise(at.mul(140)).mul(0.13)).toConst()
  const gone = marks.x.mul(1.25).add(chips).sub(0.5).toConst(), soft = fwidth(gone).add(0.012).toConst()
  const bare = gone.sub(0.055).smoothstep(soft.negate(), soft).toConst(), primer = gone.smoothstep(soft.negate(), soft).toConst()
  const coat = paint(still ? '#68737a' : '#ffd02e').mul(grey.clamp(0.86, 1.1)).mul(mix(vec3(1), vec3(0.62, 0.5, 0.34), marks.y.clamp(0, 1))).toConst()
  const iron = paint('#6d655f').mul(noise(at.mul(80)).mul(0.25).add(1))
  material.name = 'wheel'
  material.colorNode = vec4(mix(mix(coat, paint('#8a3f1d'), primer.mul(0.9)), iron, bare), 1)
  material.roughnessNode = mix((material.roughnessNode as N).mul(0.85), 0.42, bare)
  material.metalnessNode = bare.mul(0.75)
  material.cornerNode = marks.w
  if (!still) material.emissiveNode = coat.mul(primer.oneMinus()).mul(0.07)
  return material
}
