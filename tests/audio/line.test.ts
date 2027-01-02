// What flies and meets a wall, over a real line: from the host through packets and prediction into every pair of ears.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHearing, type HearingView, type Params } from '../../src/audio/index.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { Point } from '../../src/map/contract.ts'
import { eyeHeight } from '../../src/sim/move.ts'
import { Button, Tool, type GameEvent } from '../../src/sim/types.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { play } from '../net/links.ts'
import { course, degrees, pitchDegrees, press, put } from '../sim/yard.ts'

type Contact = Extract<GameEvent, { type: 'impact' | 'bounce' }>
type Path = Parameters<typeof play>[0]['paths'][number]
interface Scene {
  /** The walls across the way, as the z of their near side. One below zero is in front of the shooter. */
  walls: [number, number]
  pillar?: [Point, Point]
  /** Where the others stand. */
  others: [number, number][]
  button: number
  yaw?: number
  pitch?: number
  /** How the others walk, by slot and milliseconds. */
  walk?: (slot: number, ms: number) => number
}
const lines = [0, 60, 150].flatMap((rtt): Path[] => [{ rtt }, { rtt, jitter: 20, loss: .03 }])

/** Runner 0 stands at the origin and uses a tool once. Returns what the host knows of it and what each screen plays. */
function scene({ walls, pillar, others, button, yaw = 0, pitch = 0, walk }: Scene, path: Path) {
  const b = new LevelBuilder()
  b.box([-60, -1, -60], [60, 0, 60], { surface: 'wood' })
  b.box([-60, 0, walls[0] - 1], [60, 20, walls[0]], { surface: 'tile' })
  b.box([-60, 0, walls[1]], [60, 20, walls[1] + 1], { surface: 'iron' })
  if (pillar) b.box(pillar[0], pillar[1], { surface: 'stone' })
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([0, 0, 0], 0)
  for (const [i, [x, z]] of others.entries()) b.spawn([x, 0, z], i)
  const told: (Contact & { seen: boolean[] })[] = [], hits: GameEvent[] = []
  let now = 0
  const screens = [0, ...others].map((_, self) => {
    const calls: { id: string; gain: number; at: number }[] = []
    const add = (id: string, { gain = 1 }: Params = {}) => { if (/^(bounce|knock|impact)\./.test(id)) calls.push({ id, gain, at: now }) }
    return { calls, view: { self, runners: [] } as HearingView, hearing: createHearing({ play: add, loop: () => ({ update() {}, stop() {} }) }) }
  })
  play({
    map: { ...course, level: b.finish(-20) }, steps: 1000, paths: screens.map(() => path),
    input: slot => ({ take(ms) {
      const t = Math.round(ms * TICK / 1000)
      return press({ yaw: degrees(slot ? 0 : yaw), pitch: pitchDegrees(slot ? 0 : pitch), buttons: !slot && t >= 600 && t < 606 ? button : 0, right: slot && walk ? walk(slot, ms) : 0 })
    } }),
    afterTick(w) {
      if (w.tick === 480) {
        put(w, 0, 0, .004, 0, { charges: 2, owned: 31, tool: Tool.breaker, toolNext: Tool.breaker }).ammo[Tool.breaker] = 12
        for (const [i, [x, z]] of others.entries()) put(w, i + 1, x, .004, z)
      }
      for (const e of w.events) {
        if (e.type === 'hit') hits.push(e)
        if (e.type === 'bounce' || e.type === 'impact') told.push({ ...e, seen: w.runners.map(r => w.space.sees(r.x, r.y + eyeHeight(r), r.z, e.x, e.y, e.z)) })
      }
    },
    picture(i, f, tick) {
      now = tick
      const { view, hearing } = screens[i]
      Object.assign(view, { body: f.self, ear: { x: f.self.x, y: f.self.y + 1.6, z: f.self.z }, runners: f.runners, projectiles: f.projectiles, tick: f.tick, news: f.net.serverTick, round: f.liveFrom })
      for (const event of f.events) hearing.hear(event, view)
      for (const at of f.cues) hearing.cue(at, view)
      hearing.frame(view, 1 / 60)
    },
  })
  return { told, hits, heard: screens.map(s => s.calls) }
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
    const { told, heard } = scene({ walls: [-5, 9], pillar: [[1.98, 0, -1.9], [2.02, 20, -1.15]], others: [[4, 0]], button: Button.fire, yaw, walk: (_, ms) => ms > 4700 ? way : 0 }, path)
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
