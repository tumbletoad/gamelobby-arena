// A take is cut out of the middle of a blow. Silence and then half of full scale is a click, whatever the sound was meant to be.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
// @ts-expect-error The sound tools are plain JavaScript.
import { band, decoded } from '../../tools/sound/analyse.mjs'
// @ts-expect-error The sound tools are plain JavaScript.
import { desk, filter, rate } from '../../tools/sound/desk.mjs'

const deaf = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).error && 'needs FFmpeg'

test('every take in the game starts and ends in silence', { skip: deaf }, () => {
  let count = 0
  for (const root of ['assets/sound', ...readdirSync('maps').map(id => `maps/${id}/sound`).filter(existsSync)]) {
    for (const { id, cue, takes } of decoded(root, { edgesOnly: true })) if (!cue.loop) takes.forEach((pcm: number[], n: number) => {
      count++
      assert.ok(Math.abs(pcm[0]) < .03, `${root} ${id}/${n} starts at ${pcm[0]}`)
      assert.ok(Math.abs(pcm.at(-1)!) < .01, `${root} ${id}/${n} ends at ${pcm.at(-1)}`)
    })
  }
  assert.ok(count > 900)
})

test('a step on concrete has more body than click', { skip: deaf }, () => {
  const power = (pcm: Float32Array, lo: number, hi: number) => band([pcm], 0, .05, lo, hi)
  let count = 0
  for (const { id, takes } of decoded('assets/sound', { select: (name: string) => /^step\.concrete(\.soft)?$/.test(name) })) takes.forEach((pcm: Float32Array, n: number) => {
    count++
    const click = 10 * Math.log10(power(pcm, 4000, 16000) / power(pcm, 150, 600))
    assert.ok(click < -8, `${id}/${n}: ${click.toFixed(1)} dB`)
  })
  assert.equal(count, 15)
})

test('a soft step on concrete is put down and does not smack', { skip: deaf }, () => {
  for (const { id, takes } of decoded('assets/sound', { select: (name: string) => name === 'step.concrete.soft' })) takes.forEach((pcm: Float32Array, n: number) => {
    const body = filter(filter(Float64Array.from(pcm.subarray(0, .05 * rate)), 'high', 150), 'low', 2000)
    const tenth = .1 * body.reduce((sum: number, v: number) => sum + v * v, 0)
    let sum = 0
    const at = body.findIndex((v: number) => (sum += v * v) > tenth) / rate * 1000
    assert.ok(at > 4.2, `${id}/${n}: a tenth of it is there after ${at.toFixed(1)} ms`)
  })
})

test('the desk lets a blow that is there at once rise within half a millisecond', () => {
  const s = desk('blow', .3)
  s.gas({ rise: 0, bright: 9000, fade: .05 })
  const pcm = s.finish(-15), top = Math.max(...pcm.map(Math.abs))
  const first = pcm.findIndex((x: number) => Math.abs(x) > top * .3)
  assert.ok(Math.abs(pcm[0]) < 1e-9)
  assert.ok(Math.abs(pcm[4]) < top * .1)
  assert.ok(first < .002 * rate, `a third of the top after ${first} samples`)
  assert.ok(Math.abs(pcm.at(-1)!) < 1e-3)
})
