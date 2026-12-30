import { body, ram } from '../sim/tuning.ts'
import type { Command } from '../sim/types.ts'
import type { World } from '../sim/world.ts'
import { Bot, type Crew } from './bot.ts'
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
  const crew: Crew = { bots: [], watch: new Watch(world), routes, grips: [] }
  const bots = new Map<number, Bot>()
  options.slots.forEach((slot, i) => {
    const skill = Array.isArray(options.skill) ? options.skill[i] ?? 'regular' : options.skill
    const bot = new Bot(world, slot, abilities[skill], options.random, crew)
    bots.set(slot, bot)
    crew.bots.push(bot)
  })
  let last = -1
  const prepare = () => {
    if (world.tick === last) return
    if (last < 0 && routes) crew.grips = grips(world, routes.nav)
    last = world.tick
    crew.watch.step()
    if (!routes) return
    if (last % 6 === 0) routes.update()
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

/** Places from which each target of the map can be rammed, nearest first. */
function grips(world: World, nav: Nav): number[][] {
  return world.rules.targets.map(t => {
    const found: { n: number; far: number }[] = []
    for (let n = 0; n < nav.size; n++) {
      const dx = nav.x[n] - t.x, dy = nav.y[n] + body.eye - t.y, dz = nav.z[n] - t.z
      const far = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (far > ram.grip + t.radius - 0.35) continue
      const near = Math.min(1, (t.radius + 0.6) / far)
      if (world.space.sees(nav.x[n], nav.y[n] + body.eye, nav.z[n], t.x + dx * near, t.y + dy * near, t.z + dz * near)) found.push({ n, far })
    }
    return found.sort((a, b) => a.far - b.far).slice(0, 8).map(f => f.n)
  })
}
