// What the panel of Heliostat says to a player, and which wheel it marks.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { news } from '../../src/hud/news.ts'
import type { Sign, ViewFrame } from '../../src/map/view.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { TICK, body } from '../../src/sim/tuning.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { createPanel } from '../../maps/heliostat/panel.ts'
import { stationNames, stations, type StationName } from '../../maps/heliostat/plan.ts'
import { CONTESTED, NOBODY, clock, sim } from '../../maps/heliostat/sim.ts'
import { visibleSlots } from '../../src/net/interest.ts'
import { Page } from '../client/page.ts'
import { put, start } from '../sim/yard.ts'

const id = (name: StationName) => stationNames.indexOf(name)

/** The light rests in the Dish, and the player stands `away` metres from a wheel and looks at it. */
function play() {
  const box = new Page(), panel = createPanel({ panel: box as never, newsLine: () => () => () => {}, slot: 0, names: ['Me', 'Flint'], colors: ['#888', '#c33'] })
  const state: Record<string, number> = { from: id('lip'), to: id('dish'), left: 0, next: -1, go: 100 * TICK, end: 0, called: 0, holder: NOBODY, who: NOBODY, beat: 0 }
  stationNames.forEach((_, i) => { state['wheel' + i] = 0; state['shut' + i] = 0; state['turn' + i] = 0 })
  const self = Object.assign(createRunner(0, -1), { alive: true, x: 0, y: 40, z: 0, eye: 1.62 }), rival = Object.assign(createRunner(1, -1), { alive: true })
  const mark: Sign = panel.signs[2]
  let time = 40
  function at(name: StationName, away: number, turned = 0) {
    const { at: [x, y, z], face } = stations[name].wheel, a = face * Math.PI / 180
    Object.assign(self, { x: x - Math.sin(a) * away, y: y - 1.3, z: z - Math.cos(a) * away, yaw: (a + Math.PI + turned) / ANGLE })
  }
  const frame = () => ({ time, dt: 1 / 60, tick: time * TICK, phase: 'live', state, targets: [], points: [0, 0], teamPoints: [], self, runners: [self, rival] }) as unknown as ViewFrame
  /** Plays on. Returns whether a wheel wears the mark. */
  function run(seconds = 0, more: Record<string, number> = {}) {
    Object.assign(state, more)
    for (let i = 0; i < Math.max(1, seconds * 60); i++) {
      time += 1 / 60
      panel.update(frame())
    }
    return !mark.hidden
  }
  const call = (slot: number) => panel.event({ tick: 0, slot, type: 'map', name: 'call', value: id('kiln'), x: 0, y: 0, z: 0 }, frame())
  return { panel, state, self, mark, at, run, call, rival, says: () => ['.where', '.who'].map(at => ['i', 'b', '.after'].map(name => box.querySelector(at + ' ' + name).textContent).join('')), next: () => box.querySelector('.next b').textContent, color: () => box.querySelector('.who').style.color }
}

test('The panel says who scores, and what taking the holder down brings', () => {
  const { run, says, color } = play(), after = (holder: number, who: number) => { run(0, { holder, who }); return says() }
  assert.deepEqual(after(NOBODY, NOBODY), ['Dish', 'Empty'])
  assert.deepEqual(after(0, 0), ['You score', 'Stay alone in the light'])
  assert.deepEqual(after(CONTESTED, 0), ['Contested, nobody scores', 'Be alone in the light'], 'what to do, not what one is worth')
  assert.deepEqual(after(NOBODY, 0), ['Dish', 'Stay alone in the light'], 'one step over the edge')
  assert.deepEqual(after(1, 1), ['Flint scores', '+5 for taking them down'])
  const theirs = color()
  assert.deepEqual(after(CONTESTED, 1), ['Contested, nobody scores', '+5 for taking Flint down'])
  assert.equal(color(), theirs, 'the line keeps the colour of the holder')
  assert.deepEqual(after(NOBODY, 1), ['Dish', '+5 for taking Flint down'])
  assert.deepEqual(after(CONTESTED, NOBODY), ['Contested, nobody scores', 'Be alone in the light'])
})

test('The panel says where the light goes, and that nobody scores before the first one has landed', () => {
  const { run, says, next, state } = play()
  run(0, { next: id('crown'), go: 43 * TICK })
  assert.equal(next(), 'Crown, 3 s')
  // The light has just left. Whoever is alone in it scores on the way too.
  run(0, { go: 40 * TICK - 1 })
  assert.deepEqual(says(), ['To Crown', 'Empty'])
  run(0, { holder: 1, who: 1 })
  assert.deepEqual(says(), ['Flint scores', '+5 for taking them down'])
  run(0, { from: state.to, left: 40 * TICK, next: -1, go: 100 * TICK, holder: NOBODY, who: NOBODY })
  assert.deepEqual(says(), ['The light is coming', 'No shot counts yet'])
})

test('The panel names the first light only from the start on, when the empty sign over it shows where that is', () => {
  const page = new Page(), w = start([-1], sim), { state } = w.rules, next = page.querySelector('.next')
  const panel = createPanel({ panel: page as never, newsLine: () => () => () => {}, slot: 0, names: ['Me'], colors: ['#888'] })
  Object.assign(state, { from: id('throat'), to: id('throat'), next: -1, go: 0 }); next.className = 'next none'
  const named = (phase: string) => {
    panel.update({ time: 1, dt: 1 / 60, tick: 0, phase, state, targets: [], points: [0], teamPoints: [], self: w.runners[0], runners: w.runners } as unknown as ViewFrame)
    return next.is('none') ? '' : page.querySelector('.next b').textContent
  }
  assert.equal(named('countdown'), '')
  assert.match(named('live'), /^Throat, \d+ s$/)
  assert.ok(!panel.signs[1].hidden, 'the sign over it')
})

test('Whoever is below an empty light reads how to get up, as long as the brass in the floor leads there', () => {
  const { run, says, self } = play(), crown = id('crown'), read = (y: number, more: Record<string, number> = {}, grounded = true) => { Object.assign(self, { y, grounded }); run(0, { next: -1, go: 100 * TICK, holder: NOBODY, who: NOBODY, ...more }); return says()[1] }
  assert.equal(read(0), 'Empty', 'a few steps down into the Dish')
  for (const floor of [0, 4.5]) assert.equal(read(floor, { from: crown, to: crown }), 'Follow the floor arrows')
  assert.equal(read(8.8, {}, false), 'Follow the floor arrows', 'on the way up through the air')
  assert.equal(read(9), 'Empty')
  assert.equal(read(6.4, {}, false), 'Empty', 'a jump down is no floor')
  // The next place is known, and the brass leads there already.
  assert.equal(read(0, { next: id('kiln'), go: 60 * TICK }), 'Empty')
  assert.equal(read(0, { holder: 1, who: 1 }), '+5 for taking them down')
  // The light has just left for the Crown.
  assert.equal(read(0, { from: id('lip'), to: id('dish'), next: crown, go: 41 * TICK - 1 }), 'Empty')
  run(1.1)
  assert.deepEqual(says(), ['To Crown', 'Follow the floor arrows'])
})

test('The sign over the light names the holder while they are in sight, also from close by when others stand in it', () => {
  const { panel, run, rival } = play(), [here] = panel.signs, after = (holder: number, who: number) => { run(0, { holder, who }); return [here.text, !!here.close] }
  assert.deepEqual(after(NOBODY, NOBODY), ['Dish', false])
  assert.deepEqual(after(1, 1), ['Flint', false])
  assert.deepEqual(after(CONTESTED, 1), ['Flint', true])
  assert.deepEqual(after(NOBODY, 1), ['Flint', true])
  assert.deepEqual(after(CONTESTED, 0), ['Dish', false], 'nobody needs a sign over themselves')
  rival.alive = false
  assert.deepEqual(after(CONTESTED, 1), ['Dish', false])
})

test('Whoever the panel offers five points for wears the sign, and among several in the light it stays on them', () => {
  const { panel, run, says } = play(), [here] = panel.signs
  for (const holder of [1, CONTESTED, NOBODY]) {
    run(0.3, { holder, who: 1 })
    assert.match(says()[1]!, /^\+5 for taking (them|Flint) down$/)
    assert.deepEqual([here.text, here.on, here.above, !!here.close, here.hidden], ['Flint', 1, true, holder !== 1, false], `${says()}`)
  }
  for (const holder of [CONTESTED, NOBODY]) {
    run(0.3, { holder, who: NOBODY })
    assert.doesNotMatch(says()[1]!, /\+5/)
    assert.deepEqual([here.text, here.on, here.above], ['Dish', -1, false], 'nobody is worth five')
  }
})

test('The sign sits exactly on the head of a running holder, and only the change from the light to them takes a moment', () => {
  for (const fps of [30, 60, 144]) {
    const { panel, state, self, rival } = play(), [here] = panel.signs
    let time = 100
    const picture = () => { time += 1 / fps; rival.x += 8.1 / fps; panel.update({ time, dt: 1 / fps, tick: time * TICK, phase: 'live', state, targets: [], points: [0, 0], teamPoints: [], self, runners: [self, rival] } as unknown as ViewFrame) }
    const off = () => Math.hypot(here.x - rival.x, here.y - (rival.y + rival.eye + 0.18), here.z - rival.z)
    Object.assign(state, { go: 200 * TICK, holder: NOBODY, who: NOBODY })
    picture()
    const light = { ...here }
    assert.ok(!light.above)
    Object.assign(rival, { x: light.x - 3, y: light.y - 2.6, z: light.z + 1, eye: 1.62 }); Object.assign(state, { holder: 1, who: 1 })
    let before = Infinity
    for (let i = 0; i < Math.ceil(0.15 * fps) + 1; i++) { picture(); assert.ok(here.above && off() <= before, 'it only comes nearer'); if (off()) assert.equal(here.on, -1, 'on its way it belongs to nobody'); if (!i) assert.ok(off() > 2, 'it does not jump'); before = off() }
    // A run, a slide and a jump. No lag, not even in the first picture.
    for (let i = 0; i < fps; i++) { rival.eye = i < fps / 2 ? 1.62 : 0.82; rival.y += i % 9 / 40; picture(); assert.deepEqual([off(), here.on], [0, 1], `${fps} pictures a second`) }
    // Back to the light when they fall.
    rival.alive = false; Object.assign(state, { holder: NOBODY, who: NOBODY })
    for (let i = 0; i < Math.ceil(0.15 * fps) + 1; i++) picture()
    assert.deepEqual([here.x, here.y, here.z, here.above, here.on], [light.x, light.y, light.z, false, -1])
  }
})

test('A handoff straight up belongs to nobody until the sign is over the new holder', () => {
  const { state, self, rival: lower } = play(), upper = createRunner(2, -1), panel = createPanel({ panel: new Page() as never, newsLine: () => () => () => {}, slot: 0, names: ['Me', 'Flint', 'Quench'], colors: ['#888', '#c33', '#3c3'] }), [here] = panel.signs
  Object.assign(lower, { eye: 1.62 }); Object.assign(upper, { alive: true, x: lower.x, y: lower.y + 4, z: lower.z, eye: 1.62 }); Object.assign(state, { go: 200 * TICK })
  let time = 100
  const picture = (who: number) => {
    time += 1 / 60; Object.assign(state, { holder: who, who })
    panel.update({ time, dt: 1 / 60, tick: time * TICK, phase: 'live', state, targets: [], points: [0, 0, 0], teamPoints: [], self, runners: [self, lower, upper] } as unknown as ViewFrame)
    return [here.on, here.y - (upper.y + upper.eye + 0.18)]
  }
  for (let i = 0; i < 20; i++) picture(1)
  assert.equal(picture(1)[0], 1)
  const way = Array.from({ length: 20 }, () => picture(2))
  // It has the place of both on the ground all the way.
  assert.deepEqual([here.x, here.z], [lower.x, lower.z])
  assert.ok(way.filter(([, off]) => off! < -0.01).length > 5 && way.every(([on, off]) => on === 2 ? off === 0 : on === -1))
  assert.equal(way.at(-1)![0], 2)
})

/** The light rests in the Dish with a rival alone in it, on the real map. The player runs north from a start and does not see them yet, but the host sends them already. */
function hidden() {
  const w = start([-1, -1], sim), [self, rival] = w.runners, { state } = w.rules, [x, y, z] = stations.dish.at, asked: number[] = []
  w.step([]); w.step([])
  Object.assign(state, { from: id('dish'), to: id('dish'), left: -100000, next: -1, called: 0, go: 100000 })
  stationNames.forEach((name, i) => Object.assign(state, { ['shut' + i]: name === 'dish' ? 1 : 0, ['turn' + i]: -100000, ['wheel' + i]: 0 }))
  put(w, 1, x, y + 0.02, z); w.step([])
  put(w, 0, 16.8, 4.52, -15.2); Object.assign(self, { vx: 0, vz: -8 })
  assert.equal(state.who, 1)
  assert.ok(visibleSlots(w, self, 200) & 1 << 1 && !w.space.shows(self, rival), 'sent, but not in sight')
  /** The panel as a player with these eyes has it. Pictures are 1/60 s apart. */
  const player = () => {
    const panel = createPanel({ panel: new Page() as never, newsLine: () => () => () => {}, slot: 0, names: ['Me', 'Flint'], colors: ['#888', '#c33'] })
    let time = 40
    return (runners = [self, rival]) => {
      panel.update({ time: time += 1 / 60, dt: 1 / 60, tick: w.tick, phase: 'live', state, targets: [], points: [0, 0], teamPoints: [], self, runners, sees: (r: typeof self) => { asked.push(r.slot); return w.space.shows(self, r) } } as unknown as ViewFrame)
      const { x, y, z, text, icon, above, close } = panel.signs[0]
      return { x, y, z, text, icon: !!icon, above, close }
    }
  }
  return { w, self, rival, state, asked, player }
}

test('A holder behind a corner has no sign, also when the host already sends them', () => {
  const { w, self, rival, state, asked, player } = hidden(), picture = player(), light = picture([self])
  assert.deepEqual([light.text, light.icon, light.above], ['Dish', false, false])
  for (let i = 0; i < 30; i++) assert.deepEqual(picture(), light, 'nothing tells that they are near')
  // In sight at once, and over their head after the short swap.
  put(w, 0, 16.8, 4.52, -23.7)
  assert.ok(w.space.shows(self, rival))
  const first = picture()
  assert.deepEqual([first.text, first.icon, first.above], ['Flint', true, true])
  for (let i = 0; i < 12; i++) picture()
  assert.deepEqual([picture().x, picture().z], [rival.x, rival.z])
  // One question for each picture, and none without a holder.
  asked.length = 0; picture()
  assert.deepEqual(asked, [1])
  Object.assign(state, { holder: NOBODY, who: NOBODY }); asked.length = 0; picture()
  assert.deepEqual(asked, [])
})

test('A holder who crouches behind something low has no sign, although one who stands there has', () => {
  const { w, self, rival, player } = hidden(), picture = player()
  put(w, 0, 16.8, 4.52, -23.7); Object.assign(self, { vx: -8, vz: 0 })
  assert.ok(w.space.shows(self, rival) && picture().above)
  Object.assign(rival, { low: true, eye: body.eyeLow })
  assert.ok(visibleSlots(w, self, 200) & 1 << 1, 'still sent')
  assert.deepEqual([picture().text, picture().above], ['Dish', false])
})

test('A holder who gets out of sight loses the sign at once, and its way back to the light follows nobody', () => {
  const { w, self, rival, player } = hidden(), one = player(), two = player(), light = one([self])
  put(w, 0, 16.8, 4.52, -23.7)
  for (let i = 0; i < 20; i++) { one(); two() }
  const before = one()
  assert.ok(before.above)
  put(w, 0, 16.8, 4.52, -15.2)
  const from = { ...rival }, ways = [one, two].map((picture, run) => Array.from({ length: 12 }, (_, i) => {
    // The second one runs on behind the wall meanwhile.
    Object.assign(rival, { x: from.x + run * i * 0.1, z: from.z })
    assert.ok(!w.space.shows(self, rival))
    return picture()
  }))
  assert.deepEqual(ways[0], ways[1])
  for (const { text, icon, above } of ways[0]) assert.deepEqual([text, icon, above], ['Dish', false, false], 'from the first picture on')
  assert.ok(Math.hypot(ways[0][0].x - before.x, ways[0][0].y - before.y, ways[0][0].z - before.z) < 0.9, 'it does not jump')
  assert.deepEqual(ways[0].at(-1), light)
  // Back and forth at the edge of the wall it goes softly between both places.
  let last = one(), most = 0
  for (let i = 0; i < 40; i++) {
    put(w, 0, 16.8, 4.52, i % 3 ? -15.2 : -23.7)
    const now = one()
    most = Math.max(most, Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z)); last = now
  }
  assert.ok(most < 0.9, String(most))
})

test('Letters in the signs stand for places, never for a person', () => {
  const { panel, run, rival } = play(), [here, there] = panel.signs, lettered = () => [here, there].filter(sign => !sign.hidden && !sign.icon).map(sign => sign.text)
  run(0, { next: id('throat'), go: 45 * TICK })
  assert.deepEqual(lettered(), ['Dish', 'Throat'])
  for (const holder of [1, CONTESTED, NOBODY]) {
    run(0, { holder, who: 1 })
    assert.equal(here.text, 'Flint')
    assert.deepEqual(lettered(), ['Throat'])
  }
  rival.alive = false
  run(0)
  assert.deepEqual(lettered(), ['Dish', 'Throat'], 'the letter is back with the place')
})

test('The signs of the light know the floor of their place, and none that rides on a runner does', () => {
  const { panel, run, rival } = play(), [here, there, mark] = panel.signs
  for (const name of stationNames) {
    run(0, { from: id(name), to: id(name), next: id(name === 'crown' ? 'dish' : 'crown'), go: 45 * TICK, holder: NOBODY, who: NOBODY })
    assert.deepEqual([here.ground, there.ground], [stations[name].at[1], stations[name === 'crown' ? 'dish' : 'crown'].at[1]])
  }
  run(0, { holder: 1, who: 1 })
  assert.ok(here.above && here.ground === undefined, 'on a runner')
  rival.alive = false
  run(0)
  assert.equal(here.ground, stations.throat.at[1])
  assert.equal(mark.ground, undefined, 'a wheel is on the own floor')
})

test('A wheel in front wears the mark, for a moment, once per life', () => {
  const { at, run, mark, self } = play()
  assert.equal(run(1), false)
  at('kiln', 7)
  assert.equal(run(), true)
  assert.deepEqual([mark.text, mark.close, mark.x, mark.z], ['Call light', true, stations.kiln.wheel.at[0], stations.kiln.wheel.at[2]])
  assert.equal(run(7.5), true)
  assert.equal(run(1), false)
  at('crown', 5)
  assert.equal(run(1), false)
  self.alive = false; run(1); self.alive = true
  assert.equal(run(), true)
  at('crown', 15)
  assert.equal(run(), false, 'walked on')
})

test('Only a wheel that would really bring the light now', () => {
  const now = (change: (all: ReturnType<typeof play>) => void) => { const all = play(); all.at('kiln', 5); change(all); return all.run(1) }
  assert.equal(now(() => {}), true)
  assert.equal(now(({ state }) => { state.called = 1 }), false, 'somebody called already')
  assert.equal(now(({ state }) => { state.wheel3 = 60 * TICK }), stationNames[3] !== 'kiln', 'the wheel rests')
  assert.equal(now(({ state }) => { state.next = id('kiln') }), false, 'it goes there anyway')
  assert.equal(now(({ state }) => { state.to = id('kiln') }), false, 'it is there')
  assert.equal(now(({ state }) => { state.holder = state.who = 0 }), false, 'the holder wants it to stay')
  assert.equal(now(({ state }) => { Object.assign(state, { from: state.to, left: 38 * TICK }) }), clock.fall < 2 * TICK, 'the first light is on its way')
  assert.equal(now(({ self }) => { self.ramWait = 2 * TICK }), false, 'the Ram is not back')
  assert.equal(now(({ at }) => at('kiln', 5, Math.PI / 2)), false, 'it is not in front')
  assert.equal(now(({ self }) => { self.y += 4.5 }), false, 'it is on another floor')
  assert.equal(now(({ at, self }) => { at('kiln', -5); self.yaw += Math.PI / ANGLE }), false, 'its wall stands between')
})

test('Whoever called the light once knows the wheels', () => {
  const { at, run, call, self } = play()
  at('kiln', 5)
  assert.equal(run(1), true)
  call(1)
  assert.equal(run(), true, 'somebody else did')
  call(0)
  assert.equal(run(), false)
  self.alive = false; run(1); self.alive = true
  assert.equal(run(1), false)
})

test('Whoever saw the mark three times is left alone', () => {
  const { at, run, self } = play()
  at('kiln', 5)
  const seen = Array.from({ length: 5 }, () => { const on = run(1); self.alive = false; run(1); self.alive = true; return on })
  assert.deepEqual(seen, [true, true, true, false, false])
})

/** A match on the real rules with the panel of the first of three players. Words whose name fits `lose` do not arrive, and `late` brings the first of them. */
function listen() {
  const w = start([-1, -1, -1], sim), { state, points } = w.rules, names = ['Me', 'Flint', 'Mika'], plates: Record<string, { text: string; until: number }> = {}
  const page = new Page(), panel = createPanel({ panel: page as never, slot: 0, names, colors: ['#888', '#c33', '#3c3'], newsLine: () => (text, about = -1) => {
    const plate = plates[news(text, 0, names, about).side] = { text, until: w.tick + 2.8 * TICK }
    return () => { plate.until = 0 }
  } })
  const kept: GameEvent[] = [], frame = () => ({ time: w.tick / TICK, dt: 1 / TICK, tick: w.tick, phase: w.overAt ? 'over' : 'live', state, targets: [], points, teamPoints: [], self: w.runners[0], runners: w.runners }) as unknown as ViewFrame
  // As the client does it: first what happened, then how things stand.
  const read = () => { panel.update(frame()); return Object.values(plates).filter(plate => plate.until > w.tick).map(plate => plate.text) }
  const hear = (lose = /^$/) => { for (const e of w.events) if (e.type === 'map') if (lose.test(e.name)) kept.push(e); else panel.event(e, frame()); w.events = []; return read() }
  const on = (steps: number, lose?: RegExp) => { for (let i = 0; i < steps; i++) { w.step([]); hear(lose) } return read() }
  const late = (name: string) => { panel.event(kept.find(e => e.type === 'map' && e.name === name)!, frame()); return read() }
  const clear = () => { for (const plate of Object.values(plates)) plate.until = 0 }
  on(2)
  // The light rests in the Dish, nobody is in it, and every wheel answers.
  Object.assign(state, { from: id('dish'), to: id('dish'), left: -100000, next: -1, called: 0, go: 100000 })
  stationNames.forEach((name, i) => Object.assign(state, { ['shut' + i]: name === 'dish' ? 1 : 0, ['turn' + i]: -100000, ['wheel' + i]: 0 }))
  w.runners.forEach((_, i) => put(w, i, 16.8, 4.52, -15.2 + i))
  read(); clear()
  const call = (slot: number, name: StationName) => { w.rules.rammed!(id(name), w.runners[slot]!, w); return hear() }
  /** What the panel says about the next light. */
  const next = () => page.querySelector('.next').is('none') ? '' : page.querySelector('.next b').textContent
  return { w, state, points, on, hear, late, call, next, clear }
}
const delays = [0.3, 1, 3]

test('A call has no line of its own, for the panel names the next light in the same picture', () => {
  for (const [slot, name] of [[0, 'kiln'], [1, 'throat']] as const) {
    const { call, next } = listen()
    assert.equal(next(), '')
    assert.deepEqual(call(slot, name), [])
    assert.match(next(), new RegExp(`^${name}, \\d+ s$`, 'i'))
  }
})

test('Fewer points never replace more of the same runner, however late they come', () => {
  for (const delay of delays) {
    const { points, on, late, clear } = listen()
    points[1] = 50; on(1, /last/)
    points[1] = 54; on(delay * TICK / 2)
    assert.deepEqual(late('last'), ['Flint reached 50 points'], 'nothing newer has been said about them')
    points[1] = 55
    assert.deepEqual(on(delay * TICK / 2), ['Flint reached 55 points'])
    assert.deepEqual(late('last'), ['Flint reached 55 points'], `${delay} s late`)
    clear()
    assert.deepEqual(late('last'), [])
  }
})

test('After the end no word speaks of what is still to come, and whoever took the holder down reads what it brought', () => {
  for (const delay of delays) {
    const one = listen()
    one.state.end = one.w.tick + 1; one.points[1] = one.points[2] = 50
    assert.deepEqual(one.on(2, /last/), ['Take the lead to win'])
    one.points[1]++
    assert.deepEqual(one.on(1), [], 'the line goes with the end')
    assert.ok(one.w.overAt)
    one.on(delay * TICK)
    assert.deepEqual(one.late('last'), [], `${delay} s late`)

    const two = listen()
    two.state.end = two.w.tick + 1; two.on(2, /overtime/)
    assert.deepEqual(two.late('overtime'), ['Take the lead to win'], 'while it lasts')
    two.clear()
    // This decides the match.
    two.state.who = 1
    two.w.rules.died!(two.w.runners[1]!, two.w.runners[0]!, two.w)
    two.hear(/down/); two.on(delay * TICK)
    assert.ok(two.w.overAt)
    assert.deepEqual(two.late('overtime'), [], `${delay} s late`)
    assert.deepEqual(two.late('down'), ['Holder down, +5'])
  }
})
