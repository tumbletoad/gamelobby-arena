// What lasts about others may go on only as long as packets arrive. The shown moment creeps on without them, so this runs through the real client.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHearing, type HearingView } from '../../src/audio/index.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient, type Frame } from '../../src/net/client.ts'
import { idle } from '../../src/sim/runner.ts'
import { createRandom } from '../../src/sim/random.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { match } from '../net/match.ts'
import { course } from '../sim/yard.ts'

/**
 * Two seats on one line. `cut` takes every packet away from then on, `back` brings them again. Pictures come `jitter` ms early or late.
 * Returns what each seat hears from picture to picture. What is its own stands apart.
 */
function line(rtt: number, fps: number, cut: number, back: number, end: number, { asleep = false, jitter = 0, sliding = false } = {}) {
  const m = match(2, course.id), random = createRandom(3), packets: { at: number; run: () => void }[] = []
  let now = 0, arrived = 0
  const post = (run: () => void) => { if (now < cut || now >= back) packets.push({ at: now + rtt / 2, run }) }
  const game = new ArenaAuthority(course, m, {
    send(data, id) { const i = m.players.findIndex(p => p.id === id); post(() => { arrived = Math.max(arrived, now < back ? now : 0); clients[i].receive(data, now) }) },
    update() {}, finish() {},
  })
  const clients = m.players.map(({ id }) => createClient({ match: m, selfId: id, map: course, send: data => post(() => game.input(id, data, rtt)) }))
  const seats = clients.map((client, slot) => {
    const active = new Set<{ id: string; own: boolean }>(), log: { at: number; heard: string[]; own: string[] }[] = [], feet: number[] = []
    const hearing = createHearing({ play(id, params) { if (id.startsWith('step.') && params?.owner === slot) feet.push(now) }, loop(id, params) {
      const loop = { id, own: id === 'rush' || params?.owner === slot }
      active.add(loop)
      return { update() {}, stop() { active.delete(loop) } }
    } })
    const names = (own: boolean) => [...new Set([...active].filter(l => l.own === own).map(l => l.id))].sort()
    const ears: HearingView = { self: slot, runners: [] }
    let before = 0
    return { log, feet, picture(f: Frame) {
      // Everybody else slides on a line, has a rod in the air, and somebody unseen does too.
      ears.runners = f.runners.filter(r => r.slot !== slot).map(r => ({ ...r, alive: true, sliding: true, grounded: true, water: 0, tether: true, vx: 8, surface: 'iron' as const }))
      // The listener runs, or slides fast and has a charge in the air.
      ears.runners = [...ears.runners, sliding ? { ...f.self, sliding, grounded: true, water: 0, vx: 14, surface: 'iron' as const } : f.self]
      const flight = { index: 0, seq: 0, age: 0, bounces: 0, stuck: -1, x: 0, y: 1, z: 0, vx: 9, vy: 0, vz: 0, ox: 0, oy: 0, oz: 0 }
      ears.projectiles = [{ ...flight, id: 1, owner: 1 - slot, kind: 'puck' }]
      if (sliding) ears.projectiles = [...ears.projectiles, { ...flight, id: 2, owner: slot, kind: 'charge' }]
      ears.tick = f.tick; ears.news = f.net.serverTick
      if (now < cut) hearing.cue({ id: 'fly.slug', x: 9, y: 1, z: 9 }, ears)
      hearing.frame(ears, (now - before) / 1000)
      before = now
      log.push({ at: now, heard: names(false), own: names(true) })
    } }
  })
  const controls = { take: () => ({ ...idle(1, 0, 0), forward: 1 }) }
  for (let tick = 1, picture = 1, next = 1000 / fps; now < end;) {
    now = Math.min(tick * 1000 / TICK, next)
    packets.sort((a, b) => a.at - b.at)
    while (packets.length && packets[0].at <= now) packets.shift()!.run()
    if (now === tick * 1000 / TICK) game.tick(tick++)
    if (now >= next - 1e-9) {
      next = ++picture * 1000 / fps + (random() * 2 - 1) * jitter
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

for (const fps of [20, 30, 60, 144]) test(`what lasts of the listener ends once when the line is cut, at ${fps} pictures a second`, () => {
  // No picture comes quite on time. The own step stands still then, and the fraction that the picture shows of it wavers.
  for (const rtt of [0, 100]) for (const jitter of [0, 1.2, Math.min(8, 400 / fps)]) {
    for (const { log } of line(rtt, fps, 2000, 6000, 7000, { jitter, sliding: true }).seats) for (const id of ['fly.charge', 'grind.iron', 'rush']) {
      const where = `${id}, ${rtt} ms, ${jitter} ms of jitter`, heard = log.filter(l => l.at > 1000)
      const changes = heard.flatMap((l, i) => i && l.own.includes(id) !== heard[i - 1].own.includes(id) ? [Math.round(l.at)] : [])
      assert.ok(heard[0].own.includes(id), where)
      assert.ok(changes.length === 2 && changes[0] > 2000 && changes[0] < 3000 && changes[1] >= 6000, `${where}: changes at ${changes}`)
    }
    for (const { feet } of line(rtt, fps, 5000, 9000, 10000, { jitter }).seats) {
      const during = (from: number, to: number) => feet.filter(at => at > from && at < to).length
      assert.ok(during(4000, 5000) > 2 && during(9000, 10000) > 1, `the listener runs: ${feet.map(Math.round)}`)
      assert.equal(during(6000, 9000), 0, `steps on the spot, ${rtt} ms, ${jitter} ms of jitter`)
    }
  }
})

test('a page that slept without packets wakes up in silence, and hears on with the first of them', () => {
  for (const rtt of [0, 100]) for (const { log } of line(rtt, 60, 2000, 6000, 6600, { asleep: true }).seats) {
    const awake = log.findIndex(l => l.at > 5900)
    assert.ok(log[awake].at - log[awake - 1].at > 3000)
    assert.deepEqual(log[awake - 1].heard, ['fly.puck', 'fly.slug', 'grind.iron', 'tether'])
    assert.deepEqual(log[awake].heard, [])
    assert.deepEqual(log.at(-1)!.heard, lasting)
  }
})
