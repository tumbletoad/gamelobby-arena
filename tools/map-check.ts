// Looks for what is wrong with a map and says it in plain words. tools/map.mjs calls it.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { MapSim, Point } from '../src/map/contract.ts'
import { modes, simFor } from '../src/map/modes.ts'
import { idle } from '../src/sim/runner.ts'
import { createRandom } from '../src/sim/random.ts'
import { Blocks, createTrace, type Solid } from '../src/sim/solids.ts'
import { Space } from '../src/sim/space.ts'
import { TICK, body } from '../src/sim/tuning.ts'
import { World } from '../src/sim/world.ts'
import { loadMap, optionsFor, readNav } from './play/maps.ts'
import { playRound } from './play/round.ts'

type Say = (text: string) => void
interface About { practice?: true; work?: string; name: string; modeName: string; description: string; teams: number; players: [number, number]; settings: { id: string; kind: string; default: string | number | boolean; min?: number; max?: number; step?: number; options?: { value: string }[] }[] }

const place = (p: Point) => `(${p.map(v => Math.round(v * 10) / 10).join(', ')})`

/** Everything about the entry in the lobby. */
function entry({ practice, name, modeName, description, teams, players, settings }: About, sim: MapSim, wrong: Say) {
  if (!name || name.length > 80) wrong('map.json: the name needs 1 to 80 letters.')
  if (!modeName || modeName.length > 40) wrong('map.json: modeName is the name of the way to play that is only here, in 1 to 40 letters.')
  if (!description || description.length > 600) wrong('map.json: the description needs 1 to 600 letters.')
  if (teams !== 0 && teams !== 2) wrong('map.json: teams is 0 for a free for all, or 2.')
  if (teams !== sim.teams) wrong(`map.json has ${teams} teams, sim.ts has ${sim.teams}.`)
  const [least, most] = players
  if (!(least >= 1 && least <= most && most <= 8)) wrong('map.json: players is the least and the most, from 1 to 8.')
  if (most !== (sim.seats ?? 8)) wrong(`map.json lets ${most} play, sim.ts has ${sim.seats ?? 'no'} seats, which means ${sim.seats ?? 8}.`)
  if (!!practice !== !!sim.practice) wrong(practice ? 'map.json says practice, and sim.ts does not.' : 'sim.ts says practice, and map.json does not.')
  if (teams && most % teams) wrong('map.json: a map for two teams needs an even number of players.')
  for (const s of settings) {
    if (!/^[a-z][a-zA-Z0-9-]{0,47}$/.test(s.id)) wrong(`map.json: the setting "${s.id}" needs an id of letters and digits.`)
    if (s.kind === 'number' ? !(typeof s.default === 'number' && s.min! <= s.default && s.default <= s.max! && s.step! > 0) : s.kind === 'choice' ? !s.options?.some(o => o.value === s.default) : s.kind !== 'toggle' || typeof s.default !== 'boolean')
      wrong(`map.json: the setting "${s.id}" has a default that does not fit it. Kinds are number, choice and toggle.`)
  }
}

/** Whether every plane of `outer` has all corners of the box of `inner` behind it. */
const inside = (inner: Solid, outer: Solid) => {
  for (let i = 0; i < outer.planes.length; i += 4) {
    const far = [0, 1, 2].reduce((sum, k) => sum + outer.planes[i + k] * (outer.planes[i + k] > 0 ? inner.max[k] : inner.min[k]), 0)
    if (far > outer.planes[i + 3] + 1e-6) return false
  }
  return true
}

/** Whether the middle of the view of somebody who starts here holds only sky and void. Borders that nobody sees do not count. */
export function empty(space: Space, [x, y, z]: Point, yaw: number): boolean {
  const t = createTrace(), eye = y + body.eye
  let solid = 0, all = 0
  for (let side = -12; side <= 12; side += 3) for (let up = -8; up <= 8; up += 2) {
    const a = (yaw + side) * Math.PI / 180, b = up * Math.PI / 180, flat = Math.cos(b) * 40
    all++
    if (space.sweep(t, x, eye, z, x - Math.sin(a) * flat, eye + Math.sin(b) * 40, z - Math.cos(a) * flat, 0, 0, 0, Blocks.sight).t < 1) solid++
  }
  return solid < all / 4
}

/** Starts, items and solids. `spaces` are the moments of the machine, and `returns` those in which somebody may start. */
function shape({ level, practice }: MapSim, spaces: Space[], returns: Space[], [, most]: [number, number], wrong: Say, hint: Say) {
  const t = createTrace(), once = new Set<string>(), tell = (say: Say, text: string) => { if (!once.has(text)) { once.add(text); say(text) } }
  const spots = [...level.spawns.map(s => [`The start at ${place(s.at)}`, s.at] as const), ...level.items.map(i => [`The ${i.kind} at ${place(i.at)}`, i.at] as const)]
  for (const space of new Set([...spaces, ...returns])) {
    for (const [i, [name, [x, y, z]]] of spots.entries()) {
      // A thing floats, so it may lie on a slope.
      const start = i < level.spawns.length, half = start ? 0.45 : 0.25, low = start ? 0.07 : 0.35
      if (!(start ? returns : spaces).includes(space)) continue
      if (space.sweep(t, x, y + low + 0.75, z, x, y + low + 0.75, z, half, 0.75, half, 1).inside) tell(wrong, `${name} sticks into ${t.solid?.name ?? 'a solid'}.`)
      else if (space.sweep(t, x, y + 0.95, z, x, y - 0.4, z, 0.3, 0.9, 0.3, 1).t === 1) tell(wrong, `${name} hangs in the air.`)
    }
    if (!returns.includes(space)) continue
    for (const { at, yaw } of level.spawns) for (const turn of [-5, 0, 5]) {
      const a = (yaw + turn) * Math.PI / 180, y = at[1] + body.eye, far = space.ray(t, at[0], y, at[2], at[0] - Math.sin(a) * 12, y, at[2] - Math.cos(a) * 12, 1).t * 12
      if (far < 12 && !turn) tell(hint, `The start at ${place(at)} looks at ${t.solid?.name ?? 'a solid'} from ${far.toFixed(0)} m. Give a first look of 12 m.`)
    }
    for (const { at, yaw } of level.spawns) if (empty(space, at, yaw)) tell(wrong, `The start at ${place(at)} looks into the void. Turn it to a way out, with something solid in the middle of the view within 40 m.`)
  }
  for (const [i, a] of spots.entries()) for (const b of spots.slice(0, i)) if (Math.hypot(...a[1].map((v, k) => v - b[1][k])) < 1.4) wrong(`${a[0]} is on top of ${b[0].replace('The', 'the')}.`)
  const teams = new Set(level.spawns.map(s => s.team).filter(team => team >= 0))
  for (const team of teams.size ? teams : [-1]) {
    const count = level.spawns.filter(s => s.team === -1 || s.team === team).length, need = teams.size ? most / 2 : most
    if (count < need) wrong(`${teams.size ? `Team ${team} has` : 'There are'} ${count} starts for ${need} runners.`)
    else if (!practice && returns.length > 1 && count < need * 1.5) hint(`${teams.size ? `Team ${team} has` : 'There are'} ${count} starts for ${need} runners. ${Math.ceil(need * 1.5)} or more keep a return from being guessed.`)
  }
  for (const a of level.solids) for (const b of level.solids) if (a !== b && a.blocks === b.blocks && inside(a, b)) hint(`${a.name ?? 'A solid'} lies completely inside ${b.name ?? 'another'} and does nothing.`)
}

/** A round just after everybody got a place to start. */
function opening(sim: MapSim, runners: number, seed: number): World {
  const world = new World(sim, { teams: Array.from({ length: runners }, (_, i) => sim.teams ? i % sim.teams : -1), settings: {}, random: createRandom(seed) })
  world.step([])
  return world
}

/** Deals out many openings and reports those who see an enemy before anybody has moved. */
export function openings(sim: MapSim, runners: number, count = 200): string[] {
  const found = new Set<string>()
  for (let seed = 1; seed <= count; seed++) {
    const world = opening(sim, runners, seed)
    for (const a of world.runners) for (const b of world.runners) if (world.enemies(a, b) && world.space.shows(a, b)) found.add(`${place([a.x, a.y, a.z])} sees the one at ${place([b.x, b.y, b.z])}`)
  }
  return [...found]
}

/** What the core relies on in the rules, for the settings that somebody starts with. */
function rules(sim: MapSim, settings: Record<string, string | number | boolean>, slots: number, wrong: Say) {
  const world = new World(sim, { teams: Array.from({ length: slots }, (_, i) => sim.teams ? i % sim.teams : -1), settings, random: createRandom(1), countdown: 0 })
  for (let i = 0; i < TICK; i++) world.step(world.runners.map(() => idle(i, 0, 0)))
  const { state, fields, announcements = [], points, score, work } = world.rules
  for (const name of Object.keys(state)) if (!(name in fields)) wrong(`sim.ts: state.${name} is missing in fields, so nobody but the host gets it.`)
  for (const [name, value] of Object.entries(state)) if (!Number.isFinite(value)) wrong(`sim.ts: state.${name} is ${value}. Only numbers are sent.`)
  if (points.length !== slots) wrong(`sim.ts: points has ${points.length} places for ${slots} slots.`)
  if (score?.ends && !(score.ends in state)) wrong(`sim.ts: score.ends names state.${score.ends}, which does not exist.`)
  return { known: new Set(announcements), work: !!work }
}

/** Returns whether nothing is wrong. `ways` brings the ways of the bots up to date and returns what is wrong with them. `pack` writes the package to a folder and says what it weighs. */
export async function check(id: string, root: string, ways: () => Promise<string[]>, pack: (out: string) => Promise<void>): Promise<boolean> {
  const folder = join(root, 'maps', id), about = JSON.parse(readFileSync(join(folder, 'map.json'), 'utf8')) as About
  const faults: string[] = [], hints: string[] = [], wrong: Say = text => faults.push(text), hint: Say = text => hints.push(text)
  const sim = await loadMap(id), scenes = (await optionsFor(id)).scenes ?? [{}]
  if (sim.id !== id) wrong(`sim.ts: the id is "${sim.id}" and should be "${id}", like the folder.`)
  entry(about, sim, wrong)
  if (scenes.length > 8) wrong(`sim.ts exports ${scenes.length} scenes. Bots remember at most 8.`)
  if (scenes.length === 1 && sim.level.movers.length) hint('sim.ts exports no scenes, so bots only know the machine as it stands at the start.')
  const spaces = scenes.map(scene => {
    const space = new Space(sim.level), made = sim.rules({ settings: {}, slots: about.players[1], level: sim.level, random: () => 0 })
    Object.assign(made.state, scene.state)
    made.machine(scene.tick ?? 0, space.machine)
    space.turn()
    return space
  })
  const world = opening(sim, about.players[1], 1)
  // Where nobody returns during a round, only the opening counts.
  const never = (world.rules.respawn?.(world.runners[0], world) ?? 0) >= 300 * TICK
  shape(sim, spaces, never ? [world.space] : [world.space, ...spaces], about.players, wrong, hint)
  const settings = Object.fromEntries(about.settings.map(s => [s.id, s.default])), { known, work } = rules(sim, settings, about.players[1], wrong)
  if (work !== !!about.work) wrong(work ? 'sim.ts counts work, and map.json gives that column no name in "work".' : 'map.json names a column in "work", and sim.ts has no work.')
  // A practice map has one way to play. Its targets may stand in sight, and no round ends it.
  const plays: [string, MapSim][] = sim.practice ? [] : [['', sim], ...Object.keys(modes).map((mode): [string, MapSim] => [' of ' + mode, simFor(sim, mode)])]
  for (const [of, map] of plays) {
    if (of) rules(map, {}, about.players[1], wrong)
    const views = openings(map, about.players[1])
    for (const view of views.slice(0, 5)) wrong(`At the opening${of}, the runner at ${view}.`)
    if (views.length > 5) wrong(`And ${views.length - 5} more views between starts.`)
  }
  if (!sim.practice) {
    // Where everybody returns when only kills count. The machine rests then.
    if (!sim.level.free) hint('No b.free(...) in layout.ts, so runners return at the starts when only kills count.')
    const { spawns = [] } = simFor(sim, 'deathmatch'), rest = opening(simFor(sim, 'deathmatch'), about.players[1], 1).space
    shape({ ...sim, level: { ...sim.level, spawns, solids: [] } }, [rest], [rest], about.players, wrong, hint)
  }

  // The slow parts at the same time: types, the map's own tests, and the package.
  const node = (...args: string[]) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' })
  console.log('Types and tests')
  const own = node(fileURLToPath(import.meta.resolve('typescript/bin/tsc')), '--noEmit').stdout.split('\n').filter(line => line.startsWith(`maps/${id}/`))
  for (const line of own.slice(0, 8)) wrong(line.trim())
  const tests = readdirSync(folder).filter(file => file.endsWith('.test.ts')).map(file => `maps/${id}/${file}`)
  if (tests.length) {
    const { status, stdout } = node('--test', '--test-reporter=tap', ...tests)
    if (status) for (const [, name] of stdout.matchAll(/^\s*not ok \d+ - (.*)$/gm)) if (!name.includes('.test.ts')) wrong(`The test "${name}" fails.`)
  }

  console.log('Where bots can go')
  // The same place is often wrong in several scenes.
  for (const problem of new Set((await ways()).map(text => text.replace(/, scene \d+/, '')))) wrong(problem[0].toUpperCase() + problem.slice(1) + '.')

  if (plays.length) console.log('A round with bots')
  const count = Math.max(2, about.players[1])
  for (const [of, map] of plays) {
    const round = playRound({ map, nav: readNav(id), bots: count, skills: ['hard'], seed: 1, settings: of ? {} : settings, trace: false })
    const best = Math.max(...round.course.flat(), 0)
    console.log(`  ${count} bots${of && ', a round' + of}, ${(round.seconds / 60).toFixed(1)} minutes, ${round.kills.length} kills, best score ${best}, ${round.winner === null ? 'a draw' : `won by ${map.teams ? 'team' : 'slot'} ${round.winner}`}`)
    if (round.seconds >= 59 * 60) wrong(`The round${of} with bots never ended.`)
    if (!best) wrong(`The bots got no points in a whole round${of}. Look at goals() and at the scenes.`)
    else if (round.winner === null) hint(`Nobody won the round${of} with bots. Look at goals(), or ask for fewer points.`)
    if (round.stuck / round.alive > 0.05) hint(`The bots were stuck for ${(round.stuck / round.alive * 100).toFixed(0)}% of their time in the round${of}, first at ${round.stuckAt.slice(0, 3).map(place).join(', ')}.`)
    if (!of) for (const name of Object.keys(round.announced)) { const plain = name.replace(/ -?[\d.]+$/, ''); if (!known.has(plain) && !plain.includes('.')) wrong(`sim.ts announces "${plain}", which is missing in announcements. Only the host hears it.`) }
  }

  console.log('The package')
  const out = join(root, '.audit/map', id)
  mkdirSync(join(root, '.audit/map'), { recursive: true })
  try { await pack(out) } catch (error) { wrong((error as Error).message) }
  rmSync(out, { recursive: true, force: true }); rmSync(out + '.js', { force: true })

  for (const text of new Set(hints)) console.log('Look at  ' + text)
  // Several checks can find the same fault.
  const named = new Set(faults)
  for (const text of named) console.log('Wrong    ' + text)
  console.log(named.size ? `${named.size} ${named.size > 1 ? 'things are' : 'thing is'} wrong with ${about.name}.` : `Nothing is wrong with ${about.name}.`)
  return !faults.length
}
