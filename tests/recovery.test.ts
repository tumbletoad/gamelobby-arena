import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Match } from 'gamelobby-sdk'
import { Guest, Host, neutral } from '../src/network.ts'
import { STEP } from '../src/types.ts'

function duel() {
  const match: Match = {
    id: 'duel', mode: 'ffa', hostId: 'host',
    players: ['host', 'guest'].map(id => ({ id, name: id, team: null })),
  }
  const host = new Host(match)
  const [a, b] = host.game.state.players
  return { host, a, b, guest: new Guest(match, b.id) }
}

test('a guest walking at full speed stays in step as two-tick batches arrive unevenly', () => {
  const { host, guest, a, b } = duel()
  const arrivals: { tick: number; packet: ReturnType<Guest['batch']> }[] = []
  let worst = 0
  for (let seq = 1; seq <= 60; seq++) {
    guest.tick({ ...neutral(b), seq, forward: 1 }, seq * STEP)
    if (seq % 2 === 0) {
      // Alternating one and three ticks of delay deliver two normal batches together.
      arrivals.push({ tick: seq + (seq % 4 === 0 ? 1 : 3), packet: guest.batch() })
    }
    while (arrivals[0]?.tick <= seq) host.receive(b.id, arrivals.shift()!.packet)
    host.tick(neutral(a))
    const predicted = guest.state.players[1].z
    guest.receive(a.id, structuredClone(host.packet()), seq * STEP)
    worst = Math.max(worst, Math.abs(guest.state.players[1].z - predicted))
  }
  assert.ok(worst < .01, 'largest correction in metres: ' + worst)
})

for (const burst of ['one batch', 'five batches']) {
  test('a 150 ms stall retains taps and recovers at normal movement speed in ' + burst, () => {
    const { host, guest, a, b } = duel()
    b.dash = true
    const z = b.z
    for (let seq = 1; seq <= 10; seq++) {
      guest.tick({ ...neutral(b), seq, forward: 1, fire: seq === 1, dash: seq === 2, jump: seq === 3 }, seq * STEP)
      if (seq === 10 || (burst === 'five batches' && seq % 2 === 0)) host.receive(b.id, guest.batch())
    }
    host.tick(neutral(a))
    assert.ok(b.z - z <= 25 * STEP + 1e-9)
    host.tick(neutral(a))
    const { ack, events } = host.packet()
    assert.equal(ack[1], 10)
    const actions = events.map(e => e.kind)
    for (const kind of ['shot', 'dash', 'jump']) assert.equal(actions.filter(k => k === kind).length, 1, kind)
    for (let seq = 11; seq <= 20; seq++) {
      guest.tick({ ...neutral(b), seq }, seq * STEP)
      if (seq % 2) continue
      host.receive(b.id, guest.batch())
      host.tick(neutral(a))
      host.tick(neutral(a))
      assert.equal(host.packet().ack[1], seq)
    }
  })
}

test('aiming at the interpolated strafe hits after jitter and a delayed burst', () => {
  const { host, guest, a, b } = duel()
  const snapshots: { due: number; packet: ReturnType<Host['packet']> }[] = []
  const batches: { due: number; packet: ReturnType<Guest['batch']> }[] = []
  const taps = [35, 48, 61, 74, 87]
  let shots = 0, hits = 0
  for (let i = 1; i <= 100; i++) {
    const time = i * STEP
    while (snapshots.length && snapshots[0].due <= i) guest.receive(a.id, snapshots.shift()!.packet, time)
    const target = guest.view(time).players[0]
    const fire = taps.includes(i)
    const yaw = fire ? Math.atan2(b.x - target.x, b.z - target.z) : 0
    guest.tick({ ...neutral(b), yaw, seq: i, fire }, time)
    if (i % 2 === 0) {
      // Ordered transport, 50 to 100 ms each way, except a nine-tick interruption.
      const due = Math.max(i + 4 + i / 2 % 3, i >= 20 ? 34 : 0)
      batches.push({ due, packet: guest.batch() })
    }
    while (batches.length && batches[0].due <= i) host.receive(b.id, batches.shift()!.packet)
    host.tick({ ...neutral(a), right: (i + 15) % 60 < 30 ? 1 : -1 })
    if (i % 2 === 0) {
      const packet = structuredClone(host.packet())
      shots += packet.events.filter(e => e.kind === 'shot').length
      hits += packet.events.filter(e => e.kind === 'hit').length
      snapshots.push({ due: i + 3 + i / 2 % 3, packet })
    }
  }
  assert.equal(shots, taps.length)
  assert.equal(hits, taps.length)
})

test('a queued tap keeps its own aim and visible time when newer controls arrive', () => {
  const { host, guest, a, b } = duel()
  const packets = []
  for (let seq = 1; seq <= 12; seq++) {
    host.tick({ ...neutral(a), right: 1 })
    const time = seq * STEP
    guest.receive(a.id, structuredClone(host.packet()), time)
    guest.tick({ ...neutral(b), seq, yaw: seq === 1 ? b.yaw : 0, fire: seq === 1 }, time)
    if (seq % 2 === 0) packets.push(guest.batch())
  }
  for (const packet of packets) host.receive(b.id, packet)
  host.tick(neutral(a))
  assert.equal(a.shield, 80)
  host.tick(neutral(a))
  assert.equal(b.yaw, 0)
})

test('a gap after a single fire command does not create another shot', () => {
  const { host, guest, a, b } = duel()
  guest.tick({ ...neutral(b), seq: 1, fire: true }, STEP)
  host.receive(b.id, guest.batch())
  for (let i = 0; i < 12; i++) host.tick(neutral(a))
  assert.equal(a.shield, 80)
})

for (const observeDeath of [true, false]) {
  test('respawn discards old controls ' + (observeDeath ? 'after death' : 'even if dead snapshots were missed'), () => {
    const { host, guest, a, b } = duel()
    b.hp = 1
    b.shield = 0
    const stale = { ...neutral(b), yaw: 1, forward: 1, fire: true }
    guest.tick({ ...stale, seq: 1, fire: false }, STEP)
    host.receive(b.id, guest.batch())
    guest.tick({ ...stale, seq: 2 }, 2 * STEP)
    const before = guest.batch()
    host.tick({ ...neutral(a), fire: true })
    assert.equal(b.hp, 0)
    if (observeDeath) guest.receive(a.id, structuredClone(host.packet()), 3 * STEP)
    guest.tick({ ...stale, seq: 3 }, 4 * STEP)
    const delayed = guest.batch()
    guest.tick({ ...stale, seq: 4 }, 5 * STEP)
    for (let i = 0; i < 160 && !b.hp; i++) host.tick(neutral(a))
    assert.equal(b.hp, 100)
    const spawn = { ...b }
    const now = host.game.state.time
    guest.receive(a.id, structuredClone(host.packet()), now)
    assert.equal(guest.state.players[1].yaw, spawn.yaw)
    assert.deepEqual(guest.batch().inputs, [])
    host.tick(neutral(a))
    assert.equal(b.yaw, spawn.yaw)
    host.receive(b.id, before)
    host.receive(b.id, delayed)
    host.tick(neutral(a))
    assert.deepEqual([b.x, b.z, b.yaw, b.pitch], [spawn.x, spawn.z, spawn.yaw, spawn.pitch])
    assert.ok(b.invuln > 0)
    guest.tick({ ...neutral(b), yaw: 2, seq: 5 }, now + STEP)
    host.receive(b.id, guest.batch())
    host.tick(neutral(a))
    assert.equal(b.yaw, 2)
  })
}
