// Joins still meshes that share a material. A map of a thousand parts becomes a few dozen draw calls, which matters most on WebGL 2.
import { BufferAttribute, BufferGeometry, InstancedMesh, Mesh, SkinnedMesh, Vector3, type InterleavedBufferAttribute, type Material, type Object3D } from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/** Replaces the meshes below `root` by joined ones, in blocks of `cell` metres so that parts out of view are still skipped. */
export function merge(root: Object3D, cell = 24): void {
  root.updateMatrixWorld(true)
  const inverse = root.matrixWorld.clone().invert(), groups = new Map<string, { sample: Mesh; parts: BufferGeometry[] }>(), used: Mesh[] = [], centre = new Vector3()
  root.traverse(object => {
    if (!(object instanceof Mesh) || object instanceof SkinnedMesh || object instanceof InstancedMesh || Array.isArray(object.material) || object.children.length) return
    const geometry = object.geometry as BufferGeometry
    if (Object.keys(geometry.morphAttributes).length) return
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    centre.copy(geometry.boundingSphere!.center).applyMatrix4(object.matrixWorld)
    const names = Object.entries(geometry.attributes).map(([name, { itemSize }]) => name + itemSize).sort().join()
    const place = [centre.x, centre.y, centre.z].map(value => Math.floor(value / cell)).join()
    const key = [(object.material as Material).uuid, names, geometry.index ? 1 : 0, object.castShadow, object.layers.mask, place].join('|')
    let group = groups.get(key)
    if (!group) groups.set(key, group = { sample: object, parts: [] })
    const part = new BufferGeometry()
    for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, plain(attribute))
    if (geometry.index) part.setIndex([...geometry.index.array])
    part.applyMatrix4(inverse.clone().multiply(object.matrixWorld))
    // A mirrored part would turn inside out.
    if (object.matrixWorld.determinant() < 0) flip(part)
    group.parts.push(part)
    used.push(object)
  })
  for (const mesh of used) mesh.removeFromParent()
  for (const { sample, parts } of groups.values()) {
    const mesh = new Mesh(mergeGeometries(parts), sample.material)
    mesh.name = (sample.material as Material).name || sample.name
    mesh.castShadow = sample.castShadow
    mesh.receiveShadow = sample.receiveShadow
    mesh.renderOrder = sample.renderOrder
    mesh.layers.mask = sample.layers.mask
    root.add(mesh)
  }
}

/** Packed numbers as plain floats. */
function plain(attribute: BufferAttribute | InterleavedBufferAttribute): BufferAttribute {
  const { count, itemSize } = attribute, out = new Float32Array(count * itemSize)
  for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) out[i * itemSize + k] = attribute.getComponent(i, k)
  return new BufferAttribute(out, itemSize)
}
function flip(geometry: BufferGeometry): void {
  const index = geometry.index
  if (index) for (let i = 0; i < index.count; i += 3) { const a = index.getX(i); index.setX(i, index.getX(i + 1)); index.setX(i + 1, a) }
  else for (const attribute of Object.values(geometry.attributes)) for (let i = 0; i < attribute.count; i += 3) for (let k = 0; k < attribute.itemSize; k++) {
    const a = attribute.getComponent(i, k)
    attribute.setComponent(i, k, attribute.getComponent(i + 1, k))
    attribute.setComponent(i + 1, k, a)
  }
}
