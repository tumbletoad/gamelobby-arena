import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rewind, tools, vitals } from '../../src/sim/tuning.ts'
import { Button, Tool, type Runner } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { degrees, pitchDegrees, press, put, start } from './yard.ts'

// Runners walk through each other, so an eye can be inside a rival. Everybody here looks along -z. The grid of the game is 1/1024 m:
// 27 is inside head and chest, 163 only inside the head, 169 just outside it, except for the thicker Arc.
const near = 27 / 1024, full = (tool: number) => ({ owned: 31, ammo: [0, 12, 140, 8, 6], tool, toolNext: tool })
const total = (r: Runner) => r.health + r.shield
/** Whoever `slot` is fires once, everybody else stands still. */
const fire = (world: World, slot: number, more: object = {}) => world.step(world.runners.map((_, i) => press(i === slot ? { buttons: Button.fire, ...more } : {})))

/** A shooter at the middle and a rival `z` metres from it, more than 0 is behind it. Both orders of the slots. */
function pairs(z: number, tool: number, state: object, look: (world: World, me: Runner, rival: Runner, name: string) => void, x = 0) {
  for (const slot of [0, 1]) {
    const world = start([-1, -1, -1]), me = put(world, slot, 0, 0, 0, full(tool)), rival = put(world, 1 - slot, x, 0, z, state)
    put(world, 2, 30, 0, 30)
    look(world, me, rival, `slot ${slot}, ${Object.keys(tools)[tool]}`)
  }
}
// No shield, and none that comes back while a case runs.
const lines = [Tool.riveter, Tool.arc, Tool.plumbline], bare = { shield: 0, shieldWait: vitals.wait }

test('nobody hits a rival behind the own eye, whose head it is in', () => {
  for (const tool of lines) for (const state of [bare, { shield: 40, shieldWait: vitals.wait }, {}]) for (const z of [near, 0.1, 163 / 1024, 169 / 1024, 0.22]) pairs(z, tool, state, (world, me, rival, name) => {
    const before = total(rival)
    fire(world, me.slot)
    assert.equal(total(rival), before, `${name}, ${z.toFixed(2)} m behind`)
    assert.equal(world.tally[me.slot].hits, 0, name)
  })
})

test('a shot goes on to the rival it was meant for, with what a head is worth', () => {
  for (const tool of [Tool.riveter, Tool.plumbline]) pairs(near, tool, {}, (world, me, rival, name) => {
    const far = put(world, 2, 0, 0, -10, bare), { damage, head } = tools[tool === Tool.riveter ? 'riveter' : 'plumbline']
    fire(world, me.slot)
    assert.equal(far.health, Math.max(0, vitals.health - damage * head), name)
    assert.equal(total(rival), vitals.health + vitals.shield, name)
  })
})

test('point blank before the eye a shot counts, and a head only from outside it', () => {
  const { damage, head } = tools.riveter
  for (const [z, worth] of [[-near, damage], [-0.1, damage], [-169 / 1024, damage * head], [-0.3, damage * head], [-0.6, damage * head]]) pairs(z, Tool.riveter, bare, (world, me, rival, name) => {
    fire(world, me.slot)
    assert.equal(rival.health, vitals.health - worth, `${name}, ${-z.toFixed(2)} m ahead`)
  })
  // Turned round, whoever was behind is ahead.
  pairs(near, Tool.riveter, bare, (world, me, rival, name) => { fire(world, me.slot, { yaw: degrees(180) }); assert.equal(rival.health, vitals.health - damage, name) })
})

test('where the shooter saw the rival decides, not where it is by now', () => {
  for (const [then, now, hit] of [[near, -near, false], [-near, near, true], [near, -3, false], [-near, 3, true]] as const) pairs(then, Tool.riveter, bare, (world, me, rival, name) => {
    for (let i = 0; i < rewind; i++) { put(world, rival.slot, 0, 0, then); world.step([]) }
    put(world, rival.slot, 0, 0, now)
    fire(world, me.slot, { view: world.tick - 4 })
    assert.equal(rival.health < vitals.health, hit, `${name}, seen at ${then.toFixed(2)}, now at ${now.toFixed(2)}`)
  })
})

test('low down it is the same, and nobody has a side at the very same place', () => {
  for (const [z, hit] of [[0.12, false], [-0.12, true]] as const) pairs(z, Tool.riveter, bare, (world, me, rival, name) => {
    for (let i = 0; i < 60; i++) world.step(world.runners.map((_, slot) => press(slot === me.slot ? { buttons: Button.slide } : {})))
    assert.ok(me.low && me.eye < 1.2, name)
    Object.assign(rival, bare)
    fire(world, me.slot, { buttons: Button.fire | Button.slide })
    assert.equal(rival.health < vitals.health, hit, `${name}, ${z} m`)
  })
  for (const yaw of [0, 90, 180, 270]) pairs(0, Tool.riveter, bare, (world, me, rival, name) => { fire(world, me.slot, { yaw: degrees(yaw) }); assert.equal(rival.health, vitals.health, `${name}, ${yaw} degrees`) })
})

test('what flies leaves a rival behind the hands alone, and meets one before them', () => {
  for (const [tool, button] of [[Tool.breaker, Button.fire], [Tool.breaker, Button.alt], [Tool.piledriver, Button.fire], [Tool.riveter, Button.alt]]) for (const [z, hit] of [[near, false], [0.25, false], [-0.4, true]] as const) pairs(z, tool, {}, (world, me, rival, name) => {
    let burst = 0, stuck = false
    for (let i = 0; i < 12; i++) {
      put(world, me.slot, 0, 0, 0); put(world, rival.slot, 0, 0, z)
      fire(world, me.slot, { buttons: i ? 0 : button })
      burst += world.events.filter(e => e.type === 'explode').length; stuck ||= world.projectiles.some(p => p.stuck === rival.slot)
    }
    assert.equal(total(rival) < vitals.health + vitals.shield || stuck, hit, `${name}, button ${button}, ${z.toFixed(2)} m`)
    if (!hit) assert.equal(burst, 0, `${name}: goes off in the own face`)
  })
})

test('a steep shot passes a rival behind it down to the floor, and may meet them on its way back up', () => {
  const steep = { pitch: pitchDegrees(-80) }
  pairs(near, Tool.piledriver, {}, (world, me, rival, name) => {
    let y = -1
    for (let i = 0; i < 12 && y < 0; i++) { fire(world, me.slot, { ...steep, buttons: i ? 0 : Button.fire }); for (const e of world.events) if (e.type === 'explode') y = e.y }
    assert.ok(y >= 0 && y < 0.2, `${name}: goes off ${y.toFixed(2)} m above the floor`)
  })
  pairs(near, Tool.breaker, {}, (world, me, rival, name) => {
    let bounced = false, hurt = false
    for (let i = 0; i < 20 && !hurt; i++) {
      fire(world, me.slot, { ...steep, buttons: i ? 0 : Button.alt }); hurt = total(rival) < vitals.health + vitals.shield
      bounced ||= world.events.some(e => e.type === 'bounce')
      assert.ok(bounced || !hurt, `${name}: hurt before the floor`)
    }
    assert.ok(hurt, `${name}: the way back up counts`)
  })
})

test('whoever runs into a fresh shot from the side does not escape it', () => {
  pairs(-256 / 1024, Tool.breaker, {}, (world, me, rival, name) => {
    for (const [i, x] of [390, 322, 254].entries()) { put(world, rival.slot, x / 1024, 0, -256 / 1024, { shield: rival.shield, health: rival.health }); fire(world, me.slot, { buttons: i ? 0 : Button.alt }) }
    assert.ok(total(rival) < vitals.health + vitals.shield, name)
  }, 390 / 1024)
})
