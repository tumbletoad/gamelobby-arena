// What lasts about others may go on only as long as packets arrive. The shown moment creeps on without them, so this runs through the real client.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHearing, type HearingView } from '../../src/audio/index.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient, type Frame } from '../../src/net/client.ts'
import { idle } from '../../src/sim/runner.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { match } from '../net/match.ts'
import { course } from '../sim/yard.ts'

/** Two seats on one line. `cut` takes every packet away from then on, `back` brings them again. Returns what each seat hears from picture to picture. */
function line(rtt: number, fps: number, cut: number, back: number, end: number, asleep = false) {
  const m = match(2, course.id), packets: { at: number; run: () => void }[] = []
  let now = 0, arrived = 0
  const post = (run: () => void) => { if (now < cut || now >= back) packets.push({ at: now + rtt / 2, run }) }
  const game = new ArenaAuthority(course, m, {
    send(data, id) { const i = m.players.findIndex(p => p.id === id); post(() => { arrived = Math.max(arrived, now < back ? now : 0); clients[i].receive(data, now) }) },
    update() {}, finish() {},
  })
  const clients = m.players.map(({ id }) => createClient({ match: m, selfId: id, map: course, send: data => post(() => game.input(id, data, rtt)) }))
  const seats = clients.map((client, slot) => {
    const active = new Set<{ id: string }>(), log: { at: number; heard: string[] }[] = []
    const hearing = createHearing({ play() {}, loop(id) { const loop = { id }; active.add(loop); return { update() {}, stop() { active.delete(loop) } } } })
    const ears: HearingView = { self: slot, runners: [] }
    let before = 0
    return { log, picture(f: Frame) {
      // Everybody else slides on a line, has a rod in the air, and somebody unseen does too.
      ears.runners = f.runners.filter(r => r.slot !== slot).map(r => ({ ...r, alive: true, sliding: true, grounded: true, water: 0, tether: true, vx: 8, surface: 'iron' as const }))
      ears.projectiles = [{ id: 1, owner: 1 - slot, kind: 'puck', index: 0, seq: 0, age: 0, bounces: 0, stuck: -1, x: 0, y: 1, z: 0, vx: 9, vy: 0, vz: 0, ox: 0, oy: 0, oz: 0 }]
      ears.tick = f.tick; ears.news = f.net.serverTick
      if (now < cut) hearing.cue({ id: 'fly.slug', x: 9, y: 1, z: 9 }, ears)
      hearing.frame(ears, (now - before) / 1000)
      before = now
      log.push({ at: now, heard: [...new Set([...active].map(l => l.id))].sort() })
    } }
  })
  const controls = { take: () => idle(1, 0, 0) }
  for (let tick = 1, picture = 1; now < end;) {
    now = Math.min(tick * 1000 / TICK, picture * 1000 / fps)
    packets.sort((a, b) => a.at - b.at)
    while (packets.length && packets[0].at <= now) packets.shift()!.run()
    if (now === tick * 1000 / TICK) game.tick(tick++)
    if (now >= picture * 1000 / fps - 1e-9) {
      picture++
      if (asleep && now > cut + 20 && now < back - 20) continue
      clients.forEach((client, i) => { const f = client.frame(now, controls); if (f) seats[i].picture(f) })
    }
  }
  clients.forEach(c => c.dispose()); game.dispose()
  return { seats, arrived }
}
const lasting = ['fly.puck', 'grind.iron', 'tether']

for (const fps of [30, 60, 144]) test(`without packets nothing of others lasts, at ${fps} pictures a second`, () => {
  for (const rtt of [0, 100]) {
    const { seats, arrived } = line(rtt, fps, 2000, 6000, 6600)
    for (const { log } of seats) {
      const during = (from: number, to: number) => log.filter(l => l.at >= from && l.at < to)
      for (const l of during(1000, arrived + 80)) assert.deepEqual(l.heard, ['fly.puck', 'fly.slug', 'grind.iron', 'tether'], `${rtt} ms, at ${l.at}`)
      // A tenth of a second, and the picture that finds out.
      const silent = during(arrived + 100 + 2000 / fps, 6000)
      assert.ok(silent.length > 3.5 * fps)
      for (const l of silent) assert.deepEqual(l.heard, [], `${rtt} ms, at ${l.at}, ${Math.round(l.at - arrived)} ms after the last packet`)
      for (const l of during(6000 + rtt / 2 + 60, 6600)) assert.deepEqual(l.heard, lasting)
    }
  }
})

test('a page that slept without packets wakes up in silence, and hears on with the first of them', () => {
  for (const rtt of [0, 100]) for (const { log } of line(rtt, 60, 2000, 6000, 6600, true).seats) {
    const awake = log.findIndex(l => l.at > 5900)
    assert.ok(log[awake].at - log[awake - 1].at > 3000)
    assert.deepEqual(log[awake - 1].heard, ['fly.puck', 'fly.slug', 'grind.iron', 'tether'])
    assert.deepEqual(log[awake].heard, [])
    assert.deepEqual(log.at(-1)!.heard, lasting)
  }
})
