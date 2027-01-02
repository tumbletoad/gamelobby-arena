// Plays every effect through the real simulation, in front of a bright and a dark wall, with runners of the right size beside it.
// tools/stage/strips.mjs turns the acts into film strips.
import { DataUtils, Mesh, PlaneGeometry, Vector3, type Object3D, type SkinnedMesh } from 'three/webgpu'
import { createCast } from '../../src/client/cast.ts'
import { createCamera } from '../../src/client/camera.ts'
import { armour, teamColors, wear } from '../../src/client/palette.ts'
import type { Preferences } from '../../src/client/preferences.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { MapSim, Target } from '../../src/map/contract.ts'
import type { Frame } from '../../src/net/client.ts'
import type { Engine, View } from '../../src/render/engine.ts'
import type { Light } from '../../src/render/light/rig.ts'
import { Volume } from '../../src/render/light/volume.ts'
import { ANGLE, ANGLE_STEPS } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import type { Surface } from '../../src/sim/solids.ts'
import { vitals } from '../../src/sim/tuning.ts'
import { Button, Tool, type Command, type Runner } from '../../src/sim/types.ts'
import { World } from '../../src/sim/world.ts'
import { clock as stopwatch } from './clock.ts'
import { lights } from './lights.ts'
import type { StageScene } from './scenes.ts'

const surfaces: Surface[] = ['concrete', 'tile', 'iron', 'grate', 'stone', 'sand', 'wood', 'glass', 'rubber']
/** Middle of each bay. The bright one is tiled, the dark one is made of iron and rubber. */
const bays = { bright: -11, dark: 11 } as const
export type Bay = keyof typeof bays
/** The wall of nine surfaces and the pool stand further back. */
const row = { x: -9, z: 70 }, pool = { x: 0, z: 110 }

function level() {
  const b = new LevelBuilder()
  for (const [bay, x] of Object.entries(bays) as [Bay, number][]) {
    const wall: Surface = bay === 'bright' ? 'tile' : 'iron', floor: Surface = bay === 'bright' ? 'concrete' : 'rubber'
    b.box([x - 10.5, -1, -1], [x + 10.5, 0, 50], { surface: floor })
    b.box([x - 10.5, 0, -1], [x + 10.5, 9, 0], { surface: wall })
    b.box([x - 10.5, 0, 0], [x - 10, 6, 50], { surface: wall })
    b.box([x + 10, 0, 0], [x + 10.5, 6, 50], { surface: wall })
  }
  surfaces.forEach((surface, i) => {
    const x = row.x + i * 2
    b.box([x - 1, 0, row.z - 0.5], [x + 1, 4, row.z], { surface })
    b.box([x - 1, -1, row.z], [x + 1, 0, row.z + 12], { surface })
  })
  b.box([-14, -4, pool.z - 8], [14, -3, pool.z + 10], { surface: 'tile' })
  b.box([-14, -3, pool.z - 8.5], [14, 4, pool.z - 8], { surface: 'tile' })
  b.box([-14, -3, pool.z + 3], [14, -0.9, pool.z + 10], { surface: 'concrete' })
  b.water('pool', [-14, -4, pool.z - 8], [14, 0, pool.z + 10])
  b.spawn([0, 0, 200], 0)
  b.box([-20, -1, 180], [20, 0, 210])
  for (const x of Object.values(bays)) b.item('piledriver', [x, 0, 34])
  return b.finish(-30)
}

const targets: Target[] = Object.values(bays).map((x, id) => ({ id, x: x + 0, y: 1.4, z: 20, radius: 0.5 }))
const map: MapSim = {
  id: 'stage', teams: 0, level: level(),
  rules: ({ slots }) => ({
    state: {}, fields: {}, points: Array(slots).fill(0), teamPoints: [], targets,
    machine(_, out) { out.water[0] = -0.45 },
    step() {}, outcome: () => null, goals: () => [], respawn: () => 1e6
  })
}

const RUNNERS = 10, ACTOR = 1, WITNESS = 9
/** Who is hit. Three more of them wear the colours of the teams and the lightest one. */
const victims = { sky: 2, ember: 6, tide: 7, ivory: 8 } as const
export type Victim = keyof typeof victims
let victim: number = victims.sky
type Point = [number, number, number]

/** What a runner does during one step. Angles come from `at`, the point it aims at. */
interface Order { at?: Point; yaw?: number; pitch?: number; buttons?: number; tool?: number; forward?: number; right?: number }
interface Act {
  /** Seconds of the eight pictures after the start. */
  at: readonly number[]
  /** Steps that run before the clock starts, for tools that have to be drawn. */
  lead?: number
  /** Where the effect happens, relative to the bay. The cameras look there. */
  middle: Point
  /** Direction from the middle to the camera, in degrees from +Z, and above the horizon. */
  from?: [number, number]
  /** Played by the own runner, seen through its eyes. */
  first?: boolean
  zoom?: number
  /** Metres of the nearest camera. 3 by default. */
  near?: number
  /** Stands somewhere else than in the bays. */
  place?: Point
  set(stand: (slot: number, x: number, y: number, z: number, more?: Partial<Runner>) => Runner, world: World, at: Point): void
  /** Orders by slot, for a step after the start. */
  act(step: number, at: Point, world: World): Record<number, Order>
}

const every = (from: number, gap: number, count = 8) => Array.from({ length: count }, (_, i) => from + i * gap)
const own = (tool: number): Partial<Runner> => ({ tool, toolNext: tool, owned: 31, ammo: [0, 99, 400, 99, 99], charges: 4 })
/** The tool of a scene: who, and what is pressed when. */
const press = (button: number, from: number, to = from + 1) => (step: number) => step >= from && step < to ? button : 0

/** Shoots the wall from the side, so that shot, trail and impact are all on the picture. */
const shoots = (tool: number, button: number, at: readonly number[], hold = 1, more: Partial<Act> = {}): Act => ({
  at, middle: [0, 1.5, 0.4], from: [28, 6],
  set(stand, _, [x, y, z]) { stand(ACTOR, x - 3, y, z + 6, own(tool)) },
  act: (step, [x, y, z]) => ({ [ACTOR]: { at: [x, y + 1.5, z], buttons: press(button, 0, hold)(step) } }), ...more
})
const looks = (tool: number, button: number, at: readonly number[], hold = 1, more: Partial<Act> = {}): Act => ({
  at, middle: [0, 1.5, 0], first: true, lead: 50,
  set(stand, _, [x, y, z]) { stand(0, x, y, z + 7, own(tool)) },
  act: (step, [x, y, z]) => ({ 0: { at: [x - 0.6, y + 1.5, z], buttons: press(button, 0, hold)(step) } }), ...more
})
/** One runner is hit by another, who stands beside the camera. */
const wounds = (tool: number, button: number, at: readonly number[], hold = 1, more: Partial<Runner> = {}, act: Partial<Act> = {}): Act => ({
  at, middle: [0, 1.1, 3], from: [20, 4],
  set(stand, _, [x, y, z]) { stand(ACTOR, x - 2.5, y, z + 9, own(tool)); stand(victim, x, y, z + 3, { yaw: Math.round(ANGLE_STEPS / 2), ...more }) },
  act: (step, [x, y, z]) => ({ [ACTOR]: { at: [x, y + 1.15, z + 3], buttons: press(button, 0, hold)(step) }, [victim]: { yaw: Math.PI } }), ...act
})
const pushes = (set: Act['set'], more: Partial<Act> = {}): Act => ({
  at: every(0.008, 0.03), near: 4.5, middle: [0, 1.4, 6], from: [80, 8], set,
  act: (step, [x, y, z]) => ({ [ACTOR]: { at: [x, y + 1.6, z], buttons: press(Button.ram, 0)(step) } }), ...more
})

/** A runner who steps to the side and turns a full round per second while firing. What belongs to the mouth of the tool may not stay behind. */
const GO = 24
const strafe = (button: number) => (step: number): Order => ({
  yaw: 1.6 - (step < 1e4 ? step : 0) * 0.05, pitch: Math.sin(step * 0.2) * 0.12, right: 1, buttons: step >= GO && step < 1e4 && (step === GO || button === Button.fire) ? button : 0
})
const after = every((GO + 2) / 120, 1 / 60)
const strafes = (tool: number, button: number): Act => ({
  at: after, middle: [0, 1.5, 0], first: true, lead: 50,
  set(stand, _, [x, y, z]) { stand(0, x - 2, y, z + 9, own(tool)) }, act: step => ({ 0: strafe(button)(step) })
})
/** The same, seen by somebody who stands beside it. */
const seen = (tool: number, button: number): Act => ({
  at: after, middle: [0.4, 1.5, 5.4], from: [-85, 3], near: 2.4,
  set(stand, _, [x, y, z]) { stand(ACTOR, x - 1, y, z + 6, own(tool)) }, act: step => ({ [ACTOR]: strafe(button)(step) })
})

export const acts: Record<string, Act> = {
  ...Object.fromEntries((['riveter', 'breaker', 'arc', 'piledriver', 'plumbline'] as const).flatMap(name => [[name + '-strafe', strafes(Tool[name], Button.fire)], [name + '-strafe-seen', seen(Tool[name], Button.fire)]])),
  'rivet-strafe': strafes(Tool.riveter, Button.alt), 'puck-strafe': strafes(Tool.breaker, Button.alt),
  riveter: shoots(Tool.riveter, Button.fire, [0.012, 0.03, 0.055, 0.085, 0.14, 0.2, 0.5, 1.4], 40),
  'riveter-first': looks(Tool.riveter, Button.fire, every(0.01, 0.022), 100),
  'riveter-hit': wounds(Tool.riveter, Button.fire, [0.012, 0.03, 0.055, 0.085, 0.14, 0.2, 0.28, 0.4], 40),
  rivet: shoots(Tool.riveter, Button.alt, [0.01, 0.05, 0.1, 0.17, 0.2, 0.25, 0.29, 0.5]),
  'rivet-first': looks(Tool.riveter, Button.alt, [0.01, 0.03, 0.08, 0.14, 0.2, 0.26, 0.3, 0.5]),
  breaker: shoots(Tool.breaker, Button.fire, [0.01, 0.03, 0.05, 0.08, 0.11, 0.16, 0.3, 0.8]),
  'breaker-first': looks(Tool.breaker, Button.fire, [0.01, 0.025, 0.045, 0.07, 0.1, 0.15, 0.25, 0.5]),
  'breaker-hit': wounds(Tool.breaker, Button.fire, [0.01, 0.03, 0.05, 0.08, 0.11, 0.16, 0.3, 0.6]),
  puck: shoots(Tool.breaker, Button.alt, [0.01, 0.05, 0.1, 0.16, 0.2, 0.26, 0.4, 0.8]),
  arc: shoots(Tool.arc, Button.fire, every(0.02, 0.035), 200),
  'arc-first': looks(Tool.arc, Button.fire, every(0.02, 0.035), 200),
  'arc-hit': wounds(Tool.arc, Button.fire, every(0.02, 0.06), 200),
  tether: shoots(Tool.arc, Button.alt, every(0.01, 0.07), 200, {
    middle: [0, 3.5, 3], from: [70, 4], act: (step, [x, y, z]) => ({ [ACTOR]: { at: [x, y + 6.5, z], buttons: step < 80 ? Button.alt : 0 } })
  }),
  'tether-first': looks(Tool.arc, Button.alt, every(0.01, 0.06), 200, { act: (_, [x, y, z]) => ({ 0: { at: [x, y + 5, z], buttons: Button.alt } }) }),
  piledriver: shoots(Tool.piledriver, Button.fire, [0.05, 0.15, 0.225, 0.245, 0.27, 0.31, 0.42, 0.75], 1, { near: 6 }),
  'piledriver-first': looks(Tool.piledriver, Button.fire, [0.01, 0.05, 0.15, 0.25, 0.27, 0.3, 0.4, 0.8]),
  'piledriver-floor': shoots(Tool.piledriver, Button.fire, [0.05, 0.13, 0.18, 0.2, 0.23, 0.28, 0.42, 0.8], 1, {
    near: 6, middle: [0, 0.8, 4], act: (step, [x, y, z]) => ({ [ACTOR]: { at: [x, y, z + 3], buttons: step < 1 ? Button.fire : 0 } })
  }),
  airburst: shoots(Tool.piledriver, Button.fire, [0.13, 0.142, 0.155, 0.175, 0.21, 0.28, 0.4, 0.8], 1, {
    near: 6, middle: [-2, 1.6, 4], from: [50, 6], act: (step, [x, y, z]) => ({ [ACTOR]: { at: [x, y + 2, z], buttons: step < 1 ? Button.fire : step === 14 ? Button.alt : 0 } })
  }),
  plumbline: shoots(Tool.plumbline, Button.fire, [0.01, 0.04, 0.1, 0.2, 0.35, 0.48, 0.57, 0.7]),
  'plumbline-first': looks(Tool.plumbline, Button.fire, [0.01, 0.04, 0.1, 0.2, 0.35, 0.48, 0.57, 0.7]),
  /** What the victim sees of the line. */
  'plumbline-back': { ...looks(Tool.plumbline, Button.fire, [0.01, 0.04, 0.1, 0.2, 0.35, 0.48, 0.57, 0.7]),
    set(stand, _, [x, y, z]) { stand(0, x, y, z + 2); stand(ACTOR, x - 4, y, z + 40, own(Tool.plumbline)) },
    act: (step, [x, y, z]) => ({ 0: { at: [x - 4, y + 2, z + 40] }, [ACTOR]: { at: [x + 0.2, y + 1.4, z + 2], buttons: press(Button.fire, 0)(step) } }) },
  charge: shoots(Tool.riveter, Button.charge, [0.05, 0.3, 0.7, 1.1, 1.41, 1.43, 1.5, 1.8], 1, { near: 5, middle: [0, 1, 2.5], from: [40, 8] }),
  ram: pushes((stand, _, [x, y, z]) => { stand(ACTOR, x, y, z + 8) }),
  'ram-wall': pushes((stand, _, [x, y, z]) => { stand(ACTOR, x, y, z + 1.8) }, { middle: [0, 1.4, 1] }),
  'ram-runner': pushes((stand, _, [x, y, z]) => { stand(ACTOR, x, y, z + 8); stand(victim, x, y, z + 6.2, { yaw: ANGLE_STEPS / 2 }) }),
  'ram-machine': pushes((stand, _, [x, y, z]) => { stand(ACTOR, x, y, z + 21.9) }, { middle: [0, 1.4, 20], act: (step, [x, y, z]) => ({ [ACTOR]: { at: [x, y + 1.5, z + 20], buttons: press(Button.ram, 0)(step) } }) }),
  'ram-first': looks(Tool.riveter, Button.ram, every(0.008, 0.03)),
  'ram-first-wall': looks(Tool.riveter, Button.ram, every(0.008, 0.03), 1, { set(stand, _, [x, y, z]) { stand(0, x, y, z + 1.6) } }),
  'ram-first-machine': looks(Tool.riveter, Button.ram, every(0.008, 0.03), 1, { set(stand, _, [x, y, z]) { stand(0, x, y, z + 21.8) }, act: (step, [x, y, z]) => ({ 0: { at: [x, y + 1.4, z + 20], buttons: press(Button.ram, 0)(step) } }) }),
  'ram-seen': { ...looks(Tool.riveter, Button.ram, every(0.008, 0.03)), set(stand, _, [x, y, z]) { stand(0, x, y, z + 4); stand(ACTOR, x - 0.3, y, z + 1.8) },
    act: (step, [x, y, z]) => ({ 0: { at: [x - 0.3, y + 1.5, z + 1.8] }, [ACTOR]: { at: [x, y + 1.6, z + 4], buttons: press(Button.ram, 0)(step) } }) },
  /** From the first shot to the burst, one picture after each hit, and every hit somewhere else. */
  shield: wounds(Tool.riveter, Button.fire, [0.05, 0.19, 0.32, 0.46, 0.59, 0.72, 0.86, 0.95], 400, {}, { act: (step, [x, y, z]) => ({
    [ACTOR]: { at: [x + 0.17 * Math.sin(step * 0.21), y + 1.05 + 0.3 * Math.sin(step * 0.13), z + 3], buttons: step < 400 ? Button.fire : 0 }, [victim]: { yaw: Math.PI } }) }),
  'shield-hit': wounds(Tool.riveter, Button.fire, [0.012, 0.03, 0.05, 0.08, 0.12, 0.18, 0.3, 0.6], 1, { shield: 90 }),
  'shield-low': wounds(Tool.riveter, Button.fire, [0.012, 0.03, 0.05, 0.08, 0.12, 0.18, 0.3, 0.6], 1, { shield: 30 }, { lead: 40 }),
  'shield-break': wounds(Tool.riveter, Button.fire, [0.012, 0.03, 0.05, 0.08, 0.13, 0.2, 0.35, 0.8], 1, { shield: 5 }, { lead: 40 }),
  'shield-off': wounds(Tool.riveter, 0, every(0.1, 0.13), 0, { shield: 0 }, { lead: 60 }),
  'shield-return': wounds(Tool.riveter, 0, every(0.05, 0.28), 0, { shield: 0, shieldWait: 1 }),
  spawn: { ...wounds(Tool.riveter, 0, [0.01, 0.05, 0.1, 0.17, 0.25, 0.36, 0.5, 0.8], 0), set() {},
    act: (step, [x, y, z], world) => { if (!step) { const r = world.runners[victim]!; world.spawn(r); Object.assign(r, { x, y, z: z + 3 }) } return {} } },
  death: wounds(Tool.riveter, Button.fire, [0.025, 0.05, 0.08, 0.12, 0.2, 0.34, 0.6, 1.4], 1, { shield: 0, health: 5 }),
  'death-blast': wounds(Tool.piledriver, Button.fire, [0.2, 0.22, 0.25, 0.29, 0.36, 0.5, 0.8, 1.3], 1, { shield: 0, health: 40 }),
  /** The own one, seen by the picture that steps back from the body. */
  'death-own': { at: [0.025, 0.05, 0.1, 0.2, 0.34, 0.5, 0.8, 1.4], middle: [0, 1, 7], first: true, lead: 50,
    set(stand, _, [x, y, z]) { stand(0, x, y, z + 7, { ...own(Tool.riveter), shield: 0, health: 5 }); stand(ACTOR, x - 3, y, z + 1.5, { ...own(Tool.riveter), yaw: ANGLE_STEPS / 2 }) },
    act: (step, [x, y, z]) => ({ 0: { at: [x - 3, y + 1.4, z + 1.5] }, [ACTOR]: { at: [x, y + 1.2, z + 7], buttons: press(Button.fire, 0)(step) } }) },
  land: { ...wounds(Tool.riveter, 0, [0.49, 0.52, 0.55, 0.6, 0.68, 0.8, 1, 1.3], 0), middle: [0, 0.6, 3], set(stand, _, [x, y, z]) { stand(victim, x, y + 2.9, z + 3, { yaw: ANGLE_STEPS / 2 }) }, act: () => ({}) },
  slide: { ...wounds(Tool.riveter, 0, every(0.1, 0.09), 0), middle: [0, 0.7, 5], from: [60, 8],
    set(stand, _, [x, y, z]) { stand(victim, x, y, z + 9, { vz: -10, grounded: true }) }, act: () => ({ [victim]: { yaw: 0, forward: 1, buttons: Button.slide } }) },
  kick: { ...wounds(Tool.riveter, 0, every(0.02, 0.05), 0), middle: [0, 1.8, 0.5], from: [50, 4],
    set(stand, _, [x, y, z]) { stand(victim, x, y + 1.4, z + 0.36, { grounded: false, jumped: true, airborne: 60, vy: 1, vx: 4 }) }, act: step => ({ [victim]: { yaw: 0, right: 1, buttons: step === 1 ? Button.jump : 0 } }) },
  wade: { ...wounds(Tool.riveter, 0, every(0.1, 0.09), 0), place: [pool.x, -0.9, pool.z + 6.5], middle: [0, 0.7, 0], from: [70, 12],
    set(stand, _, [x, y, z]) { stand(victim, x, y, z + 2.5, { vz: -5 }) }, act: () => ({ [victim]: { yaw: 0, forward: 1 } }) },
  splash: { ...wounds(Tool.riveter, 0, every(0.42, 0.07), 0), place: [pool.x, -0.45, pool.z], middle: [0, 0.6, 0], from: [40, 14],
    set(stand, _, [x, y, z]) { stand(victim, x, y + 2.2, z) }, act: () => ({}) },
  swim: { ...wounds(Tool.riveter, 0, every(0.4, 0.12), 0), place: [pool.x, -0.45, pool.z], middle: [0, -1, 0], from: [60, 2],
    set(stand, _, [x, y, z]) { stand(victim, x, y - 1.9, z + 2.4) }, act: () => ({ [victim]: { yaw: 0, forward: 1 } }) },
  'water-shots': { ...shoots(Tool.riveter, Button.fire, [0.012, 0.04, 0.08, 0.14, 0.2, 0.3, 0.45, 0.7], 20), place: [pool.x, -0.45, pool.z], middle: [0, 0.4, 0], from: [30, 14],
    set(stand, _, [x, y, z]) { stand(ACTOR, x - 3, y - 0.45, z + 6, own(Tool.riveter)) }, act: (step, [x, y, z]) => ({ [ACTOR]: { at: [x, y, z], buttons: step < 20 ? Button.fire : 0 } }) },
  'water-blast': { ...shoots(Tool.piledriver, Button.fire, [0.2, 0.25, 0.29, 0.34, 0.42, 0.55, 0.8, 1.2], 1), place: [pool.x, -0.45, pool.z], near: 6, middle: [0, 1, 0], from: [30, 12],
    set(stand, _, [x, y, z]) { stand(ACTOR, x - 3, y - 0.45, z + 6, own(Tool.piledriver)) }, act: (step, [x, y, z]) => ({ [ACTOR]: { at: [x, y, z], buttons: step < 1 ? Button.fire : 0 } }) },
  /** The same rivet on every surface, all at once. */
  surfaces: { at: [0.012, 0.04, 0.08, 0.14, 0.22, 0.35, 0.6, 1.2], near: 7, middle: [8, 1.4, 0], from: [0, 5], place: [row.x, 0, row.z],
    set(stand, _, [x, y, z]) { for (let i = 0; i < 8; i++) stand(ACTOR + i, x + i * 2, y, z + 9, own(Tool.riveter)) },
    act: (step, [x, y, z]) => Object.fromEntries(Array.from({ length: 8 }, (_, i) => [ACTOR + i, { at: [x + i * 2, y + 1.4, z], buttons: step < 34 ? Button.fire : 0 }])) },
  'surfaces-blast': { at: [0.31, 0.33, 0.36, 0.4, 0.5, 0.7, 1.1, 2], near: 8, middle: [8, 1.6, 0], from: [0, 5], place: [row.x, 0, row.z],
    set(stand, _, [x, y, z]) { for (let i = 0; i < 4; i++) stand(ACTOR + i, x + i * 5, y, z + 9, own(Tool.piledriver)) },
    act: (step, [x, y, z]) => Object.fromEntries(Array.from({ length: 4 }, (_, i) => [ACTOR + i, { at: [x + i * 5, y + 1.4, z], buttons: step < 1 ? Button.fire : 0 }])) },
  item: { at: [0.01, 0.06, 0.12, 0.2, 0.3, 0.45, 0.7, 1.2], middle: [0, 0.7, 34], from: [20, 10],
    set() {}, act: (step, at, world) => { if (!step) for (const item of world.items) item.wait = 1; return {} } },
  'item-taken': { at: [0.01, 0.06, 0.12, 0.2, 0.3, 0.45, 0.7, 1.2], middle: [0, 0.7, 34], from: [20, 10],
    set(stand, world, [x, y, z]) { for (const item of world.items) item.wait = 0; stand(victim, x, y, z + 34) }, act: () => ({}) }
}

export interface Take {
  act: string
  bay: Bay
  /** Metres between the camera and the effect. Left out for the eyes of the runner itself. */
  distance?: number
  motion?: boolean
  /** Puts a runner behind the effect. It has to stay visible through all of it. */
  behind?: boolean
  /** Colour of the runner that is hit. */
  victim?: Victim
  /** Other moments than those of the act, in seconds. */
  at?: readonly number[]
}

/** Drives the acts. The page of the stage finds it as `window.effects`. */
export interface EffectsStage {
  names: string[]
  /** Turns the daylight off, for what shots do to a dark room. `weak` leaves them as they are by day, to compare the cost. */
  dark(weak?: boolean): Promise<void>
  /** Draws the take and calls `picture` for each of its eight moments. */
  play(take: Take, picture: (index: number) => void | Promise<void>): Promise<{ events: string[]; first: boolean; focus: { x: number; y: number } }>
  /** Eight runners who fire everything they have, and four blasts. Returns milliseconds. */
  storm(seconds: number): Promise<Record<string, unknown>>
  /**
   * Counts flashes in the same fight. WCAG 2.3.1 allows three a second, or more when less than a quarter of any ninth of the picture flashes at the same time.
   * `together` is that share for the fourth strongest flash within a second. `worst` is stricter: the share of a ninth where every spot flashed more than three times in a second, at any moment.
   */
  flashes(seconds: number, motion: boolean, tool?: number): { together: number; worst: number; most: number; everywhere: number; picture: string }
}

export async function effects(engine: Engine): Promise<StageScene> {
  const { materials } = engine, plain = (color: string, roughness: number, metalness = 0) => materials.lit({ color, roughness, metalness })
  const looks: Record<Surface, ReturnType<typeof plain>> = {
    concrete: plain('#8f918e', 0.85), tile: plain('#dfe2dc', 0.35), iron: plain('#2b3034', 0.5), grate: plain('#6d6459', 0.6), stone: plain('#a49a8a', 0.9),
    sand: plain('#b9a47d', 0.95), wood: plain('#80664a', 0.7), glass: plain('#7ea3aa', 0.12), rubber: plain('#26282a', 0.8)
  }
  for (const surface of Object.keys(looks) as Surface[]) {
    const mesh = materials.greybox(map.level.solids.filter(solid => solid.surface === surface))
    mesh.material = looks[surface]
    engine.still.add(mesh)
  }
  const water = plain('#2b5a5e', 0.08)
  water.transparent = true; water.opacity = 0.72
  const sheet = new Mesh(new PlaneGeometry(28, 18).rotateX(-Math.PI / 2), water)
  sheet.position.set(pool.x, -0.45, pool.z + 1)
  engine.scene.add(sheet)
  engine.light.set(lights.coast!)

  const slots = Array.from({ length: RUNNERS }, (_, i) => ({ id: String(i), name: 'Runner ' + i, bot: false, team: -1, color: ['ivory', 'copper', 'sky', 'lime', 'violet', 'rose', 'mint', 'amber', 'ivory', 'rose'][i]! }))
  const colors = wear(slots)
  colors[victims.ember] = teamColors[0]; colors[victims.tide] = teamColors[1]; colors[victims.ivory] = armour.ivory!
  const cast = await createCast(engine, { slots: slots as any, self: 0, colors, level: map.level })
  const preferences = { motion: true, fov: 103 } as Preferences, camera = createCamera(0)
  const view: View = { x: 0, y: 2, z: 10, yaw: 0, pitch: 0, roll: 0, fov: 103 * Math.PI / 180, zoom: 1 }
  let clock = 0, seed = 7

  function open() {
    const world = new World(map, { teams: slots.map(() => -1), settings: {}, random: createRandom(seed++), countdown: 0, active: slots.map(() => true) })
    for (const r of world.runners) { r.respawnLeft = 1e6; r.alive = false }
    // The clock never turns back. A long gap ends everything of the take before.
    clock += 200
    let seq = 1, angles = slots.map(() => ({ yaw: 0, pitch: 0 }))
    const stand = (slot: number, x: number, y: number, z: number, more: Partial<Runner> = {}) => {
      const r = world.runners[slot]!
      world.spawn(r)
      return Object.assign(r, { x, y, z, vx: 0, vy: 0, vz: 0, safeLeft: 0, shieldWait: 1e6, ...more })
    }
    const order = (slot: number, { at, yaw, pitch, buttons = 0, tool = -1, forward = 0, right = 0 }: Order = {}): Command => {
      const r = world.runners[slot]!, angle = angles[slot]!
      if (at) {
        const dx = at[0] - r.x, dy = at[1] - r.y - r.eye, dz = at[2] - r.z
        angle.yaw = Math.atan2(-dx, -dz); angle.pitch = Math.atan2(dy, Math.hypot(dx, dz))
      }
      if (yaw !== undefined) angle.yaw = yaw
      if (pitch !== undefined) angle.pitch = pitch
      const whole = Math.round(angle.yaw / ANGLE)
      return { seq, yaw: (whole % ANGLE_STEPS + ANGLE_STEPS) % ANGLE_STEPS, pitch: Math.round(angle.pitch / ANGLE), forward, right, buttons, tool, view: world.tick }
    }
    const events: string[] = []
    /** Runs whole steps, then shows the moment. */
    const show = (steps: number, orders: (step: number) => Record<number, Order>, from: number, fresh = true) => {
      const happened: World['events'] = []
      for (let i = 0; i < steps; i++) {
        const before = world.events.length, wish = orders(from + i)
        // Something that is put into the world by hand says so before the step.
        happened.push(...world.events.slice(before))
        world.step(slots.map((_, slot) => world.runners[slot]!.alive || wish[slot] ? order(slot, wish[slot]) : null))
        seq++
        happened.push(...world.events)
      }
      clock += steps / 120
      const self = world.runners[0]!
      const frame = {
        practice: true, time: clock, dt: steps / 120, tick: world.tick, view: world.tick, liveFrom: 0, overAt: 0, outcome: null, phase: 'live', zoom: 1, spawn: null,
        self, runners: world.runners, projectiles: world.projectiles, items: world.items, machine: world.space.machine, space: world.space, state: {}, points: [], teamPoints: [],
        tally: world.tally, events: happened
      } as unknown as Frame
      return { frame, happened, draw() {
        if (fresh) for (const e of happened) { cast.event(e, frame); events.push(e.type) }
        cast.update(frame, view, preferences)
        engine.render(view, steps / 120)
      } }
    }
    return { world, stand, show, events }
  }

  /** Eight runners who fire everything they have at one wall. */
  function fight(all: readonly number[] = [Tool.riveter, Tool.breaker, Tool.arc, Tool.piledriver]) {
    const { world, stand, show } = open(), x = bays.bright
    const place = (slot: number) => stand(slot, x - 7 + slot * 2, 0, 9 + (slot % 2) * 3, own(all[slot % all.length]!))
    for (let slot = 0; slot < 8; slot++) place(slot)
    const orders = (step: number) => Object.fromEntries(Array.from({ length: 8 }, (_, slot) => {
      const r = world.runners[slot]!
      if (!r.alive) place(slot)
      r.ammo.fill(99); r.shield = vitals.shield; r.health = vitals.health; r.charges = 4
      const at: Point = [x - 7 + slot * 2 + Math.sin(step * 0.03 + slot) * 2, 1.4 + Math.sin(step * 0.05 + slot), 0]
      // Nobody pulls the trigger at the same moment as somebody else.
      return [slot, { at, buttons: (step < slot * 7 % 16 ? 0 : Button.fire) | (step % 90 === slot * 3 ? Button.charge | Button.ram : 0) }]
    }))
    Object.assign(view, { x, y: 2.2, z: 17, yaw: 0, pitch: -0.04, zoom: 1 })
    return { show, orders }
  }

  /** The eyes of the own runner, and after its death the picture that the game shows. */
  const eyes = (r: Runner, moment?: ReturnType<ReturnType<typeof open>['show']>) => {
    if (moment) {
      for (const e of moment.happened) camera.event(e, true)
      const seen = camera.update(moment.frame, r, preferences)
      if (!r.alive) return Object.assign(view, seen)
    }
    return Object.assign(view, { x: r.x, y: r.y + r.eye, z: r.z, yaw: r.yaw * ANGLE, pitch: r.pitch * ANGLE, roll: 0, zoom: 1 })
  }
  /** three.js moves the bones of a body once per tick of the screen, however often the picture is drawn. */
  const tick = () => new Promise(requestAnimationFrame)
  const stage: EffectsStage = {
    names: Object.keys(acts),
    async dark(weak = false) {
      const half = DataUtils.toHalfFloat(0.012), data = new Uint16Array(8 * 12)
      for (let i = 0; i < data.length; i += 4) data[i] = half
      engine.light.set({ ...lights.coast!, sun: { ...lights.coast!.sun, power: 0 }, sky: { ...lights.coast!.sky, brightness: 0.01, clouds: 0 }, air: { density: 0 } })
      engine.light.probes({ size: [2, 2, 2], origin: [-50, -50, -50], spacing: [100, 100, 100], data })
      const { volume } = engine.light as Light
      volume.level = weak ? () => Infinity : Volume.prototype.level
      await engine.light.refresh()
    },
    async play({ act: name, bay, distance: wish = 3, motion = true, behind = false, victim: color = 'sky', at: moments }, picture) {
      const act = acts[name]!, distance = Math.max(wish, act.near ?? 0), { world, stand, show, events } = open()
      const at: Point = act.place ?? [bays[bay], 0, 0]
      preferences.motion = motion
      victim = victims[color]
      act.set(stand, world, at)
      const middle = new Vector3(at[0] + act.middle[0], at[1] + act.middle[1], at[2] + act.middle[2])
      if (!act.first) {
        if (behind) {
          const turn = (act.from ?? [0, 5])[0] * Math.PI / 180, floor = at[1]
          stand(WITNESS, middle.x - Math.sin(turn) * 1.6, floor, Math.max(0.5, middle.z - Math.cos(turn) * 1.6), { yaw: ANGLE_STEPS / 2 })
        }
        // From far away the only clear view is along the bay.
        const [side, up] = act.from ?? [0, 5], most = distance > 20 ? 4 : distance > 8 ? 22 : 180
        const turn = Math.max(-most, Math.min(most, side)), yaw = turn * Math.PI / 180, pitch = -up * Math.PI / 180
        Object.assign(view, { x: middle.x + Math.sin(yaw) * Math.cos(pitch) * distance, y: middle.y - Math.sin(pitch) * distance, z: middle.z + Math.cos(yaw) * Math.cos(pitch) * distance, yaw, pitch, zoom: act.zoom ?? 1 })
      }
      // The picture settles before anything happens. Aim is set as well, so nobody turns during the first step.
      const still = (step: number) => Object.fromEntries(Object.entries(act.act(step + 1e5, at, world)).map(([slot, wish]) => [slot, { ...wish, buttons: 0, forward: 0, right: 0 }]))
      const calm = name === 'spawn' || name.startsWith('item') || name === 'land' || name === 'splash' || name === 'slide' || name === 'kick' || name === 'wade' || name === 'swim' ? 0 : act.lead ?? 4
      for (let i = 0; i < calm; i++) { const moment = show(1, still, -calm + i); if (act.first) eyes(world.runners[0]!, moment); await tick(); moment.draw() }
      for (let i = 0; i < 16; i++) { engine.render(view, 0) }
      let step = 0
      for (const [index, second] of (moments ?? act.at).entries()) {
        const until = Math.max(step + 1, Math.round(second * 120))
        while (step < until) {
          const count = Math.min(2, until - step), moment = show(count, i => act.act(i, at, world), step)
          step += count
          if (act.first) eyes(world.runners[0]!, moment)
          await tick()
          moment.draw()
        }
        await picture(index)
      }
      return { events: [...new Set(events)], first: act.first ?? false, focus: { x: 0, y: 0 } }
    },

    async storm(seconds) {
      const { show, orders } = fight()
      const wait = () => new Promise(done => { const { port1, port2 } = new MessageChannel(); port1.onmessage = done; port2.postMessage(0) })
      const middle = (list: number[]) => { const sorted = [...list].sort((a, b) => a - b); return Math.round(sorted[sorted.length >> 1]! * 1000) / 1000 }
      const times = stopwatch(engine), run = async (fresh: boolean) => {
        const cpu: number[] = [], late: number[] = [], marks: number[] = []
        times.apart = true
        const end = performance.now() + seconds * 1000
        for (let step = 0; performance.now() < end; step += 1) {
          const { frame, happened } = show(1, orders, step)
          // Armour comes off somebody twice a second. They fight on, so the load stays the same.
          if (step % 60 === 0) happened.push({ type: 'death', tick: step, slot: step / 60 % 7 + 1, attacker: 0, cause: 'riveter', vx: 2, vy: 1, vz: 0, feat: null, run: 1 })
          const before = performance.now()
          if (fresh) for (const e of happened) cast.event(e, frame)
          cast.update(frame, view, preferences)
          cpu.push(performance.now() - before)
          engine.render(view, 1 / 120)
          late.push(times.parts.late ?? 0); marks.push(times.parts.world ?? 0)
          await wait()
        }
        times.apart = false
        const half = (list: number[]) => list.slice(list.length >> 1)
        return { frames: cpu.length, cpu: middle(half(cpu)), cpuWorst: Math.round(Math.max(...half(cpu)) * 1000) / 1000, late: middle(half(late)), world: middle(half(marks)), parts: { ...times.parts }, drawCalls: engine.stats.drawCalls }
      }
      return { ...await run(true), size: [engine.stats.width, engine.stats.height], backend: engine.stats.backend }
    },

    flashes(seconds, motion, tool) {
      const { show, orders } = fight(tool === undefined ? undefined : [tool]), wide = 320, high = 180, small = document.createElement('canvas')
      small.width = wide; small.height = high
      preferences.motion = motion
      // A tool that kicks in the hand and bodies that are thrown about change many pixels, but they are no flash of an effect.
      const bodies: Object3D[] = []
      engine.scene.traverse(object => { if ((object as SkinnedMesh).isSkinnedMesh) bodies.push(object) })
      for (const body of bodies) body.layers.disableAll()
      engine.first.visible = false
      const pen = small.getContext('2d', { willReadFrequently: true })!, source = document.querySelector('canvas')!
      const line = Array.from({ length: 256 }, (_, i) => i < 11 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4)
      const cells = Array.from({ length: wide * high }, () => ({ edge: -1, up: 0, rose: -1, turns: [] as number[] }))
      const rises = new Map<number, number[]>()
      const frames: ImageData[] = []
      let worst = 0, most = 0, everywhere = 0
      for (let frame = 0; frame < seconds * 60; frame++) {
        show(2, orders, frame * 2).draw()
        pen.drawImage(source, 0, 0, wide, high)
        const { data } = pen.getImageData(0, 0, wide, high), time = frame / 60, bad = new Uint8Array(cells.length)
        cells.forEach((cell, i) => {
          const light = 0.2126 * line[data[i * 4]!]! + 0.7152 * line[data[i * 4 + 1]!]! + 0.0722 * line[data[i * 4 + 2]!]!
          if (cell.edge < 0) cell.edge = light
          const change = light - cell.edge
          // Further in the same direction only moves the edge along.
          if (change * cell.up > 0) cell.edge = light
          else if (Math.abs(change) >= 0.1 && Math.min(light, cell.edge) < 0.8) { cell.up = Math.sign(change); cell.edge = light; cell.turns.push(time); if (cell.up > 0) cell.rose = time }
          while (cell.turns.length && cell.turns[0]! <= time - 1) cell.turns.shift()
          const flashes = Math.floor(cell.turns.length / 2)
          most = Math.max(most, flashes)
          if (flashes > 3) bad[i] = 1
        })
        everywhere = Math.max(everywhere, bad.reduce((sum, one) => sum + one, 0) / bad.length)
        const image = pen.getImageData(0, 0, wide, high)
        cells.forEach((cell, i) => { if (cell.rose > time - 0.05) { image.data[i * 4] = 255; image.data[i * 4 + 1] = 0; image.data[i * 4 + 2] = 200 } })
        frames.push(image)
        // Any part of the picture as large as a ninth of it.
        const across = Math.floor(wide / 3), down = high / 3
        for (let y = 0; y <= high - down; y += 15) for (let x = 0; x <= wide - across; x += 16) {
          let sum = 0, rising = 0
          for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
            const at = (y + j) * wide + x + i
            sum += bad[at]!
            // What brightens within a twentieth of a second is one flash to the eye.
            if (cells[at]!.rose > time - 0.05) rising++
          }
          worst = Math.max(worst, sum / (across * down))
          const part = y * wide + x, list = rises.get(part) ?? []
          list.push(rising / (across * down)); rises.set(part, list)
        }
      }
      engine.first.visible = true
      for (const body of bodies) body.layers.set(0)
      let together = 0, moments: number[] = [], place = 0
      for (const [part, list] of rises) for (let start = 0; start === 0 || start + 60 <= list.length; start += 6) {
        // The four strongest flashes of this second, at least a tenth of a second apart.
        const second = list.slice(start, start + 60)
        let share = 0
        const found: number[] = []
        for (let n = 0; n < 4; n++) {
          share = Math.max(...second)
          const at = second.indexOf(share)
          found.push(start + at)
          for (let i = Math.max(0, at - 5); i <= at + 5 && i < second.length; i++) second[i] = 0
        }
        if (share > together) { together = share; moments = found; place = part }
      }
      // Those four, in the order of time, with what brightens in magenta and a frame around the part of the picture.
      small.width = wide * 2; small.height = high * 2
      moments.sort((a, b) => a - b).forEach((frame, i) => {
        const left = i % 2 * wide, top = (i >> 1) * high
        pen.putImageData(frames[frame]!, left, top)
        pen.strokeRect(left + place % wide + 0.5, top + Math.floor(place / wide) + 0.5, Math.floor(wide / 3) - 1, high / 3 - 1)
        pen.fillText((frame / 60).toFixed(2) + ' s', left + 4, top + 12)
      })
      const picture = small.toDataURL('image/png')
      return { together: Math.round(together * 1000) / 1000, worst: Math.round(worst * 1000) / 1000, most, everywhere: Math.round(everywhere * 1000) / 1000, picture }
    }
  }
  Object.assign(window, { effects: stage })
  return { cameras: { hall: { ...view, x: bays.bright, y: 1.7, z: 12 }, dark: { ...view, x: bays.dark, y: 1.7, z: 12 }, row: { ...view, x: row.x + 8, y: 1.7, z: row.z + 9 }, pool: { ...view, x: pool.x, y: 1.7, z: pool.z + 9 } } }
}
