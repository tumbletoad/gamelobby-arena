import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '../../src/net/client.ts'
import { capture, packSnapshot } from '../../src/net/snapshot.ts'
import { idle } from '../../src/sim/runner.ts'
import { Button } from '../../src/sim/types.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { match } from '../net/match.ts'
import { course, put, start } from '../sim/yard.ts'

test('The same keys bring a runner along the same path at 60, 144 and 240 pictures a second, and on the host', () => {
  /** A run, a jump, a landing into a slide, a jump to the side, and a stop. */
  const keys = (i: number) => ({ ...idle(i), forward: i < 400 ? 1 : 0, right: i > 260 && i < 330 ? 1 : 0,
    buttons: (i > 50 && i < 62 || i > 260 && i < 270 ? Button.jump : 0) | (i > 120 && i < 250 ? Button.slide : 0) })
  for (const rate of [60, 144, 240]) {
    const host = start([-1]), runner = put(host, 0, 0, 0, 20)
    host.tick = 600
    let slid = 0, flew = 0
    // Without news from the host a client goes on for less than a second, so a new one takes over every 80 steps.
    for (let from = 0; from < 480; from += 80) {
      const client = createClient({ map: course, match: match(1), selfId: 'p0', send() {} })
      client.receive(packSnapshot({ ...capture(host), epoch: 1, visible: 1 }, 0, host.rules.fields), 0)
      let next = from
      const input = { take: () => keys(next++) }
      for (let picture = 1; picture <= 80 / TICK * rate; picture++) {
        const step = picture * TICK / rate, { self } = client.frame(picture * 1000 / rate, input)!
        if (step % 10) continue
        for (let i = 10; i; i--) host.step([keys(from + step - i)])
        assert.ok(Math.hypot(self.x - runner.x, self.y - runner.y, self.z - runner.z) < 1e-9, `${rate} pictures a second, step ${from + step}`)
        for (const k of ['vx', 'vy', 'vz', 'low', 'sliding', 'grounded', 'slideRest', 'jumpRest', 'hop'] as const) assert.equal(self[k], runner[k], `${k} at ${rate} pictures a second, step ${from + step}`)
        if (runner.sliding) slid++
        if (!runner.grounded) flew++
      }
      client.dispose()
    }
    assert.ok(slid > 5 && flew > 20, `${slid} ${flew}`)
  }
})
