// A player who is cut off keeps a living picture that nobody confirms. The sign for that has to come soon, and never on a line that only is slow or rough.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cutOff } from '../../src/net/client.ts'
import { idle } from '../../src/sim/runner.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { course } from '../sim/yard.ts'
import { play } from './links.ts'

/** The steps at which each player would see the sign. */
function signs(paths: Parameters<typeof play>[0]['paths']) {
  const seen = paths.map(() => [] as number[])
  play({ map: course, steps: 10 * TICK, paths, input: () => ({ take: () => idle(1, 0, 0) }), picture(i, frame, tick) { if (tick > TICK && cutOff(frame.net)) seen[i].push(tick) } })
  return seen
}

test('A second of silence shows after half of it, and is over with the first word', () => {
  const paths = [20, 60, 180].map(rtt => ({ rtt, stall: 'drop' as const }))
  signs(paths).forEach((seen, i) => {
    const { rtt } = paths[i], from = seen[0] / TICK, to = seen.at(-1)! / TICK
    // What was on its way counts as well.
    assert.ok(from > 6.5 - rtt / 1000 - 0.06 && from < 6.56, `${rtt} ms: from ${from}`)
    assert.ok(to > 6.98 && to < 7 + rtt / 1000 + 0.06, `${rtt} ms: to ${to}`)
  })
})

test('A slow, rough or uneven line shows no sign', () => {
  const paths = [{ rtt: 5 }, { rtt: 180, jitter: 40, loss: 0.05 }, { rtt: 300, jitter: 30, loss: 0.02, duplicate: 0.02 }, { rtt: 90, loss: 0.1, every: 4 }, { rtt: 60, drift: 0.0002 }]
  assert.deepEqual(signs(paths).map(seen => seen.length), [0, 0, 0, 0, 0])
})
