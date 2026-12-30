// Soft shadows where moving things stand on the world or float close above it. The light of a place is baked without them, so in the shade
// nothing else ties them to the floor. Only the light from all sides gets darker. The sun has the shadow of its own.
//
// Every thing is a box. A pixel asks how much of its sky the box takes away: a flat plate as large as the box, at the height inside the box
// that covers most from there. All boxes are one draw call among the marks, and a pixel far from a box leaves at once.
import { BackSide, Box3, BoxGeometry, DynamicDrawUsage, GreaterEqualDepth, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Matrix4, Mesh, NodeMaterial, Vector3, type Group, type Object3D } from 'three/webgpu'
import { abs, attribute, cross, float, Fn, If, ivec2, max, mrt, positionGeometry, screenCoordinate, varying, vec2, vec4 } from 'three/tsl'
import { overlay } from '../material/lit.ts'
import type { Scalar, Vec2, Vec3, Vec4 } from '../tsl.ts'
import { FAR, FIRST, type Lens } from './lens.ts'

const ROWS = 4, CAPACITY = 256
/** Metres from the eye after which a spot is too small to see. A sight brings things closer. */
const LAST = 70
/** From here on a spot is a few pixels high. It gets stronger, up to twice as far away, so feet still stand on the floor. */
const FAINT = 14

/** Writes boxes for this frame. */
export interface Boxes {
  /** A box with its middle at `x y z`. `up` and `side` are directions of length 1 at a right angle. `high`, `wide` and `deep` are half sizes along up, side and the third way. */
  box(x: number, y: number, z: number, upX: number, upY: number, upZ: number, sideX: number, sideY: number, sideZ: number, high: number, wide: number, deep: number, strength?: number, reach?: number): void
  /** A bar from one point to another, as wide as `wide` and as thick as `thick` in total. */
  bar(ax: number, ay: number, az: number, bx: number, by: number, bz: number, wide: number, thick: number, strength?: number, reach?: number): void
}
interface Source { object: Object3D; write(boxes: Boxes): void }

export class Contacts implements Boxes {
  private readonly data = new Float32Array(CAPACITY * ROWS * 4)
  private readonly buffer = new InstancedInterleavedBuffer(this.data, ROWS * 4)
  private readonly geometry = new InstancedBufferGeometry()
  private readonly mesh: Mesh
  private readonly sources = new Set<Source>()
  private readonly eye = new Vector3()
  private readonly root: Object3D
  private count = 0
  private readonly lens: Lens
  private readonly materials: { full: NodeMaterial; simple?: NodeMaterial }

  constructor(lens: Lens, marks: Group, root: Object3D) {
    this.root = root
    this.lens = lens
    this.materials = { full: shade(lens, false) }
    const cube = new BoxGeometry(2, 2, 2)
    this.geometry.index = cube.index
    this.geometry.setAttribute('position', cube.attributes.position!)
    this.buffer.setUsage(DynamicDrawUsage)
    for (let i = 0; i < ROWS; i++) this.geometry.setAttribute('row' + i, new InterleavedBufferAttribute(this.buffer, 4, i * 4))
    this.geometry.instanceCount = 1
    this.mesh = new Mesh(this.geometry, this.materials.full)
    this.mesh.name = 'Contacts'
    this.mesh.frustumCulled = this.mesh.matrixAutoUpdate = false
    // Last, so what lies on the floor gets darker too.
    this.mesh.renderOrder = 100
    marks.add(this.mesh)
  }

  /** The simple way draws on the finished picture, where the light from all sides is no longer apart. */
  set simple(on: boolean) { this.mesh.material = on ? this.materials.simple ??= shade(this.lens, true) : this.materials.full }

  /** Lets an object write its own boxes in every frame in which it is visible. Returns a function that ends it. */
  add(object: Object3D, write: (boxes: Boxes) => void): () => void {
    const source = { object, write }
    this.sources.add(source)
    return () => { this.sources.delete(source) }
  }
  /** A solid thing that keeps its shape. Its box is measured now, in its own space, and follows it from then on. */
  follow(object: Object3D, { strength = 1, reach = 0.6, box = measured(object) }: { strength?: number; reach?: number; box?: Box3 } = {}): () => void {
    const middle = box.getCenter(new Vector3()), half = box.getSize(new Vector3()).multiplyScalar(0.5), sizes = half.toArray()
    const ways = [new Vector3(), new Vector3(), new Vector3()] as const, scales = [1, 1, 1], at = new Vector3()
    return this.add(object, boxes => {
      const { elements } = object.matrixWorld
      let up = 1, most = -1
      for (let i = 0; i < 3; i++) {
        const way = ways[i]!.set(elements[i * 4]!, elements[i * 4 + 1]!, elements[i * 4 + 2]!), length = scales[i] = way.length() || 1e-6
        way.divideScalar(length)
        if (Math.abs(way.y) > most) { most = Math.abs(way.y); up = i }
      }
      const side = (up + 1) % 3, third = (up + 2) % 3, u = ways[up]!, s = ways[side]!, sign = u.y < 0 ? -1 : 1
      at.copy(middle).applyMatrix4(object.matrixWorld)
      boxes.box(at.x, at.y, at.z, u.x * sign, u.y * sign, u.z * sign, s.x, s.y, s.z, sizes[up]! * scales[up]!, sizes[side]! * scales[side]!, sizes[third]! * scales[third]!, strength, reach)
    })
  }

  box(x: number, y: number, z: number, upX: number, upY: number, upZ: number, sideX: number, sideY: number, sideZ: number, high: number, wide: number, deep: number, strength = 1, reach = 0.45): void {
    const far = this.eye.distanceTo(spot.set(x, y, z))
    if (this.count >= CAPACITY || strength < 0.01 || far > LAST + high + wide + deep) return
    const { data } = this, i = this.count++ * ROWS * 4
    data[i] = x; data[i + 1] = y; data[i + 2] = z; data[i + 3] = strength * (1 + Math.min(1, Math.max(0, far / FAINT - 1)) * 0.7)
    data[i + 4] = upX; data[i + 5] = upY; data[i + 6] = upZ; data[i + 7] = high
    data[i + 8] = sideX; data[i + 9] = sideY; data[i + 10] = sideZ; data[i + 11] = wide
    data[i + 12] = deep; data[i + 13] = reach
  }
  bar(ax: number, ay: number, az: number, bx: number, by: number, bz: number, wide: number, thick: number, strength = 1, reach = 0.45): void {
    let lx = bx - ax, ly = by - ay, lz = bz - az
    const long = Math.hypot(lx, ly, lz) || 1e-6
    lx /= long; ly /= long; lz /= long
    const x = (ax + bx) / 2, y = (ay + by) / 2, z = (az + bz) / 2, flat = Math.hypot(lx, lz)
    if (flat < 0.6) {
      // It stands. Its end is what comes down on the floor.
      const s = ly < 0 ? -1 : 1, w = flat || 1, sx = flat ? lz / w : 1, sz = flat ? -lx / w : 0
      this.box(x, y, z, lx * s, ly * s, lz * s, sx, 0, sz, long / 2, wide / 2, thick / 2, strength, reach)
    } else this.box(x, y, z, -lx * ly / flat, flat, -lz * ly / flat, lz / flat, 0, -lx / flat, thick / 2, wide / 2, long / 2, strength, reach)
  }

  /** Collects the boxes of everything that shows. Matrices have to be up to date. */
  update(eye: Vector3): void {
    this.eye.copy(eye)
    this.count = 0
    for (const { object, write } of this.sources) if (this.shown(object)) write(this)
    this.mesh.visible = this.count > 0
    if (!this.count) return
    this.geometry.instanceCount = this.count
    this.buffer.clearUpdateRanges()
    this.buffer.addUpdateRange(0, this.count * ROWS * 4)
    this.buffer.needsUpdate = true
  }
  private shown(object: Object3D): boolean {
    let at: Object3D | null = object
    for (; at && at !== this.root; at = at.parent) if (!at.visible) return false
    return at !== null
  }

  dispose(): void {
    this.mesh.removeFromParent()
    this.geometry.dispose()
    this.materials.full.dispose()
    this.materials.simple?.dispose()
  }
}
const spot = new Vector3()

/** The box around everything that shows below an object, in the space of that object. */
function measured(object: Object3D): Box3 {
  object.updateWorldMatrix(true, true)
  const box = new Box3(), back = new Matrix4().copy(object.matrixWorld).invert(), part = new Box3(), way = new Matrix4()
  object.traverseVisible(child => {
    const { geometry } = child as Mesh
    if (!geometry) return
    geometry.boundingBox ?? geometry.computeBoundingBox()
    box.union(part.copy(geometry.boundingBox!).applyMatrix4(way.multiplyMatrices(back, child.matrixWorld)))
  })
  return box
}

function shade(lens: Lens, simple: boolean): NodeMaterial {
  const row = (i: number) => attribute<'vec4'>('row' + i, 'vec4') as unknown as Vec4
  const [middle, up, side, more] = [row(0), row(1), row(2), row(3)]
  const vMiddle = varying(middle) as unknown as Vec4, vUp = varying(up) as unknown as Vec4, vSide = varying(side) as unknown as Vec4, vMore = varying(more) as unknown as Vec4
  for (const each of [vMiddle, vUp, vSide, vMore]) (each as any).setInterpolation('flat')
  const material = new NodeMaterial()
  material.name = 'Contacts'
  // The back of the box is drawn, so it still shows with the eye inside. Where the world lies behind that back the box has nothing to do, and the depth test saves the pixel.
  Object.assign(material, overlay, { depthTest: true, depthFunc: GreaterEqualDepth, fog: false, side: BackSide })
  // Below it reaches as far as the shadow does, above only over the uneven floor next to it.
  material.positionNode = Fn(() => {
    const corner = positionGeometry as unknown as Vec3, reach = more.y, third = cross(side.xyz, up.xyz)
    const low = up.w.add(reach), high = up.w.negate().add(reach.mul(0.6)).min(up.w)
    return middle.xyz.add(up.xyz.mul(corner.y.greaterThan(0).select(high, low.negate()))).add(side.xyz.mul(corner.x.mul(side.w.add(reach)))).add(third.mul(corner.z.mul(more.x.add(reach))))
  })()

  const taken = Fn(() => {
    const dark = float(0).toVar()
    const texel = ivec2(screenCoordinate.xy).toConst(), distance = lens.at(texel).toConst()
    If(distance.greaterThan(FIRST).and(distance.lessThan(FAR * 0.5)), () => {
      const place = (pixel: any, far: Scalar) => lens.local(vec2(pixel).add(0.5).mul(lens.size.zw) as unknown as Vec2, far)
      const here = place(texel, distance).toConst()
      const point = lens.toWorld.mul(vec4(here, 1)).xyz.sub(vMiddle.xyz).toConst(), third = cross(vSide.xyz, vUp.xyz).toConst()
      const flat = vec2(point.dot(vSide.xyz), point.dot(third)).toConst(), half = vec2(vSide.w, vMore.x).toConst()
      const reach = vMore.y.toConst(), below = point.dot(vUp.xyz).negate().sub(vUp.w).toConst()
      const beside = max(abs(flat).sub(half), 0).length().toConst()
      If(beside.lessThan(reach).and(below.lessThan(reach)).and(below.greaterThan(beside.mul(-0.6).sub(0.05))), () => {
        // Whether the surface looks up. Next to a foot one neighbour lies on the foot and says something else, so the best of all four corners counts.
        const step = (x: number, y: number) => { const other = texel.add(ivec2(x, y)).toConst(); return place(other, lens.at(other)).sub(here).toConst() }
        const right = step(1, 0), left = step(-1, 0), down = step(0, 1), above = step(0, -1), up = lens.toWorld.transpose().mul(vec4(vUp.xyz, 0)).xyz.toConst()
        const looks = (a: Vec3, b: Vec3) => cross(a, b).normalize().dot(up)
        const facing = looks(down, right).max(looks(right, above)).max(looks(above, left)).max(looks(left, down)).smoothstep(0.15, 0.6)
        // A plate in the box covers most from about as high as it is far. It never comes closer than its edge is round.
        const height = beside.mul(1.5).clamp(below.max(0), below.max(0).add(vUp.w.mul(2))).add(0.045).toConst()
        const cover = (at: Scalar, size: Scalar): Scalar => {
          const a = at.add(size), b = at.sub(size), h = height.mul(height)
          return a.div(a.mul(a).add(h).sqrt()).sub(b.div(b.mul(b).add(h).sqrt())).mul(0.5)
        }
        // The thing itself stands above its own lower side and stays as it is. The floor may rise a little next to it.
        const under = below.add(beside.mul(0.6)).smoothstep(-0.05, 0)
        const fades = beside.div(reach).oneMinus().mul(below.div(reach).smoothstep(0.4, 1).oneMinus())
        dark.assign(cover(flat.x, half.x).mul(cover(flat.y, half.y)).mul(under).mul(facing).mul(fades).mul(vMiddle.w).clamp(0, 0.92))
      })
    })
    // Blending into three targets costs more than the sum above, so a pixel without shadow stays out of it.
    dark.lessThan(0.004).discard()
    return dark
  })()
  if (simple) material.outputNode = vec4(0, 0, 0, taken.mul(0.85))
  else {
    // Light from one side stays, and so do gloss, direction and movement.
    material.outputNode = vec4(0)
    material.mrtNode = mrt({ ambient: vec4(0, 0, 0, taken) })
  }
  return material
}
