// The mouse turns less through the scope. Which counts that holds for belongs to the steps of the game, never to the moment at which a picture comes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCamera } from '../../src/client/camera.ts'
import { Input } from '../../src/client/input.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient } from '../../src/net/client.ts'
import { ANGLE_STEPS } from '../../src/sim/math.ts'
import { TICK, tools } from '../../src/sim/tuning.ts'
import { Tool } from '../../src/sim/types.ts'
import { play } from '../net/links.ts'
import { match } from '../net/match.ts'
import { course } from '../sim/yard.ts'

const ms = (tick: number) => tick * 1000 / TICK
/** Degrees to the right from one yaw to another. */
const right = (from: number, to: number) => ((from - to + 1.5 * ANGLE_STEPS) % ANGLE_STEPS - ANGLE_STEPS / 2) / ANGLE_STEPS * 360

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
  return right(before, yaw)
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

/** Falls off the edge while looking through the scope, and turns while only the own computer believes in the death. With `saved` the host catches the runner just above the depth where they would die. */
function fall(saved: boolean) {
  const preferences = readPreferences({ alt: 'Mouse2', sensitivity: 1.25, zoomSensitivity: 1, fov: 100 })
  const input = new Input(preferences), camera = createCamera(0), { floor } = course.level
  const seen = { guessed: 0, turned: NaN, frame: [] as number[], view: [] as number[], after: [] as number[], dead: 1 }
  let before = NaN
  play({
    map: course, steps: 1100, paths: [{ rtt: 90 }], input: () => input,
    afterTick(w) {
      const [r] = w.runners
      if (w.tick === 560) Object.assign(r, { tool: Tool.plumbline, toolNext: Tool.plumbline, owned: 31, ammo: [0, 9, 9, 9, 6], toolWait: 0 })
      if (w.tick === 600) Object.assign(r, { x: 59, y: 0, z: -6, vy: 0 })
      if (w.tick > 600 && w.tick < 700 && r.x < 62) r.vx = 8
      if (saved && w.tick > 600 && r.y < floor + 0.3) { r.vy = 6; r.y = floor + 1 }
    },
    picture(_, frame, tick) {
      if (tick === 570) input.press(ms(tick), 'Mouse2', true)
      const view = camera.update(frame, input.aim(), preferences)
      if (tick <= 620) return
      if (!frame.self.alive && frame.authorityAlive) {
        seen.frame.push(frame.zoom); seen.view.push(view.zoom)
        if (!seen.guessed++) { before = input.aim().yaw; input.turn(ms(tick) + 1, 100, 0) }
        else if (seen.guessed === 4) seen.turned = right(before, input.aim().yaw)
      } else if (seen.guessed && frame.self.alive) seen.after.push(frame.zoom)
      else if (!frame.authorityAlive) seen.dead = frame.zoom
    },
  })
  return seen
}

test('a death that only the own computer believes in leaves the scope to the mouse and to the picture', () => {
  for (const saved of [false, true]) {
    const s = fall(saved), { zoom } = tools.plumbline.alt
    assert.ok(s.guessed >= 4, `guessed for ${s.guessed} pictures`)
    assert.ok(Math.abs(s.turned - 1.248) < 0.001, `saved ${saved}: ${s.turned}`)
    assert.ok(s.frame.every(z => z === zoom) && s.view.every(z => Math.abs(z - zoom) < 0.01), `${s.frame} and ${s.view}`)
    // Somebody who was saved looks on through the scope, and the dead have none.
    if (saved) assert.ok(s.after.length > 10 && s.after.every(z => z === zoom), String(s.after))
    else assert.equal(s.dead, 1)
  }
})
