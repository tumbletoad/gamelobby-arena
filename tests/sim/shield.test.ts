import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRandom } from '../../src/sim/random.ts'
import { TICK, items, push, ram, tools, vitals } from '../../src/sim/tuning.ts'
import { take } from '../../src/sim/hands.ts'
import { Button, toolNames, type GameEvent } from '../../src/sim/types.ts'
import { pitchDegrees, press, put, start } from './yard.ts'

type Hit = Extract<GameEvent, { type: 'hit' }>

function pair(shield = vitals.shield, health = vitals.health) {
  const world = start(), a = put(world, 0, 0, 0, 0), b = put(world, 1, 0, 0, -6, { shield, health })
  return { world, a, b }
}

/** Holds a tool on somebody who stands still and returns when their shield and when they are gone, in seconds. */
function fight(name: typeof toolNames[number], far: number, shield: number, { alt = false, head = false } = {}) {
  const world = start(), tool = toolNames.indexOf(name), height = head ? 1.62 : 1.15
  for (let i = 0; i < 4; i++) world.step([press(), press()])
  put(world, 0, -50, 0, -10, { owned: 31, tool, toolNext: tool })
  const b = put(world, 1, -50, 0, -10 - far, { shield, shieldWait: vitals.off })
  let broke = 0
  for (let n = 0; n < 9 * TICK; n++) {
    put(world, 0, -50, 0, -10, { ammo: [0, 99, 99, 99, 99] }); put(world, 1, -50, 0, -10 - far)
    world.step([press({ pitch: pitchDegrees(Math.atan2(height - 1.62, far) * 180 / Math.PI), buttons: alt ? Button.alt : Button.fire }), press()])
    if (world.events.some(e => e.type === 'shield-break')) broke = n / TICK
    if (!b.alive) return { broke, dead: n / TICK }
  }
  return { broke, dead: Infinity }
}

// Seconds from the first press with a perfect aim, against a full shield, half of one and none, at 5, 15 and 30 metres.
const table = {
  'riveter': [[1.47, 0.93, 0.4], [1.47, 0.93, 0.4], [2.67, 1.73, 0.8]],
  'riveter head': [[1.2, 0.67, 0.13], [1.2, 0.67, 0.13], [2.13, 1.33, 0.4]],
  'breaker': [[1.01, 0.06, 0.06], [3.03, 2.08, 1.13], [4.17, 3.23, 1.32]],
  'breaker alt': [[2.03, 1.08, 0.13], [2.33, 1.38, 0.42], [2.77, 1.82, 0.88]],
  'arc': [[1.45, 1.1, 0.7]],
  'piledriver': [[1.27, 1.27, 0.12], [1.53, 1.53, 0.38], [1.93, 1.93, 0.78]],
  'plumbline': [[1.8, 1.8, 0], [1.8, 1.8, 0], [1.8, 1.8, 0]],
}
for (const [key, rows] of Object.entries(table)) test(`seconds to kill: ${key}`, () => {
  const [name, way] = key.split(' ') as [typeof toolNames[number], string?]
  rows.forEach((row, i) => row.forEach((seconds, part) => {
    const { dead } = fight(name, [5, 15, 30][i]!, vitals.shield * (1 - part / 2), { alt: way === 'alt', head: way === 'head' })
    assert.ok(Math.abs(dead - seconds) < 0.011, `${[5, 15, 30][i]} m, ${['full', 'half', 'no'][part]} shield: ${dead.toFixed(3)} s, not ${seconds}`)
  }))
})

test('whoever is whole survives the hit that breaks the shield, however strong it is and wherever it lands', () => {
  for (const amount of [45, 90, 120, 1000]) for (const head of [1, 2]) for (const shield of [1, 15, 60, vitals.shield]) {
    const { world, a, b } = pair(shield)
    world.hurt(b, amount, a, 'plumbline', 0, 0, 0, head)
    if (amount < shield) { assert.deepEqual([b.shield, b.health], [shield - amount, vitals.health]); continue }
    const hit = world.events.find((e): e is Hit => e.type === 'hit')!, wound = Math.min(vitals.through, (amount - shield) * head)
    assert.deepEqual([b.alive, b.shield, b.health, hit.broke, hit.amount], [true, 0, vitals.health - wound, true, shield + wound])
    // With the shield off nothing holds it back.
    world.hurt(b, 1000, a, 'plumbline', 0, 0, 0)
    assert.ok(!b.alive)
  }
  // Who was hurt before may fall by it.
  const { world, a, b } = pair(1, vitals.through)
  world.hurt(b, 100, a, 'plumbline', 0, 0, 0)
  assert.ok(!b.alive)
})

test('the Arc takes twice as much from a shield as from a body', () => {
  const { world, a, b } = pair(vitals.shield + vitals.plate), { suck, damage } = tools.arc
  for (let left = b.shield; left > suck; left -= suck) { assert.equal(b.shield, left); world.hurt(b, damage, a, 'arc', 0, 0, 0) }
  assert.equal(suck, 2 * damage)
  world.hurt(b, damage, a, 'arc', 0, 0, 0)
  assert.ok(!b.shield && b.health > vitals.health - damage, 'what broke the shield hardly went through')
  const before = b.health
  world.hurt(b, damage, a, 'arc', 0, 0, 0)
  assert.equal(before - b.health, damage)
})

test('a shield stays off for five seconds after a break and after every hit on the body, and fills in two', () => {
  const wait = (shield: number, hits: number[]) => {
    const { world, a, b } = pair(shield)
    for (const amount of hits) { world.hurt(b, amount, a, 'riveter', 0, 0, 0); if (amount !== hits.at(-1)) for (let i = 0; i < TICK; i++) world.step([]) }
    let told = 0, back = 0
    for (let i = 1; i < 12 * TICK; i++) {
      world.step([])
      if (world.events.some(e => e.type === 'shield-return')) { assert.ok(!told, 'told once'); told = i }
      if (told && !back && b.shield === vitals.shield) back = i
    }
    return [told / TICK, (back - told) / TICK * vitals.shield / (vitals.shield - Math.max(0, shield - hits.reduce((n, v) => n + v, 0)))]
  }
  for (const [shield, hits, off] of [[120, [15], 4], [60, [15], 4], [15, [15], 5], [10, [15], 5], [0, [15], 5], [20, [15, 16], 5]] as const) {
    const [told, fill] = wait(shield, [...hits])
    assert.ok(Math.abs(told! - off) < 0.02, `${shield} and ${hits}: ${told} s`)
    assert.ok(Math.abs(fill! - 2) < 0.03, `${shield} and ${hits}: fills in ${fill} s`)
  }
})

test('a hit while the shield fills starts the shorter wait, and the own blast counts half by the same rules', () => {
  const { world, a, b } = pair(10)
  world.hurt(b, 10, a, 'riveter', 0, 0, 0)
  for (let i = 0; i < vitals.off + 20; i++) world.step([])
  const some = b.shield
  assert.ok(some > 5 && some < 15)
  world.hurt(b, 1, a, 'riveter', 0, 0, 0)
  assert.equal(b.shieldWait, vitals.wait)
  a.shield = 10
  world.hurt(a, 90, a, 'piledriver', 0, 0, 0)
  assert.deepEqual([a.shield, a.health, a.shieldWait], [0, vitals.health - vitals.through, vitals.off])
})

test('every tool pushes as it did before shields took more, whatever it hurts', () => {
  const pushes = (name: typeof toolNames[number], alt: boolean) => {
    const { world } = pair(), tool = toolNames.indexOf(name), all: number[] = [], hurt = world.hurt.bind(world)
    world.hurt = (...args) => { const [victim, amount, , , vx, vy, vz] = args; if (victim.slot && amount) all.push(name === 'piledriver' ? Math.hypot(vx, vy - 1.5, vz) : Math.hypot(vx, vy, vz)); hurt(...args) }
    put(world, 0, 0, 0, 0, { owned: 31, ammo: [0, 99, 99, 99, 99], tool, toolNext: tool, toolWait: 0 })
    for (let i = 0; i < 60 && !all.length; i++) world.step([press({ buttons: alt ? Button.alt : Button.fire, pitch: pitchDegrees(-4) })])
    return all[0]!
  }
  // In metres per second, along the way of the shot. The Piledriver lifts by 1.5 on top.
  for (const [name, alt, speed] of [['riveter', false, 1.12], ['breaker', false, 1.96], ['breaker', true, 9.1], ['arc', false, 0.24], ['piledriver', false, 14], ['plumbline', false, 7]] as const) {
    assert.ok(Math.abs(pushes(name, alt) - speed) < 0.01, `${name}${alt ? ' 2nd' : ''}: ${pushes(name, alt)}`)
  }
  // A blast pushes by what it does at that distance.
  assert.deepEqual([push.damage, tools.riveter.alt.damage, tools.piledriver.splash, tools.charge.damage, ram.shove, ram.lift], [0.14, 45, 90, 85, 13, 3.2])
})

test('a plate adds half a shield on top of a full one and no more', () => {
  const { a } = pair()
  assert.ok(take(a, 'plate') && !take(a, 'plate'))
  assert.equal(a.shield, vitals.shield * 1.5)
  Object.assign(a, { shield: 0, health: 1 })
  assert.ok(take(a, 'plate') && take(a, 'health') && take(a, 'health-large') && !take(a, 'health'))
  assert.deepEqual([a.shield, a.health, items.plate.amount], [vitals.shield / 2, vitals.health, vitals.plate])
})

test('the score counts exactly what the hits tell, whatever is hit with whatever', () => {
  const random = createRandom(12)
  for (let round = 0; round < 3000; round++) {
    const { world, a, b } = pair(Math.floor(random() * 2 * (vitals.shield + 1)) / 2, 1 + Math.floor(random() * vitals.health))
    for (let n = 0; n < 6 && b.alive; n++) {
      const arc = random() < 0.5
      world.hurt(b, arc ? tools.arc.damage : random() * 130, a, arc ? 'arc' : 'piledriver', 0, 0, 0, arc || random() < 0.5 ? 1 : 1.25)
    }
    const told = world.events.reduce((sum, e) => e.type === 'hit' ? sum + e.amount - (e.spare ?? 0) : sum, 0)
    assert.equal(world.tally[0]!.damage, told)
  }
})
