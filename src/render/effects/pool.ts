// A fixed number of things in one draw call. The processor writes a row once when a thing is born. The card works out where it is from then on.
import { InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, type BufferGeometry, type Group, type Material } from 'three/webgpu'
import { attribute } from 'three/tsl'
import type { Vec4 } from '../tsl.ts'
import { Ring } from './ring.ts'

/** The rows of an instance as shader inputs. Each holds four numbers. */
export const row = (index: number): Vec4 => attribute<'vec4'>('row' + index, 'vec4') as unknown as Vec4

export class Pool extends Ring {
  readonly mesh: Mesh
  private readonly buffer: InstancedInterleavedBuffer
  private readonly range = { start: 0, count: 0 }

  constructor(parent: Group, name: string, shape: BufferGeometry, material: Material, capacity: number, rows: number, order = 0) {
    super(capacity, rows)
    const geometry = new InstancedBufferGeometry()
    geometry.index = shape.index
    for (const key of Object.keys(shape.attributes)) geometry.setAttribute(key, shape.attributes[key]!)
    this.buffer = new InstancedInterleavedBuffer(this.data, this.stride)
    for (let i = 0; i < rows; i++) geometry.setAttribute('row' + i, new InterleavedBufferAttribute(this.buffer, 4, i * 4))
    geometry.instanceCount = capacity
    this.mesh = new Mesh(geometry, material)
    this.mesh.name = 'Effects ' + name
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
    this.mesh.renderOrder = order
    this.mesh.visible = false
    parent.add(this.mesh)
  }

  /** Sends what is new and hides the draw call when nothing lives. Call once per frame. */
  update(now: number): void {
    this.mesh.visible = now < this.until
    if (!this.mesh.visible || this.to === 0) return
    const { range } = this, waiting = this.buffer.updateRanges.length > 0
    // The previous part is still there when the last frame was not drawn.
    const start = Math.min(this.from * this.stride, waiting ? range.start : Infinity)
    range.count = Math.max(this.to * this.stride, waiting ? range.start + range.count : 0) - start
    range.start = start
    if (!waiting) this.buffer.updateRanges.push(range)
    this.buffer.needsUpdate = true
    this.settled()
  }

  dispose(): void {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    ;(this.mesh.material as Material).dispose()
  }
}
