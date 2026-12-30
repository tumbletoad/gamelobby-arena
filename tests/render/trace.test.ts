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
  return { said, job, wait: (seconds: number) => { for (let i = 0; i < seconds; i += 5) t.mock.timers.tick(5000) } }
}

test('a start that stands still names what it waits for, once', async t => {
  const { said, job, wait } = watched(t), engine = job(), sound = job(), device = job()
  const all = [timed('engine', engine.done), timed('sound', sound.done)]
  wait(20)
  all.push(timed('device', device.done))
  wait(40)
  assert.deepEqual(said, [])
  wait(5)
  assert.deepEqual(said, ['Nothing got done for 45 s. Under way: engine for 65 s, sound for 65 s, device for 45 s'])
  wait(300)
  assert.equal(said.length, 1)
  sound.end()
  await all[1]
  assert.deepEqual(said.slice(1), ['It goes on after 345 s: sound'])
  wait(45)
  assert.equal(said[2], 'Nothing got done for 45 s. Under way: engine for 410 s, device for 390 s')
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
  for (let i = 1; i <= 20; i++) { wait(40); course.reach('programs', i, 20) }
  end()
  await pipelines
  assert.deepEqual(said, [])
})
