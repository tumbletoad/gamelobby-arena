// What the world tells of the pellets of the Breaker that meet a wall.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LevelBuilder } from '../../src/map/build.ts'
import { Button, Tool, type GameEvent, type Projectile } from '../../src/sim/types.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'
import { DT, steps, tools } from '../../src/sim/tuning.ts'
import { course, degrees, pitchDegrees, press, put, start } from './yard.ts'

const wall = createTrace()
type Told = Extract<GameEvent, { type: 'impact' | 'bounce' }>
/** One shot between two walls. The victim stands, or has `runs` along them at full speed for a while. `met` holds the step and the place at which each pellet really turned or ended at a wall. */
function shoot(yaw: number, pitch: number, walls: [number, number], victim?: [x: number, z: number, runs?: number]) {
  const b = new LevelBuilder()
  b.box([-60, -1, -60], [60, 0, 60], { surface: 'wood' })
  b.box([-60, 0, walls[0] - 1], [60, 20, walls[0]], { surface: 'iron' })
  b.box([-60, 0, walls[1]], [60, 20, walls[1] + 1], { surface: 'tile' })
  b.mover('lift', () => b.box([-2, -0.25, -2], [2, 0, 2]))
  b.spawn([0, 0, 0], 0)
  b.spawn([50, 0, 0], 0)
  const world = start([-1, -1], { ...course, level: b.finish(-20) })
  put(world, 0, 0, 0, 0, { owned: 31, tool: Tool.breaker, toolNext: Tool.breaker }).ammo[Tool.breaker] = 9
  put(world, 1, victim?.[0] ?? 50, 0, victim?.[1] ?? 0)
  const runs = victim?.[2] ?? 0, first = runs ? 60 : 1
  let fired = 0
  const told: Told[] = [], met = new Map<string, { tick: number; x: number; y: number; z: number }>()
  let hits = 0, flying: Projectile[] = []
  for (let n = 0; n < first + steps(.6); n++) {
    world.step([press({ yaw: degrees(yaw), pitch: pitchDegrees(pitch), buttons: n === first ? Button.fire : 0 }), press({ right: runs })])
    const struck = world.events.filter(e => e.type === 'hit')
    hits += struck.length
    for (const e of world.events) {
      if (e.type === 'bounce' || e.type === 'impact') told.push(e)
      if (e.type === 'fire') fired = e.tick
    }
    for (const old of flying) {
      const p = world.projectiles.find(p => p.id === old.id)
      if (p && p.bounces > old.bounces) met.set('bounce' + p.index, { tick: world.tick, x: p.x, y: p.y, z: p.z })
      // One whose time is up in this step meets a wall too if it has one within reach.
      const { x, y, z, vx, vy, vz } = old, up = old.age + 1 >= tools.breaker.life && !world.space.sweep(wall, x, y, z, x + vx * DT, y + vy * DT, z + vz * DT, .04, .04, .04, Blocks.shots).solid
      // Somebody took it if the hit lies on its way.
      const took = struck.some(e => { const k = ((e.x - x) * vx + (e.y - y) * vy + (e.z - z) * vz) / (vx * vx + vy * vy + vz * vz); return k > -.001 && k < DT * 1.1 && Math.hypot(x + vx * k - e.x, y + vy * k - e.y, z + vz * k - e.z) < .05 })
      if (!p && !up && !took) met.set((old.bounces ? 'impact' : 'bounce') + old.index, { tick: world.tick, x: old.x, y: old.y, z: old.z })
    }
    flying = world.projectiles.map(p => ({ ...p }))
  }
  return { told, met, hits, fired }
}
const which = (e: Told) => [...Array(9).keys()].filter(i => e.pellets! & 1 << i).map(i => e.type + i)

test('each pellet that turns or ends at a wall is told once, with those of its shot that arrive at about the same time and place', () => {
  let most = 0
  for (const walls of [[-2, 1], [-5, 9], [-13, 20]] as [number, number][]) for (const pitch of [-20, 0, 12]) for (let yaw = 0; yaw < 360; yaw += 15) {
    const { told, met, fired } = shoot(yaw, pitch, walls), all = told.flatMap(which)
    most = Math.max(most, told.length)
    assert.deepEqual(all.sort(), [...met.keys()].sort(), `${walls}, ${yaw} and ${pitch} degrees`)
    for (const e of told) {
      assert.ok(e.seq !== undefined && e.slot === 0)
      assert.equal(e.shot, fired)
      for (const key of which(e)) {
        const at = met.get(key)!
        assert.ok(at.tick >= e.tick && at.tick <= e.tick + steps(.06), `${key} ${at.tick - e.tick} steps later`)
        // The place of an end is that of the step before.
        assert.ok(Math.hypot(at.x - e.x, at.y - e.y, at.z - e.z) < 3.7)
      }
    }
  }
  assert.ok(most < 9, `${most} at most for the eighteen contacts of a shot`)
})

test('no wall tells twice of one shot within 3 m and 60 ms, and only then is it one', () => {
  let pairs = 0, late = 0
  for (const walls of [[-2, 1], [-5, 9], [-13, 20]] as [number, number][]) for (const pitch of [-30, -20, -10, 0, 12]) for (let yaw = 0; yaw < 360; yaw += 8) {
    const { told, met } = shoot(yaw, pitch, walls), what = `${walls}, ${yaw} and ${pitch} degrees`
    for (const [i, e] of told.entries()) {
      for (const o of told.slice(i + 1)) if (o.type === e.type) {
        pairs++
        assert.ok(o.tick - e.tick > steps(.06) || Math.hypot(o.x - e.x, o.y - e.y, o.z - e.z) > 3, `${what}: ${e.type} at ${e.tick} and ${o.tick}`)
      }
      for (const key of which(e)) if (met.get(key)!.tick > e.tick + steps(.03)) late++
    }
  }
  assert.ok(pairs > 100 && late > 20, `${pairs} pairs, ${late} pellets that come late`)
  assert.deepEqual(shoot(56, -30, [-2, 1]).told.map(e => e.type), ['bounce', 'impact'])
})

test('a pellet that somebody stops is counted at no wall, also when others of its shot get there', () => {
  let split = 0
  for (const x of [-.9, -.6, -.3, 0, .3, .6, .9]) for (const z of [-4.4, -3, 4]) {
    const { told, met, hits } = shoot(0, 0, [-5, 9], [x, z]), turned = told.filter(e => e.type === 'bounce').flatMap(which)
    if (hits && turned.length && turned.length < 9) split++
    assert.deepEqual(told.flatMap(which).sort(), [...met.keys()].sort(), `${x}, ${z}`)
  }
  // Along a wall the last of them are still on their way when the first is told.
  for (let x = -9; x < -5; x += .25) for (const z of [-4.5, -4, -3.5]) {
    const { told, met } = shoot(55, 0, [-5, 9], [x, z])
    assert.deepEqual(told.flatMap(which).sort(), [...met.keys()].sort(), `${x}, ${z}`)
  }
  assert.ok(split > 2, `${split} shots were split`)
})

test('a pellet is counted at a wall as it goes there, also while a rival runs across', () => {
  let crossed = 0
  for (const runs of [1, -1]) for (const [yaw, pitch, walls] of [[0, -8, [-5, 9]], [55, 0, [-5, 9]], [30, -12, [-4, 1]]] as [number, number, [number, number]][]) for (let x = -9; x < 9; x += .5) for (const z of [-3.5, -2]) {
    const { told, met, hits } = shoot(yaw, pitch, walls, [x, z, runs]), what = `${yaw} degrees, ${x}, ${z}, ${runs}`
    if (hits && hits < 9) crossed++
    assert.deepEqual(told.flatMap(which).sort(), [...met.keys()].sort(), what)
    for (const [i, e] of told.entries()) for (const o of told.slice(i + 1)) assert.ok(o.type !== e.type || o.tick - e.tick > steps(.06) || Math.hypot(o.x - e.x, o.y - e.y, o.z - e.z) > 3, `${what}: ${e.type} at ${e.tick} and ${o.tick}`)
  }
  assert.ok(crossed > 9, `${crossed} shots were split`)
})
