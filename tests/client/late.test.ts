// Whoever comes back too late for a start waits like somebody who went down, though they had no life in this round. The notice must not make one up.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCamera } from '../../src/client/camera.ts'
import { Input } from '../../src/client/input.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { createSteady } from '../../src/client/steady.ts'
import { createHud } from '../../src/hud/index.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient, type Client } from '../../src/net/client.ts'
import { steps, TICK } from '../../src/sim/tuning.ts'
import { match } from '../net/match.ts'
import { course } from '../sim/yard.ts'
import { Page } from './page.ts'

const preferences = readPreferences({}), m = match(2), colors = ['#888', '#c33'], slots = m.players.map(({ id, name }) => ({ id, name, team: -1, bot: false }))

/** A page of the first player. Every picture is made as `picture` in game.ts makes it. */
function page() {
  const root = new Page(), hud = createHud(root as never, { slots: slots as never, self: 0, colors, teamNames: [], preferences, sound: true })
  const input = new Input(preferences), camera = createCamera(0), steady = createSteady()
  return (client: Client, now: number) => {
    const frame = client.frame(now, input)
    if (!frame) return null
    const shown = steady(frame)
    for (const event of frame.events) { camera.event(event, true); hud.event(event, camera.seen(shown)) }
    camera.update(frame, input.aim(), preferences)
    hud.watch(camera.watching, camera.watching >= 0 && camera.choices(frame).length > 1)
    hud.update(shown, 0, false, { fps: 60, gpu: 0, backend: '', picture: true })
    const box = root.all('death')[0]!
    return { alive: shown.self.alive, notice: box.is('hidden') ? '' : box.textContent.trim() }
  }
}

for (const where of ['on a new page', 'on the same page']) for (const [wait, words] of [[steps(600), 'You return next round'], [0, 'You return in a moment']] as const) test(`Whoever comes back ${where} and waits reads "${words}"`, () => {
  let client: Client | undefined, draw = page(), seen: string[] = []
  const host = new ArenaAuthority(course, m, { send(data, id) { if (id === 'p0') client?.receive(data, now()) }, update() {}, finish() {} }), { world } = host, [me, other] = world.runners
  const now = () => world.tick * 1000 / TICK, open = () => createClient({ map: course, match: m, selfId: 'p0', send: data => host.input('p0', data, 40) })
  const run = (count: number) => {
    seen = []
    for (let i = 0; i < count; i++) {
      host.tick(world.tick + 1)
      const picture = client && world.tick % 2 === 0 ? draw(client, now()) : null
      if (picture && !picture.alive && !seen.includes(picture.notice)) seen.push(picture.notice)
      if (picture?.alive) assert.equal(picture.notice, '')
    }
    return seen
  }
  // Only what happens within a step has a word.
  let end: (() => void) | undefined
  world.rules.step = () => { end?.(); end = undefined }
  client = open()
  run(world.liveFrom + 10)
  // An earlier life ended by the other one. Nothing of it may come back.
  end = () => world.kill(me!, other!, 'arc')
  assert.deepEqual(run(TICK), [`Taken out by ${m.players[1]!.name} Arc`])
  run(2 * TICK)
  assert.ok(me!.alive)
  host.disconnect('p0'); client = undefined
  if (wait) world.rules.respawn = () => wait
  world.kill(me!, null, 'machine'); run(TICK)
  host.reconnect('p0'); client = open()
  if (where === 'on a new page') draw = page()
  assert.deepEqual(run(TICK), [words])
  if (wait) return
  run(2 * TICK)
  assert.ok(me!.alive)
  world.kill(me!, null, 'fall')
  assert.deepEqual(run(TICK), [words], 'a death whose word is lost')
  run(2 * TICK)
  end = () => world.kill(me!, null, 'fall')
  assert.deepEqual(run(TICK), ['You fell'], 'a death with its word')
})
