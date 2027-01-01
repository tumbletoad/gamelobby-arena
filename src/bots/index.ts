import type { Target } from '../map/contract.ts'
import { body, ram } from '../sim/tuning.ts'
import type { Command } from '../sim/types.ts'
import type { World } from '../sim/world.ts'
import { Bot, type Crew, type Place } from './bot.ts'
import { Nav, type NavData } from './nav.ts'
import { Routes } from './routes.ts'
import { Watch } from './senses.ts'
import { abilities, type Skill } from './skill.ts'

export type { Skill } from './skill.ts'
export type { NavData } from './nav.ts'

export interface BotOptions {
  slots: number[]
  /** One skill for all, or one per entry of `slots`. */
  skill: Skill | Skill[]
  random(): number
  /** Navigation of this map, from its generated/nav.json. Without it bots only stroll and shoot. */
  nav?: NavData | null
}

export interface Bots {
  command(slot: number): Command
  readonly bots: ReadonlyMap<number, Bot>
}

/** Work per step on ways to new goals, in links looked at. */
const EFFORT = 900

export function createBots(world: World, options: BotOptions): Bots {
  const data = options.nav ?? (world.map as { nav?: NavData }).nav ?? null
  const routes = data ? new Routes(new Nav(data), world.space) : null
  const crew: Crew = { bots: [], watch: new Watch(world), routes, grips: [], places: [], first: null, asked: -Infinity, asks: world.rules.targets.length > 0 }
  const bots = new Map<number, Bot>()
  options.slots.forEach((slot, i) => {
    const skill = Array.isArray(options.skill) ? options.skill[i] ?? 'regular' : options.skill
    const bot = new Bot(world, slot, abilities[skill], options.random, crew)
    bots.set(slot, bot)
    crew.bots.push(bot)
  })
  let last = -1
  /** Where each target was when its places were looked for. */
  const looked: { x: number; y: number; z: number }[] = []
  const prepare = () => {
    if (world.tick === last) return
    last = world.tick
    crew.watch.step()
    if (!routes) return
    if (last % 6 === 0) routes.update()
    // A target may move with the machine. The places to ram it from move too.
    world.rules.targets.forEach((t, i) => {
      const at = looked[i]
      if (at && Math.hypot(t.x - at.x, t.y - at.y, t.z - at.z) < 0.5) return
      looked[i] = { x: t.x, y: t.y, z: t.z }
      crew.grips[i] = grips(world, routes.nav, t)
    })
    if (!crew.places.length) crew.places = places(world, routes.nav, crew.grips)
    routes.work(EFFORT)
  }
  return {
    bots,
    command(slot) {
      prepare()
      const bot = bots.get(slot)
      if (!bot) throw new RangeError('No bot in slot ' + slot)
      return bot.command()
    },
  }
}

/** Where people come by: whatever lies on the map, and its wheels. */
function places(world: World, nav: Nav, grips: number[][]): Place[] {
  const nodes = [...world.items.map(o => nav.nodeAt(o.x, o.y + 0.1, o.z)), ...grips.map(g => g[0] ?? -1)].filter(n => n >= 0)
  // The one in the middle of all places where lives begin in this way to play lies on the way of most people. A floor counts double.
  const far = nodes.map(n => world.spawns.reduce((sum, { at: [x, y, z] }) => sum + (nav.x[n] - x) ** 2 + (nav.z[n] - z) ** 2 + 4 * (nav.y[n] - y) ** 2, 0)), least = Math.min(...far)
  return nodes.map((node, i) => ({ node, x: nav.x[node], y: nav.y[node], z: nav.z[node], share: (least / far[i]) ** 2 }))
}

/** Places from which a target of the map can be rammed, nearest first. */
function grips(world: World, nav: Nav, t: Target): number[] {
  const found: { n: number; far: number }[] = []
  for (let n = 0; n < nav.size; n++) {
    const dx = nav.x[n] - t.x, dy = nav.y[n] + body.eye - t.y, dz = nav.z[n] - t.z
    const far = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (far > ram.grip + t.radius - 0.35) continue
    const near = Math.min(1, (t.radius + 0.6) / far)
    if (world.space.sees(nav.x[n], nav.y[n] + body.eye, nav.z[n], t.x + dx * near, t.y + dy * near, t.z + dz * near)) found.push({ n, far })
  }
  return found.sort((a, b) => a.far - b.far).slice(0, 8).map(f => f.n)
}
