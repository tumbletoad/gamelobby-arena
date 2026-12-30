import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Match } from 'gamelobby-sdk'
import { complete, Game, start } from '../src/game.ts'
import { Guest, Host, neutral, snapshot } from '../src/network.ts'
import { AMMO, GOAL, LIMIT, STEP, type Effect } from '../src/types.ts'
import { map, move } from '../src/world/index.ts'

function roster(count = 2, teams = false): Match {
  const players = Array.from({ length: count }, (_, i) => ({
    id: '00000000-0000-0000-0000-00000000000' + i,
    name: 'Fighter ' + i,
    team: !teams ? null : i % 2 ? 'blue' as const : 'red' as const,
  }))
  return { id: 'match', mode: teams ? 'teams' : 'ffa', hostId: players[0].id, players }
}

test('clear opening duel, shield break, exposed headshot, one point and a protected equal restart', () => {
  const game = new Game(roster())
  const [shooter, victim] = game.state.players
  const inputs = game.state.players.map(neutral)
  inputs[0].fire = true
  for (let i=0; i<70; i++) game.tick(inputs)
  assert.equal(victim.hp, 0)
  assert.equal(shooter.score, 1)
  assert.equal(victim.deaths, 1)
  assert.equal(game.events.filter(e => e.shieldBreak).length, 1)
  assert.ok(game.events.some(e => e.kind === 'kill' && e.head && e.target === victim.id))
  inputs[0].fire = false
  for (let i=0; i<145; i++) game.tick(inputs)
  assert.ok(victim.invuln > 0)
  assert.deepEqual([victim.hp,victim.shield,victim.dash,victim.weapon,victim.ammo], [100,100,false,'pulse',0])
})

test('shields recharge after a quiet interval and a wall blocks hitscan', () => {
  const game = new Game(roster())
  const [a,b] = game.state.players
  const inputs = game.state.players.map(neutral)
  inputs[0].fire = true
  game.tick(inputs)
  assert.equal(b.shield, 80)
  a.x = b.x = 4.75
  for (let i=0; i<170; i++) game.tick(inputs)
  assert.equal(b.shield, 80)
  for (let i=0; i<50; i++) game.tick(inputs)
  assert.equal(b.shield, 100)
})

test('a teammate cannot be damaged, and the team wins on combined kills', () => {
  const match = roster(4,true)
  const game = new Game(match)
  const [,b,c] = game.state.players
  c.x = 0
  c.z = 5
  const inputs = game.state.players.map(neutral)
  inputs[0].fire = true
  game.tick(inputs)
  assert.equal(c.shield, 100)
  assert.equal(b.shield, 80)
  c.score = 7
  game.state.players[0].score = GOAL-7
  assert.ok(complete(match, game.state))
  assert.ok(!complete(roster(4), game.state))
  game.state.time = LIMIT
  assert.ok(complete(roster(4), game.state))
})

test('the middle platform requires a jump, awards rockets and restores pulse after five shots', () => {
  const game = new Game(roster())
  const [me] = game.state.players
  const inputs = game.state.players.map(neutral)
  me.x = map.pads[0].x
  inputs[0].forward = 1
  for (let i=0; i<85; i++) game.tick(inputs)
  assert.ok(me.z > 2.5)
  inputs[0].jump = true
  for (let i=0; i<40 && me.weapon === 'pulse'; i++) game.tick(inputs)
  assert.equal(me.weapon, 'rocket')
  assert.equal(me.ammo, AMMO.rocket)
  assert.ok(game.state.pads[0] > 22)
  inputs[0].fire = true
  inputs[0].pitch = 1
  inputs[0].forward = 0
  game.tick(inputs)
  assert.equal(game.state.rockets.length, 1)
  for (let i=0; i<215; i++) game.tick(inputs)
  assert.equal(me.weapon, 'pulse')
  assert.equal(me.ammo, 0)
})

test('rockets have travel time, pierce a shield on impact and stop at solid cover', () => {
  for (const blocked of [true,false]) {
    const game = new Game(roster())
    const [a,b] = game.state.players
    if (blocked) a.x = b.x = 4.75
    a.weapon = 'rocket'
    a.ammo = 2
    const inputs = game.state.players.map(neutral)
    inputs[0].fire = true
    game.tick(inputs)
    inputs[0].fire = false
    assert.equal(b.shield, 100)
    for (let i=0; i<65; i++) game.tick(inputs)
    assert.equal(game.state.rockets.length, 0)
    assert.equal(b.hp, blocked ? 100 : 74)
    assert.equal(game.events.filter(e => e.kind === 'explosion').length, 1)
  }
})

test('dash is consumed once and cannot carry the player through a perimeter wall', () => {
  const game = new Game(roster())
  const [me] = game.state.players
  const pad = map.pads.find(p => p.kind === 'dash' && p.y === 0)!
  Object.assign(me, { x: pad.x, z: pad.z })
  const inputs = game.state.players.map(neutral)
  game.tick(inputs)
  assert.ok(me.dash)
  inputs[0].dash = true
  inputs[0].forward = -1
  for (let i=0; i<90; i++) game.tick(inputs)
  assert.ok(!me.dash)
  assert.equal(game.events.filter(e => e.kind === 'dash').length,1)
  assert.ok(me.z < 22 && me.z >= 21)
})

test('host rejects forged commands and stale inputs and only moves the sender once per tick', () => {
  const match = roster()
  const host = new Host(match)
  const [a,b] = host.game.state.players
  const fake = { ...neutral(b), seq: 1, seen: 0, forward: 1, hp: -100, score: GOAL, id: a.id }
  const fire = { ...fake, fire: true }
  const batch = (...inputs: unknown[]) => ({ inputs, deaths: 0, alive: true })
  for (const invalid of [null, {}, batch(null), batch({ ...fire, forward: Infinity }),
    batch({ ...fire, seq: 1.5 }), batch({ ...fire, jump: 1 }), batch({ ...fire, seen: NaN })]) {
    host.receive(b.id, invalid)
    host.tick(neutral(a))
  }
  assert.equal(a.shield,100)
  const original = b.z
  host.receive('unknown', batch(fire))
  host.receive(b.id, batch(fake,fire))
  host.tick(neutral(a))
  assert.ok(b.z > original && b.z - original < .15)
  assert.equal(b.hp,100)
  assert.equal(b.score,0)
  assert.equal(a.shield,100)
  for (let i=0; i<50; i++) host.tick(neutral(a))
  assert.equal(b.vz,0)
})

test('guest movement is immediate, reconciles pending inputs and interpolates its opponent', () => {
  const match = roster()
  const host = new Host(match)
  const [a,b] = host.game.state.players
  const guest = new Guest(match,b.id)
  const forward = { ...neutral(b), forward: 1, seq: 1 }
  const next = { ...forward, seq: 2 }
  guest.tick(forward, STEP)
  guest.tick(next, STEP * 2)
  assert.ok(guest.state.players[1].z > b.z)
  host.receive(b.id,guest.batch())
  const strafe = { ...neutral(a), right: 1 }
  host.tick(strafe)
  const first = structuredClone(host.packet())
  guest.receive(b.id, first, STEP)
  assert.equal(guest.state.time,0)
  guest.receive(a.id, first, STEP)
  const copy = { ...b }
  move(copy, next, STEP)
  assert.equal(guest.state.players[1].z,copy.z)
  host.tick(strafe)
  guest.receive(a.id, structuredClone(host.packet()), STEP * 2)
  assert.equal(guest.state.players[1].z,b.z)
  const sampled = guest.view(1.5 * STEP + .07).players[0].x
  assert.ok(sampled > first.state.players[0].x && sampled < a.x)
  guest.receive(a.id, first, STEP * 3)
  assert.equal(guest.state.time,STEP * 2)
})

test('a guest can kill the host with authenticated input alone', () => {
  const match = roster()
  const host = new Host(match)
  const [a,b] = host.game.state.players
  const guest = new Guest(match,b.id)
  for (let i=1; i<=80; i++) {
    guest.tick({ ...neutral(b), fire: true, seq: i }, i*STEP)
    if (i%2 === 0) host.receive(b.id,guest.batch())
    host.tick(neutral(a))
    if (i%2 === 0) guest.receive(a.id, structuredClone(host.packet()),i*STEP)
  }
  assert.equal(guest.state.players[0].hp,0)
  assert.equal(guest.state.players[1].score,1)
  assert.equal(b.score,1)
})

test('eight players and a burst of simultaneous effects fit in a lobby message', () => {
  const state = start(roster(8))
  const [p,q] = state.players
  const at = { x: Math.PI, y: Math.SQRT2, z: -Math.PI }
  const e: Effect = { kind: 'hit', actor: p.id, target: q.id, weapon: 'rocket', at, amount: 126, shieldBreak: true }
  const packet = snapshot(state, state.players.map(() => 18000), [...Array(100).fill(e), { ...e, kind:'kill' }])
  assert.ok(Buffer.byteLength(JSON.stringify(packet)) < 16384)
  assert.equal(packet.events.at(-1)?.kind,'kill')
})

test('mutually lethal shots on the same tick trade regardless of lobby order', () => {
  const game = new Game(roster())
  const inputs = game.state.players.map(p => ({ ...neutral(p), fire: true }))
  for (let i=0; i<60; i++) game.tick(inputs)
  assert.deepEqual(game.state.players.map(p => [p.score, p.deaths]), [[1,1],[1,1]])
})

test('host rewind can confirm a shot at a previous visible target position', () => {
  const game = new Game(roster())
  const [shooter, victim] = game.state.players
  const inputs = game.state.players.map(neutral)
  game.tick(inputs)
  victim.x = 1
  inputs[0].fire = true
  game.tick(inputs, [1,0])
  assert.equal(victim.shield, 80)
  assert.equal(shooter.shield, 100)
})

test('footsteps and a single shield recharge cue are tied to the moving player', () => {
  const game = new Game(roster())
  const [a,b] = game.state.players
  const inputs = [neutral(a), neutral(b)]
  inputs[0].fire = true
  game.tick(inputs)
  inputs[0].fire = false
  inputs[1].forward = 1
  for (let i=0; i<240; i++) game.tick(inputs)
  assert.ok(game.events.some(e => e.kind === 'step' && e.actor === b.id))
  assert.equal(game.events.filter(e => e.kind === 'charge' && e.actor === b.id).length,1)
  assert.ok(!game.events.some(e => e.kind === 'step' && e.actor === a.id))
})
