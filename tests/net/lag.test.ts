import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LevelBuilder } from '../../src/map/build.ts'
import type { Frame } from '../../src/net/client.ts'
import { ANGLE, clampPitch, wrapYaw } from '../../src/sim/math.ts'
import { TICK, rewind } from '../../src/sim/tuning.ts'
import { Button } from '../../src/sim/types.ts'
import { idle } from '../../src/sim/runner.ts'
import { course, put } from '../sim/yard.ts'
import { play } from './links.ts'

function range(cover: boolean) {
  const b = new LevelBuilder()
  if (cover) b.box([0, 0, -16], [20, 6, -15])
  const solids = [course.level.solids[0], ...b.finish(-20).solids]
  return { ...course, level: { ...course.level, solids } }
}

/** Shoot at the torso in the last rendered frame, not the current server coordinates. */
function drill(rtt: number, cover: boolean, every = 2) {
  let picture: Frame | null = null, fired = false, shots = 0, hits = 0
  let behind = 0, died = 0, vpBehind = 0, vpDied = 0, lead = 0
  play({
    map: range(cover), steps: cover ? 900 : 1540, paths: [{ rtt, every }, { rtt: 50 }],
    input: i => ({ take(ms) {
      if (i) return { ...idle(1), right: ms < 4500 ? 0 : cover || Math.floor((ms - 4500) / 1100) % 2 === 0 ? 1 : -1 }
      const target = picture?.runners.find(r => r.slot === 1)
      if (!target || !picture || ms < 4750 || ms > 11800 || (cover && (fired || target.x < -.12))) return idle(1)
      const { self } = picture
      const x = target.x - self.x, z = target.z - self.z, y = target.y + 1.18 - self.y - self.eye
      const yaw = wrapYaw(Math.atan2(-x, -z) / ANGLE)
      const pitch = clampPitch(Math.atan2(y, Math.hypot(x, z)) / ANGLE)
      fired = true
      return { ...idle(1, yaw, pitch), buttons: Button.fire }
    } }),
    picture(i, f, tick) {
      if (i === 0) {
        picture = f
        lead = Math.max(lead, f.view - f.net.serverTick)
      }
      else {
        if (f.self.x >= .34 && !vpBehind && !vpDied && tick > 500) vpBehind = tick
        if (!f.self.alive && !vpDied && tick > 500) vpDied = tick
      }
    },
    afterTick(w) {
      if (w.tick === 480) {
        put(w, 0, 0, .01, 0)
        put(w, 1, -6, .01, -20, { health: cover ? 1 : 100, shield: cover ? 0 : 100, shieldWait: 480 })
      }
      const target = w.runners[1]
      // In the tracking pass replenish the target's shield so every shot has a living target.
      if (!cover) target.shield = 100
      if (target.x >= .34 && !behind && !died && w.tick > 480) behind = w.tick
      if (!target.alive && !died && w.tick > 480) died = w.tick
      for (const e of w.events) if (e.type === 'shot') {
        shots++
        if (e.victim === 1) hits++
      }
    },
  })
  return { rtt, shots, hits, behind, died, lead,
    coverMs: died && behind ? Math.max(0, died - behind) * 1000 / TICK : 0,
    screenMs: vpDied && vpBehind ? Math.max(0, vpDied - vpBehind) * 1000 / TICK : 0 }
}

test('slow displays and long trips use the picture that was actually shown', t => {
  for (const [fps, rtt] of [[20, 90], [30, 150], [60, 180], [120, 190]]) {
    const track = drill(rtt, false, TICK / fps)
    t.diagnostic(JSON.stringify({ fps, ...track }))
    assert.ok(track.shots >= 50)
    assert.ok(track.hits >= track.shots - (rtt <= 150 ? 0 : 6))
  }
})

test('replayed tracking shots agree within the rewind window and cover deaths stay bounded', t => {
  for (const rtt of [0, 50, 100, 150, 250]) {
    const track = drill(rtt, false), corner = drill(rtt, true)
    t.diagnostic(JSON.stringify({ track, corner }))
    assert.ok(track.shots >= 50 && track.shots <= 55)
    if (rtt <= 150) assert.equal(track.hits, track.shots)
    // At 250 ms, spending another 50 ms on a steady target greatly increases
    // false targets on sudden turns. Keep the ceiling even when it costs hits.
    if (rtt === 250) assert.equal(track.lead, TICK / 10)
    assert.ok(track.lead <= TICK / 10 && corner.lead <= TICK / 10)
    assert.equal(corner.shots, 1)
    if (rtt <= 150) assert.ok(corner.hits === 1 && corner.died > 600)
    if (rtt > 0 && rtt <= 150) assert.ok(corner.coverMs > 0 && corner.screenMs > 0)
    assert.ok(corner.coverMs <= rewind * 1000 / TICK && corner.screenMs <= 225)
  }
})
