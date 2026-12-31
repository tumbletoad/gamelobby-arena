import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import { Input } from '../../src/client/input.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient, type Frame } from '../../src/net/client.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { match } from '../net/match.ts'
import { course } from '../sim/yard.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { Page } from './page.ts'

function display() {
  const root = new Page(), slots = [{ id: 'Me', name: 'Me', team: -1, bot: false }]
  const hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888'], teamNames: [], preferences: readPreferences({}), sound: true })
  const self = Object.assign(createRunner(0, -1), { alive: true, owned: 31, ammo: [0, 9, 110, 6, 5], health: 100 })
  const sign = root.all('trouble')[0]!, aim = root.all('hud')[0]!.querySelector('.aim')
  return (time: number, recovering: boolean, problem?: 'graphics' | 'connection' | 'over', net?: Frame['net']) => {
    const frame = {
      practice: false, self, authorityAlive: true, runners: [self], dt: 1 / 60, time, tick: time * 120,
      liveFrom: 0, overAt: 0, outcome: null, phase: problem === 'over' ? 'over' : 'live',
      projectiles: [], items: [], space: { sees: () => true }, state: {}, targets: [], points: [0], teamPoints: [],
      tally: [{ kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0, best: 0 }], events: [], cues: [],
      net: net ?? { rttMs: 60, pending: 0, loss: 0, recovering, silentMs: problem === 'connection' ? 510 : 0 },
    }
    hud.update(frame as unknown as Frame, 0, false, { fps: 60, gpu: 0, backend: '', picture: problem !== 'graphics' })
    if (!problem && !net) assert.ok(!aim.is('waits'))
    return sign.is('hidden') ? '' : sign.textContent
  }
}

test('Catching up skips short waits, stays readable and leaves the crosshair alone', () => {
  const read = display()
  assert.equal(read(10, true), '')
  assert.equal(read(10.149, true), '')
  assert.equal(read(10.15, false), '')
  assert.equal(read(11, true), '')
  assert.equal(read(11.149, true), '')
  assert.equal(read(11.15, true), 'Catching up')
  assert.equal(read(11.449, false), 'Catching up')
  assert.equal(read(11.451, false), '')
})

test('real warnings take over at once and recovery that ends during the warning leaves no notice', () => {
  const read = display()
  assert.equal(read(10, true), '')
  assert.equal(read(10.2, true), 'Catching up')
  assert.equal(read(10.21, true, 'connection'), 'Connection problem')
  assert.equal(read(10.809, true), 'Connection problem')
  assert.equal(read(10.811, false), '')
  assert.equal(read(10.92, false), '')
  assert.equal(read(11, true), '')
  assert.equal(read(11.16, true), 'Catching up')
  assert.equal(read(11.17, true, 'graphics'), 'The graphics stopped. Starting them again.')
  assert.equal(read(11.18, true), '')
  assert.equal(read(11.34, true), 'Catching up')
  assert.equal(read(11.35, true, 'over'), '')
})

test('after a connection warning the sign stays visible until the input is confirmed', () => {
  const read = display()
  assert.equal(read(5, false, 'connection'), 'Connection problem')
  assert.equal(read(5.58, true), 'Connection problem')
  assert.equal(read(5.61, true), 'Catching up')
  assert.equal(read(5.90, false), 'Catching up')
  assert.equal(read(5.92, false), '')
  assert.equal(read(6, true), '')
  assert.equal(read(6.14, true), '')
  assert.equal(read(6.16, true), 'Catching up')
})

for (const rtt of [500, 600]) test(`no blank frame on the way back at ${rtt} ms round trip`, () => {
  const read = display(), m = match(1), input = new Input(readPreferences({}))
  const up: Uint8Array[][] = [], down: Uint8Array[][] = []
  const delay = rtt * TICK / 2000, start = 660, back = start + 15 * TICK
  let t = 0, handedOver = false, confirmed = false
  // Traffic in both directions queues for 15 seconds, then the usual transit time applies.
  const delivery = () => (t >= start && t < back ? back : t) + delay
  const host = new ArenaAuthority(course, m, { update() {}, finish() {}, send(data) {
    (down[delivery()] ??= []).push(data)
  } })
  const client = createClient({ map: course, match: m, selfId: 'p0', send(data) {
    (up[delivery()] ??= []).push(data)
  } })
  for (t = 1; t <= back + 2 * TICK; t++) {
    for (const data of up[t] ?? []) host.input('p0', data, rtt)
    host.tick(t)
    const now = t * 1000 / TICK
    for (const data of down[t] ?? []) client.receive(data, now)
    if (t % 2) continue
    const f = client.frame(now, input)
    if (!f || t < back - TICK) continue
    const sign = read(f.time, !!f.net.recovering, undefined, f.net)
    if (t <= back) assert.equal(sign, 'Connection problem')
    if (f.net.recovering) {
      assert.ok(sign, `missing sign at step ${t}`)
      if (sign === 'Catching up') handedOver = true
    } else if (handedOver && f.net.ack > 0) confirmed = true
  }
  client.dispose()
  host.dispose()
  assert.ok(handedOver && confirmed)
})
