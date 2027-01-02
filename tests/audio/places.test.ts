// A sound without a place is the listener's own. Others step out of the picture between an event and its news, so this runs real matches with bots
// through the real host and the real client, and looks at every sound.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sim } from '../../maps/heliostat/sim.ts'
import { createHearing, type HearingView, type Params } from '../../src/audio/index.ts'
import { createBots } from '../../src/bots/index.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createClient } from '../../src/net/client.ts'
import { createRandom } from '../../src/sim/random.ts'
import { idle } from '../../src/sim/runner.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { readNav } from '../../tools/play/maps.ts'
import { match } from '../net/match.ts'

/** What tells the player about the own shots and hands. */
const own = /^(confirm|head|eliminate|feat\..*|rush|.*\.ready|plumbline\.alt|piledriver\.alt)$/

for (const [fps, loss] of [[20, 0], [60, .05]]) test(`nobody else sounds without a place, at ${fps} pictures a second with ${loss * 100}% loss`, t => {
  const m = match(1, sim.id), nav = readNav(sim.id)!, random = createRandom(5), rtt = 100, packets: { at: number; run: () => void }[] = []
  m.gameSettings = { bots: 7, botSkill: 'hard' }
  let now = 0, unseen = 0, placed = 0
  const post = (run: () => void) => { if (random() >= loss) packets.push({ at: now + rtt / 2, run }) }
  const game: ArenaAuthority = new ArenaAuthority(sim, m, { send(data) { post(() => client.receive(data, now)) }, update() {}, finish() {} },
    (world, options) => createBots(world, { ...options, nav }))
  const client = createClient({ match: m, selfId: 'p0', map: sim, send: data => post(() => game.input('p0', data, rtt)) })
  const pilot = createBots(game.world, { slots: [0], skill: ['hard'], random: createRandom(9), nav })
  let command = idle(1, 0, 0)
  const ears: HearingView = { self: 0, runners: [] }
  function check(id: string, params?: Params) {
    if (params?.position) {
      placed++
      assert.ok(Number.isFinite(params.position.x + params.position.y + params.position.z), id)
    } else assert.ok(params?.owner === 0 || own.test(id), `${id} of runner ${params?.owner} at step ${game.world.tick}`)
  }
  const hearing = createHearing({ play: check, loop(id, params) { check(id, params); return { update(next) { check(id, next) }, stop() {} } } })
  // Any change of the game gives another match, so it goes on until somebody shot who had left the picture. Only slow pictures skip the one that still has them.
  const slow = fps < 30
  for (let tick = 1, picture = 1, before = 0; now < 70e3 || slow && !unseen && now < 300e3;) {
    now = Math.min(tick * 1000 / TICK, picture * 1000 / fps)
    packets.sort((a, b) => a.at - b.at)
    while (packets.length && packets[0].at <= now) packets.shift()!.run()
    if (now === tick * 1000 / TICK) { game.tick(tick++); command = pilot.command(0) ?? command }
    if (now < picture * 1000 / fps - 1e-9) continue
    picture++
    const f = client.frame(now, { take: () => command })
    if (!f) continue
    Object.assign(ears, { body: f.self, runners: f.runners, items: f.items, projectiles: f.projectiles, space: f.space, tick: f.tick, news: f.net.serverTick,
      ear: { x: f.self.x, y: f.self.y + f.self.eye, z: f.self.z } })
    for (const cue of f.cues) hearing.cue(cue, ears)
    for (const event of f.events) {
      if (event.type === 'fire' && !f.runners.some(r => r.slot === event.slot)) unseen++
      hearing.hear(event, ears)
    }
    hearing.frame(ears, (now - before) / 1000)
    before = now
  }
  client.dispose(); game.dispose()
  assert.ok(placed > 1000 && (unseen > 0 || !slow), `${placed} sounds with a place, ${unseen} shots of somebody who had left the picture, ${now / 1000} s`)
  t.diagnostic(`${placed} sounds with a place, ${unseen} shots of somebody who had left the picture, ${now / 1000} s`)
})
