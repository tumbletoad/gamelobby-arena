// The screen and the words of somebody who only watches: about everybody, never as if they were one of them.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createBots } from '../../src/bots/index.ts'
import { createKills } from '../../src/client/kills.ts'
import { readPreferences, type Preferences } from '../../src/client/preferences.ts'
import { createWatch, type Flight } from '../../src/hud/watch.ts'
import type { MapSim } from '../../src/map/contract.ts'
import { simFor } from '../../src/map/modes.ts'
import type { ViewKit } from '../../src/map/view.ts'
import { ArenaAuthority } from '../../src/net/authority.ts'
import { createViewer } from '../../src/net/viewer.ts'
import type { Frame } from '../../src/net/client.ts'
import type { View } from '../../src/render/engine.ts'
import { TICK, vitals } from '../../src/sim/tuning.ts'
import { match } from '../net/match.ts'
import { Page } from './page.ts'

const game = JSON.parse(readFileSync(new URL('../../game.json', import.meta.url), 'utf8'))
const defaults = Object.fromEntries(game.localSettings.map((s: { id: string; default: unknown }) => [s.id, s.default]))
const readout = { fps: 60, backend: 'webgpu', picture: true }, teams = ['Ember', 'Tide']

/** Everything that somebody who watches could read, in one round of eight bots, with a picture each `apart` steps. `change` may bend the round in a step. */
async function read(id: string, mode: string | undefined, seconds: number, change: (w: ArenaAuthority['world'], t: number) => void = () => {}, apart = 4) {
  const map = simFor((await import(`../../maps/${id}/sim.ts`)).sim as MapSim, mode), nav = JSON.parse(readFileSync(new URL(`../../maps/${id}/generated/nav.json`, import.meta.url), 'utf8'))
  const { createPanel } = await import(`../../maps/${id}/panel.ts`) as { createPanel(kit: ViewKit): any }
  const m = { ...match(0, id), gameSettings: { bots: 8, botSkill: 'hard' } }, viewer = createViewer({ map, match: m })
  let now = 0
  const words = new Set<string>(), leads: string[] = [], news: string[] = [], events: { name: string; value: number; tick: number }[] = []
  const host = new ArenaAuthority(map, m, { send() {}, update() {}, finish() {}, spectators: true, sendSpectators: bytes => viewer.receive(bytes, now) }, (w, o) => createBots(w, { ...o, nav }))
  // Whatever anything writes anywhere is read.
  const write = Object.getOwnPropertyDescriptor(Page.prototype, 'textContent')!
  Object.defineProperty(Page.prototype, 'textContent', { ...write, set(value: string) { words.add(String(value)); write.set!.call(this, value) } })
  try {
    const names = viewer.slots.map(s => s.name), colors = names.map(() => '#888'), slot = names.length, root = new Page()
    const sheet = createWatch(root as never, { slots: viewer.slots, self: slot, colors, teamNames: map.teams ? teams : [], preferences: readPreferences(defaults), sound: true })
    words.clear()
    const panel = Object.assign(new Page(), { querySelectorAll: () => Array.from({ length: 9 }, () => new Page()) })
    const say = (into: (line: string) => void) => () => (line: string) => { into(line); return () => {} }
    const kit = { panel, slot, team: -1, names, colors, level: map.level, viewer: true }
    const place = mode ? null : createPanel({ ...kit, newsLine: say(line => { words.add(line); news.push(line) }) } as unknown as ViewKit)
    const kills = mode ? createKills({ ...kit, newsLine: say(line => { words.add(line); leads.push(line) }), audio: { score() {} }, practice: false, sides: map.teams ? teams : [] } as never) : null
    for (let t = 1; t <= seconds * TICK; t++) {
      now = t * 1000 / TICK
      change(host.world, t); host.tick(t)
      // What is on its way at the end nobody reads any more.
      if (t < (seconds - 1) * TICK) for (const e of host.world.events) if (e.type === 'map') events.push(e)
      if (t % apart) continue
      // Between two steps, as most pictures are.
      const frame = viewer.frame(now + 4, undefined as never)
      if (!frame) continue
      const view: View = { x: 0, y: 8, z: 0, yaw: t / 200, pitch: -0.3, roll: 0, fov: 1.8, zoom: 1 }, watching = Math.floor(t / 300) % 9 - 1
      Object.assign(frame.self, { x: view.x, y: view.y, z: view.z })
      for (const e of frame.events) { if (e.type === 'death') sheet.event(e, frame); place?.event?.(e, frame) }
      place?.update(frame)
      kills?.update(frame, frame.score?.goal ?? 0)
      for (const sign of place?.signs ?? []) if (!sign.hidden) words.add(sign.text)
      sheet.goal = (place ?? kills)!.goal
      sheet.update(frame, view, { watching, speed: 9 }, t % 600 > 500, readout, false)
    }
    for (const row of root.all('keys').flatMap(keys => keys.children)) words.add(row.textContent)
    return { words: [...words].filter(word => /[a-z]/i.test(word)), leads, news, events }
  } finally { Object.defineProperty(Page.prototype, 'textContent', write) }
}

test('On every map and in each way to play no word speaks as one of the players, or asks the viewer for anything', async () => {
  const seen: string[] = []
  for (const id of ['sluice', 'heliostat', 'counterweight']) for (const mode of [undefined, 'deathmatch', 'team-deathmatch']) {
    const { words } = await read(id, mode, 70, (w, t) => {
      // Somebody gets close to the end, others take the lead, and two are equal.
      const sides = w.rules.teamPoints.length && mode !== undefined ? w.rules.teamPoints : w.rules.points
      if (mode && t === 30 * TICK) { sides[0] = 13; sides[1] = 12 }
      if (mode && t === 62 * TICK) sides[1] = 14
      // In Sluice one side gets all pumps, so the water comes.
      if (!mode && id === 'sluice' && t === 12 * TICK) w.rules.state.balance = 520000
      if (!mode && id === 'sluice' && t > 12 * TICK && !w.rules.state.over) for (const pump of ['pump0', 'pump1', 'pump2']) w.rules.state[pump] = 0
    })
    assert.ok(words.length > 12, `${id} ${mode}: ${words}`)
    for (const word of words) {
      // Whose chamber or deck it is has the name of the side. They are the holder of the light, whose name stands over it.
      const own = word.replace('for taking them down', '').match(/\b(we|our|ours|us|you|your|yours|they|them|their|theirs|victory|defeat|enemy|friend)\b/i)
      assert.equal(own, null, `${id} ${mode}: ${word}`)
      assert.doesNotMatch(word, /undefined|NaN|null|\{/, `${id} ${mode}`)
    }
    seen.push(...words)
  }
  for (const told of [/(Ember|Tide)’s chamber is about to flood/, /(Ember|Tide)’s chamber is flooded/, / scores/, / took the holder down/, /The bridge|The flood rises/, /Ember/, / lead/, /last team standing/, /pump the water/, /stands alone in the light/, /Everybody fights alone/, /One team against the other/]) assert.ok(seen.some(word => told.test(word)), `Nobody read ${told}`)
})

test('No map loses the word about what was won', async () => {
  for (const [id, name, line] of [['counterweight', 'round', / wins the round|Nobody gets the round/], ['sluice', 'horn', /chamber is flooded/], ['heliostat', 'down', / took the holder down/]] as const) {
    const { news, events } = await read(id, undefined, 100, (w, t) => {
      if (id !== 'sluice') return
      w.rules.teamPoints.fill(0)
      if (!w.rules.state.over) for (const pump of ['pump0', 'pump1', 'pump2']) w.rules.state[pump] = 0
    }, 1), all = events.filter(e => e.name === name)
    assert.ok(all.length, id)
    assert.equal(news.filter(text => line.test(text)).length, all.length, `${id}: ${news}`)
  }
})

test('A viewer reads of each change of the lead near the end, with the name of who has it', async () => {
  for (const [mode, name] of [['deathmatch', /^\S+ (leads|needs)/], ['team-deathmatch', /^(Ember|Tide) (leads|needs)/]] as const) {
    const { leads } = await read('sluice', mode, 75, (w, t) => {
      const sides = mode === 'deathmatch' ? w.rules.points : w.rules.teamPoints
      if (t % TICK === 0) { sides.fill(0); sides[0] = 11; sides[1] = t < 40 * TICK ? 10 : 12 }
    })
    const told = leads.filter(line => / (leads?|needs?)\b/.test(line))
    assert.ok(told.length >= 2 && told.every(line => name.test(line)), `${mode}: ${leads}`)
    assert.ok(new Set(told.map(line => line.split(' ')[0])).size === 2, `${mode}: ${leads}`)
  }
})

/** The screen over a small scene that the test changes. */
function screen(settings: Record<string, unknown> = {}, count = 3, team = -1) {
  const preferences = (more: object): Preferences => readPreferences({ ...defaults, ...more }), root = new Page()
  const slots = Array.from({ length: count }, (_, i) => ({ id: `${i}`, name: `Name${i}`, team, bot: true }))
  const sheet = createWatch(root as never, { slots: slots as never, self: count, colors: slots.map(() => '#888'), teamNames: team < 0 ? [] : teams, preferences: preferences(settings), sound: true })
  const runners = slots.map((_, slot) => ({ slot, alive: true, x: slot * 2 - 2, y: 0, z: -10, eye: 1.62, health: 100, shield: 50, tool: 1, ammo: [0, 7, 0, 0, 0] }))
  const tally = slots.map(() => ({ kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0, best: 0 }))
  const frame = {
    practice: false, time: 0, dt: 1 / 10, tick: 9999, view: 9999, liveFrom: 1, overAt: 0, outcome: null, phase: 'live', runners, targets: [], events: [], tally,
    points: [3, 1, 2], teamPoints: [], score: 'points', state: { until: 99999 }, net: { silentMs: 0, serverTick: 9999 }, space: { sees: () => true }, self: { alive: false },
  }
  const view: View = { x: 0, y: 1.6, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.8, zoom: 1 }, flight: Flight = { watching: -1, speed: 9 }
  const run = (seconds = 0.1, { scores = false, hidden = false } = {}) => {
    for (let i = 0; i < Math.round(seconds * 10); i++) { frame.time += 0.1; sheet.update(frame as unknown as Frame, view, flight, scores, readout, hidden) }
  }
  const box = (name: string) => root.all(name)[0], keys = () => box('keys').is('hidden') ? '' : box('keys').children.map(row => `${row.children[0].textContent}:${row.own}`).join(' | ')
  return { root, sheet, runners, frame, view, flight, run, box, keys, preferences, tags: () => root.all('tag') }
}

test('The keys stand there for ten seconds once the mouse flies, in the words of the settings, and once more for the first runner', () => {
  const s = screen({ jump: 'KeyP', fire: 'Mouse1', forward: 'ArrowUp' })
  s.run(20)
  assert.equal(s.keys(), '', 'before a click no key does anything')
  s.sheet.mouse('held'); s.run(1)
  const fly = s.keys()
  assert.match(fly, /P:Up/); assert.match(fly, /:Go along with a runner/); assert.match(fly, /1 to 3:Pick one/); assert.match(fly, /H:Hide/)
  assert.doesNotMatch(fly, /Space|W A S D|Left click/)
  s.sheet.configure(s.preferences({ jump: 'KeyL' })); s.run()
  assert.match(s.keys(), /L:Up/)
  s.run(8); assert.notEqual(s.keys(), '')
  s.run(2); assert.equal(s.keys(), '')
  s.flight.watching = 1; s.run()
  assert.match(s.keys(), /Left click:Next runner.*L:Eyes or behind.*Fly on from here/)
  s.run(11); assert.equal(s.keys(), '')
  s.flight.watching = -1; s.run(); s.flight.watching = 2; s.run()
  assert.equal(s.keys(), '', 'nobody has to learn it twice')
})

test('The keys are always those for what one does, and only those that do it', () => {
  const s = screen()
  s.sheet.mouse('held'); s.flight.watching = 1; s.run()
  assert.match(s.keys(), /Next runner/)
  s.flight.watching = -1; s.run()
  assert.match(s.keys(), /Up.*Go along with a runner/); assert.doesNotMatch(s.keys(), /Next runner|Eyes/)
  s.flight.watching = 0; s.run()
  assert.match(s.keys(), /Next runner/)
  const own = screen({ forward: 'KeyH', jump: 'Digit3', alt: 'Digit1', tool1: 'KeyP', tool2: 'KeyQ', tool3: 'KeyO' }, 5)
  own.sheet.mouse('held'); own.run()
  assert.match(own.keys(), /H A S D:Fly \| 3:Up/); assert.match(own.keys(), /2 4 5:Pick one/); assert.doesNotMatch(own.keys(), /Hide/)
  own.sheet.configure(own.preferences({ forward: 'KeyW' })); own.run()
  assert.match(own.keys(), /1 to 5:Pick one \| H:Hide/)
  const alone = screen({}, 1)
  alone.frame.points = [0]; alone.sheet.mouse('held'); alone.flight.watching = 0; alone.run()
  assert.equal(alone.keys(), 'Space:Eyes or behind | W A S D:Fly on from here')
})

test('Over each living runner stand number, name and what they have left. Far away only the number stays, and a wall makes it faint', () => {
  const s = screen(), full = () => s.tags().map(tag => tag.is('hidden') ? '' : tag.textContent.trim()), bars = () => s.tags().filter(tag => !tag.is('hidden') && !tag.all('left')[0].is('hidden')).length
  s.run()
  assert.equal(bars(), 3)
  assert.deepEqual(full(), ['1 Name0', '2 Name1', '3 Name2'])
  s.flight.watching = 1; s.runners[0].alive = false; s.run()
  assert.deepEqual(full(), ['', '', '3 Name2'], 'not over the dead, nor over whom the picture goes along with')
  s.flight.watching = -1; s.runners[0].alive = true
  const size = () => Number(/scale\((.+)\)/.exec(s.tags()[0].children[0].style.transform)![1])
  const near = size()
  for (const r of s.runners) r.z = -60
  s.frame.space.sees = () => false
  s.run()
  assert.deepEqual(full(), ['1', '2', '3'])
  assert.equal(bars(), 0, 'the bars go with the name')
  assert.ok(size() < near && size() > 0.5)
  assert.deepEqual(s.tags().map(tag => tag.style.opacity), ['.55', '.55', '.55'])
  s.view.zoom = 4; s.run()
  assert.deepEqual(full(), ['1 Name0', '2 Name1', '3 Name2'], 'through a sight they are near')
  assert.equal(bars(), 3)
  s.view.yaw = Math.PI; s.run()
  assert.deepEqual(full(), ['', '', ''])
})

test('What is left fills the bars by the numbers of the rules, and a charge over the full shield stays full', () => {
  const s = screen(), left = (i: number) => s.tags()[i].all('bar').map(bar => bar.children[0].style.transform)
  Object.assign(s.runners[0], { shield: vitals.shield, health: vitals.health }); Object.assign(s.runners[1], { shield: 0, health: vitals.health / 2 }); Object.assign(s.runners[2], { shield: vitals.shield * 1.5 })
  s.run()
  assert.match(left(0).join(), /\(1.*\(1/); assert.match(left(1).join(), /\(0\b.*\(0?\.5/); assert.equal(left(2)[0], left(0)[0])
  assert.deepEqual(s.tags().map(tag => tag.is('hurt')), [false, true, false])
})

test('A map for more than eight names them all, and its numbers still end at eight', () => {
  const alone = screen({}, 1)
  alone.frame.points = [0]; alone.sheet.mouse('held'); alone.run()
  assert.match(alone.keys(), / 1:Pick one/)
  const s = screen({}, 12)
  s.frame.points = Array(12).fill(0)
  s.sheet.mouse('held'); s.run()
  assert.match(s.keys(), /1 to 8:Pick one/)
  assert.equal(s.tags().length, 12)
  s.flight.watching = 11; s.run()
  assert.match(s.box('with').textContent, /12 Name11/)
})

test('Whoever watches reads the falls in the order of their steps, and a team kill as one', () => {
  const s = screen({}, 3, 0)
  const fell = (slot: number, attacker: number, tick: number, run: number) =>
    s.sheet.event({ id: tick, type: 'death', slot, attacker, tick, run, cause: 'fall', vx: 0, vy: 0, vz: 0, feat: null } as never, s.frame as never)
  fell(1, 0, 40, 0); fell(2, -1, 60, 0); fell(0, 2, 20, 1)
  assert.deepEqual(s.box('feed').children.map(line => line.textContent), ['Name2 Fall Name0', 'Name0 Team kill Name1', 'Fall Name2'])
})

test('Whoever watches a practice reads the score of the side that plays', () => {
  for (const [team, name] of teams.entries()) {
    const s = screen({}, 1, team)
    Object.assign(s.frame, { practice: true, teamPoints: [0, 0].with(team, 2) }); s.run()
    const [own, other] = s.root.all('side')
    assert.match(own.textContent, new RegExp(name + '.*2'))
    assert.doesNotMatch(own.style.color, /undefined/)
    assert.ok(other.is('hidden'))
  }
})

test('H takes everything away. A silent host shows, and after the end it does not', () => {
  const s = screen()
  s.run(0.1, { hidden: true })
  assert.ok(s.box('hud').is('clean'))
  s.run()
  assert.ok(!s.box('hud').is('clean'))
  assert.ok(s.box('trouble').is('hidden'))
  s.frame.net.silentMs = 900; s.run()
  assert.ok(!s.box('trouble').is('hidden') && /Connection/.test(s.box('trouble').textContent))
  s.frame.phase = 'over'; Object.assign(s.frame, { overAt: 9999, outcome: { winner: 0 } }); s.run(2)
  assert.ok(s.box('trouble').is('hidden'))
  assert.match(s.root.textContent, /Name0 wins/)
  assert.doesNotMatch(s.root.textContent, /You|Victory|Defeat/)
})
