import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAuthority, createHeadlessClient, createMotionProbe } from '../../src/authority.ts'
import type { ArenaAuthority } from '../../src/net/authority.ts'
import type { Motion } from '../../src/net/probe.ts'
import { createRandom } from '../../src/sim/random.ts'
import { match } from './match.ts'

for (const id of ['sluice', 'heliostat', 'counterweight']) test(`a probe reads from its packets where its own runner is, also with losses and after a return: ${id}`, () => {
  const m = match(2, id), random = createRandom(7), was = new Map<string, { x: number; z: number; alive: boolean; live: boolean }>()
  if (id === 'counterweight') m.mapSettings = { rounds: 5 }
  const probes = m.players.map(p => createMotionProbe(m, p.id)), seen: Motion[][] = [[], []]
  let sent = 0
  const game = createAuthority(m, {
    send(data, to) {
      const i = m.players.findIndex(p => p.id === to)
      // The second seat loses every tenth packet, for the probe and the player alike.
      if (i === 1 && random() < .1) return
      sent++
      const copy = data.slice(), sample = probes[i](data)
      assert.deepEqual(data, copy)
      assert.equal(probes[i](data), null, 'a repeat tells nothing new')
      if (sample) seen[i].push(sample)
      clients[i].receive(data, now * 1000 / 120)
    },
    update() {}, finish() {},
  }) as ArenaAuthority
  const clients = m.players.map(({ id }) => createHeadlessClient(m, id, data => game.input(id, data, 0)))
  let now = 0
  for (now = 1; now <= 1500; now++) {
    if (now === 900) game.disconnect('p1')
    if (now === 960) game.reconnect('p1')
    game.tick(now)
    for (const r of game.world.runners) was.set(`${r.slot} ${now}`, { x: r.x, z: r.z, alive: r.alive, live: now > game.world.liveFrom && !game.world.overAt })
    if (now % 2 === 0) clients.forEach((c, i) => { if (i === 0 || now < 900 || now >= 960) c.frame(now * 1000 / 120) })
  }
  assert.ok(sent > 1000)
  seen.forEach((samples, i) => {
    assert.ok(samples.length > 500, `${samples.length} samples`)
    for (const s of samples) {
      const r = was.get(`${i} ${s.tick}`)!
      assert.deepEqual([s.alive, s.live], [r.alive, r.live])
      if (r.alive) assert.ok(Math.abs(s.x - r.x) < .002 && Math.abs(s.z - r.z) < .002, `${s.tick}: ${s.x} ${s.z}, really ${r.x} ${r.z}`)
    }
    assert.ok(samples.every((s, k) => !k || s.tick > samples[k - 1].tick))
    assert.ok(!samples[0].live && samples.at(-1)!.ack > 0)
    // A new round can put them back at their start in the last step.
    assert.ok(samples.some(s => Math.hypot(s.x - samples[0].x, s.z - samples[0].z) > 5))
  })
  for (const bytes of [new Uint8Array(), new Uint8Array([1, 2, 3]), new Uint8Array(2000)]) assert.equal(probes[0](bytes), null)
  for (const c of clients) c.dispose()
  game.dispose()
})
