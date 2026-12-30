// Joins still meshes that share a material. A map of a thousand parts becomes a few dozen draw calls, which matters most on WebGL 2.
import { Box3, BufferAttribute, BufferGeometry, InstancedMesh, Mesh, SkinnedMesh, Sphere, Vector3, type InterleavedBufferAttribute, type Material, type Object3D } from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/** Replaces the meshes below `root` by joined ones, in blocks of `cell` metres so that parts out of view are still skipped. */
export function merge(root: Object3D, cell?: number): void { for (const _ of merging(root, cell)) { /* In one go. */ } }

/** The same in small steps, for a page that has to stay awake meanwhile. Nothing below `root` changes before the last part is read. */
export function* merging(root: Object3D, cell = 24): Generator<void> {
  root.updateMatrixWorld(true)
  const inverse = root.matrixWorld.clone().invert(), groups = new Map<string, { sample: Mesh; parts: BufferGeometry[] }>(), all: Mesh[] = [], used: Mesh[] = [], centre = new Vector3()
  root.traverse(object => { if (object instanceof Mesh && !(object instanceof SkinnedMesh || object instanceof InstancedMesh || Array.isArray(object.material) || object.children.length)) all.push(object) })
  for (const object of all) {
    const geometry = object.geometry as BufferGeometry
    if (Object.keys(geometry.morphAttributes).length) continue
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    centre.copy(geometry.boundingSphere!.center).applyMatrix4(object.matrixWorld)
    const names = Object.entries(geometry.attributes).map(([name, { itemSize }]) => name + itemSize).sort().join()
    const place = [centre.x, centre.y, centre.z].map(value => Math.floor(value / cell)).join()
    const key = [(object.material as Material).uuid, names, geometry.index ? 1 : 0, object.castShadow, object.layers.mask, place].join('|')
    let group = groups.get(key)
    if (!group) groups.set(key, group = { sample: object, parts: [] })
    const part = new BufferGeometry()
    for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, plain(attribute))
    if (geometry.index) part.setIndex(new BufferAttribute(Uint32Array.from(geometry.index.array), 1))
    part.applyMatrix4(inverse.clone().multiply(object.matrixWorld))
    // A mirrored part would turn inside out.
    if (object.matrixWorld.determinant() < 0) flip(part)
    group.parts.push(part)
    used.push(object)
    yield
  }
  for (const mesh of used) mesh.removeFromParent()
  for (const { sample, parts } of groups.values()) {
    const whole = mergeGeometries(parts)
    yield
    yield* small(whole)
    for (const piece of yield* cut(whole)) root.add(like(sample, piece))
    yield
  }
}

/** A mesh of the joined geometry that is drawn as `sample` was. */
function like(sample: Mesh, geometry: BufferGeometry): Mesh {
  const mesh = new Mesh(geometry, sample.material)
  mesh.name = (sample.material as Material).name || sample.name
  mesh.castShadow = sample.castShadow
  mesh.receiveShadow = sample.receiveShadow
  mesh.renderOrder = sample.renderOrder
  mesh.layers.mask = sample.layers.mask
  return mesh
}

/** Triangles that are worth a draw call of their own, and the metres below which a block is not cut any more. */
const MANY = 16_000, SMALL = 8

/** Cuts a large mesh into blocks, so that those out of view are skipped. All of them read the same corners. */
function* cut(geometry: BufferGeometry): Generator<void, BufferGeometry[]> {
  const { index } = geometry, { array: p } = geometry.attributes.position as BufferAttribute
  if (!index || index.count / 3 <= MANY) return [geometry]
  const corners = index.array, count = index.count / 3, faces = Uint32Array.from({ length: count }, (_, i) => i), middle = new Float32Array(count * 3)
  for (let i = 0; i < count * 3; i++) middle[i] = (p[corners[i - i % 3]! * 3 + i % 3]! + p[corners[i - i % 3 + 1]! * 3 + i % 3]! + p[corners[i - i % 3 + 2]! * 3 + i % 3]!) / 3
  const pieces: BufferGeometry[] = []
  const split = function* (from: number, to: number): Generator<void> {
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity], sum = [0, 0, 0]
    for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) {
      const at = middle[faces[i]! * 3 + k]!
      if (at < low[k]!) low[k] = at
      if (at > high[k]!) high[k] = at
      sum[k]! += at
    }
    const size = low.map((at, k) => high[k]! - at), way = size.indexOf(Math.max(...size))
    if (to - from <= MANY || size[way]! < SMALL) { pieces.push(part(faces.subarray(from, to))); return }
    const border = sum[way]! / (to - from)
    let at = from
    for (let i = from; i < to; i++) if (middle[faces[i]! * 3 + way]! < border) { const face = faces[i]!; faces[i] = faces[at]!; faces[at++] = face }
    yield
    yield* split(from, at)
    yield* split(at, to)
  }
  const part = (chosen: Uint32Array): BufferGeometry => {
    const piece = new BufferGeometry(), own = new Uint32Array(chosen.length * 3), box = new Box3(), corner = new Vector3()
    // The order of a model keeps corners together that belong together.
    chosen.sort().forEach((face, i) => { for (let k = 0; k < 3; k++) { const at = own[i * 3 + k] = corners[face * 3 + k]!; box.expandByPoint(corner.fromArray(p, at * 3)) } })
    for (const [name, attribute] of Object.entries(geometry.attributes)) piece.setAttribute(name, attribute)
    piece.setIndex(new BufferAttribute(own, 1))
    piece.boundingBox = box
    piece.boundingSphere = box.getBoundingSphere(new Sphere())
    return piece
  }
  yield
  yield* split(0, count)
  return pieces
}

/** Packed numbers as plain floats. */
function plain(attribute: BufferAttribute | InterleavedBufferAttribute): BufferAttribute {
  const { count, itemSize } = attribute
  if (attribute instanceof BufferAttribute && attribute.array instanceof Float32Array) return new BufferAttribute(attribute.array.slice(0, count * itemSize), itemSize)
  const out = new Float32Array(count * itemSize)
  for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) out[i * itemSize + k] = attribute.getComponent(i, k)
  return new BufferAttribute(out, itemSize)
}
/** The other way round, for what is read once per corner and picture. A corner then takes 36 bytes in place of 56. */
function* small(geometry: BufferGeometry): Generator<void> {
  for (const [name, Kind, most] of [['normal', Int16Array, 32767], ['uv1', Uint16Array, 65535], ['color', Uint8Array, 255]] as const) {
    const attribute = geometry.attributes[name] as BufferAttribute | undefined
    if (!attribute || attribute.array.some(value => value > 1.001 || value < (name === 'normal' ? -1.001 : -0.001))) continue
    const { array, count, itemSize } = attribute, size = itemSize === 3 ? 4 : itemSize, out = new Kind(count * size)
    for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) out[i * size + k] = Math.max(name === 'normal' ? -most : 0, Math.min(most, Math.round(array[i * itemSize + k]! * most)))
    // Graphics cards read these in steps of four bytes. A colour without alpha is opaque.
    if (size > itemSize && name === 'color') for (let i = 3; i < out.length; i += 4) out[i] = most
    geometry.setAttribute(name, new BufferAttribute(out, size, true))
    yield
  }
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
