import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test, type TestContext } from 'node:test'
// @ts-expect-error The sound tools are plain JavaScript.
import { allow, download } from '../../tools/sound/fetch.mjs'

const clip = 'https://huggingface.co/clip.wav', sources: Record<string, { url?: string }> = JSON.parse(readFileSync('tools/sound/layers/index.json', 'utf8')).sources

/** Answers each address from `replies`, and returns what was asked. No request leaves the computer. */
function answer(t: TestContext, replies: Record<string, () => Response>) {
  const asked: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(options.redirect, 'manual')
    asked.push(url)
    return replies[url]()
  })
  return asked
}
const sent = (location: string) => () => new Response(null, { status: 302, headers: { location } })

test('a recording has an address only on a host that lets programs download', () => {
  for (const [id, { url }] of Object.entries(sources)) {
    // Only these two have none. They leave together with their layers.
    if (url === undefined) assert.ok(['firearm', 'metalsteps'].includes(id), id)
    else assert.doesNotThrow(() => allow(url), id)
  }
  for (const url of ['https://opengameart.org/a.7z', 'https://bigsoundbank.com/a.wav', 'http://huggingface.co/a.wav', 'https://huggingface.co.example.org/a.wav', 'https://huggingface.co@example.org/a.wav'])
    assert.throws(() => allow(url), /Nothing is fetched from/, url)
})

test('a recording is followed to the store of its own host', async t => {
  const store = 'https://us.aws.cdn.hf.co/clip'
  const asked = answer(t, { [clip]: sent(store), [store]: () => new Response('sound') })
  assert.equal(String(await download(clip)), 'sound')
  assert.deepEqual(asked, [clip, store])
})

test('a redirect to another host is refused before that host is asked', async t => {
  for (const other of ['https://opengameart.org/clip.wav', '//example.org/clip.wav', 'http://huggingface.co/clip.wav']) {
    t.mock.restoreAll()
    const asked = answer(t, { [clip]: sent(other) })
    await assert.rejects(download(clip), /Nothing is fetched from/, other)
    assert.deepEqual(asked, [clip], other)
  }
})

test('an address on another host is never asked, and an endless redirect ends', async t => {
  const asked = answer(t, { [clip]: sent(clip) })
  await assert.rejects(download('https://opengameart.org/clip.wav'), /Nothing is fetched from/)
  assert.deepEqual(asked, [])
  await assert.rejects(download(clip), /too often/)
  assert.equal(asked.length, 5)
})
