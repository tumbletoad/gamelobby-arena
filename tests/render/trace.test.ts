import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Course } from '../../src/render/course.ts'
import { timed } from '../../src/render/trace.ts'

/** Time passes only here, and what the page says is kept. */
function watched(t: TestContext) {
  const said: string[] = []
  t.mock.timers.enable({ apis: ['setInterval'] })
  t.mock.method(console, 'warn', (text: string) => { said.push(text) })
  const job = () => { let end!: () => void, fail!: (error: Error) => void; const done = new Promise<void>((a, b) => { end = a; fail = b }); return { done, end, fail } }
  return { said, job, wait: (seconds: number) => { t.mock.timers.tick(seconds * 1000) } }
}

test('a start that stands still names what it waits for, once', async t => {
  const { said, job, wait } = watched(t), engine = job(), sound = job(), device = job()
  const all = [timed('engine', engine.done), timed('sound', sound.done)]
  wait(9)
  all.push(timed('device', device.done))
  wait(9)
  assert.deepEqual(said, [])
  wait(1)
  assert.deepEqual(said, ['Nothing got done for 10 s. Under way: engine for 19 s, sound for 19 s, device for 10 s'])
  wait(300)
  assert.equal(said.length, 1)
  sound.end()
  await all[1]
  assert.deepEqual(said.slice(1), ['It goes on after 310 s: sound'])
  wait(10)
  assert.equal(said[2], 'Nothing got done for 10 s. Under way: engine for 329 s, device for 320 s')
  engine.end(); device.fail(new Error('No device'))
  await all[0]
  await assert.rejects(all[2], /No device/)
  // With nothing under way nobody looks any more.
  const { length } = said
  wait(300)
  assert.equal(said.length, length)
})

test('a long part that goes on is no standstill', async t => {
  const { said, job, wait } = watched(t), { done, end } = job(), pipelines = timed('pipelines', done), course = new Course()
  for (let i = 1; i <= 20; i++) { wait(9); course.reach('programs', i, 20) }
  end()
  await pipelines
  assert.deepEqual(said, [])
})
