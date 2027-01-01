// The look of the Range: the baked yard, the wheel and the shaft that it drives, and the great gear on the hammer behind the wall.
import type { Material, Mesh, Object3D } from 'three/webgpu'
import type { Environment, LitMaterial, SurfaceLook } from '../../src/render/engine.ts'
import type { ViewKit } from '../../src/map/view.ts'
import place from './art/place.json' with { type: 'json' }
import { hammer, shaft, wheel } from './plan.ts'

// Shader code is untyped, as in the effects of the core.
type N = any

export async function createScenery(kit: ViewKit) {
  const { THREE, engine } = kit, { materials, assets } = engine
  engine.light.set(place.environment as unknown as Environment)
  const looks = place.looks as Record<string, SurfaceLook & { surface?: string }>
  const parts = async () => {
    const { scene } = await assets.model(await kit.file('moving.glb'))
    await materials.dress(scene, looks)
    return scene
  }
  const [, moving, cast] = await Promise.all([engine.place(kit.file, looks), parts(), castPaint(kit)])
  const part = (name: string, x: number, y: number, z: number): Object3D => {
    const object = moving.getObjectByName(name)
    if (!object) throw new Error(`The Range has no part "${name}"`)
    object.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh)) return
      if (((mesh as Mesh).material as Material).name === 'wheel') (mesh as Mesh).material = cast
      mesh.castShadow = mesh.receiveShadow = true
    })
    object.position.set(x, y, z)
    engine.scene.add(object)
    return object
  }
  const turner = part('wheel', ...wheel.at), rod = part('shaft', shaft.x, shaft.y, 0), crown = part('crown', ...hammer.axle)
  return {
    /** Everything hangs on one shaft. What is larger turns more slowly. */
    turn(angle: number) {
      turner.rotation.z -= angle
      rod.rotation.z -= angle
      crown.rotation.z -= angle / 8
    },
  }
}

/** Signal yellow on cast iron, chipped where fists and boots meet it. The marks of the recipe say where, noise in its own metres how. */
async function castPaint({ THREE, TSL, engine }: ViewKit): Promise<LitMaterial> {
  const { attribute, fwidth, mix, mx_noise_float: noise, positionLocal, vec3, vec4 } = TSL as unknown as Record<string, N>
  const material = await engine.materials.surface('iron_green', { map: 'uv', roughness: 0.8, relief: 1.1 })
  const paint = (hex: string) => vec3(...new THREE.Color(hex).toArray())
  const marks = attribute('color', 'vec4').toConst(), at = positionLocal.toConst()
  const grey = (material.colorNode as N).rgb.dot(vec3(0.2126, 0.7152, 0.0722)).div(0.0499).toConst()
  const chips = noise(at.mul(9)).mul(0.3).add(noise(at.mul(37)).mul(0.3)).add(noise(at.mul(140)).mul(0.13)).toConst()
  const gone = marks.x.mul(1.25).add(chips).sub(0.5).toConst(), soft = fwidth(gone).add(0.012).toConst()
  const bare = gone.sub(0.055).smoothstep(soft.negate(), soft).toConst(), primer = gone.smoothstep(soft.negate(), soft).toConst()
  const coat = paint('#ffd02e').mul(grey.clamp(0.86, 1.1)).mul(mix(vec3(1), vec3(0.62, 0.5, 0.34), marks.y.clamp(0, 1))).toConst()
  material.name = 'wheel'
  material.colorNode = vec4(mix(mix(coat, paint('#8a3f1d'), primer.mul(0.9)), paint('#6d655f').mul(noise(at.mul(80)).mul(0.25).add(1)), bare), 1)
  material.roughnessNode = mix((material.roughnessNode as N).mul(0.85), 0.42, bare)
  material.metalnessNode = bare.mul(0.75)
  material.cornerNode = marks.w
  material.emissiveNode = coat.mul(primer.oneMinus()).mul(0.07)
  return material
}
