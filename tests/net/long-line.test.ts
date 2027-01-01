import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient, cutOff } from '../../src/net/client.ts'
import { createRandom } from '../../src/sim/random.ts'
import { idle } from '../../src/sim/runner.ts'
import { rewind, TICK } from '../../src/sim/tuning.ts'
import { Button, type Command } from '../../src/sim/types.ts'
import { course } from '../sim/yard.ts'
import { match } from './match.ts'

// An ordered path in each direction. Tag every control sample with a distinct
// yaw so a full client buffer cannot pass this test by silently skipping it.
function line(rtt: number, jitter = 0, outage = false, resume = 0) {
  const random = createRandom(530), m = match(1)
  let t = 0, sample = 0, first = 0, confirmations = 0, age = 0, peak = 0, predicted = 0
  const up = new Map<number, Uint8Array[]>(), down = new Map<number, Uint8Array[]>()
  function send(path: Map<number, Uint8Array[]>) {
    let last = 0
    return (data: Uint8Array) => {
      last = Math.max(last, t + Math.round((rtt / 2 + (random() * 2 - 1) * jitter) * TICK / 1000))
      if (!path.has(last)) path.set(last, [])
      path.get(last)!.push(data)
    }
  }
  const upload = send(up)
  const game = new ArenaAuthority(course, m, { send: send(down), update() {}, finish() {} })
  const client = createClient({ map: course, match: m, selfId: 'p0', send(data) {
    if (!outage || t < 840 || t >= 1320) upload(data)
  } })
  const expected = new Set<number>(), played = new Set<number>(), signs = new Set<number>()
  const events = new Set<string>()
  const controls = { take() {
    sample++
    if (t >= 620 && t < 1150) expected.add(sample)
    const buttons = t % 500 < 10 ? Button.ram : t % 60 < 12 ? Button.fire : 0
    return { ...idle(0, sample), forward: (t % 120 < 60 ? 1 : -1), buttons }
  } }
  for (t = 1; t <= 1680; t++) {
    for (const data of up.get(t) ?? []) game.input('p0', data, rtt)
    game.tick(t)
    const c: Command | null = Reflect.get(game, 'commands')[0]
    if (c && c.seq > 0) {
      assert.ok(!played.has(c.yaw), 'A command ran twice')
      played.add(c.yaw)
      for (const e of game.world.events) if (e.type === 'shot' || e.type === 'ram') {
        events.add(e.type)
        age = Math.max(age, t - c.view)
        assert.ok(t - c.view <= rewind, 'High latency granted extra rewind')
      }
    }
    for (const data of down.get(t) ?? []) client.receive(data, t * 1000 / TICK)
    if (t % 2 || (t >= 360 && t < resume)) continue
    const f = client.frame(t * 1000 / TICK, controls)
    if (!f) continue
    first ||= t
    if (f.net.ack > 0) confirmations++
    if (cutOff(f.net)) signs.add(t)
    if (t > 2 * TICK) predicted += f.events.filter(e => e.type === 'fire' || e.type === 'ram').length
    peak = Math.max(peak, f.net.pending)
  }
  game.dispose()
  client.dispose()
  return { expected, played, signs, events, first, confirmations, age, peak, predicted }
}

test('a long round trip carries every steady control and keeps the original shot window', () => {
  for (const rtt of [400, 500, 600]) for (const jitter of [0, 40]) {
    const { expected, played, signs, events, age, peak } = line(rtt, jitter)
    const path = rtt + ' ms, jitter ' + jitter
    assert.ok(expected.size >= 490 && [...expected].every(id => played.has(id)), path)
    assert.ok(events.has('ram') && events.has('shot'), path)
    assert.equal(age, 18, path)
    assert.ok(!signs.size && peak <= 96, path)
  }
})

test('repeated resets without a reply keep the sign up and suppress unconfirmed actions', () => {
  const { first, confirmations, signs, predicted } = line(900)
  assert.ok(first > 0 && !confirmations)
  for (let t = first + TICK; t <= 1680; t += 2) assert.ok(signs.has(t), 'Missing sign at ' + t)
  assert.equal(predicted, 0)
})

test('a lost uplink gives a continuous warning and a new acknowledgement clears it', () => {
  for (const rtt of [100, 500]) {
    const { signs, played } = line(rtt, 40, true)
    for (let t = 840 + TICK; t < 1320; t += 2) assert.ok(signs.has(t), 'Missing sign at ' + t)
    assert.ok(!signs.has(1680) && Math.max(...played) > 1400)
  }
})

test('returning to a healthy stream just before a reset does not show a connection warning', () => {
  // Keep receiving snapshots while the window has no frames. On return a
  // handful of commands can fall into the last moments of an expiring stream.
  for (const resume of [620, 622, 624]) {
    const { signs, played } = line(240, 0, false, resume)
    assert.equal(signs.size, 0, 'False warning on return at ' + resume)
    assert.ok(Math.max(...played) > 1200)
  }
})
