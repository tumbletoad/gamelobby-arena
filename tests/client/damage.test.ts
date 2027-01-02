// The numbers beside whoever one hits: what they add up, what their sign says, and whom they never tell of. Played through the whole display.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { sim as heliostat } from '../../maps/heliostat/sim.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { beside, stay } from '../../src/hud/damage.ts'
import { createHud } from '../../src/hud/index.ts'
import { simFor } from '../../src/map/modes.ts'
import type { Frame } from '../../src/net/client.ts'
import { createRandom } from '../../src/sim/random.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { helmetAt, meetRunner } from '../../src/sim/shapes.ts'
import { Button } from '../../src/sim/types.ts'
import { body, TICK, countdown } from '../../src/sim/tuning.ts'
import { play } from '../net/links.ts'
import { course, degrees, pitchDegrees, press, put, start } from '../sim/yard.ts'
import type { Cause } from '../../src/sim/types.ts'
import { Page } from './page.ts'

let ready = false
/** The font size of the screen in half screen heights that the page double leaves the numbers with. */
const em = 16.7 / 540

/** Looks north from the middle of a plain. The rivals stand 10 m away, and a wall comes and goes. */
function display({ teams = [-1, -1, -1], settings = { damageNumbers: true, motion: true } as Record<string, boolean> } = {}) {
  const root = new Page(), slots = teams.map((team, i) => ({ id: 'p' + i, name: 'P' + i, team, bot: i > 0 }))
  const hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888', '#c33', '#33c'], teamNames: teams[0]! < 0 ? [] : ['Ember', 'Tide'], preferences: readPreferences(settings), sound: true })
  const runners = teams.map((team, slot) => Object.assign(createRunner(slot, team), { alive: true, x: slot === 2 ? 4 : 0, y: 0, z: slot ? -10 : 0, eye: 1.62 }))
  const view = { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, fov: 100 * Math.PI / 180, zoom: 1 }, box = root.all('damage')[0]!
  const world = { time: 10, wall: false, scores: false, phase: 'live' as Frame['phase'], seen: runners, space: undefined as Pick<Frame['space'], 'sees' | 'water'> | undefined }
  const frame = () => ({ practice: false, self: runners[0], authorityAlive: true, runners: world.seen, dt: 1 / 60, time: world.time, tick: world.time * 120, liveFrom: 0, overAt: 0, outcome: null, phase: world.phase, projectiles: [], items: [], space: world.space ?? { sees: () => !world.wall, water: () => -100 }, state: {}, targets: [], points: [0], teamPoints: [], tally: [], events: [], cues: [], net: { rttMs: 60, pending: 0, loss: 0 } }) as unknown as Frame
  const draw = (after = 0) => { world.time += after; hud.signs(undefined, view as never, frame(), world.scores) }
  const hit = (amount: number, more: { tick?: number; spare?: number; slot?: number; attacker?: number; cause?: Cause; shield?: boolean; broke?: boolean; head?: boolean } = {}) => hud.event({ type: 'hit', tick: Math.round(world.time * 120), slot: 1, attacker: 0, cause: 'riveter', amount, shield: false, broke: false, head: false, x: 0, y: 1.2, z: -10, ...more }, frame())
  const kill = (slot = 1, more: { tick?: number; attacker?: number } = {}) => hud.event({ type: 'death', tick: Math.round(world.time * 120), slot, attacker: 0, cause: 'riveter', vx: 0, vy: 0, vz: 0, feat: null, run: 1, ...more }, frame())
  /** The numbers that somebody can read now, each with its kind and its place in pixels from the middle. */
  const light = () => Math.max(0, ...box.children.map(node => Number(node.style.opacity)))
  const shown = () => box.children.filter(node => Number(node.style.opacity) > 0.05).map(node => {
    const line = node.children[0]!, [, x, y] = /translate\((.+)px,(.+)px\)/.exec(node.style.transform)!
    return { says: `${line.className} ${line.textContent.trim()}`, x: Number(x), y: Number(y) }
  })
  for (let i = 0; i < 80; i++) draw(1 / 60)
  return { hud, world, runners, view, frame, draw, hit, kill, light, shown, says: () => shown().map(mark => mark.says) }
}

test('Fast hits add up to one number, and its sign says what the last one was', () => {
  const { draw, hit, kill, says } = display()
  assert.deepEqual(says(), [])
  hit(16, { shield: true }); draw()
  assert.deepEqual(says(), ['shield 16'])
  for (let i = 0; i < 5; i++) { hit(16, { shield: true }); draw(0.133) }
  assert.deepEqual(says(), ['shield 96'])
  hit(16, { broke: true }); draw(0.133)
  assert.deepEqual(says(), ['broke 112'])
  hit(16); draw(0.5)
  assert.deepEqual(says(), ['body 128'])
  hit(24, { head: true }); draw(0.133)
  assert.deepEqual(says(), ['head 152'])
  hit(48); kill(); draw(0.133)
  assert.deepEqual(says(), ['kill 200'])
})

test('A broken shield and a head hit stay readable for a moment under fast fire, and then the sign is that of the last hit', () => {
  for (const [first, more] of [['broke', { broke: true }], ['head', { head: true }]] as const) {
    const { draw, hit, says } = display()
    hit(20, more); draw()
    hit(16); draw(0.1)
    assert.deepEqual(says(), [first + ' 36'])
    draw(0.5)
    assert.deepEqual(says(), ['body 36'])
  }
})

test('A number goes soon after the last hit, and the next hit begins anew', () => {
  const { draw, hit, says } = display()
  hit(45); draw(); draw(stay - 0.05)
  assert.deepEqual(says(), ['body 45'])
  hit(45); draw(0.01)
  assert.deepEqual(says(), ['body 90'])
  draw(stay + 0.25)
  assert.deepEqual(says(), [])
  hit(45); draw()
  assert.deepEqual(says(), ['body 45'])
})

test('A new life of somebody has a number of its own', () => {
  const { draw, hit, kill, says } = display()
  hit(100); kill(); draw(0.3)
  hit(16, { shield: true }); draw()
  assert.deepEqual(says(), ['shield 16'])
  // Somebody else took them down, and they are back at once.
  const back = display()
  back.hit(16); back.draw(0.1); back.kill(1, { attacker: 2 }); back.draw(0.1)
  assert.deepEqual(back.says(), ['body 16'])
  back.hit(20); back.draw()
  assert.deepEqual(back.says(), ['body 20'])
})

test('Parts of a tick count, and even the smallest hit says 1', () => {
  const { draw, hit, says } = display()
  hit(0.3); draw()
  assert.deepEqual(says(), ['body 1'])
  for (let i = 0; i < 4; i++) { hit(6.5); draw(0.05) }
  assert.deepEqual(says(), ['body 26'])
})

test('Nobody behind a wall, nobody whom the host keeps to itself, no friend and no wound of my own has a number', () => {
  const hidden = display()
  hidden.world.wall = true; hidden.hit(50); hidden.draw()
  hidden.world.wall = false; hidden.draw(0.1)
  assert.deepEqual(hidden.says(), [], 'and it does not come later either')
  const away = display()
  away.world.seen = [away.runners[0]!]; away.hit(50); away.draw()
  away.world.seen = away.runners; away.draw(0.1)
  assert.deepEqual(away.says(), [])
  const crew = display({ teams: [0, 0, 1] })
  crew.hit(50, { slot: 1 }); crew.hit(50, { slot: 0 }); crew.hit(50, { slot: 2, attacker: 1 }); crew.draw()
  assert.deepEqual(crew.says(), [])
  crew.hit(50, { slot: 2 }); crew.draw()
  assert.deepEqual(crew.says(), ['body 50'])
})

test('A shoulder at either edge of the passage counts, even when the centre is hidden', () => {
  const { space } = start()
  for (const [x, side] of [[17.55, 1], [19.45, -1]] as const) for (const low of [false, true]) {
    const { world, view, runners, hit, kill, draw, says } = display()
    world.space = space
    // The yard's two walls run from z = -34 to -40. Stand 5 cm behind either edge.
    Object.assign(view, { x, z: -30 })
    const rival = Object.assign(runners[1]!, { x, z: -42, low, eye: low ? 0.82 : 1.62 })
    const shoulder = x + side * 0.26, y = low ? 0.5 : 1.2
    assert.ok(!space.sees(x, view.y, view.z, x, y, rival.z))
    assert.ok(space.sees(x, view.y, view.z, shoulder, y, rival.z))
    assert.ok(meetRunner(x, view.y, view.z, shoulder - x, y - view.y, rival.z - view.z, rival, 0, { t: 2, head: false }))
    hit(12); draw()
    assert.deepEqual(says(), ['body 12'])
    hit(6); kill(); draw(0.1)
    world.seen = [runners[0]!]
    draw(0.02); draw(0.5)
    assert.deepEqual(says(), ['kill 18'])
    view.x -= side
    draw(0.01); draw(0.4)
    assert.deepEqual(says(), [])
  }
})

test('Heliostat shows a Riveter shot over the lip of the high walk for both seats', () => {
  const map = simFor(heliostat, 'deathmatch')
  for (const shooter of [0, 1]) for (const [z, health, expected, low] of [[22.5, 100, 'head 24'], [22.9, 100, 'head 24'], [22.9, 10, 'kill 10'], [23.5, 100, ''], [20.64, 100, 'head 24', true]] as const) {
    const root = new Page(), victim = 1 - shooter
    const slots = [0, 1].map(i => ({ id: 'p' + i, name: 'P' + i, team: -1, bot: false }))
    const hud = createHud(root as never, { slots: slots as never, self: shooter, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({ damageNumbers: true }), sound: true })
    // Somebody low who leans towards the lip shows only the top of the helmet, well in front of the eye.
    const head = helmetAt({ ...createRunner(0, -1), x: 11.5, y: 4.504, z, eye: low ? body.eyeLow : body.eye }, { x: 0, y: 0, z: 0 })
    const angle = low ? Math.atan2(head.y + 0.12 - 1.624, head.z - 7) : Math.atan2(4.5 + 1.74 - 1.62, z - 7)
    let fire = false, number = '', dealt = 0
    play({ map, paths: [{ rtt: 0 }, { rtt: 80 }], steps: countdown + TICK,
      input: slot => ({ take: () => ({ yaw: degrees(slot === shooter || !low ? 180 : 0), pitch: slot === shooter || !low ? pitchDegrees(angle * 180 / Math.PI) : 0, forward: 0, right: 0, buttons: slot === shooter ? fire ? Button.fire : 0 : low ? Button.slide : 0, tool: -1 }) }) as never,
      afterTick(w) {
        if (w.tick === countdown - 1) {
          put(w, shooter, 11.5, 0.001, 7)
          put(w, victim, 11.5, 4.501, z, { health, shield: 0, shieldWait: TICK, ...low && { low: true, eye: body.eyeLow } })
        }
        fire = w.tick >= countdown + 20 && w.tick < countdown + 24
        dealt = w.tally[shooter].damage
      },
      picture(slot, f) {
        if (slot !== shooter) return
        for (const e of f.events) hud.event(e, f)
        const { x, y, z, eye } = f.self
        hud.signs(undefined, { x, y: y + eye, z, yaw: Math.PI, pitch: angle, fov: 1.7, zoom: 1 } as never, f, false)
        for (const tag of root.all('damage')[0]!.children) if (Number(tag.style.opacity) > 0.05) number = tag.children[0]!.className + ' ' + tag.children[0]!.textContent.trim()
      } })
    assert.equal(Math.round(dealt), expected ? Math.min(24, health) : 0, `host damage at z=${z}, seat ${shooter}`)
    assert.equal(number, expected, `display at z=${z}, seat ${shooter}`)
  }
})

test('A solid wall or the water surface still hides the entire silhouette', () => {
  const { space } = start()
  const { world, view, runners, hit, draw, says } = display()
  world.space = space
  Object.assign(view, { x: 17.3, z: -30 })
  Object.assign(runners[1]!, { x: 17.3, z: -42 })
  hit(12); draw()
  assert.deepEqual(says(), [])
  world.space = { sees: () => true, water: (_x, _y, z) => z < -40 ? 3 : -100 }
  hit(12); draw(0.1)
  assert.deepEqual(says(), [])
})

test('Whoever dives has no number as soon as the water is over them, although the eye comes down later', () => {
  const sim = start(), r = put(sim, 0, 35, 1.7, -21), says: string[][] = []
  for (let i = 0; i < 62; i++) {
    sim.step([press({ forward: 1, buttons: i < 60 ? 0 : Button.slide })])
    if (i !== 59 && i !== 61) continue
    const { world, view, runners, hit, draw, says: now } = display()
    world.space = { sees: () => true, water: (x, y, z) => sim.space.water(x, y, z) }
    Object.assign(view, { x: 35, y: 4, z: -10 })
    Object.assign(runners[1]!, r, { slot: 1 })
    hit(12); draw()
    says.push(now())
  }
  assert.ok(r.low && r.water >= 2 && r.eye > 1.3, 'dives, and the eye is still high')
  assert.deepEqual(says, [['body 12'], []])
})

test('Somebody low in a flood has a number as long as the top of the head is over the water', () => {
  for (const [over, expected] of [[0.02, ['head 24']], [-0.01, []]] as const) {
    const { world, view, runners, hit, draw, says } = display()
    Object.assign(runners[1]!, { low: true, eye: body.eyeLow })
    Object.assign(view, { y: 3 })
    world.space = { sees: () => true, water: (_x, _y, z) => z < -5 ? 1.07 - over : -100 }
    hit(24, { head: true }); draw()
    assert.deepEqual(says(), expected, `${over} m over the water`)
  }
})

test('It goes along with its rival, and where they went out of sight it still counts but tells no place', () => {
  const { draw, hit, runners, shown, world } = display()
  hit(16); draw()
  const [first] = shown()
  runners[1]!.x = 2; draw(0.05)
  const [moved] = shown()
  assert.ok(moved!.x > first!.x + 50, `${first!.x} to ${moved!.x}`)
  world.wall = true; runners[1]!.x = 6; hit(16); draw(0.05)
  assert.deepEqual(shown(), [{ ...moved, says: 'body 32' }])
  for (let i = 0; i < 25; i++) draw(1 / 60)
  assert.deepEqual(shown(), [], 'and it does not stay on the wall')
})

test('The total of a kill is what the host has, for a host and for a guest on a bad line', () => {
  for (const [shooter, loss] of [[0, 0], [1, 0], [1, 0.07], [1, 0.2]] as const) {
    const root = new Page(), victim = 1 - shooter, names = [0, 1].map(i => ({ id: 'p' + i, name: 'P' + i, team: -1, bot: false })), says: string[] = []
    const hud = createHud(root as never, { slots: names as never, self: shooter, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({ damageNumbers: true, motion: true }), sound: true })
    let host = 0, blows = 0
    play({ map: course, paths: [{ rtt: 0 }, shooter ? { rtt: 120, jitter: 8, loss } : { rtt: 0 }], steps: countdown + 3.5 * TICK,
      input: slot => ({ take: () => ({ yaw: 0, pitch: 0, forward: 0, right: 0, buttons: 0, tool: -1, ...slot === shooter && ready && { buttons: Button.fire } }) }) as never,
      afterTick(w) {
        ready = w.tick >= countdown
        if (w.tick === countdown - 1) { put(w, shooter, 0, 0, 0); put(w, victim, 0, 0, -6) }
        if (!host && w.tally[shooter].kills) host = w.tally[shooter].damage
      },
      picture(slot, f) {
        if (slot !== shooter) return
        for (const e of f.events) { if (e.type === 'hit' && e.attacker === shooter) blows += e.amount; hud.event(e, f) }
        const { x, y, z, eye } = f.self
        hud.signs(undefined, { x, y: y + eye, z, yaw: 0, pitch: 0, fov: 1.7, zoom: 1 } as never, f, false)
        for (const node of root.all('damage')[0]!.children) if (Number(node.style.opacity) > 0.05) says.push(`${node.children[0]!.className} ${node.children[0]!.textContent.trim()}`)
      } })
    assert.equal(says.at(-1), `kill ${Math.round(host)}`, `seat ${shooter}, loss ${loss}`)
    assert.ok(blows > host, 'the blow itself stays as hard as it was')
  }
})

test('A hit that comes late adds to the total, and a kill keeps its sign', () => {
  const { draw, hit, kill, says } = display()
  hit(176, { shield: true, tick: 1190 }); draw(0.02)
  hit(16, { tick: 1209, spare: 8 }); kill(1, { tick: 1209 }); draw(0.02)
  assert.deepEqual(says(), ['kill 184'])
  hit(16, { tick: 1193 }); draw(0.05)
  assert.deepEqual(says(), ['kill 200'])
  // So late that the number is gone. It belongs to the life before and begins nothing.
  draw(stay + 0.3); hit(16, { tick: 1200 }); draw()
  assert.deepEqual(says(), [])
  hit(20, { tick: 1400 }); draw()
  assert.deepEqual(says(), ['body 20'])
  const order = display()
  order.hit(16, { tick: 1209 }); order.draw(0.02); order.hit(16, { tick: 1200, shield: true }); order.draw(0.02)
  assert.deepEqual(order.says(), ['body 32'], 'the sign is that of the last blow and not of the last packet')
})

test('However long a fight lasts, its total stays whole', () => {
  const { draw, hit, says } = display()
  for (let i = 0; i < 500; i++) { hit(1); draw(0.05) }
  assert.deepEqual(says(), ['body 500'])
  draw(stay + 0.3)
  // Far apart, each on its own, and then one more burst.
  for (let i = 0; i < 100; i++) { hit(7); draw(stay + 0.3) }
  for (let i = 0; i < 3; i++) { hit(5); draw(0.1) }
  assert.deepEqual(says(), ['body 15'])
})

test('What somebody never saw has no number, also not when they turn there or the rival comes into the picture', () => {
  const { draw, hit, runners, says, view, world } = display()
  view.yaw = Math.PI; hit(16); draw(0.05)
  runners[1]!.x = 3; hit(16); draw(0.05)
  world.wall = true; draw(0.05)
  view.yaw = 0; world.wall = false; draw(0.05)
  assert.deepEqual(says(), [])
  // One in sight, then behind the back. It waits at the place where it was seen.
  const turned = display()
  turned.hit(16); turned.draw()
  const [first] = turned.shown()
  turned.view.yaw = Math.PI; turned.runners[1]!.x = 5; turned.hit(20); turned.draw(0.05)
  turned.view.yaw = 0; turned.runners[1]!.x = 50; turned.draw(0.05)
  assert.deepEqual(turned.shown(), [{ ...first, says: 'body 36' }])
})

test('A last blow out of sight counts where its rival was seen last, and has no number when that is long ago', () => {
  const { draw, hit, kill, runners, shown, says, world } = display()
  hit(16); draw()
  const [seen] = shown()
  world.wall = true; runners[1]!.x = 6; draw(0.05)
  hit(20, { spare: 6, cause: 'charge' }); kill(); draw(0.02)
  world.wall = false; draw(0.1)
  assert.deepEqual(shown(), [{ ...seen, says: 'kill 30' }])
  const gone = display()
  gone.hit(16); gone.draw(); gone.world.wall = true
  for (let i = 0; i < 25; i++) gone.draw(1 / 60)
  gone.hit(14); gone.kill(); gone.draw(0.02); gone.world.wall = false; gone.draw(0.02)
  assert.deepEqual(gone.says(), [])
  // Somebody who comes back into sight has all of it, because it is one burst.
  const back = display()
  back.hit(16); back.draw(); back.world.wall = true; back.hit(20); back.draw(0.3)
  back.world.wall = false; back.hit(16); back.draw()
  assert.deepEqual(back.says(), ['body 52'])
  assert.deepEqual(says(), ['kill 30'])
})

test('A number that fades still takes the last blow, and out of sight that does not keep it there', () => {
  const late = display()
  late.hit(160, { broke: true }); late.draw(); late.world.wall = true; late.draw(0.01); late.draw(0.16)
  const [fading] = late.shown()
  // Already on its way out when the charge behind the wall tells that it did the rest.
  late.draw(0.05); late.hit(70, { spare: 30, cause: 'charge' }); late.kill(); late.draw(0.01)
  assert.deepEqual(late.shown(), [{ ...fading, says: 'kill 200' }])
  assert.ok(late.light() < 0.7, 'and it does not light up again')
  late.world.wall = false; late.draw(0.15)
  assert.deepEqual(late.says(), [], 'gone when it would have been')
  // In sight the kill is worth a look, so the number comes back in full.
  const near = display()
  near.hit(160); near.draw(); near.draw(stay + 0.1); near.hit(40, { tick: 1300 }); near.kill(1, { tick: 1300 }); near.draw(0.01); near.draw(0.5)
  assert.deepEqual(near.says(), ['kill 200'])
  // They went behind something, and the place where they were stays in sight.
  const soon = display()
  soon.hit(160); soon.draw(); soon.world.seen = [soon.runners[0]!]; soon.draw(0.01); soon.hit(40); soon.kill(); soon.draw(0.1)
  assert.deepEqual(soon.says(), ['kill 200'])
  soon.draw(0.1); soon.draw(0.2)
  assert.deepEqual(soon.says(), [])
})

test('Somebody whom the host no longer shows is out of sight, although the place where they were is not', () => {
  const { draw, hit, runners, shown, says, world } = display()
  hit(16); draw()
  const [first] = shown()
  world.seen = [runners[0]!]; draw(0.05); draw(0.05)
  assert.deepEqual(shown(), [first])
  runners[1]!.x = 6
  for (let i = 0; i < 20; i++) draw(1 / 60)
  world.seen = runners; draw(1 / 60)
  assert.deepEqual(says(), [], 'and it does not come along with them later')
  hit(16); draw()
  assert.ok(shown()[0]!.x > first!.x + 100)
  // Back while it fades: the old one goes where it stands, and only a new hit has a number beside them.
  world.seen = [runners[0]!]; draw(0.01); draw(0.2)
  const [old] = shown()
  world.seen = runners; runners[1]!.x = 0; draw(0.02)
  assert.deepEqual(shown(), [old])
  hit(16); draw(0.01)
  assert.deepEqual(shown(), [{ ...first, says: 'body 48' }])
})

test('A kill out of sight gives a number that goes no more time, and one in sight does', () => {
  for (const sight of [false, true]) {
    const { draw, hit, kill, light, says, world } = display()
    hit(160); draw(); draw(stay + 0.1)
    const before = light()
    assert.ok(before > 0.3 && before < 0.7)
    world.wall = !sight; hit(40, { spare: 10, tick: 1300 }); kill(1, { tick: 1300 }); draw(0.01)
    assert.deepEqual(says(), ['kill 190'])
    assert.ok(sight ? light() > 0.95 : light() <= before, `${light()} after ${before}`)
    draw(0.12)
    assert.deepEqual(says(), sight ? ['kill 190'] : [])
  }
})

test('The eyes go on while the scores cover everything', () => {
  const { draw, hit, runners, says, shown, world } = display()
  hit(16); draw(); world.scores = true; draw(0.01)
  // Out of sight behind the scores, for longer than a number waits.
  world.wall = true; for (let i = 0; i < 30; i++) draw(1 / 60)
  world.wall = false; world.scores = false; draw(0.01)
  assert.deepEqual(says(), [], 'an old one does not come back')
  // In sight all the time: then it is where its rival is now.
  const near = display()
  near.hit(16); near.draw(); near.world.scores = true
  for (let i = 0; i < 20; i++) { near.runners[1]!.x += 0.1; near.draw(1 / 60) }
  near.world.scores = false; near.runners[1]!.x = 0; near.draw(0.01)
  const still = display(); still.hit(16); still.draw()
  assert.deepEqual(near.shown(), still.shown())
  hit(16); runners[1]!.x = 2; draw(0.01)
  assert.equal(shown().length, 1)
})

test('A kill in the first picture back in sight has its number where they fell', () => {
  const end = (...last: ('hit' | 'kill')[]) => {
    const { draw, hit, kill, runners, shown, world } = display()
    hit(50); draw(); world.wall = true; draw(0.02); draw(0.05)
    world.wall = false; runners[1]!.x = 5
    hit(20); if (last.includes('kill')) kill(); draw(0.05)
    return shown()[0]!
  }
  const hurt = end('hit'), dead = end('hit', 'kill')
  assert.deepEqual([dead.x, dead.y], [hurt.x, hurt.y])
  assert.equal(dead.says, 'kill 70')
})

test('The sign is that of the last blow of the host, also when that came first and out of sight', () => {
  const { draw, hit, says, world } = display()
  world.wall = true; hit(16, { tick: 1216, broke: true }); hit(4, { tick: 1216 }); draw(0.05)
  assert.deepEqual(says(), [])
  world.wall = false; hit(16, { tick: 1200, shield: true }); draw(0.05)
  assert.deepEqual(says(), ['broke 36'])
  draw(0.3); hit(10, { tick: 1204, shield: true }); draw(0.3)
  assert.deepEqual(says(), ['broke 46'], 'and one that comes later still only adds')
})

/** What the numbers promise, written down a second time from the whole past and not from picture to picture. `must`: it has to stand there in full. `never`: nothing may be there. */
test('Whatever comes, and whenever: the total, the sign, the place and the time of a number are right', () => {
  const random = createRandom(7), chance = (p: number) => random() < p
  const count = { kills: 0, hidden: 0, must: 0, never: 0, dead: 0, back: 0, fading: 0 }
  for (let round = 0; round < 600; round++) {
    const { draw, hit, kill, light, runners, shown, world } = display(), rival = runners[1]!, dt = 1 / [20, 30, 60, 144][round % 4]!
    const start = world.time, blows: { at: number; tick: number; amount: number; kind: 'body' | 'shield' | 'broke' | 'head'; came: number }[] = []
    let way = 3, out = 0, tab = 0, fall = Infinity, told = Infinity
    // The last time it got its full time, since when they are out of sight, when it goes for that, and where they were seen last.
    let lit = -Infinity, dark = Infinity, goes = Infinity, place = 0, was: number | undefined, dead = false, fellInSight = false, unsure = false
    rival.x = 4
    const end = start + 0.3 + random() * 3
    for (let next = start; world.time < end + 2.5; world.time += dt) {
      const time = world.time, name = `round ${round} at ${time.toFixed(3)}`
      // Hits of the host, each on its own way to the eyes. The last one may be a charge or a shot, and the word of the fall comes before or after it.
      while (next < end && next <= time) {
        blows.push({ at: next + random() * 0.15, tick: Math.round(next * TICK), amount: 5 + Math.floor(random() * 20), kind: (['body', 'shield', 'broke', 'head'] as const)[Math.floor(random() * 4)]!, came: Infinity })
        next += chance(0.1) ? 0.5 + random() : 0.13
      }
      if (fall === Infinity && time >= end) {
        fall = Math.round(end * TICK) + 1; told = time + 0.1 + random() * 0.15
        blows.push({ at: told + (chance(0.5) ? 0 : (random() - 0.5) * 0.2), tick: fall, amount: 30, kind: 'body', came: Infinity })
      }
      if (chance(0.02)) way = -way
      if (!dead) rival.x = Math.min(8, Math.max(3, rival.x + way * 2 * dt))
      if (out <= 0 && chance(0.8 * dt)) out = random() * 0.8; else out -= dt
      if (tab <= 0 && chance(0.2 * dt)) tab = random() * 0.8; else tab -= dt
      const mode = out > 0 ? round % 2 ? 'wall' : 'gone' : 'sight'
      world.scores = tab > 0; world.wall = mode === 'wall'; world.seen = mode === 'gone' ? [runners[0]!, runners[2]!] : runners
      // The eyes of this picture come first.
      if (time >= dark + 0.15 - 1e-9) goes = Math.min(goes, dark + 0.15)
      const sees = () => dead ? fellInSight && mode !== 'wall' : mode === 'sight'
      if (sees()) { if (dark < Infinity && goes === Infinity) count.back++; dark = Infinity; if (!dead && goes === Infinity) place = rival.x }
      else if (dark === Infinity) dark = time
      const stands = () => time < Math.min(lit + stay, goes) + 0.2
      for (const b of blows.filter(b => b.at <= time && b.came === Infinity)) {
        const newest = blows.every(o => o.came === Infinity || o.tick <= b.tick), there = stands()
        b.came = time
        hit(b.amount, { tick: b.tick, [b.kind]: true })
        // At the very end of its time either answer is fine, until the next one.
        if (Math.abs(time - Math.min(lit + stay, goes) - 0.2) < 0.01) unsure = true
        // After the kill a late one only adds.
        if (!dead && sees() && (newest || !there)) { lit = time; place = rival.x; goes = dark = Infinity; unsure = false }
      }
      if (!dead && time >= told) {
        fellInSight = sees(); kill(1, { tick: fall }); dead = true; rival.alive = false; count.kills++
        if (fellInSight && stands() && goes === Infinity) { lit = time; place = rival.x }
        else if (fellInSight && stands()) unsure = true
      }
      draw()
      const all = shown(), before = was, x = was = world.scores ? undefined : all[0]?.x
      if (world.scores) { assert.equal(all.length, 0, name); continue }
      const until = Math.min(lit + stay, goes), must = time < until - 0.01, never = time > until + 0.2 + 1e-6
      if (!unsure && must) { count.must++; assert.equal(all.length, 1, `${name}: nothing there`); assert.ok(light() > 0.95, `${name}: only ${light()}`) }
      if (!unsure && never) { count.never++; assert.equal(all.length, 0, `${name}: still there`) }
      if (x === undefined) continue
      assert.equal(all.length, 1, name)
      const came = blows.filter(b => b.came <= time).sort((a, b) => a.tick - b.tick), [sign, total] = all[0]!.says.split(' ')
      const last = came.findLastIndex((b, i) => !i || b.tick - came[i - 1]!.tick > stay * TICK)
      assert.equal(total, String(came.slice(last).reduce((sum, b) => sum + b.amount, 0)), name)
      // The sign is that of the last blow. Only a head or a broken shield may hold it back for a moment.
      if (dead) { count.dead++; assert.equal(sign, 'kill', name) }
      else if (sign !== came.at(-1)!.kind) assert.ok(came.some(b => b.kind === sign && (sign === 'head' || sign === 'broke') && time - b.came < 0.45), `${name}: ${sign} instead of ${came.at(-1)!.kind}`)
      if (mode !== 'sight') count.hidden++
      // Beside the body where that was last in sight. On its way out it stands still.
      const metre = 540 / (Math.tan(50 * Math.PI / 180) * 9 / 16), gap = x - place / 10 * metre - 0.42 / Math.hypot(10, place) * metre
      if (must && !unsure) assert.ok(gap > 8 && gap < 16, `${name}: ${gap} beside ${place}, ${mode}`)
      else if (before !== undefined && time >= goes) { count.fading++; assert.equal(x, before, name) }
    }
  }
  assert.ok(count.kills === 600 && count.back > 100 && Math.min(count.hidden, count.must, count.never, count.dead, count.fading) > 3000, JSON.stringify(count))
})

test('The steps of the host say which hits belong together, whenever they arrive', () => {
  const { draw, hit, says } = display(), apart = stay * TICK
  hit(20, { tick: 1000, head: true }); draw(0.5)
  hit(20, { tick: 1001 + apart }); draw()
  assert.deepEqual(says(), ['body 20'], 'too far apart, though the first came late')
  const near = display()
  near.hit(20, { tick: 1000 }); near.draw(); near.draw(stay + 0.3)
  assert.deepEqual(near.says(), [])
  near.hit(20, { tick: 1000 + apart }); near.draw()
  assert.deepEqual(near.says(), ['body 40'], 'near enough, though the second came late')
  // One that was lost on the way joins two that stood apart, or belongs to neither.
  near.hit(5, { tick: 1000 + 2 * apart + 20 }); near.draw()
  assert.deepEqual(near.says(), ['body 5'])
  near.hit(7, { tick: 1000 + apart + 30 }); near.draw()
  assert.deepEqual(near.says(), ['body 52'])
  near.hit(9, { tick: 700 }); near.draw()
  assert.deepEqual(near.says(), ['body 52'])
})

test('A new round shows nothing from the one before, also not what comes late', () => {
  const { draw, hit, hud, kill, says, world } = display()
  hit(20, { tick: 1210, shield: true }); draw()
  hud.event({ type: 'spawn', tick: 1216, slot: 0, yaw: 0 }, { ...world, self: {}, overAt: 0 } as never); draw(0.05)
  hit(20, { tick: 1213, shield: true }); hit(20, { tick: 1216 }); kill(1, { tick: 1214 }); draw(0.05)
  assert.deepEqual(says(), [])
  hit(16, { tick: 1230 }); draw()
  assert.deepEqual(says(), ['body 16'])
})

test('A guest on a bad line sees no number between two rounds', () => {
  let late = 0
  // A hit every 16 steps from step 28, and the new round right behind one of them.
  for (const loss of [0.2, 0.3, 0.4]) for (let wait = 30; wait < 120; wait += 16) {
    const root = new Page(), names = [0, 1].map(i => ({ id: 'p' + i, name: 'P' + i, team: -1, bot: false }))
    const hud = createHud(root as never, { slots: names as never, self: 1, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({ damageNumbers: true, motion: true }), sound: true })
    let round = 0, born = false
    play({ map: course, paths: [{ rtt: 0 }, { rtt: 120, jitter: 8, loss }], steps: countdown + 1.5 * TICK,
      input: slot => ({ take: () => ({ yaw: 0, pitch: 0, forward: 0, right: 0, buttons: 0, tool: -1, ...slot === 1 && ready && { buttons: Button.fire } }) }) as never,
      afterTick(w) {
        ready = w.tick >= countdown && !round
        if (w.tick === countdown - 1) { put(w, 1, 0, 0, 0); put(w, 0, 0, 0, -6) }
        // They see each other at once, so nothing but the rule keeps the numbers away.
        if (w.tick === countdown + wait) { round = w.tick; w.restart(countdown); put(w, 1, 0, 0, 0); put(w, 0, 0, 0, -6) }
      },
      picture(slot, f) {
        if (slot !== 1) return
        for (const e of f.events) {
          if (round && e.type === 'spawn' && e.slot === 1 && e.tick >= round) born = true
          if (born && e.type === 'hit' && e.attacker === 1) late++
          hud.event(e, f)
        }
        const { x, y, z, eye } = f.self
        hud.signs(undefined, { x, y: y + eye, z, yaw: 0, pitch: 0, fov: 1.7, zoom: 1 } as never, f, false)
        if (born) for (const node of root.all('damage')[0]!.children) assert.ok(Number(node.style.opacity) <= 0.05, `${node.children[0]!.textContent} in the new round, ${wait} steps after the start`)
      } })
    assert.ok(born)
  }
  assert.ok(late > 0, 'some hits did come after the new round began')
})

test('It never covers the middle, and goes around it without a jump, whatever its rival does there', () => {
  const size = [0.4, 1, 2, 4], px = 1 / 540
  for (const way of [1, -1]) for (const wide of size.map(n => n * em * 2)) for (let y = -0.4; y <= 0.4; y += 0.02) for (let left = -0.6, was = NaN; left <= 0.4; left += px) {
    const at = beside(left, left + wide, y, em, way)
    const dx = Math.max(0, left, -left - wide), dy = Math.max(0, Math.abs(at) - 0.66 * em)
    assert.ok(Math.hypot(dx, dy) >= 2.7 * em - 1e-9, `${left} ${wide} ${y} ${way}`)
    assert.ok(Number.isNaN(was) || Math.abs(at - was) <= px * 1.01, `${Math.abs(at - was) * 540} pixels at ${left}`)
    was = at
  }
  // The same through the whole display: somebody runs past the crosshair, and so does the crosshair past somebody.
  for (const move of ['x', 'yaw', 'pitch'] as const) for (const motion of [true, false]) {
    const { draw, hit, runners, shown, view } = display({ settings: { damageNumbers: true, motion } })
    let was: { x: number; y: number } | undefined, far = 0
    for (let i = -300; i <= 300; i++) {
      if (move === 'x') runners[1]!.x = i * 0.01; else view[move] = i * 0.001
      if (i % 60 === 0) hit(0.01)
      draw(0.005)
      const [now] = shown()
      if (was && now) far = Math.max(far, Math.hypot(now.x - was.x, now.y - was.y))
      was = now
    }
    assert.ok(was && far < 5, `${move}: ${far} pixels in one picture`)
  }
})

test('The number of a kill stays at the place, also when there is no body any more', () => {
  const { draw, hit, kill, runners, shown, world } = display()
  hit(100); kill(); draw()
  const before = shown()
  runners[1]!.alive = false; runners[1]!.x = 9; draw(0.4)
  world.seen = [runners[0]!]; draw(0.3)
  assert.deepEqual(shown(), before)
})

test('Two who stand together have their numbers apart, and one at the right edge has it on the left', () => {
  const { draw, hit, runners, shown } = display()
  runners[2]!.x = 0.3
  hit(20); hit(20, { slot: 2 }); draw()
  const [a, b] = shown()
  assert.ok(Math.abs(a!.y - b!.y) >= 20, `${a!.y} and ${b!.y}`)
  const edge = display()
  edge.runners[1]!.x = 11.3
  edge.hit(20); edge.draw()
  const [far] = edge.shown(), middle = 1.13 * 540 / (Math.tan(50 * Math.PI / 180) * 9 / 16)
  assert.ok(far!.x < middle, `${far!.x} against ${middle}`)
  // At the other edge it would hang out of the picture, so it goes to the other side there and not before.
  const turns: number[] = []
  let side = -1
  for (let x = 11.3; x >= -11.3; x -= 0.05) {
    edge.runners[1]!.x = x; edge.hit(0.01); edge.draw(0.005)
    const [now] = edge.shown(), at = x / 10 * 540 / (Math.tan(50 * Math.PI / 180) * 9 / 16)
    if (!now) continue
    if (Math.sign(now.x - at) !== side) { side = -side; turns.push(at) }
    assert.ok(Math.abs(now.x + side * 40) < 960, `${now.x} with ${x}`)
  }
  assert.ok(turns.length === 1 && turns[0]! < -800, turns.join(' '))
})

test('However many stand together, each total can be read', () => {
  const { draw, hit, runners, shown } = display({ teams: Array(8).fill(-1) })
  for (const gap of [0, 0.05, 0.2, 0.4, 0.8]) for (const order of [1, -1]) {
    for (let i = 1; i < 8; i++) { Object.assign(runners[i]!, { x: order * (i - 4) * gap, y: (i * 3 % 5) * 0.1, z: -10 - i * 0.1 }); hit(20 + i, { slot: i }) }
    draw(0.02)
    const all = shown()
    assert.equal(all.length, 7)
    for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(Math.abs(a.y - b.y) >= 20 || Math.abs(a.x - b.x) >= 40, `${gap}: ${a.says} at ${a.x}, ${a.y} and ${b.says} at ${b.x}, ${b.y}`)
  }
})

test('The scores and the setting take it away, and the last blow of a match keeps it', () => {
  const { draw, frame, hit, hud, says, world } = display()
  hit(20); draw(); world.scores = true; draw(0.02)
  assert.deepEqual(says(), [])
  world.scores = false; draw(0.02)
  assert.deepEqual(says(), ['body 20'])
  world.phase = 'over'; draw(0.02)
  assert.deepEqual(says(), ['body 20'])
  world.phase = 'live'
  hud.configure(readPreferences({ damageNumbers: false })); hit(20); draw()
  assert.deepEqual(says(), [])
  hud.configure(readPreferences({ damageNumbers: true })); draw(0.02)
  assert.deepEqual(says(), [], 'nothing old comes back')
  // The first look at every sign ends with the setting as well.
  const first = new Page(), early = createHud(first as never, { slots: [{ id: 'a', name: 'A', team: -1, bot: false }, { id: 'b', name: 'B', team: -1, bot: true }] as never, self: 0, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({ damageNumbers: true }), sound: true })
  for (let i = 0; i < 10; i++) early.signs(undefined, { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, fov: 1.7, zoom: 1 } as never, frame(), false)
  assert.equal(first.all('damage')[0]!.children.length, 1)
  early.configure(readPreferences({ damageNumbers: false }))
  assert.equal(first.all('damage')[0]!.children.length, 0)
  hit(20); draw()
  assert.deepEqual(says(), ['body 20'])
  const setting = JSON.parse(readFileSync('game.json', 'utf8')).localSettings.find((s: { id: string }) => s.id === 'damageNumbers')
  assert.deepEqual([setting.kind, setting.default], ['toggle', true])
})
