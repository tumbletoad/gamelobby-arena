// The page behind tools/capture.mjs. It shows a model or a scene in the real engine and answers `window.stage`.
import { AnimationMixer, Box3, Mesh, PlaneGeometry, Vector3, type Object3D } from 'three/webgpu'
import { createEngine, type Engine, type Quality, type View } from '../../src/render/engine.ts'
import { clock, type Clock } from './clock.ts'
import { lights } from './lights.ts'
import { scenes } from './scenes.ts'

export interface StageRequest {
  glb?: string
  scene?: string
  light?: string
  webgl: boolean
  quality: Quality
  curve?: 'arena' | 'agx' | 'neutral'
  width: number
  height: number
  ground: boolean
  clip?: string
  time?: number
}
/** A camera around the subject in degrees, or a named one of the scene. `fov` is vertical, in degrees. */
export interface Shot { azimuth: number; elevation: number; distance: number; fov: number; target?: [number, number, number]; camera?: string }

const canvas = document.querySelector('canvas')!
let engine: Engine, watch: Clock | undefined, subject: Object3D | undefined, mixer: AnimationMixer | undefined
let cameras: Record<string, View> = {}
let animate: ((time: number, dt: number) => void) | undefined
let bounds = new Box3()

async function open(request: StageRequest) {
  engine = await createEngine(canvas, { load: path => read(path.startsWith('basis/') ? path : 'assets/' + path), quality: request.quality, backend: request.webgl ? 'webgl2' : 'webgpu', curve: request.curve })
  engine.resize(request.width, request.height, 1)
  if (request.scene) {
    const make = scenes[request.scene]
    if (!make) throw new Error(`No scene "${request.scene}". There are: ${Object.keys(scenes).join(', ')}`)
    const scene = await make(engine)
    cameras = scene.cameras
    animate = scene.update
    if (request.light) engine.light.set(lights[request.light]!)
    subject = engine.still
    bounds.setFromObject(engine.still)
  } else {
    engine.light.set(lights[request.light ?? 'coast'] ?? lights.coast!)
    const { scene, animations } = await engine.assets.model(await read('file/' + request.glb))
    subject = scene
    engine.materials.adopt(scene)
    if (request.clip !== undefined && animations.length) {
      mixer = new AnimationMixer(scene)
      mixer.clipAction(animations.find(clip => clip.name === request.clip) ?? animations[Number(request.clip) || 0]!).play()
      mixer.setTime(request.time ?? 0)
    }
    ;(mixer ? engine.scene : engine.still).add(scene)
    scene.updateMatrixWorld(true)
    bounds = new Box3().setFromObject(scene, true)
    if (request.ground) {
      const radius = bounds.getSize(new Vector3()).length() / 2
      const floor = new Mesh(new PlaneGeometry(radius * 80, radius * 80).rotateX(-Math.PI / 2), engine.materials.lit({ color: '#6d6f6e', roughness: 0.85, name: 'floor' }))
      floor.position.y = bounds.min.y
      engine.still.add(floor)
    }
  }
  const began = performance.now()
  await engine.compile()
  return { ...describe(), compiled: Math.round(performance.now() - began), cameras: Object.keys(cameras) }
}

function describe() {
  let triangles = 0, meshes = 0
  const materials = new Set<string>()
  subject?.traverse(object => {
    if (!(object instanceof Mesh)) return
    meshes++
    triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3
    for (const material of [object.material].flat()) materials.add(material.name || material.uuid)
  })
  return { backend: engine.stats.backend, size: bounds.getSize(new Vector3()).toArray().map(value => Math.round(value * 1000) / 1000), triangles, meshes, materials: materials.size }
}

function viewOf(shot: Shot): View {
  const named = shot.camera === undefined ? undefined : cameras[shot.camera]
  if (named) return named
  if (shot.camera !== undefined) throw new Error(`No camera "${shot.camera}". There are: ${Object.keys(cameras).join(', ')}`)
  const target = shot.target ? new Vector3(...shot.target) : bounds.getCenter(new Vector3())
  const radius = bounds.getSize(new Vector3()).length() / 2 || 1
  const distance = radius / Math.sin(shot.fov * Math.PI / 360) * shot.distance
  const yaw = Math.PI - shot.azimuth * Math.PI / 180, pitch = -shot.elevation * Math.PI / 180
  return {
    x: target.x + Math.sin(yaw) * Math.cos(pitch) * distance, y: target.y - Math.sin(pitch) * distance, z: target.z + Math.cos(yaw) * Math.cos(pitch) * distance,
    yaw, pitch, roll: 0, fov: 2 * Math.atan(Math.tan(shot.fov * Math.PI / 360) * 16 / 9), zoom: 1
  }
}

/** Draws one shot and returns the picture as a data URL. `frames` lets temporal smoothing settle. */
async function shoot(shot: Shot, { type = 'image/png', time, dt = 1 / 60, frames = 40 }: { type?: string; time?: number; dt?: number; frames?: number } = {}) {
  const view = viewOf(shot)
  if (time !== undefined) mixer?.setTime(time)
  for (let frame = 0; frame < frames; frame++) {
    animate?.(time ?? 0, frame ? 0 : dt)
    engine.render(view, frame ? 0 : dt)
  }
  return canvas.toDataURL(type, 0.95)
}

/** Draws one view for a while, so the card runs at full clock, and returns milliseconds. */
async function measure(shot: Shot, seconds: number) {
  const view = viewOf(shot), gpu: number[] = [], cpu: number[] = [], times = watch ??= clock(engine)
  times.whole = true
  const start = performance.now(), end = start + seconds * 1000
  for (let time = 0; performance.now() < end; time += 1 / 120) {
    // The last third times every part apart.
    times.apart = performance.now() > start + seconds * 667
    animate?.(time, 1 / 120)
    engine.render({ ...view, yaw: view.yaw + Math.sin(time * 2) * 0.1 }, 1 / 120)
    // A whole picture at a time, as in play.
    await new Promise(done => { const { port1, port2 } = new MessageChannel(); port1.onmessage = done; port2.postMessage(0) })
    if (times.gpu !== null && !times.apart) gpu.push(times.gpu)
    if (!times.apart) cpu.push(engine.stats.cpu)
  }
  const middle = (list: number[]) => { const late = list.slice(list.length >> 1).sort((a, b) => a - b); return late.length ? Math.round(late[late.length >> 1]! * 1000) / 1000 : null }
  times.whole = times.apart = false
  const { drawCalls, triangles, width, height, quality } = engine.stats
  const parts = Object.fromEntries(Object.entries(times.parts).map(([name, value]) => [name, Math.round(value * 1000) / 1000]))
  return { frames: cpu.length, gpu: middle(gpu), cpu: middle(cpu), drawCalls, triangles, width, height, quality, parts }
}

async function read(path: string) {
  const response = await fetch('/' + path)
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  return response.arrayBuffer()
}

const stage = { open, shoot, measure, engine: () => engine }
export type Stage = typeof stage
Object.assign(window, { stage })
