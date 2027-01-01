// The arms of the first person. They stand more than a metre from the trunk that they were weighted with, so the smallest share of it tears them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.ts'

test('the sleeves of the own arms hang on nothing but the arm from above the elbow to the hand', async () => {
  const { source, shapes } = await load('arms'), names = source.bones.map(b => b.name), astray: string[] = []
  const own = names.map(name => !/^(root|hips|pelvis|spine|chest|neck|head|clavicle|pauldron|skirt|thigh|knee|shin|foot|toe)/.test(name)), fore = names.map(name => /^fore/.test(name))
  let elbow = 0
  for (const { at, joints, weights } of shapes) for (let i = 0; i < at.length / 3; i++) {
    const share = (some: boolean[]) => [0, 1, 2, 3].reduce((sum, k) => sum + (some[joints[i * 4 + k]] ? weights[i * 4 + k] : 0), 0)
    if (!share(fore)) continue
    elbow++
    if (share(own) < 0.9995) astray.push(`${[0, 1, 2].map(k => at[i * 3 + k].toFixed(2)).join(', ')} by ${((1 - share(own)) * 100).toFixed(1)}%`)
  }
  assert.ok(elbow > 500, `${elbow} vertices around the elbows`)
  assert.equal(astray.length, 0, `${astray.length} vertices hang on the trunk, for example at ${astray.slice(0, 5).join('; ')}`)
})
