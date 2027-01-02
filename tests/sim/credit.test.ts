import assert from 'node:assert/strict'
import test from 'node:test'
import { credit, ram, vitals } from '../../src/sim/tuning.ts'
import { flight } from '../../src/sim/projectiles.ts'
import { Button, type Cause, type Runner } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { course, degrees, plainRules, press, put, start } from './yard.ts'

/** Two against two: the victim with a friend, and two enemies. `died` has what the rules of the map hear. */
function field(teams = [0, 0, 1, 1]) {
  const died: [number, number][] = []
  const world = start(teams, { ...course, rules: options => ({ ...plainRules(options), died(v, k) { died.push([v.slot, k ? k.slot : -1]) } }) })
  const [victim, friend, enemy, other] = teams.map((_, slot) => put(world, slot, slot * 8 - 30, 0, 20))
  return { world, victim, friend, enemy, other, died }
}
const hit = (world: World, victim: Runner, by: Runner | null, amount: number, cause: Cause = 'riveter') => world.hurt(victim, amount, by, cause, 0, 0, 0)
const wait = (world: World, steps: number) => { for (let i = 0; i < steps; i++) world.step([]) }
/** Every death of the last step as the clients hear it. */
const told = (world: World) => world.events.flatMap(e => e.type === 'death' ? [{ slot: e.slot, by: e.attacker, cause: e.cause, run: e.run, feat: e.feat }] : [])
const kills = (world: World) => world.tally.map(t => t.kills)
/** Below the map in the next step. */
const fall = (world: World, ...who: Runner[]) => { for (const r of who) Object.assign(r, { y: world.map.level.floor - 1, ride: -1, grounded: false }); world.step([]) }

test('after a hit the map makes the kill of the last enemy, and everything hears the same of it', () => {
  for (const cause of ['fall', 'machine', 'water'] as const) {
    const { world, victim, enemy, other, died } = field()
    hit(world, victim, enemy, 90)
    hit(world, victim, other, 10)
    world.events = []
    world.kill(victim, null, cause)
    assert.deepEqual(told(world), [{ slot: 0, by: 3, cause, run: 1, feat: cause === 'fall' ? 'drop' : null }], 'the last one, not the one who did the most')
    assert.deepEqual([kills(world), died, world.tally[3].streak, world.tally[0].deaths], [[0, 0, 0, 1], [[0, 3]], 1, 1])
  }
})

test('a throw without damage is a part as well', () => {
  const { world, victim, enemy, other } = field()
  hit(world, victim, other, 30)
  hit(world, victim, enemy, 0, 'ram')
  fall(world, victim)
  assert.deepEqual([told(world)[0].by, kills(world)], [2, [0, 0, 1, 0]])
  // Whoever was there first and comes again is the last one.
  const again = field()
  for (const by of [again.enemy, again.other, again.enemy]) hit(again.world, again.victim, by, 1)
  fall(again.world, again.victim)
  assert.equal(told(again.world)[0].by, 2)
})

test('the own blast gives the kill to the last enemy, with the word of their tool and no praise for the blast', () => {
  const { world, victim, enemy, friend, died } = field()
  hit(world, victim, enemy, 100, 'arc')
  hit(world, victim, friend, 0, 'ram')
  victim.airborne = 100
  world.events = []
  world.hurt(victim, 999, victim, 'piledriver', 0, 0, 0, 1, victim.x, victim.y, victim.z, 'return')
  assert.deepEqual(told(world), [{ slot: 0, by: 2, cause: 'arc', run: 1, feat: null }])
  assert.deepEqual(died, [[0, 2]])
  // A friend who pushed them into it has to answer for it, as for a push into the water. Without anybody it stays the own doing.
  for (const [pushed, by, word] of [[true, 1, 'ram'], [false, -1, 'charge']] as const) {
    const alone = field()
    if (pushed) hit(alone.world, alone.victim, alone.friend, 0, 'ram')
    Object.assign(alone.victim, { health: 1, shield: 0 })
    alone.world.events = []
    hit(alone.world, alone.victim, alone.victim, 50, 'charge')
    assert.deepEqual([told(alone.world), kills(alone.world), alone.died], [[{ slot: 0, by, cause: word, run: 0, feat: null }], [0, 0, 0, 0], [[0, -1]]])
  }
})

test('a part lasts until the shield is full again, and at least a few seconds', () => {
  // The shield is whole at once. Then the time alone counts.
  for (const [late, by] of [[credit - 1, 2], [credit + 1, -1]]) {
    const { world, victim, enemy } = field()
    hit(world, victim, enemy, 0, 'ram')
    wait(world, late)
    fall(world, victim)
    assert.equal(told(world)[0].by, by, `${late} steps later`)
  }
  // Broken, it takes longer than that.
  const { world, victim, enemy } = field()
  hit(world, victim, enemy, vitals.shield)
  wait(world, vitals.off)
  assert.ok(vitals.off >= credit && victim.shield < vitals.shield)
  fall(world, victim)
  assert.equal(told(world)[0].by, 2, 'while the shield still fills')
  const whole = field()
  hit(whole.world, whole.victim, whole.enemy, vitals.shield + 10)
  while (whole.victim.shield < vitals.shield) whole.world.step([])
  fall(whole.world, whole.victim)
  assert.equal(told(whole.world)[0].by, -1, 'a wound that stays does not keep it')
})

test('it ends in the step in which the shield is whole, and not one later', () => {
  const full = vitals.off + Math.ceil(vitals.shield / vitals.refill)
  for (const [steps, shield, by] of [[full - 1, vitals.shield - vitals.refill, 2], [full, vitals.shield, -1]]) {
    const { world, victim, enemy } = field()
    hit(world, victim, enemy, 120, 'plumbline')
    wait(world, steps)
    assert.equal(victim.shield, shield)
    fall(world, victim)
    assert.equal(told(world)[0].by, by, `${steps} steps after the hit`)
  }
  // A plate that makes it whole ends it as well.
  for (const taken of [false, true]) {
    const { world, victim, enemy } = field(), plate = Object.assign(world.items[0], { kind: 'plate' })
    hit(world, victim, enemy, vitals.shield)
    wait(world, credit)
    Object.assign(victim, { shield: vitals.shield - vitals.plate, shieldWait: 100 })
    if (taken) Object.assign(victim, { x: plate.x, y: plate.y, z: plate.z })
    world.step([])
    assert.equal(victim.shield, taken ? vitals.shield : vitals.shield - vitals.plate)
    fall(world, victim)
    assert.equal(told(world)[0].by, taken ? -1 : 2, taken ? 'plate' : 'none')
  }
})

test('whoever has not stood since the throw is still on the way down', () => {
  const { world, victim, enemy } = field()
  hit(world, victim, enemy, 0, 'ram')
  for (let i = 0; i < credit * 1.5; i++) { Object.assign(victim, { y: 30, vy: 0, grounded: false }); world.step([]) }
  fall(world, victim)
  assert.equal(told(world)[0].by, 2)
})

test('the small last blow of a friend gives the kill to the enemy who did the most', () => {
  const { world, victim, friend, enemy, other, died } = field()
  hit(world, victim, enemy, 120, 'breaker')
  hit(world, victim, other, 50)
  world.events = []
  hit(world, victim, friend, 30, 'ram')
  assert.deepEqual(told(world), [{ slot: 0, by: 2, cause: 'breaker', run: 1, feat: null }])
  assert.deepEqual([kills(world), died], [[0, 0, 1, 0], [[0, 2]]])
})

test('a friend who did the most has a team kill, which counts for nobody', () => {
  const { world, victim, friend, enemy, died } = field()
  Object.assign(world.tally[1], { streak: 3, best: 3 })
  hit(world, victim, enemy, 60)
  world.events = []
  hit(world, victim, friend, 60)
  hit(world, victim, friend, 60)
  assert.deepEqual(told(world), [{ slot: 0, by: 1, cause: 'riveter', run: 0, feat: null }])
  assert.deepEqual([kills(world), died, world.tally[1].streak, world.tally[0].deaths], [[0, 0, 0, 0], [[0, -1]], 3, 1])
})

test('what was done before the shield was full again is not compared', () => {
  const { world, victim, friend, enemy } = field()
  const from = world.tick
  hit(world, victim, enemy, 30)
  while (victim.shield < vitals.shield) world.step([])
  world.step([])
  assert.ok(world.tick - from < credit, 'the enemy still has a part')
  hit(world, victim, enemy, 20)
  // More than the 20 of the enemy, and less than all that the enemy ever did.
  Object.assign(victim, { shield: 0, health: 40 })
  hit(world, victim, friend, 30)
  world.events = []
  hit(world, victim, friend, 10)
  assert.deepEqual([told(world)[0].by, told(world)[0].run], [1, 0])
})

test('a friend who rams somebody over the edge has a team kill, unless an enemy had a part', () => {
  for (const shot of [false, true]) {
    const { world, victim, friend, enemy, died } = field()
    Object.assign(victim, { x: friend.x, z: friend.z - 1.5 })
    if (shot) hit(world, victim, enemy, 10)
    world.step([press(), press({ buttons: Button.ram })])
    wait(world, ram.buffer)
    assert.ok(Math.abs(victim.vz) > 3 && victim.shield === vitals.shield - (shot ? 10 : 0), 'thrown, and not hurt')
    fall(world, victim)
    assert.deepEqual(told(world), [{ slot: 0, by: shot ? 2 : 1, cause: 'fall', run: shot ? 1 : 0, feat: shot ? 'drop' : null }])
    assert.deepEqual(died, [[0, shot ? 2 : -1]])
  }
})

test('without teams everybody else is an enemy', () => {
  const { world, victim, friend, enemy } = field([-1, -1, -1, -1])
  hit(world, victim, enemy, 100)
  hit(world, victim, friend, 5)
  fall(world, victim)
  assert.deepEqual(told(world), [{ slot: 0, by: 1, cause: 'fall', run: 1, feat: 'drop' }])
})

test('what was sent back belongs to whoever sent it', () => {
  const { world, victim, enemy } = field()
  // The victim throws at the enemy, whose Ram sends the charge back to the feet of the victim.
  Object.assign(victim, { x: 0, z: 0 }); Object.assign(enemy, { x: 0, z: -6 })
  world.step([press({ buttons: Button.charge })])
  let sent = false
  for (let i = 0; i < 400 && !world.events.some(e => e.type === 'explode'); i++) {
    const p = world.projectiles[0]
    const near: boolean = !!p && !sent && Math.hypot(p.x - enemy.x, p.z - enemy.z) < 2.6
    sent ||= near
    world.step([press(), null, press({ yaw: degrees(180), buttons: near ? Button.ram : 0 })])
  }
  assert.ok(sent && world.events.some(e => e.type === 'hit' && e.slot === 0 && e.attacker === 2), 'it comes back and hurts')
  fall(world, victim)
  assert.equal(told(world)[0].by, 2)
})

test('a hot rivet that sticks is a part, for whoever owns it at that moment', () => {
  for (const before of [false, true]) {
    const { world, victim, enemy, other } = field()
    Object.assign(victim, { x: 0, z: -8 }); Object.assign(enemy, { x: 0, z: 0 })
    if (before) hit(world, victim, other, 4, 'arc')
    world.step([null, null, press({ buttons: Button.alt })])
    for (let i = 0; i < 60 && world.projectiles[0]?.stuck !== 0; i++) world.step([])
    assert.deepEqual([world.projectiles[0]!.stuck, world.tally[2].hits, world.tally[2].damage], [0, 1, 0])
    wait(world, 200)
    fall(world, victim)
    assert.deepEqual([told(world)[0].by, kills(world)], [2, [0, 0, 1, 0]], before ? 'after somebody else' : 'alone')
  }
})

test('a hot rivet that was sent back is a part of whoever sent it', () => {
  for (const before of [false, true]) {
    const { world, victim, enemy, other } = field()
    Object.assign(victim, { x: 0, z: 0 }); Object.assign(enemy, { x: 0, z: -8 })
    if (before) hit(world, victim, other, 4, 'arc')
    const { shield } = victim
    world.step([press({ buttons: Button.alt })])
    for (let i = 0; i < 120 && world.projectiles[0]?.stuck !== 0; i++) {
      const p = world.projectiles[0], near = !!p && p.owner === 0 && Math.hypot(p.x - enemy.x, p.z - enemy.z) < 2.4
      world.step([press(), null, press({ yaw: degrees(180), buttons: near ? Button.ram : 0 })])
    }
    assert.deepEqual([world.projectiles[0]?.stuck, world.projectiles[0]?.owner, victim.shield], [0, 2, shield], 'it sticks to whoever shot it')
    fall(world, victim)
    assert.deepEqual([told(world)[0].by, kills(world)], [2, [0, 0, 1, 0]], before ? 'after somebody else' : 'alone')
  }
})

/** `later` is how many steps before the burst its owner falls. */
test('a charge that kills after its owner fell begins no new row for them', () => { for (const later of [0, 1, 30]) {
  const { world, victim, enemy } = field()
  Object.assign(victim, { x: 0, z: 0 }); Object.assign(enemy, { x: 0, z: -40 })
  world.step([press({ buttons: Button.charge })])
  const charge = world.projectiles[0]!
  while (charge.age < flight.charge.life - 1 - later) world.step([])
  Object.assign(charge, { x: enemy.x, y: 0.2, z: enemy.z + 0.5 })
  Object.assign(enemy, { health: 1, shield: 0 })
  hit(world, victim, enemy, 1)
  const deaths: number[][] = []
  fall(world, victim)
  for (let i = 0; i <= later; i++) { deaths.push(...told(world).map(d => [d.slot, d.by])); if (i < later) { Object.assign(charge, { x: enemy.x, y: 0.2, z: enemy.z + 0.5, vx: 0, vy: 0, vz: 0 }); world.step([]) } }
  assert.deepEqual(deaths, [[0, 2], [2, 0]], `${later} steps later`)
  assert.deepEqual([0, 2].map(i => [world.tally[i].kills, world.tally[i].deaths, world.tally[i].streak, world.tally[i].best]), [[1, 1, 0, 1], [1, 1, 0, 1]])
} })

test('a streak ends with the life, and a run of kills goes over it', () => {
  const { world, victim, enemy, other } = field()
  Object.assign(victim, { x: 0, z: 0 })
  world.step([press({ buttons: Button.charge })])
  const charge = world.projectiles[0]!
  fall(world, victim)
  while (charge.age < flight.charge.life - 1) world.step([])
  Object.assign(charge, { x: enemy.x, y: 0.2, z: enemy.z + 0.5, vx: 0, vy: 0, vz: 0 }); Object.assign(enemy, { health: 1, shield: 0 })
  world.step([])
  assert.deepEqual(told(world).map(d => [d.slot, d.by, d.run]), [[2, 0, 1]])
  assert.deepEqual([world.tally[0].streak, world.tally[0].best], [0, 1])
  world.spawn(victim)
  world.events = []
  hit(world, other, victim, 999); hit(world, other, victim, 999)
  assert.deepEqual(told(world).map(d => [d.slot, d.by, d.run]), [[3, 0, 2]], 'a double')
  assert.deepEqual([world.tally[0].streak, world.tally[0].best], [1, 1], 'and the first of this life')
  world.kill(victim, null, 'fall'); world.spawn(victim); world.spawn(enemy); enemy.safeLeft = 0
  world.events = []
  hit(world, enemy, victim, 999); hit(world, enemy, victim, 999)
  assert.deepEqual([told(world).map(d => d.run), world.tally[0].streak], [[3], 1], 'an own death between two kills ends the streak alone')
})

test('a streak and a run of kills both end with the round', () => {
  const { world, victim, enemy, other } = field()
  // The shield takes the first one whole.
  for (const rival of [enemy, other]) { hit(world, rival, victim, 999); hit(world, rival, victim, 999) }
  assert.deepEqual([told(world).map(d => d.run), world.tally[0].streak], [[1, 2], 2])
  world.restart(0); world.step([]); enemy.safeLeft = 0
  world.events = []
  hit(world, enemy, victim, 999); hit(world, enemy, victim, 999)
  assert.deepEqual([told(world).map(d => d.run), world.tally[0].streak, world.tally[0].best], [[1], 1, 2], 'whoever lived through the last round begins again, and the best stays')
})

test('what the rules say of a touch stays with the part of whoever did it, and goes with it', () => {
  let now = false
  const marked: unknown[] = [], world = start([0, 0, 1, 1], { ...course, rules: options => ({ ...plainRules(options), marks: () => now, died(_v, _k, _w, mark) { marked.push(mark) } }) })
  world.runners.forEach((_, slot) => put(world, slot, slot * 8 - 30, 0, 20))
  const [victim, friend, enemy, other] = world.runners
  for (const [touches, worth] of [[[[enemy, true]], true], [[[enemy, false]], false], [[[enemy, true], [other, false]], false], [[[other, false], [enemy, true]], true], [[[enemy, true], [enemy, false]], false], [[[friend, true]], false], [[], false]] as [[Runner, boolean][], boolean][]) {
    marked.length = 0
    for (const [by, mark] of touches) { now = mark; hit(world, victim, by, 0, 'ram') }
    // What they say at the fall is for the map to look at.
    now = true
    world.kill(victim, null, 'fall')
    assert.deepEqual(marked, [worth])
    while (!victim.alive) world.step([])
    victim.safeLeft = 0
  }
})

test('a new life and a new round owe nobody anything', () => {
  for (const anew of [(world: World) => { world.kill(world.runners[0], null, 'fall'); while (!world.runners[0].alive) world.step([]) }, (world: World) => world.restart(0)]) {
    const { world, victim, enemy, friend } = field()
    hit(world, victim, enemy, 20)
    hit(world, victim, friend, 0)
    anew(world)
    const before = kills(world)
    wait(world, 2)
    fall(world, victim)
    assert.deepEqual([told(world)[0].by, kills(world)], [-1, before])
  }
})

test('the part stays with its player through a death of their own and a lost line', () => {
  for (const gone of [(world: World) => world.kill(world.runners[2], null, 'fall'), (world: World) => world.leave(2), (world: World) => { world.leave(2); world.join(2) }]) {
    const { world, victim, enemy } = field()
    hit(world, victim, enemy, 20)
    gone(world)
    fall(world, victim)
    assert.deepEqual([told(world).find(d => d.slot === 0)!.by, kills(world)[2]], [2, 1])
  }
})

test('two who throw each other down in one step get the same, whatever the slot', () => {
  for (const odd of [0, 1]) for (const streak of [0, 5]) {
    const { world, victim, enemy } = field()
    wait(world, odd)
    for (const r of [victim, enemy]) world.tally[r.slot].streak = streak
    hit(world, victim, enemy, 10)
    hit(world, enemy, victim, 10)
    fall(world, victim, enemy)
    const feat = 'drop', deaths = told(world).sort((a, b) => a.slot - b.slot)
    assert.deepEqual(deaths, [{ slot: 0, by: 2, cause: 'fall', run: 1, feat }, { slot: 2, by: 0, cause: 'fall', run: 1, feat }])
    assert.deepEqual([0, 2].map(i => [world.tally[i].kills, world.tally[i].deaths, world.tally[i].streak]), [[1, 1, 0], [1, 1, 0]])
  }
})
