// What flies and meets a wall, over a real line: from the host through packets and prediction into every pair of ears.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHearing, type HearingView, type Params } from '../../src/audio/index.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { Point } from '../../src/map/contract.ts'
import { eyeHeight } from '../../src/sim/move.ts'
import { Button, Tool, type GameEvent } from '../../src/sim/types.ts'
import { createRandom } from '../../src/sim/random.ts'
import { TICK, tools } from '../../src/sim/tuning.ts'
import { play } from '../net/links.ts'
import { course, degrees, pitchDegrees, press, put } from '../sim/yard.ts'

type Contact = Extract<GameEvent, { type: 'impact' | 'bounce' }>
type Path = Parameters<typeof play>[0]['paths'][number]
interface Scene {
  /** The walls across the way, as the z of their near side. One below zero is in front of the shooter. */
  walls: [number, number]
  pillars?: [Point, Point][]
  /** Where the others stand. */
  others: [number, number][]
  button: number
  /** From step 600 up to this one, held or as a tap after every so many steps. */
  until?: number
  tap?: number
  /** Also in turn, for one shot after the other. */
  yaw?: number | number[]
  pitch?: number
  /** How the others walk, by slot and milliseconds. */
  walk?: (slot: number, ms: number) => number
  /** The others stand where they are and take no harm. */
  still?: boolean
  seed?: number
}
const lines = [0, 60, 150].flatMap((rtt): Path[] => [{ rtt }, { rtt, jitter: 20, loss: .03 }])

/** Runner 0 stands at the origin and uses a tool, once or for a while. Returns what the host knows of it, and what each screen is told and plays. */
function scene({ walls, pillars = [], others, button, until = 606, tap = 0, yaw = 0, pitch = 0, walk, still, seed }: Scene, path: Path) {
  const b = new LevelBuilder()
  b.box([-60, -1, -60], [80, 0, 60], { surface: 'wood' })
  b.box([-60, 0, walls[0] - 1], [80, 20, walls[0]], { surface: 'tile' })
  b.box([-60, 0, walls[1]], [80, 20, walls[1] + 1], { surface: 'iron' })
  for (const [from, to] of pillars) b.box(from, to, { surface: 'stone' })
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([0, 0, 0], 0)
  for (const [i, [x, z]] of others.entries()) b.spawn([x, 0, z], i)
  const told: (Contact & { seen: boolean[] })[] = [], hits: GameEvent[] = []
  let now = 0
  const screens = [0, ...others].map((_, self) => {
    const calls: { id: string; gain: number; at: number; owner: unknown }[] = []
    const add = (id: string, { gain = 1, owner }: Params = {}) => { if (/^(bounce|knock|impact)\./.test(id)) calls.push({ id, gain, at: now, owner }) }
    return { calls, events: [] as (Contact & { shown: boolean })[], view: { self, runners: [] } as HearingView, hearing: createHearing({ play: add, loop: () => ({ update() {}, stop() {} }) }) }
  })
  play({
    map: { ...course, level: b.finish(-20) }, steps: until + 394, seed, paths: screens.map(() => path),
    input: slot => ({ take(ms) {
      const t = Math.round(ms * TICK / 1000)
      const way = typeof yaw === 'number' ? yaw : yaw[Math.max(0, Math.floor((t - 560) / tools.breaker.wait)) % yaw.length]
      return press({ yaw: degrees(slot ? 0 : way), pitch: pitchDegrees(slot ? 0 : pitch), buttons: !slot && t >= 600 && t < until && (!tap || (t - 600) % tap < 6) ? button : 0, right: slot && walk ? walk(slot, ms) : 0 })
    } }),
    afterTick(w) {
      if (w.tick === 480) {
        put(w, 0, 0, .004, 0, { charges: 2, owned: 31, tool: Tool.breaker, toolNext: Tool.breaker }).ammo[Tool.breaker] = 12
        for (const [i, [x, z]] of others.entries()) put(w, i + 1, x, .004, z)
      } else if (still && w.tick > 480) for (const [i, [x, z]] of others.entries()) put(w, i + 1, x, .004, z, { health: 100, shield: 100 })
      for (const e of w.events) {
        if (e.type === 'hit') hits.push(e)
        if (e.type === 'bounce' || e.type === 'impact') told.push({ ...e, seen: w.runners.map(r => (!('pellets' in e) || Math.hypot(r.x - e.x, r.y - e.y, r.z - e.z) < 28) && w.space.sees(r.x, r.y + eyeHeight(r), r.z, e.x, e.y, e.z)) })
      }
    },
    picture(i, f, tick) {
      now = tick
      const { view, hearing, events } = screens[i]
      Object.assign(view, { body: f.self, ear: { x: f.self.x, y: f.self.y + 1.6, z: f.self.z }, runners: f.runners, projectiles: f.projectiles, tick: f.tick, news: f.net.serverTick, round: f.liveFrom })
      for (const event of f.events) {
        if ('pellets' in event) events.push({ ...event, shown: f.runners.some(r => r.slot === event.slot) })
        hearing.hear(event, view)
      }
      for (const at of f.cues) hearing.cue(at, view)
      hearing.frame(view, 1 / 60)
    },
  })
  return { told, hits, heard: screens.map(s => s.calls), events: screens.map(s => s.events) }
}
const count = (bits: number) => bits.toString(2).replaceAll('0', '').length
const size = (e: Contact) => count(e.pellets!) > 5 ? 3 : count(e.pellets!) > 2 ? 2 : 1
const pellets = (list: { id: string }[]) => list.map(c => c.id).filter(id => id.includes('.fragment.')).sort()
const names = (list: Contact[]) => list.map(e => `${e.type}.fragment.${size(e)}`).sort()

test('everybody hears each charge and each disc at its walls once, as loud as it was hard', () => {
  const full = { charge: 12, puck: 18 }
  for (const path of lines) for (const kind of ['charge', 'puck'] as const) {
    const { told, heard } = scene({ walls: [-13.3, 18.7], others: [[24, -.3], [24, 3.7]], button: kind === 'charge' ? Button.charge : Button.alt, yaw: 20, pitch: -12 }, path)
    // A lost packet may bring the news of the thrower's own in another order.
    const order = <T extends { gain: number }>(list: T[]) => list.sort((a, b) => b.gain - a.gain)
    const hard = order(told.filter(e => !(kind === 'charge' && e.speed! < .5)).map(e => ({ id: 'knock.' + e.surface, gain: Math.max(kind === 'puck' ? .35 : 0, Math.min(1, (e.speed! / full[kind]) ** .75)) })))
    assert.ok(hard.length > 2, `${hard.length} contacts`)
    for (const [i, all] of heard.entries()) {
      const calls = order(all.filter(c => c.id.startsWith('knock.'))), what = `${kind}, ${JSON.stringify(path)}, screen ${i}: ${calls.map(c => c.gain.toFixed(2))} of ${hard.map(c => c.gain.toFixed(2))}`
      assert.deepEqual(calls.map(c => c.id), hard.map(c => c.id), what)
      assert.ok(calls.every((c, n) => Math.abs(20 * Math.log10(c.gain / hard[n].gain)) < 2), what)
    }
  }
})

test('whoever walks behind a pillar hears each contact of a shot once, and only what was in sight', () => {
  // The first wall is in sight past the pillar, or right behind it.
  for (const path of lines) for (const way of [0, 1, -1]) for (const yaw of [0, 30]) {
    const { told, heard } = scene({ walls: [-5, 9], pillars: [[[1.98, 0, -1.9], [2.02, 20, -1.15]]], others: [[4, 0]], button: Button.fire, yaw, walk: (_, ms) => ms > 4700 ? way : 0 }, path)
    const what = `${JSON.stringify(path)}, way ${way}, ${yaw} degrees`
    assert.ok(told.length > 1 && told.length < 6, `${told.length} contacts`)
    if (yaw && !way) assert.ok(told.some(e => !e.seen[1]))
    assert.deepEqual(pellets(heard[0]), names(told), what + ', shooter')
    assert.deepEqual(pellets(heard[1]), names(told.filter(e => e.seen[1])), what)
    // Each of them is the pellets and their wall, and what is out of sight leaves nothing else.
    assert.equal(heard[1].length, pellets(heard[1]).length * 2, what)
  }
})

test('in a short corridor everybody hears both walls of a shot, however long the line', () => {
  // Also down at the floor, where the pellets arrive one after the other.
  for (const path of lines) for (const [near, yaw, pitch, x] of [[-2, 30, 0, 4], [-4, 325, -11, -4], [-4, 325, -12, -4]]) {
    const { told, heard } = scene({ walls: [near, 1], others: [[x, -1], [2.5 * x, 0]], button: Button.fire, yaw, pitch }, path)
    for (const type of ['bounce', 'impact']) assert.ok(told.some(e => e.type === type), type)
    for (const [i, calls] of heard.entries()) assert.deepEqual(pellets(calls), names(told.filter(e => e.seen[i])), `${JSON.stringify(path)}, screen ${i}, ${yaw} and ${pitch} degrees`)
    // The shooter does not wait for the host.
    if (!path.loss) assert.ok(heard[0].every(c => told.some(e => c.id.startsWith(e.type) && c.at < e.tick + 3)), `${JSON.stringify(path)}: ${heard[0].map(c => c.at)} of ${told.map(e => e.tick)}`)
  }
})

test('pellets that somebody stops are heard at no wall behind, by nobody', () => {
  // Straight on, and on their way back from the wall in front.
  for (const path of lines) for (const [yaw, turns] of [[60, 0], [30, 1]]) {
    const { told, hits, heard } = scene({ walls: [-2, 1], others: [[-1.7, -1], [4, -1]], button: Button.fire, yaw, pitch: -6 }, path)
    assert.equal(hits.length, 9)
    assert.deepEqual([told, ...heard].map(list => list.length), [turns, ...heard.map(() => turns * 2)], `${JSON.stringify(path)}, ${yaw} degrees`)
    for (const calls of heard) assert.deepEqual(pellets(calls), names(told))
  }
})

test('a disc on its way to somebody warns, however long the line, and nobody else', () => {
  for (const path of lines) {
    const { told, heard } = scene({ walls: [-5, 12], others: [[-5.64, 0], [20, 6]], button: Button.alt, yaw: 30, pitch: 2 }, path)
    assert.ok(told.length)
    const top = heard.map(calls => Math.max(...calls.filter(c => c.id.startsWith('bounce.puck')).map(c => c.gain)))
    assert.ok(top[1] > 1.3 && top[0] <= 1 && top[2] <= 1, `${JSON.stringify(path)}: ${top}`)
  }
})

test('the shooter hears each wall of each shot once, also when a correction moves a held trigger to another command or a tap to another step', () => {
  for (const tap of [0, 121]) for (const path of [{ rtt: 60, jitter: 20, loss: .03 }, { rtt: 150, jitter: 20, loss: .03 }, { rtt: 150, jitter: 70 }]) {
    const { told, heard } = scene({ walls: [-2, 1], others: [[12, -.5]], button: Button.fire, until: 1910, tap, yaw: 30 }, path)
    assert.ok(told.length > 20, `${told.length} contacts`)
    for (const calls of heard) assert.deepEqual(pellets(calls), names(told), `${tap}, ${JSON.stringify(path)}`)
  }
  // Both at once: the host has the shot one command earlier and one step later.
  const { told, heard } = scene({ walls: [-2, 1], others: [[4, 0]], button: Button.fire, until: 1910, yaw: 30, seed: 3 }, { rtt: 150, jitter: 20, loss: .03, every: 4 })
  for (const calls of heard) assert.deepEqual(pellets(calls), names(told))
})

test('a connection that breaks while pellets fly does not bring back the walls that were heard', () => {
  for (const rtt of [0, 60, 150]) for (let cut = 616; cut < 640; cut += 4) {
    const { told, heard } = scene({ walls: [-5, 3], others: [[4, 0]], button: Button.fire, yaw: 30 }, { rtt, cut })
    assert.equal(told.length, 2)
    assert.deepEqual(pellets(heard[0]), names(told), `${rtt} ms, at ${cut}`)
  }
})

test('the shooter hears no pellets that end behind a pillar, however long the line', () => {
  for (const path of lines) {
    const { told, heard } = scene({ walls: [-2, 3], pillars: [[[-1.85, 0, .4], [-.65, 20, 1.3]]], others: [[12, -1]], button: Button.fire, yaw: 30 }, path)
    assert.deepEqual(told.map(e => [e.type, e.seen[0]]), [['bounce', true], ['impact', false]])
    assert.deepEqual(heard[0].map(c => c.id), ['bounce.fragment.3', 'impact.tile'], JSON.stringify(path))
  }
})

test('pellets that came behind a pillar with their group stay silent, also those of them that land past its edge', () => {
  for (const path of lines) {
    const { told, heard } = scene({ walls: [-5.3, 2.7], pillars: [[[7, 0, 1.2], [7.4, 20, 2.2]]], others: [[40, 0]], button: Button.fire, yaw: 307, pitch: -1 }, path)
    assert.deepEqual(told.map(e => e.seen[0]), [true, true, false, true])
    assert.deepEqual(pellets(heard[0]), names(told.filter(e => e.seen[0])), JSON.stringify(path))
  }
})

test('pellets in sight do not tell who fired them, and those that nobody can hear tell nothing', () => {
  for (const path of lines) for (const x of [4, 72]) {
    const { told, events, heard } = scene({ walls: [-.6, .6], pillars: [[[x / 2 - .02, 0, -.24], [x / 2 + .02, 20, .24]]], others: [[x, 0], [-10, 0]], button: Button.fire }, path)
    assert.equal(told.length, 2)
    assert.deepEqual(events[1].map(e => [e.slot, e.seq, e.shot]), x === 4 ? [[-1, undefined, undefined], [-1, undefined, undefined]] : [], `${JSON.stringify(path)}, ${x} m`)
    assert.deepEqual(pellets(heard[1]), x === 4 ? names(told) : [])
    // Who sees the shooter is told of them, but not which command it was.
    assert.deepEqual(events[2].map(e => [e.slot, e.seq, e.shot]), [[0, undefined, undefined], [0, undefined, undefined]])
  }
})

test('two groups of one shot that arrive together at two places are two sounds', () => {
  const { told, heard } = scene({ walls: [-8, 6], others: [[5, 0]], button: Button.fire, yaw: 18 }, { rtt: 0 })
  assert.ok(told.length > 2)
  for (const calls of heard) assert.equal(new Set(calls.map(c => c.id + c.at + c.owner)).size, calls.length)
})

test('any shot in any yard: whoever sees a wall hears each group there once, and learns of nobody unseen', () => {
  const random = createRandom(752), some = (from: number, to: number) => from + (to - from) * random()
  let shots = 0, groups = 0, hidden = 0, all = 0, more = 0
  for (const path of lines) for (let n = 0; n < 9; n++) {
    const walls: [number, number] = [some(-12, -1), some(1, 12)], inside = () => some(walls[0] + .6, walls[1] - .6)
    const others = [some(-20, 20), some(-45, 45)].map((x): [number, number] => [x + Math.sign(x), inside()])
    const pillars = Array.from({ length: 4 }, (): [Point, Point] => { const x = some(-9, 9), z = inside(), a = some(.02, 1), b = some(.02, 1); return [[x - a, 0, z - b], [x + a, 20, z + b]] })
      .filter(([a, b]) => [[0, 0], ...others].every(([x, z]) => x < a[0] - .6 || x > b[0] + .6 || z < a[2] - .6 || z > b[2] + .6))
    const yaw = Array.from({ length: 12 }, () => some(0, 360)), pitch = some(-12, 8)
    const { told, events } = scene({ walls, pillars, others, button: Button.fire, until: 1910, yaw, pitch, still: true }, path)
    const what = JSON.stringify({ path, walls, pillars, others, yaw, pitch })
    shots += 12; groups += told.length
    for (const i of [1, 2]) {
      const key = (e: Contact) => `${e.tick} ${e.type} ${e.pellets} ${e.x.toFixed(1)}`
      assert.deepEqual(events[i].map(key).sort(), told.filter(e => e.seen[i]).map(key).sort(), what)
      for (const e of events[i]) { assert.ok(e.slot === -1 || e.shown, what); hidden += +(e.slot < 0) }
    }
    // The own pellets may come in other groups, because nobody knows yet who stands in their way. But each is heard once at each wall where the host tells of it.
    const each = (list: Contact[]) => list.flatMap(e => [...Array(9).keys()].filter(i => e.pellets! & 1 << i).map(i => `${Math.round((e.shot! - 603) / tools.breaker.wait)} ${e.type} ${i}`))
    const own = each(events[0]), once = new Set(own), due = each(told.filter(e => e.seen[0]))
    assert.equal(once.size, own.length, 'twice: ' + what)
    assert.deepEqual(due.filter(key => !once.has(key)), [], what)
    more += own.length - due.length; all += due.length
  }
  assert.ok(shots === 648 && groups > 1000 && hidden > 50, `${shots} shots, ${groups} groups, ${hidden} of somebody unseen`)
  // One that only grazes somebody on the host, or that lands in sight just after the rest of its group did behind a pillar.
  assert.ok(more < all / 500, `${more} of ${all} too many`)
})
