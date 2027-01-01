// The mouse turns less through the scope. Which counts that holds for belongs to the steps of the game, never to the moment at which a picture comes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Input } from '../../src/client/input.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient } from '../../src/net/client.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { Tool } from '../../src/sim/types.ts'
import { match } from '../net/match.ts'
import { course } from '../sim/yard.ts'

const ms = (tick: number) => tick * 1000 / TICK

/** Plays with the Plumbline, then lets the hand do something from a moment on, with pictures at these milliseconds after it. Returns the degrees turned to the right. */
function turned(pictures: number[], hand: (input: Input, at: number) => void): number {
  const input = new Input(readPreferences({ alt: 'Mouse2', sensitivity: 1.25, zoomSensitivity: 1, fov: 100 }))
  let down: Uint8Array[] = []
  const game = new ArenaAuthority(course, match(1), { update() {}, finish() {}, send(data) { down.push(data) } })
  const client = createClient({ map: course, match: match(1), selfId: 'p0', send(data) { game.input('p0', data, 0) } })
  const start = 600
  for (let t = 1; t <= start; t++) {
    if (t === 560) Object.assign(game.world.runners[0]!, { tool: Tool.plumbline, toolNext: Tool.plumbline, owned: 31, ammo: [0, 9, 9, 9, 6], toolWait: 0 })
    game.tick(t)
    for (const data of down.splice(0)) client.receive(data, ms(t))
    client.frame(ms(t), input)
  }
  down = []
  const before = input.aim().yaw
  hand(input, ms(start))
  for (const at of pictures) client.frame(ms(start) + at, input)
  const { yaw } = input.aim()
  game.dispose(); client.dispose()
  return ((before - yaw + 1.5 * ANGLE_STEPS) % ANGLE_STEPS - ANGLE_STEPS / 2) / ANGLE_STEPS * 360
}

test('counts after the press of the scope turn as through the scope, whether a picture came between them or not', () => {
  const hand = (input: Input, at: number) => { input.press(at + 1, 'Mouse2', true); input.turn(at + 11, 100, 0) }
  for (const pictures of [[8.4, 20], [12, 20], [20], [60], [2, 4, 8.4, 9, 12, 17, 20]]) {
    const degrees = turned(pictures, hand)
    assert.ok(Math.abs(degrees - 1.248) < 0.001, `${pictures}: ${degrees}`)
  }
})

test('a look through the scope that begins and ends within one late picture counts step by step', () => {
  const hand = (input: Input, at: number) => {
    input.turn(at + 2, 100, 0)
    input.press(at + 10, 'Mouse2', true); input.turn(at + 20, 100, 0)
    input.press(at + 30, 'Mouse2', false); input.turn(at + 40, 100, 0)
  }
  const often = turned([8, 16, 24, 32, 40, 48, 60], hand)
  assert.ok(Math.abs(often - 2 * 2.75 - 1.248) < 0.001, String(often))
  for (const pictures of [[60], [25, 60], [33, 35, 60]]) {
    const degrees = turned(pictures, hand)
    assert.ok(Math.abs(degrees - often) < 0.001, `${pictures}: ${degrees}`)
  }
})
