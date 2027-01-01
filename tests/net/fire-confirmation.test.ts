import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient } from '../../src/net/client.ts'
import { capture, packSnapshot } from '../../src/net/snapshot.ts'
import { idle } from '../../src/sim/runner.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { Button, Tool, type GameEvent } from '../../src/sim/types.ts'
import { course } from '../sim/yard.ts'
import { match } from './match.ts'

type Fire = Extract<GameEvent, { type: 'fire' }>
type Trace = Extract<GameEvent, { type: 'shot' }>
const ms = (steps: number) => steps * 1000 / TICK

// Start from a real local prediction. Deliver the chosen host events in a full
// snapshot and repeat them in another, as on a link with a lost acknowledgement.
function confirmed(events: (fire: Fire, trace: Trace) => GameEvent[]) {
  const m = match(2)
  const { world } = new ArenaAuthority(course, m, { update() {}, finish() {}, send() {} })
  world.step([null, null])
  const client = createClient({ map: course, match: m, selfId: 'p0', send() {} })
  let step = 0
  const input = { take: () => ({ ...idle(0), buttons: ++step === 6 ? Button.fire : 0 }) }
  function deliver(at: number, list: GameEvent[]) {
    const s = capture(world)
    s.epoch = 1
    s.tick = 600 + at
    s.liveFrom = 0
    s.visible = 3
    s.ack = at ? 8 : 0
    s.notices = list.map((event, i) => ({ id: i + 1, retry: 0, event }))
    client.receive(packSnapshot(s, 0, world.rules.fields), ms(at))
    return client.frame(ms(at), input)!.events
  }
  deliver(0, [])
  const guess = client.frame(ms(8), input)!.events
  const fire = guess.find((e): e is Fire => e.type === 'fire')
  const trace = guess.find((e): e is Trace => e.type === 'shot')
  assert.ok(fire && trace && fire.seq === 6 && trace.seq === 6 && fire.tick === 606)
  const list = events(fire, trace)
  const shown = [...deliver(32, list), ...deliver(48, list)]
  client.dispose()
  return shown.filter(e => e.type === 'fire' || e.type === 'shot' || e.type === 'hit').map(e => [e.type, e.tick])
}

const at = (tick: number) => [['fire', tick], ['shot', tick]]

test('the same Riveter shot can be confirmed on another command at the same tick', () => {
  assert.deepEqual(confirmed((f, s) => [{ ...f, seq: 5 }, { ...s, seq: 5 }]), [])
})

test('only an exact tick can stand in for the command number', () => {
  for (const by of [-2, -1, 1, 2]) {
    const different = confirmed((f, s) => [{ ...f, seq: 5, tick: f.tick + by }, { ...s, seq: 5, tick: s.tick + by }])
    assert.deepEqual(different, at(606 + by))
    assert.deepEqual(confirmed((f, s) => [{ ...f, tick: f.tick + by }, { ...s, tick: s.tick + by }]), [])
  }
})

test('another player, tool or trigger at the same tick still has its own effect', () => {
  assert.deepEqual(confirmed((f, s) => [{ ...f, slot: 1 }, { ...s, slot: 1 }]), at(606))
  assert.deepEqual(confirmed((f, s) => [{ ...f, seq: 5, tool: Tool.arc }, { ...s, seq: 5, tool: Tool.arc }]), at(606))
  assert.deepEqual(confirmed(f => [{ ...f, seq: 5, alt: true }]), [['fire', 606]])
})

test('one prediction can stand for only one confirmation', () => {
  assert.deepEqual(confirmed((f, s) => [
    { ...f, seq: 5 }, { ...s, seq: 5 }, { ...f, tick: 622 }, { ...s, tick: 622 },
  ]), at(622))
  assert.deepEqual(confirmed((f, s) => [
    { ...f, tick: 622 }, { ...s, tick: 622 }, { ...f, seq: 5 }, { ...s, seq: 5 },
  ]), at(606))
})

test('the hit belongs to the host even when the shot has already been shown', () => {
  assert.deepEqual(confirmed((f, s) => [
    { ...f, seq: 5 }, { ...s, seq: 5 },
    { type: 'hit', tick: f.tick, seq: 5, slot: 1, attacker: 0, cause: 'riveter',
      amount: 16, shield: false, broke: false, head: false, x: 0, y: 1, z: 0 },
  ]), [['hit', 606]])
})
