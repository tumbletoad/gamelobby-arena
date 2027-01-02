import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCamera } from '../../src/client/camera.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { createAside, type Box, type Scene } from '../../src/hud/aside.ts'
import { createHud } from '../../src/hud/index.ts'
import { style } from '../../src/hud/style.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { Frame } from '../../src/net/client.ts'
import type { View } from '../../src/render/engine.ts'
import { createRandom } from '../../src/sim/random.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { Space } from '../../src/sim/space.ts'
import { body } from '../../src/sim/tuning.ts'
import { worldFor } from '../../tools/play/round.ts'
import { loadMap } from '../../tools/play/maps.ts'
import { yard } from '../sim/yard.ts'
import { Page, resized } from './page.ts'

const fov = 100 * Math.PI / 180, size = 1 / (Math.tan(fov / 2) * 9 / 16)
/** The score and the panel as they stand on a screen of 1080p, and a line to the left of the panel. */
const block: Box[] = [{ left: -0.5, right: 0.5, top: 0.963, bottom: 0.85 }, { left: -0.23, right: 0.23, top: 0.826, bottom: 0.7 }, { left: -0.52, right: -0.25, top: 0.826, bottom: 0.78 }]
type At = { x: number; y: number; z: number }
/** A look from the eyes of somebody that puts a point at a height of the screen, in half screen heights above the middle. */
function look(from: At, to: At, height: number, zoom = 1) {
  const x = to.x - from.x, y = to.y - from.y - body.eye, z = to.z - from.z
  return { x: from.x, y: from.y + body.eye, z: from.z, yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) - Math.atan(height / size / zoom), fov, zoom }
}

/** Looks along -z. A wall stands to the left, and a pool begins at the right. */
function hall() {
  const b = new LevelBuilder()
  b.box([-60, -1, -60], [60, 0, 60])
  b.box([-30, 0, -6], [-2, 9, -5], { name: 'wall' })
  b.water('pool', [6, 0, -20], [20, 6, -4])
  const space = new Space(b.finish(-20))
  space.machine.water[0] = 3
  return space
}
const space = hall()
function scene(places: At[]) {
  const runners = [{ x: 0, y: 0, z: 0 }, ...places].map((at, slot) => Object.assign(createRunner(slot, slot % 2), at, { alive: true }))
  return { self: runners[0], runners, time: 1, space: space as Scene['space'] }
}
const ahead = { x: 0, y: body.eye, z: 0, yaw: 0, pitch: 0, fov, zoom: 1 }

test('Whoever jumps close by behind the block makes it give way within 0.05 s, and 0.3 s after them it is back, at every frame rate', () => {
  for (const fps of [30, 60, 144, 240]) {
    const now = scene([{ x: 0, y: 0, z: -3 }]), aside = createAside(), r = now.runners[1]
    let first = 0, last = 0, back = 0, begun = false
    for (let i = 0; i < fps * 2; i++) {
      now.time = 1 + i / fps
      const t = i / fps - 0.5
      r.y = Math.max(0, 9 * t - 11 * t * t)
      // The middle of the helmet, or below it of the chest, behind the score or the panel. `more` is their size as it looks from here.
      const behind = (more: number) => [[1, 0.2], [0.72, 0.26]].some(([up, half]) => { const y = (r.y + r.eye * up - body.eye) / 3 * size, e = more * half / 3 * size; return y > 0.7 - e && y < 0.963 + e })
      if (behind(1)) { first ||= now.time; last = now.time }
      const gone = aside(now, ahead, block)
      begun ||= gone
      if (behind(0) && now.time > first + 0.051) assert.ok(gone, `${fps} pictures a second, ${t.toFixed(2)} s after the jump`)
      if (gone) back = now.time
      else if (begun) assert.ok(now.time > last + 0.24, 'it does not flicker')
      if (!first) assert.ok(!gone, 'nobody behind it yet')
    }
    assert.ok(first && back > last + 0.24 - 1 / fps && back <= last + 0.3, `${fps}: ${(back - last).toFixed(3)} s`)
  }
})

test('It stays for whoever stands behind a wall, under water, beside it, behind the player or dead, and for the one whose eyes the picture has', () => {
  const at = (place: At, height = 0.76, more: object = {}, watching = -1) => {
    const now = scene([place])
    Object.assign(now.runners[1], more)
    return createAside()(now, look(now.self, { ...place, y: place.y + body.eye }, height), block, watching)
  }
  assert.equal(at({ x: 0, y: 0, z: -12 }), true, 'in the open')
  assert.equal(at({ x: -14, y: 0, z: -12 }), false, 'behind the wall')
  assert.equal(at({ x: 10, y: 0, z: -12 }), false, 'under water')
  assert.equal(at({ x: 10, y: 3, z: -12 }), true, 'over the water')
  assert.equal(at({ x: 0, y: 0, z: -12 }, 0.4), false, 'below the panel')
  assert.equal(at({ x: 0, y: 0, z: -12 }, 0.76, { alive: false }), false, 'dead')
  assert.equal(at({ x: 0, y: 0, z: -12 }, 0.76, {}, 1), false, 'the own picture of a friend')
  const now = scene([{ x: 0, y: 4, z: 5 }])
  assert.equal(createAside()(now, ahead, block), false, 'behind the player')
})

test('Nobody behind a wall ever makes the block give way, at a thousand places of every map', async () => {
  for (const id of ['sluice', 'heliostat', 'counterweight']) {
    const map = await loadMap(id), world = worldFor(map, map.teams ? [0, 1] : [-1, -1], {}, 5), random = createRandom(11), { space } = world, [a, b] = world.runners
    // Places where runners start and where things lie are all over a map.
    const spots = [...map.level.spawns, ...map.level.items].map(({ at: [x, y, z] }) => ({ x, y, z })), any = () => spots[Math.floor(random() * spots.length)]
    const near = (p: At) => ({ x: p.x + random() * 3 - 1.5, y: p.y + random() * 2, z: p.z + random() * 3 - 1.5 })
    let seen = 0, hidden = 0
    for (let i = 0; i < 1000; i++) {
      Object.assign(a, near(any()), { alive: true, eye: body.eye }); Object.assign(b, near(any()), { alive: true, eye: body.eye })
      if (Math.hypot(b.x - a.x, b.z - a.z) < 1) continue
      const gone = createAside()({ self: a, runners: [a, b], time: 1, space }, look(a, { ...b, y: b.y + body.eye }, 0.71 + random() * 0.2), block)
      const shows = space.shows(a, b)
      if (gone) assert.ok(shows, `${id}: from ${[a.x, a.y, a.z]} to ${[b.x, b.y, b.z]}`)
      if (shows) seen++; else hidden++
    }
    assert.ok(seen > 60 && hidden > 300, `${id}: ${seen} in sight and ${hidden} hidden, both have to be in the test`)
  }
})

test('Somebody behind a wall changes nothing, neither when the block gives way for others nor how often it looks for them', () => {
  // The own runner is dead and watches a friend. An ally further ahead sees the enemy behind the wall, so the computer knows of them, but the picture does not show them.
  // Another friend crosses behind the panel, in front of the wall.
  for (const [seed, fps] of [[1, 30], [2, 60], [3, 144], [4, 240]]) {
    const play = (hidden: boolean) => {
      const random = createRandom(seed), now = scene([{ x: 0, y: 0, z: 0 }, { x: -14, y: 0, z: -7 }, { x: -3.5, y: 0, z: -3 }, { x: -14, y: 0, z: -12 }]), [self, friend, ally, seen, enemy] = now.runners
      self.alive = false
      const asked: string[] = [], frames: boolean[] = [], aside = createAside(), view = look(friend, { x: -14, y: body.eye, z: -12 }, 0.76)
      const runners = hidden ? [self, enemy, friend, ally, seen] : [self, friend, ally, seen]
      const looks: Scene['space'] = { water: (...at) => space.water(...at), sees: (...at) => { if (at[5] > -6) asked.push(`${now.time} ${at}`); return space.sees(...at) } }
      for (let time = 1; time < 11; time += (0.6 + random() * 0.8) / fps) {
        now.time = time
        // Both come and go behind the panel, each at a pace of their own.
        seen.x = -3.5 + 2.8 * Math.sin(time * 3.1); enemy.x = -14 + 4 * Math.sin(time * 3.7)
        assert.ok(!space.shows(friend, enemy) && space.shows(ally, enemy) && space.shows(friend, seen))
        frames.push(aside({ ...now, runners, space: looks }, view, block, friend.slot))
      }
      return { frames, asked }
    }
    const [without, with_] = [play(false), play(true)], turns = without.frames.filter((gone, i) => i && gone !== without.frames[i - 1]).length
    assert.ok(turns >= 8, `${turns} changes in ten seconds`)
    assert.deepEqual(with_, without, `${fps} pictures a second`)
  }
})

test('A shoulder in the wall and a corner of the box around a runner do not count, only what is behind the block and in sight itself', () => {
  // The box around them reaches past the edge of the wall, helmet and chest do not.
  const place = { x: -4 - body.half * 0.9, y: 0, z: -12 }, now = scene([place]), view = look(now.self, { ...place, y: body.eye }, 0.76)
  assert.equal(space.shows(now.self, place), true, 'the test needs a place that only the box gives away')
  assert.equal(createAside()(now, view, block), false)
})

test('After a death it does not tell of anybody whom the look back leaves out', () => {
  const root = new Page(), hud = createHud(root as never, { slots: ['Me', 'Rival'].map((name, i) => ({ id: name, name, team: -1, bot: i > 0 })) as never, self: 0, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({}), sound: true })
  const screen = root.all('hud')[0]!, camera = createCamera(0), space = new Space(yard())
  // Close to the south end of the wall in the east. The rival behind it shows only from further back, where the picture goes.
  const self = Object.assign(createRunner(0, -1), { alive: true, x: 19.4, z: 28.5 }), rival = Object.assign(createRunner(1, -1), { alive: true, x: 23, z: 30.5 })
  const frame = { self, runners: [self, rival], dt: 1 / 60, time: 0, phase: 'live', zoom: 1, space, projectiles: [], authorityAlive: true, state: {}, events: [] } as unknown as Frame
  const aim = { yaw: 0, pitch: 0 }, preferences = readPreferences({ motion: true })
  camera.update(frame, aim, preferences)
  self.alive = false; (frame as { authorityAlive: boolean }).authorityAlive = false
  let tested = 0
  for (let i = 0; i < 90; i++) {
    (frame as { time: number }).time += 1 / 60
    const view = camera.update(frame, aim, preferences), seen = camera.seen(frame)
    // The same place and time, turned so that the rival is behind the panel.
    const turned: View = { ...view, ...look({ ...view, y: view.y - body.eye }, { ...rival, y: rival.y + rival.eye }, 0.76) }
    if (seen.runners.includes(rival) || !createAside()(frame, turned, block)) continue
    tested++
    hud.signs([], turned, seen, false, () => null)
    assert.equal(screen.is('aside'), false)
  }
  assert.ok(tested > 10, `${tested} pictures in which the rival would show, but is left out`)
})

test('It asks at most twenty times a second for a free line, and never while nobody is near', () => {
  const crowd = scene(Array.from({ length: 7 }, (_, i) => ({ x: -14 - i, y: 0, z: -12 }))), asked: number[] = []
  crowd.space = { sees: (...at: Parameters<Space['sees']>) => { asked.push(crowd.time); return space.sees(...at) }, water: (...at: Parameters<Space['water']>) => space.water(...at) }
  const run = (height: number) => {
    asked.length = 0
    const aside = createAside(), view = look(crowd.self, { x: -17, y: body.eye, z: -12 }, height)
    for (let i = 0; i < 144 * 5; i++) { crowd.time = 1 + i / 144; assert.equal(aside(crowd, view, [{ left: -2, right: 2, top: 1, bottom: 0.6 }]), false) }
    return { looks: new Set(asked).size, lines: asked.length }
  }
  const { looks, lines } = run(0.8)
  assert.ok(looks > 60 && looks <= 100, `${looks} looks in five seconds`)
  assert.ok(lines <= looks * 14, `${lines} lines`)
  assert.deepEqual(run(-0.3), { looks: 0, lines: 0 })
})

test('While the score gives way, its names and the goal stay as readable as the lines of the panel, with the same dark edge', () => {
  const edge = /\n([^{\n]*) \{ -webkit-text-stroke: \.16em /.exec(style)![1]!.split(', '), faint = /\n([^{\n]*) \{ opacity: \.6; transition-duration/.exec(style)![1]!.split(', ')
  for (const words of ['.clock small', '.side span']) { assert.ok(edge.includes('.hud ' + words), words); assert.ok(faint.includes('.hud.aside ' + words), words) }
})

test('The score and the panel give way together, but not to the table and not at the end, and the clock and both numbers are in nothing that fades', () => {
  const slots = ['Me', 'Rival'].map((name, i) => ({ id: name, name, team: i, bot: i > 0 }))
  const root = new Page(), hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888', '#c33'], teamNames: ['Ember', 'Tide'], preferences: readPreferences({}), sound: true })
  const screen = root.all('hud')[0]!, score = root.all('score')[0]!, panel = root.all('panel')[0]!
  Object.assign(score, { offsetWidth: 540, offsetHeight: 60, offsetTop: 20 }); Object.assign(panel, { offsetWidth: 250, offsetHeight: 70, offsetTop: 94 })
  for (const change of resized) change()
  const now = scene([{ x: 0, y: 0, z: -6 }]), view: View = { roll: 0, ...look(now.self, { x: 0, y: body.eye, z: -6 }, 0.76) }
  const shown = (more: object, scores = false, eyes = view) => { now.time += 1; hud.signs([], eyes, { ...now, state: {}, phase: 'live', ...more } as unknown as Frame, scores, () => null); return screen.is('aside') }
  assert.equal(shown({}), true)
  assert.equal(shown({}, true), false)
  assert.equal(shown({ phase: 'over' }), false)
  assert.equal(shown({ runners: [now.self] }), false)
  const sides = ['own', 'other'].map(name => score.all(name)[0]!.children)
  for (const stays of [root.all('clock')[0]!, ...sides.map(([, number]) => number!)]) for (let box: Page | null = stays; box; box = box.parent) assert.ok(!box.is('fades'))
  for (const goes of [score.all('back')[0]!, ...sides.flatMap(([label, , bar]) => [label!, bar!])]) assert.ok(goes.is('fades'))
  // Right below the score is the upper edge of the panel. Where it has no content nothing is there that could cover anybody.
  const under: View = { roll: 0, ...look(now.self, { x: 0, y: body.eye, z: -6 }, 0.79) }
  assert.equal(shown({}, false, under), true)
  panel.offsetHeight = 0
  for (const change of resized) change()
  assert.equal(shown({}, false, under), false)
})
