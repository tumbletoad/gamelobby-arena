import { strict as assert } from 'node:assert'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { impulse, strength } from '../../src/audio/echo.ts'
import { check, limit, start, Ways, type Rooms } from '../../src/audio/rooms.ts'
import { Shape } from '../../src/audio/shape.ts'
import type { Machine, MapSim, RulesOptions } from '../../src/map/contract.ts'
import { fresh } from '../../tools/sound/rooms.ts'
import { hide } from './hidden.ts'

// A new map plays without an echo until somebody listens to it.
const folders = [...readdirSync('maps', { withFileTypes: true }).filter(f => f.isDirectory()).map(f => 'maps/' + f.name), 'tools/map-starter'].filter(f => existsSync(f + '/generated/rooms.json'))
interface Heard { sim: MapSim; folder: string; rooms: Rooms; shape: Shape; ways: Ways }
const maps: Record<string, Heard> = Object.fromEntries(await Promise.all(folders.map(async folder => {
  const { sim } = await import(`../../${folder}/sim.ts`) as { sim: MapSim }
  const rooms = JSON.parse(readFileSync(folder + '/generated/rooms.json', 'utf8')) as Rooms, shape = new Shape(sim.level)
  shape.follow(start(sim))
  return [folder.split('/')[1], { sim, folder, rooms, shape, ways: new Ways(rooms, shape) }]
})))
const { sluice, heliostat, counterweight } = maps

/** The maps of the game. */
const shipped = ['sluice', 'heliostat', 'counterweight']

test('every map heard itself as it stands now', () => {
  for (const [id, { sim, rooms }] of Object.entries(maps)) {
    assert.ok(fresh(JSON.stringify(rooms), sim), `${id} changed: node tools/map.mjs make ${id}`)
    assert.ok(rooms.spaces.length > 0 && rooms.spaces.length <= 12 && rooms.probes.length > 10, id)
    for (const { at } of sim.level.spawns) assert.ok(maps[id].ways.space({ x: at[0], y: at[1] + 1.6, z: at[2] }) >= 0, `${id}: nobody listened near the spawn ${at}`)
  }
})

test('a reflection comes off a real wall, at the angle and the distance of a mirror', () => {
  const from = { x: 3, y: 1.1, z: 8 }, to = { x: 9, y: 1.6, z: 3 }, found = sluice.shape.bounces(from, to, 6, 130)
  assert.ok(found.length >= 4)
  const direct = Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z)
  for (const b of found) {
    assert.ok(b.length > direct && b.gain * b.length <= 1)
    assert.ok(Math.abs(Math.hypot(b.x, b.y, b.z) - 1) < 1e-9)
    // The mirrored source lies as far behind the wall as the source in front of it.
    const image = { x: to.x + b.x * b.length, y: to.y + b.y * b.length, z: to.z + b.z * b.length }
    const n = [image.x - from.x, image.y - from.y, image.z - from.z], m = Math.hypot(...n), middle = n.map((v, i) => [from.x, from.y, from.z][i] + v / 2)
    const t = (n[0] * (middle[0] - to.x) + n[1] * (middle[1] - to.y) + n[2] * (middle[2] - to.z)) / (n[0] * b.x + n[1] * b.y + n[2] * b.z)
    const wall = sluice.shape.space.ray({ t: 1 } as never, to.x, to.y, to.z, to.x + b.x * (t + .1), to.y + b.y * (t + .1), to.z + b.z * (t + .1), 7)
    assert.ok(m > 0 && wall.t < 1 && Math.abs(wall.t * (t + .1) - t) < .05, 'nothing stands where the sound turned back')
  }
})

test('the cliff answers a shot from the edge of the plateau', () => {
  const at = { x: 25.5, y: 1.6, z: 3 }, [cliff] = maps.heliostat.shape.bounces({ ...at, y: 1.2 }, at, 6, 130).filter(b => b.length > 60)
  assert.ok(cliff && cliff.x < -.99 && cliff.length / 343 > .25)
})

test('around a corner sound comes through the opening and not through the wall', () => {
  const { ways, shape } = counterweight, ear = { x: -24, y: 1.62, z: 2 }, to = { x: 4, y: -3.8, z: 0 }
  ways.listen(ear)
  assert.ok(!shape.open(ear.x, ear.y, ear.z, to.x, to.y, to.z))
  const way = ways.way(to)!, straight = Math.hypot(ear.x - to.x, ear.y - to.y, ear.z - to.z)
  assert.ok(way.length > straight && way.bend > .2)
  assert.ok(shape.open(ear.x, ear.y, ear.z, ear.x + way.x * 2, ear.y + way.y * 2, ear.z + way.z * 2))
  assert.ok(Math.abs([...ways.here].reduce((a, b) => a + b) - 1) < 1e-9)
})

test('a way to a place that is only roughly known has to fit what is known', t => {
  // The nearest places where somebody listened lie behind these ears, half a metre and a metre away.
  for (const [map, x, z, to] of [[sluice, 22.5, 11, 15], [heliostat, -18, -7, -11]] as const) {
    const hidden = hide(map.sim, map.folder).pair({ x, y: 0, z }, { x, y: 0, z: to }, 90)!
    map.ways.listen(hidden.ear)
    assert.equal(map.ways.way(hidden.told, true), undefined)
  }
  for (const [id, { sim, folder, ways }] of Object.entries(maps)) {
    let found = 0, aside = 0
    for (const { ear, told } of hide(sim, folder).pairs(400)) {
      ways.listen(ear)
      const way = ways.way(told, true), x = told.x - ear.x, y = told.y - ear.y, z = told.z - ear.z, d = Math.hypot(x, y, z)
      if (!way) continue
      found++
      assert.ok(way.length >= d, `${id}: nearer around the corner than straight on`)
      assert.ok(way.bend >= .8, `${id}: as if it stood in view`)
      aside += +(way.x * x + way.y * y + way.z * z < 0)
    }
    // The maps of the game have plenty of corners. A new one may be an open field.
    if (shipped.includes(id)) assert.ok(found > 150, `${id}: only ${found} ways`)
    else if (found <= 150) t.diagnostic(`${id} has only ${found} ways around a corner, so less is checked`)
    assert.ok(aside <= found * .08, `${id}: ${found} ways, ${aside} from behind`)
  }
})

test('sound goes around a deck that was raised into its way, and back when it is down', () => {
  const { sim, rooms } = counterweight, shape = new Shape(sim.level), ways = new Ways(rooms, shape), poses = start(sim), index = sim.level.movers.findIndex(m => m.id === 'ember/deck')
  const ear = { x: -15, y: 1.62, z: -1.5 }, to = { x: -33, y: 1.1, z: -1.5 }
  const low = poses.poses[index].y
  function hear(y: number) {
    poses.poses[index].y = y
    shape.follow(poses)
    // A blocked link is found while asking, and the next picture looks for another way.
    let way
    for (let i = 0; i < 600; i++) { if (ways.watch() || !i) ways.listen(ear); way = ways.way(to) }
    return way
  }
  const open = hear(low)!, over = hear(low + 6.5)
  assert.ok(!over || over.length > open.length + 1.5, `${open.length} m below, ${over?.length} m with the deck in between`)
  assert.ok(Math.abs(hear(low)!.length - open.length) < .01)
})

test('a way stays while nobody moves', () => {
  // Here a ray along an edge passes in one direction and not in the other.
  for (const [map, ear, to] of [[heliostat, { x: 11.25, y: 1.6278125, z: -3.25 }, { x: 21.75, y: 1.1278125, z: 6.75 }], [counterweight, { x: 31.75, y: -3.3721875, z: -13.25 }, { x: 15.25, y: -2.6846875, z: -9.25 }]] as const) {
    const ways = new Ways(map.rooms, new Shape(map.sim.level)), found = new Set()
    for (let i = 0; i < 900; i++) { if (ways.watch() || !i) ways.listen(ear); found.add(JSON.stringify(ways.way(to))) }
    assert.ok(found.size === 1 && !found.has(undefined), `${map.folder}: ${[...found].join(' and ')}`)
  }
})

test('broken or old room data is refused before anything uses it', () => {
  const { sim, rooms } = sluice, broken = (change: (r: Rooms) => void) => { const r = structuredClone(rooms); change(r); return r }
  check(rooms, sim)
  for (const change of [r => { r.print = 'old' }, r => { r.spaces = []; r.probes = []; r.links = [] }, r => { r.probes[3][3] = 99 }, r => { r.spaces = Array.from({ length: limit + 1 }, () => r.spaces[0]) }, r => { r.probes[3][0] = NaN },
    r => { r.links.pop() }, r => { r.links[0] = [9999] }, r => { r.spaces[0].echo[1].pop() }, r => { r.spaces[0].free = 0 }, r => { delete (r as Partial<Rooms>).links }] as ((r: Rooms) => void)[]) {
    assert.throws(() => check(broken(change), sim), String(change))
    assert.ok(!fresh(JSON.stringify(broken(change)), sim))
  }
})

test('the print of the rooms covers all that decides what is heard, for the game as well as for the tool', () => {
  const { sim, rooms } = counterweight, { level } = sim, text = JSON.stringify(rooms), other = (change: Partial<typeof level>): MapSim => ({ ...sim, level: { ...level, ...change } })
  assert.ok(fresh(text, sim))
  for (const map of [other({ max: [level.max[0], 5, level.max[2]] }), other({ spawns: level.spawns.slice(1) }), other({ free: level.free?.slice(1) ?? [] }),
    other({ solids: level.solids.map((s, i) => i ? s : { ...s, surface: 'sand' }) }), other({ solids: level.solids.map((s, i) => i ? s : { ...s, max: [s.max[0], s.max[1] + 1, s.max[2]] }) }),
    { ...sim, rules: (o: RulesOptions) => { const rules = sim.rules(o); return { ...rules, machine(t: number, m: Machine) { rules.machine(t, m); m.poses[0].y += 1 } } } }]) {
    assert.throws(() => check(rooms, map))
    assert.ok(!fresh(text, map))
  }
  // Another recipe of the tool is no harm to a game that already has the file, but the tool listens again. So it does over a broken file.
  check({ ...rooms, recipe: 'old' }, sim)
  for (const old of [JSON.stringify({ ...rooms, recipe: 'old' }), '', '{', 'null', text.slice(0, -9)]) assert.ok(!fresh(old, sim))
})

test('the hall rings longer than a culvert, and a culvert rings closer', () => {
  const heard = (x: number, y: number, z: number) => {
    const ears = impulse(48000, sluice.rooms.spaces[sluice.ways.space({ x, y, z })])
    assert.ok(ears.every(ear => ear.every(Number.isFinite)))
    return { seconds: ears[0].length / 48000, strength: strength(ears) }
  }
  const hall = heard(9, 1.6, 3), culvert = heard(-16, -2.5, -4), quay = heard(-28, 1.6, -20)
  assert.ok(hall.seconds > 1.3 * culvert.seconds && culvert.strength > 1.5 * hall.strength && quay.strength < culvert.strength / 3, JSON.stringify({ hall, culvert, quay }))
})

test('the echo of a room pulls a dull shot to neither side', () => {
  // A shot through a wall: noise below some 700 Hz that is gone after 40 ms, at 6 kHz to save time.
  let seed = 11
  const random = () => { seed = Math.imul(seed, 1664525) + 1013904223 | 0; return (seed >>> 0) / 4294967296 - .5 }, low = (data: Float32Array, share: number) => { let a = 0, b = 0; return data.map(v => { a += share * (v - a); b += share * (a - b); return b }) }
  const shots = Array.from({ length: 4 }, () => low(Float32Array.from({ length: 600 }, (_, i) => random() * Math.exp(-i / 80)), .5)), pulls: number[] = []
  for (const { rooms } of Object.values(maps)) for (const [i, room] of rooms.spaces.entries()) {
    const ears = impulse(48000, room, 31 * i + 7).map(data => low(data.subarray(0, 4800), .15).filter((_, n) => n % 8 === 0))
    for (const shot of shots) {
      const [l, r] = ears.map(ear => shot.reduce((sum, _, t) => { let v = 0; for (let k = 0; k <= t && k < ear.length; k++) v += ear[k] * shot[t - k]; return sum + v * v }, 0))
      pulls.push(Math.abs(10 * Math.log10(r / l)))
    }
  }
  assert.ok(Math.max(...pulls) < 1.2, `${Math.max(...pulls).toFixed(2)} dB`)
})
