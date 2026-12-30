// The runner as something three.js can draw: levels of detail, skins, materials and the tool in the hand.
import { Bone, DetachedBindMode, Group, Matrix4, type Mesh, Quaternion, Skeleton, SkinnedMesh, Sphere, Vector3, type BufferGeometry, type Material, type Object3D } from 'three/webgpu'
import { float, normalView, uv, vec3 } from 'three/tsl'
import type { Assets, Model } from '../assets.ts'
import type { Materials } from '../material/index.ts'
import { LitMaterial } from '../material/lit.ts'
import { carried, runnerState, type RunnerState } from '../material/runner.ts'
import { Bones, smooth, type RigSource } from './pose.ts'
import { Anatomy, RunnerRig, type RunnerInput } from './rig.ts'

const LEVELS = 3
/** Metres at which the next level takes over, for a view of 60 degrees. */
const SWITCH = [9, 26]
/** Strength of the coloured light on the outline, close by and far away. Close by more of it would turn bevels into neon. Far away it keeps helmet and boots apart from a dark wall. */
const EDGE = 0.04, EDGE_FAR = 0.16
/** The soft light grows with the distance, because haze and small size eat the differences between the parts. */
const LIFT_FAR = 1.5

/** Bones, clips and sockets of a loaded model. */
export function sourceOf({ scene, animations }: Model): RigSource {
  let skeleton: Skeleton | null = null
  scene.traverse(o => { if (!skeleton && (o as SkinnedMesh).isSkinnedMesh) skeleton = (o as SkinnedMesh).skeleton })
  if (!skeleton) throw new Error('The model has no skeleton')
  const bones = (skeleton as Skeleton).bones, sockets: RigSource['sockets'] = []
  for (const bone of bones) for (const child of bone.children) if (!(child as Bone).isBone) sockets.push({ name: child.name, bone: bone.name, position: child.position.toArray(), rotation: child.quaternion.toArray() })
  return {
    bones: bones.map(b => ({ name: b.name, parent: bones.indexOf(b.parent as Bone), position: b.position.toArray(), rotation: b.quaternion.toArray() })),
    clips: animations.map(clip => ({
      name: clip.name, times: clip.tracks.reduce<ArrayLike<number>>((a, t) => t.times.length > a.length ? t.times : a, [0]),
      tracks: clip.tracks.map(t => { const dot = t.name.lastIndexOf('.'); return { bone: t.name.slice(0, dot), kind: t.name.slice(dot + 1) === 'quaternion' ? 'turn' as const : 'move' as const, values: t.values } }),
    })),
    sockets,
  }
}

/** A skeleton whose matrices are written by a rig. The renderer copies them once per frame, after it has kept the old ones for motion blur. */
export class RigSkeleton extends Skeleton {
  readonly next: Float32Array
  constructor(count: number) {
    const bone = new Bone(), still = new Matrix4()
    super(Array.from({ length: count }, () => bone), Array.from({ length: count }, () => still))
    this.next = new Float32Array(count * 16)
    for (let i = 0; i < count; i++) still.toArray(this.next, i * 16)
    this.boneMatrices!.set(this.next)
  }
  override update() {
    this.boneMatrices!.set(this.next)
    if (this.boneTexture) this.boneTexture.needsUpdate = true
  }
}

/** A mesh in the space of its root, whose size never has to be measured from the bones. */
export function dressed(geometry: BufferGeometry, material: Material, skeleton: Skeleton, reach: Sphere): SkinnedMesh {
  const mesh = new SkinnedMesh(geometry, material)
  mesh.bindMode = DetachedBindMode
  mesh.bind(skeleton, new Matrix4())
  mesh.boundingSphere = reach
  mesh.computeBoundingSphere = () => {}
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** Loads the runner once. `create` makes as many as needed from it. */
export class Runners {
  readonly anatomy: Anatomy
  readonly material: { body: Material; arms: Material; optic: Material }
  private readonly geometry = new Map<string, BufferGeometry>()

  private constructor(model: Model, material: Runners['material']) {
    this.anatomy = new Anatomy(new Bones(sourceOf(model)))
    this.material = material
    model.scene.traverse(o => { if ((o as SkinnedMesh).isSkinnedMesh) this.geometry.set(o.name, (o as SkinnedMesh).geometry) })
  }

  /** `load` reads a file of the core package. */
  static async load(assets: Assets, materials: Materials, load: (path: string) => Promise<ArrayBuffer>): Promise<Runners> {
    const sheet = async (name: string) => {
      const [map, normalMap, orm, mask] = await Promise.all([assets.shared(`runner/${name}_base.ktx2`, 'color'), ...['normal', 'orm', 'mask'].map(k => assets.shared(`runner/${name}_${k}.ktx2`, 'data'))])
      return materials.runner({ map, normalMap, orm, mask })
    }
    const [model, body, arms] = await Promise.all([load('runner/runner.glb').then(file => assets.model(file)), sheet('body'), sheet('arms')])
    return new Runners(model, { body, arms, optic: optic(materials) })
  }

  /** `seed` keeps runners who stand still from breathing in step. */
  create(color: RunnerState['color'], seed = 0): RunnerBody { return new RunnerBody(this, color, seed) }

  has(name: string): boolean { return this.geometry.has(name) }
  part(name: string): BufferGeometry {
    const g = this.geometry.get(name)
    if (!g) throw new Error('The runner has no part ' + name)
    return g
  }
}

/**
 * The sight: one strip of dark glass across the face, with one thin glint of cold light deep inside that slides along as the eye moves. No runner's colour touches it.
 */
function optic(materials: Materials): Material {
  const material = materials.lit({ color: '#08090b', roughness: 0.34, metalness: 1, name: 'optic' })
  // A dark mirror coat takes the sky from the glass, except at a flat angle. The brow hangs over it and takes most of the rest.
  material.cornerNode = float(0.14) as any
  // Coordinates run from ear to ear and from the lower to the upper edge.
  const across = uv().x.sub(0.5).mul(2), high = uv().y.oneMinus()
  const line = high.sub(0.57).div(0.042).pow2().negate().exp(), ends = across.abs().smoothstep(0.50, 0.86).oneMinus()
  const glint = across.add(normalView.x.mul(0.7)).add(0.26).div(0.17).pow2().negate().exp()
  material.emissiveNode = vec3(0.50, 0.80, 0.86).mul(line.mul(ends).mul(glint.mul(0.40).add(0.012)).add(high.sub(0.5).div(0.30).pow2().negate().exp().mul(ends).mul(0.012))) as any
  return material
}

const place = new Float64Array(3), turn = new Float64Array(4)

export class RunnerBody {
  /** Stands at the soles and has the yaw of the runner. */
  readonly root = new Group()
  readonly rig: RunnerRig
  /** Colour, shield and hits for the material. */
  readonly state: RunnerState
  /** Frame of the tool in the right hand. */
  readonly hand = new Group()
  private readonly skeleton: RigSkeleton
  private readonly levels: SkinnedMesh[][] = []
  private tools: (Object3D | null)[] = []
  private fade = 1

  constructor(kit: Runners, color: RunnerState['color'], seed: number) {
    const { anatomy, material } = kit
    this.rig = new RunnerRig(anatomy, seed)
    this.skeleton = new RigSkeleton(anatomy.bones.count)
    this.state = runnerState(color)
    this.state.edge = EDGE
    this.root.userData.runner = this.state
    const reach = new Sphere(new Vector3(0, 0.9, 0), 1.7)
    for (let i = 0; i < LEVELS; i++) {
      this.levels.push((['body', 'arms', 'optic'] as const).filter(name => kit.has(`${name}_${i}`)).map(name => {
        const mesh = dressed(kit.part(`${name}_${i}`), material[name], this.skeleton, reach)
        mesh.visible = i === 0
        this.root.add(mesh)
        return mesh
      }))
    }
    this.root.add(this.hand)
  }

  /** The models of the five tools, each with its handle at the origin and its muzzle ahead. */
  carry(tools: (Object3D | null)[]) {
    for (const t of this.tools) if (t) this.hand.remove(t)
    this.tools = tools
    for (const t of tools) if (t) {
      t.traverse(o => { const mesh = o as Mesh; if (mesh.isMesh && mesh.material instanceof LitMaterial) mesh.material = carried(mesh.material) })
      this.hand.add(t)
    }
  }

  /** `distance` is how far away the runner looks: metres from the eye, times the tangent of half the view against that of 30 degrees. */
  update(input: RunnerInput, dt: number, distance = 0) {
    const { rig, root } = this
    rig.update(input, dt)
    rig.skin(this.skeleton.next)
    root.position.set(input.x, input.y, input.z)
    root.rotation.set(0, input.yaw, 0)
    const level = distance > SWITCH[1] ? 2 : distance > SWITCH[0] ? 1 : 0
    this.levels.forEach((meshes, i) => { for (const m of meshes) m.visible = i === level })
    rig.socket('grip_r', place, turn)
    this.hand.position.fromArray(place as unknown as number[])
    this.hand.quaternion.fromArray(turn as unknown as number[])
    this.tools.forEach((t, i) => { if (t) t.visible = i === rig.tool })
    const far = smooth(7, 24, distance), outline = EDGE + (EDGE_FAR - EDGE) * far
    this.fade = input.alive ? 1 : Math.max(0, this.fade - dt * 1.5)
    this.state.edge = outline * this.fade
    this.state.lift = (1 + (LIFT_FAR - 1) * far) * (0.45 + 0.55 * this.fade)
  }

  /** Place in the world of a socket: `grip_l`, `back` or `ram_face`. */
  point(name: string, out: Vector3): Vector3 {
    this.rig.socket(name, place, turn)
    return out.fromArray(place as unknown as number[]).applyQuaternion(spare.copy(this.root.quaternion)).add(this.root.position)
  }
  /** Where shots leave the tool. */
  muzzle(out: Vector3): Vector3 {
    const at = this.tools[this.rig.tool]?.getObjectByName('muzzle')
    out.set(0, 0.08, -0.4)
    if (at) { out.set(0, 0, 0); for (let o: Object3D | null = at; o && o !== this.hand; o = o.parent) out.multiply(o.scale).applyQuaternion(o.quaternion).add(o.position) }
    return out.applyQuaternion(this.hand.quaternion).add(this.hand.position).applyQuaternion(this.root.quaternion).add(this.root.position)
  }

  dispose() { this.skeleton.dispose(); this.root.removeFromParent() }
}
const spare = new Quaternion()
