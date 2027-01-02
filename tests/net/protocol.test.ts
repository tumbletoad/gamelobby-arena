import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PITCH_LIMIT, ANGLE_STEPS } from '../../src/sim/math.ts'
import { idle } from '../../src/sim/runner.ts'
import type { EventBody, GameEvent } from '../../src/sim/types.ts'
import { rolls } from '../../src/sim/projectiles.ts'
import { createRandom } from '../../src/sim/random.ts'
import { tools } from '../../src/sim/tuning.ts'
import { Bits } from '../../src/net/bits.ts'
import { readEvent, writeEvent } from '../../src/net/events.ts'
import { capture, packSnapshot, unpackSnapshot, limit } from '../../src/net/snapshot.ts'
import { packInput, unpackInput } from '../../src/net/commands.ts'
import { visibleSlots, prioritise, Interest } from '../../src/net/interest.ts'
import { put, start } from '../sim/yard.ts'

test('button and sub-step view history round-trips with exact aim, strict lengths and zero padding', () => {
  const commands = Array.from({ length: 12 }, (_, i) => ({
    ...idle(i + 1, i < 5 ? ANGLE_STEPS - 1 : i, i === 6 ? -PITCH_LIMIT : PITCH_LIMIT, 12.25 + (i >> 1)),
    buttons: i < 6 ? 16 : 63, forward: i % 3 - 1, tool: i % 6 - 1,
  }))
  const batch = { tick: 20, epoch: 1, mask: 0xf000001f, commands }
  const bytes = packInput(batch)
  assert.deepEqual(unpackInput(bytes), batch)
  for (let n = 0; n < bytes.length; n++) assert.equal(unpackInput(bytes.subarray(0, n)), null)
  assert.equal(unpackInput(new Uint8Array([...bytes, 0])), null)
  for (const bad of [{ pitch: PITCH_LIMIT + 1 }, { forward: 2 }, { right: 2 }, { tool: 5 }, { seq: 0 }]) {
    assert.equal(unpackInput(packInput({ ...batch, commands: [{ ...commands[0], ...bad }] })), null)
  }
  const padded = packInput({ ...batch, commands: [idle(1), idle(2)] })
  padded[padded.length - 1] |= 128
  assert.equal(unpackInput(padded), null)
  const random = createRandom(811)
  for (let i = 0; i < 2000; i++) {
    unpackInput(Uint8Array.from({ length: i % 160 }, () => Math.floor(random() * 256)))
  }
})

test('full and delta packets preserve local inventory, pose, rule precision and flight, and omit private enemy fields', () => {
  const w = start([-1, -1])
  const a = put(w, 0, 0, 0, 0), b = put(w, 1, 0, 0, -30)
  w.launch(a, idle(77), 'charge', 0, 10, 8, 0, 17.5, 1, 2)
  w.step([]); w.step([])
  Object.assign(a, { kickX: -.625, ready: [1, 2, 3, 4, 5], ammo: [0, 9, 15, 2, 3], ramWait: 330,
    slideRest: 42, airborne: 60000, tether: true, tetherX: 3.125, tetherY: -10, shield: 149.125, health: 1 / 1024, energy: 41, spent: 23 })
  w.rules.state.lift = -.125
  b.safeLeft = 120
  b.shield = 21
  const full = { ...capture(w), visible: 3 }
  const bytes = packSnapshot(full, 0, w.rules.fields)
  Object.assign(b, { shield: 33.5, health: 2, ready: [1, 2, 3, 4, 5], ammo: [0, 12, 100, 8, 6], owned: 31,
    safeLeft: 12, ramWait: 45, shieldWait: 34, energy: 7, spent: 9, tetherX: 21, toolWait: 9, held: 63 })
  assert.deepEqual(packSnapshot({ ...capture(w), visible: 3 }, 0, w.rules.fields), bytes)
  const decoded = unpackSnapshot(bytes, 0, w, new Map())!
  assert.deepEqual(decoded.runners[0], a)
  assert.deepEqual([decoded.runners[0].energy, decoded.runners[0].spent], [41, 23])
  assert.equal(decoded.runners[1].health, 0)
  assert.equal(decoded.runners[1].safeLeft, 1)
  assert.deepEqual(decoded.state, w.rules.state)
  w.step([]); w.step([])
  Object.assign(a, { energy: 120, spent: 5 })
  const next = { ...capture(w), visible: 1 }
  const delta = packSnapshot(next, 0, w.rules.fields, full)
  assert.equal(unpackSnapshot(delta, 0, w, new Map()), null)
  const got = unpackSnapshot(delta, 0, w, new Map([[2, decoded]]))!
  assert.equal(got.visible, 1)
  assert.deepEqual(got.projectiles, w.projectiles)
  assert.deepEqual(got.runners[0], w.runners[0])
  assert.deepEqual([got.runners[0].energy, got.runners[0].spent], [120, 5])
})

test('a pinned rivet only ages until a Ram sets it moving again', () => {
  const w = start([-1])
  const a = put(w, 0, 0, 0, 0)
  w.launch(a, idle(17), 'rivet', 0, 19.8, 1, 0, 40, 0, 0)
  w.step([]); w.step([])
  const first = { ...capture(w), visible: 1 }
  assert.equal(first.projectiles[0].stuck, -2)
  const history = new Map([[2, unpackSnapshot(packSnapshot(first, 0, w.rules.fields), 0, w, new Map())!]])
  w.step([]); w.step([])
  const next = { ...capture(w), visible: 1 }
  const packet = packSnapshot(next, 0, w.rules.fields, first)
  const second = unpackSnapshot(packet, 0, w, history)!
  assert.deepEqual(second.projectiles, w.projectiles)
  assert.equal(history.get(2)!.projectiles[0].age, 2)
  history.set(4, second)
  for (let i = 0; i < 8; i++) w.step([])
  put(w, 0, 19, 0, 0)
  assert.equal(w.shove(a, idle(18), 1, 0, 0), 'projectile')
  w.step([]); w.step([])
  const last = packSnapshot({ ...capture(w), visible: 1 }, 0, w.rules.fields, next)
  assert.deepEqual(unpackSnapshot(last, 0, w, history)!.projectiles, w.projectiles)
})

test('every event, including a named moving objective, survives a packet with other events', () => {
  const w = start()
  w.rules.announcements = ['next', 'valve.1.ember']
  w.step([]); w.step([])
  const at = { x: -21.5, y: 0, z: 2 }
  const contact = { nx: -1, ny: 0, nz: 0, surface: 'tile' as const }
  const bodies: EventBody[] = [
    { type: 'map', name: 'next', value: 3, ...at }, { type: 'map', name: 'valve.1.ember', value: -1, ...at },
    { type: 'fire', tool: 2, alt: true }, { type: 'dry', tool: 0 }, { type: 'swap', tool: 3 },
    { type: 'shot', ...at, ...contact, tx: 1, ty: 77.25, tz: 205, tool: 4, victim: -1 },
    { type: 'impact', ...at, ...contact, kind: 'rivet' }, { type: 'bounce', kind: 'charge', ...at, ...contact, speed: 3 },
    { type: 'bounce', kind: 'fragment', ...at, ...contact, pellets: 0b100000101, shot: 1 }, { type: 'impact', kind: 'puck', ...at, ...contact, speed: 12 },
    { type: 'explode', ...at, kind: 'slug', radius: 3.4 }, { type: 'hit', ...at, amount: 82, through: 30, shield: false, broke: true, head: true, attacker: 0, cause: 'water' },
    { type: 'hit', ...at, amount: 20, through: 0, shield: false, broke: true, head: false, attacker: 0, cause: 'arc' }, { type: 'hit', ...at, amount: 9, left: 6, shield: true, broke: false, head: false, attacker: 0, cause: 'arc' },
    { type: 'hit', ...at, amount: 100, spare: 92.5, shield: false, broke: false, head: false, attacker: 0, cause: 'piledriver' },
    { type: 'hit', ...at, amount: 18, rest: true, shield: false, broke: false, head: false, attacker: 0, cause: 'breaker' },
    { type: 'hit', ...at, amount: 80, through: 30, spare: 10, shield: false, broke: true, head: false, attacker: 0, cause: 'plumbline' },
    { type: 'shield-break' }, { type: 'shield-return' }, { type: 'spawn', yaw: 777777 }, { type: 'throw' }, { type: 'slide' },
    { type: 'death', attacker: 0, cause: 'fall', vx: 9, vy: -22, vz: 0, feat: 'drop', run: 3 }, { type: 'death', attacker: -1, cause: 'machine', vx: 0, vy: 0, vz: 0, feat: null, run: 0 }, { type: 'death', attacker: -1, cause: 'water', vx: 0, vy: 0, vz: 0, feat: null, run: 0 }, { type: 'jump' }, { type: 'splash' },
    { type: 'kick', nx: 1, nz: 0 }, { type: 'land', speed: 9, surface: null }, { type: 'step', rise: .125 },
    { type: 'ram', ...at, on: 'projectile' }, { type: 'tether', ...at, on: true },
    { type: 'pickup', item: 12, kind: 'arc' }, { type: 'return', item: 13, kind: 'plate' },
  ]
  const events: GameEvent[] = bodies.map(body => ({ ...body, tick: 1, slot: 0, seq: 111111 }))
  const notices = events.map((event, i) => ({ id: i + 1, retry: 0, event }))
  const bytes = packSnapshot({ ...capture(w), visible: 1, notices }, 0, w.rules.fields)
  const decoded = unpackSnapshot(bytes, 0, w, new Map())!
  assert.deepEqual(decoded.notices.map(n => n.event), events)
})

test('a contact that is heard never arrives as one that only rolls, and a disc flies on as it was told', () => {
  const over = (event: GameEvent) => {
    const out = new Bits(), e = { ...event }
    writeEvent(out, e, 1, 0)
    return readEvent(new Bits(out.data), 1) as Extract<GameEvent, { type: 'bounce' | 'impact' }>
  }
  const at = { type: 'bounce', tick: 1, slot: 0, x: 1, y: 2, z: 3, nx: 0, ny: 1, nz: 0, surface: 'tile' } as const
  assert.throws(() => over({ ...at, kind: 'fragment', pellets: 0, shot: 1 }), RangeError, 'a damaged packet with pellets that are none')
  for (let speed = 0; speed < 19; speed += .007) {
    const told = over({ ...at, kind: 'charge', speed }).speed!
    assert.equal(told < rolls, speed < rolls, `${speed} arrives as ${told}`)
    assert.ok(Math.abs(Math.sqrt(told) - Math.sqrt(speed)) < .16, `${speed} arrives as ${told}`)
  }
  const on = tools.breaker.alt.speed
  for (let yaw = -3; yaw < 3.2; yaw += .1) for (let pitch = -1.5; pitch < 1.6; pitch += .1) {
    const v = { vx: Math.cos(yaw) * Math.cos(pitch) * on, vy: Math.sin(pitch) * on, vz: Math.sin(yaw) * Math.cos(pitch) * on }
    const told = over({ ...at, kind: 'puck', speed: 9, ...v })
    const turn = Math.acos(Math.min(1, (told.vx! * v.vx + told.vy! * v.vy + told.vz! * v.vz) / on / on)) * 180 / Math.PI
    assert.ok(turn < 2.1, `${turn} degrees aside`)
  }
})

test('a hidden runner and attached rivet stay private until an approaching crossing', t => {
  const w = start([-1, -1])
  const a = put(w, 0, 10, 0, 0), b = put(w, 1, 26, 0, 0, { grounded: true })
  const walls: NonNullable<Parameters<typeof visibleSlots>[3]> = []
  const mask = () => visibleSlots(w, a, 120, walls)
  assert.equal(mask(), 1)
  w.launch(a, idle(5), 'rivet', 0, b.x, b.y, b.z, 0, 0, 0)
  w.step([])
  w.projectiles[0].stuck = 1
  const s = capture(w)
  s.projectiles = []
  new Interest(() => {}).filter(w, a, s, [])
  assert.equal(s.projectiles.length, 0)
  b.vz = 8
  assert.equal(mask(), 1)
  a.x = -12
  assert.equal(mask(), 1)
  // Run around the north end of the east wall, beyond footstep range.
  a.z = 33; b.z = 24
  let first = -1, exposed = -1, late = 0
  for (let i = 0; i < 160; i++) {
    b.z += 8 / 120
    assert.equal(mask(), visibleSlots(w, a, 120, []))
    if (i % 2 === 0 && mask() === 3 && first < 0) first = i
    if (w.space.sees(a.x, 1.62, a.z, b.x, 1.2, b.z)) {
      if (exposed < 0) exposed = i
      if (mask() !== 3) late++
    }
  }
  assert.ok(first > 0 && exposed - first >= 16, JSON.stringify({ first, exposed }))
  assert.equal(late, 0)
  t.diagnostic(JSON.stringify({ first, exposed, late }))
})

test('synchronised fragment volleys and event bursts fit the packet ceiling with nearest threats first', () => {
  const w = start(Array(8).fill(-1))
  w.step([]); w.step([])
  for (const r of w.runners) for (let i = 0; i < 9; i++) {
    w.launch(r, idle(1111), 'fragment', i, 28 - r.slot, 8, 55, 66, 14, 8)
  }
  w.step([]); w.step([])
  const notices = Array.from({ length: 100 }, (_, id) => ({ id: id + 1, retry: 0,
    event: { type: 'explode', x: -40, y: 8, z: 42, kind: 'slug', radius: 3.4, tick: 2, slot: 3 } as GameEvent }))
  const s = capture(w)
  s.visible = 255
  s.notices = notices
  for (const p of s.projectiles) p.x += p.index * 5 % 9
  prioritise(s.runners[7], s.projectiles)
  // The first pellet that meets a wall speaks for its shot, so the full packet keeps them as the host flies them.
  for (const r of w.runners) assert.deepEqual(s.projectiles.filter(p => p.owner === r.slot).map(p => p.index), [0, 1, 2, 3, 4, 5, 6, 7, 8], `shot of ${r.slot}`)
  const bytes = packSnapshot(s, 7, w.rules.fields)
  const got = unpackSnapshot(bytes, 7, w, new Map())!
  assert.ok(bytes.length <= limit && bytes.length > 1300)
  assert.ok(got.notices.length > 0)
  assert.equal(got.projectiles.filter(p => p.owner === 7).length, 9)
})
