import { parseArgs } from 'node:util'
import type { Bot } from '../../src/bots/bot.ts'
import type { Skill } from '../../src/bots/index.ts'
import { wayNames, type Nav } from '../../src/bots/nav.ts'
import type { Routes } from '../../src/bots/routes.ts'
import { TICK } from '../../src/sim/tuning.ts'
import type { World } from '../../src/sim/world.ts'
import { ensureNav, loadMap } from './maps.ts'
import { playRound } from './round.ts'

// Plays a round of the match runner again and prints what one bot is about, to find out why it did something.
// The report names seed, slot and second of every long stay.
//
//   node tools/play/why.ts --map sluice --bots 8 --seed 5 --slot 4 --from 20 --for 10
//   node tools/play/why.ts --map sluice --stays 8     the same for the long stays of eight rounds

/** What a bot keeps to itself. Only this tool looks at it. */
interface Inside {
  crew: { routes: Routes | null }
  field: { dist: Float32Array } | null
  link: number; coming: number
  targetX: number; targetY: number; targetZ: number
  wishX: number; wishZ: number
  escapeUntil: number
}

const { values } = parseArgs({ options: {
  map: { type: 'string' }, bots: { type: 'string', default: '6' }, skill: { type: 'string', default: 'hard' }, seed: { type: 'string', default: '1' },
  slot: { type: 'string', default: '0' }, from: { type: 'string', default: '0' }, for: { type: 'string', default: '8' }, every: { type: 'string', default: '0.5' }, stays: { type: 'string' },
} })
if (!values.map) { console.log('node tools/play/why.ts --map <id> --seed 5 --slot 4 --from 20 [--for 8] [--every 0.5] [--bots 6] [--skill hard]\nnode tools/play/why.ts --map <id> --stays <rounds> [--seed 1]'); process.exit(2) }

const map = await loadMap(values.map), nav = await ensureNav(values.map, 6, text => console.error(text))
const from = Number(values.from) * TICK, until = from + Number(values.for) * TICK, every = Math.max(1, Math.round(Number(values.every) * TICK))
const f = (...v: number[]) => v.map(x => x.toFixed(1)).join(',')
const link = (nav: Nav, k: number) => k < 0 ? '-' : `${wayNames[nav.way[k]]} to ${f(nav.x[nav.to[k]], nav.y[nav.to[k]], nav.z[nav.to[k]])}`

function describe(world: World, bot: Bot) {
  const me = bot as unknown as Inside, { r, plan } = bot, nav = me.crew.routes!.nav
  const here = nav.nodeAt(r.x, r.y, r.z, world.space, r.ride), foe = bot.senses.contacts.find(c => c.visible && c.noticed)
  return [
    (world.tick / TICK).toFixed(1).padStart(6), `at ${f(r.x, r.y, r.z)}`, `moves ${f(r.vx, r.vy, r.vz)}`,
    !r.alive ? 'DEAD' : r.water ? 'water ' + r.water : r.grounded ? r.ride >= 0 ? 'rides ' + r.ride : 'ground' : 'air',
    `plan ${plan.kind} ${plan.act} ${plan.index} at ${f(plan.x, plan.y, plan.z)}`, `way left ${me.field && here >= 0 ? me.field.dist[here].toFixed(1) + ' s' : '?'}`,
    `on ${link(nav, me.link)}`, `next ${link(nav, me.coming)}`, `target ${f(me.targetX, me.targetY, me.targetZ)}`, `wish ${f(me.wishX, me.wishZ)}`,
    me.escapeUntil > world.tick ? 'FREEING ITSELF' : '', foe ? 'sees ' + foe.slot : '',
  ].filter(Boolean).join(' | ')
}

const DONE = Symbol()
function play(seed: number, watch: (world: World, bots: ReadonlyMap<number, Bot>) => void) {
  try {
    return playRound({ map, nav, bots: Number(values.bots), skills: values.skill.split(',') as Skill[], seed, settings: {}, trace: false, watch: (world, crew) => watch(world, crew.bots) })
  } catch (e) { if (e !== DONE) throw e }
}
const first = Number(values.seed)
if (values.stays) for (let seed = first; seed < first + Number(values.stays); seed++) {
  const lines = new Map<number, Map<number, string>>()
  const record = play(seed, (world, bots) => {
    if (world.tick % every) return
    for (const [slot, bot] of bots) {
      let own = lines.get(slot)
      if (!own) lines.set(slot, own = new Map())
      own.set(world.tick, describe(world, bot))
    }
  })!
  for (const s of [...record.stays, ...record.circles]) {
    console.log(`\nSeed ${seed}, slot ${s.slot}, ${s.seconds} s at ${s.at.join(', ')} from second ${s.time}, ${s.plan}`)
    for (const [tick, text] of lines.get(s.slot)!) if (tick >= (s.time - 2) * TICK && tick <= (s.time + Math.min(s.seconds, Number(values.for))) * TICK) console.log(text)
  }
} else play(first, (world, bots) => {
  if (world.tick > until) throw DONE
  if (world.tick >= from && world.tick % every === 0) console.log(describe(world, bots.get(Number(values.slot))!))
})
