import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { build } from 'esbuild'
// @ts-expect-error The build scripts are plain JavaScript.
import { bundle, derived, root } from '../../tools/maps.mjs'

test('game.json, src/maps.ts and the table in README.md follow from the folders in maps/', () => {
  for (const [path, text] of Object.entries(derived().files)) {
    assert.equal(readFileSync(root + path, 'utf8'), text, `${path} is out of date. Run: node tools/map.mjs make <id>`)
  }
})

test('A map packs its own files and, of the core, only what the packaging lends', async () => {
  // The packaging refuses such a map too, but nobody builds as often as they test. Its own list counts here.
  const lent = /\blent = new Set\((\[[^\]]+\])\)/.exec(readFileSync(root + 'tools/maps.mjs', 'utf8'))?.[1]
  assert.ok(lent, 'tools/maps.mjs names the files that it lends')
  const free: string[] = JSON.parse(lent.replaceAll("'", '"'))
  await Promise.all(derived().maps.map(async ({ id }: { id: string }) => {
    const { metafile } = await build({ ...bundle, metafile: true, entryPoints: [`maps/${id}/index.ts`], format: 'iife', write: false })
    assert.deepEqual(Object.keys(metafile!.inputs).filter(path => !path.startsWith(`maps/${id}/`) && !free.includes(path)), [], `${id} takes more of the core than types. Ask for it through the ViewKit`)
  }))
})
