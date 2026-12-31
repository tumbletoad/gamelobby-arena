import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCamera } from '../../src/client/camera.ts'
import { Input } from '../../src/client/input.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import { createClient } from '../../src/net/client.ts'
import { capture, packSnapshot } from '../../src/net/snapshot.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { match } from '../net/match.ts'
import { course, put, start } from '../sim/yard.ts'
import { Page } from './page.ts'

function gap() {
  const world = start([-1, -1, -1])
  const self = put(world, 0, -12, 0, 0, { grounded: true })
  put(world, 1, -10, 0, -6)
  put(world, 2, 12, 0, -6)
  const client = createClient({ map: course, match: match(3), selfId: 'p0', send() {} })
  const preferences = readPreferences({ sensitivity: 1, zoomSensitivity: 100, fov: 100, volume: 50, motion: true })
  const root = new Page(), input = new Input(preferences), camera = createCamera(0)
  const hud = createHud(root as never, { slots: client.slots, self: 0, colors: ['#888', '#c33', '#3c3'], teamNames: [], preferences, sound: true })
  function receive(tick: number, epoch: number, attacker?: number) {
    world.tick = tick
    const s = capture(world)
    s.epoch = epoch
    s.visible = 7
    if (attacker !== undefined) s.notices.push({ id: 1, retry: 0, event: {
      type: 'death', slot: 0, tick, attacker, cause: 'charge', vx: 0, vy: 0, vz: 0, feat: null, run: 0,
    } })
    client.receive(packSnapshot(s, 0, world.rules.fields), tick * 1000 / TICK)
  }
  function picture() {
    const frame = client.frame(world.tick * 1000 / TICK, input)!
    if (frame.missedLife) { camera.forgetDeath(frame); hud.forgetDeath() }
    for (const e of frame.events) camera.event(e, true)
    const view = camera.update(frame, input.aim(), preferences), seen = camera.seen(frame)
    for (const e of frame.events) hud.event(e, seen)
    hud.watch(camera.watching, false)
    hud.update(frame, 0, false, { fps: 60, gpu: 0, backend: '', picture: true })
    return { frame, x: view.x, y: view.y, label: root.all('death')[0]!.textContent, watching: camera.watching }
  }
  receive(100, 1)
  picture()
  Object.assign(self, { alive: false, health: 0, respawnLeft: 220 })
  world.tally[0].deaths = 1
  receive(102, 1, 1)
  const first = picture()
  assert.match(first.label, /Taken out by.*Runner 1/)
  assert.ok(first.x < -11)
  return { world, self, camera, receive, picture, first }
}

for (const change of ['tally', 'round', 'fall', 'undrawn'] as const) test('a return between two deaths clears the old view and name, by ' + change, () => {
  const { world, self, receive, picture } = gap()
  if (change === 'undrawn') {
    put(world, 0, 2, 0, 4)
    receive(350, 2)
  }
  if (change === 'round') world.liveFrom = 380
  else world.tally[0].deaths++
  Object.assign(self, { alive: false, health: 0, x: 12, y: change === 'fall' ? -21 : 0, z: 8, respawnLeft: 125 })
  receive(500, 3)
  const after = picture()
  assert.equal(after.label.trim(), 'You return in a moment')
  assert.ok(Math.abs(after.x - 12) < 1)
  assert.ok(after.y > world.map.level.floor)
  assert.equal(after.watching, -1)
  assert.ok(after.frame.missedLife)
  receive(502, 3)
  assert.ok(!picture().frame.missedLife, 'only once')
})

test('a new death message survives the reset even while watching another runner', () => {
  const { camera, world, self, first, receive, picture } = gap()
  camera.next(first.frame)
  assert.ok(camera.watching >= 0)
  self.x = 12
  world.tally[0].deaths++
  receive(500, 3, 2)
  const after = picture()
  assert.equal(after.watching, -1)
  assert.match(after.label, /Taken out by.*Runner 2/)
  assert.ok(Math.abs(after.x - 12) < 1)
})

test('the same death across a stream reset keeps its name and view', () => {
  const { receive, picture } = gap()
  receive(180, 2)
  const after = picture()
  assert.match(after.label, /Taken out by.*Runner 1/)
  assert.ok(after.x < -11)
  assert.ok(!after.frame.missedLife)
})
