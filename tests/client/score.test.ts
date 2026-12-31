// The score at the top of the screen, for whoever plays alone against everybody.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createScore } from '../../src/hud/score.ts'
import { Page } from './page.ts'

test('Nobody has a place before the first point, and whoever shares one reads that', () => {
  const slots = ['Me', 'Flint', 'Ash'].map((name, i) => ({ id: name, name, team: -1, bot: i > 0 }))
  const root = new Page(), score = createScore(root as never, { slots, self: 0, colors: ['#888', '#c33', '#3c3'], teamNames: [] } as never)
  const label = (points: number[], practice = false) => {
    score.update({ score: { goal: 20 }, points, teamPoints: [], state: {}, tick: 0, phase: 'live', practice, overAt: 0 } as never)
    return root.all('own')[0]!.children[0]!.textContent
  }
  assert.deepEqual([[0, 0, 0], [3, 0, 0], [3, 3, 0], [3, 5, 3], [0, 5, 0], [3, 5, 1], [3, 5, 5]].map(points => label(points)),
    ['You', 'You, 1st', 'You, tied 1st', 'You, tied 2nd', 'You, tied 2nd', 'You, 2nd', 'You, 3rd'])
  assert.equal(label([3, 5, 5], true), 'You')
})
