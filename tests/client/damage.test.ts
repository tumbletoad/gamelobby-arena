// The numbers beside whoever one hits: what they add up, what their sign says, and whom they never tell of. Played through the whole display.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { readPreferences } from '../../src/client/preferences.ts'
import { beside, stay } from '../../src/hud/damage.ts'
import { createHud } from '../../src/hud/index.ts'
import type { Frame } from '../../src/net/client.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { Button } from '../../src/sim/types.ts'
import { TICK, countdown } from '../../src/sim/tuning.ts'
import { play } from '../net/links.ts'
import { course, put } from '../sim/yard.ts'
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
  const world = { time: 10, wall: false, scores: false, phase: 'live' as Frame['phase'], seen: runners }
  const frame = () => ({ practice: false, self: runners[0], authorityAlive: true, runners: world.seen, dt: 1 / 60, time: world.time, tick: world.time * 120, liveFrom: 0, overAt: 0, outcome: null, phase: world.phase, projectiles: [], items: [], space: { sees: () => !world.wall, water: () => -100 }, state: {}, targets: [], points: [0], teamPoints: [], tally: [], events: [], cues: [], net: { rttMs: 60, pending: 0, loss: 0 } }) as unknown as Frame
  const draw = (after = 0) => { world.time += after; hud.signs(undefined, view as never, frame(), world.scores) }
  const hit = (amount: number, more: { tick?: number; spare?: number; slot?: number; attacker?: number; cause?: Cause; shield?: boolean; broke?: boolean; head?: boolean } = {}) => hud.event({ type: 'hit', tick: Math.round(world.time * 120), slot: 1, attacker: 0, cause: 'riveter', amount, shield: false, broke: false, head: false, x: 0, y: 1.2, z: -10, ...more }, frame())
  const kill = (slot = 1, more: { tick?: number; attacker?: number } = {}) => hud.event({ type: 'death', tick: Math.round(world.time * 120), slot, attacker: 0, cause: 'riveter', vx: 0, vy: 0, vz: 0, feat: null, run: 1, ...more }, frame())
  /** The numbers that somebody can read now, each with its kind and its place in pixels from the middle. */
  const shown = () => box.children.filter(node => Number(node.style.opacity) > 0.05).map(node => {
    const line = node.children[0]!, [, x, y] = /translate\((.+)px,(.+)px\)/.exec(node.style.transform)!
    return { says: `${line.className} ${line.textContent.trim()}`, x: Number(x), y: Number(y) }
  })
  for (let i = 0; i < 80; i++) draw(1 / 60)
  return { hud, world, runners, view, draw, hit, kill, shown, says: () => shown().map(mark => mark.says) }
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

test('It goes along with its rival, and waits where they went out of sight without a word about the hits there', () => {
  const { draw, hit, runners, shown, world } = display()
  hit(16); draw()
  const [first] = shown()
  runners[1]!.x = 2; draw(0.05)
  const [moved] = shown()
  assert.ok(moved!.x > first!.x + 50, `${first!.x} to ${moved!.x}`)
  world.wall = true; runners[1]!.x = 6; hit(16); draw(0.05)
  assert.deepEqual(shown(), [moved])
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
  assert.deepEqual(turned.shown(), [first])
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
  const { draw, hit, hud, says, world } = display()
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
  hit(20); draw()
  assert.deepEqual(says(), ['body 20'])
  const setting = JSON.parse(readFileSync('game.json', 'utf8')).localSettings.find((s: { id: string }) => s.id === 'damageNumbers')
  assert.deepEqual([setting.kind, setting.default], ['toggle', true])
})
