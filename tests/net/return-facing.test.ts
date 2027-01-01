import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Input } from '../../src/client/input.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient } from '../../src/net/client.ts'
import { retention } from '../../src/net/commands.ts'
import type { Notice } from '../../src/net/events.ts'
import { prioritise } from '../../src/net/interest.ts'
import { capture, packSnapshot, unpackSnapshot, type Snapshot } from '../../src/net/snapshot.ts'
import { idle } from '../../src/sim/runner.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { course, degrees, start } from '../sim/yard.ts'
import { match } from './match.ts'

const ms = (tick: number) => tick * 1000 / TICK

// Keep turning commands in flight as the body returns. The server sees the
// old aim one step later. The first state of the new life can go missing.
function returning() {
  const m = match(1), packets = new Map<number, Uint8Array>(), states = new Map<number, Snapshot>()
  const host = new ArenaAuthority(course, m, { update() {}, finish() {}, send(bytes) {
    const s = unpackSnapshot(bytes, 0, host.world, states)
    assert.ok(s)
    states.set(s.tick, s)
    packets.set(s.tick, bytes.slice())
  } })
  const runner = host.world.runners[0]
  const input = new Input(readPreferences({ sensitivity: 1, zoomSensitivity: 100, fov: 100 }))
  const open = () => createClient({ map: course, match: m, selfId: 'p0', send: bytes => host.input('p0', bytes, 100) })
  let client = open()
  function frame(tick: number, arrival = [tick]) {
    while (host.world.tick < tick) host.tick(host.world.tick + 1)
    for (const n of arrival) client.receive(packets.get(n)!, ms(tick))
    const f = client.frame(ms(tick), input)!
    if (f.spawn) input.face(f.spawn.yaw, f.spawn.pitch)
    return f
  }
  function fall() {
    runner.alive = false
    runner.respawnLeft = 3
    host.world.tally[0].deaths++
  }
  function reload() {
    client.dispose()
    host.reconnect('p0')
    client = open()
  }
  function spawns(tick: number) {
    return states.get(tick)!.notices.filter(n => n.event.type === 'spawn').map(n => n.event.tick)
  }
  for (let t = 2; t <= 20; t += 2) {
    frame(t)
    input.face(degrees(65), -120000)
  }
  fall()
  assert.equal(frame(22).authorityAlive, false)
  frame(24, [])
  const exit = { yaw: runner.yaw, pitch: 0 }
  assert.deepEqual(spawns(24), [24])
  return { frame, exit, fall, input, runner, reload, spawns, close() { client.dispose(); host.dispose() } }
}

for (const path of ['lost', 'late', 'doubled']) test('face the exit once when the first return state is ' + path, () => {
  const { frame, input, exit, runner, spawns, close } = returning()
  const first = frame(26, path === 'doubled' ? [24, 24, 26] : [26])
  assert.notEqual(runner.pitch, 0)
  assert.deepEqual(first.spawn, exit)
  assert.deepEqual(spawns(26), [24])
  assert.equal(first.events.filter(e => e.type === 'spawn').length, 1)
  input.turn(ms(27), 400, 0)
  const turned = input.aim()
  assert.notDeepEqual(turned, exit)
  const next = frame(28, path === 'late' ? [24, 28] : [28])
  assert.deepEqual(spawns(28), []) // The acknowledgement of any copy is enough.
  assert.equal(next.spawn, null)
  assert.equal(next.events.filter(e => e.type === 'spawn').length, 0)
  assert.deepEqual(input.aim(), turned)
  close()
})

test('dying again stops extra copies, and only the next exit sets the view', () => {
  const { frame, fall, spawns, runner, close } = returning()
  fall()
  assert.equal(frame(26).authorityAlive, false)
  assert.deepEqual(spawns(26), [])
  frame(28, [])
  const next = { yaw: runner.yaw, pitch: 0 }
  assert.deepEqual(frame(30).spawn, next)
  assert.deepEqual(spawns(30), [28])
  assert.equal(frame(32, [24, 28, 32]).spawn, null)
  assert.deepEqual(spawns(32), [24]) // Its ordinary retry is still due, even after another death.
  close()
})

test('a reload sees the current body and ignores the old return packet', () => {
  const { frame, reload, runner, spawns, close } = returning()
  frame(26, [])
  reload()
  assert.deepEqual(frame(28).spawn, { yaw: runner.yaw, pitch: runner.pitch })
  assert.deepEqual(spawns(28), [])
  assert.equal(frame(30, [24, 26, 30]).spawn, null)
  close()
})

test('even a guest still echoing the last dead picture gets a bounded run of copies', () => {
  const { frame, spawns, close } = returning()
  for (let t = 26; t <= 24 + retention; t += 2) frame(t, [])
  assert.deepEqual(spawns(24 + retention - 2), [24])
  assert.deepEqual(spawns(24 + retention), [])
  close()
})

test('a facing copy never displaces a visible projectile or an event due on that step', () => {
  const w = start(Array(8).fill(-1))
  w.step([]); w.step([])
  for (const r of w.runners) for (let i = 0; i < 9; i++) {
    w.launch(r, idle(1111), 'fragment', i, 28 - r.slot, 8, 55, 66, 14, 8)
  }
  w.step([]); w.step([])
  const facing: Notice = { id: 1, retry: 12, event: { type: 'spawn', slot: 7, tick: 2, yaw: degrees(90) } }
  function send(shots: number, events: number, extra?: Notice) {
    const s = capture(w)
    s.visible = 255
    prioritise(s.runners[7], s.projectiles)
    s.projectiles.length = Math.min(shots, s.projectiles.length)
    for (let i = 0; i < events; i++) s.notices.push({ id: i + 2, retry: 0,
      event: { type: 'explode', x: -40, y: 8, z: 42, kind: 'slug', radius: 3.4, tick: 4, slot: 3 } })
    const bytes = packSnapshot(s, 7, w.rules.fields, undefined, extra)
    const decoded = unpackSnapshot(bytes, 7, w, new Map())!
    assert.deepEqual(s.notices.map(n => n.id), decoded.notices.map(n => n.id))
    return { bytes, ...decoded }
  }
  for (const shots of [0, 48, 72]) for (const events of [0, 1, 160]) {
    const ordinary = send(shots, events), repeated = send(shots, events, facing)
    assert.deepEqual(repeated.projectiles, ordinary.projectiles)
    assert.deepEqual(repeated.notices.filter(n => n.id !== facing.id), ordinary.notices)
    if (events === 160) {
      assert.ok(ordinary.notices.length < events)
      assert.deepEqual(repeated.bytes, ordinary.bytes)
    } else if (!shots) assert.deepEqual(repeated.notices.at(-1)?.event, facing.event)
  }
})
