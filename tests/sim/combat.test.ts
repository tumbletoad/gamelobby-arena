import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Button, Tool, type GameEvent } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { items, outro, ram, rewind, tools, vitals } from '../../src/sim/tuning.ts'
import { degrees, pitchDegrees, press, put, start } from './yard.ts'

const whole = vitals.health + vitals.shield
const seen = (world: World, type: string) => world.events.filter(e => e.type === type)

function duel(distance = 10, teams = [-1, -1]) {
  const world = start(teams)
  const a = put(world, 0, 0, 0, 0), b = put(world, 1, 0, 0, -distance)
  return { world, a, b }
}

test('a perfect Riveter kill takes about a second and a half and breaks the shield on the way', () => {
  const { world, b } = duel()
  let broke = 0, ticks = 0
  // Hold the target still. Its own push would move it otherwise.
  while (b.alive && ticks < 400) {
    put(world, 1, 0, 0, -10, { safeLeft: 0 })
    world.step([press({ buttons: Button.fire, pitch: pitchDegrees(-3) })])
    broke += seen(world, 'shield-break').length
    ticks++
  }
  assert.equal(broke, 1)
  assert.ok(ticks / 120 > 1.4 && ticks / 120 < 1.55, 'seconds to kill ' + ticks / 120)
  assert.equal(world.tally[0].kills, 1)
  assert.equal(world.tally[1].deaths, 1)
  assert.equal(world.tally[0].damage, whole)
})

test('head hits end a fight sooner, but only once the shield is down', () => {
  const { world, b } = duel()
  world.step([press({ buttons: Button.fire, pitch: 0 })])
  assert.equal(b.shield, vitals.shield - tools.riveter.damage)
  Object.assign(b, { shield: 0 })
  world.runners[0].ready[0] = 0
  put(world, 1, 0, 0, -10)
  world.step([press({ buttons: Button.fire, pitch: 0 })])
  assert.equal(b.health, vitals.health - tools.riveter.damage * tools.riveter.head)
  assert.ok(world.events.some(e => e.type === 'hit' && e.head))
})

test('the shield waits four seconds, then fills in two', () => {
  const { world, b } = duel()
  b.shield = 10; b.shieldWait = vitals.wait
  for (let i = 0; i < vitals.wait - 1; i++) world.step([])
  assert.equal(b.shield, 10)
  let ticks = 0, told = 0
  while (b.shield < vitals.shield && ticks < 600) { world.step([]); told += seen(world, 'shield-return').length; ticks++ }
  assert.ok(ticks <= 2 * 120)
  assert.equal(told, 1)
})

test('a hot rivet sticks to an opponent and goes off when shot', () => {
  const { world, a, b } = duel(8)
  world.step([press({ buttons: Button.alt, pitch: pitchDegrees(-3) })])
  for (let i = 0; i < 40; i++) world.step([press({ pitch: pitchDegrees(-3) })])
  assert.equal(world.projectiles[0]?.stuck, 1)
  assert.equal(b.shield, vitals.shield, 'sticking does no damage by itself')
  const before = b.shield
  world.step([press({ buttons: Button.fire, pitch: pitchDegrees(-3) })])
  assert.equal(seen(world, 'explode').length, 1)
  assert.ok(before - b.shield > 35, 'blast damage ' + (before - b.shield))
  assert.equal(a.shield, vitals.shield)
})

test('a slug at the feet throws its owner up at a price', () => {
  const world = start()
  const r = put(world, 0, 0, 0, 0, { owned: 9, ammo: [0, 0, 0, 5, 0], tool: Tool.piledriver, toolNext: Tool.piledriver })
  let top = 0
  for (let i = 0; i < 220; i++) {
    world.step([press({ pitch: pitchDegrees(-88), buttons: i === 0 ? Button.jump : i === 2 ? Button.fire : 0 })])
    top = Math.max(top, r.y)
  }
  assert.ok(top > 5 && top < 11, 'height ' + top)
  assert.ok(r.shield + r.health < whole - 25 && r.alive)
})

test('a direct slug nearly kills, the second function sets it off in the air', () => {
  const { world, b } = duel(12)
  Object.assign(world.runners[0], { owned: 9, ammo: [0, 0, 0, 5, 0], tool: 3, toolNext: 3 })
  world.step([press({ buttons: Button.fire, pitch: pitchDegrees(-3) })])
  for (let i = 0; i < 80; i++) world.step([press({ pitch: pitchDegrees(-3) })])
  assert.equal(b.shield, 0)
  assert.equal(b.health, vitals.health)
  put(world, 1, 0, 0, -12, { shield: vitals.shield, health: vitals.health })
  world.runners[0].ready[3] = 0; world.runners[0].toolWait = 0
  world.step([press({ buttons: Button.fire, pitch: pitchDegrees(6) })])
  for (let i = 0; i < 12 / tools.piledriver.speed * 120; i++) world.step([press()])
  assert.equal(b.shield, vitals.shield)
  world.step([press({ buttons: Button.alt })])
  assert.equal(seen(world, 'explode').length, 1)
  assert.ok(b.shield < vitals.shield - 10, 'air burst hurts nearby ' + b.shield)
})

test('nine fragments up close hurt far more than from a distance', () => {
  const damage = (distance: number) => {
    const { world, b } = duel(distance)
    Object.assign(world.runners[0], { owned: 3, ammo: [0, 5, 0, 0, 0], tool: 1, toolNext: 1 })
    world.step([press({ buttons: Button.fire, pitch: pitchDegrees(-6 / Math.sqrt(distance)) })])
    for (let i = 0; i < 60; i++) world.step([press()])
    return whole - b.shield - b.health
  }
  assert.ok(damage(2.2) >= 80, 'close ' + damage(2.2))
  assert.ok(damage(15) <= damage(2.2) / 3, 'far ' + damage(15))
})

test('the Ram hurts and throws an enemy, throws a friend without harm and returns after 3.5 seconds', () => {
  const { world, a, b } = duel(2)
  world.step([press({ buttons: Button.ram })])
  assert.equal(b.shield, vitals.shield - ram.damage)
  assert.ok(b.vz < -8 && b.vy > 2)
  for (let i = 0; i < ram.wait - 1; i++) world.step([press()])
  assert.ok(a.ramWait > 0)
  world.step([press()])
  assert.equal(a.ramWait, 0)
  const friends = duel(2, [0, 0])
  friends.world.step([press({ buttons: Button.ram })])
  assert.equal(friends.b.shield, vitals.shield)
  assert.ok(friends.b.vz < -8)
})

test('no tool together with a Ram takes a fresh runner out in one blow', () => {
  for (const tool of [Tool.breaker, Tool.piledriver, Tool.plumbline]) for (const distance of [1.2, 1.6, 2, 2.5]) for (const second of [0, 1, 4]) {
    const { world, a, b } = duel(distance)
    Object.assign(a, { owned: 31, ammo: [0, 5, 0, 5, 5], tool, toolNext: tool })
    // At the chest, where the whole fan lands. The Ram comes with the shot or right behind it.
    const pitch = pitchDegrees(-Math.atan(0.6 / distance) * 180 / Math.PI)
    for (let i = 0; i < 60; i++) world.step([press({ pitch, buttons: (i === 0 ? Button.fire : 0) | (i === second ? Button.ram : 0) })])
    assert.ok(b.alive, `tool ${tool} at ${distance} m, Ram ${second} steps later`)
    if (tool === Tool.breaker && distance < 2 && !second) assert.ok(b.shield + b.health < 40, 'still a heavy blow, left ' + (b.shield + b.health))
  }
})

test('a slug rammed at the right moment goes back to its sender', () => {
  const { world, a, b } = duel(14)
  Object.assign(b, { owned: 9, ammo: [0, 0, 0, 5, 0], tool: 3, toolNext: 3 })
  let sent = false
  for (let i = 0; i < 200 && a.shield === vitals.shield && b.shield === vitals.shield; i++) {
    const slug = world.projectiles[0]
    const now = slug && !sent && slug.z > -2.4
    if (now) sent = true
    world.step([press({ buttons: now ? Button.ram : 0 }), press({ yaw: degrees(180), buttons: i === 0 ? Button.fire : 0 })])
  }
  assert.ok(sent)
  assert.ok(b.shield < 40 && a.shield === vitals.shield, `sender ${b.shield}, defender ${a.shield}`)
  assert.equal(world.tally[0].damage > 0, true)
})

test('the Plumbline passes through people and cannot be hurried by changing tools', () => {
  const world = start([-1, -1, -1])
  put(world, 0, 0, 0, 0, { owned: 17, ammo: [0, 0, 0, 0, 5], tool: 4, toolNext: 4 })
  const b = put(world, 1, 0, 0, -10), c = put(world, 2, 0, 0, -20)
  world.step([press({ buttons: Button.fire, pitch: pitchDegrees(-2) })])
  assert.equal(b.shield, vitals.shield - tools.plumbline.damage)
  assert.equal(c.shield, vitals.shield - tools.plumbline.damage)
  let second = 0
  for (let i = 1; i < 400 && !second; i++) {
    put(world, 1, 5, 0, -10); put(world, 2, 5, 0, -20)
    const tool = i < 60 ? 0 : 4
    world.step([press({ buttons: Button.fire, tool })])
    if (world.events.some(e => e.type === 'fire' && e.tool === 4)) second = i
  }
  assert.ok(second >= tools.plumbline.wait, 'second shot after ' + second)
})

test('a shot is judged where the target was seen, but never further back than the limit', () => {
  const run = (late: number) => {
    const { world, b } = duel(20)
    for (let i = 0; i < 60; i++) world.step([press(), press({ yaw: 0, right: 1 })])
    const past = b.x
    for (let i = 0; i < late; i++) world.step([press(), press({ yaw: 0, right: 1 })])
    const yaw = degrees(-Math.atan2(past, 20) * 180 / Math.PI)
    world.step([press({ buttons: Button.fire, yaw, pitch: pitchDegrees(-1.6), view: world.tick - late }), press({ right: 1 })])
    return b.shield
  }
  assert.ok(run(12) < vitals.shield, '100 ms ago')
  assert.equal(run(rewind + 24), vitals.shield, '400 ms ago')
})

test('items are taken once, only when useful, and return on time', () => {
  const world = start()
  const r = put(world, 0, 10, 0, 0)
  world.step([press()])
  assert.equal(seen(world, 'pickup').length, 1)
  assert.equal(r.ammo[3], tools.piledriver.ammo)
  const at = world.tick
  let back = 0
  for (let i = 0; i < 4000 && !back; i++) { world.step([press()]); if (seen(world, 'return').length) back = world.tick }
  assert.equal(back - at, items.piledriver.wait)
  world.step([press()])
  assert.equal(seen(world, 'pickup').length, 0, 'full ammunition leaves it for others')
})

test('friends cannot hurt each other, and nobody is hurt just after returning', () => {
  const { world, b } = duel(10, [1, 1])
  world.step([press({ buttons: Button.fire, pitch: pitchDegrees(-3) })])
  assert.equal(b.shield, vitals.shield)
  const other = duel(10)
  other.b.safeLeft = 60
  other.world.step([press({ buttons: Button.fire, pitch: pitchDegrees(-3) })])
  assert.equal(other.b.shield, vitals.shield)
})

test('a kill tells what was special about it', () => {
  const death = (world: World) => world.events.find(e => e.type === 'death') as Extract<GameEvent, { type: 'death' }>
  const plain = duel()
  plain.b.shield = 0
  plain.world.hurt(plain.b, 1000, plain.a, 'riveter', 0, 0, 0)
  assert.deepEqual([death(plain.world).feat, death(plain.world).run], [null, 1])

  const air = duel()
  Object.assign(air.b, { airborne: 80, shield: 0 })
  air.world.hurt(air.b, 1000, air.a, 'plumbline', 0, 0, 0)
  assert.equal(death(air.world).feat, 'air')

  // A swimmer has no floor either, and that is nothing special. Neither is a leap out of the water.
  for (const [y, water] of [[1, 3], [4.5, 0]]) {
    const { world, a, b } = duel()
    Object.assign(b, { x: 35, y: 1, z: -25, vx: 0, vy: 0, vz: 0, grounded: false })
    for (let i = 0; i < 90; i++) world.step([press(), press()])
    assert.equal(b.water, 3)
    if (!water) { Object.assign(b, { y, vy: 2 }); world.step([press(), press()]); assert.equal(b.water, 0) }
    b.shield = 0
    world.hurt(b, 1000, a, 'plumbline', 0, 0, 0)
    assert.equal(death(world).feat, null)
  }
  // Somebody who falls into the sea is in the air until the very step that takes them into deep water.
  for (const wet of [false, true]) {
    const { world, a, b } = duel()
    Object.assign(b, { x: 35, y: 5, z: -25, vx: 0, vy: -6, vz: 0, grounded: false, airborne: 80 })
    while (b.water < (wet ? 2 : 1)) world.step([press(), press()])
    assert.ok(b.airborne >= 80 && b.airborne < 200 && b.water === (wet ? 2 : 1), `${b.airborne} steps in the air, water ${b.water}`)
    b.shield = 0
    world.hurt(b, 1000, a, 'plumbline', 0, 0, 0)
    assert.equal(death(world).feat, wet ? null : 'air')
  }

  // A push and a fall belong together. How long, and for whom, is in credit.test.ts.
  const drop = duel()
  drop.world.hurt(drop.b, 20, drop.a, 'ram', 5, 3, 0)
  drop.world.kill(drop.b, null, 'fall')
  assert.deepEqual([death(drop.world).attacker, death(drop.world).feat, drop.world.tally[0].kills], [0, 'drop', 1])

  const run = duel()
  for (let i = 1; i <= 3; i++) {
    run.world.events = []
    Object.assign(run.b, { alive: true, health: 1, shield: 0 })
    run.world.hurt(run.b, 10, run.a, 'arc', 0, 0, 0)
    assert.equal(death(run.world).run, i)
  }
})

test('two who take each other out in one step get the same, whatever the slot', () => {
  for (const tick of [0, 1]) {
    const { world } = duel(10)
    world.tick += tick
    const [a, b] = world.runners
    for (const r of [a, b]) Object.assign(r, { health: 10, shield: 0 })
    world.step([press({ buttons: Button.fire }), press({ yaw: degrees(180), buttons: Button.fire })])
    assert.deepEqual(world.tally.map(t => [t.kills, t.deaths, t.streak, t.best]), [[1, 1, 0, 1], [1, 1, 0, 1]])
    const deaths = world.events.filter(e => e.type === 'death')
    assert.deepEqual(deaths.map(e => [e.feat, e.run]), [['edge', 1], ['edge', 1]])
  }
})

test('a push counts for a fall and for the machine, but not after a new round', () => {
  const { world, a, b } = duel()
  world.hurt(b, 20, a, 'ram', 5, 3, 0)
  world.kill(b, null, 'machine')
  assert.deepEqual([world.tally[0].kills, world.events.find(e => e.type === 'death')?.feat], [1, null])
  const next = duel()
  next.world.hurt(next.b, 20, next.a, 'ram', 5, 3, 0)
  next.world.restart(10)
  next.world.kill(next.b, null, 'fall')
  assert.equal(next.world.tally[0].kills, 0)
})

test('a hot rivet drops off a runner who falls, and hits nobody else', () => {
  const world = start([-1, -1, -1])
  put(world, 0, 0, 0, 0)
  const b = put(world, 1, 0, 0, -3)
  put(world, 2, 0, 0, -6)
  world.step([press({ buttons: Button.alt })])
  for (let i = 0; i < 15; i++) world.step([])
  assert.equal(world.projectiles[0].stuck, 1)
  world.kill(b, null, 'machine')
  for (let i = 0; i < 40; i++) world.step([])
  assert.deepEqual([world.projectiles[0].stuck, world.tally[0].hits], [-2, 1])
  assert.ok(world.projectiles[0].y < 0.2)
})

test('the dead return with the same kit as everybody else', () => {
  const { world, b } = duel()
  Object.assign(b, { owned: 31, ammo: [0, 9, 9, 9, 9], charges: 4 })
  world.kill(b, null, 'fall')
  let ticks = 0
  while (!b.alive) { world.step([]); ticks++ }
  assert.ok(Math.abs(ticks - vitals.respawn) <= 2)
  assert.equal(b.owned, 1)
  assert.equal(b.charges, tools.charge.carry)
  assert.equal(b.health + b.shield, whole)
})

test('rules can start another round inside a match', () => {
  const world = start()
  const step = (rounds: number) => {
    const again = world.tick === 50
    world.step([press({ buttons: Button.fire }), press()])
    if (again) world.restart(120)
    return rounds + (again ? 1 : 0)
  }
  world.rules.respawn = () => 60000
  put(world, 0, 10, 0, 0)
  world.step([press({ buttons: Button.alt }), press()])
  world.kill(world.runners[1], world.runners[0], 'ram')
  while (world.tick < 50) step(0)
  assert.equal(world.runners[1].alive, false, 'waits for the round')
  step(0)
  assert.deepEqual(world.runners.map(r => [r.alive, r.health, r.shield, r.owned, r.tool]), [[true, vitals.health, vitals.shield, 1, 0], [true, vitals.health, vitals.shield, 1, 0]])
  assert.ok(world.items.every(item => item.wait === 0))
  assert.equal(world.projectiles.length, 0)
  const shots = world.tally[0].shots
  while (world.live === false) { assert.equal(world.tally[0].shots, shots, 'nobody fires during the wait'); step(0) }
  assert.equal(world.tick, 172)
  assert.equal(world.tally[0].kills, 1, 'the tally of the match stays')
})

test('a charge that lies still from the start bursts like any other', () => {
  const world = start(), a = put(world, 0, 0, 0, 0), b = put(world, 1, 0, 0, 2)
  world.launch(a, press(), 'charge', 0, 0, 0.13, 1, 0, 0, 0)
  for (let i = 0; i <= tools.charge.life + 1; i++) world.step([])
  assert.ok(b.shield < vitals.shield)
})

test('a fall after the end ends below the map and changes no score', () => {
  const { world, a, b } = duel()
  // Pushed by the other one just before.
  world.hurt(b, 1, a, 'riveter', 0, 1, 0)
  world.step([])
  world.overAt = world.tick; world.outcome = { winner: 0 }
  put(world, 1, 500, 0, 500)
  const before = JSON.stringify([world.tally, world.rules.points])
  const told: GameEvent[] = []
  for (let i = 0; i < outro; i++) { world.step([]); told.push(...seen(world, 'death')) }
  assert.deepEqual(told.map(e => e.type === 'death' && [e.slot, e.attacker, e.cause]), [[1, -1, 'fall']])
  assert.ok(!b.alive && a.alive && b.y < world.map.level.floor && b.y > world.map.level.floor - 1)
  assert.equal(JSON.stringify([world.tally, world.rules.points]), before)
})
