import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LevelBuilder } from '../../src/map/build.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { Interest } from '../../src/net/interest.ts'
import { playback } from '../../src/net/playback.ts'
import { capture, packSnapshot, unpackSnapshot } from '../../src/net/snapshot.ts'
import { Contacts } from '../../src/net/contacts.ts'
import { stops } from '../../src/render/runner/near.ts'
import { idle } from '../../src/sim/runner.ts'
import { Button, Tool } from '../../src/sim/types.ts'
import { course, degrees, press, put, start } from '../sim/yard.ts'
import { match } from './match.ts'
import { play } from './links.ts'

test('a predicted peek needs a confirmed line of sight across the corner', () => {
  const b = new LevelBuilder()
  b.box([0, 0, -6], [5, 4, -5])
  const solids = [course.level.solids[0], ...b.finish(-20).solids]
  const w = start([-1, -1], { ...course, level: { ...course.level, solids } })
  const a = put(w, 0, 0, .01, 0), r = put(w, 1, .6, .01, -10, { vx: -8.1, grounded: true })
  w.step([null, press({ right: -1 })])
  const s = capture(w)
  s.rtt = 180
  new Interest(() => {}).filter(w, a, s, [])
  assert.equal(s.visible, 3)
  const p = playback(a, 19, new Map([[1, s]]), s, w.space)[1]
  for (let i = 0; i < 18; i++) w.step([null, press({ right: 1 })])
  assert.ok(!w.space.sees(0, 1.6, 0, r.x, 1, r.z))
  assert.equal(p.x, s.runners[1].x)
})

test('the close ring uses confirmed protection while the shot still follows the displayed position', () => {
  const w = start()
  w.tick = 599
  const me = put(w, 0, 0, .004, 0), rival = put(w, 1, 0, .004, -.2, { safeLeft: 60 })
  const sample = () => unpackSnapshot(packSnapshot({ ...capture(w), visible: 3 }, 0, w.rules.fields), 0, w, new Map())!
  w.step([press(), press()])
  const a = sample(), aim = { x: me.x, y: me.y + me.eye, z: me.z, yaw: 0, pitch: 0 }
  assert.equal(a.runners[1].safeLeft, 1)
  assert.equal(stops(me, aim, a.runners, w), null)
  rival.x = 1 / 32
  w.step([])
  rival.x = 1 / 16
  w.step([])
  const b = sample()
  w.step([null, press({ buttons: Button.fire })])
  w.step([])
  const latest = sample()
  assert.equal(latest.runners[1].safeLeft, 0)
  const history = new Map([[a.tick, a], [b.tick, b], [latest.tick, latest]])
  for (const view of [b.tick, a.tick + .5]) {
    const shown = playback(me, view, history, latest, w.space)
    assert.equal(shown[1].x, (view - a.tick) / 32)
    assert.equal(stops(me, aim, shown, w)?.slot, 1)
  }
  assert.equal(b.runners[1].safeLeft, 1)
  w.step([press({ buttons: Button.fire, view: a.tick + .5 })])
  assert.ok(w.events.some(e => e.type === 'shot' && e.slot === 0 && e.victim === 1))
})

test('a hidden runner, a body or a new life cannot lift protection from the earlier picture', () => {
  const w = start()
  w.tick = 600
  const me = put(w, 0, 0, 0, 0), rival = put(w, 1, 0, 0, -.2, { safeLeft: 1 })
  const first = { ...capture(w), visible: 3 }
  w.tick += 2
  const shown = (visible: number) => {
    const latest = { ...capture(w), visible }
    const history = new Map([[first.tick, first], [latest.tick, latest]])
    return playback(me, first.tick + 1.5, history, latest, w.space)[1]
  }
  rival.safeLeft = 0
  assert.equal(shown(1).safeLeft, 1)
  rival.alive = false
  assert.equal(shown(3).safeLeft, 1)
  // Both received poses are alive and close enough to interpolate despite a missed death.
  rival.alive = true
  w.tally[1].deaths++
  assert.equal(shown(3).safeLeft, 1)
})

test('a Ram against the direction of travel corrects to the displayed time on confirmation', () => {
  for (const [rtt, every] of [[180, 6], [250, 2]]) {
    let last = 0, peak = 0, error = 0, landingError = 0
    const truth: { x: number; grounded: boolean }[] = []
    const frames: { at: number; x: number; grounded: boolean }[] = []
    play({ map: course, steps: 850, paths: [{ rtt, every }, { rtt: 50 }],
      input: i => ({ take: ms => ({ ...idle(1), right: i && ms > 4500 ? (ms < 5400 ? 1 : -1) : 0 }) }),
      afterTick(w) {
        if (w.tick === 480) { put(w, 0, 0, 0, 0); put(w, 1, 0, 0, -10) }
        if (w.tick === 720) w.shove({ ...w.runners[0], x: w.runners[1].x - 2, z: -10 }, press(), 1, 0, 0)
        const { x, grounded } = w.runners[1]
        truth[w.tick] = { x, grounded }
      },
      picture(i, f, tick) {
        if (i || tick < 680 || tick > 810) return
        const p = f.runners[1]
        if (last) peak = Math.max(peak, Math.abs(p.x - last))
        last = p.x
        // The snapshot at 720 was sent before afterTick applied the shove.
        if (f.net.serverTick > 720) frames.push({ at: f.view, x: p.x, grounded: p.grounded })
      },
    })
    for (const { at, x, grounded } of frames) {
      const n = Math.floor(at), a = truth[n], b = truth[n + 1]
      const dx = Math.abs(x - a.x - (at - n) * (b.x - a.x))
      // Until the landing arrives the observer cannot see ground acceleration.
      if (!grounded && a.grounded) landingError = Math.max(landingError, dx)
      else error = Math.max(error, dx)
    }
    // Bound the error to about one torso radius, or a diameter across the landing.
    assert.ok(frames.length && error < .295, String(error))
    assert.ok(landingError < .57, String(landingError))
    assert.ok(peak > .01 && peak < 1.3, String(peak))
  }
})

test('an unseen launch changes neither combat counters nor the next visible projectile ID', () => {
  function run(fire: boolean) {
    const packets: Uint8Array[] = []
    const g = new ArenaAuthority(course, match(2), {
      send(data, id) { if (id === 'p0') packets.push(data) }, update() {}, finish() {},
    })
    const w = g.world
    w.liveFrom = 0
    g.tick(1)
    const a = put(w, 0, -50, 0, 0), b = put(w, 1, 40, 0, 0)
    if (fire) w.launch(b, idle(1), 'rivet', 0, 40, 1, 0, 0, 0, -20)
    w.launch(a, idle(1), 'rivet', 0, -50, 1, 0, 0, 0, -20)
    g.tick(2)
    const s = unpackSnapshot(packets[0], 0, w, new Map())!
    assert.equal(s.visible, 1)
    assert.equal(s.projectiles.length, 1)
    assert.equal(s.tally[1].shots, 0)
    assert.equal(s.tally[0].shots, 1)
    g.tick(3); g.tick(4)
    const next = unpackSnapshot(packets[1], 0, w, new Map())!
    assert.equal(next.projectiles[0].id, s.projectiles[0].id)
    assert.equal(next.tally[1].shots, 0)
    g.dispose()
    return packets
  }
  assert.deepEqual(run(true), run(false))
})

test('deltas retain only announced kills and deaths through cover, then restore exact totals', () => {
  const w = start()
  w.tick = 600
  const totals = w.tally[1]
  Object.assign(totals, { damage: 12, shots: 4, hits: 1 })
  const first = { ...capture(w), visible: 3 }
  const history = new Map([[w.tick, first]])
  w.tick += 2
  Object.assign(totals, { damage: 35, shots: 8, hits: 3, kills: 1, deaths: 2, best: 1, streak: 1 })
  const hidden = { ...capture(w), visible: 1 }
  const got = unpackSnapshot(packSnapshot(hidden, 0, w.rules.fields, first), 0, w, history)!
  assert.deepEqual(got.tally[1], { ...first.tally[1], kills: 1, deaths: 2 })
  history.set(w.tick, got)
  w.tick += 2
  const open = { ...capture(w), visible: 3 }
  assert.deepEqual(unpackSnapshot(packSnapshot(open, 0, w.rules.fields, hidden), 0, w, history)!.tally[1], totals)
})

test('a fresh projectile only waits for an overlapping rival ahead of the muzzle', () => {
  for (const [kind, speed] of [['slug', 38], ['puck', 34]] as const) {
    for (const offset of [27, 0, -27]) {
      const w = start()
      const a = put(w, 0, 0, 0, 0)
      put(w, 1, 0, 0, offset / 1024)
      const seen = capture(w)
      seen.visible = 3
      // The picture still shows the overlap. The host sees a clear first step.
      put(w, 1, 0, 0, -6)
      const y = a.y + a.eye
      w.launch(a, idle(7), kind, 0, 0, y, 0, 0, 0, -speed)
      w.step([])
      const p = w.projectiles[0]
      assert.equal(p.age, 1)
      const contacts = new Contacts()
      const path = { ...p, id: -10 }
      const shots = [path]
      const original = { ...path }
      contacts.step(p, path.id, 0, y, 0)
      contacts.draw(seen, a, shots, seen.runners, w.space)
      const label = kind + ' at ' + offset
      assert.equal(shots[0].vz, offset < 0 ? 0 : original.vz, label)
      assert.equal(shots[0].z, offset < 0 ? 0 : original.z, label)
      assert.deepEqual(path, original, label)
      const reply = capture(w)
      reply.ack = p.seq
      reply.visible = 3
      shots[0] = { ...path }
      contacts.draw(reply, a, shots, reply.runners, w.space)
      assert.deepEqual(shots, [original], label)
    }
  }
})

test('a denied contact releases the same slug without changing the predicted trajectory', () => {
  const w = start()
  const a = put(w, 0, 0, 0, 0)
  put(w, 1, 0, 0, -6)
  w.launch(a, idle(7), 'slug', 0, 0, 1.1, 0, 0, 0, -38)
  w.step([])
  const contacts = new Contacts()
  const s = capture(w)
  const slug = { ...s.projectiles[0], id: -10, age: 24, z: -7.6 }
  const shots = [slug]
  contacts.draw(s, a, shots, w.runners, w.space)
  assert.ok(shots[0].z > -6 && !shots[0].vz)
  assert.equal(slug.z, -7.6)
  s.ack = slug.seq
  s.projectiles[0].age = 21
  shots[0] = { ...slug, age: 25, z: -7.9 }
  contacts.draw(s, a, shots, w.runners, w.space)
  assert.deepEqual(shots[0], { ...slug, age: 25, z: -7.9 })
})

test('an own slug and puck wait at the visible body until confirmation without predicting damage', () => {
  for (const tool of [Tool.piledriver, Tool.breaker]) {
    let fired = false, min = 0, held = 0, confirmed = 0
    play({ map: course, steps: 800, paths: [{ rtt: 180 }, { rtt: 180 }],
      input: i => ({ take(ms) {
        if (i || fired || ms <= 5000) return idle(1)
        fired = true
        return { ...idle(1), buttons: tool === Tool.breaker ? Button.alt : Button.fire }
      } }),
      afterTick(w) {
        if (w.tick === 480) {
          put(w, 0, 0, 0, 0, { tool, toolNext: tool, owned: 31, ammo: [30, 30, 30, 30, 30] })
          put(w, 1, 0, 0, -6)
        }
      },
      picture(i, f) {
        if (i) return
        const p = f.projectiles[0]
        if (p) {
          min = Math.min(min, p.z)
          if (p.z < -5.3 && !p.vz) held++
        }
        for (const e of f.events) if (e.type === 'hit' && e.slot === 1) {
          assert.ok(e.tick <= f.net.serverTick)
          confirmed++
        }
      },
    })
    assert.ok(min < -5.3 && min > -6 && held >= 3, String(min))
    assert.equal(confirmed, 1)
  }
})

test('a slug stays on the body even if it would die on the wall before the next picture', () => {
  const missing: number[][] = []
  for (const every of [2, 4, 6]) for (let d = 1; d <= 8; d++) {
    const b = new LevelBuilder()
    b.box([-4, 0, -d - 1], [4, 4, -d - .45])
    const map = { ...course, level: { ...course.level, solids: [course.level.solids[0], ...b.finish(-20).solids] } }
    let fired = false, impact = false, vanished = false, hits = 0
    play({ map, steps: 700, paths: [{ rtt: 180, every }, { rtt: 180 }],
      input: i => ({ take(ms) {
        if (i || fired || ms <= 5000) return idle(1)
        fired = true
        return { ...idle(1), buttons: Button.fire }
      } }),
      afterTick(w) {
        if (w.tick !== 480) return
        put(w, 0, 0, 0, 0, { tool: Tool.piledriver, toolNext: Tool.piledriver, owned: 31, ammo: [30, 30, 30, 30, 30] })
        put(w, 1, 0, 0, -d)
      },
      picture(i, f) {
        if (i || !fired) return
        hits += f.events.filter(e => e.type === 'hit' && e.slot === 1).length
        if (hits) return
        const p = f.projectiles[0]
        if (!p) vanished = true
        else if (!p.vz) {
          assert.ok(p.z > -d && p.z < .4 - d)
          impact = true
        }
      },
    })
    assert.equal(hits, 1)
    if (!impact || vanished) missing.push([every, d])
  }
  assert.deepEqual(missing, [])
})

test('spawn and instant restart discard every pose of the previous life', () => {
  for (const mode of ['restart', 'direct', 'automatic']) {
    const w = start()
    const a = put(w, 0, 0, 0, 0), b = put(w, 1, 0, 0, -10)
    w.step([])
    if (mode === 'restart') w.restart(0)
    else {
      b.shield = 0
      w.hurt(b, 500, a, 'arc', 0, 0, 0)
      if (mode === 'direct') w.spawn(b)
      else { b.respawnLeft = 0; w.step([]) }
    }
    assert.ok(b.alive && b.z !== -10)
    assert.equal(w.at(1, 1).z, b.z)
    w.step([press({ buttons: Button.fire, view: 1 }), press({ buttons: Button.fire, yaw: degrees(180) })])
    const shot = w.events.find(e => e.type === 'shot' && e.slot === 0)
    assert.ok(shot?.type === 'shot' && shot.victim === -1)
  }
})
