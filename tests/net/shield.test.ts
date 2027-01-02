import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Interest } from '../../src/net/interest.ts'
import { playback } from '../../src/net/playback.ts'
import { capture, packSnapshot, unpackSnapshot } from '../../src/net/snapshot.ts'
import type { MapSim } from '../../src/map/contract.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { toolNames, type Cause } from '../../src/sim/types.ts'
import { createRandom } from '../../src/sim/random.ts'
import { idle } from '../../src/sim/runner.ts'
import { strain, tools, TICK, vitals } from '../../src/sim/tuning.ts'
import { course, plainRules, put, start } from '../sim/yard.ts'
import { play } from './links.ts'

/** A break of the shield of slot 0 in the step `broke` and a hit on the body in each of `more`, done inside the step as every hit is. `back` is the step in which the host gives the shield back. */
function returning(path: Parameters<typeof play>[0]['paths'][number], broke: number, more: number[], see: (shield: number, serverTick: number) => void) {
  let back = 0
  const fight: MapSim = { ...course, rules: options => ({ ...plainRules(options), step(w) {
    const [me, by] = w.runners
    // The host gives shields back before this, so what returns in this step has done so already.
    if (w.tick > broke && !back && w.events.some(e => e.type === 'shield-return' && e.slot === 0)) back = w.tick
    if (w.tick === broke) w.hurt(me, vitals.shield, by, 'riveter', 0, 0, 0)
    if (more.includes(w.tick)) w.hurt(me, 5, by, 'riveter', 0, 0, 0)
  } }) }
  play({ map: fight, steps: broke + 2 * vitals.off + 240, paths: [path, { rtt: 0 }], input: () => ({ take: () => idle(1) }), picture(slot, f) { if (!slot) see(f.self.shield, f.net.serverTick) } })
  return back
}

test('the own shield returns when the host says so and never before, also when a hit is still on its way', () => {
  // A break, then a hit on the body right before the shield would come back.
  for (const before of [1, 2, 3, 6, 11]) for (const from of [0, 1, 2, 3, 4, 5]) {
    const broke = 700 + from, last = broke + vitals.off - before
    const shown: [number, number][] = [], back = returning({ rtt: 90, loss: .03, every: 6 }, broke, [last], (shield, tick) => { if (tick >= broke && shield) shown.push([tick, shield]) })
    assert.equal(back, last + vitals.off, 'the host')
    const name = `broken at ${broke}, hit ${before} steps before the return, which is at ${back}: `
    assert.ok(shown[0]![0] >= back, name + `it shows ${shown[0]![1]} at ${shown[0]![0]}`)
    assert.ok(shown[0]![0] < back + 20, name + 'not before ' + shown[0]![0])
  }
})

test('the word of the return brings what has come back since, and no more than the line is long', () => {
  const jump = (path: Parameters<typeof returning>[0], broke = 700) => {
    let first = 0, late = 0
    const back = returning(path, broke, [], (shield, tick) => { if (tick >= broke && shield && !first) { first = shield; late = tick } })
    assert.ok(late >= back)
    return first
  }
  // In points of a shield, of which it gets one in two steps.
  for (const [rtt, most] of [[0, 4], [90, 12], [180, 18]] as const) {
    const all = [0, 1, 2, 3, 4, 5].map(from => jump({ rtt }, 700 + from))
    assert.ok(Math.min(...all) > 0 && Math.max(...all) <= most, `${rtt} ms: ${all}`)
  }
  // Nothing arrives for a second, and the shield returns at its beginning.
  const silent = jump({ rtt: 90, held: step => step >= 690 + vitals.off && step < 690 + vitals.off + TICK ? Infinity : 0 })
  assert.ok(silent > 40 && silent <= 66, `after a second of silence: ${silent}`)
})

type Hit = Extract<GameEvent, { type: 'hit' }>
/** What a rival may look like while the host has it so. */
const looks = (shield: number) => strain.shield(strain.of(shield))

test('a level is off only without any shield and whole only without a scratch', () => {
  const at = [0, 1 / 1024, 20, 20 + 1 / 1024, 105, vitals.shield - 1 / 1024, vitals.shield, vitals.shield + vitals.plate]
  assert.deepEqual(at.map(strain.of), [0, 1, 1, 2, 6, 6, 7, 7])
  for (let level = 0; level < 8; level++) assert.equal(strain.of(strain.shield(level)), level)
})

test('a visible rival shows the level of their shield and never the number, and a hidden one nothing at all', () => {
  const w = start([-1, -1])
  const rival = put(w, 1, 0, 0, -30)
  put(w, 0, 0, 0, 0)
  w.step([]); w.step([])
  const packet = (shield: number, visible: number) => { rival.shield = shield; return packSnapshot({ ...capture(w), visible }, 0, w.rules.fields) }
  for (const shield of [0, 1, 33, 90, 119, 120, 180]) {
    assert.equal(unpackSnapshot(packet(shield, 3), 0, w, new Map())!.runners[1].shield, looks(shield))
  }
  assert.deepEqual(packet(21, 3), packet(40, 3))
  assert.notDeepEqual(packet(20, 3), packet(21, 3))
  assert.deepEqual(packet(0, 1), packet(120, 1))
})

test('a hit tells how the shield of somebody in sight holds and what went on to the body, and of somebody behind a wall neither', () => {
  const w = start()
  const a = put(w, 0, 27, .004, 0), b = put(w, 1, 13, .004, 0)
  const told = (slot: number) => {
    const s = capture(w)
    new Interest(event => s.notices.push({ event, id: s.notices.length + 1, retry: 0 })).filter(w, w.runners[slot], s, w.events)
    return unpackSnapshot(packSnapshot(s, slot, w.rules.fields), slot, w, new Map())!.notices.flatMap(({ event: e }) =>
      e.type === 'hit' ? [[e.amount, e.shield, e.left, e.broke, e.through]] : [])
  }
  w.step([])
  for (const amount of [50, 50, 30, 10]) w.hurt(b, amount, a, 'riveter', 0, 0, 0)
  const all = [[50, true, 4, false, undefined], [50, true, 1, false, undefined], [30, false, undefined, true, 10], [10, false, undefined, false, undefined]]
  assert.deepEqual(told(0), all.map(([amount, shield, , broke]) => [amount, shield, undefined, broke, undefined]))
  assert.deepEqual(told(1), all, 'the one who was hit')
  a.x = 16
  assert.deepEqual(told(0), all)
})

test('whoever hits somebody out of sight hears, sees and scores the same with every shield that holds, and so does everybody else', () => {
  const causes: Cause[] = [...toolNames, 'charge', 'ram']
  for (const cause of causes) for (const seat of [0, 2]) {
    const all = [40.5, 50, 90, 110, vitals.shield, vitals.shield + vitals.plate].map(shield => {
      const w = start([-1, -1, -1]), a = put(w, 0, 27, .004, 0), b = put(w, 1, 13, .004, 0, { shield })
      put(w, 2, 27, .004, 2)
      w.step([])
      for (let i = 0; i < 3; i++) w.hurt(b, cause === 'arc' ? tools.arc.damage : 13, a, cause, 0, 0, 0, 2)
      assert.ok(b.shield > 0)
      const s = capture(w)
      new Interest(event => s.notices.push({ event, id: s.notices.length + 1, retry: 0 })).filter(w, w.runners[seat], s, w.events)
      assert.ok(!(s.visible & 2))
      assert.equal(s.notices.filter(({ event }) => event.type === 'hit').length, seat ? 0 : 3)
      return String(packSnapshot(s, seat, w.rules.fields))
    })
    assert.equal(new Set(all).size, 1, `${cause}, seat ${seat}`)
  }
})

test('the picture has the shield of now on the body of then, but not that of another life', () => {
  const w = start()
  w.tick = 600
  const me = put(w, 0, 0, 0, 0), rival = put(w, 1, 0, 0, -5)
  const first = { ...capture(w), visible: 3 }
  w.tick += 2
  const shown = (visible: number) => {
    const latest = { ...capture(w), visible }
    return playback(me, first.tick + 1.5, new Map([[first.tick, first], [latest.tick, latest]]), latest, w.space)[1].shield
  }
  rival.shield = 40
  assert.equal(shown(3), 40)
  assert.equal(shown(1), vitals.shield, 'hidden since')
  w.tally[1].deaths++
  assert.equal(shown(3), vitals.shield)
})

test('on a bad line every picture has the shields of its snapshot, and no hit comes twice or with another level', t => {
  const random = createRandom(5), host: Hit[] = [], levels: number[][] = []
  const fight: MapSim = { ...course, rules: options => ({ ...plainRules(options), step(w) {
    if (!placed) { put(w, 0, 0, .004, 0); put(w, 1, 6, .004, -8); put(w, 2, 27, .004, -8); placed = w.tick }
    const [a, b] = w.runners
    // Bursts of several steps with pauses in which a shield comes back.
    if (b.alive && (w.tick - placed) % 1300 < 420 && random() < .08) w.hurt(b, 3 + random() * 30, a, 'riveter', b.x, 1, b.z)
    for (const e of w.events) if (e.type === 'hit') host.push({ ...e })
    Object.assign(b, { health: vitals.health, x: 6, z: -8, vx: 0, vz: 0 })
  } }) }
  const got: Hit[] = [], seen = new Set<number>()
  let pictures = 0, placed = 0
  const { last } = play({
    map: fight, steps: 4800, paths: [{ rtt: 90, jitter: 30, loss: .15, duplicate: .3, stall: 'drop', every: 6 }, { rtt: 40 }, { rtt: 0 }],
    input: () => ({ take: () => idle(1) }),
    afterTick(w) { levels[w.tick] = w.runners.map(r => r.shield) },
    picture(slot, f) {
      if (!placed || f.net.serverTick < placed + 10) return
      if (slot === 2) {
        assert.ok(!f.runners.some(r => r.slot === 1))
        assert.ok(!f.events.some(e => e.slot === 1))
      }
      if (slot) return
      got.push(...f.events.filter(e => e.type === 'hit'))
      const rival = f.runners.find(r => r.slot === 1)
      if (!rival || !rival.alive) return
      pictures++
      assert.equal(rival.shield, looks(levels[f.net.serverTick][1]), 'step ' + f.net.serverTick)
      seen.add(strain.of(rival.shield!))
    },
  })
  const plain = (e: Hit) => [e.tick, e.amount, e.shield, e.left, e.broke, e.through]
  const sent = host.map(plain).map(String), kept = got.map(plain).map(String)
  t.diagnostic(JSON.stringify({ pictures, sent: sent.length, kept: kept.length, loss: last[0].net.loss }))
  assert.equal(seen.size, 8)
  assert.ok(pictures > 700 && kept.length > 60 && host.some(e => e.broke && e.through! > 0))
  assert.equal(new Set(kept).size, kept.length)
  assert.deepEqual(kept.filter(hit => !sent.includes(hit)), [])
  const lost = host.filter(e => !kept.includes(String(plain(e))))
  assert.ok(lost.every(e => e.tick > 690 && e.tick < 860), 'only the second of silence loses any: ' + lost.map(e => e.tick))
})
