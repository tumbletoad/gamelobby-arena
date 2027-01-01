import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Color, Vector3 } from 'three/webgpu'
import { runnerState, strike } from '../../src/render/material/runner.ts'

const left = new Vector3(-0.3, 1.2, 0), right = new Vector3(0.3, 1.3, 0)

test('A second hit on the shield from the other side starts its own answer, and the first goes on where it is', () => {
  const state = runnerState(new Color())
  strike(state, left, 16)
  state.hitAge = 0.05
  const { hitPower } = state
  strike(state, right, 100)
  assert.deepEqual([state.hit.x, state.hitAge, state.hitPower], [right.x, 0, 1])
  assert.deepEqual([state.earlier[0]!.at.x, state.earlier[0]!.age, state.earlier[0]!.power], [left.x, 0.05, hitPower])
  state.hitAge = state.earlier[0]!.age = 0.1
  strike(state, left, 16)
  assert.deepEqual(state.earlier.slice(0, 2).map(hit => hit.at.x), [right.x, left.x])
})

test('Pellets that land together make one strong hit, and two shots from two sides at the same moment stay two', () => {
  const state = runnerState(new Color())
  for (let i = 0; i < 3; i++) strike(state, left, 20)
  assert.equal(state.hitPower, 1)
  assert.equal(state.earlier[0]!.power, 0)
  strike(state, right, 16)
  assert.equal(state.earlier[0]!.power, 1)
  assert.equal(state.hitPower, 0.55)
})
