// Equal things that are drawn together, one draw for each of their parts, however many of them there are.
import { DynamicDrawUsage, InstancedMesh, Matrix4, Mesh, type Object3D } from 'three/webgpu'

/** Each thing keeps one slot for good, because the smoothing over time compares every slot with what stood in it one picture ago. */
export class Slots {
  readonly meshes: InstancedMesh[] = []
  /** Where each part stands in the thing. */
  private readonly inner: Matrix4[] = []
  private readonly sum = new Matrix4()
  private stale = false

  /** Parts that move and parts that never do need slots of their own. A whole draw counts as moving as soon as one of its places is written. */
  constructor(thing: Object3D, count: number, moving: boolean) {
    thing.updateMatrixWorld(true)
    thing.traverse(part => {
      if (!(part instanceof Mesh)) return
      const { name, castShadow, receiveShadow, renderOrder } = part, mesh = Object.assign(new InstancedMesh(part.geometry, part.material, count), { name, castShadow, receiveShadow, renderOrder })
      // What is out of sight for a while would come back with an old place as its last one.
      if (moving) { mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(DynamicDrawUsage) }
      this.meshes.push(mesh)
      this.inner.push(part.matrixWorld.clone())
    })
  }

  put(slot: number, place: Matrix4): void {
    this.meshes.forEach((mesh, i) => mesh.setMatrixAt(slot, this.sum.multiplyMatrices(place, this.inner[i]!)))
    this.stale = true
  }
  /** Sends the new places to the card, all at once. */
  send(): void {
    if (this.stale) for (const { instanceMatrix } of this.meshes) instanceMatrix.needsUpdate = true
    this.stale = false
  }
}
