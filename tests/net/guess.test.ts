// The client guesses a fall before the host says so. The frame tells the guess from the truth, and the picture cuts once, to the edge, when it is certain.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCamera } from '../../src/client/camera.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { idle } from '../../src/sim/runner.ts'
import { course } from '../sim/yard.ts'
import { play } from './links.ts'

const preferences = readPreferences({ sensitivity: 1, zoomSensitivity: 100, fov: 100, volume: 50, motion: true }), paths = [30, 60, 90, 180].map(rtt => ({ rtt }))

/** Everybody goes over the edge once. With `saved` the host catches them just above the depth where they would die. */
function fall(saved: boolean) {
  const seen = paths.map((_, i) => ({ camera: createCamera(i), last: { x: 0, y: 0, z: 0 }, guessed: 0, dead: 0, cuts: [] as number[], jump: -1, off: 0, begun: false }))
  play({
    map: course, steps: 1500, paths, input: () => ({ take: () => idle(1, 0, 0) }),
    afterTick(w) {
      if (w.tick === 600) for (const r of w.runners) { r.vx = 8; r.vy = 0; r.x = 59 + r.slot * 0.1; r.y = 0; r.z = r.slot * 4 - 6 }
      if (w.tick > 600) for (const r of w.runners) { if (r.x < 62 && r.alive && w.tick < 700) r.vx = 8; if (saved && r.y < w.space.level.floor + 0.3) { r.vy = 6; r.y = w.space.level.floor + 1 } }
    },
    picture(i, frame, tick) {
      const s = seen[i], { self, authorityAlive } = frame, { view } = s.camera, before = { ...s.last }, held = s.guessed > 0 && s.jump < 0
      for (const e of frame.events) s.camera.event(e, true)
      s.camera.update(frame, { yaw: 0, pitch: 0 }, preferences)
      Object.assign(s.last, { x: view.x, y: view.y, z: view.z })
      const moved = Math.hypot(view.x - before.x, view.y - before.y, view.z - before.z)
      if (tick <= 620) return
      if (!self.alive && authorityAlive) { s.guessed++; assert.ok(Math.abs(view.y - self.y - self.eye) < 0.6, `stays with the body: ${view.y - self.y}`) }
      if (!self.alive && !authorityAlive) { s.dead++; if (moved > 1) s.cuts.push(s.dead) }
      if (self.alive && held && saved) s.jump = moved
      if (self.alive) s.off = Math.hypot(view.x - self.x, view.y - self.y - self.eye, view.z - self.z)
    },
  })
  return seen
}

test('A real fall is one cut to the edge, at the moment the host confirms it', () => {
  fall(false).forEach((s, i) => {
    assert.ok(s.guessed >= paths[i].rtt / 1000 * 60 * 0.5, `${paths[i].rtt} ms: guessed for ${s.guessed} pictures`)
    assert.ok(s.dead > 60)
    assert.deepEqual(s.cuts, [1], `${paths[i].rtt} ms`)
  })
})

test('A fall that the host takes back goes on without a jump', () => {
  fall(true).forEach((s, i) => {
    assert.ok(s.guessed > 0 && !s.dead, `${paths[i].rtt} ms: guessed for ${s.guessed} pictures`)
    assert.ok(s.jump >= 0 && s.jump < 0.05, `${paths[i].rtt} ms: a jump of ${s.jump} m`)
  })
})
