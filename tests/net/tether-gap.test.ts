import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { packInput } from '../../src/net/commands.ts'
import { Button, Tool } from '../../src/sim/types.ts'
import { course, degrees, press, put } from '../sim/yard.ts'
import { match } from './match.ts'

function tether(count: number) {
  const game = new ArenaAuthority(course, match(1), { send() {}, update() {}, finish() {} })
  const w = game.world
  w.tick = 598
  game.tick(599); game.tick(600)
  const r = put(w, 0, 15, 0, 0, { tool: Tool.arc, toolNext: Tool.arc, owned: 31 })
  r.ammo[Tool.arc] = 8
  let seq = 0
  function send(buttons: number[], yaw = degrees(-90)) {
    const commands = buttons.map(buttons => press({ seq: ++seq, buttons, yaw }))
    game.input('p0', packInput({ epoch: 1, tick: w.tick & ~1, mask: 0, commands }), 0)
  }
  send(Array(count).fill(Button.alt))
  game.tick(601); game.tick(602)
  assert.ok(r.tether)
  return { game, w, r, send }
}

test('six missing commands can continue a pull at the usual cost, the seventh ends it', () => {
  const a = tether(2), b = tether(8)
  for (let t = 603; t <= 608; t++) {
    a.game.tick(t); b.game.tick(t)
    assert.ok(a.r.tether)
    assert.deepEqual(a.r, b.r)
  }
  a.game.tick(609)
  assert.equal(a.r.tether, false)
  a.send([Button.alt, Button.alt])
  a.game.tick(610)
  assert.equal(a.r.tether, true)
  assert.ok(a.w.events.some(e => e.type === 'tether' && e.on && e.seq === 3))
  a.game.tick(611)
  assert.ok(!a.w.events.some(e => e.type === 'tether'))
  a.game.dispose(); b.game.dispose()
})

test('a guessed step still checks reach, sight, ammunition and the tool in hand', () => {
  for (const reason of ['far', 'wall', 'empty', 'swap']) {
    const { game, r, w, send } = tether(2)
    if (reason === 'far') r.tetherX = 120
    if (reason === 'wall') r.tetherX = 23
    if (reason === 'empty') r.ammo[Tool.arc] = 0
    if (reason === 'swap') r.tool = r.toolNext = Tool.riveter
    for (let t = 603; t <= 608; t++) {
      game.tick(t)
      assert.equal(r.tether, false, reason)
      assert.ok(!w.events.some(e => e.type === 'fire' || e.type === 'dry' || (e.type === 'tether' && e.on)))
    }
    game.tick(609)
    send([Button.alt, Button.alt])
    game.tick(610)
    assert.equal(r.tether, false, reason)
    game.dispose()
  }
})

test('a real release ends the pull at once and a resumed grab uses the new aim', () => {
  for (const steps of [0, 1, 6, 7, 14]) {
    const { game, w, r, send } = tether(2)
    for (let i = 0; i < steps; i++) game.tick(w.tick + 1)
    if (steps <= 6) {
      send([0, Button.alt])
      game.tick(w.tick + 1)
      assert.equal(r.tether, false)
      game.tick(w.tick + 1)
      assert.equal(r.tether, true)
    } else {
      send([Button.alt, Button.alt], 0)
      game.tick(w.tick + 1)
      assert.equal(r.tether, false)
      assert.ok(w.events.some(e => e.type === 'dry'))
      game.tick(w.tick + 1)
      assert.ok(!w.events.some(e => e.type === 'dry'))
    }
    game.dispose()
  }
})
