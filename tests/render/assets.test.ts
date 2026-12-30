import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Assets } from '../../src/render/assets.ts'

const loader = (name: string, seen: string[]) => async (path: string) => { seen.push(`${name} ${path}`); return new TextEncoder().encode('{}').buffer as ArrayBuffer }

test('surfaces come from the map and everything else from the core', async () => {
  const seen: string[] = [], assets = new Assets(loader('core', seen), loader('map', seen))
  await assets.data('surfaces/surfaces.json')
  await assets.data('tools/grips.json')
  assert.deepEqual(seen, ['map surfaces/surfaces.json', 'core tools/grips.json'])
  const alone: string[] = []
  await new Assets(loader('core', alone)).data('surfaces/surfaces.json')
  assert.deepEqual(alone, ['core surfaces/surfaces.json'])
})
