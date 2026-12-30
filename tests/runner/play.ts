// Moments of a match as the rig shows them, for checks and pictures.
// node tests/runner/play.ts <out.json>   places and frames of all bones, for tools/forge/runner/clearance.py and strip.py
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RunnerRig, type Anatomy, type RunnerInput } from '../../src/render/runner/index.ts'

export const input = (over: Partial<RunnerInput> = {}): RunnerInput => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, eye: 1.62, grounded: true, sliding: false, water: 0, tool: 0, tether: false, tetherX: 0, tetherY: 0, tetherZ: 0, alive: true, ...over })

export interface Scene { name: string; seconds: number; start: Partial<RunnerInput>; /** Changes the state before each frame. */ play?(r: RunnerInput, t: number, rig: RunnerRig, once: (at: number) => boolean): void }
const rad = Math.PI / 180, way = (degrees: number, speed: number) => ({ vx: Math.sin(degrees * rad) * speed, vz: -Math.cos(degrees * rad) * speed })
const nod = (r: RunnerInput, t: number) => { r.pitch = Math.sin(t * 2.4) * 80 * rad }

export const scenes: Scene[] = [
  ...[0, 1, 2, 3, 4].map((tool): Scene => ({ name: 'aim_' + tool, seconds: 2.7, start: { tool }, play: nod })),
  ...[0, 45, 90, 135, 180, 225, 270, 315].map((d, i): Scene => ({ name: 'run_' + d, seconds: 1.2, start: { ...way(d, 8.1), tool: i % 5 }, play: (r, t) => { r.pitch = Math.sin(t * 5) * 0.5 } })),
  ...[0, 90, 180, 270].map((d, i): Scene => ({ name: 'low_' + d, seconds: 1.4, start: { ...way(d, 4), tool: i, eye: 0.82 }, play: (r, t) => { r.pitch = Math.sin(t * 4.5) * 0.9 } })),
  ...[0, 1, 2, 3, 4].map((tool): Scene => ({ name: 'crouch' + (tool || ''), seconds: 2.7, start: { eye: 0.82, tool }, play: nod })),
  { name: 'slide', seconds: 1.4, start: { ...way(0, 11), tool: 1 }, play: (r, t) => { r.sliding = t > 0.15 && t < 1.05; r.eye += ((r.sliding ? 0.82 : 1.62) - r.eye) * 0.16; r.pitch = (t - 0.6) * 0.7 } },
  { name: 'slide_side', seconds: 1.2, start: { ...way(70, 11), tool: 0, sliding: true, eye: 0.82 } },
  { name: 'jump', seconds: 1.2, start: { ...way(0, 8), tool: 0 }, play: (r, t, rig, once) => { if (once(0.1)) { rig.jump(); r.grounded = false; r.vy = 7.2 } if (!r.grounded) { r.vy -= 20.3 / 60; r.y = Math.max(0, r.y + r.vy / 60); if (r.y === 0 && t > 0.3) { r.grounded = true; rig.land(-r.vy); r.vy = 0 } } } },
  { name: 'kick', seconds: 0.9, start: { ...way(0, 8), tool: 2, grounded: false, y: 2 }, play: (r, t, rig, once) => { if (once(0.1)) { rig.kick(1, 0); r.vx = 6; r.vy = 6 } r.vy -= 20.3 / 60 } },
  { name: 'ram', seconds: 1.3, start: { tool: 0 }, play: (r, t, rig, once) => { if (once(0.1)) rig.ramUp('air', 0); if (once(0.7)) rig.ramUp('projectile', 0) } },
  { name: 'ram_down', seconds: 0.8, start: { tool: 1, grounded: false, y: 2, vy: -6, pitch: -1.2 }, play: (_, t, rig, once) => { if (once(0.1)) rig.ramUp('surface', -1.2) } },
  { name: 'throw', seconds: 0.8, start: { tool: 3 }, play: (_, t, rig, once) => { if (once(0.1)) rig.throw() } },
  { name: 'swap', seconds: 1.6, start: { tool: 0 }, play: (r, t) => { r.tool = t < 0.1 ? 0 : t < 0.6 ? 3 : t < 1.1 ? 1 : 4 } },
  { name: 'hang', seconds: 1.4, start: { tool: 0, grounded: false, y: 4, tether: true, tetherX: 3, tetherY: 10, tetherZ: -5, ...way(20, 9) } },
  { name: 'swim', seconds: 1.3, start: { tool: 0, grounded: false, water: 3, y: -3, ...way(0, 5) } },
  { name: 'tread', seconds: 1.6, start: { tool: 2, grounded: false, water: 2, y: -1.2 }, play: nod },
  { name: 'hit', seconds: 0.8, start: { tool: 0 }, play: (_, t, rig, once) => { if (once(0.1)) rig.hit(0, 1, 60); if (once(0.45)) rig.hit(1, 0, 40) } },
  { name: 'win_a', seconds: 2.4, start: {}, play: (_, t, rig, once) => { if (once(0.1)) rig.win('a') } },
  { name: 'win_b', seconds: 2.4, start: {}, play: (_, t, rig, once) => { if (once(0.1)) rig.win('b') } },
]

/** Plays a scene at 60 frames a second. A start of 0.6 s lets everything settle first. */
export function play(anatomy: Anatomy, scene: Scene, each: (rig: RunnerRig, r: RunnerInput, t: number) => void) {
  const rig = new RunnerRig(anatomy), r = input(scene.start), dt = 1 / 60, done = new Set<number>()
  for (let i = 0; i < 36; i++) { r.x += r.vx * dt; r.z += r.vz * dt; rig.update(r, dt) }
  for (let i = 0; i < scene.seconds * 60; i++) {
    const t = i * dt
    scene.play?.(r, t, rig, at => t >= at && !done.has(at) && !!done.add(at))
    r.x += r.vx * dt; r.z += r.vz * dt
    rig.update(r, dt)
    each(rig, r, t)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { anatomyOf, load } = await import('./load.ts')
  const anatomy = anatomyOf((await load('runner')).source), poses: { name: string; tool: number; at: number[]; turn: number[] }[] = []
  const every = Number(process.argv[3] ?? 6), round = (v: Float64Array) => Array.from(v, x => Math.round(x * 1e5) / 1e5)
  for (const scene of scenes) { let k = 0; play(anatomy, scene, (rig, _, t) => { if (k++ % every === 0) poses.push({ name: `${scene.name}@${t.toFixed(2)}`, tool: rig.tool, at: round(rig.at), turn: round(rig.turn) }) }) }
  writeFileSync(process.argv[2], JSON.stringify({ bones: anatomy.bones.names, poses }))
  console.log(poses.length, 'poses')
}
