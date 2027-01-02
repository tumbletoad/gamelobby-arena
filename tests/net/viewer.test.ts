// What somebody who only watches gets to see, and that nobody who plays could ever tell that they are there.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createBots } from '../../src/bots/index.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { simFor } from '../../src/map/modes.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { Broadcaster, every, most, pack, unpack } from '../../src/net/broadcast.ts'
import type { Frame } from '../../src/net/client.ts'
import { capture, type Snapshot } from '../../src/net/snapshot.ts'
import { createViewer, delay } from '../../src/net/viewer.ts'
import { idle } from '../../src/sim/runner.ts'
import { TICK, vitals } from '../../src/sim/tuning.ts'
import { Button, Tool, type GameEvent, type Runner } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { course, degrees, press, put, start } from '../sim/yard.ts'
import { match } from './match.ts'

const maps = await Promise.all(['sluice', 'heliostat', 'counterweight'].map(async id => ({
  id, sim: (await import(`../../maps/${id}/sim.ts`)).sim as MapSim,
  nav: JSON.parse(readFileSync(new URL(`../../maps/${id}/generated/nav.json`, import.meta.url), 'utf8')),
})))
const ms = 1000 / TICK
/** Eight bots, and `players` of them without anybody who moves them. `watched` says in each step whether somebody watches. */
function round({ id, sim, nav }: typeof maps[number], { mode, players = 0, watched = () => true }: { mode?: string; players?: number; watched?(tick: number): boolean } = {}) {
  const m = { ...match(players, id), gameSettings: { bots: 8, botSkill: 'hard' } }, map = simFor(sim, mode)
  const messages: { tick: number; bytes: Uint8Array }[] = [], sent: string[] = []
  let now = 0
  const game = new ArenaAuthority(map, m, {
    send(bytes, to) { sent.push(to + ':' + createHash('sha1').update(bytes).digest('base64')) }, update() {}, finish() {},
    get spectators() { return watched(now) },
    sendSpectators(bytes) { messages.push({ tick: now, bytes: bytes.slice() }) },
  }, (world, options) => createBots(world, { ...options, nav }))
  return { game, world: game.world, messages, sent, map, match: m, step() { game.tick(++now) } }
}
type Round = ReturnType<typeof round>
/** What a picture should tell of the world. The rest is of no use to anybody but the host, and damage goes over in whole numbers as for a player. */
const told = ({ runners, projectiles, state, points, teamPoints, tally, waits, liveFrom, overAt, outcome }: Snapshot) =>
  ({ runners: runners.map(({ setOff: _, ...r }) => r), state, points, teamPoints,
    // Where it hangs on a runner says nothing once it has come loose.
    projectiles: projectiles.map(({ seq: _, leaves: __, ...p }) => p.stuck < 0 ? { ...p, ox: 0, oy: 0, oz: 0 } : p),
    tally: tally.map(t => ({ ...t, damage: Math.round(t.damage) })), waits, liveFrom, overAt, outcome })
/** As numbers in text, where nought has no sign. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const truth = (w: World) => plain(told(capture(w)))
/** What nobody's own slot learns: the number of the command, and the shot that a pellet belongs to. */
const withheld = ['seq', 'shot']
/** How hard a rebound was goes over in sixteen steps, and the way that a disc flies on as the nearest of its angles. */
const coarse = (e: GameEvent) => (e.type !== 'bounce' && e.type !== 'impact') || e.speed === undefined ? e : { ...e, speed: Math.min(15, Math.round(Math.sqrt(12 * e.speed))),
  ...(e.vx !== undefined && { vx: Math.round(Math.atan2(e.vz!, e.vx) * 64 / Math.PI) & 127, vy: Math.round((Math.atan2(e.vy!, Math.hypot(e.vx, e.vz!)) / Math.PI + .5) * 63), vz: 0 }) }
const key = (e: GameEvent) => JSON.stringify(Object.entries(coarse(e)).filter(([name]) => !withheld.includes(name)).sort(([a], [b]) => a < b ? -1 : 1))

test('On every map, in each way to play, a message tells the whole world as it is', () => {
  const seen = { projectiles: 0, stuck: 0, hurt: 0, dead: 0 }, kinds = new Set<string>()
  for (const map of maps) for (const mode of [undefined, 'deathmatch', 'team-deathmatch']) {
    const r = round(map, { mode })
    const past: ReturnType<typeof truth>[] = [], happened: string[] = []
    for (let t = 1; t <= 16 * TICK; t++) {
      r.step()
      past[t] = truth(r.world)
      const names = r.world.rules.announcements
      for (const e of r.world.events) if (e.type !== 'map' || names?.includes(e.name)) happened.push(key(e))
      if (t % every) continue
      const { pictures, events } = unpack(r.messages.at(-1)!.bytes, r.world)!
      // Before that the first message has no more than there was.
      assert.deepEqual(pictures.map(s => s.tick), [10, 8, 6, 4, 2, 0].map(ago => t - ago).filter(tick => tick > 0))
      for (const s of pictures) assert.deepEqual(plain(told(s)), past[s.tick], `${map.id} ${mode} at ${s.tick} of ${t}`)
      assert.deepEqual(events.map(key), happened.slice(happened.length - events.length))
      assert.ok(events.every(e => e.tick > t - TICK / 2))
      for (const e of events) kinds.add(e.type)
      const { runners, projectiles } = pictures.at(-1)!
      seen.projectiles += projectiles.length; seen.stuck += projectiles.filter(p => p.stuck >= 0).length
      seen.hurt += runners.filter(o => o.health < vitals.health).length; seen.dead += runners.filter(o => !o.alive).length
    }
    assert.equal(r.messages.length, 16 * TICK / every)
  }
  assert.ok(Object.values(seen).every(n => n > 20) && kinds.size > 10, `Too little happened: ${JSON.stringify(seen)} ${[...kinds]}`)
})

test('A round with viewers who come and go is the same round, to the last number and for each player the same bytes', () => {
  for (const map of maps) {
    const coming = (t: number) => t > 300 && Math.floor(t / 97) % 3 > 0
    const [alone, seen] = [() => false, coming].map(watched => {
      const r = round(map, { players: 2, watched }), marks: string[] = []
      for (let t = 1; t <= 20 * TICK; t++) {
        r.step()
        const { runners, projectiles, items, tally, rules, events, liveFrom, overAt } = r.world
        marks.push(createHash('sha1').update(JSON.stringify([runners, projectiles, items, tally, rules.state, rules.points, rules.teamPoints, events, liveFrom, overAt])).digest('base64'))
      }
      return { marks, sent: r.sent, messages: r.messages.length, kills: r.world.tally.reduce((n, t) => n + t.kills, 0) }
    })
    assert.equal(alone.messages, 0, 'nothing is sent, and nothing kept, while nobody watches')
    assert.ok(seen.messages > 200 && seen.kills > 0, `${map.id}: ${seen.messages} messages, ${seen.kills} kills`)
    assert.deepEqual(seen.marks, alone.marks, map.id)
    assert.ok(alone.sent.length > 1000)
    assert.deepEqual(seen.sent, alone.sent, map.id)
  }
})

/** Plays the messages of a round to a viewer, in `rate` pictures a second. `late` gives the milliseconds on the way, or nothing for a lost one. */
function watch(r: Round, steps: number, late: (i: number) => number | undefined, rate = 60, looks: (ms: number) => boolean = () => true) {
  const viewer = createViewer({ map: r.map, match: r.match }), frames: (Frame & { now: number })[] = [], due: { at: number; bytes: Uint8Array }[] = []
  let shown = 0
  for (let t = 1; t <= steps; t++) {
    const before = r.messages.length
    r.step()
    if (r.messages.length > before) { const way = late(before); if (way !== undefined) due.push({ at: t * ms + way, bytes: r.messages.at(-1)!.bytes }) }
    for (; shown * 1000 / rate <= t * ms; shown++) {
      const now = shown * 1000 / rate
      for (const d of due.filter(d => d.at <= now)) { viewer.receive(d.bytes, d.at); due.splice(due.indexOf(d), 1) }
      const f = looks(now) ? viewer.frame(now, undefined as never) : null
      if (f) frames.push({ ...f, now, net: { ...f.net }, runners: f.runners.map(o => ({ ...o })) })
    }
  }
  return frames
}
const places = (f: Frame) => f.runners.map(({ x, y, z, yaw, eye }) => [x, y, z, yaw, eye])

test('One lost message leaves no trace, and after nine in a row no event is missing and none comes twice', () => {
  const [map] = maps, steps = 14 * TICK
  const whole = watch(round(map), steps, () => 20), gaps = watch(round(map), steps, i => i > 20 && i % 2 ? undefined : 20)
  assert.equal(whole.length, gaps.length)
  const calm = whole.findIndex(f => f.time > 2)
  whole.forEach((f, i) => { if (i <= calm) return
    assert.ok(Math.abs(f.view - gaps[i].view) < 1e-6, `at ${f.time}`)
    places(f).forEach((place, slot) => place.forEach((n, k) => assert.ok(Math.abs(n - places(gaps[i])[slot][k]) < 1e-3, `at ${f.time}`)))
  })
  const heard = (frames: Frame[]) => frames.flatMap(f => f.events.map(key)), all = heard(whole)
  assert.ok(all.length > 150 && new Set(all).size === all.length, `${all.length} events, ${new Set(all).size} of them different`)
  assert.deepEqual(heard(gaps), all)
  const holes = heard(watch(round(map), steps, i => i > 60 && i % 40 < 9 ? undefined : 20))
  // The very end may still be on its way.
  const end = Math.min(holes.length, all.length)
  assert.ok(end > all.length - 40)
  assert.deepEqual(holes.slice(0, end), all.slice(0, end))
})

test('On a rough line everybody still glides, about 150 ms behind', () => {
  let seed = 7
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (const map of maps) {
    const frames = watch(round(map), 20 * TICK, () => random() < 0.05 ? undefined : 15 + random() * 45, 60)
    let moves = 0
    frames.forEach((f, i) => {
      const last = frames[i - 1]
      if (!last || f.time < 1) return
      assert.ok(f.view > last.view, 'the picture never stands still')
      const behind = f.now / ms - f.view
      assert.ok(behind > delay - 2 && behind < delay + 14, `${behind} steps behind`)
      f.runners.forEach((o, slot) => {
        const was = last.runners[slot]
        if (!o.alive || !was.alive || f.tally[slot].deaths !== last.tally[slot].deaths || f.liveFrom !== last.liveFrom) return
        const way = Math.hypot(o.x - was.x, o.z - was.z), speed = Math.max(Math.hypot(o.vx, o.vz), Math.hypot(was.vx, was.vz))
        if (speed > 5) moves++
        // A shove begins between two pictures.
        assert.ok(way <= speed * (f.view - last.view) / TICK + 0.35, `${way} m in one picture at ${speed} m/s`)
      })
    })
    assert.ok(moves > 2000, map.id)
  }
})

test('On the map for practice a viewer reads no contest either, however many take part', async () => {
  const { sim } = await import('../../maps/range/sim.ts'), nav = JSON.parse(readFileSync(new URL('../../maps/range/generated/nav.json', import.meta.url), 'utf8'))
  for (const players of [1, 4]) {
    const r = round({ id: 'range', sim, nav }, { players }), viewer = createViewer({ map: r.map, match: r.match })
    for (let t = 1; t <= 60; t++) { r.step(); while (r.messages.length) viewer.receive(r.messages.shift()!.bytes, t * ms) }
    assert.equal(viewer.practice, true)
    assert.equal(viewer.frame(60 * ms, undefined as never)!.practice, true)
  }
})

test('Whoever comes in the middle sees the round at once, and hears nothing of what was before', () => {
  for (const map of maps) for (const from of [7.3, 31]) {
    // Somebody else has been watching for long, so the messages tell of more than this one may hear.
    const r = round(map), frames = watch(r, (from + 3) * TICK, i => i * every > from * TICK ? 20 : undefined), [first] = frames
    assert.ok(first.tick > from * TICK && first.tick < from * TICK + 30)
    assert.deepEqual(frames.flatMap(f => f.events).filter(e => e.tick < first.view - 1), [])
    assert.equal(first.phase, first.tick > first.liveFrom ? 'live' : 'countdown')
    assert.equal(first.runners.length, 8)
    assert.ok(frames.at(-1)!.now / ms - frames.at(-1)!.view < delay + 8, 'and has caught up')
  }
})

test('A minute out of sight ends in the present, without a burst of old sounds and without old bodies', () => {
  const r = round(maps[1]), frames = watch(r, 75 * TICK, () => 20, 60, now => now < 5000 || now > 65000)
  const back = frames.findIndex(f => f.now > 65000), f = frames[back]
  assert.ok(Math.abs(f.now / ms - f.view - delay) < 10, `${f.now / ms - f.view} steps behind`)
  assert.deepEqual(f.events, [], 'what it skipped is gone')
  const after = frames.slice(back + 1).flatMap(f => f.events)
  assert.ok(after.length > 50 && after.every(e => e.tick > f.tick - 2) && new Set(after.map(key)).size === after.length)
})

test('Whatever happens comes with the first picture that holds what it did, and not a picture later', () => {
  for (const map of maps) for (const mode of [undefined, 'deathmatch', 'team-deathmatch']) {
    const r = round(map, { mode }), told: string[] = [], states: string[] = []
    let odd = 0
    r.game.tick = (tick => (t: number) => {
      tick.call(r.game, t); states[t] = JSON.stringify(plain(r.world.rules.state))
      for (const e of r.world.events) if (e.type !== 'map' || r.world.rules.announcements?.includes(e.name)) told.push(key(e))
    })(r.game.tick)
    const frames = watch(r, 26 * TICK, () => 20), heard: string[] = []
    frames.forEach((f, i) => {
      for (const e of f.events) {
        heard.push(key(e))
        odd += e.tick % 2
        assert.ok(e.tick <= f.net.serverTick && (!i || e.tick > frames[i - 1].net.serverTick), `${map.id} ${mode}: ${e.type} of ${e.tick} in the picture of ${f.net.serverTick}`)
      }
      assert.equal(JSON.stringify(plain(f.state)), states[f.net.serverTick])
    })
    assert.ok(odd > 20 && heard.length > 100)
    assert.deepEqual(heard, told.slice(told.indexOf(heard[0])).slice(0, heard.length))
  }
})

test('What a runner has and does changes with its word, and only the body glides ahead of it', () => {
  const kept = ({ alive, health, shield, shieldWait, safeLeft, tool, toolNext, ammo, owned, charges, held, tether, tetherX, tetherY, tetherZ }: Runner): Record<string, unknown> =>
    plain({ alive, health, shield, shieldWait, safeLeft, tool, toolNext, ammo, owned, charges, held, tether, anchor: tether && [tetherX, tetherY, tetherZ] })
  // On a clean line, and with two messages lost again and again. Then the next picture is eight steps away.
  for (const rate of [60, 120]) for (const lost of [false, true]) {
    const r = round(maps[0]!, { mode: 'deathmatch' }), states: ReturnType<typeof kept>[][] = [], seen = new Set<string>()
    r.world.rules.step = (step => (w: World) => {
      step.call(r.world.rules, w)
      // No bot pulls with the Arc. Each pull holds somewhere else.
      const puller = w.runners[7]!, pull = Math.floor(w.tick / 90)
      Object.assign(puller, { tether: puller.alive && w.tick % 90 < 45, tetherX: 3 + pull, tetherY: 4.5, tetherZ: -5 - pull })
    })(r.world.rules.step)
    r.game.tick = (tick => (t: number) => { tick.call(r.game, t); states[t] = capture(r.world).runners.map(kept) })(r.game.tick)
    const frames = watch(r, 20 * TICK, i => lost && i % 7 > 4 ? undefined : 20, rate)
    frames.forEach((f, i) => {
      f.runners.forEach((o, slot) => {
        const now = kept(o as Runner), before = i ? kept(frames[i - 1]!.runners[slot] as Runner) : undefined
        assert.deepEqual(now, states[f.net.serverTick]![slot], `runner ${slot} at ${f.view}, ${rate} pictures${lost ? ', two messages lost' : ''}`)
        if (before) for (const name in now) if (JSON.stringify(now[name]) !== JSON.stringify(before[name])) seen.add(name)
      })
    })
    for (const name of ['health', 'shield', 'safeLeft', 'tool', 'ammo', 'tether', 'anchor']) assert.ok(seen.has(name), name)
  }
})

test('The cable of a second pull hangs where it holds from its first picture, also with a message lost', () => {
  // The pulls begin at every place in a message, and each message is lost once.
  for (let shift = 0; shift < every; shift++) for (const lost of [-1, 0, 1, 2, 3, 4, 5]) {
    const w = start(), broadcaster = new Broadcaster(), viewer = createViewer({ map: course, match: match(2) }), states: unknown[] = [], anchors = new Set<string>()
    const first = 48 + shift, second = first + 9
    const holds = ({ tether, tetherX, tetherY, tetherZ }: Runner) => tether ? [tetherX, tetherY, tetherZ] : null
    for (let t = 1; t <= 110; t++) {
      if (t === first) put(w, 0, 15, 0, 0, { tool: Tool.arc, toolNext: Tool.arc, owned: 31, ammo: [0, 0, 60, 0, 0] })
      const on = t >= first && t < first + 6 || t >= second
      w.step([press({ buttons: on ? Button.alt : 0, yaw: degrees(t < second ? -90 : -60) }), press()])
      states[w.tick] = holds(w.runners[0]!)
      const bytes = broadcaster.step(w)
      if (bytes && Math.floor((t - 48) / every) !== lost) viewer.receive(bytes, t * ms)
      const f = viewer.frame(t * ms, undefined as never)
      if (!f) continue
      const now = holds(f.runners[0] as Runner)
      assert.deepEqual(now, states[f.net.serverTick], `step ${f.net.serverTick}, pulls from ${first}, message ${lost} lost`)
      if (now) anchors.add(String(now))
    }
    assert.equal(anchors.size, 2)
  }
})

test('While the host is silent the picture stands on its last word and says so, and then goes on', () => {
  const r = round(maps[0]), frames = watch(r, 14 * TICK, i => i >= 100 && i < 140 ? undefined : 20)
  const still = frames.filter(f => f.now > 5600 && f.now < 7000)
  assert.ok(still.length > 60)
  for (const f of still) assert.deepEqual([Math.round(f.view), f.net.silentMs > 500], [100 * every, true], `at ${f.now}`)
  const after = frames.filter(f => f.now > 7100)
  assert.ok(after.every(f => f.net.silentMs < 100) && Math.abs(after[30].now / ms - after[30].view - delay) < 8)
})

test('A new round, a new life and a far jump are cuts, and nobody flies across the map', () => {
  const r = round(maps[2]), viewer = createViewer({ map: r.map, match: r.match }), { world } = r, spots: number[][][] = []
  let cuts = 0, last: Frame | null = null
  for (let t = 1; t <= 12 * TICK; t++) {
    if (t === 801) world.restart(120)
    const count = r.messages.length
    r.step()
    // Not on a step that has a picture, as most things.
    if (t === 601) Object.assign(world.runners[0], { x: world.runners[0].x + 9 })
    spots[t] = world.runners.map(o => [o.x, o.y, o.z])
    if (r.messages.length > count) viewer.receive(r.messages.at(-1)!.bytes, t * ms)
    const f = viewer.frame(t * ms, undefined as never)
    if (!f) continue
    for (const o of f.runners) {
      const near = Math.min(...[-3, -2, -1, 0, 1, 2, 3].map(d => spots[Math.round(f.view) + d]?.[o.slot]).filter(Boolean).map(([x, y, z]) => Math.hypot(o.x - x, o.y - y, o.z - z)))
      // A stair is one step of up to 0.4 m.
      assert.ok(near < 0.25, `${near} m from where anybody was, at ${f.view}`)
      const was = last?.runners[o.slot]
      if (was && Math.hypot(o.x - was.x, o.z - was.z) > 3) cuts++
    }
    last = f
  }
  assert.ok(cuts >= 6, `${cuts} cuts`)
})

test('The end comes with its step, and the result stays', () => {
  const r = round(maps[1], { mode: 'deathmatch' })
  const viewer = createViewer({ map: r.map, match: r.match })
  let over: Frame | undefined, before = 0
  for (let t = 1; t <= 20 * TICK; t++) {
    if (t === 1000) r.world.rules.points[3] = 99
    const count = r.messages.length
    r.step()
    if (r.messages.length > count) viewer.receive(r.messages.at(-1)!.bytes, t * ms)
    const f = viewer.frame(t * ms, undefined as never)
    if (f?.phase === 'over') { over ??= f; assert.equal(f.outcome?.winner, 3) }
    else if (f) { before = f.view; assert.equal(f.outcome, null) }
  }
  assert.ok(over && over.overAt === 1000 && over.view >= 1000 && before < 1002)
  assert.ok(r.world.finished && r.messages.at(-1)!.tick > over.overAt + TICK, 'the picture goes on behind the result')
})

test('A player who leaves, as the host may, stays in the picture until they are gone, and the stream goes on', () => {
  const r = round(maps[0], { players: 2 }), viewer = createViewer({ map: r.map, match: r.match })
  let frame: Frame | null = null
  for (let t = 1; t <= 12 * TICK; t++) {
    if (t === 700) r.game.disconnect('p0')
    const count = r.messages.length
    r.step()
    if (r.messages.length > count) viewer.receive(r.messages.at(-1)!.bytes, t * ms)
    frame = viewer.frame(t * ms, undefined as never) ?? frame
  }
  assert.equal(r.messages.length, 12 * TICK / every)
  assert.ok(frame && frame.runners.length === 8 && frame.view > 12 * TICK - delay - 3)
})

test('The fullest world stays within what the lobby passes on, and only the oldest events give way', () => {
  const w = start(Array(8).fill(-1)), out = new Broadcaster()
  for (let i = 0; i < 8; i++) put(w, i, 0, i * 3, 0)
  let bytes: Uint8Array | undefined
  for (let t = 1; t <= 120; t++) {
    // As many shards, slugs and charges as eight runners could have on their way, each on its own course, and far more news than they can make.
    if (t % 12 === 0) for (const r of w.runners) for (let i = 0; i < 9; i++) w.launch(r, idle(t), 'fragment', i, r.x, 9 + i / 7, r.z, 30 + i * 3.3, 9 - i, i * 7.7)
    w.step([])
    for (let i = 0; i < 40; i++) w.emit(w.runners[i % 8], { type: 'shot', tool: 0, x: 20.5, y: 3.3, z: -19.7, tx: -33.3, ty: 7.7, tz: 31.9, surface: 'iron', victim: 3, nx: 0.6, ny: 0.5, nz: -0.6 })
    bytes = out.step(w) ?? bytes
  }
  assert.ok(w.projectiles.length > 200)
  assert.ok(bytes!.length <= most && bytes!.length > most - 200, String(bytes!.length))
  const { pictures, events } = unpack(bytes!, w)!
  assert.deepEqual(plain(told(pictures.at(-1)!)), truth(w))
  assert.equal(events.at(-1)!.tick, 120)
  assert.ok(events.every((e, i) => !i || e.tick >= events[i - 1].tick))
})

test('What no bot does goes over as well: the tether, a sight, a charge over the full shield', () => {
  const w = start([-1, -1]), a = capture(w), b = { ...a, tick: a.tick + 2, runners: a.runners.map(r => ({ ...r })) }
  put(w, 0, 1, 0, 1)
  Object.assign(b.runners[0], capture(w).runners[0], { tether: true, tetherX: 12.25, tetherY: 7.5, tetherZ: -40.125, held: 255 & w.runners[0].held | 2, shield: vitals.shield * 1.5 })
  const back = unpack(pack([a, b], [], w.rules), w)!
  assert.deepEqual(plain(told(back.pictures[0])), plain(told(a)))
  assert.deepEqual(plain(told(back.pictures[1])), plain(told(b)))
})

test('More than a message can hold stops no round. The viewers wait for the next that fits', () => {
  const r = round(maps[0]), { world } = r
  for (let t = 1; t <= 300; t++) {
    if (t === 100) for (let i = 0; i < 2500; i++) world.launch(world.runners[i % 8], idle(t), 'fragment', i, 0, 9, 0, i % 60 - 30, 9, i % 50 - 25)
    r.step()
  }
  const ticks = r.messages.map(m => m.tick)
  assert.ok(ticks.includes(96) && !ticks.includes(102), 'it was too much')
  assert.ok(ticks.at(-1)! > 280 && world.tick === 300)
})

test('A line to the viewers that fails stops no round and keeps no score back', () => {
  const [{ id, sim }] = maps, reports: number[] = []
  let tried = 0, bytes = 0
  const game: ArenaAuthority = new ArenaAuthority(sim, match(2, id), {
    send() { bytes++ }, update() { reports.push(game.world.tick) }, finish() {}, spectators: true, sendSpectators() { tried++; throw new Error('closed') },
  })
  for (let t = 1; t <= 240; t++) game.tick(t)
  assert.deepEqual([tried, bytes, reports], [240 / every, 240, [60, 120, 180, 240]])
})

test('A message that comes twice or too late changes nothing', () => {
  const r = round(maps[0]), one = createViewer({ map: r.map, match: r.match }), two = createViewer({ map: r.map, match: r.match })
  for (let t = 1; t <= 8 * TICK; t++) {
    const count = r.messages.length
    r.step()
    const fresh = r.messages.length > count
    if (fresh) for (const viewer of [one, two]) viewer.receive(r.messages.at(-1)!.bytes, t * ms)
    else if (t % every === 4 && count > 2) { two.receive(r.messages[count - 1].bytes, t * ms); two.receive(r.messages[count - 2].bytes, t * ms) }
    const a = one.frame(t * ms, undefined as never), b = two.frame(t * ms, undefined as never)
    if (!a || !b) continue
    assert.deepEqual([b.view, b.net.silentMs, b.events], [a.view, a.net.silentMs, a.events], `at ${t}`)
    assert.deepEqual(places(b), places(a))
  }
})

test('Nothing but a whole message of this kind counts', () => {
  const w = start([-1, -1]), bytes = pack([capture(w)], [], w.rules)
  assert.ok(unpack(bytes, w))
  for (let n = 0; n < bytes.length; n++) assert.equal(unpack(bytes.subarray(0, n), w), null)
  assert.equal(unpack(new Uint8Array([...bytes, 0]), w), null)
  for (const version of [0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xbc, 0xbe, 0xbf, 0xc0, 0xc1, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xd0, 0xd2]) assert.equal(unpack(new Uint8Array([version, ...bytes.subarray(1)]), w), null)
  const viewer = createViewer({ map: course, match: match(2) })
  viewer.receive(new Uint8Array(40), 0)
  assert.equal(viewer.frame(1, undefined as never), null)
})
