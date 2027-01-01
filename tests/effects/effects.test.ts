import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Calm, SOFT, WEAK } from '../../src/render/effects/calm.ts'
import { Ring } from '../../src/render/effects/ring.ts'
import { corner, Tracks, type Follower, type Track } from '../../src/render/effects/tracks.ts'
import type { Projectile } from '../../src/sim/types.ts'
import { Button, Tool } from '../../src/sim/types.ts'
import { press, put, start } from '../sim/yard.ts'

const near = (a: number, b: number, by: number, say: string) => assert.ok(Math.abs(a - b) <= by, `${say}: ${a} instead of ${b}`)

test('A ring gives the oldest place away and tells what changed', () => {
  const ring = new Ring(4, 2)
  assert.deepEqual([1, 2, 3, 4, 5].map(until => ring.take(until)), [0, 1, 2, 3, 0])
  assert.equal(ring.until, 5)
  assert.deepEqual([ring.from, ring.to], [0, 4])
  ring.settled()
  ring.take(3)
  assert.deepEqual([ring.from, ring.to, ring.until], [1, 2, 5], 'a short life never shortens the others')
})

test('The corner of a bounce lies where both straight ways meet', () => {
  // Down from 3 m, then 2 m along the floor.
  near(corner(0, 3, 0, 0, -10, 0, 2, 0, 0, 5, 0, 0), 3, 1e-9, 'metres down')
  // The simulation ends the step of a bounce on the wall, so the new way can start there.
  near(corner(0, 0, 0, 30, 0, 0, 1.5, 0, 0, -20, 5, 0), 1.5, 1e-9, 'stands on the wall')
  assert.equal(corner(0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0), 0, 'something that stood still')
})

interface Seen { corners: { x: number; y: number; z: number }[]; ends: Track[]; begins: number; path: { x: number; y: number; z: number }[] }
function follower(mouth: { x: number; y: number; z: number } | null = null) {
  const seen: Seen = { corners: [], ends: [], begins: 0, path: [] }
  const on: Follower = {
    begin() { seen.begins++ },
    corner(_, x, y, z) { seen.corners.push({ x, y, z }) },
    move(track) { seen.path.push({ x: track.x, y: track.y, z: track.z }) },
    end(track) { seen.ends.push({ ...track }) }
  }
  return { seen, tracks: new Tracks(on, (_, out) => { if (mouth) Object.assign(out, mouth) }) }
}

test('The trail of a chip turns exactly on the wall it bounced from', () => {
  const world = start(), { seen, tracks } = follower()
  // 3 m from the wall at x = 20, aimed at it from the side.
  put(world, 0, 17, 0, 0, { tool: Tool.breaker, toolNext: Tool.breaker, owned: 31, ammo: [0, 9, 0, 0, 0] })
  const yaw = Math.round((1 << 20) * (1 - 0.18))
  for (let step = 0; step < 24; step++) {
    world.step([press({ yaw, buttons: step ? 0 : Button.fire }), null])
    // The picture comes every second step only.
    if (step % 2) tracks.follow(world.projectiles, step / 120)
  }
  assert.equal(seen.begins, 9)
  const walls = seen.corners.filter(at => Math.abs(at.x - 20) < 0.12)
  assert.equal(walls.length, 9, `${walls.length} corners on the wall`)
})

test('A path begins at the mouth, joins the true one, and survives the change from the predicted to the real projectile', () => {
  const p: Projectile = { id: -4, kind: 'slug', owner: 0, seq: 9, index: 0, x: 0, y: 1.6, z: -0.25, vx: 0, vy: 0, vz: -30, age: 1, bounces: 0, stuck: -1, ox: 0, oy: 0, oz: 0 }
  const { seen, tracks } = follower({ x: 0.2, y: 1.4, z: -0.5 })
  tracks.follow([p], 0)
  near(seen.path[0]!.x, 0.2, 0.03, 'starts beside the eye')
  for (let i = 1; i <= 60; i++) tracks.follow([{ ...p, id: i < 5 ? -4 : 88, z: p.z - i * 0.25, age: p.age + i }], i / 120)
  assert.equal(seen.begins, 1, 'one path for both')
  assert.equal(seen.corners.length, 0)
  near(seen.path.at(-1)!.x, 0, 1e-9, 'flies the true path in the end')
  tracks.follow([], 0.6)
  assert.equal(seen.ends.length, 1)
  assert.equal(tracks.all.length, 0)
})

test('Gravity alone is not a bounce', () => {
  const { seen, tracks } = follower()
  const world = start()
  put(world, 0, 0, 0, 10)
  for (let step = 0; step < 90; step++) {
    world.step([press({ pitch: 1 << 16, buttons: step ? 0 : Button.charge }), null])
    if (step % 3 === 2) tracks.follow(world.projectiles, step / 120)
    if (world.events.some(e => e.type === 'bounce')) break
    assert.equal(seen.corners.length, 0, `step ${step}`)
  }
  assert.equal(seen.begins, 1)
})

test('No more than three strong flashes a second in one place', () => {
  const calm = new Calm({ x: 0, y: 0, z: 20 })
  const strong: number[] = []
  for (let step = 0; step < 600; step++) if (step % 12 === 0 && calm.allow(step % 5, 1, 0, step / 120) === 1) strong.push(step / 120)
  for (const time of strong) assert.ok(strong.filter(other => other >= time && other < time + 1).length <= 3, `around ${time}`)
  assert.ok(strong.length >= 14, 'the first ones stay strong')
  assert.equal(calm.allow(60, 0, 60, 5), 1, 'another place counts apart')
  for (const time of [6.1, 6.2, 6.3]) assert.equal(calm.allow(0, 0, 0, time), 1)
  assert.equal(calm.allow(10, 0, -20, 6.4), WEAK, 'far apart in the world, but in the same part of the picture')
  calm.quiet = true
  assert.equal(calm.allow(-60, 0, 60, 9), SOFT, 'a calm picture has no strong ones')
})
