import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient } from '../../src/net/client.ts'
import { InputQueue } from '../../src/net/queue.ts'
import { capture, packSnapshot, unpackSnapshot, type Snapshot } from '../../src/net/snapshot.ts'
import { Button } from '../../src/sim/types.ts'
import { ram, TICK, vitals } from '../../src/sim/tuning.ts'
import { course, degrees, press, put, start } from '../sim/yard.ts'
import { play } from './links.ts'
import { match } from './match.ts'

test('only the owner gets the queued bit, in full pictures and across both edges of the window', () => {
  const w = start()
  const r = put(w, 0, 0, 0, 0)
  put(w, 1, 0, 0, -2, { ramQueued: true, ramWait: 3 })
  w.tick = 600
  const history = new Map<number, Snapshot>()
  let base: Snapshot | undefined
  for (const wait of [11, 10, 5, 1, 0, ram.wait]) {
    w.tick += 2
    r.ramWait = wait
    r.landRest = wait % 9; r.lowRest = wait * 3
    const inside = wait > 0 && wait <= 10
    const picture = () => ({ ...capture(w), epoch: 1, visible: 3 })
    r.ramQueued = false
    const idle = packSnapshot(picture(), 1, w.rules.fields)
    r.ramQueued = inside
    assert.deepEqual(packSnapshot(picture(), 1, w.rules.fields), idle)
    const s = picture()
    for (const old of [undefined, base]) {
      const bytes = packSnapshot(s, 0, w.rules.fields, old)
      const seen = unpackSnapshot(bytes, 0, w, history)!
      const prior = bytes.slice()
      prior[0] = 0xb5
      assert.equal(unpackSnapshot(prior, 0, w, history), null)
      assert.equal(seen.runners[0].ramQueued, inside)
      assert.equal(seen.runners[0].ramWait, wait)
      assert.deepEqual([seen.runners[0].landRest, seen.runners[0].lowRest], [r.landRest, r.lowRest])
      assert.equal(seen.runners[1].ramQueued, false)
      assert.deepEqual(seen.runners[0].ammo, r.ammo)
      history.set(s.tick, seen)
    }
    base = s
  }
})

test('after a tap, keep the picture seen on the step that actually fires, also on replay', () => {
  const w = start()
  w.tick = 600
  put(w, 0, 18.5, 0, 0, { ramWait: 5 })
  put(w, 1, 19.4, 0, 0)
  const c = createClient({ map: course, match: match(2), selfId: 'p0', send() {} })
  const at = (seq: number) => press({ seq, yaw: seq === 5 ? degrees(-90) : 0, buttons: seq === 1 ? Button.ram : 0 })
  let seq = 0
  const input = { take: () => at(++seq) }
  const receive = (ack: number, visible: number, now: number) => {
    while (w.tick < 600 + ack) w.step([at(w.tick - 599)])
    const s = { ...capture(w), epoch: 1, visible, ack }
    c.receive(packSnapshot(s, 0, w.rules.fields), now * 1000 / TICK)
  }
  receive(0, 3, 0)
  c.frame(0, input)
  const view = c.frame(4000 / TICK, input)!
  assert.ok(view.runners.some(r => r.slot === 1))
  assert.equal(view.self.ramQueued, true)
  assert.equal(view.self.held, 0)
  // The next two snapshots arrive without the other runner. Without the
  // correct picture this Ram would hit the wall and launch the local runner.
  receive(2, 1, 5)
  const firing = c.frame(5000 / TICK, input)!
  assert.ok(firing.events.some(e => e.type === 'ram' && e.on === 'runner' && e.seq === 5))
  assert.equal(firing.self.vx, 0)
  receive(4, 1, 6)
  const replayed = c.frame(6000 / TICK, input)!
  assert.equal(replayed.self.vx, 0)
  assert.equal(replayed.self.ramWait, ram.wait - 1)
  assert.ok(!replayed.events.some(e => e.type === 'ram'))
  c.dispose()
})

test('a gap spends the stored press using the last aim and the current host step', () => {
  for (const wait of [3, 10]) {
    const w = start()
    const me = put(w, 0, 0, 0, 0, { ramWait: wait })
    put(w, 1, 0, 0, 5)
    const q = new InputQueue()
    const commands = [press({ seq: 1, yaw: degrees(180), buttons: Button.ram }), press({ seq: 2, yaw: 0 })]
    assert.ok(q.accept({ epoch: 1, tick: 0, mask: 0, commands }, 0, 0))
    for (let i = 1; i < wait; i++) w.step([q.take(i)])
    const other = put(w, 1, 0, 0, -2)
    const missing = q.take(wait)
    if (missing) assert.equal(missing.view, wait)
    w.step([missing])
    assert.equal(q.ack, 2)
    assert.equal(me.ramWait, ram.wait)
    assert.equal(other.shield, vitals.shield - ram.damage)
    assert.ok(w.events.some(e => e.type === 'ram' && e.on === 'runner' && e.seq === undefined))
  }
})

test('the same single use at the end of cooldown across clean and lossy round trips', () => {
  for (const rtt of [0, 120, 180]) for (const loss of [0, .02, .15]) for (const held of [false, true]) {
    const early = [1, 5, 10, 11], first = 600
    const host = early.map(() => [] as number[]), local = early.map(() => [] as number[])
    const pressedAt = early.map(() => 0)
    const { traffic, last } = play({
      paths: early.map(() => ({ rtt, loss })), steps: first + ram.wait + 90, map: course,
      input(slot) {
        let seq = 0
        return { take() {
          const tap = first + ram.wait - early[slot]
          seq++
          return press({ buttons: seq === first || seq === tap || (seq > tap && held) ? Button.ram : 0 })
        } }
      },
      afterTick(w) {
        // An input gap can advance the host clock without advancing the command number.
        if (w.tick > first + ram.wait / 2) for (const r of w.runners) {
          if (r.held & Button.ram) pressedAt[r.slot] ||= w.tick
        }
        for (const e of w.events) if (e.type === 'ram') host[e.slot].push(e.tick)
      },
      picture(i, f) { for (const e of f.events) if (e.slot === i && e.type === 'ram') local[i].push(e.tick) },
    })
    for (const [i, lead] of early.entries()) {
      const desc = `${rtt} ms, loss ${loss}, ${lead} early, held ${held}`
      const at = host[i][0], due = at + ram.wait, actual = due - pressedAt[i]
      assert.ok(pressedAt[i] > 0)
      if (!loss) assert.equal(actual, lead)
      const expected = actual <= 10 ? [at, Math.max(due, pressedAt[i])] : [at]
      assert.deepEqual(host[i], expected, desc)
      assert.equal(local[i].length, expected.length, desc)
      const f = last[i]
      assert.equal(f.self.ramWait, Math.max(0, expected.at(-1)! + ram.wait - f.net.serverTick - f.net.pending), desc)
      assert.equal(last[i].self.ramQueued, false)
      if (loss) assert.ok(traffic[i].drops > 0)
    }
  }
})

test('a long hold survives a gap at readiness, a pending use ends on death, restart or reconnect', () => {
  for (const reason of ['gap', 'death', 'round', 'leave', 'replace']) for (const hold of [true, false]) {
    const m = match(1), sent: number[] = [], shown: number[] = [], acks: number[] = []
    let t = 0, cut = false, tapped = false, queued = false, sawQueue = false
    const game = new ArenaAuthority(course, m, {
      send(data) { client.receive(data, t * 1000 / TICK) }, update() {}, finish() {},
    })
    const client = createClient({ map: course, match: m, selfId: 'p0', send(data) {
      if (reason !== 'gap' || t < 24 || t > 36) game.input('p0', data, 0)
    } })
    const w = game.world
    w.tick = 600
    const r = put(w, 0, 0, 0, 0, { ramWait: 32 })
    w.rules.respawn = () => 20
    const input = { take() {
      const down = t >= 80 || (t >= (reason === 'gap' ? 4 : 22) && t < 64 && (hold || !tapped))
      if (down) tapped = true
      return press({ buttons: down ? Button.ram : 0 })
    } }
    for (t = 1; t <= 110; t++) {
      if (t === 40 && cut) { game.reconnect('p0'); cut = false }
      game.tick(600 + t)
      if (w.events.some(e => e.type === 'ram')) sent.push(t)
      if (r.ramQueued) queued = true
      if (cut || t % 2 !== 0) continue
      const f = client.frame(t * 1000 / TICK, input)!
      if (f.self.ramQueued) sawQueue = true
      for (const e of f.events) if (e.type === 'ram') shown.push(t)
      if (t === 28 || t === 32) acks.push(f.net.ack)
      if (t !== 28 || reason === 'gap') continue
      assert.equal(r.ramQueued, true, reason)
      if (reason === 'death') w.kill(r, null, 'machine')
      if (reason === 'round') w.restart(2)
      if (reason === 'leave') { game.disconnect('p0'); cut = true }
      if (reason === 'replace') game.reconnect('p0')
      assert.equal(r.ramQueued, false, reason)
    }
    const desc = `${reason}, held ${hold}`
    assert.equal(queued, reason !== 'gap', desc)
    assert.equal(sawQueue, reason !== 'gap', desc)
    if (reason === 'gap') assert.equal(acks[0], acks[1])
    // No earlier use and exactly one after releasing and pressing again.
    for (const steps of [sent, shown]) {
      assert.equal(steps.length, 1, desc)
      assert.ok(steps[0] >= 80, desc)
    }
    client.dispose()
    game.dispose()
  }
})
