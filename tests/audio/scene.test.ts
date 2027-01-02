import { strict as assert } from 'node:assert'
import { existsSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { createScene, type Bit } from '../../src/audio/scene.ts'
import { Shape } from '../../src/audio/shape.ts'
import type { MapSim } from '../../src/map/contract.ts'
import type { Vec } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { Blocks, type Solid } from '../../src/sim/solids.ts'
import { Space } from '../../src/sim/space.ts'
import { TICK } from '../../src/sim/tuning.ts'

test('single sounds come from their places, never in the same rhythm and only nearby', () => {
  const heard: { id: string; t: number; x: number }[] = [], places = [{ x: 0, y: 0, z: 0 }, { x: 8, y: 0, z: 0 }, { x: 300, y: 0, z: 0 }]
  let t = 0
  const scene = createScene({ play: (id, params) => { heard.push({ id, t, x: params!.position!.x }) } }, [
    { id: 'drop', at: places, every: [1, 9] }, { id: 'far', at: places[2], every: [1, 2] }, { id: 'valve', at: places[0], every: [1, 2], gain: .5 },
  ], ({ x }) => x !== 0 || t < 100, createRandom(5))
  for (; t < 400; t += 1 / 60) scene.update({ x: 2, y: 1.6, z: 0 }, 1 / 60)
  const drops = heard.filter(h => h.id === 'drop'), pauses = drops.slice(1).map((h, i) => h.t - drops[i].t)
  assert.ok(drops.length > 60 && pauses.every(p => p > .9 && p < 9.1))
  assert.ok(new Set(pauses.map(p => p.toFixed(1))).size > 25)
  assert.ok(drops.every((h, i) => h.x < 100 && (i === 0 || h.t > 100 || h.x !== drops[i - 1].x)))
  assert.ok(!heard.some(h => h.id === 'far') && heard.some(h => h.id === 'valve') && !heard.some(h => h.id === 'valve' && h.t > 103))
})

test('a long frame does not set off everything at once', () => {
  let count = 0
  const scene = createScene({ play() { count++ } }, Array.from({ length: 20 }, () => ({ id: 'drop', at: { x: 0, y: 0, z: 0 }, every: [5, 9] as const })), undefined, createRandom(3))
  scene.update({ x: 0, y: 0, z: 0 }, 60)
  assert.ok(count < 4)
})

test('the only place in reach sounds again and again', () => {
  const heard: number[] = []
  const scene = createScene({ play: (_, params) => { heard.push(params!.position!.x) } }, [{ id: 'drop', at: [{ x: 0, y: 0, z: 0 }, { x: 90, y: 0, z: 0 }], every: [1, 2] }], undefined, createRandom(5))
  for (let t = 0; t < 60; t += 1 / 60) scene.update({ x: 2, y: 1.6, z: 0 }, 1 / 60)
  assert.ok(heard.length > 30 && heard.every(x => x === 0))
})


type Machinery = Record<string, number>
/** One cycle of the machine of each map in two minutes, as numbers for its own rules. A new map stands in each of its `scenes` in turn. */
const cycles: Record<string, (state: Machinery, t: number) => void> = {
  // From one flooded chamber to the other and back.
  sluice: (state, t) => { state.balance = Math.round(most * Math.sin(2 * Math.PI * t / 120)) },
  // The light visits every station, so each mirror and each shutter turns. Only with a departure set do the mirrors travel. Without one they jump.
  heliostat(state, t) {
    const stop = Math.floor(t / 24), left = (stop * 24 + 5) * TICK
    Object.assign(state, { from: stop, to: (stop + 1) % 5, left, next: -1, go: 1 })
    for (let i = 0; i < 5; i++) { state['shut' + i] = +(i === state.to); state['turn' + i] = left }
  },
  // Both decks go all the way up and down. Then the great wheel lets go and the water comes up to the head.
  counterweight(state, t) {
    const way = [0, 6.5, -6.5, 3.25, 0], i = Math.min(3, Math.floor(t / 15))
    Object.assign(state, { from: way[i], to: way[i + 1], left: i * 15 * TICK, fall: t < 75 ? 0 : 75 * TICK })
  },
  starter: (state, t) => { state.called = (Math.floor(t / 30) * 30 + 5) * TICK },
}
let most = 0
/** Takes whatever the art of a map does to a picture that nobody sees. */
const blank: any = new Proxy(function () {}, { get: (_, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => 0 : blank, apply: () => blank, construct: () => blank, set: () => true })
/** Whether a point lies behind every face of one of these. On the face itself it is still in the air. */
const holds = (solids: readonly Solid[], x: number, y: number, z: number) => solids.some(({ planes, min, max, blocks }) => {
  if (!(blocks & (Blocks.shots | Blocks.sight)) || x < min[0] || x > max[0] || y < min[1] || y > max[1] || z < min[2] || z > max[2]) return false
  for (let i = 0; i < planes.length; i += 4) if (planes[i] * x + planes[i + 1] * y + planes[i + 2] * z >= planes[i + 3] - 1e-9) return false
  return true
})
async function load(id: string, slots = 8) {
  const folder = id === 'starter' ? '../../tools/map-starter/' : `../../maps/${id}/`, { sim, full, scenes } = await import(folder + 'sim.ts') as { sim: MapSim; full?: number; scenes?: { state: Machinery }[] }
  const bits: Bit[] = [], quiet = { update() {}, stop() {} }, audio = { play() {}, loop: () => quiet, score() {}, scene(list: readonly Bit[]) { bits.push(...list); return quiet } }
  if (id === 'starter') {
    let map: any
    (globalThis as any).arena = (it: object) => { map = it }
    await import(folder + 'index.ts')
    await map.view(new Proxy({ audio, still: false }, { get: (own: any, key) => own[key] ?? (key in own ? own[key] : blank) }))
  } else (await import(folder + 'sound/index.ts')).createMachineSound(audio, sim.level, 0)
  const rules = sim.rules({ settings: {}, slots, level: sim.level, random: () => .5 }), shape = new Shape(sim.level), space = new Space(sim.level)
  most = full ?? 0
  return {
    bits, shape, sim, state: rules.state, poses: space.machine.poses,
    /** Sets the machine as the rules do at this second. */
    at(t: number) { rules.machine(Math.round(t * TICK), space.machine); shape.follow(space.machine) },
    cycle(t: number) { const go = cycles[id]; if (go) go(rules.state, t); else if (scenes) Object.assign(rules.state, scenes[Math.floor(t / 120 * scenes.length)].state); this.at(t) },
    /** The moving part that covers a point, or -1. */
    cover({ x, y, z }: Vec) {
      return sim.level.movers.findIndex(({ solids }, i) => {
        const pose = space.machine.poses[i], c = Math.cos(pose.yaw), s = Math.sin(pose.yaw), dx = x - pose.x, dz = z - pose.z
        return holds(solids, c * dx - s * dz, y - pose.y, s * dx + c * dz)
      })
    },
    /** Reckoned from the walls themselves, not by what the sound asks: does this point stand in something, or in water? */
    buried(p: Vec) { return holds(sim.level.solids, p.x, p.y, p.z) || this.cover(p) >= 0 ? 'inside something' : space.water(p.x, p.y, p.z) > p.y ? 'under water' : '' },
  }
}
/** Points that a moving part covers and leaves free again within a cycle, as a careless map might set them: near the end of a part on its way, because a mirror turns about its middle. */
function swept(map: Awaited<ReturnType<typeof load>>) {
  const { movers } = map.sim.level, found: Vec[] = [], covered: boolean[][] = []
  for (let t = 3; t < 120; t += 2.3) {
    map.cycle(t)
    movers.forEach(({ solids }, i) => {
      const { x, y, z, yaw } = map.poses[i], c = Math.cos(yaw), s = Math.sin(yaw), { min, max } = solids[Math.floor(t) % solids.length], [dx, dy, dz] = min.map((v, k) => v + (max[k] - v) * (k ? .5 : .9))
      found.push({ x: x + c * dx + s * dz, y: y + dy, z: z + c * dz - s * dx })
    })
  }
  for (let t = 0; t < 120; t += .5) { map.cycle(t); covered.push(found.map(p => map.cover(p) >= 0)) }
  // Free first, then covered, then free: somebody passes by.
  return found.filter((_, i) => { const row = covered.map(at => at[i]), from = row.indexOf(true, row.indexOf(false)); return row.includes(false) && from >= 0 && row.includes(false, from) }).slice(0, 6)
}
const places = (bit: Bit) => (Array.isArray(bit.at) ? bit.at : [bit.at]) as readonly Vec[]

// The Range has a shaft that turns and no single sounds.
for (const id of [...readdirSync('maps').filter(id => id !== 'range' && existsSync(`maps/${id}/sound/index.ts`)), 'starter']) test(`on ${id} nothing begins inside a thing or under water while the machine runs, and everything is heard within ten minutes`, async () => {
  const map = await load(id), heard = new Map<string, number>(), wrong = new Set<string>(), own = map.bits.flatMap(places), passed = swept(map), spots = [...own, ...passed], free = spots.map(() => 0)
  // Every map with a machine has to put the guard to the test, whatever its own places are.
  if (map.sim.level.movers.length) { assert.ok(passed.length, 'no part passes any point'); map.bits.push({ id: 'passed', at: passed, every: [.2, .6] }) }
  let t = 0
  // The same sound may stand in the list twice, so each gets a name of its own.
  const scene = createScene({ play(name, params) { heard.set(name, (heard.get(name) ?? 0) + 1); const why = map.buried(params!.position!); if (why) wrong.add(`${name} ${JSON.stringify(params!.position)} ${why} after ${(t % 120).toFixed(1)} s`) } },
    map.bits.map((bit, i) => ({ ...bit, id: bit.id + ' ' + i })), place => map.shape.free(place), createRandom(7))
  for (let n = 0; t < 600; t = ++n / 10) {
    map.cycle(t % 120)
    // Somebody stands at each thing for some seconds.
    const { x, y, z } = spots[Math.floor(t / 7) % spots.length]
    scene.update({ x, y, z }, .1)
    if (n < 1200 && n % 5 === 0) spots.forEach((p, i) => { if (!map.buried(p)) free[i]++ })
  }
  assert.ok(map.bits.length)
  assert.deepEqual([...wrong], [])
  for (const [i, bit] of map.bits.entries()) assert.ok(heard.get(bit.id + ' ' + i), `${bit.id} ${i} is never heard`)
  // A place that is nearly always covered is none.
  assert.deepEqual(own.filter((_, i) => free[i] < 240 * .4), [])
})

test('the guard asks the point itself, however thin the thing around it or near the one above it', async () => {
  const map = await load('counterweight', 2)
  // A cable of Ember's deck on its way up. A short ray upwards gets out of the sling and called this free.
  const at = { x: -24, y: 10, z: -5 }
  Object.assign(map.state, { from: 0, to: 6.5, left: 7 * TICK })
  let inside = 0
  for (let t = 7; t < 14; t += 1 / TICK) { map.at(t); const why = map.buried(at); inside += +!!why; assert.equal(map.shape.free(at), !why, `after ${t.toFixed(3)} s`) }
  assert.ok(inside > 10 && map.bits.some(bit => bit.id === 'cable' && places(bit).some(p => p.x === at.x && p.y === at.y && p.z === at.z)))
  // Just under a solid, and just inside it.
  const solid = map.sim.level.solids.find(s => s.blocks === Blocks.all && s.faces === 6 && s.min[1] > 3)!, x = (solid.min[0] + solid.max[0]) / 2, z = (solid.min[2] + solid.max[2]) / 2
  assert.ok(map.shape.free({ x, y: solid.min[1] - .02, z }) && !map.shape.free({ x, y: solid.min[1] + .02, z }))
})

test('a place inside the machine or under water stays silent, where a review heard them', async () => {
  for (const [id, state, ear, at, seconds] of [
    ['counterweight', {}, [-27.8, 1.6, -2.5], [-18.5, -6, 3], 7.483], ['counterweight', {}, [-27.8, 1.6, -2.5], [-9.6, 5, -4.4], 11.633],
    ['heliostat', {}, [-13.3, 6.1, -28.2], [-11.9, 5, -5.2], 5.383], ['sluice', { pump1: 1 }, [-12, -2.5, -4], [-13, -3, -4], 14.633],
  ] as [string, Machinery, number[], number[], number][]) {
    const map = await load(id, 2), [x, y, z] = at, heard: number[] = []
    Object.assign(map.state, state)
    map.at(seconds)
    let t = 0, open = true
    const scene = createScene({ play() { heard.push(t) } }, [{ id: 'drip', at: { x, y, z }, every: [.5, 1] }], place => open || map.shape.free(place), createRandom(7)), run = (until: number) => { for (; t < until; t += 1 / 60) { map.at(t); scene.update({ x: ear[0], y: ear[1], z: ear[2] }, 1 / 60) } }
    run(seconds - 2)
    assert.ok(heard.length, 'the ear is near enough')
    open = false; heard.length = 0
    run(seconds + 1)
    assert.ok(map.buried({ x, y, z }), `${id} ${at} is free`)
    assert.deepEqual(heard.filter(t => t > seconds - .1), [], `${id} ${at}`)
  }
})
