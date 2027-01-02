// The page behind covers.mjs. It plays a moment of a real map with the rules, the runners and the effects of the game, and stops the clock for the picture.
import * as THREE from 'three/webgpu'
import * as TSL from 'three/tsl'
import { silent } from '../../src/audio/index.ts'
import { createCamera } from '../../src/client/camera.ts'
import { createCast } from '../../src/client/cast.ts'
import { teamColors } from '../../src/client/palette.ts'
import { plainView } from '../../src/client/plain.ts'
import type { Preferences } from '../../src/client/preferences.ts'
import type { MapPackage, MapView, ViewFrame, ViewKit } from '../../src/map/view.ts'
import type { Frame } from '../../src/net/client.ts'
import { createEngine, type Engine, type Environment, type View } from '../../src/render/engine.ts'
import { ANGLE, ANGLE_STEPS } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { TICK, vitals } from '../../src/sim/tuning.ts'
import { Button, toolNames, type Command, type ToolName } from '../../src/sim/types.ts'
import { World } from '../../src/sim/world.ts'

type Point = [number, number, number]
/** What a runner does from a moment on, until a later entry says otherwise. */
interface Wish {
  /** Point to look at. With `aimed` it counts from the own eyes. */
  aim?: Point
  aimed?: boolean
  /** Turns instead of looking at a point: degrees per second to the left and up. */
  turn?: [number, number]
  forward?: number
  right?: number
  press?: (keyof typeof Button)[]
  tool?: ToolName
}
export interface Actor {
  at: Point
  /** Metres per second at the start. Whoever starts in the air can still jump at once. */
  speed?: Point
  tool: ToolName
  /** Side, or a colour of its own as `#rrggbb`. */
  team?: number
  color?: string
  health?: number
  shield?: number
  /** Shots left in every tool that counts them. */
  ammo?: number
  /** Seconds after the start, in order. */
  does: ({ from: number } & Wish)[]
}
interface Camera { eye: Point; at: Point; fov: number; roll?: number }
export interface Cover {
  /** The map it is taken on. */
  map: string
  /** Fields of the state of its rules. */
  state?: Record<string, number>
  /** Seconds that the machine runs before the start. */
  lead?: number
  /** Changes to the light of the map. What the bake holds of the sky and of light from walls stays. */
  light?: { sun?: Partial<Environment['sun']>; sky?: Environment['sky']; air?: Environment['air']; picture?: Environment['picture'] }
  /** Metres and degrees, `fov` from left to right. Not needed with `own`. */
  camera?: Camera
  /** More cameras for the same moment. Each gives a picture after that of `camera`. */
  cameras?: Camera[]
  /** The part of the picture that the tool keeps, measured in pictures. Where it begins from the left and from the top, and how wide it is. */
  crop?: [left: number, top: number, part: number]
  /** Width and height of the cover, if it is not 1600x900. */
  size?: string
  /** The camera counts from the middle of this runner at the moment of the picture. */
  follow?: number
  runners?: Actor[]
  /** Looks through the eyes of this runner, with hands and tool. Not for a cover. */
  own?: Actor
  /** Seconds after the start. A list gives a picture for each. */
  moment: number | number[]
  /** Items of the map stay away. */
  bare?: boolean
}

const canvas = document.querySelector('canvas')!, SEATS = 8
const read = (folder: string) => async (path: string) => {
  const answer = await fetch(folder + path)
  if (!answer.ok) throw new Error(folder + path)
  return answer.arrayBuffer()
}
const core = (path: string) => read(path.startsWith('basis/') ? '/' : '/assets/')(path)
const tick = () => new Promise(requestAnimationFrame)

let engine: Engine, pack: MapPackage, place: MapView, clock = 0
async function open({ map, light: more, own: eyes }: Cover, { width, height, ratio, colors }: { width: number; height: number; ratio: number; colors: string[] }) {
  // A picture comes out the same every time.
  Math.random = createRandom(11)
  globalThis.arena = found => { pack = found }
  const script = document.createElement('script')
  script.src = '/file/' + map
  await new Promise((done, fail) => { script.onload = done; script.onerror = fail; document.head.append(script) })
  const own = (path: string) => read(path.startsWith('surfaces/') ? '/assets/' : path.startsWith('sound/') ? `/maps/${map}/` : `/maps/${map}/assets/`)(path)
  engine = await createEngine(canvas, { load: core, map: own, quality: 'ultra', backend: 'webgpu' })
  engine.resize(width, height, ratio)
  const { light } = engine, set = light.set.bind(light)
  light.set = ({ sun, sky, air, picture, ...rest }) => set({
    ...rest, sun: { ...sun, ...more?.sun }, sky: { ...sky, ...more?.sky }, air: { ...air, ...more?.air }, picture: { ...picture, ...more?.picture },
  })
  const kit: ViewKit = {
    THREE, TSL, engine, audio: silent, level: pack.sim.level, file: own, panel: document.createElement('div'), newsLine: () => () => () => {}, still: false, team: 0, slot: 0,
    names: colors.map(() => ''), colors, plain: () => plainView(kit),
  }
  const slots = colors.map((_, i) => ({ id: String(i), name: '', bot: false, team: -1, color: '' }))
  const [view, cast] = await Promise.all([pack.view ? pack.view(kit) : kit.plain(), createCast(engine, { slots: slots as any, self: 0, colors, level: pack.sim.level })])
  place = view
  engine.first.visible = eyes !== undefined
  await engine.compile()
  return { cast, size: [engine.stats.width, engine.stats.height] }
}

/** The first seat is the one behind the camera. */
const seated = (cover: Cover) => [cover.own, ...cover.runners ?? []]
const dressed = (cover: Cover) => { const seats = seated(cover); return Array.from({ length: SEATS }, (_, i) => seats[i]?.color ?? teamColors[seats[i]?.team ?? 0]!) }
type Cast = Awaited<ReturnType<typeof open>>['cast']

/** Sets everybody in place, so the act can be played step by step from 0 seconds on. */
async function begin(cover: Cover, cast: Cast) {
  const seats = seated(cover), colors = dressed(cover)
  const { sim } = pack, preferences = { motion: true, fov: 103 } as Preferences, eyes = createCamera(0)
  const world = new World(sim, {
    teams: colors.map((_, i) => sim.teams ? seats[i]?.team ?? 0 : -1), settings: {}, random: createRandom(5), countdown: 0, active: colors.map(() => true),
  })
  Object.assign(world.rules.state, { ends: 1e9 }, cover.state)
  // The machine stands where that state has it before anybody arrives, so it does not jump under their feet.
  world.rules.machine(world.tick, world.space.machine)
  world.space.turn()
  if (cover.bare) for (const item of world.items) item.wait = 1e6
  for (const r of world.runners) { r.alive = false; r.respawnLeft = 1e6; r.y = -500 }

  const view: View = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 0, zoom: 1 }
  let { camera } = cover
  const look = () => {
    Object.assign(view, { roll: (camera?.roll ?? 0) * Math.PI / 180, fov: (camera?.fov ?? 103) * Math.PI / 180 })
    if (!camera) { Object.assign(view, eyes.update(frame, world.runners[0]!, preferences)); return }
    const r = cover.follow === undefined ? { x: 0, y: -0.9, z: 0 } : world.runners[cover.follow + 1]!, { eye, at } = camera
    const [dx, dy, dz] = at.map((v, i) => v - eye[i]!) as Point
    Object.assign(view, { x: r.x + eye[0], y: r.y + 0.9 + eye[1], z: r.z + eye[2], yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) })
  }

  const order = (actor: Actor, slot: number, seconds: number, seq: number): Command => {
    const r = world.runners[slot]!, wish: Wish = {}
    for (const { from, ...next } of actor.does) if (seconds >= from - 1e-6) Object.assign(wish, { press: [] }, next)
    let { yaw, pitch } = r
    if (wish.turn) {
      yaw = (Math.round(yaw + wish.turn[0] * Math.PI / 180 / TICK / ANGLE) % ANGLE_STEPS + ANGLE_STEPS) % ANGLE_STEPS
      pitch = Math.round(pitch + wish.turn[1] * Math.PI / 180 / TICK / ANGLE)
    } else if (wish.aim) {
      const [x, y, z] = wish.aimed ? wish.aim : [wish.aim[0] - r.x, wish.aim[1] - r.y - r.eye, wish.aim[2] - r.z]
      yaw = (Math.round(Math.atan2(-x!, -z!) / ANGLE) % ANGLE_STEPS + ANGLE_STEPS) % ANGLE_STEPS
      pitch = Math.round(Math.atan2(y!, Math.hypot(x!, z!)) / ANGLE)
    }
    return {
      seq, yaw, pitch, forward: wish.forward ?? 0, right: wish.right ?? 0, view: world.tick,
      buttons: (wish.press ?? []).reduce((sum, name) => sum | Button[name], 0), tool: wish.tool ? toolNames.indexOf(wish.tool) : -1,
    }
  }
  const lead = Math.round((cover.lead ?? 2) * TICK)
  let seq = 1
  const frame = {
    practice: true, dt: 0, liveFrom: 0, overAt: 0, outcome: null, phase: 'live', zoom: 1, spawn: null, self: world.runners[0], runners: world.runners, items: world.items,
    machine: world.space.machine, space: world.space, state: world.rules.state, targets: world.rules.targets, points: world.rules.points, teamPoints: world.rules.teamPoints, tally: world.tally, cues: [],
  } as unknown as Frame & ViewFrame
  /** Two steps of the game, and what they look like. */
  const step = async (seconds: number, drawn: boolean) => {
    const events: World['events'] = []
    for (let i = 0; i < 2; i++) {
      world.step(world.runners.map((r, slot) => r.alive ? order(seats[slot]!, slot, seconds + i / TICK, seq) : null))
      events.push(...world.events)
      seq++
    }
    clock += 2 / TICK
    Object.assign(frame, { time: clock, dt: 2 / TICK, tick: world.tick, view: world.tick, projectiles: world.projectiles, events })
    for (const event of events) { eyes.event(event, true); cast.event(event, frame); place.event?.(event, frame) }
    place.update(frame)
    look()
    cast.update(frame, view, preferences)
    if (!drawn) return
    // The bones of a body move once per tick of the browser.
    await tick()
    engine.render(view, 2 / TICK)
  }

  for (let i = 0; i < lead; i += 2) await step(-1, false)
  seats.forEach((actor, slot) => {
    if (!actor) return
    const r = world.runners[slot]!, tool = toolNames.indexOf(actor.tool), aim = actor.does[0]?.aim
    world.spawn(r)
    Object.assign(r, {
      x: actor.at[0], y: actor.at[1], z: actor.at[2], vx: actor.speed?.[0] ?? 0, vy: actor.speed?.[1] ?? 0, vz: actor.speed?.[2] ?? 0,
      tool, toolNext: tool, owned: 31, ammo: actor.ammo === undefined ? [0, 99, 400, 99, 99] : [0, 1, 1, 1, 1].map(v => v * actor.ammo!), charges: 4, safeLeft: 0, airborne: 0, jumped: false, health: actor.health ?? vitals.health, shield: actor.shield ?? 0,
    })
    if (aim) { const { yaw, pitch } = order(actor, slot, 0, 0); r.yaw = yaw; r.pitch = pitch }
  })
  return { frame, view, preferences, step, turn: (to: Cover['camera']) => { camera = to; look() }, lives: () => world.runners.slice(0, seats.length).filter((_, i) => seats[i]).map(r => [r.x, r.y, r.z, r.health].map(v => Math.round(v * 100) / 100)) }
}

async function shoot(cover: Cover, { width = 1920, height = 1080, ratio = 1, still = 48 } = {}): Promise<string[]> {
  const { cast } = await open(cover, { width, height, ratio, colors: dressed(cover) })
  const { frame, view, preferences, step, turn, lives } = await begin(cover, cast), moments = [cover.moment].flat(), pictures: string[] = []
  let seconds = 0
  for (const moment of moments) {
    while (seconds < moment - 1e-6) { await step(seconds, moment - seconds < 0.4); seconds += 2 / TICK }
    // Everything stands still now, so the smoothing gathers a clean picture.
    Object.assign(frame, { dt: 0, events: [] })
    for (const camera of [cover.camera, ...cover.cameras ?? []]) {
      turn(camera)
      // Nothing of the way here stays in it.
      engine.render({ ...view, y: view.y + 40 }, 0)
      for (let i = 0; i < still; i++) { if (i < 4 || i % 8 === 0) { cast.update(frame, view, preferences); await tick() } engine.render(view, 0) }
      pictures.push(canvas.toDataURL('image/png'))
    }
  }
  console.log(JSON.stringify(lives()))
  return pictures
}

/** What somebody sees who plays it: `count` pictures from `from` seconds on, `every` sixtieths apart. */
export interface Act { name: string; cover: Omit<Cover, 'moment'>; from: number; every: number; count: number }
/** Film strips on one sheet each, all from the same opened map. `part` is the piece of the picture that is shown: left, top, width and height from 0 to 1. */
async function film(acts: Act[], { width = 1920, height = 1080, columns = 6, tile = 320, part = [0, 0, 1, 1] } = {}): Promise<Record<string, string>> {
  const first = acts[0]!.cover as Cover, { cast } = await open(first, { width, height, ratio: 1, colors: dressed(first) }), sheets: Record<string, string> = {}
  const [left, top, wide, high] = part as [number, number, number, number], tall = Math.round(tile * (high * height) / (wide * width)), sheet = document.createElement('canvas'), pen = sheet.getContext('2d')!
  for (const { name, cover, from, every, count } of acts) {
    const { step, lives } = await begin(cover as Cover, cast)
    sheet.width = columns * tile; sheet.height = Math.ceil(count / columns) * tall
    pen.font = '13px sans-serif'
    let at = 0
    for (; at < Math.round(from * 60); at++) await step(at / 60, at / 60 > from - 0.3)
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < every; k++) await step(at++ / 60, true)
      const x = i % columns * tile, y = Math.floor(i / columns) * tall, middle = [x + (0.5 - left) / wide * tile, y + (0.5 - top) / high * tall] as const
      pen.drawImage(canvas, left * width, top * height, wide * width, high * height, x, y, tile, tall)
      pen.fillStyle = '#000a'; pen.fillRect(x, y, 48, 17)
      pen.fillStyle = '#fff'; pen.fillText(`${Math.round((at / 60 - from) * 1000)}`, x + 5, y + 13)
      if (middle[0] >= x && middle[1] >= y) { pen.fillStyle = '#0f8'; pen.fillRect(middle[0] - 1, middle[1] - 1, 3, 3) }
    }
    sheets[name] = sheet.toDataURL('image/jpeg', 0.9)
    console.log(name, JSON.stringify(lives()))
  }
  return sheets
}
Object.assign(window, { covers: { shoot, film } })
