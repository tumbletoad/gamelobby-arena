// The page behind tools/stage/guide.mjs. It draws one tool in the engine of the game, and its outline for a transparent background.
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, Quaternion, Scene, SkinnedMesh, Vector3 } from 'three/webgpu'
import { WebGLRenderer } from 'three'
import { dress, eyeLight } from '../../src/client/firstperson/models.ts'
import { createEngine, type Engine, type View } from '../../src/render/engine.ts'
import { runnerState } from '../../src/render/material/runner.ts'
import { lights } from './lights.ts'

/** One picture of the guide. The angles are those of tools/capture.mjs, `roll` turns the picture. */
export interface Portrait {
  glb: string
  /** Only this part of the model. */
  node?: string
  /** The left forearm of the runner with a fist and the Ram run out, in this colour. */
  ram?: string
  azimuth: number; elevation: number; roll?: number
  /** The lobby shows these pictures small and on dark pages, so dark steel gets much more of the light that own hands have. */
  light?: number
}

const lens = 14 * Math.PI / 180, margin = 1.06, radians = Math.PI / 180
const read = async (path: string) => {
  const answer = await fetch('/' + path)
  if (!answer.ok) throw new Error(path)
  return answer.arrayBuffer()
}

async function shoot({ glb, node, ram, azimuth, elevation, roll = 0, light = 7 }: Portrait, size: number): Promise<[string, string]> {
  const canvas = document.querySelector('canvas')!
  const engine = await createEngine(canvas, { load: path => read(path.startsWith('basis/') ? path : 'assets/' + path), quality: 'ultra', backend: 'webgpu' })
  engine.resize(size, size, 1)
  const studio = lights.studio!
  engine.light.set({ ...studio, picture: { ...studio.picture, exposure: 1.9, bloom: 0 } })
  const { scene } = await engine.assets.model(await read('assets/' + glb)), model = node ? scene.getObjectByName(node) : scene
  if (!model) throw new Error(`${glb} has no ${node}`)
  // The distant versions lie in the same place.
  for (const far of model.children.filter(({ name }) => /^lod\d/.test(name))) far.removeFromParent()
  if (ram) clench(model)
  model.removeFromParent()
  model.updateMatrixWorld(true)
  const solid = shapeOf(model)
  if (ram) await paint(engine, model, ram)
  else dress(engine, model)
  eyeLight(engine, model, light)
  engine.scene.add(model)

  const camera = new PerspectiveCamera(lens / radians, 1, 0.01, 100)
  camera.rotation.set(-elevation * radians, Math.PI - azimuth * radians, roll * radians, 'YXZ')
  camera.updateMatrixWorld()
  frame(camera, solid)
  const view: View = {
    x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw: camera.rotation.y, pitch: camera.rotation.x, roll: camera.rotation.z,
    fov: 2 * Math.atan(Math.tan(lens / 2) * 16 / 9), zoom: 1
  }
  await engine.compile()
  for (let i = 0; i < 48; i++) engine.render(view, i ? 0 : 1 / 60)
  const picture = canvas.toDataURL('image/png')

  const outline = new Scene(), flat = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true })
  flat.setSize(size, size, false)
  outline.background = new Color(0, 0, 0)
  outline.add(new Mesh(solid, new MeshBasicMaterial({ color: '#fff', side: DoubleSide })))
  flat.render(outline, camera)
  return [picture, flat.domElement.toDataURL('image/png')]
}

/** Every triangle of the model where it stands now, with bent joints. */
function shapeOf(model: Object3D): BufferGeometry {
  const corners: number[] = [], at = new Vector3()
  model.traverse(part => {
    if (!(part instanceof Mesh)) return
    const { index, attributes: { position } } = part.geometry
    for (let i = 0, count = index?.count ?? position!.count; i < count; i++) corners.push(...part.getVertexPosition(index ? index.getX(i) : i, at).applyMatrix4(part.matrixWorld).toArray())
  })
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(corners, 3))
}

/** Moves the camera so the subject fills the square. */
function frame(camera: PerspectiveCamera, solid: BufferGeometry) {
  const right = new Vector3(), up = new Vector3(), back = new Vector3(), at = new Vector3(), { position } = solid.attributes
  camera.matrixWorld.extractBasis(right, up, back)
  const low = new Vector3(Infinity, Infinity, Infinity), high = new Vector3(-Infinity, -Infinity, -Infinity)
  for (let i = 0; i < position!.count; i++) {
    at.fromBufferAttribute(position!, i)
    at.set(at.dot(right), at.dot(up), at.dot(back))
    low.min(at)
    high.max(at)
  }
  const half = Math.max(high.x - low.x, high.y - low.y) / 2 * margin, middle = low.add(high).multiplyScalar(0.5)
  camera.position.set(0, 0, 0).addScaledVector(right, middle.x).addScaledVector(up, middle.y).addScaledVector(back, high.z + half / Math.tan(lens / 2))
  camera.updateMatrixWorld()
}

/** The arms have the look of the runner, as in the own hands. */
async function paint({ assets, materials }: Engine, model: Object3D, color: string) {
  const map = (name: string, use: 'color' | 'data') => assets.shared(`runner/arms_${name}.ktx2`, use)
  const [base, normal, orm, mask] = await Promise.all([map('base', 'color'), map('normal', 'data'), map('orm', 'data'), map('mask', 'data')])
  const material = materials.runner({ map: base, normalMap: normal, orm, mask })
  model.traverse(part => { if (part instanceof Mesh) part.material = material })
  model.userData.runner = { ...runnerState(new Color(color)), edge: 0 }
}

/** A fist, with the Ram run out. */
function clench(arms: Object3D) {
  const turn = (name: string, x: number, y: number, z: number, degrees: number) => arms.getObjectByName(name)!.quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(x, y, z), degrees * radians))
  for (const finger of ['index', 'middle', 'ring']) { turn(finger + '1L', 0, 0, 1, 72); turn(finger + '2L', 0, 0, 1, 90) }
  turn('thumb1L', 0, 0, 1, 32); turn('thumb1L', 1, 0, 0, -32)
  turn('thumb2L', 0, 0, 1, 44); turn('thumb2L', 1, 0, 0, -42)
  arms.getObjectByName('ramhead')!.position.y -= 0.085
  arms.getObjectByName('ramvent')!.quaternion.setFromAxisAngle(new Vector3(0, 0, -1), 40 * radians)
  arms.updateMatrixWorld(true)
  arms.traverse(part => { if (part instanceof SkinnedMesh) keep(part, 'forearmL') })
}

/** Leaves the triangles that hang for the most part on this bone and on those below it. */
function keep(mesh: SkinnedMesh, name: string) {
  const wanted = new Set<number>()
  mesh.skeleton.bones.forEach((bone, index) => {
    for (let at: Object3D | null = bone; at; at = at.parent) if (at.name === name) { wanted.add(index); break }
  })
  mesh.frustumCulled = false
  const geometry = mesh.geometry = mesh.geometry.clone(), index = geometry.index!, { skinIndex, skinWeight } = geometry.attributes
  const held = (vertex: number) => {
    let sum = 0
    for (let i = 0; i < 4; i++) if (wanted.has(skinIndex!.getComponent(vertex, i))) sum += skinWeight!.getComponent(vertex, i)
    return sum > 0.5
  }
  const left: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    if (corners.every(held)) left.push(...corners)
  }
  geometry.setIndex(new BufferAttribute(new Uint32Array(left), 1))
  geometry.clearGroups()
}

const guide = { shoot }
Object.assign(window, { guide })
