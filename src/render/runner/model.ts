// The runner as something three.js can draw: levels of detail, skins, materials and the tool in the hand.
import { Bone, DetachedBindMode, Group, Matrix4, type Mesh, Quaternion, Skeleton, SkinnedMesh, Sphere, Vector3, type BufferGeometry, type Material, type Object3D } from 'three/webgpu'
import type { Assets, Model } from '../assets.ts'
import { follows } from '../frame/motion.ts'
import { SHADE } from '../light/shadow.ts'
import type { Materials } from '../material/index.ts'
import { LitMaterial } from '../material/lit.ts'
import { carried, runnerState, veils, type RunnerState } from '../material/runner.ts'
import { AGAIN, away, covers, EARLY, FREE, FRIEND, grows, opens, SHUT, SOON, type Point } from './near.ts'
import { lens, optic } from './optic.ts'
import { Outline } from './outline.ts'
import { Bones, clamp, smooth, type RigSource } from './pose.ts'
import { Anatomy, RunnerRig, type RunnerInput } from './rig.ts'

/** The folder with the files that every runner wears, and the glass that belongs to them. This one name changes the look of all runners. */
export const RUNNER: 'runner' | 'wedge' = 'wedge'
const GLASS = { runner: optic, wedge: lens }
/**
 * Metres at which the next level takes over, for a view of 60 degrees. In the view of the game, 103 degrees wide, that is at 3.5, 7.3 and 21 m, where what a level
 * leaves out is smaller than a point of the picture.
 */
const SWITCH = [4.3, 9, 26]
/** A level stays for this part of the distance beyond the line, so nobody who stands right on it changes back and forth. */
const HOLD = 0.03
/** The first level that throws a shadow. The one before it leaves that to this one: a point of the sun's map is two to six centimetres wide, and hides all that differs. */
const CAST = 1
/**
 * After all else that lets light through. First comes the depth of all bodies right before the eye, and then their colour. Of two in the very same place the last depth stays, and the first
 * colour. So the bodies come in one order for the depth and in the opposite one for the colour, and both are of the same body: a rival counts before somebody whom shots pass, and then the lower seed.
 */
const VEIL = { depth: 20, tint: 21 } as const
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
  mesh.boundingSphere = geometry.boundingSphere = reach
  mesh.computeBoundingSphere = () => {}
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** Loads the runner once. `create` makes as many as needed from it. */
export class Runners {
  readonly anatomy: Anatomy
  readonly material: { body: Material; arms: Material; optic: Material }
  /** What whoever is right before the eye wears over that, or instead of it. */
  readonly veils = veils()
  readonly outlines: Outline[] = []
  private readonly geometry = new Map<string, BufferGeometry>()

  private constructor(model: Model, material: Runners['material']) {
    this.anatomy = new Anatomy(new Bones(sourceOf(model)))
    this.material = material
    model.scene.traverse(o => { if ((o as SkinnedMesh).isSkinnedMesh) this.geometry.set(o.name, (o as SkinnedMesh).geometry) })
    for (let i = 0; i <= SWITCH.length && this.has('body_' + i); i++) this.outlines.push(new Outline(this.anatomy.bones, name => this.part(name), i))
  }

  /** `load` reads a file of the core package. */
  static async load(assets: Assets, materials: Materials, load: (path: string) => Promise<ArrayBuffer>): Promise<Runners> {
    const sheet = async (name: string) => {
      const [map, normalMap, orm, mask] = await Promise.all([assets.shared(`${RUNNER}/${name}_base.ktx2`, 'color'), ...['normal', 'orm', 'mask'].map(k => assets.shared(`${RUNNER}/${name}_${k}.ktx2`, 'data'))])
      return materials.runner({ map, normalMap, orm, mask })
    }
    const [model, body, arms] = await Promise.all([load(RUNNER + '/runner.glb').then(file => assets.model(file)), sheet('body'), sheet('arms')])
    return new Runners(model, { body, arms, optic: GLASS[RUNNER](materials) })
  }

  /** `seed` keeps runners who stand still from breathing in step. */
  create(color: RunnerState['color'], seed = 0): RunnerBody { return new RunnerBody(this, color, seed) }

  has(name: string): boolean { return this.geometry.has(name) }
  part(name: string): BufferGeometry {
    const g = this.geometry.get(name)
    if (!g) throw new Error('The runner has no part ' + name)
    return g
  }
  /** Ends what belongs to all bodies of this kit and to nobody else. Once, after the last of them. */
  dispose(): void { for (const veil of Object.values(this.veils)) veil.dispose() }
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
  private readonly ends: readonly Outline[]
  /** The place of this one among bodies that shots pass, or among those that they do not, from 0 to 1. See `VEIL`. */
  private readonly rank: number
  private readonly levels: SkinnedMesh[][] = []
  /** Throws the shadow of the levels before `CAST`, and is in no picture. */
  private readonly shade: SkinnedMesh[]
  /** The nearest level once more, for a body right before the eye. Hidden meshes and not other materials for the same ones: the engine gets every hidden mesh ready before the first picture. */
  private readonly twins: Record<keyof typeof VEIL, SkinnedMesh[]>
  private level = 0
  /** Metres from the eye, as `away` tells, how much shots pass this one, from 0 to 1, and whether the second set of meshes shows. */
  private far = FREE
  private soft = 0
  private veiled = false
  private tools: (Object3D | null)[] = []
  /** The parts of the tools, each with its layers, and whether the picture goes without them. */
  private parts: [mesh: Mesh, mask: number][] = []
  private bare = false
  private fade = 1

  constructor(kit: Runners, color: RunnerState['color'], seed: number) {
    const { anatomy, material } = kit
    this.rig = new RunnerRig(anatomy, seed)
    this.ends = kit.outlines
    this.rank = seed % 64 / 64
    this.skeleton = new RigSkeleton(anatomy.bones.count)
    this.state = runnerState(color)
    this.state.edge = EDGE
    this.root.userData.runner = this.state
    const reach = new Sphere(new Vector3(0, 0.9, 0), 1.7)
    for (let i = 0; i <= SWITCH.length && kit.has('body_' + i); i++) {
      this.levels.push((['body', 'arms', 'optic'] as const).filter(name => kit.has(`${name}_${i}`)).map(name => {
        const mesh = dressed(kit.part(`${name}_${i}`), material[name], this.skeleton, reach)
        mesh.visible = i === 0
        this.root.add(mesh)
        return mesh
      }))
    }
    for (const mesh of this.levels.slice(0, CAST).flat()) mesh.castShadow = false
    this.shade = this.levels[CAST]!.map(({ geometry, material }) => dressed(geometry, material as Material, this.skeleton, reach))
    for (const mesh of this.shade) mesh.layers.set(SHADE)
    const over = (name: keyof typeof VEIL) => this.levels[0]!.map(({ geometry }) => {
      const mesh = dressed(geometry, kit.veils[name], this.skeleton, reach)
      mesh.visible = mesh.castShadow = mesh.receiveShadow = false
      mesh.renderOrder = VEIL[name]
      return mesh
    })
    this.twins = { depth: over('depth'), tint: over('tint') }
    this.root.add(...this.shade, ...this.twins.depth, ...this.twins.tint, this.hand)
  }

  /** The models of the five tools, each with its handle at the origin and its muzzle ahead. */
  carry(tools: (Object3D | null)[]) {
    for (const t of this.tools) if (t) this.hand.remove(t)
    this.strip(false)
    this.tools = tools
    this.parts = []
    for (const t of tools) if (t) {
      t.traverse(o => {
        const mesh = o as Mesh
        if (!mesh.isMesh) return
        if (mesh.material instanceof LitMaterial) mesh.material = carried(mesh.material)
        this.parts.push([mesh, mesh.layers.mask])
      })
      this.hand.add(t)
    }
  }

  /** Takes the tools out of the picture, or puts them back. They go on throwing their shadow. */
  private strip(bare: boolean) {
    if (bare === this.bare) return
    this.bare = bare
    for (const [mesh, mask] of this.parts) if (bare) mesh.layers.set(SHADE); else mesh.layers.mask = mask
  }

  /**
   * `distance` is how far away the runner looks: metres from the eye, times the tangent of half the view against that of 30 degrees.
   * `eye` is where the picture is seen from, for a body that is in it. Without it the body looks as from afar, and nobody asks how near it is.
   */
  update(input: RunnerInput, dt: number, distance = 0, eye: Point | null = null) {
    const { rig, root } = this
    rig.update(input, dt)
    rig.skin(this.skeleton.next)
    root.position.set(input.x, input.y, input.z)
    root.rotation.set(0, input.yaw, 0)
    // A suit with fewer levels lacks the second one, and wears the first up to where the third takes over.
    const last = this.levels.length - 1, lacks = SWITCH.length - last
    let level = 0
    while (level < last && distance > SWITCH[level + lacks]! * (level < this.level ? 1 - HOLD : 1 + HOLD)) level++
    if (level !== this.level) for (const mesh of this.levels[level]!) follows(mesh, this.levels[this.level]![0]!)
    this.level = level
    const { state } = this, { veil, fresh } = state, passes = state.friend || !input.alive
    this.far = level || !eye ? FREE : away(input, rig, eye, dt, fresh ? null : this.far)
    this.soft = fresh ? Number(passes) : clamp(this.soft + (passes ? dt : -dt) / SOON, 0, 1)
    state.fresh = false
    // Right before the eye the flat colour first covers the body. Where it covers all of it the body and its tool are gone, and the colour opens.
    const { far: near } = this, early = EARLY * this.soft, shut = SHUT + early, gone = near <= shut
    veil.cover = covers(near, early)
    veil.open = opens(near, early)
    veil.edge = veil.cover ? grows(fresh ? FRIEND : Math.max(FRIEND, veil.edge), passes, dt) : FRIEND
    this.strip(gone || !fresh && this.bare && near < shut + AGAIN)
    this.levels.forEach((meshes, i) => { for (const m of meshes) m.visible = i === level && !gone })
    if (veil.cover || this.veiled) {
      const order = Number(passes) + this.rank
      this.veiled = veil.cover > 0
      for (const m of this.twins.depth) { m.visible = this.veiled; m.renderOrder = VEIL.depth - order }
      for (const m of this.twins.tint) { m.visible = this.veiled; m.renderOrder = VEIL.tint + order }
    }
    for (const m of this.shade) m.visible = level < CAST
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
  /** Places in the world that reach as far as the armour does in this picture, three numbers each and the middle first. Good until the next question, also to another body. */
  outline(): ArrayLike<number> {
    const { position, rotation } = this.root
    return this.ends[this.level]!.place(this.skeleton.next, position.x, position.y, position.z, rotation.y)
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
