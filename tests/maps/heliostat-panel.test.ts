// What the panel of Heliostat says to a player, and which wheel it marks.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Sign, ViewFrame } from '../../src/map/view.ts'
import { ANGLE } from '../../src/sim/math.ts'
import { createRunner } from '../../src/sim/runner.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { createPanel } from '../../maps/heliostat/panel.ts'
import { stationNames, stations, type StationName } from '../../maps/heliostat/plan.ts'
import { CONTESTED, NOBODY, clock } from '../../maps/heliostat/sim.ts'
import { Page } from '../client/page.ts'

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
  /** Plays on. Returns whether a wheel wears the mark. */
  function run(seconds = 0, more: Record<string, number> = {}) {
    Object.assign(state, more)
    for (let i = 0; i < Math.max(1, seconds * 60); i++) {
      time += 1 / 60
      panel.update({ time, dt: 1 / 60, tick: time * TICK, phase: 'live', state, targets: [], points: [0, 0], teamPoints: [], self, runners: [self, rival] } as unknown as ViewFrame)
    }
    return !mark.hidden
  }
  const call = (slot: number) => panel.event({ tick: 0, slot, type: 'map', name: 'call', value: id('kiln'), x: 0, y: 0, z: 0 })
  return { panel, state, self, mark, at, run, call, rival, says: () => ['.where', '.who'].map(at => ['i', 'b', '.after'].map(name => box.querySelector(at + ' ' + name).textContent).join('')), next: () => box.querySelector('.next b').textContent, color: () => box.querySelector('.who').style.color }
}

test('The panel says who scores, and what taking the holder down brings', () => {
  const { run, says, color } = play(), after = (holder: number, who: number) => { run(0, { holder, who }); return says() }
  assert.deepEqual(after(NOBODY, NOBODY), ['Dish', 'Empty'])
  assert.deepEqual(after(0, 0), ['You score', 'Stay alone in the light'])
  assert.deepEqual(after(CONTESTED, 0), ['Contested, nobody scores', '+5 for taking you down'])
  assert.deepEqual(after(NOBODY, 0), ['Dish', '+5 for taking you down'])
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
  assert.deepEqual(says(), ['On its way', 'No harm yet'])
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
    for (let i = 0; i < Math.ceil(0.15 * fps) + 1; i++) { picture(); assert.ok(here.above && off() <= before, 'it only comes nearer'); if (!i) assert.ok(off() > 2, 'it does not jump'); before = off() }
    // A run, a slide and a jump. No lag, not even in the first picture.
    for (let i = 0; i < fps; i++) { rival.eye = i < fps / 2 ? 1.62 : 0.82; rival.y += i % 9 / 40; picture(); assert.equal(off(), 0, `${fps} pictures a second`) }
    // Back to the light when they fall.
    rival.alive = false; Object.assign(state, { holder: NOBODY, who: NOBODY })
    for (let i = 0; i < Math.ceil(0.15 * fps) + 1; i++) picture()
    assert.deepEqual([here.x, here.y, here.z, here.above], [light.x, light.y, light.z, false])
  }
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
