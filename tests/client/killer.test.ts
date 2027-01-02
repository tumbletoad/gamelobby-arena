// What the display tells of who did it: their sign and the arrow of a hit for somebody in view, and only the name for somebody out of sight.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createCamera } from '../../src/client/camera.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { createSteady } from '../../src/client/steady.ts'
import { createHud } from '../../src/hud/index.ts'
import { air, lift, project } from '../../src/hud/signs.ts'
import { style } from '../../src/hud/style.ts'
import type { Frame } from '../../src/net/client.ts'
import { createRunner, equip } from '../../src/sim/runner.ts'
import { Space } from '../../src/sim/space.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { yard } from '../sim/yard.ts'
import { Page } from './page.ts'

const preferences = readPreferences({ sensitivity: 1, zoomSensitivity: 1, fov: 100, volume: 50, motion: true })
const slots = ['Me', 'Rival', 'Friend'].map((name, i) => ({ id: name, name, team: i % 2, bot: i > 0 })), space = new Space(yard())
/** Beside the south end of the wall in the east. The friend sees behind it. */
const place = { x: 19.4, z: 26 }, hidden = [{ x: 24, z: 25 }, { x: 26, z: 20 }], open = { x: 17, z: 14 }

/** Two hits by the opponent, the second one takes the life. Then the player waits for the next round. Every picture is made as `picture` in game.ts makes it. */
function fall(at: { x: number; z: number }) {
  const root = new Page(), hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888', '#c33', '#888'], teamNames: ['Ember', 'Tide'], preferences, sound: true }), camera = createCamera(0), steady = createSteady()
  const [self, rival, friend] = slots.map((s, i) => { const r = createRunner(i, s.team); equip(r); return r })
  Object.assign(self, place); Object.assign(rival, at); Object.assign(friend, { x: 25, z: 24 })
  assert.ok(space.shows(friend, rival) || at === open)
  let clock = 0
  function picture(events: GameEvent[] = []) {
    clock += 1 / 60
    // A living one is told of whom they see, and one who waits long of whom any friend sees.
    const told = [self, friend].some(eyes => (eyes === self || !self.alive) && space.shows(eyes, rival))
    const frame = {
      practice: false, self, authorityAlive: self.alive, runners: told ? [self, rival, friend] : [self, friend], dt: 1 / 60, time: clock, tick: Math.round(clock * 120), liveFrom: 0, overAt: 0, outcome: null, phase: 'live', zoom: 1, projectiles: [], items: [], space, state: {}, targets: [],
      points: [0, 0, 0], teamPoints: [0, 0], tally: slots.map(() => ({ kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0, best: 0 })), events, cues: [], net: { rttMs: 90, pending: 0, loss: 0, silentMs: 0 },
    } as unknown as Frame
    const shown = steady(frame)
    for (const event of events) camera.event(event, true)
    const view = camera.update(frame, { yaw: 0, pitch: 0 }, preferences), seen = camera.seen(shown)
    for (const event of events) hud.event(event, seen)
    hud.watch(camera.watching, camera.watching >= 0 && camera.choices(frame).length > 1)
    hud.signs([{ x: 0, y: 2, z: -30, color: '#fff', text: 'Pump', full: false }], view, seen, false, () => null)
    hud.update(shown, 0, false, { fps: 60, backend: '', picture: true })
    const sign = root.all('sign').find(node => Number(node.style.opacity ?? 1) > 0.2 && node.textContent.includes('Rival')), spot = project({ x: rival.x, y: rival.eye + 0.18, z: rival.z }, view, 9, 9, { x: 0, y: 0, far: 0, out: false, side: 0 })
    // It stands on their head.
    spot.y += lift * 0.031 + air / (Math.tan(view.fov / 2) * 9 / 16 / view.zoom * spot.far)
    return { arrows: root.all('hurt')[0]!.children.map(node => Number(/rotate\((.*)rad/.exec(node.style.transform)![1])), sign: sign?.style.transform as string | undefined, there: `translate(${Math.round(spot.x * 540)}px,${Math.round(-spot.y * 540)}px)`, notice: root.all('death')[0]!.is('hidden') ? '' : root.all('death')[0]!.textContent }
  }
  // The host names the side of the body that was hit.
  const hit = { type: 'hit', tick: 1, slot: 0, attacker: 1, cause: 'charge', amount: 40, shield: false, broke: false, head: false, x: place.x + 0.3, y: 1, z: place.z } as GameEvent
  picture()
  const life = [picture([hit]), picture()]
  Object.assign(self, { alive: false, respawnLeft: 72000, health: 0 })
  const after = [picture([hit, { type: 'death', tick: 2, slot: 0, attacker: 1, cause: 'charge', vx: 0, vy: 0, vz: 0, feat: null, run: 1 }])]
  while (after.length < 120) after.push(picture())
  return { life, after }
}

test('of a killer out of sight the display tells the name, and no sign or arrow leads to them', () => {
  const [one, other] = hidden.map(fall)
  assert.deepEqual(one, { ...other, life: other.life.map((p, i) => ({ ...p, there: one.life[i].there })), after: other.after.map((p, i) => ({ ...p, there: one.after[i].there })) }, 'the same from everywhere')
  for (const { arrows } of one.life) assert.deepEqual(arrows.map(turn => +turn.toFixed(2)), [1.57], 'only the side that was hit')
  for (const { arrows, sign, notice } of one.after) { assert.deepEqual([arrows, sign], [[], undefined]); assert.match(notice, /Taken out by.*Rival/) }
})

test('to a killer in view an arrow leads, and after the death a sign stands over them', () => {
  const { life, after } = fall(open)
  for (const { arrows } of life) assert.ok(arrows.length === 1 && Math.abs(arrows[0]! - Math.atan2(open.x - place.x, place.z - open.z)) < 1e-6, String(arrows))
  for (const { arrows, sign, there, notice } of after) { assert.deepEqual([arrows, sign], [[], there]); assert.match(notice, /Taken out by.*Rival/) }
})

test('the pictures of this test are made in the order of the game', () => {
  const source = readFileSync(new URL('../../src/client/game.ts', import.meta.url), 'utf8'), calls = ['camera.event(event,', 'camera.update(frame,', 'camera.seen(shown)', 'hud.event(event, seen)', 'hud.watch(camera.watching,', 'cast.update(seen, view,', 'hud.signs(place.signs, view, seen,', 'hud.update(shown,']
  const at = calls.map(call => source.indexOf(call))
  assert.ok(at.every((place, i) => place > (at[i - 1] ?? 0)), String(at))
})

/** The display of the first player while things happen, without the pictures in between. */
function tell() {
  const root = new Page(), hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888', '#c33', '#888'], teamNames: ['Ember', 'Tide'], preferences, sound: true }), feed = root.all('feed')[0]!
  const frame = { self: createRunner(0, 0), time: 1, overAt: 0 } as unknown as Frame, lines: { own: boolean; bright: number; ms: number }[] = []
  // Notes how each new line of the list fades.
  feed.append = (...nodes) => {
    Page.prototype.append.apply(feed, nodes)
    for (const line of nodes as Page[]) Object.assign(line, { animate: ([first]: { opacity: number }[], { duration }: { duration: number }) => { lines.push({ own: line.is('own'), bright: first.opacity, ms: duration }); return {} } })
  }
  /** What stands in the box with this name after the event, which finds it empty unless it may `keep` its words. */
  let tick = 0
  const read = (box: string, event: object, keep = false) => { const node = root.all(box)[0]!; if (!keep) node.textContent = ''; hud.event({ tick: ++tick, ...event } as never, frame); return node.textContent }
  return {
    lines,
    kill: (attacker: number, slot: number, run = 1, feat: string | null = null) => read('notice', { type: 'death', slot, attacker, cause: 'charge', vx: 0, vy: 0, vz: 0, feat, run }),
    /** The line of the list, the words after the own death, and how many signs of a kill the crosshair shows. */
    death: (slot: number, attacker: number, cause: string, run: number) => {
      let marks = 0
      Object.assign(root.all('hud')[0]!.querySelector('.aim').querySelector('.kill'), { animate() { marks++; return { cancel() {} } } })
      hud.event({ tick: 1, type: 'death', slot, attacker, cause, run, vx: 0, vy: 0, vz: 0, feat: null } as never, frame)
      return [feed.children.at(-1)!.textContent, root.all('death')[0]!.textContent.trim(), marks]
    },
    pickup: (kind: string, keep = false) => read('taken', { type: 'pickup', slot: 0, item: 0, kind }, keep),
  }
}

test('the list tells of others more faintly and for a shorter time than of oneself', () => {
  const { lines, kill } = tell()
  kill(0, 1); kill(1, 0); kill(1, 2)
  const [mine, me, others] = lines
  assert.deepEqual([mine, me, others], [{ own: true, bright: 1, ms: 5500 }, { own: true, bright: 1, ms: 5500 }, { own: false, bright: 0.7, ms: 3500 }])
  // The tool in it has no shade of its own, which would come on top of that.
  assert.doesNotMatch(style, /\.feed em \{[^}]*opacity/)
})

test('the list and the own death name a team kill, and whoever did it gets no sign of a kill', () => {
  const names = slots.map(s => s.name), mate = slots.findIndex((s, i) => i && s.team === slots[0].team), rival = slots.findIndex(s => s.team !== slots[0].team)
  const did = tell(), [line, , marks] = did.death(mate, 0, 'fall', 0)
  assert.match(String(line), new RegExp(`${names[0]}.*Team kill.*${names[mate]}`)); assert.equal(marks, 0)
  const [list, words] = tell().death(0, mate, 'fall', 0)
  assert.match(String(list), /Team kill/); assert.match(String(words), new RegExp(`Taken out by.*${names[mate]}.*Team kill`))
  // A push by an enemy before the same fall is a kill like any other.
  const [push, , sign] = tell().death(rival, 0, 'fall', 1)
  assert.match(String(push), /Fall/); assert.equal(sign, 1)
  assert.match(String(tell().death(0, rival, 'fall', 1)[1]), /Taken out by.*Fall/)
})

test('a kill has no word but how many it makes in a row', () => {
  const { kill } = tell()
  assert.deepEqual([kill(0, 1), kill(0, 1, 1, 'air'), kill(0, 1, 2, 'bounce'), kill(0, 1, 3)], ['', '', 'Double', 'Triple'])
  assert.equal(kill(1, 2, 2), '', 'of somebody else')
})

test('a pickup is named only where nothing else on the screen names it, and without a number', () => {
  const { pickup } = tell()
  assert.deepEqual(['health', 'health-large', 'breaker', 'plate', 'charges'].map(kind => pickup(kind)), ['', '', '', 'Shield plate', 'Charges'])
  assert.deepEqual([pickup('plate'), pickup('health', true)], ['Shield plate', 'Shield plate'], 'that is still true, and the gauge says the rest')
})
