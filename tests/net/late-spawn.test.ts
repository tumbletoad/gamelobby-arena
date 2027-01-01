import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Input } from '../../src/client/input.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient } from '../../src/net/client.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { course, degrees } from '../sim/yard.ts'
import { match } from './match.ts'

// The first packet of a life announces its facing. The second can arrive first.
// A repeated notice still has its other effects, but must not take over the mouse.
function setup() {
  const m = match(1), packets = new Map<number, Uint8Array>()
  const host = new ArenaAuthority(course, m, { update() {}, finish() {}, send(data) { packets.set(host.world.tick, data.slice()) } })
  const client = createClient({ map: course, match: m, selfId: 'p0', send() {} })
  const input = new Input(readPreferences({ sensitivity: 1, zoomSensitivity: 100, fov: 100 }))
  function receive(tick: number, at = tick) {
    const packet = packets.get(tick)
    assert.ok(packet)
    const now = at * 1000 / TICK
    client.receive(packet, now)
  }
  function deliver(tick: number, at = tick) {
    receive(tick, at)
    const frame = client.frame(at * 1000 / TICK, input)!
    if (frame.spawn) input.face(frame.spawn.yaw, frame.spawn.pitch)
    return frame
  }
  return { host, client, input, deliver, receive }
}

for (const late of ['retry', 'original'] as const) test('a late ' + late + ' spawn notice leaves the new aim alone', () => {
  const { host, client, input, deliver } = setup()
  for (let t = 1; t <= 6; t++) host.tick(t)
  const first = deliver(4)
  assert.ok(first.spawn)
  assert.ok(!first.events.some(e => e.type === 'spawn'))
  input.turn(60, -400, 200) // Queued for the next drawing step.
  const aim = input.aim()
  assert.notDeepEqual(aim, first.spawn)
  const again = deliver(late === 'retry' ? 6 : 2, 6)
  assert.equal(again.events.filter(e => e.type === 'spawn').length, 1)
  assert.deepEqual(input.aim(), aim)
  assert.equal(again.spawn, null)
  client.dispose()
  host.dispose()
})

test('the first picture may already belong to a later life than its queued notice', () => {
  const { host, client, deliver, receive } = setup()
  host.tick(1)
  host.tick(2)
  // Receive the opening, but do not draw until after the next return.
  receive(2)
  const original = host.world.runners[0]
  original.alive = false
  original.respawnLeft = 0
  host.world.tally[0].deaths++
  host.tick(3)
  host.tick(4)
  original.yaw = degrees(90)
  host.tick(5)
  host.tick(6)
  const last = deliver(6)
  assert.equal(last.tally[0].deaths, 1)
  assert.equal(last.spawn?.yaw, degrees(90))
  client.dispose()
  host.dispose()
})

test('the real facing wins if the notice arrives before the first picture of the life', () => {
  const { host, client, receive, deliver } = setup()
  host.tick(1)
  host.tick(2)
  const yaw = host.world.runners[0].yaw
  // The host can already have an old turn in hand when it sends a second packet.
  host.world.runners[0].pitch = -120000
  host.tick(3)
  host.tick(4)
  receive(4)
  const first = deliver(2, 4)
  assert.deepEqual(first.spawn, { yaw, pitch: 0 })
  client.dispose()
  host.dispose()
})
