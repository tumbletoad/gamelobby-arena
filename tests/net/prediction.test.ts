import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sim as heliostat } from '../../maps/heliostat/sim.ts'
import { simFor } from '../../src/map/modes.ts'
import { createClient } from '../../src/net/client.ts'
import { unpackInput } from '../../src/net/commands.ts'
import { Prediction } from '../../src/net/predict.ts'
import { capture, packSnapshot } from '../../src/net/snapshot.ts'
import { idle } from '../../src/sim/runner.ts'
import { Button } from '../../src/sim/types.ts'
import { body, ram, TICK } from '../../src/sim/tuning.ts'
import { Blocks, SolidSet, createTrace } from '../../src/sim/solids.ts'
import { ANGLE_STEPS, snap, wrapYaw } from '../../src/sim/math.ts'
import { createRandom } from '../../src/sim/random.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { course, pitchDegrees, plainRules, press, put, start } from '../sim/yard.ts'
import { match } from './match.ts'
import { play } from './links.ts'

test('without another snapshot a fractional picture costs at most one speculative step', t => {
  const w = start([-1])
  put(w, 0, 0, 0, 0)
  w.tick = 600
  const c = createClient({ map: course, match: match(1), selfId: 'p0', send() {} })
  c.receive(packSnapshot({ ...capture(w), epoch: 1, visible: 1 }, 0, w.rules.fields), 0)
  const input = { take: () => ({ ...idle(1), right: 1, buttons: Button.charge }) }
  const time = 6.5 * 1000 / TICK
  const f = c.frame(time, input)!
  const spy = t.mock.method(Prediction.prototype, 'run')
  const repeat = c.frame(time, input)!
  assert.deepEqual(repeat.self, f.self)
  assert.deepEqual(repeat.projectiles, f.projectiles)
  assert.deepEqual(repeat.items, f.items)
  assert.deepEqual(repeat.events, [])
  assert.ok(spy.mock.callCount() <= 1)
  const next = c.frame(7 * 1000 / TICK, input)!
  for (let i = 0; i < 7; i++) w.step([input.take()])
  assert.deepEqual(next.self, { ...w.runners[0], surface: 'concrete' })
  assert.equal(next.projectiles[0].age, w.projectiles[0].age)
  c.dispose()
})

test('sweeps retain the traversal storage and repeat the same trace', () => {
  const set = new SolidSet(course.level.solids)
  const sweep = () => {
    const hit = createTrace()
    set.sweep(hit, 0, 1, 0, 40, 1, 0, 0, 0, 0, Blocks.sight)
    return hit
  }
  const expected = sweep()
  const stack = Reflect.get(set, 'stack')
  assert.ok(stack.length > 0 && expected.t < 1)
  Object.seal(stack)
  assert.deepEqual(sweep(), expected)
})

test('a slow frame sends the click aim, keeps the newer camera aim and advances the fractional step', () => {
  const w = start([-1])
  put(w, 0, 0, 0, 0)
  w.tick = 600
  const out: Uint8Array[] = []
  const c = createClient({ map: course, match: match(1), selfId: 'p0', send: bytes => out.push(bytes) })
  c.receive(packSnapshot({ ...capture(w), epoch: 1, visible: 1 }, 0, w.rules.fields), 0)
  const f = c.frame(5.5 * 1000 / TICK, {
    take(ms) {
      const step = Math.round(ms * TICK / 1000)
      return { ...idle(1, step * 100, -step * 100), right: 1, buttons: step === 3 ? Button.fire : 0 }
    },
    aim: () => ({ yaw: 900, pitch: -900 }),
  })!
  const batch = unpackInput(out[0])!
  assert.equal(batch.commands.length, 5)
  const click = batch.commands.find(c => c.buttons)!
  assert.deepEqual([click.seq, click.yaw, click.pitch], [3, 300, -300])
  assert.deepEqual([f.self.yaw, f.self.pitch], [900, -900])
  assert.equal(f.tick, 605.5)
  for (const cmd of batch.commands) w.step([cmd])
  const x = w.runners[0].x
  w.step([batch.commands[4]])
  assert.ok(w.runners[0].x > x)
  assert.equal(f.self.x, (x + w.runners[0].x) / 2)
  c.dispose()
})

test('a rivet stays on the interpolated opponent when local commands replay', () => {
  const c = createClient({ map: course, match: match(2), selfId: 'p0', send() {} })
  const input = { take: () => idle(1) }
  const w = start()
  w.tick = 600
  const a = put(w, 0, 0, 0, 0), b = put(w, 1, 0, 0, -15)
  w.launch(a, idle(0), 'rivet', 0, 0, 1, -14.75, 0, 0, -10)
  w.step([]); w.step([])
  assert.equal(w.projectiles[0].stuck, 1)
  const sample = () => packSnapshot({ ...capture(w), epoch: 1, visible: 3 }, 0, w.rules.fields)
  c.receive(sample(), 0)
  b.x = .25
  w.step([]); w.step([])
  c.receive(sample(), 1000 / 60)
  const f = c.frame(25, input)!
  assert.ok(f.runners[1].x > 0 && f.runners[1].x < .25)
  assert.equal(f.projectiles[0].x, f.runners[1].x)
  assert.equal(f.projectiles[0].z, f.runners[1].z + w.projectiles[0].oz)
  c.dispose()
})

test('a late restart changes the countdown, resets the camera and never blends two rounds', () => {
  const w = start()
  const c = createClient({ map: course, match: match(2), selfId: 'p0', send() {} })
  const input = { take: () => ({ ...idle(1), forward: 1, buttons: Button.fire }) }
  w.tick = 70000
  w.restart(120)
  const fresh = { ...capture(w), epoch: 1, visible: 3, ack: 3 }
  const old = { ...capture(w), epoch: 1, visible: 3, liveFrom: 480, tick: 69998, ack: 2 }
  // Even a small spawn change, below normal correction and interpolation thresholds, must snap.
  for (const r of old.runners) r.x += 1
  c.receive(packSnapshot({ ...old, tick: 69996, ack: 0 }, 0, w.rules.fields), 0)
  c.frame(17, input)
  c.receive(packSnapshot(old, 0, w.rules.fields), 17)
  c.frame(26, input)
  c.receive(packSnapshot(fresh, 0, w.rules.fields, old), 34)
  const f = c.frame(45, input)!
  assert.ok(f.spawn)
  assert.equal(f.liveFrom, 70120)
  assert.equal(f.phase, 'countdown')
  assert.equal(f.net.error, 0)
  assert.equal(f.self.x, w.runners[0].x)
  assert.equal(f.runners[1].x, w.runners[1].x)
  assert.equal(f.self.vz, 0)
  assert.equal(f.events.filter(e => e.type === 'fire').length, 0)
  assert.equal(c.frame(46, input)!.spawn, null)
  c.dispose()
})

test('every new life faces the way of its spawn, whatever the hand did before', () => {
  const map = { ...course, level: { ...course.level, spawns: course.level.spawns.map((s, i) => ({ ...s, yaw: 10 + i * 30 })) } }
  const paths = [{ rtt: 0 }, { rtt: 60, jitter: 6 }, { rtt: 140, jitter: 15, loss: .05 }]
  const wanted: number[][] = [[], [], []], seen: number[][] = [[], [], []]
  play({
    map, steps: 3200, paths,
    // Looking at the floor, and never touching the mouse again.
    input: () => ({ take: () => idle(1, 123456, -200000) }),
    afterTick(w) {
      for (const e of w.events) if (e.type === 'spawn') wanted[e.slot].push(e.yaw)
      // A restart on an even and on an odd step, an ordinary return, and a restart for whoever waits.
      w.rules.step = () => {
        if (w.tick === 700 || w.tick === 1101) w.restart(120)
        if (w.tick === 1500 || w.tick === 2301) for (const r of w.runners) w.kill(r, null, 'fall')
        if (w.tick === 2350) w.restart(200)
      }
    },
    picture(i, { spawn }, tick) {
      if (!spawn || tick < 600) return
      assert.equal(spawn.pitch, 0, `${i} at ${tick}`)
      seen[i].push(spawn.yaw)
    },
  })
  for (const [i, list] of seen.entries()) assert.deepEqual(list, wanted[i].slice(-4), String(i))
})

test('an external displacement fades in the picture only, within 80 ms plus one display frame', t => {
  let first = 0, finished = 0, prior = Infinity
  const { last } = play({
    map: course, steps: 740, paths: [{ rtt: 0, every: 1 }, { rtt: 0 }],
    input: () => ({ take: () => idle(1), aim: () => ({ yaw: 44, pitch: 98 }) }),
    afterTick(w) { if (w.tick === 660) w.runners[0].x += .75 },
    picture(i, f, tick) {
      if (i || tick <= 660) return
      assert.equal(f.self.yaw, 44)
      assert.equal(f.self.pitch, 98)
      if (!first && f.net.error) first = tick
      if (!first) return
      assert.ok(f.net.error <= prior)
      prior = f.net.error
      assert.ok(Math.abs(f.self.x + f.net.error - .75) < 1e-8)
      if (!finished && !f.net.error) finished = tick
    },
  })
  assert.equal(last[0].net.corrections, 1)
  assert.equal(last[0].net.maxError, .75)
  const duration = (finished - first) * 1000 / TICK
  assert.ok(first > 0 && duration >= 80 && duration <= 80 + 1000 / TICK)
  t.diagnostic(JSON.stringify({ magnitude: .75, duration }))
})

test('a confirmed push moves the camera over several frames without changing firing position', () => {
  for (const rtt of [120, 180]) {
    let prior = 0, largest = 0, first = 0, finish = 0, shots = 0
    play({ map: course, paths: [{ rtt }, { rtt: 50 }], steps: 770,
      input: i => ({ take: ms => ({ ...idle(1), buttons: !i && ms > 5310 ? Button.fire : 0 }) }),
      afterTick(w) {
        if (w.tick === 480) {
          put(w, 0, 0, .004, 0)
          put(w, 1, 0, .004, -32)
        }
        if (w.tick === 620) w.hurt(w.runners[0], ram.damage, w.runners[1], 'ram', ram.shove, 3, 0)
        for (const e of w.events) if (e.type === 'shot' && e.slot === 0) {
          assert.equal(e.x, w.runners[0].x)
          shots++
        }
      },
      picture(i, f, tick) {
        if (i || tick < 600) return
        largest = Math.max(largest, Math.abs(f.self.x - prior))
        prior = f.self.x
        if (!first && f.net.error > .1) first = tick
        if (first && !finish && !f.net.error) finish = tick
      },
    })
    assert.ok(largest < .7, String(largest))
    assert.ok(shots > 1 && first && finish > first && finish - first <= 20)
  }
})

test('a ceiling that starts to move without a warning makes host and guest duck together, 120 ms and 2 % loss apart', t => {
  const b = new LevelBuilder()
  b.box([-60, -1, -60], [60, 0, 60], { name: 'floor' })
  b.mover('press', () => b.box([-50, 0, -50], [50, 0.5, 50]))
  for (const x of [-6, 0, 6]) b.spawn([x, 0, 0], 0)
  // The move is a function of the step, like every machine. Only the host knows when the next one begins.
  const high = 2.4, low = 1.3, time = 120, period = 300, guests = 3
  const map: MapSim = { ...course, level: b.finish(-20), rules: options => ({
    ...plainRules(options), state: { from: high, to: high, left: 0 }, fields: { from: 1 / 1024, to: 1 / 1024, left: 1 },
    machine(tick, out) {
      const { from, to, left } = this.state, p = Math.min(1, (tick - left) / time)
      out.poses[0] = { x: 0, y: snap(from + (to - from) * p * p * (3 - 2 * p)), z: 0, yaw: 0 }
    },
    step({ tick }) { if (tick > 600 && tick % period === 0) Object.assign(this.state, { from: this.state.to, to: this.state.to === low ? high : low, left: tick }) },
  }) }
  const host = Array.from({ length: guests }, () => new Map<number, boolean>()), guest = host.map(() => new Map<number, boolean>()), changes = host.map(() => 0), eyes = host.map(() => NaN)
  let hop = 0
  const { last } = play({ map, steps: 600 + 9 * period, paths: host.map(() => ({ rtt: 120, loss: .02 })),
    input: i => ({ take: ms => ({ ...idle(1, wrapYaw(Math.round(ms * 90))), forward: i ? 1 : 0 }) }),
    afterTick({ tick, runners, events }) {
      assert.ok(!events.some(e => e.type === 'death'))
      runners.forEach((r, i) => { if (r.low !== (host[i].get(tick - 1) ?? false)) changes[i]++; host[i].set(tick, r.low) })
    },
    picture(i, { self, tick }) {
      if (tick > 600) { guest[i].set(Math.round(tick), self.low); hop = Math.max(hop, Math.abs(self.eye - eyes[i]) || 0) }
      eyes[i] = self.eye
    } })
  // Four times down and four times up, without a flicker.
  assert.deepEqual(changes, host.map(() => 8))
  const apart = guest.map((list, i) => [...list].filter(([tick, low]) => host[i].has(tick) && host[i].get(tick) !== low).length)
  for (const n of apart) assert.ok(n <= 8, `${n} pictures in which only one of them is low`)
  // An ordinary duck moves the eye by this much between two pictures.
  assert.ok(hop < (body.eye - body.eyeLow) * (1 - .84 ** 2) + .01, 'the eye moves by ' + hop)
  const largest = Math.max(...last.map(f => f.net.maxError))
  assert.ok(largest < .3, 'corrected by ' + largest)
  t.diagnostic(JSON.stringify({ apart, hop, largest, corrections: last.map(f => f.net.corrections) }))
})

test('a visible Ram contact prevents predicted floor recoil and a hidden opponent cannot', () => {
  const w = start()
  w.tick = 600
  put(w, 0, 0, .004, 0)
  put(w, 1, 0, .004, -2)
  const p = new Prediction(course, [-1, -1], {}, 0)
  const cmd = press({ pitch: pitchDegrees(-37), buttons: Button.ram })
  for (const visible of [3, 1]) {
    p.restore({ ...capture(w), visible })
    const e = p.run(cmd).find(e => e.type === 'ram')
    assert.equal(e?.on, visible === 3 ? 'runner' : 'surface')
    assert.equal(p.self.vy > 1, visible !== 3)
  }
})

test('self-blast, tool, movement and pickup prediction follow the simulation step for step', () => {
  const w = start([-1])
  const p = new Prediction(course, [-1], {}, 0)
  const r = put(w, 0, 10, 0, 0)
  w.tick = 600
  p.restore(capture(w))
  let pickups = 0, hits = 0, top = 0
  for (let i = 0; i < 180; i++) {
    const cmd = press({ pitch: pitchDegrees(-88), tool: i === 1 ? 3 : -1,
      buttons: i === 60 ? Button.jump : i === 62 ? Button.fire : 0 })
    w.step([cmd])
    const events = p.run(cmd)
    pickups += events.filter(e => e.type === 'pickup').length
    hits += events.filter(e => e.type === 'hit').length
    top = Math.max(top, p.self.y)
    assert.deepEqual(p.self, r)
    assert.deepEqual(p.items, w.items)
  }
  assert.ok(top > 5 && r.shield < 100)
  assert.equal(pickups, 1)
  assert.equal(hits, 1)
})

test('a guest on a bad line hears and feels every jump, landing and slide once', () => {
  const moves = ['jump', 'land', 'kick', 'slide', 'splash']
  for (const path of [{ rtt: 50, jitter: 8, loss: .1 }, { rtt: 120, jitter: 25, loss: .05 }, { rtt: 50, jitter: 8, loss: .1, every: 6 }, { rtt: 200, jitter: 20, loss: .1, every: 6 }]) {
    const random = createRandom(5), felt: { type: string; tick: number }[] = [], done: typeof felt = []
    let taken = 0, yaw = 0, buttons = 0
    play({
      map: course, steps: 24000, paths: [path, { rtt: 50 }],
      input: i => ({ take() {
        if (i) return idle(1)
        if (taken++ % 20 === 0) {
          buttons = (random() < .4 ? Button.jump : 0) | (random() < .35 ? Button.slide : 0)
          if (random() < .15) yaw = Math.floor(random() * ANGLE_STEPS)
        }
        return { ...idle(1, yaw), forward: 1, buttons }
      } }),
      afterTick({ events, tick }) { if (tick < 23900) done.push(...events.filter(e => e.slot === 0 && moves.includes(e.type))) },
      picture(i, { events }) { if (!i) felt.push(...events.filter(e => e.slot === 0 && moves.includes(e.type) && e.tick < 23900)) },
    })
    assert.ok(done.filter(e => e.type === 'land').length > 100)
    // A guess can be some steps beside the truth. Each move takes the nearest one, so what is left was felt twice or never happened.
    for (const e of done) {
      const near = felt.filter(f => f.type === e.type && Math.abs(f.tick - e.tick) <= 15).sort((a, b) => Math.abs(a.tick - e.tick) - Math.abs(b.tick - e.tick))[0]
      assert.ok(near, `${e.type} ${e.tick} at ${JSON.stringify(path)} never came`)
      felt.splice(felt.indexOf(near), 1)
    }
    assert.ok(felt.length <= 1, `${JSON.stringify(path)}: ${felt.map(f => f.type + f.tick)}`)
  }
})

test('a guest feels both kicks off the two walls of a corner, however soon the second follows', () => {
  // The first press waits for its moment, 30 steps after the jump, and the two earlier ones of the second as well.
  for (const every of [2, 6]) for (const second of [48, 55, 60, 64]) {
    const felt: string[] = [], done: string[] = []
    let taken = -1
    play({
      map: simFor(heliostat, 'deathmatch'), steps: 900, paths: [{ rtt: 50, every }, { rtt: 50 }],
      input: i => ({ take() {
        if (i || taken < 0) return idle(1)
        const n = taken++
        return { ...idle(1), buttons: n === 0 || n === 20 || n === second ? Button.jump : 0 }
      } }),
      afterTick(w) {
        if (w.tick === 600) put(w, 0, 20, 4.504, -9.98)
        if (w.tick === 700) taken = 0
        for (const e of w.events) if (e.type === 'kick' && e.slot === 0) done.push(`${e.nx} ${e.nz}`)
      },
      picture(i, { events }) { if (!i) for (const e of events) if (e.type === 'kick' && e.slot === 0) felt.push(`${e.nx} ${e.nz}`) },
    })
    assert.equal(done.length, 2, `the host kicks twice, the second one pressed in step ${second}`)
    assert.deepEqual(felt, done, `pressed in step ${second}, a picture every ${every} steps`)
  }
})
