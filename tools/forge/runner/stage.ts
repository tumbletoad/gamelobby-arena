// Runners in the real engine: every station of the scene shows one moment in both team colours, from ahead and from behind.
// node tools/capture.mjs --scene runner --camera head --camera stand --out .audit/runner/r1.png [--light coast|desert|studio]
import { Color, Mesh, PlaneGeometry, Vector3, BoxGeometry } from 'three/webgpu'
import { createThings } from '../../../src/client/firstperson/things.ts'
import type { Engine, View } from '../../../src/render/engine.ts'
import { Runners, type RunnerBody, type RunnerInput, type RunnerRig } from '../../../src/render/runner/index.ts'
import { toolNames } from '../../../src/sim/types.ts'
import { yard } from '../yard/stage.ts'

const TEAMS = ['#FF5A36', '#2F9BFF']
type Act = (r: RunnerInput, frame: number, rig: RunnerRig) => void
interface Station { frames: number; start: Partial<RunnerInput>; act?: Act }

/** The moment to show is the last of `frames` at 60 a second. */
const stations: Record<string, Station> = {
  stand: { frames: 70, start: { pitch: -0.04 } },
  run: { frames: 71, start: { vz: -8.1, tool: 1 } },
  run2: { frames: 87, start: { vz: -8.1, tool: 0 } },
  strafe: { frames: 80, start: { vx: 7, vz: -4, tool: 2 } },
  slide: { frames: 90, start: { vz: -10.5, tool: 3 }, act: (r, f) => { r.sliding = f > 50; r.eye = f > 50 ? 0.82 : 1.62 } },
  crouch: { frames: 80, start: { eye: 0.82, tool: 4 } },
  low: { frames: 86, start: { eye: 0.82, tool: 0, vz: -4 } },
  jump: { frames: 74, start: { vz: -8, tool: 2 }, act: (r, f, rig) => { if (f === 50) { rig.jump(); r.grounded = false; r.vy = 7.2 } if (!r.grounded) { r.vy -= 20.3 / 60; r.y += r.vy / 60 } } },
  ram: { frames: 58, start: { tool: 0 }, act: (_, f, rig) => { if (f === 50) rig.ramUp('air', 0) } },
  up: { frames: 60, start: { tool: 3, pitch: 1.2 } },
  down: { frames: 60, start: { tool: 1, pitch: -1.2 } },
  dead: { frames: 200, start: { vz: -5, tool: 0 }, act: (r, f, rig) => { if (f === 60) { r.alive = false; rig.die(1, 2, 3) } } },
}
const GAP = 60

type Point = [number, number, number]
/** A camera from place to place. `degrees` is the vertical field of view. */
function look(from: Point, at: Point, degrees: number): View {
  const d = new Vector3(...at).sub(new Vector3(...from))
  return { x: from[0], y: from[1], z: from[2], yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(d.y / d.length()), roll: 0, fov: 2 * Math.atan(Math.tan(degrees * Math.PI / 360) * 16 / 9), zoom: 1 }
}

async function crew(engine: Engine) {
  const { assets, materials } = engine
  const [kit, things] = await Promise.all([Runners.load(assets, materials, assets.load), createThings(engine, assets.load)])
  /** Plays a station so that it ends at (x, z). `far` is the distance that the model is drawn for. */
  return (name: string, color: string, x: number, z: number, yaw = 0, far = 0): RunnerBody => {
    const { frames, start, act } = stations[name]!, body = kit.create(new Color(color), x)
    body.carry(toolNames.map(tool => things.tool(tool)))
    const r: RunnerInput = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, eye: 1.62, grounded: true, sliding: false, water: 0, tool: 0, tether: false, tetherX: 0, tetherY: 0, tetherZ: 0, alive: true, ...start }
    const s = Math.sin(yaw), c = Math.cos(yaw), vx = r.vx * c + r.vz * s, vz = r.vz * c - r.vx * s
    Object.assign(r, { vx, vz, x: x - vx * frames / 60, z: z - vz * frames / 60 })
    for (let f = 0; f < frames; f++) { act?.(r, f, body.rig); if (r.alive) { r.x += r.vx / 60; r.z += r.vz / 60 } body.update(r, 1 / 60, far) }
    engine.scene.add(body.root)
    return body
  }
}

/** All stations on an open floor. */
export async function runner(engine: Engine) {
  const { materials } = engine, make = await crew(engine)
  const floor = new Mesh(new PlaneGeometry(2400, 400).rotateX(-Math.PI / 2), materials.lit({ color: '#6b6d6a', roughness: 0.82, name: 'floor' }))
  floor.receiveShadow = true
  engine.still.add(floor)
  const cameras: Record<string, View> = {}
  Object.entries(stations).forEach(([name, { start }], i) => {
    const x = (i - 5) * GAP, high = start.eye ? 0.62 : 0.93
    TEAMS.forEach((color, k) => make(name, color, x + (k ? 0.75 : -0.75), 0))
    cameras[name] = look([x - 1.35, high + 0.35, -3.6], [x, high, 0], 34)
    cameras[name + '_back'] = look([x + 1.6, high + 0.55, 3.5], [x, high, 0], 34)
    cameras[name + '_side'] = look([x - 4.4, high + 0.1, 0.1], [x, high, 0], 32)
  })
  const x = -5 * GAP
  Object.assign(cameras, {
    head: look([x - 1.12, 1.66, -1.05], [x - 0.75, 1.55, 0], 27), head_tide: look([x + 1.3, 1.62, -1.0], [x + 0.75, 1.55, 0], 27),
    head_side: look([x - 1.95, 1.58, -0.05], [x - 0.75, 1.53, 0], 27), head_above: look([x - 0.98, 2.12, -0.95], [x - 0.75, 1.52, 0], 27),
    head_back: look([x - 0.2, 1.72, 1.1], [x - 0.75, 1.5, 0], 27), ram_arm: look([x - 1.7, 1.25, -1.2], [x - 0.9, 1.2, -0.1], 27),
    ram_back: look([x - 0.95, 1.75, 0.55], [x - 0.78, 1.25, -0.4], 30), torso: look([x - 1.2, 1.2, -1.5], [x - 0.75, 1.15, 0], 32), legs: look([x - 1.3, 0.6, -1.7], [x - 0.75, 0.5, 0], 34),
    shoulder: look([x - 0.2, 1.55, -1.0], [x - 0.62, 1.35, 0.05], 28), thigh: look([x - 1.15, 0.85, -1.25], [x - 0.72, 0.72, -0.1], 28), elbow: look([x + 0.35, 1.3, 0.9], [x - 0.5, 1.12, 0.0], 30),
    knee: look([x + 6 * GAP - 1.9, 0.6, -0.9], [x + 6 * GAP - 0.85, 0.35, 0.1], 34), hands: look([x - 1.25, 1.45, -1.05], [x - 0.72, 1.3, -0.4], 26),
  })
  // A dark and a pale wall behind the figures show whether the outline holds.
  for (const [far, id, wall] of [[12, 0, '#8b8c86'], [15, 1, '#2c343b'], [30, 2, '#2c343b'], [30, 3, '#8b8c86']] as const) {
    const x = (Object.keys(stations).length - 5 + id) * GAP
    TEAMS.forEach((color, k) => { make('run', color, x + (k ? 1.1 : -1.1), 0, 0, far); make('stand', color, x + (k ? 3.1 : -3.1), 0.5, k ? 0.9 : -0.9, far) })
    const back = new Mesh(new BoxGeometry(24, 7, 0.5), materials.lit({ color: wall, roughness: 0.85, name: 'wall ' + wall }))
    back.position.set(x, 3.5, 3.5)
    back.castShadow = back.receiveShadow = true
    engine.still.add(back)
    cameras[`far_${id}`] = look([x, 1.62, -far], [x, 1.3, 0], 59)
    cameras[`far_${id}_zoom`] = look([x, 1.62, -far], [x, 0.98, 0], 59 * 4.4 / far)
  }
  return { cameras }
}

/** Seconds of the film. */
const FILM = 19

/** Run, stop, turn, run back, jump, slide, fire two tools, ram, throw and fall, by both teams side by side. The camera goes along. Make it with --camera film --turntable 19 --out film.mp4.
 * Two more run on and on in a place of their own, for a look at the steps: --camera side or --camera ahead, with --fps 120 for slow motion. */
export async function runnerFilm(engine: Engine) {
  const { materials } = engine, [kit, things] = await Promise.all([Runners.load(engine.assets, materials, engine.assets.load), createThings(engine, engine.assets.load)])
  // The sun stands behind the camera, which stays on one side of the pair.
  engine.light.set({
    sun: { azimuth: 318, elevation: 40, color: '#fff0dc', power: 3.2, softness: 1.6 }, sky: { brightness: 1, haze: 3, clouds: 0.6, cloudColor: '#c3ced2', streaks: 0, ground: '#55544f' },
    air: { density: 0.004, height: 24, glow: 0.3 }, picture: { exposure: 1.05, contrast: 1.04, saturation: 1.02, shadows: '#f2fbff', highlights: '#fffdf8', bloom: 0.05 }
  })
  const solid = (w: number, h: number, d: number, x: number, z: number, color: string) => {
    const box = new Mesh(new BoxGeometry(w, h, d), materials.lit({ color, roughness: 0.85, name: 'solid ' + color }))
    box.position.set(x, h / 2, z)
    box.castShadow = box.receiveShadow = true
    engine.still.add(box)
  }
  const floor = new Mesh(new PlaneGeometry(400, 400).rotateX(-Math.PI / 2), materials.lit({ color: '#7d7c76', roughness: 0.82, name: 'floor' }))
  floor.receiveShadow = true
  engine.still.add(floor)
  solid(0.5, 5.5, 90, 9, 0, '#a5a298')
  solid(90, 5.5, 0.5, 0, 26, '#a5a298')
  // Posts and slabs show speed, and whether a foot slides.
  for (let i = -8; i < 12; i++) {
    solid(0.7, i % 3 ? 0.4 : 5.5, 0.5, 8.6, i * 2, '#3f4a4d')
    const line = new Mesh(new BoxGeometry(6.4, 0.012, 0.03), materials.lit({ color: '#4a4c4a', roughness: 0.9, name: 'line' }))
    line.position.set(0, 0.004, i * 2)
    engine.still.add(line)
  }
  const crew = TEAMS.map((color, k) => {
    const body = kit.create(new Color(color), k), x = k ? 1.05 : -1.05
    body.carry(toolNames.map(tool => things.tool(tool)))
    engine.scene.add(body.root)
    const r: RunnerInput = { x, y: 0, z: 9, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: -0.03, eye: 1.62, grounded: true, sliding: false, water: 0, tool: 0, tether: false, tetherX: 0, tetherY: 0, tetherZ: 0, alive: true }
    return { body, r, late: k * 0.22, frame: 0 }
  })
  const dt = 1 / 60
  /** One tick of the play: `t` is the time of this runner. */
  const tick = (r: RunnerInput, rig: RunnerRig, t: number, way: number) => {
    const at = (s: number) => t >= s && t < s + dt, during = (a: number, b: number) => t >= a && t < b
    const to = (vx: number, vz: number, k = 60) => { const dx = vx - r.vx, dz = vz - r.vz, d = Math.hypot(dx, dz), m = Math.min(1, k * dt / (d || 1)); r.vx += dx * m; r.vz += dz * m }
    if (r.alive && r.grounded && !r.sliding) to(during(8.6, 9.3) ? 5.5 : during(9.3, 10) ? -5.5 : 0, during(1, 2.9) ? -8.1 : during(4.2, 5) || during(5.6, 7.4) ? 8.1 : 0)
    // Turn round after the stop, and back after the slide.
    if (during(3.3, 3.8)) r.yaw += Math.PI / 0.5 * dt
    if (during(7.6, 8.1)) r.yaw -= Math.PI / 0.5 * dt
    if (at(5)) { rig.jump(); r.grounded = false; r.vy = 7.2 }
    if (!r.grounded) { r.vy -= 20.3 * dt; r.y += r.vy * dt; if (r.y <= 0) { r.y = 0; r.grounded = true; rig.land(-r.vy); r.vy = 0 } }
    r.sliding = during(6.2, 7.0)
    if (at(6.2)) r.vz = 11
    if (r.sliding) r.vz -= 3.2 * dt
    const low = r.sliding || during(13.4, 14.4)
    r.eye += Math.max(-dt * 6, Math.min(dt * 6, (low ? 0.82 : 1.62) - r.eye))
    if (during(8.6, 11.2) && Math.floor(t / 0.14) !== Math.floor((t - dt) / 0.14) && !during(9.9, 10.1)) rig.fire(0)
    if (at(11.2)) r.tool = 1
    if (at(12) || at(12.8)) rig.fire(1)
    if (during(13.4, 14.4)) r.pitch = Math.sin((t - 13.4) * 6.28) * 0.6
    if (at(14.7)) rig.ramUp('air', 0)
    if (at(15.5)) rig.throw()
    if (at(16.3)) rig.hit(0.2 * way, 1, 70)
    if (at(16.6)) { r.alive = false; rig.die(1.5 * way, 2.5, 4) }
    if (r.alive) { r.x += r.vx * dt; r.z += r.vz * dt }
  }
  // The pair that only runs. One is a step ahead of the other, so both show from the side.
  const lane = 80, pair = TEAMS.map((color, k) => {
    const body = kit.create(new Color(color), k)
    body.carry(toolNames.map(tool => things.tool(tool)))
    engine.scene.add(body.root)
    const r: RunnerInput = { x: lane + (k ? 0.75 : -0.75), y: 0, z: k ? -1 : 1, vx: 0, vy: 0, vz: -8.1, yaw: 0, pitch: 0, eye: 1.62, grounded: true, sliding: false, water: 0, tool: k, tether: false, tetherX: 0, tetherY: 0, tetherZ: 0, alive: true }
    for (let i = 0; i < 90 + k * 8; i++) { r.z -= 8.1 / 60; body.rig.update(r, 1 / 60) }
    r.z = k ? -1 : 1
    return { body, r }
  })
  for (let i = -60; i < 6; i++) {
    const line = new Mesh(new BoxGeometry(5, 0.012, 0.03), materials.lit({ color: '#4a4c4a', roughness: 0.9, name: 'line' }))
    line.position.set(lane, 0.004, i)
    engine.still.add(line)
  }
  const side = look([lane - 5, 1.1, 0], [lane, 0.95, 0], 34), ahead = look([lane, 1.45, -6.5], [lane, 0.95, 0], 28)
  const film = look([-4, 1.6, 5], [0, 1, 9], 40), eye = new Vector3(-4.5, 1.5, 4.5), at = new Vector3(0, 0.95, 8)
  let now = 0
  /** Places of the camera around the pair by time: seconds, right, up, ahead (towards -z), and the field of view. */
  const path = [[0, -2.6, 1.5, 4.4, 40], [1, -4.6, 1.25, 1.8, 42], [2.9, -4.4, 1.3, 1.2, 42], [4.2, -3.4, 1.5, 3.4, 42], [5, -5.4, 1.2, -1.5, 46], [6.4, -5.2, 0.95, -2.4, 42], [7.8, -3.2, 1.4, 3.0, 40], [10, -2.2, 1.5, 4.4, 38], [12, -1.8, 1.5, 3.9, 38], [14.5, -2.6, 1.4, 3.6, 38], [16.4, -1.6, 1.6, 4.4, 40], [FILM, -1.8, 2.2, 3.8, 40]]
  return { cameras: { film, side, ahead }, update(time: number, passed: number) {
    if (!passed) return
    for (const { body, r } of pair) { r.z -= 8.1 * passed; body.update(r, passed, 4) }
    const gone = (pair[0]!.r.z + pair[1]!.r.z) / 2
    Object.assign(side, look([lane - 5, 1.1, gone], [lane, 0.95, gone], 34)); Object.assign(ahead, look([lane, 1.45, gone - 6.5], [lane, 0.95, gone], 28))
    for (now += passed; crew[0]!.frame * dt < now;) for (const [k, one] of crew.entries()) {
      tick(one.r, one.body.rig, one.frame++ * dt - one.late, k ? 1 : -1)
      one.body.update(one.r, dt, 4)
    }
    let i = 0
    while (i < path.length - 2 && path[i + 1]![0]! < now) i++
    const [a, b] = [path[i]!, path[i + 1]!], u = Math.min(1, (now - a[0]!) / (b[0]! - a[0]!)), s = u * u * (3 - 2 * u), of = (k: number) => a[k]! + (b[k]! - a[k]!) * s
    const x = (crew[0]!.r.x + crew[1]!.r.x) / 2, z = (crew[0]!.r.z + crew[1]!.r.z) / 2
    at.set(x, 0.95 + Math.max(crew[0]!.r.y, crew[1]!.r.y) * 0.75, z)
    eye.set(x + of(1), of(2), z - of(3))
    // The lens opens when one of them would leave the picture.
    const wide = Math.max(...crew.map(({ r }) => { const a = Math.atan2(r.x - eye.x, r.z - eye.z) - Math.atan2(at.x - eye.x, at.z - eye.z); return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) + 0.9 / Math.hypot(r.x - eye.x, r.z - eye.z) }))
    Object.assign(film, look([eye.x, eye.y, eye.z], [at.x, at.y, at.z], Math.max(of(4), Math.min(75, 2 * Math.atan(Math.tan(Math.min(wide, 1.2)) * 9 / 16) * 180 / Math.PI))))
  } }
}

/** Both teams in the yard, in the sun, in the shade and by a lamp. Needs STAGE_ASSETS, see tools/forge/yard/stage.ts. */
export async function runnerYard(engine: Engine) {
  const { cameras } = await yard(engine), make = await crew(engine), [ember, tide] = TEAMS as [string, string]
  make('stand', ember, 1.2, -5.6, 2.6); make('stand', tide, 2.7, -5.2, 3.5)
  make('stand', ember, -8.9, -8.3, 3.4); make('low', tide, -7.3, -8.2, 2.9)
  make('run', ember, -1.2, -2.2, -2.4, 14); make('run', tide, 4.6, -3.4, 2.2, 14)
  return { cameras: {
    ...cameras,
    sun: look([2.9, 1.5, -1.9], [1.95, 0.98, -5.4], 36), sun_back: look([0.4, 1.7, -8.8], [1.95, 0.95, -5.4], 36), sun_head: look([1.9, 1.7, -4.45], [1.2, 1.55, -5.6], 27),
    shade: look([-7.4, 1.5, -4.6], [-8.1, 0.9, -8.2], 38), shade_head: look([-8.75, 1.65, -7.2], [-8.9, 1.55, -8.3], 28),
    middle: look([6.2, 1.62, 5.4], [0.9, 1.0, -4.4], 50), far: cameras.court!,
  } }
}
