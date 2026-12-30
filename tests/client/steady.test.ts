// A death that the own computer only guesses changes nothing on the screen, in the hands or in the ears, until the host confirms it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHearing, type HearingView } from '../../src/audio/index.ts'
import { createCamera } from '../../src/client/camera.ts'
import { readPreferences } from '../../src/client/preferences.ts'
import { createSteady } from '../../src/client/steady.ts'
import { createHud } from '../../src/hud/index.ts'
import type { Frame } from '../../src/net/client.ts'
import { createRunner, equip } from '../../src/sim/runner.ts'
import { Space } from '../../src/sim/space.ts'
import { tools } from '../../src/sim/tuning.ts'
import { Button, Tool, type GameEvent, type Runner } from '../../src/sim/types.ts'
import { openHands } from '../firstperson/picture.ts'
import { yard } from '../sim/yard.ts'

/** As much of a page as the display needs. */
class Page {
  className = ''; children: Page[] = []; parent: Page | null = null; dataset = {}; own = ''; found = new Map<string, Page>()
  offsetWidth = 0; offsetHeight = 0; offsetTop = 0
  style: Record<string, any> = { setProperty() {} }
  classList = {
    toggle: (name: string, on = !this.is(name)) => { this.className = this.className.split(' ').filter(n => n && n !== name).concat(on ? name : []).join(' ') },
    add: (name: string) => this.classList.toggle(name, true), remove: (name: string) => this.classList.toggle(name, false),
  }
  is(name: string) { return this.className.split(' ').includes(name) }
  append(...nodes: (Page | string)[]) { for (const node of nodes) if (node instanceof Page) { node.remove(); node.parent = this; this.children.push(node) } else this.own += node }
  prepend(node: Page) { this.append(node) }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); this.parent = null }
  replaceChildren() { this.children = []; this.own = '' }
  set textContent(value: string) { this.replaceChildren(); this.own = value }
  get textContent(): string { return this.own + this.children.map(node => node.textContent).join(' ') }
  get firstElementChild() { return this.children[0] }
  animate() { return { cancel() {} } }
  getAnimations() { return [] }
  setAttribute() {}
  insertAdjacentHTML() {}
  querySelectorAll() { return [] }
  /** Whatever was written as text exists once somebody asks for it. */
  querySelector(name: string) { return this.found.get(name) ?? this.found.set(name, new Page()).get(name)! }
  /** All boxes with this class. */
  all(name: string): Page[] { return [...this.is(name) ? [this] : [], ...this.children.flatMap(node => node.all(name))] }
}
Object.assign(globalThis, {
  document: { createElement: () => new Page(), createElementNS: () => new Page() }, ResizeObserver: class { observe() {} }, addEventListener() {},
  innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1,
})

const preferences = readPreferences({ sensitivity: 1, zoomSensitivity: 100, fov: 100, volume: 50, motion: true, crosshair: 'cross' })
const { person, first } = await openHands()
const space = new Space(yard()), slots = ['Me', 'Rival'].map((name, i) => ({ id: name, name, team: -1, bot: i > 0 }))

/** Somebody with a Plumbline looks through its glass, was just hit, and died once before. `steady` is what the game puts in between. */
function play(steady = createSteady()) {
  const display = (page: Page) => createHud(page as never, { slots: slots as never, self: 0, colors: ['#888', '#c33'], teamNames: [], preferences, sound: true })
  // The open table hides the crosshair, so it gets a display of its own.
  const root = new Page(), hud = display(root), open = new Page(), table = display(open), camera = createCamera(0)
  const heard: string[] = [], hearing = createHearing({ play: id => { heard.push(id) }, loop: () => ({ update() {}, stop() {} }) }), ears: HearingView = { self: 0, runners: [] }
  const rival = Object.assign(createRunner(1, -1), { alive: true, x: 4, z: 0 }), truth = createRunner(0, -1)
  equip(truth)
  Object.assign(truth, { alive: true, grounded: true, x: 0, z: 26, vx: 6, tool: Tool.plumbline, toolNext: Tool.plumbline, owned: 31, ammo: [0, 9, 110, 6, 5], health: 63, shield: 0, held: Button.alt })
  hud.mouse('held')
  let clock = 0, places: number[] = []
  /** One picture as `play` in game.ts makes it. */
  function step(fields: Partial<Runner>, authorityAlive: boolean, events: GameEvent[] = [], net = {}) {
    clock += 1 / 120
    const self: Runner = { ...truth, ...fields }
    const frame = {
      practice: false, self, authorityAlive, runners: [self, rival], dt: 1 / 120, time: clock, tick: Math.round(clock * 120), liveFrom: 0, overAt: 0, outcome: null, phase: 'live', projectiles: [], items: [], space, state: {}, targets: [],
      points: [0, 0], teamPoints: [], tally: [0, 1].map(() => ({ kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, streak: 0, best: 0 })), events, cues: [], net: { rttMs: 90, pending: 0, loss: 0, silentMs: 0, ...net },
    } as unknown as Frame
    const shown = steady(frame)
    Object.assign(ears, { body: shown.self, runners: shown.runners })
    for (const e of events) { hearing.hear(e, ears); camera.event(e, true); hud.event(e, shown); person.event(e) }
    const view = camera.update(frame, { yaw: 0, pitch: 0 }, preferences)
    person.update(shown, view, { motion: true })
    hearing.frame(ears, 1 / 120)
    hud.signs([{ x: 0, y: 2, z: -30, color: '#fff', text: 'Pump', full: false }], view, shown, false)
    const readout = { fps: 120, gpu: 0, backend: '', picture: true }
    hud.update(shown, 0, false, readout); table.update(shown, 0, true, readout)
    const hands = first.children.find(node => node.name === 'Hands')!, tool = hands.children.find(node => node.visible && node.name === 'hands')
    if (tool) places.push(tool.position.y)
    const one = (name: string) => root.all(name)[0]!
    return {
      frame, shown,
      trouble: !one('trouble').is('hidden'), notice: one('death').is('hidden') ? '' : one('death').textContent.trim(), weapon: hands.visible,
      health: one('health').children[0]?.textContent, panel: one('vitals').style.opacity ?? '',
      cross: one('hud').querySelector('.aim').style.opacity ?? '', sign: root.all('sign').some(node => Number(node.style.opacity ?? 1) > 0.2), wounds: one('hurt').children.length,
      row: open.all('table')[0]!.all('own')[0]!.is('dead') ? 'dead' : 'alive', zoom: view.zoom, calm: !shown.self.alive, tone: shown.self.health > 0, body: shown.runners.find(r => r.slot === 0)!.alive,
    }
  }
  return { step, heard, rival, places, truth }
}
const death = (more = {}): GameEvent => ({ tick: 1, slot: 0, type: 'death', attacker: -1, cause: 'machine', vx: 0, vy: 0, vz: 0, feat: null, run: 0, ...more } as GameEvent)
/** What the guess leaves of a runner. The keys still arrive: fire, and another tool. */
const guessed = { alive: false, health: 0, shield: 0, tether: false, respawnLeft: 300, held: Button.fire | Button.ram }

/** Up to the last living picture. */
function live(all: ReturnType<typeof play>) {
  for (let i = 0; i < 100; i++) all.step({}, true)
  all.step({ alive: false, health: 0 }, false, [death({ attacker: 1, cause: 'arc' })])
  for (let i = 0; i < 30; i++) all.step({ alive: false, health: 0 }, false)
  all.step({}, true, [{ tick: 2, slot: 0, type: 'spawn', yaw: 0 } as GameEvent])
  for (let i = 0; i < 120; i++) all.step({}, true)
  const before = all.step({}, true, [{ tick: 3, slot: 0, type: 'hit', attacker: 1, amount: 12, shield: false, head: false, broke: false, cause: 'riveter', x: 0, y: 1, z: 26 } as unknown as GameEvent])
  all.heard.length = all.places.length = 0
  return before
}

for (const ms of [30, 60, 90]) for (const end of ['confirmed', 'confirmed without a word', 'taken back'] as const) test(`A death guessed for ${ms} ms and then ${end}`, () => {
  const all = play(), before = live(all), alive = { ...before, frame: null, shown: null, zoom: 0 }
  assert.deepEqual(alive, { frame: null, shown: null, trouble: false, notice: '', weapon: true, health: before.health, panel: '', cross: '', sign: true, wounds: 1, row: 'alive', zoom: 0, calm: false, tone: true, body: true })
  assert.ok(before.zoom > tools.plumbline.alt.zoom - 0.01)
  for (let i = 0; i < Math.round(ms * 0.12); i++) {
    const now = all.step(guessed, true)
    assert.deepEqual({ ...now, frame: null, shown: null, zoom: 0 }, alive, `picture ${i} of the guess`)
    assert.ok(Math.abs(now.zoom - before.zoom) < 0.01, 'still through the glass')
    assert.equal(now.frame.self.alive, false, 'the frame itself stays as it is')
  }
  assert.deepEqual(all.heard, [], 'no sound')
  if (end !== 'taken back') {
    const now = all.step(guessed, false, end === 'confirmed' ? [death()] : [])
    assert.equal(now.shown, now.frame)
    assert.deepEqual({ ...now, frame: null, shown: null, zoom: 0, sign: false }, { frame: null, shown: null, trouble: false, notice: end === 'confirmed' ? 'Caught by the machine' : 'You went down', weapon: false, health: now.health, panel: '.25', cross: '0', sign: false, wounds: 0, row: now.row, zoom: 0, calm: true, tone: false, body: false })
    assert.deepEqual(all.heard, end === 'confirmed' ? ['death'] : [])
    return
  }
  // Everything goes on from the true state. The weapon does not come up again.
  const rest = all.places.at(-1)!
  for (let i = 0; i < 40; i++) {
    const now = all.step({ x: 0.7, health: 51 }, true)
    assert.equal(now.shown, now.frame)
    assert.deepEqual({ ...now, frame: null, shown: null, zoom: 0, health: 0 }, { ...alive, health: 0 })
  }
  assert.ok(all.places.every(y => Math.abs(y - rest) < 0.01), 'the weapon stays up')
  assert.ok(!(all.heard as string[]).some(id => id.endsWith('.raise') || id === 'death'), all.heard.join())
})

test('A frame without a guess is handed on as it is, and the host wins at once', () => {
  const steady = createSteady(), self = createRunner(0, -1), frame = (alive: boolean, authorityAlive: boolean) => ({ self: { ...self, alive }, authorityAlive, runners: [] }) as unknown as Frame
  for (const [alive, host] of [[true, true], [true, false], [false, false], [false, true]] as const) { const f = frame(alive, host); assert.equal(steady(f), f, `${alive} ${host}`) }
  steady(frame(true, true))
  const one = steady(frame(false, true)), two = steady(frame(false, true))
  assert.ok(one.self.alive && one === two && one.runners === two.runners, 'one object for all pictures of a guess')
})

test('The sign for a lost connection comes at once, can be read, and does not flicker', () => {
  const all = play(), shows = (ms: number, silentMs: number, pending = 0) => Array.from({ length: Math.round(ms * 0.12) }, () => all.step({}, true, [], { silentMs, pending }).trouble)
  assert.ok(shows(300, 400, 40).every(on => !on), 'a slow line')
  assert.ok(shows(100, 501).every(on => on))
  assert.ok(shows(100, 0).every(on => on), 'stays for a moment')
  assert.ok(shows(80, 20, 60).every(on => on), 'and through the next gap')
  const after = shows(1000, 0)
  assert.ok(after.indexOf(false) > 65 && after.indexOf(false) < 75 && !after.slice(75).includes(true), `gone after ${after.indexOf(false)} pictures`)
})
