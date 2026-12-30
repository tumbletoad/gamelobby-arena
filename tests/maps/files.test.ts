import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
// @ts-expect-error The build scripts are plain JavaScript.
import { derived, root } from '../../tools/maps.mjs'

test('game.json, src/maps.ts and the table in README.md follow from the folders in maps/', () => {
  for (const [path, text] of Object.entries(derived().files)) {
    assert.equal(readFileSync(root + path, 'utf8'), text, `${path} is out of date. Run: node tools/map.mjs make <id>`)
  }
})
