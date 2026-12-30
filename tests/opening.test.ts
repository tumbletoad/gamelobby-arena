import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Game, protectOpening} from '../src/game.ts'
import {neutral} from '../src/network.ts'

test('opening protection absorbs an early shot and ends when the player returns fire', () => {
  const match = new Game({
    id: 'opening', mode: 'ffa', hostId: 'host',
    players: ['host', 'guest'].map(id => ({id, name: id, team: null})),
  })
  protectOpening(match.state)
  const [host, guest] = match.state.players
  assert.ok(host.invuln > 0 && guest.invuln === host.invuln)
  match.tick([{...neutral(host), fire: true}, neutral(guest)])
  assert.equal(guest.shield, 100)
  assert.equal(host.invuln, 0)
  match.tick([neutral(host), {...neutral(guest), fire: true}])
  assert.equal(guest.invuln, 0)
  assert.equal(host.shield, 80)
})
