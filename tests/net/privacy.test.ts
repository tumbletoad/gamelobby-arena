import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import { capture, unpackSnapshot } from '../../src/net/snapshot.ts'
import { createClient } from '../../src/net/client.ts'
import { Interest, visibleSlots } from '../../src/net/interest.ts'
import { idle } from '../../src/sim/runner.ts'
import { Bits } from '../../src/net/bits.ts'
import { locate, readCue, writeCue, type Cue } from '../../src/net/cues.ts'
import { sim as heliostat } from '../../maps/heliostat/sim.ts'
import { meetRunner } from '../../src/sim/shapes.ts'
import { createTrace } from '../../src/sim/solids.ts'
import { body } from '../../src/sim/tuning.ts'
import type { World } from '../../src/sim/world.ts'
import { course, degrees, pitchDegrees, put, start } from '../sim/yard.ts'
import { match } from './match.ts'

function behind() {
  const m = match(2)
  const c = createClient({ match: m, selfId: 'p0', map: course, send() {} })
  const packets: Uint8Array[] = []
  const game = new ArenaAuthority(course, m, {
    send(data, id) { if (id === 'p0') packets.push(data) }, update() {}, finish() {},
  })
  const w = game.world
  w.tick = 600
  const a = put(w, 0, 27, .004, 0), b = put(w, 1, 13, .004, 0)
  return { c, game, w, a, b, packets }
}

test('behind a wall footsteps and fire yield anonymous coarse cues without a pose', () => {
  const { c, game, w, a, b, packets } = behind()
  const heard = []
  for (let t = 601; t < 650; t++) {
    b.vz = 8
    game.tick(t)
    if (t === 601) w.events.push({ type: 'fire', slot: 1, tick: t, tool: 0, alt: false })
    if (t % 2) continue
    const packet = packets.at(-1)!
    const s = unpackSnapshot(packet, 0, w, new Map())!
    assert.equal(s.visible, 1)
    for (const { event } of s.notices) if (event.type === 'cue') {
      assert.deepEqual(Object.keys(event).sort(), ['bearing', 'distance', 'ears', 'id', 'level', 'tick', 'type'])
      assert.equal(event.ears, -1)
      assert.ok(Number.isInteger(event.bearing) && event.bearing >= 0 && event.bearing < 16)
      assert.equal(event.distance, 1)
    }
    c.receive(packet, t * 1000 / 120)
    c.receive(packet, t * 1000 / 120)
    const f = c.frame(t * 1000 / 120, { take: () => idle(1) })!
    assert.equal(f.runners.length, 1)
    for (const cue of f.cues) {
      assert.deepEqual(Object.keys(cue).sort(), ['id', 'x', 'y', 'z'])
      assert.ok(cue.x < a.x && Math.abs(cue.x - b.x) > .3)
      heard.push(cue.id)
    }
  }
  assert.equal(heard.filter(id => id === 'riveter.fire').length, 1)
  assert.ok(heard.some(id => id.startsWith('step.')))
})

test('one visible sample cancels the hidden stride before the runner goes behind cover again', () => {
  const { w, a, b } = behind()
  const heard: string[] = []
  const listener = new Interest(e => { if (e.type === 'cue') heard.push(e.id) })
  b.grounded = true
  b.vz = 8
  const listen = () => listener.filter(w, a, capture(w), [])
  for (let i = 0; i < 13; i++) listen()
  a.x = 16
  listen()
  a.x = 27
  for (let i = 0; i < 14; i++) listen()
  assert.deepEqual(heard, [])
  listen()
  assert.deepEqual(heard, ['step.concrete'])
})

test('in a full packet pellets at walls wait, and a shield that breaks does not', () => {
  const { game, w, a, packets } = behind(), pellets = 150
  a.x = 16
  game.tick(601)
  for (let i = 0; i < pellets; i++) w.events.push({ type: 'bounce', kind: 'fragment', slot: 1, tick: 601, x: 15 + i / 999, y: 1.3, z: .4, nx: 0, ny: 1, nz: 0, surface: 'tile', pellets: 1 + i, shot: 590 })
  w.events.push({ type: 'shield-break', slot: 1, tick: 601 })
  for (let t = 602; t < 606; t++) game.tick(t)
  const [first, ...rest] = packets.slice(-2).map(data => unpackSnapshot(data, 0, w, new Map())!.notices.map(n => n.event))
  assert.ok(first.some(e => e.type === 'shield-break') && first.length > 20 && first.length < pellets, `${first.length} at first`)
  assert.equal(new Set([first, ...rest].flat().flatMap(e => 'pellets' in e ? [e.pellets] : [])).size, pellets)
})

test('invisible shots and item timers stay off the wire even when audible', () => {
  const { c, game, w, a, b, packets } = behind()
  w.items[0].wait = 1234
  w.launch(b, idle(7), 'slug', 0, 12, 1, 0, 0, 0, 10)
  w.launch(b, idle(8), 'charge', 0, -20, 2, 0, 0, 0, 4)
  game.tick(601); game.tick(602)
  const hidden = unpackSnapshot(packets[0], 0, w, new Map())!
  assert.equal(hidden.projectiles.length, 0)
  assert.equal(hidden.waits[0], -1)
  c.receive(packets[0], 0)
  const f = c.frame(0, { take: () => idle(1) })!
  assert.deepEqual(f.cues.map(cue => cue.id).filter(id => id.startsWith('fly.')), ['fly.slug'])
  assert.equal(f.items[0].wait, -1)
  a.x = 16
  game.tick(603); game.tick(604)
  const shown = unpackSnapshot(packets[1], 0, w, new Map())!
  assert.equal(shown.waits[0], 1230)
  assert.equal(shown.projectiles.length, 2)
})

test('a predicted shoulder cannot see through a thin wall on approach', () => {
  const b = new LevelBuilder()
  b.box([0, 0, -20], [.1, 5, 20])
  const w = start([-1, -1], { ...course, level: { ...course.level, solids: b.finish(-20).solids } })
  const eye = put(w, 0, -.5, 0, 0)
  put(w, 1, 1.5, 0, -8, { vx: -8 })
  assert.equal(visibleSlots(w, eye, 250), 1)
})

test('whoever can be hit in the helmet over low cover or beside it is seen, and nobody lower', () => {
  const met = { t: 2, head: false }, trace = createTrace()
  /** Whether any shot from the eye of the first runner meets the helmet of the second. */
  const open = (w: World) => {
    const [a, b] = w.runners, x = a.x, y = a.y + a.eye, z = a.z
    for (let side = -.3; side <= .3; side += .02) for (let up = .5; up < 1.3; up += .005) {
      const dx = (b.x + side - x) * 1.2, dy = (b.y + up - y) * 1.2, dz = (b.z - z) * 1.2
      if (meetRunner(x, y, z, dx, dy, dz, b, 0, met) && met.head && w.space.ray(trace, x, y, z, x + dx * met.t, y + dy * met.t, z + dz * met.t).t === 1) return true
    }
    return false
  }
  const low = { eye: body.eyeLow, low: true, grounded: true, yaw: degrees(180) }
  // The block under the dish of Heliostat.
  const dish = start([-1, -1], heliostat)
  put(dish, 0, -12, .004, -14.5)
  for (const [z, seen] of [[-23.2, true], [-22.5, true], [-22, false], [-21, false]] as const) {
    put(dish, 1, -12, .004, z, low)
    assert.equal(open(dish), seen, `a shot at ${z}`)
    assert.equal(visibleSlots(dish, dish.runners[0], 0), seen ? 3 : 1, `the rival at ${z}`)
  }
  // Low cover with a wall on it, which leaves no more than one side of the helmet free.
  for (const [edge, seen] of [[.05, true], [.1, false]] as const) {
    const b = new LevelBuilder()
    b.box([-3, 0, -5], [3, .8, -4.8])
    b.box([-3, .8, -5], [edge, 3, -4.8])
    const w = start([-1, -1], { ...course, level: { ...course.level, solids: b.finish(-20).solids } })
    put(w, 0, 0, 0, 0, { ...low, yaw: 0 })
    put(w, 1, 0, 0, -6, low)
    assert.equal(open(w), seen, `a shot past the edge at ${edge}`)
    assert.equal(visibleSlots(w, w.runners[0], 0), seen ? 3 : 1, `the rival past the edge at ${edge}`)
  }
})

test('nobody is seen by the empty air above a helmet that leans', () => {
  // Over the edge of the Field one looks down at where the helmet would be if it did not lean.
  const w = start([-1, -1], heliostat)
  const a = put(w, 0, -13.4, 4.504, 19.565, { yaw: 0, pitch: pitchDegrees(-75) }), b = put(w, 1, -13.4, .004, 13, { yaw: 0, pitch: pitchDegrees(-75) })
  const met = { t: 2, head: false }, trace = createTrace(), y = a.y + a.eye
  for (let side = -.4; side <= .4; side += .02) for (let up = 0; up < 1.9; up += .01) for (const deep of [-.2, 0, .2]) {
    const dx = (b.x + side - a.x) * 1.2, dy = (b.y + up - y) * 1.2, dz = (b.z + deep - a.z) * 1.2
    if (meetRunner(a.x, y, a.z, dx, dy, dz, b, 0, met)) assert.ok(w.space.ray(trace, a.x, y, a.z, a.x + dx * met.t, y + dy * met.t, a.z + dz * met.t).t < 1)
  }
  assert.equal(visibleSlots(w, a, 0), 1)
})

test('at 250 ms RTT a crossing arrives before the first visible frame, even losing the first packet', t => {
  const w = start()
  const a = put(w, 0, -12, 0, 33), b = put(w, 1, 26, 0, 24, { vz: 8 })
  let first = -1, edge = -1, exposed = -1
  for (let tick = 0; tick < 160; tick++) {
    b.z += 8 / 120
    if (tick % 2 === 0 && visibleSlots(w, a, 250, []) === 3 && first < 0) first = tick
    b.vz = 0
    if (edge < 0 && visibleSlots(w, a, 0) === 3) edge = tick
    b.vz = 8
    if (w.space.sees(a.x, 1.62, a.z, b.x, 1.2, b.z)) { exposed = tick; break }
  }
  t.diagnostic(JSON.stringify({ first, edge, exposed, leadMs: (edge - first) * 1000 / 120 }))
  assert.ok(first > 0 && first + 2 + 15 < edge && edge - first <= 30 && edge < exposed)
})

test('whoever waits long sees through the eyes of friends, and with a new life only through the own ones', () => {
  const w = start([0, 0, 1, 1])
  const [a, friend, enemy, hidden] = [put(w, 0, 27, .004, 0), put(w, 1, 16, .004, 0), put(w, 2, 13, .004, 0), put(w, 3, 27, .004, 0)]
  hidden.alive = false
  const told: string[] = [], interest = new Interest(e => told.push(e.type))
  const look = () => { const s = capture(w); told.length = 0; interest.filter(w, a, s, [{ type: 'fire', slot: enemy.slot, tick: w.tick, tool: 0, alt: false }]); return s }
  const seen = () => (look().visible & (1 << enemy.slot)) !== 0
  assert.ok(!seen(), 'a living runner has only the own eyes')
  assert.deepEqual([look().waits[0], told], [-1, ['cue']])
  a.alive = false; a.respawnLeft = 2 * 120
  assert.ok(!seen(), 'an ordinary return')
  a.respawnLeft = 600 * 120
  assert.ok(seen())
  assert.deepEqual([look().waits[0], told], [w.items[0].wait, ['fire']])
  friend.alive = false
  w.tick += 120
  assert.ok(seen(), 'a moment to see who did it')
  w.tick += 120
  assert.ok(!seen(), 'nobody left to watch')
  friend.alive = true
  assert.ok(seen())
  a.alive = true
  assert.deepEqual([seen(), look().waits[0], told], [false, -1, ['cue']], 'the first snapshot of a new life')
  a.alive = false; a.team = friend.team = -1
  assert.ok(!seen(), 'everybody for themselves')
})

test('a hidden sound beside a watched friend comes from beside that friend', () => {
  const w = start([0, 0, 1])
  const [a, , enemy] = [put(w, 0, 59, .004, -50), put(w, 1, 27, .004, 0), put(w, 2, 13, .004, 4)]
  Object.assign(a, { alive: false, respawnLeft: 600 * 120 })
  const heard: Cue[] = [], s = capture(w)
  new Interest(e => { if (e.type === 'cue') heard.push(e) }).filter(w, a, s, [{ type: 'fire', slot: 2, tick: w.tick, tool: 0, alt: false }])
  assert.equal(s.visible & (1 << enemy.slot), 0)
  assert.deepEqual(heard.map(e => [e.id, e.ears]), [['riveter.fire', 1]])
  const bits = new Bits()
  writeCue(bits, heard[0])
  const back = readCue(new Bits(bits.packet()), heard[0].tick), at = locate(back, w.runners[back.ears])
  assert.deepEqual(back, heard[0])
  assert.ok(Math.hypot(at.x - enemy.x, at.z - enemy.z) < 7, `${at.x} ${at.z}`)
})
