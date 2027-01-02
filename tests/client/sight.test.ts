// Whom the damage numbers tell of: everybody of whom the picture shows some armour, and nobody else. With the real bodies, in the pose of each picture.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sim as heliostat } from '../../maps/heliostat/sim.ts'
import { createDamage, type Drawn } from '../../src/hud/damage.ts'
import { project } from '../../src/hud/signs.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import { simFor } from '../../src/map/modes.ts'
import type { Frame } from '../../src/net/client.ts'
import type { View } from '../../src/render/engine.ts'
import { createRandom } from '../../src/sim/random.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { Blocks, type Solid } from '../../src/sim/solids.ts'
import { Space } from '../../src/sim/space.ts'
import { body, countdown, TICK, vitals } from '../../src/sim/tuning.ts'
import { Button } from '../../src/sim/types.ts'
import type { World } from '../../src/sim/world.ts'
import { play } from '../net/links.ts'
import { bodies } from '../runner/crew.ts'
import { course, degrees, pitchDegrees, press, put, start, yard } from '../sim/yard.ts'
import { lens } from './lens.ts'
import { Page } from './page.ts'

type Crew = Awaited<ReturnType<typeof bodies>>
type Scene = Pick<Frame, 'self' | 'runners' | 'time'> & { space: Pick<Space, 'glimpse' | 'water'> }

/** What the numbers of a display say that somebody can read now. */
const reads = (box: Page) => box.all('damage')[0]!.children.filter(node => Number(node.style.opacity) > 0.05).map(node => `${node.children[0]!.className} ${node.children[0]!.textContent.trim()}`)
const hit = (slot: number, attacker: number, tick = 1200) => ({ type: 'hit', tick, slot, attacker, cause: 'riveter', amount: 12, shield: false, broke: false, head: false, x: 0, y: 1, z: 0 }) as const
/** Whether a hit in this picture alone would have a number. */
function told(frame: Scene, view: View, drawn: Drawn, slot: number) {
  const page = new Page(), damage = createDamage(page as never, s => s === slot)
  damage.hit(hit(slot, frame.self.slot)); damage.update(frame, view, true, drawn)
  return reads(page).length > 0
}

/** Whether the picture shows any of these places, moved by some metres. tests/sim/glimpse.test.ts compares `glimpse` with single looks. */
function shows(at: Float64Array, { space }: Pick<Scene, 'space'>, view: View, dx = 0, dy = 0) {
  const moved = dx || dy ? at.map((v, i) => v + [dx, dy, 0][i % 3]!) : at, spot = { x: 0, y: 0, far: 0, out: false, side: 0 }, below = space.water(view.x, view.y, view.z) > view.y
  return space.glimpse(view.x, view.y, view.z, moved, (x, y, z) => (space.water(x, y, z) > y) === below && !project({ x, y, z }, view, 16 / 9, 1, spot).out) >= 0
}

/**
 * Holds the numbers against the armour of each picture. Armour that comes out further than the table of places is exact must have a number: 1 cm of the helmet, 2.5 cm of
 * anything else. Without any in sight there is none. `dx` and `dy` point to where more of it is hidden.
 */
function judge() {
  const count = { must: 0, never: 0, between: 0, barely: 0, nearly: 0 }
  return {
    count,
    look(name: string, crew: Crew, slot: number, frame: Scene, view: View, dx: number, dy: number) {
      const { at: all, helmet } = crew.armour(slot), number = told(frame, view, crew.outline, slot), much = (at: Float64Array, by: number) => shows(at, frame, view, dx * by, dy * by)
      if (!shows(all, frame, view)) {
        count.never++; assert.equal(number, false, `${name}: nothing in sight and a number`)
        if (much(all, -0.02)) count.nearly++
      } else if (much(helmet, 0.01) || much(all, 0.025)) {
        count.must++; assert.equal(number, true, `${name}: armour in sight and no number`)
        if (!much(all, 0.03)) count.barely++
      } else count.between++
    },
  }
}

const eyes = (f: Frame, more: object): View => ({ x: f.self.x, y: f.self.y + f.self.eye, z: f.self.z, yaw: 0, pitch: 0, roll: 0, fov: 1.7, zoom: 1, ...more }) as never

test('Over the lip of the high walk of Heliostat a number tells of the helmet that the picture shows, for both seats, standing and low, looking up and down', async () => {
  const map = simFor(heliostat, 'deathmatch'), { look, count } = judge()
  for (const shooter of [0, 1]) for (const [low, pitch, yaw] of [[false, 0, 180], [false, -45, 0], [false, 50, 90], [true, 0, 0], [true, -45, 0], [true, 50, 0], [true, 0, 180], [true, -45, 90]] as const) {
    const victim = 1 - shooter, crew = await bodies(2, shooter), first = low ? 20.2 : 22.6, far = low ? 1.1 : 1.3, steps = 1.5 * TICK
    play({ map, paths: [{ rtt: 0 }, { rtt: 80 }], steps: countdown + steps,
      input: slot => ({ take: () => ({ yaw: degrees(slot === shooter ? 180 : yaw), pitch: slot === shooter ? 0 : pitchDegrees(pitch), forward: 0, right: 0, buttons: slot === victim && low ? Button.slide : 0, tool: -1 }) }) as never,
      afterTick(w) {
        // Goes back from the lip a little in every step, so the pictures have it a centimetre apart.
        put(w, shooter, 11.5, 0.001, 7)
        put(w, victim, 11.5, 4.501, first + far * Math.max(0, w.tick - countdown) / steps, low ? { low: true, eye: body.eyeLow } : {})
      },
      picture(slot, f, tick) {
        if (slot !== shooter) return
        const view = eyes(f, { yaw: Math.PI, pitch: 0.28 })
        crew.update(f, view)
        if (tick > countdown + 20 && f.runners.some(r => r.slot === victim)) look(`seat ${shooter}, ${low ? 'low' : 'standing'}, pitch ${pitch}, yaw ${yaw}, z ${f.runners.find(r => r.slot === victim)!.z.toFixed(3)}`, crew, victim, f, view, 0, -1)
      } })
  }
  assert.ok(Math.min(count.must, count.never) > 100 && Math.min(count.barely, count.nearly) > 50, JSON.stringify(count))
})

/** How steep the lowest look over the lip is from the place at z = 7. */
const LIP = 0.28807

/** What the display says of a Riveter shot up to the high walk, and the damage that the host counts. `aim` is in radians from due south, to the left and up. */
async function shot(shooter: number, [x, z]: readonly [number, number], aim: { yaw: number; pitch: number }, at: readonly [number, number], turn: { yaw: number; pitch: number }, more: { health?: number; low?: boolean; onHit?: (view: View, vertices: Float64Array) => void } = {}) {
  const map = simFor(heliostat, 'deathmatch'), page = new Page(), victim = 1 - shooter, damage = createDamage(page as never, s => s === victim), crew = await bodies(2, shooter), { health = vitals.health, low = false } = more
  let fire = false, number = '', dealt = 0
  play({ map, paths: [{ rtt: 0 }, { rtt: 80 }], steps: countdown + TICK,
    input: slot => ({ take: () => ({ ...slot === shooter ? { yaw: degrees(180 + aim.yaw * 180 / Math.PI), pitch: pitchDegrees(aim.pitch * 180 / Math.PI) } : { yaw: degrees(turn.yaw), pitch: pitchDegrees(turn.pitch) }, forward: 0, right: 0, buttons: slot === shooter ? fire ? Button.fire : 0 : low ? Button.slide : 0, tool: -1 }) }) as never,
    afterTick(w) {
      if (w.tick === countdown - 1) { put(w, shooter, x, 0.001, z); put(w, victim, at[0], 4.501, at[1], { health, shield: 0, shieldWait: TICK, ...low && { low: true, eye: body.eyeLow } }) }
      fire = w.tick >= countdown + 20 && w.tick < countdown + 24
      dealt = w.tally[shooter]!.damage
    },
    picture(slot, f) {
      if (slot !== shooter) return
      const view = eyes(f, { yaw: Math.PI + aim.yaw, pitch: aim.pitch })
      for (const e of f.events) { if (e.type === 'hit') damage.hit(e); if (e.type === 'death') damage.fell(e.slot, e.tick, true); crew.event(e, f) }
      crew.update(f, view); damage.update(f, view, true, crew.outline)
      if (more.onHit && f.events.some(e => e.type === 'hit' && e.slot === victim)) more.onHit(view, crew.armour(victim).at)
      number = reads(page)[0] ?? number
    } })
  return { number, dealt: Math.round(dealt) }
}

test('A Riveter shot over that lip has its number when the helmet is in sight, and none when only the shot can reach it', async () => {
  // Low at 20.75 the shot meets somebody of whom the picture shows nothing. At 20.57 they look down and the crown comes out.
  for (const shooter of [0, 1]) for (const [z, health, expected, dealt, low = false, pitch = 0] of [[22.5, 60, 'head 30', 30], [22.9, 10, 'kill 10', 10], [23.5, 60, '', 0], [20.57, 60, 'head 30', 30, true, -45], [20.75, 60, '', 30, true, 0]] as const) {
    // Somebody low is shot at two centimetres above the edge of the lip.
    const aim = { yaw: 0, pitch: low ? Math.atan(LIP + 0.02 / (z - 7)) : Math.atan2(4.5 + 1.74 - 1.62, z - 7) }
    assert.deepEqual(await shot(shooter, [11.5, 7], aim, [11.5, z], low ? { yaw: 0, pitch } : { yaw: 180, pitch: aim.pitch * 180 / Math.PI }, { health, low }), { number: expected, dealt }, `z=${z}, seat ${shooter}`)
  }
})

test('A grazing hit just below the concrete lip stays hidden for both seats', async () => {
  const z = 20.632, aim = { yaw: 0, pitch: Math.atan(LIP + 0.02 / (z - 7)) }, shots = []
  const deck = heliostat.level.solids.find(s => s.name === 'field/east deck')!
  assert.deepEqual([deck.min, deck.max], [[3.75, 4, 17], [28, 4.5, 23]])
  for (const shooter of [0, 1]) {
    let highest = -Infinity
    // Project the actual armour onto the front of the deck, independently of the collision and visibility code.
    shots.push(await shot(shooter, [11.5, 7], aim, [11.5, z], { yaw: 0, pitch: -45 }, { low: true, onHit(view, vertices) {
      for (let i = 0; i < vertices.length; i += 3) {
        const x = vertices[i]!, y = vertices[i + 1]!, z = vertices[i + 2]!
        assert.ok(view.x > 3.75 && view.x < 28 && x > 3.75 && x < 28 && view.z < 17 && z > 17 && z < 23 && y > 4)
        highest = Math.max(highest, view.y + (y - view.y) * (17 - view.z) / (z - view.z))
      }
    } }))
    assert.ok(highest > 4.49 && highest < 4.5, `seat ${shooter}, highest point at the lip ${highest}`)
  }
  assert.deepEqual(shots, [{ dealt: 30, number: '' }, { dealt: 30, number: '' }])
})

test('A hit on a shield, a break and a hit on health each have a number as soon as a hair of the figure shows over a wall, at every level of detail, and none before', async () => {
  const levels = new Set<number>(), walled = (top: number) => { const b = new LevelBuilder(); b.box([-9, -9, -1.2], [9, top, -1]); return new Space(b.finish(-20)) }
  // What the host itself tells of each blow: the shield before it, and the damage of each part of it. After a break the next part is the rest of it.
  const blows = { 'shield 15': [vitals.shield, [15]], 'broke 52': [45, [52]], 'broke 60': [45, [52, 8]], 'body 20': [0, [20]], 'head 30': [0, [15], 2] } as const
  const words = (w: World, slot: number, [shield, parts, head = 1]: readonly [number, readonly number[], number?]) => {
    Object.assign(w.runners[slot]!, { shield, health: vitals.health }); w.events = []; w.tick += TICK
    for (const amount of parts) { w.hurt(w.runners[slot]!, amount, w.runners[1 - slot]!, 'riveter', 0, 0, 0, head); w.tick++ }
    return w.events.flatMap(e => e.type === 'hit' ? [e] : [])
  }
  for (const seat of [0, 1]) for (const far of [3, 7, 15, 40]) {
    const w = start()
    w.step([])
    const me = put(w, seat, 0, 0, 0), rival = put(w, 1 - seat, 0, 0, -far), crew = await bodies(2, seat)
    const frame = (space: Space) => ({ self: me, runners: w.runners, space, time: w.tick / TICK, dt: 1 / 60, phase: 'live', liveFrom: 0, events: [] }) as unknown as Frame, open = frame(walled(-8)), view = eyes(open, {})
    for (let i = 0; i < 3; i++) crew.update(open, view)
    const { at, level } = crew.armour(rival.slot)
    levels.add(level)
    // The looks go up, so the near edge of the wall, one metre away, is the one that hides.
    let edge = -Infinity
    for (let i = 0; i < at.length; i += 3) edge = Math.max(edge, view.y + (at[i + 1]! - view.y) / (view.z - at[i + 2]!))
    assert.ok(edge > view.y)
    // A millimetre of the helmet, or a tenth of a millimetre less than nothing.
    for (const [top, shown] of [[edge - 0.001 / far, true], [edge + 0.0001, false]] as const) for (const [number, blow] of Object.entries(blows)) {
      const page = new Page(), damage = createDamage(page as never, s => s === rival.slot), told = words(w, rival.slot, blow)
      assert.deepEqual(told.map(e => [e.broke, !!e.rest]), blow[1].map((_, i) => [number.startsWith('broke') && !i, i > 0]))
      for (const e of told) damage.hit(e)
      damage.update(frame(walled(top)), view, true, crew.outline)
      assert.deepEqual(reads(page), shown ? [number] : [], `${number} at ${far} m, level ${level}, seat ${seat}, ${shown ? 'in' : 'out of'} sight`)
    }
  }
  assert.equal(levels.size, 4)
})

test('A shoulder that shows in a corner between the lip and a post has its number, for both seats', async () => {
  // The shoulder is further in than the head and the arm, which both stay hidden.
  const dx = 8.45893 - 10, dy = 6.05858 - 1.621, dz = 22.22647 - 7
  for (const shooter of [0, 1]) for (const pitch of [-45, -35]) {
    const { number, dealt } = await shot(shooter, [10, 7], { yaw: Math.atan2(dx, dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }, [8.298, 22.3], { yaw: 0, pitch })
    assert.ok(dealt > 0, 'the shot is a hit')
    assert.match(number, new RegExp(` ${dealt}$`), `pitch ${pitch}, seat ${shooter}`)
  }
})

/** Two runners in a picture of their own, with the eyes of the first at (x, y, z). */
async function scene(space: Space) {
  const crew = await bodies(2), runners = [0, 1].map(i => Object.assign(createRunner(i, -1), { alive: true, grounded: true }))
  const frame = { self: runners[0], runners, projectiles: [], dt: 1 / 60, time: 10, tick: 1200, liveFrom: 0, space, phase: 'live', outcome: null } as unknown as Frame
  return {
    crew, rival: runners[1]!, frame,
    /** Some pictures go by, until the body has its pose. */
    draw(view: View, pictures = 1, each?: () => void) { for (let i = 0; i < pictures; i++) { frame.time += 1 / 60; frame.tick += 2; each?.(); crew.update(frame, view) } },
  }
}
const from = (x: number, y: number, z: number, more: object = {}): View => ({ x, y, z, yaw: 0, pitch: 0, roll: 0, fov: 1.7, zoom: 1, ...more }) as never

test('Beside either edge of a passage a number tells of the shoulder that the picture shows, and of nothing that is only near the edge', async () => {
  const { space } = start(), { crew, rival, draw, frame } = await scene(space), { look, count } = judge()
  // The walls of the yard run from z = -34 to -40. The eyes are 5 cm behind the edge.
  for (const [x, side] of [[17.55, 1], [19.45, -1]] as const) for (const low of [false, true]) for (const yaw of [0, 60, 135, 180, 290]) {
    const view = from(x, 1.62, -30)
    Object.assign(rival, { low, eye: low ? 0.82 : 1.62, yaw: degrees(yaw), y: 0, z: -42 })
    const go = (away: number) => { frame.time += 2; rival.x = x - side * away; draw(view, 12) }
    // Looks first for the place where the last armour goes behind the edge, and then around it.
    let a = 0, b = 1
    for (let i = 0; i < 9; i++) { const t = (a + b) / 2; go(t); if (shows(crew.armour(1).at, frame, view)) a = t; else b = t }
    for (const by of [-0.4, -0.1, -0.05, -0.029, -0.0275, -0.026, -0.015, -0.005, 0.003, 0.006, 0.01, 0.014, 0.018, 0.05, 0.3]) {
      go(b + by)
      look(`${low ? 'low' : 'standing'} at ${rival.x.toFixed(2)}, turned ${yaw}`, crew, 1, frame, view, -side, 0)
    }
    // After a last blow on that shoulder the number stays at it, also without a body, and goes when a wall comes before the place.
    go(b - 0.05)
    const page = new Page(), damage = createDamage(page as never, s => s === 1), next = (after: number, eye = view) => { frame.time += after; damage.update({ ...frame, runners: gone ? [frame.runners[0]!] : frame.runners }, eye, true, crew.outline); return reads(page) }
    let gone = false
    damage.hit(hit(1, 0)); assert.deepEqual(next(0), ['body 12'])
    damage.hit(hit(1, 0, 1201)); damage.fell(1, 1201, true); assert.deepEqual(next(0.1), ['kill 24'])
    gone = true; next(0.02); assert.deepEqual(next(0.5), ['kill 24'])
    const aside = { ...view, x: view.x - side }
    next(0.01, aside); assert.deepEqual(next(0.4, aside), [])
  }
  assert.ok(Math.min(count.must, count.never) > 100 && Math.min(count.barely, count.nearly) > 20, JSON.stringify(count))
})

test('A swimmer or diver whose armour is all under water has no number, and somebody with some of it above the water has one', async () => {
  const { look, count } = judge()
  for (const shooter of [0, 1]) for (const does of ['leaps', 'swims', 'dives'] as const) {
    let now = 0
    const crew = await bodies(2, shooter), victim = 1 - shooter
    play({ map: course, paths: [{ rtt: 0 }, { rtt: 80 }], steps: countdown + 1.5 * TICK,
      input: slot => ({ take: () => ({ yaw: 0, pitch: slot === shooter ? pitchDegrees(-3) : 0, forward: slot === victim ? 1 : 0, right: 0, buttons: slot !== victim ? 0 : does === 'leaps' ? Button.jump : does === 'dives' && now > countdown + 60 ? Button.slide : 0, tool: -1 }) }) as never,
      afterTick(w: World) {
        now = w.tick
        if (w.tick !== countdown - 1) return
        put(w, shooter, 35, 0.004, -15); put(w, victim, 35, 1.3, -21)
      },
      picture(slot, f, tick) {
        const rival = f.runners.find(r => r.slot === victim)
        if (slot !== shooter || !rival) return
        const view = eyes(f, { pitch: -3 * Math.PI / 180 })
        crew.update(f, view)
        if (tick < countdown + 10) return
        look(`seat ${shooter}, ${does}, step ${tick - countdown}`, crew, victim, f, view, 0, -1)
      } })
  }
  assert.ok(count.must > 100 && count.never > 100, JSON.stringify(count))
})

test('Whoever dives has no number as soon as the water is over the armour, although the eye comes down later', async () => {
  const sim = start(), r = put(sim, 0, 35, 1.7, -21), { crew, rival, frame, draw } = await scene(sim.space), view = from(35, 4, -10), { look, count } = judge(), early: boolean[] = []
  for (let i = 0; i < 120; i++) {
    sim.step([press({ forward: 1, buttons: i < 60 ? 0 : Button.slide })])
    if (i % 2 === 0) continue
    Object.assign(rival, r, { slot: 1 }); draw(view)
    if (i < 40) continue
    look(`step ${i}`, crew, 1, frame, view, 0, -1)
    if (r.low && r.eye > 1) early.push(told(frame, view, crew.outline, 1))
  }
  assert.ok(r.low && r.water >= 2 && early.includes(false), `dives, and is under water before the eye is down: ${early}`)
  assert.ok(count.must >= 8 && count.never >= 20, JSON.stringify(count))
})

test('Somebody low in a flood has a number as long as the top of the drawn head is over the water', async () => {
  const { crew, rival, frame, draw } = await scene(start().space), view = from(0, 3, 10)
  for (const pitch of [0, -45, 60]) for (const yaw of [0, 70, 180]) {
    Object.assign(rival, { low: true, eye: body.eyeLow, yaw: degrees(yaw), pitch: pitchDegrees(pitch), x: 0, y: 0, z: 0 })
    frame.time += 2; draw(view, 30)
    const { at, helmet } = crew.armour(1), top = (places: Float64Array) => places.reduce((most, v, i) => i % 3 === 1 ? Math.max(most, v) : most, 0), crown = top(helmet)
    // Something else may be higher than a head that looks down.
    for (const [height, expected] of [[crown - 0.02, true], [top(at) - 0.03, true], [top(at) + 0.005, false]] as const) {
      const space = { glimpse: frame.space.glimpse.bind(frame.space), water: (_x: number, _y: number, z: number) => z < 5 ? height : -100 }
      assert.equal(told({ ...frame, space }, view, crew.outline, 1), expected, `water at ${height.toFixed(3)}, crown at ${crown.toFixed(3)}, pitch ${pitch}, yaw ${yaw}`)
    }
  }
})

test('Behind a straight edge, in any pose and also as a fallen body, more than 2.5 cm of armour or 1 cm of the helmet always has a number, and nothing in sight never has one', async () => {
  const random = createRandom(31), { crew, rival, frame, draw } = await scene(new Space({ ...yard(), movers: [], water: [] })), kinds = ['stand', 'run', 'low', 'slide', 'swim', 'tread', 'air', 'hang', 'dead', 'dead'] as const
  const count: Record<string, { must: number; never: number; told: number }> = {}
  for (let n = 0; n < 400; n++) {
    const kind = kinds[n % kinds.length]!, way = random() * 7, speed = { stand: 0, run: 8, low: 3, slide: 11, swim: 5, tread: 1, air: 9, hang: 9, dead: 6 }[kind], low = kind === 'low' || kind === 'slide', wet = kind === 'swim' || kind === 'tread', up = kind === 'air' || kind === 'hang' ? 3 : 0
    Object.assign(rival, createRunner(1, -1), { alive: true, x: 8, y: up, z: 0, vx: Math.sin(way) * speed, vz: Math.cos(way) * speed, vy: kind === 'air' ? random() * 8 - 4 : 0, yaw: Math.floor(random() * 65536), pitch: Math.floor((random() - 0.5) * 29000), tool: Math.floor(random() * 5),
      low, sliding: kind === 'slide', eye: low ? 0.82 : 1.62, grounded: !wet && !up, water: kind === 'swim' ? 3 : kind === 'tread' ? 2 : 0, tether: kind === 'hang', tetherX: 9, tetherY: 11, tetherZ: 3 })
    frame.time += 2
    const turn = random() * 7, far = 4 + random() * 12, view = from(0, 2, 9)
    draw(view, 15 + Math.floor(random() * 30))
    if (kind === 'dead') {
      crew.event({ type: 'death', tick: frame.tick + 1, slot: 1, attacker: 0, cause: 'riveter', vx: rival.vx, vy: random() * 7, vz: rival.vz, feat: null, run: 1 }, frame)
      rival.alive = false
      draw(view, 1 + Math.floor(random() * 90))
    }
    const { at: all, helmet } = crew.armour(1), past = (at: Float64Array, n: number[], d: number) => { let most = -Infinity; for (let i = 0; i < at.length; i += 3) most = Math.max(most, at[i]! * n[0]! + at[i + 1]! * n[1]! + at[i + 2]! * n[2]! - d); return most }
    const middle = [0, 1, 2].map(k => { let least = Infinity, most = -Infinity; for (let i = k; i < all.length; i += 3) { least = Math.min(least, all[i]!); most = Math.max(most, all[i]!) } return (least + most) / 2 }), eye = [middle[0]! + Math.sin(turn) * far, middle[1]! + random() * 4 - 1, middle[2]! + Math.cos(turn) * far], long = Math.hypot(...middle.map((v, k) => v - eye[k]!)), ahead = middle.map((v, k) => (v - eye[k]!) / long)
    // The number stands where the runner is, which a fallen body leaves. Here that is in the picture as well.
    Object.assign(rival, { x: middle[0], y: middle[1]! - 1, z: middle[2] })
    Object.assign(view, { x: eye[0], y: eye[1], z: eye[2], yaw: turn, pitch: Math.asin(ahead[1]!) })
    for (let m = 0; m < 12; m++) {
      // An edge in any direction across the look. It turns around the eyes until so much of the armour comes out beside it.
      const lean = random() * 7, side = cross(ahead, [0, 1, 0]), above = cross(side, ahead), across = side.map((v, k) => v * Math.cos(lean) + above[k]! * Math.sin(lean)), out = m % 3 ? random() * 0.05 : random() * -0.05
      let a = -1, b = 1, normal = across
      for (let i = 0; i < 40; i++) { const t = (a + b) / 2; normal = across.map((v, k) => v * Math.cos(t) + ahead[k]! * Math.sin(t)); if (past(all, normal, dot(normal, eye)) > out) b = t; else a = t }
      const wall: Solid = { planes: [...normal, dot(normal, eye), ...ahead, dot(ahead, eye) + long / 2 + 0.2, ...ahead.map(v => -v), -dot(ahead, eye) - long / 2], faces: 3, min: [-99, -99, -99], max: [99, 99, 99], surface: 'concrete', blocks: Blocks.all }
      const space = new Space({ ...yard(), solids: [wall], movers: [], water: [] }), number = told({ ...frame, space }, view, crew.outline, 1), name = `${kind} ${n}.${m}, ${(out * 1000).toFixed(1)} mm in sight`, c = count[kind] ??= { must: 0, never: 0, told: 0 }
      if (out < 0) { c.never++; assert.equal(number, false, name) }
      else if (out > 0.025 || past(helmet, normal, dot(normal, eye)) > 0.01) { c.must++; assert.equal(number, true, name) }
      if (number) c.told++
    }
  }
  assert.ok(Object.values(count).length === 9 && Object.values(count).every(c => c.must > 80 && c.never > 80), JSON.stringify(count))
})
const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i]!, 0)
const cross = (a: number[], b: number[]) => { const c = [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!], long = Math.hypot(...c); return c.map(v => v / long) }

test('A hit at 60 m has its number with the armour that the leaning picture shows at its edge, and none once that has turned out of it', () => {
  // The case of the review: 0.019 radians, and a rival high or low at either edge of the screen.
  const open = new Space(yard()), random = createRandom(3), camera = lens(1920, 1080), count = { shown: 0, hidden: 0, lean: 0 }
  for (let i = 0; i < 4000; i++) {
    const roll = i % 2 ? -0.019 : 0.16 * random() - 0.08, zoom = i % 3 ? 1 : 1 + 3 * random(), up = 9 / 16 * Math.tan(0.85) / zoom, view = from(0, 60, 0, { roll, zoom })
    // Somewhere along the four edges, a little inside or outside.
    const along = 2 * random() - 1, edge = (random() < 0.5 ? -1 : 1) * (1 + 0.1 * (random() - 0.5)), [x, y] = i % 4 < 2 ? [edge * 16 / 9, along] : [along * 16 / 9, edge], at = [60 * up * x!, 60 + 60 * up * y!, -60]
    const drawn = camera(view)(at[0]!, at[1]!, at[2]!), shown = Math.abs(drawn.x) <= 16 / 9 && Math.abs(drawn.y) <= 1
    const rival = Object.assign(createRunner(1, -1), { alive: true, x: at[0], y: at[1]! - 0.72 * body.eye, z: at[2] }), frame = { self: createRunner(0, -1), runners: [rival], time: 10, space: open } as unknown as Scene
    assert.equal(told(frame, view, () => at, 1), shown, `roll ${roll}, zoom ${zoom}, ${JSON.stringify(drawn)}`)
    count[shown ? 'shown' : 'hidden']++
    if (shown !== (Math.abs(x!) <= 16 / 9 && Math.abs(y!) <= 1)) count.lean++
  }
  assert.ok(Math.min(count.shown, count.hidden) > 1000 && count.lean > 300, JSON.stringify(count))
})

test('A rival is looked at once in a picture, and not at all without a number that could stand there', async () => {
  const { space } = start(), { crew, draw, frame, rival } = await scene(space), view = from(0, 1.62, 10), page = new Page(), damage = createDamage(page as never, s => s === 1)
  Object.assign(rival, { x: 0, y: 0, z: 0 }); draw(view, 20)
  let asked = 0
  const drawn: Drawn = slot => { asked++; return crew.outline(slot) }, next = (after: number) => { draw(view); frame.time += after; asked = 0; damage.update(frame, view, true, drawn); return asked }
  assert.equal(next(0), 0)
  for (let i = 0; i < 5; i++) damage.hit(hit(1, 0, frame.tick + i))
  assert.equal(next(0), 1); assert.equal(next(0), 1)
  // Behind the wall it asks until the number goes, and no longer.
  Object.assign(rival, { x: 30, z: 40 })
  assert.equal(next(0), 1); assert.equal(next(0.1), 1); next(0.06)
  assert.deepEqual([next(0), next(0)], [0, 0])
})
