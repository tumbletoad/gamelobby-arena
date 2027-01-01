// The large faces of the still world, drawn first and only into the depth. What lies behind a wall is then left out before it is shaded.
import { BufferAttribute, BufferGeometry, FrontSide, InstancedMesh, LOD, Mesh, NodeMaterial, RenderTarget, Scene, SkinnedMesh, type DepthTexture, type Object3D, type PerspectiveCamera, type WebGPURenderer } from 'three/webgpu'
import { vec4 } from 'three/tsl'

/** Smaller triangles, in square metres, cost more here than they save. */
const LARGE = 0.1

export class Walls {
  private readonly scene = new Scene()
  /** Shares the depth of the world, see `Frame.resize`. */
  readonly target: RenderTarget
  private readonly material = new NodeMaterial()
  private sources: Object3D[] = []

  constructor(depth: DepthTexture) {
    this.scene.name = 'Walls'
    this.scene.matrixWorldAutoUpdate = false
    this.target = new RenderTarget(1, 1, { count: 0, depthTexture: depth } as any)
    this.material.name = 'Walls'
    this.material.colorNode = vec4(0, 0, 0, 1)
  }

  /**
   * Collects the faces. A mesh takes part only where the card finds exactly the same place for its corners again: with plain floats, and with the matrix
   * that most of the world has. Otherwise a corner could land a hair in front of itself, and leave a black dot.
   */
  build(still: Object3D): void {
    this.clear()
    const groups = new Map<string, { meshes: Mesh[]; faces: number[][]; area: number }>()
    still.traverseVisible(object => {
      if (!solid(object)) return
      const { geometry, matrixWorld: { elements: m } } = object, { array: p } = geometry.attributes.position as BufferAttribute, index = geometry.index?.array
      const faces: number[] = [], count = index?.length ?? p.length / 3
      let area = 0
      for (let i = 0; i + 2 < count; i += 3) {
        const a = index ? index[i]! : i, b = index ? index[i + 1]! : i + 1, c = index ? index[i + 2]! : i + 2
        const ux = p[b * 3]! - p[a * 3]!, uy = p[b * 3 + 1]! - p[a * 3 + 1]!, uz = p[b * 3 + 2]! - p[a * 3 + 2]!
        const vx = p[c * 3]! - p[a * 3]!, vy = p[c * 3 + 1]! - p[a * 3 + 1]!, vz = p[c * 3 + 2]! - p[a * 3 + 2]!
        const sx = m[0]! * ux + m[4]! * uy + m[8]! * uz, sy = m[1]! * ux + m[5]! * uy + m[9]! * uz, sz = m[2]! * ux + m[6]! * uy + m[10]! * uz
        const tx = m[0]! * vx + m[4]! * vy + m[8]! * vz, ty = m[1]! * vx + m[5]! * vy + m[9]! * vz, tz = m[2]! * vx + m[6]! * vy + m[10]! * vz
        const size = Math.hypot(sy * tz - sz * ty, sz * tx - sx * tz, sx * ty - sy * tx) / 2
        if (size < LARGE) continue
        faces.push(a, b, c)
        area += size
      }
      if (!area) return
      const key = m.join()
      let group = groups.get(key)
      if (!group) groups.set(key, group = { meshes: [], faces: [], area: 0 })
      group.meshes.push(object)
      group.faces.push(faces)
      group.area += area
    })
    const [best] = [...groups.values()].sort((one, other) => other.area - one.area)
    if (!best) return
    this.sources = best.meshes
    const mesh = new Mesh(join(best.meshes, best.faces), this.material)
    mesh.name = 'Walls'
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    mesh.matrixWorld.copy(best.meshes[0]!.matrixWorld)
    this.scene.add(mesh)
  }

  /** `anew` says that the depth is another one, though the size may be the same. */
  resize(renderer: WebGPURenderer, width: number, height: number, anew: boolean): void {
    // On WebGL three.js gives framebuffers back along with a colour of the target, and this one has none.
    if (anew || this.target.width !== width || this.target.height !== height) (renderer.backend as any).textureUtils?.deallocateRenderBuffers?.(this.target)
    if (anew) this.target.dispose()
    this.target.setSize(width, height)
  }

  /** Draws the faces into an empty depth. Returns false when there is nothing to draw, or when a part of the world is gone. */
  draw(renderer: WebGPURenderer, camera: PerspectiveCamera): boolean {
    if (!this.scene.children.length || !this.sources.every(shown)) return false
    camera.layers.set(0)
    renderer.setRenderTarget(this.target)
    renderer.render(this.scene, camera)
    renderer.setRenderTarget(null)
    return true
  }

  private clear(): void {
    for (const mesh of this.scene.children as Mesh[]) mesh.geometry.dispose()
    this.scene.clear()
    this.sources = []
  }
  dispose(): void { this.clear(); this.material.dispose(); this.target.dispose() }
}

function solid(object: Object3D): object is Mesh<BufferGeometry> {
  if (!(object instanceof Mesh) || object instanceof SkinnedMesh || object instanceof InstancedMesh || object.parent instanceof LOD || !object.layers.isEnabled(0)) return false
  const { material, geometry } = object, { position } = geometry.attributes
  if (Array.isArray(material) || material.side !== FrontSide || material.transparent || !material.depthWrite || material.polygonOffset || material.alphaTest || object.matrixWorld.determinant() < 0) return false
  if (['maskNode', 'positionNode', 'vertexNode', 'alphaTestNode', 'opacityNode'].some(node => material[node])) return false
  return position instanceof BufferAttribute && position.array instanceof Float32Array && !Object.keys(geometry.morphAttributes).length
}
function shown(object: Object3D): boolean {
  for (let at: Object3D | null = object; at; at = at.parent) if (!at.visible) return false
  return true
}
/** Joins the chosen faces, with only the corners they use. */
function join(meshes: Mesh<BufferGeometry>[], faces: number[][]): BufferGeometry {
  const points: number[] = [], corners: number[] = []
  meshes.forEach(({ geometry }, i) => {
    const { array } = geometry.attributes.position as BufferAttribute, known = new Map<number, number>()
    for (const corner of faces[i]!) {
      let at = known.get(corner)
      if (at === undefined) {
        known.set(corner, at = points.length / 3)
        points.push(array[corner * 3]!, array[corner * 3 + 1]!, array[corner * 3 + 2]!)
      }
      corners.push(at)
    }
  })
  return new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(points), 3)).setIndex(corners)
}
