import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient } from '../../src/net/client.ts'
import { InputQueue } from '../../src/net/queue.ts'
import { idle } from '../../src/sim/runner.ts'
import type { Command } from '../../src/sim/types.ts'
import { course } from '../sim/yard.ts'
import { match } from './match.ts'

test('skip only the lost prefix, never replay a command or accept more than the pending limit', () => {
  for (const end of [25, 30, 48, 60]) {
    const q = new InputQueue()
    const batch = (last: number) => ({ tick: 400, epoch: 1, mask: 0,
      commands: Array.from({ length: 12 }, (_, i) => idle(last - 11 + i)) })
    assert.equal(q.accept(batch(61), 401, 20), false)
    q.accept(batch(12), 401, 20)
    assert.ok(q.accept(batch(end), 401, 20))
    assert.equal(q.ack, end - 8)
    for (let i = 1; i <= 8; i++) {
      q.accept(batch(end), 401 + i, 20)
      assert.equal(q.take(401 + i)?.seq, end - 8 + i)
    }
    assert.equal(q.accept(batch(end), 410, 20), false)
    assert.equal(q.take(410)?.seq, -1)
  }
})

test('an inflated RTT cannot move the view behind the snapshot age allowance', () => {
  for (const tick of [596, 597, 598, 599]) {
    const q = new InputQueue()
    const commands = [1, 2, 3].map(seq => idle(seq, 0, 0, 500))
    q.accept({ tick, epoch: 1, mask: 0, commands }, 600, 800)
    assert.ok(q.take(601)!.view >= tick - 6)
    assert.ok(q.rtt <= Math.ceil((602 - tick) / .12))
  }
})

test('a guest who lost every initial upload can still join the match', () => {
  const m = match(1)
  let t = 0
  const client = createClient({ map: course, match: m, selfId: 'p0', send(packet) {
    if (t >= 240) game.input('p0', packet, 0)
  } })
  const game = new ArenaAuthority(course, m, {
    send(data) { client.receive(data, t / .12) }, update() {}, finish() {},
  })
  for (t = 1; t <= 300; t++) {
    game.tick(t)
    if (!(t % 2)) client.frame(t / .12, { take: () => idle(0, t) })
  }
  assert.ok(game.world.runners[0].yaw > 285)
  client.dispose()
  game.dispose()
})

// Delay only client traffic. Snapshots continue past the 60 outstanding
// command limit. Measure both continuous input and its actual sampling age.
function recover(fps: number, half: number, ms: number, drop: boolean) {
  const m = match(1), every = 120 / fps
  const down: Uint8Array[] = [], up: Uint8Array[][] = []
  const starts = [360, 963], duration = Math.round(ms * .12)
  const release = starts.map(t => t + duration)
  const ages = new Map<number, number>()
  let t = 0, epoch = 0, last = 0
  const game = new ArenaAuthority(course, m, {
    send(data) { down[t + half] = data }, update() {}, finish() {},
  })
  const client = createClient({ map: course, match: m, selfId: 'p0', send(data) {
    const until = release.find((end, i) => t >= starts[i] && t < end)
    if (!until || !drop) (up[(until ?? t) + half] ??= []).push(data)
  } })
  const peer = Reflect.get(game, 'peers').get('p0')
  for (t = 1; t <= 1440; t++) {
    for (const packet of up[t] ?? []) game.input('p0', packet, half / .06)
    game.tick(t)
    const cmd: Command | null = Reflect.get(game, 'commands')[0]
    if (peer.epoch !== epoch) { epoch = peer.epoch; last = 0 }
    if (cmd && cmd.seq > 0) {
      assert.ok(cmd.seq > last)
      last = cmd.seq
      ages.set(t, t - cmd.yaw)
    }
    if (down[t]) client.receive(down[t], t / .12)
    if (!(t % every)) client.frame(t / .12, { take: () => idle(0, t) })
  }
  client.dispose()
  game.dispose()
  const calm = [...ages].filter(([at]) => at >= 240 && at < 360).map(([, age]) => age).sort((a, b) => a - b)
  const usual = calm[calm.length >> 1]
  function resumed(from: number, length: number, maxAge = Infinity) {
    let run = 0
    for (let i = from; i < from + 180; i++) {
      run = ages.has(i) && ages.get(i)! <= maxAge ? run + 1 : 0
      if (run === length) return i + 1 - length - from
    }
    return Infinity
  }
  return release.map(end => ({ ms, fps, half, drop,
    settled: resumed(end + half, 30), fresh: resumed(end, 12, usual + 6) }))
}

for (const fps of [20, 60]) test('two uplink stalls in one match at ' + fps + ' fps', () => {
  const results = [200, 300, 400, 650, 750, 800, 1200, 2000].flatMap(ms =>
    [2, 5].flatMap(half => [true, false].flatMap(drop => recover(fps, half, ms, drop))))
  const bad = results.filter(r => r.fresh > 30 || r.settled > (r.ms <= 400 ? 6 : 30))
  console.log({ fps, worstFreshMs: Math.max(...results.map(r => r.fresh)) / .12,
    shortSettledMs: Math.max(...results.filter(r => r.ms <= 400).map(r => r.settled)) / .12 })
  assert.deepEqual(bad, [])
})
