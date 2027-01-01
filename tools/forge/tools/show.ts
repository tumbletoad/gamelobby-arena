// The page behind show.mjs. It runs the real first-person module in the real engine, with a runner that follows a script.
import { Box3, Color, Group, Vector3 } from 'three/webgpu'
import { createFirstPerson, type FirstPerson } from '../../../src/client/firstperson/index.ts'
import { dress, eyeLight } from '../../../src/client/firstperson/models.ts'
import { createThings, type Lying, type Things } from '../../../src/client/firstperson/things.ts'
import { ANGLE } from '../../../src/sim/math.ts'
import { createRunner, equip } from '../../../src/sim/runner.ts'
import { TICK } from '../../../src/sim/tuning.ts'
import { toolNames } from '../../../src/sim/types.ts'
import { createEngine, type Engine, type View } from '../../../src/render/engine.ts'
import { Runners } from '../../../src/render/runner/index.ts'
import type { Frame } from '../../../src/net/client.ts'
import type { ItemKind } from '../../../src/map/contract.ts'
import { lights } from '../../stage/lights.ts'
import { corner } from '../../stage/corner.ts'
import { greybox } from '../../stage/greybox.ts'
import { place as baked } from '../../stage/place.ts'
import { yard } from '../yard/stage.ts'

export interface Shot {
  tool: number
  /** Seconds before the picture at which things happen. */
  events?: { at: number; type: string; [key: string]: unknown }[]
  /** Fields of the runner during the shot. */
  runner?: Record<string, unknown>
  view?: Partial<View>
  /** Turn in radians per second. */
  turn?: [number, number]
  camera?: string
  /** Pictures at these seconds after the first event instead of one. */
  frames?: number
  step?: number
  things?: { kind: ItemKind | 'tool' | 'charge'; name?: string; at: [number, number, number]; turn?: number; left?: number }[]
  /** Others with a tool in their hands. `yaw` is where they look, `moves` are further fields of the rig, such as `vz` or `grounded`. */
  runners?: { tool: string; at: [number, number, number]; yaw: number; pitch?: number; color?: string; moves?: Record<string, unknown> }[]
  /** The detailed tool alone in the place, for a portrait. Turned about its middle by yaw, pitch and roll. */
  portrait?: { tool: string; at: [number, number, number]; turn: [number, number, number] }
  hide?: boolean
  /** Leaves the picture before in the smoothing, to look for traces of what moved away. */
  keep?: boolean
}

let engine: Engine, person: FirstPerson, things: Things, crew: Runners, cameras: Record<string, View> = {}
const canvas = document.querySelector('canvas')!
const read = async (path: string) => {
  const answer = await fetch('/' + (path.startsWith('basis/') ? path : 'assets/' + path))
  if (!answer.ok) throw new Error(path)
  return answer.arrayBuffer()
}
const self = createRunner(0, -1)
equip(self)
const base = { self, runners: [self], dt: 1 / 120, time: 0, phase: 'live' } as unknown as Frame

async function open({ width, height, scene, light, webgl, items }: { width: number; height: number; scene: string; light?: string; webgl: boolean; items: boolean }) {
  engine = await createEngine(canvas, { load: read, quality: 'ultra', backend: webgl ? 'webgl2' : 'webgpu' })
  engine.resize(width, height, 1)
  const place = await { greybox, corner, place: baked, yard }[scene]!(engine)
  cameras = place.cameras
  if (light) engine.light.set(lights[light]!)
  person = await createFirstPerson(engine, { load: read, self: 0, color: '#c7cfd2' })
  if (items) [things, crew] = await Promise.all([createThings(engine, read), Runners.load(engine.assets, engine.materials, read)])
  await engine.compile()
  return { cameras, backend: engine.stats.backend }
}

const placed: { thing?: Lying; root: any; left: number }[] = []
async function shoot(shot: Shot, type = 'image/png'): Promise<string[]> {
  for (const { root } of placed.splice(0)) root.removeFromParent()
  const view: View = { ...cameras[shot.camera ?? Object.keys(cameras)[0]!]!, ...shot.view }
  // The things turn to the eye of the last picture.
  engine.light.air.eye.value.set(view.x, view.y, view.z)
  for (const { kind, name, at, turn = 0, left = 0 } of shot.things ?? []) {
    const thing = kind === 'tool' || kind === 'charge' ? undefined : things.lay([{ kind, at, seed: turn }]), root = thing?.root ?? (kind === 'tool' ? things.tool(name as any) : things.charge())
    if (!thing) { root.position.set(...at); root.rotation.y = turn }
    engine.scene.add(root)
    thing?.update(0, [{ wait: left * TICK }]); thing?.update(1, [{ wait: left * TICK }])
    placed.push({ thing, root, left })
  }
  for (const { tool, at: [x, y, z], yaw, pitch = 0, color = '#ff5a36', moves } of shot.runners ?? []) {
    const body = crew.create(new Color(color), placed.length)
    body.carry(toolNames.map(name => things.tool(name)))
    engine.scene.add(body.root)
    const input = { x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch, eye: 1.62, grounded: true, sliding: false, water: 0, tool: toolNames.indexOf(tool as any), tether: false, tetherX: 0, tetherY: 0, tetherZ: 0, alive: true, ...moves }
    const far = Math.hypot(x - view.x, y - view.y, z - view.z) * Math.tan(view.fov / 2) * 9 / 16 / view.zoom / Math.tan(Math.PI / 6)
    for (let i = 0; i < 90; i++) body.update(input, 1 / 60, far)
    placed.push({ root: body.root, left: 0 })
  }
  if (shot.portrait) {
    const { tool, at, turn } = shot.portrait, root = new Group(), model = (await engine.assets.model(await read(`tools/${tool}.glb`))).scene.getObjectByName('hands')!
    dress(engine, model)
    eyeLight(engine, model)
    model.traverse(node => { node.castShadow = node.receiveShadow = true })
    new Box3().setFromObject(model).getCenter(model.position).negate()
    root.add(model)
    root.position.set(...at)
    root.rotation.set(turn[1], turn[0], turn[2], 'YXZ')
    engine.scene.add(root)
    placed.push({ root, left: 0 })
  }
  Object.assign(self, { tool: shot.tool, toolNext: shot.tool, vx: 0, vy: 0, vz: 0, grounded: true, sliding: false, tether: false, held: 0, alive: false, toolAltWait: 0, ammo: [0, 9, 110, 6, 5], charges: 2 })
  const events = [...shot.events ?? []].sort((a, b) => b.at - a.at), dt = 1 / 120
  const start = Math.max(1.2, ...events.map(e => e.at + 0.6)), pictures: string[] = [], frames = shot.frames ?? 1, step = shot.step ?? 1 / 60
  let time = -start, next = 0, taken = 0
  self.alive = false
  person.update({ ...base, dt }, view, { motion: true })
  self.alive = !shot.hide
  // A jump of the camera, so nothing of the last picture stays in the smoothing.
  if (!shot.keep) engine.render({ ...view, y: view.y + 40 }, dt)
  while (taken < frames) {
    time += dt
    if (time > -0.5 || !events.length) Object.assign(self, shot.runner)
    while (next < events.length && time >= -events[next]!.at - 1e-6) {
      const { at, ...e } = events[next++]!
      if (e.type === 'set') Object.assign(self, e.runner)
      else person.event({ tick: 0, slot: 0, ...e } as any)
    }
    if (self.toolAltWait > 0) self.toolAltWait--
    if (shot.turn) { view.yaw += shot.turn[0] * dt; view.pitch += shot.turn[1] * dt }
    self.yaw = view.yaw / ANGLE
    person.update({ ...base, dt, time }, view, { motion: true })
    // Temporal smoothing needs a little history. Before that only the hands are worked out.
    if (time > -0.12) {
      const due = time >= taken * step - 1e-6
      // The renderer moves the bones of a skinned mesh once per frame of the browser.
      await new Promise(requestAnimationFrame)
      if (frames > 1) for (const { thing, left } of placed) thing?.update(2 + time, [{ wait: left * TICK }])
      engine.render(view, dt)
      if (due) { taken++; if (frames === 1 && !shot.turn && !shot.events) for (let i = 0; i < 30; i++) engine.render(view, 0); pictures.push(canvas.toDataURL(type, 0.95)) }
    }
  }
  return pictures
}
const muzzle = () => person.muzzle(new Vector3()).toArray()
Object.assign(window, { show: { open, shoot, muzzle, names: toolNames, tick: TICK } })
