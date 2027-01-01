import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Nav } from '../../src/bots/nav.ts'
import { unvisited } from '../../tools/play/floors.ts'
import { loadMap, readNav } from '../../tools/play/maps.ts'
import { verdict } from '../../tools/play/report.ts'
// @ts-expect-error The build scripts are plain JavaScript.
import { unlit } from '../../tools/maps.mjs'

const good = { minutes: 5, life: 15, firstEnemy: 2, early: 0, quiet: 0.05, stuck: 0.01, turned: 0.4, better: 1, side: 0.5 }

test('a material of three.js that would draw black is named with its line', () => {
  const sample = `const a = new THREE.MeshBasicMaterial()
const b = new THREE.MeshStandardNodeMaterial({ color: 'red' })
const c = engine.materials.lit({ color: 'red' })
`
  const found = unlit(['kit-test.ts'], () => sample) as string[]
  assert.equal(found.length, 1)
  assert.match(found[0], /kit-test\.ts:2 makes a MeshStandardNodeMaterial/)
})

test('the judgement on many rounds names what is off and what is not known', () => {
  assert.ok(verdict(good, 20, 'expert').every(line => line.startsWith('Good')))
  const off = verdict({ ...good, life: 5, turned: 0, better: 0.5, side: 0.01 }, 20, 'expert').filter(line => line.startsWith('Look at'))
  assert.equal(off.length, 4)
  assert.equal(verdict({ ...good, turned: null, better: null, side: null }, 5, 'hard').filter(line => /^(Unknown|Careful)/.test(line)).length, 3)
})

test('the tops of outer walls are no ground that somebody should visit', async () => {
  const { level } = await loadMap('starter'), highest = Math.max(...level.spawns.map(s => s.at[1])), nobody = unvisited(level, new Nav(readNav('starter')!), [])
  assert.equal(nobody.share, 1)
  assert.ok(nobody.lumps.length > 0 && nobody.lumps.every(l => l.y < highest + 4))
})
