// Draws the plan of a map and chooses places at eye height to look at it from. tools/map.mjs look calls it.
import { resolve } from 'node:path'
import type { Point } from '../src/map/contract.ts'
import { Nav } from '../src/bots/nav.ts'
import { createRandom } from '../src/sim/random.ts'
import { TICK, body } from '../src/sim/tuning.ts'
import { World } from '../src/sim/world.ts'
import { onFoot, plan } from './play/floors.ts'
import { ensureNav, loadMap } from './play/maps.ts'

interface Eye { x: number; y: number; z: number; yaw: number; pitch: number; what: string }
type Spot = Pick<Eye, 'x' | 'y' | 'z'>
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
/** The one that is farthest from all of `others`. */
const farthest = <T extends Spot>(list: T[], others: Spot[]): T | undefined => {
  const far = (s: Spot) => Math.min(...others.map(o => apart(s, o)))
  return list.reduce<T | undefined>((best, s) => !best || far(s) > far(best) + 1e-6 ? s : best, undefined)
}

/** Two starts as a new life sees them, and two looks at the place that matters first. `from` names other places as x,y,z,yaw. Writes plan.png and returns a recipe for tools/stage/covers.mjs. */
export async function look(id: string, out: string, from: string[]): Promise<{ recipe: object; lines: string[] }> {
  const map = await loadMap(id), { level } = map, nav = new Nav(await ensureNav(id, 6, text => console.log(text.replace('PROBLEM ', '  ')))), feet = onFoot(level, nav)
  const world = new World(map, { teams: Array.from({ length: 8 }, (_, i) => map.teams ? i % map.teams : -1), settings: {}, random: createRandom(1), countdown: 0 })
  for (let i = 0; i < TICK; i++) world.step([])
  nav.follow(world.space)
  const ground = Array.from({ length: nav.size }, (_, n) => ({ x: nav.x[n], y: nav.y[n], z: nav.z[n], n })).filter(({ n }) => feet[n] && nav.nodeScenes[n] & nav.bit)

  const eyes: Eye[] = from.map(text => {
    const [x, y, z, yaw] = text.split(',').map(Number)
    return { x, y, z, yaw: yaw * Math.PI / 180, pitch: 0, what: 'your place' }
  })
  if (!eyes.length) {
    // The other side of a team map looks the same.
    const starts = level.spawns.filter(({ team }) => team === level.spawns[0].team).map(({ at: [x, y, z], yaw }) => ({ x, y, z, yaw: yaw * Math.PI / 180, pitch: 0, what: 'a start' }))
    eyes.push(starts[0], farthest(starts, starts.slice(0, 1))!)
    const goal = world.rules.goals(world, world.runners[0]).sort((a, b) => b.value - a.value)[0]
    const views = !goal ? [] : ground.flatMap(s => {
      const dx = goal.x - s.x, dy = goal.y + 1 - s.y - body.eye, dz = goal.z - s.z, flat = Math.hypot(dx, dz)
      if (flat < 9 || flat > 20 || Math.abs(dy) > flat * 0.6 || !world.space.sees(s.x, s.y + body.eye, s.z, goal.x, goal.y + 1, goal.z)) return []
      return [{ ...s, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, flat), what: 'the first goal of the round' }]
    })
    while (eyes.length < 4) eyes.push(farthest(views, eyes) ?? farthest(starts, eyes)!)
  }
  plan(resolve(out, 'plan.png'), level, nav, `${id}: the plan`, world.space.machine, world.rules.targets, eyes)

  const cameras = eyes.map(({ x, y, z, yaw, pitch }) => {
    const eye: Point = [x, y + body.eye, z], at: Point = [x - Math.sin(yaw) * 10, eye[1] + Math.tan(pitch) * 10, z - Math.cos(yaw) * 10]
    return { eye, at, fov: 103 }
  })
  // Somebody who stands in the picture shows how large everything is.
  const runners = eyes.flatMap(({ x, y, z, yaw }, i) => {
    const { eye } = cameras[i], spot = { x: x - Math.sin(yaw) * 7 + Math.cos(yaw) * 2.5, y, z: z - Math.cos(yaw) * 7 - Math.sin(yaw) * 2.5 }
    const near = ground.filter(g => apart(g, spot) < 5 && world.space.sees(...eye, g.x, g.y + 1, g.z)).sort((a, b) => apart(a, spot) - apart(b, spot))[0]
    return near ? [{ at: [near.x, near.y, near.z], tool: 'riveter', does: [{ from: -1, aim: eye }] }] : []
  })
  return {
    recipe: { map: id, moment: 0.1, camera: cameras[0], cameras: cameras.slice(1), runners: runners.slice(0, 7) },
    lines: eyes.map(({ x, y, z, yaw, what }, i) => `  ${i + 1}.jpg  ${what}, at ${[x, y, z].map(v => Math.round(v * 10) / 10).join(', ')}, yaw ${(Math.round(yaw * 180 / Math.PI) + 360) % 360}`),
  }
}
