import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AuthorityOutput } from 'gamelobby-sdk'
import { isPractice, slotsFor } from '../../src/net/slots.ts'
import { stationNames, stations } from '../../maps/heliostat/plan.ts'
import { clock, sim as heliostat } from '../../maps/heliostat/sim.ts'
import { packInput, unpackInput } from '../../src/net/commands.ts'
import { createClient } from '../../src/net/client.ts'
import { InputQueue } from '../../src/net/queue.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { unpackSnapshot, capture, packSnapshot } from '../../src/net/snapshot.ts'
import { Button } from '../../src/sim/types.ts'
import { idle } from '../../src/sim/runner.ts'
import { PITCH_LIMIT } from '../../src/sim/math.ts'
import { countdown, outro } from '../../src/sim/tuning.ts'
import { course, put, start } from '../sim/yard.ts'
import { match } from './match.ts'
import { maps } from '../../src/maps.ts'
import type { MapSim } from '../../src/map/contract.ts'

function speaking(announcements: string[]): MapSim {
  return { ...course, rules: options => ({ ...course.rules(options), announcements }) }
}

test('map limits fail at load, long declared announcements cost one index and unknowns never break play', () => {
  const m = match(1)
  let packet = new Uint8Array() as Uint8Array
  const output = { send(bytes: Uint8Array) { packet = bytes }, update() {}, finish() {} }
  const tooMany = speaking(Array.from({ length: 257 }, (_, i) => String(i)))
  assert.throws(() => new ArenaAuthority(tooMany, m, output), /yard.*256 announcements/)
  assert.throws(() => createClient({ map: tooMany, match: m, selfId: 'p0', send() {} }), /yard.*256 announcements/)
  assert.throws(() => new ArenaAuthority(speaking(['bell', 'bell']), m, output), /yard.*duplicate/i)
  const items = Array(257).fill(course.level.items[0])
  assert.throws(() => new ArenaAuthority({ ...course, level: { ...course.level, items } }, m, output), /yard.*items/)
  const name = 'bell'.repeat(100)
  const game = new ArenaAuthority(speaking([name]), m, output)
  const w = game.world
  w.tick = 600
  w.rules.step = () => {
    w.announce('unexpected'.repeat(100), 0, 0, 0, 0)
    w.announce(name, 1, 0, 0, 0)
  }
  game.tick(601); game.tick(602)
  assert.ok(packet.length < 200)
  const s = unpackSnapshot(packet, 0, w, new Map())!
  assert.deepEqual(s.notices.map(n => n.id), [1, 2, 3])
  assert.deepEqual(s.notices.flatMap(n => n.event.type === 'map' ? [n.event.name] : []), [name, name])
})

test('human team choices stand, open slots and bots favour the smaller team', () => {
  const m = match(3, 'sluice')
  for (const p of m.players) p.team = 'ember'
  assert.deepEqual(slotsFor(m, { teams: 2 }).map(s => s.team), [0, 0, 0])
  m.gameSettings.bots = 6
  assert.deepEqual(slotsFor(m, { teams: 2 }).map(s => s.team), [0, 0, 0, 1, 1, 1])
  m.players[0].team = null
  assert.deepEqual(slotsFor(m, { teams: 2 }).map(s => s.team), [1, 0, 0, 1, 0, 1])
  m.gameSettings.bots = 10
  m.players[0].id = 'bot-3'
  m.players[1].id = 'bot-3-1'
  assert.equal(new Set(slotsFor(m, { teams: 2 }).map(s => s.id)).size, 8)
  assert.equal(slotsFor(m, { teams: 0 }).length, 8)
  assert.ok(slotsFor(m, { teams: 0 }).every(s => s.team === -1))
})

test('every bot has its own callsign, with a first letter nobody else in the match has', () => {
  const crews = new Set<string>()
  for (let n = 0; n < 40; n++) {
    const m = match(2, 'heliostat')
    m.id = 'match-' + n
    m.gameSettings.bots = 8
    m.players[0].name = 'kettle'
    m.players[1].name = ' Quinn'
    const names = slotsFor(m, { teams: 0 }).map(s => s.name)
    assert.deepEqual(names, slotsFor(structuredClone(m), { teams: 0 }).map(s => s.name))
    assert.equal(new Set(names.map(name => name.trim()[0].toUpperCase())).size, 8)
    crews.add(names.slice(2).join())
  }
  assert.ok(crews.size > 5, 'matches bring different crews')
})

test('bots fill up to the number asked for, players included, and teams come out even', () => {
  for (const team of ['ember', 'tide']) {
    for (const fill of [0, 1, 2, 6]) {
      const m = match(1, 'sluice')
      m.players[0].team = team
      m.gameSettings.bots = fill
      const seats = slotsFor(m, { teams: 2 })
      assert.equal(seats.length, fill ? Math.max(fill, 2) : 1)
      assert.equal(isPractice(seats), !fill)
      if (fill) assert.equal(seats.filter(s => s.team === 0).length, seats.length / 2)
    }
  }
  for (const players of [1, 2, 5, 8]) for (const fill of [0, 1, 2, 6, 8]) {
    const m = match(players, 'heliostat')
    m.gameSettings.bots = fill
    const seats = slotsFor(m, { teams: 0 })
    assert.equal(seats.length, Math.max(players, fill))
    assert.equal(isPractice(seats), seats.length === 1)
  }
  for (const [players, fill, size] of [[3, 3, 6], [5, 1, 8], [8, 8, 8], [5, 0, 5]]) {
    const m = match(players, 'sluice')
    m.gameSettings.bots = fill
    for (const p of m.players) p.team = 'ember'
    if (!fill) m.players[4].team = 'tide'
    const slots = slotsFor(m, { teams: 2 })
    assert.equal(slots.length, size)
    assert.equal(slots.filter(s => s.team === 0).length, fill ? players : 4)
    assert.equal(isPractice(slots), players === 8)
  }
})

test('bots never fill a match above what the map holds, and host and guest agree on who plays', () => {
  const output = { send() {}, update() {}, finish() {} }
  for (const teams of [0, 2]) for (const seats of [2, 4, 6, 8]) for (let players = 1; players <= seats; players++) for (let fill = 0; fill <= 8; fill++) {
    const map: MapSim = { ...course, teams, seats }, m = match(players), what = `${players} players, up to ${fill} on ${seats} seats and ${teams} teams`
    m.gameSettings.bots = fill
    // Friends who all choose the same side, as far as it has room.
    if (teams) m.players.forEach((p, i) => { p.team = i < seats / 2 ? 'ember' : 'tide' })
    const game = new ArenaAuthority(map, m, output), roster = game.slots.map(s => [s.id, s.name, s.team])
    assert.ok(players + game.computerPlayers.length <= seats, what)
    assert.equal(game.slots.length, players + game.computerPlayers.length, what)
    assert.ok(game.slots.length >= Math.min(seats, Math.max(players, fill)), what)
    if (teams && fill) assert.equal(game.slots.filter(s => s.team === 0).length, game.slots.length / 2, what)
    for (const { id } of m.players) assert.deepEqual(createClient({ map, match: m, selfId: id, send() {} }).slots.map(s => [s.id, s.name, s.team]), roster, what)
  }
  // The lobby lets as many join as the rules have seats for.
  const { maps: listed } = JSON.parse(readFileSync(new URL('../../game.json', import.meta.url), 'utf8')) as { maps: { id: string; maxPlayers: number }[] }
  assert.deepEqual(listed.map(map => [map.id, map.maxPlayers]), [...maps].map(([id, { sim }]) => [id, sim.seats ?? 8]))
})

test('solo and single-team practice have no winner on screen or in results', () => {
  for (const teams of [0, 2]) {
    const m = match(teams || 1)
    if (teams) for (const p of m.players) p.team = 'tide'
    const map = { ...course, teams }
    let winner: string | null | undefined
    const c = createClient({ map, match: m, selfId: 'p0', send() {} })
    const game = new ArenaAuthority(map, m, {
      send(data, id) { if (id === 'p0') c.receive(data, game.world.tick * 1000 / 120) },
      finish(_scores, _teams, result) { winner = result }, update() {},
    })
    assert.ok(game.practice && c.practice)
    game.world.rules.outcome = () => ({ winner: 0 })
    for (let t = 1; t <= countdown + outro + 1; t++) game.tick(t)
    assert.equal(winner, null)
    const f = c.frame(11000, { take: () => idle(1) })!
    assert.equal(f.outcome?.winner, null)
    assert.ok(f.practice)
    c.dispose()
  }
})

test('a live Heliostat bot can win by playing for the light', () => {
  const m = match(1, 'heliostat')
  m.gameSettings.bots = 2
  m.mapSettings.target = 20
  const results: Parameters<AuthorityOutput['finish']>[] = []
  const game = new ArenaAuthority(heliostat, m, { send() {}, update() {}, finish(...result) { results.push(result) } },
    w => ({ command: () => idle(w.tick + 1) }))
  const bot = slotsFor(m, { teams: 0 })[1]
  assert.deepEqual(game.computerPlayers, [{ id: bot.id, name: bot.name, team: null }])
  // Give the bot the first station. Let the real map count possession and settle the round.
  for (let i = 1; i <= countdown; i++) game.tick(i)
  const first = stations[stationNames[game.world.rules.state.to]], [x, y, z] = first.stand ?? first.at
  put(game.world, 1, x, y + .05, z)
  for (let i = countdown + 1; i <= countdown + clock.fall + 2400 + outro && !results.length; i++) game.tick(i)
  assert.equal(results.length, 1)
  const [scores, , winner, stats] = results[0]
  assert.equal(winner, 'bot-1')
  assert.ok(scores['bot-1'] > scores.p0 && stats?.['bot-1'])
})

test('authority sends all scores, team winner and per-player stats once after the outro', () => {
  const m = match(2, 'sluice')
  m.gameSettings.bots = 6
  const updates: Parameters<AuthorityOutput['update']>[] = []
  const finals: Parameters<AuthorityOutput['finish']>[] = []
  const bots: number[] = []
  const game = new ArenaAuthority({ ...course, teams: 2 }, m, {
    send(_data, player) { assert.ok(player === 'p0' || player === 'p1') },
    update(...result) { updates.push(result) }, finish(...result) { finals.push(result) },
  }, (_w, options) => {
    bots.push(...options.slots)
    return { command: () => idle(1) }
  })
  assert.deepEqual(bots, [2, 3, 4, 5])
  const w = game.world
  w.rules.outcome = () => ({ winner: 1 })
  w.rules.teamPoints = [33, 67]
  w.rules.points = [4, 8, 1, 2, 3, 4]
  w.rules.work = [5, 6]
  Object.assign(w.tally[0], { kills: 4, deaths: 1, damage: 312.625, shots: 4, hits: 3 })
  for (let t = 1; t <= countdown + outro; t++) game.tick(t)
  assert.equal(finals.length, 0)
  const scores = { p0: 4, p1: 8, 'bot-2': 1, 'bot-3': 2, 'bot-4': 3, 'bot-5': 4 }
  assert.deepEqual(updates.at(-1), [scores, { ember: 33, tide: 67 }])
  for (let i = 1; i <= 3; i++) game.tick(countdown + outro + i)
  assert.equal(finals.length, 1)
  assert.deepEqual(finals[0].slice(0, 3), [scores, { ember: 33, tide: 67 }, 'tide'])
  assert.deepEqual(finals[0][3]?.p0, { kills: 4, deaths: 1, damage: 313, accuracy: 75, machine: 5 })
  assert.equal(finals[0][3]?.p1.machine, 6)
  assert.equal(game.computerPlayers[0].team, 'ember')
  assert.equal(w.tick, countdown + outro + 1)
})

test('forged fields, spoofed acknowledgements, future time, duplicates and floods buy no turns', () => {
  let packet = new Uint8Array() as Uint8Array
  const game = new ArenaAuthority(course, match(1), { send(b) { packet = b }, update() {}, finish() {} })
  const w = game.world
  for (let i = 1; i <= 600; i++) game.tick(i)
  const r = w.runners[0]
  const epoch = unpackSnapshot(packet, 0, w, new Map())!.epoch
  const batch = { tick: 600, epoch, mask: 0, commands: [{ ...idle(1, 99, 0, 600), buttons: Button.fire, tool: 4 }] }
  const bytes = packInput(batch)
  game.input('other', bytes, 0)
  for (const bad of [new Uint8Array(16385), bytes.slice(0, -1), new Uint8Array([...bytes, 0]),
    packInput({ ...batch, epoch: epoch + 1 }), packInput({ ...batch, tick: 602 }),
    ...[{ pitch: PITCH_LIMIT + 1 }, { seq: 5000 }, { tool: 5 }, { right: 2 }].map(patch =>
      packInput({ ...batch, commands: [{ ...batch.commands[0], ...patch }] })),
  ]) game.input('p0', bad, NaN)
  for (let t = 601; t <= 610; t++) game.tick(t)
  assert.equal(w.tally[0].shots, 0)
  for (let i = 0; i < 5000; i++) game.input('p0', bytes, 0)
  for (let t = 611; t <= 650; t++) {
    game.input('p0', bytes, 0)
    game.tick(t)
    game.tick(t)
  }
  assert.equal(w.tally[0].shots, 1)
  assert.equal(r.tool, 0)
  assert.equal(r.yaw, 99)
  assert.equal(r.held, 0)
  assert.equal(w.tick, 650)
})

test('whoever said that a picture arrived cannot take it back for a better look at a rival', () => {
  /** Between which pictures the host looks back for a command that saw step 60. `said` arrive one by one, and the message with the command names `names` up to `newest`. They leave and come back at step `back`. */
  const look = (said: number[], newest: number, names: number[], back = 0) => {
    const game = new ArenaAuthority(course, match(2), { send() {}, update() {}, finish() {} }), { world } = game, step = world.step.bind(world)
    let seq = 0, epoch = 1, last = -2, between: unknown[] = []
    world.step = commands => { const c = commands[0]; if (c?.seq === last) between = [c.from, c.to]; step(commands) }
    const tell = (tick: number, others: number[], view: number) => game.input('p0', packInput({
      epoch, tick, mask: others.reduce((m, t) => t < tick ? (m | 1 << ((tick - t) / 2 - 1)) >>> 0 : m, 0), commands: [idle(++seq, 0, 0, view)],
    }), 50)
    for (let t = 1; t <= 80; t++) {
      game.tick(t)
      if (said.includes(t)) tell(t, said, t - 4)
      if (t === back) { game.disconnect('p0'); game.reconnect('p0'); epoch++; seq = 0 }
      if (t === 66) { tell(newest, names, 60); last = seq }
    }
    return between
  }
  const all = [52, 54, 56, 58, 60, 62, 64]
  assert.deepEqual(look(all, 66, all), [60, 62])
  assert.deepEqual(look(all, 66, [58]), [60, 62], 'names fewer pictures than before')
  assert.deepEqual(look(all, 58, []), [60, 62], 'names an older one as the newest')
  assert.deepEqual(look([52, 54, 56], 66, [58]), [58, 66], 'the three between them never arrived')
  assert.deepEqual(look([52, 54, 56, 58, 60], 66, [58, 60], 61), [undefined, undefined], 'what came before they left does not count any more')
})

test('packing future commands cannot buy rewind for an identical shot', () => {
  for (const count of [2, 12]) {
    const q = new InputQueue()
    const commands = Array.from({ length: count }, (_, i) => idle(i + 1, 0, 0, 589))
    assert.ok(q.accept({ tick: 600, epoch: 1, mask: 0, commands }, 600, 0))
    assert.equal(q.take(601)!.view, 596)
    // Duplicates do not reset the residence of a queued step.
    q.accept({ tick: 600, epoch: 1, mask: 0, commands }, 601, 0)
    assert.equal(q.take(602)!.view, 596)
  }
})

test('the authority bounds backdating by measured latency and accepts a jittered batch in sequence', () => {
  const q = new InputQueue()
  const send = (seq: number) => q.accept({ epoch: 1, mask: 0, tick: 1998, commands: [idle(seq, seq, 0, 1900)] }, 2000, 0)
  for (const seq of [2, 1, 4, 3, 2]) send(seq)
  for (let i = 1; i <= 4; i++) {
    const c = q.take(2000 + i)!
    assert.equal(c.seq, i)
    assert.ok(c.view >= 2000 + i - 9)
  }
  assert.equal(send(3), false)
})

test('the first announcement can arrive last, even repeatedly, and both are delivered once', () => {
  const m = match(1)
  const map = speaking(['first', 'second'])
  let now = 0
  let held: Uint8Array | undefined
  const heard: string[] = []
  const game = new ArenaAuthority(map, m, {
    send(data) {
      if (now === 600) { held = data; return }
      c.receive(data, now * 1000 / 120)
      c.receive(data, now * 1000 / 120)
    },
    finish() {}, update() {},
  })
  const c = createClient({ map, match: m, selfId: 'p0', send: bytes => game.input('p0', bytes, 0) })
  const w = game.world
  w.rules.step = () => {
    if (w.tick === 600) w.announce('first', 1, 0, 1, 0)
    if (w.tick === 602) w.announce('second', 2, 0, 1, 0)
  }
  for (now = 1; now < 650; now++) {
    game.tick(now)
    if (now === 620) c.receive(held!, now * 1000 / 120)
    const f = c.frame(now * 1000 / 120, { take: () => idle(1) })
    for (const e of f?.events ?? []) if (e.type === 'map') heard.push(e.name)
    if (now === 612) assert.equal(heard.length, 2)
  }
  assert.deepEqual(heard.sort(), ['first', 'second'])
  c.dispose()
  game.dispose()
})

test('resume at a late tick rejects old epochs and sends a fresh bounded view before the first rendered frame', () => {
  const w = start([-1])
  const sent: Uint8Array[] = []
  const c = createClient({ map: course, match: match(1), selfId: 'p0', send: bytes => sent.push(bytes) })
  const sample = (tick: number, epoch: number) => packSnapshot({ ...capture(w), epoch, tick, visible: 1 }, 0, w.rules.fields)
  const input = { take: () => idle(0, 70) }
  c.receive(sample(2, 1), 0)
  c.frame(20, input)
  c.receive(sample(1548, 2), 12900)
  c.receive(sample(1500, 1), 12901)
  const picture = c.frame(12920, input)!
  assert.equal(picture.net.serverTick, 1548)
  const b = unpackInput(sent.at(-1)!)!
  assert.equal(b.epoch, 2)
  assert.ok(b.commands[0].view >= 1544)
  const repeat = packInput({ ...b, commands: [idle(1, 0, 0, 10)] })
  assert.equal(unpackInput(repeat)?.commands[0].view, 1420)
  c.dispose()
  assert.equal(c.frame(13000, input), null)
})

test('reconnect sends a full state, retires old inputs and does not replay a suspended tab’s backlog', () => {
  const m = match(1)
  let last = new Uint8Array() as Uint8Array
  const game = new ArenaAuthority(speaking(['bell']), m, { send(b) { last = b }, update() {}, finish() {} })
  const w = game.world
  w.rules.step = () => w.announce('bell', 1, 0, 1, 0)
  for (let t = 1; t <= 600; t++) game.tick(t)
  const old = unpackSnapshot(last, 0, w, new Map())!
  const runner = put(w, 0, 0, .01, 0, { health: 37, shield: 0, shieldWait: 480, held: Button.fire })
  w.launch(runner, idle(1), 'rivet', 0, 19.8, 1, 0, 40, 0, 0)
  game.disconnect('p0')
  for (let t = 601; t <= 700; t++) game.tick(t)
  assert.ok(runner.alive && !runner.held)
  game.reconnect('p0')
  game.input('p0', packInput({ epoch: old.epoch, tick: 600, mask: 0, commands: [idle(1, 42)] }), 0)
  game.tick(701); game.tick(702)
  const fresh = unpackSnapshot(last, 0, w, new Map())!
  assert.ok(fresh.runners[0].alive && fresh.epoch > old.epoch && fresh.ack === 0)
  assert.equal(fresh.runners[0].health, 37)
  assert.equal(fresh.runners[0].safeLeft, 0)
  assert.equal(fresh.projectiles[0].seq, -1)
  assert.ok(fresh.notices.every(n => n.event.tick > 700))
  for (let t = 703; t <= 2200; t++) game.tick(t)
  const silent = unpackSnapshot(last, 0, w, new Map())!
  assert.ok(silent.epoch > fresh.epoch)
  assert.ok(silent.notices.every(n => n.event.tick >= 1960))
})

test('somebody who leaves while dead is out of the next round, and back in the one after they return', () => {
  const game = new ArenaAuthority(speaking([]), match(2), { send() {}, update() {}, finish() {} })
  const w = game.world, runner = w.runners[0]
  const until = (end: number) => { while (w.tick < end) game.tick(w.tick + 1) }
  w.rules.respawn = () => 1e9
  w.rules.step = () => { if (w.tick % 300 === 0) w.restart(10) }
  until(310)
  w.kill(runner, null, 'fall')
  game.disconnect('p0')
  until(610)
  assert.ok(!runner.alive && w.runners[1].alive)
  game.reconnect('p0')
  until(890)
  assert.ok(!runner.alive)
  until(910)
  assert.ok(runner.alive)
  // Whoever leaves alive stays in danger until the round is over.
  game.disconnect('p0')
  until(1190)
  assert.ok(runner.alive && !w.played(0))
  until(1210)
  assert.ok(!runner.alive && w.runners[1].alive)
})
