// The edge of the picture says what a hit took: the shield or the health. It has to be seen, and nobody may take one for the other.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import { style } from '../../src/hud/style.ts'
import type { Frame } from '../../src/net/client.ts'
import { createRunner } from '../../src/sim/runner.ts'
import type { GameEvent } from '../../src/sim/types.ts'
import { Page } from './page.ts'

type Fade = { frames: { opacity: number; offset?: number }[]; time: { duration: number; easing?: string } | number }

/** A display with an edge that writes down its fades, and who is hit. */
function hits(motion: boolean) {
  const root = new Page(), slots = ['Me', 'Rival'].map(name => ({ id: name, name, team: -1, bot: false })), fades: (Fade & { over: boolean })[] = []
  const hud = createHud(root as never, { slots: slots as never, self: 0, colors: ['#888', '#c33'], teamNames: [], preferences: readPreferences({ motion }), sound: true }), rim = root.all('rim')[0]!
  Object.assign(rim, { animate: (frames: Fade['frames'], time: Fade['time']) => { const one = { frames, time, over: false }; fades.push(one); return { cancel() { one.over = true } } } })
  const runners = [0, 1].map(slot => Object.assign(createRunner(slot, -1), { alive: true, z: slot * 5 }))
  const frame = { self: runners[0], runners, time: 1, tick: 1, liveFrom: 0, overAt: 0, outcome: null, phase: 'live', authorityAlive: true, projectiles: [], items: [], space: { sees: () => true, level: {} }, state: {}, targets: [], points: [0, 0], teamPoints: [],
    tally: runners.map(() => ({ kills: 0, deaths: 0, damage: 0, points: 0 })), events: [], cues: [], net: { rttMs: 0, pending: 0, loss: 0 } } as unknown as Frame
  return {
    rim, fades, root, draw: () => hud.update(frame, 0, false, { fps: 60, backend: '', picture: true }),
    tell(e: object) { hud.event({ slot: 0, ...e } as GameEvent, { ...frame, time: 1 }) },
    hit(fields: object) { hud.event({ type: 'hit', tick: 1, slot: 0, attacker: 1, cause: 'riveter', amount: 16, shield: false, broke: false, head: false, x: 0, y: 1, z: 0, ...fields } as GameEvent, { self: runners[0], runners, time: 1 } as unknown as Frame) },
  }
}
/** What the edge does when somebody is hit once. */
function edge(fields: object, motion = true) {
  const { rim, fades, hit } = hits(motion)
  hit(fields)
  assert.equal(fades.length, 1)
  const { frames, time } = fades[0]!
  return { frames, time, held: rim.is('held'), broke: rim.is('broke'), wet: rim.is('wet') }
}

test('a hit on the shield is as strong at the edge as one on the health, and no longer', () => {
  for (const amount of [6.5, 16, 40, 100]) {
    const shield = edge({ amount, shield: true }), health = edge({ amount })
    assert.deepEqual([shield.held, health.held], [true, false])
    assert.deepEqual({ frames: shield.frames, time: shield.time }, { frames: health.frames, time: health.time }, `${amount} damage`)
  }
  assert.ok(Math.abs(edge({ amount: 16 }).frames[0]!.opacity - (0.2 + 16 / 110)) < 1e-9, 'the red one is as it was')
})

test('cold water shows as before', () => {
  for (const shield of [true, false]) {
    const { frames, time, wet } = edge({ cause: 'water', shield })
    assert.ok(wet && frames[0]!.opacity === 0.7 && frames.length === 2)
    assert.deepEqual(time, { duration: 900, easing: 'ease-out' })
  }
})

test('the break of the own shield has an edge of its own, longer than any hit, and the rest of its blast does not take it away', () => {
  const broke = edge({ broke: true, through: 5 })
  assert.deepEqual([broke.broke, broke.held, broke.wet], [true, false, false])
  assert.ok((broke.time as { duration: number }).duration > (edge({ amount: 100 }).time as { duration: number }).duration)
  const { rim, fades, hit } = hits(true)
  for (let i = 0; i < 3; i++) hit({ broke: i === 1, shield: i < 1 })
  assert.deepEqual(fades.map(one => one.over), [true, false])
  hit({ tick: 2 }); hit({ tick: 5 })
  assert.deepEqual([rim.is('broke'), fades.length, fades[1]!.over], [true, 2, false], 'its pieces land in several steps')
  hit({ tick: 3, attacker: -1, cause: 'machine' })
  assert.deepEqual([rim.is('broke'), fades.length], [true, 2], 'nor does anything else in that moment')
  hit({ tick: 17 })
  assert.deepEqual([rim.is('broke'), rim.is('held'), fades.length], [false, false, 3], 'the next shot is red')
  assert.equal(edge({ cause: 'water', broke: true }).broke, false)
})

test('the newest hit by the step of the host is at the edge, whatever comes in which order, and older ones only count', () => {
  const { rim, fades, root, hit, tell } = hits(true)
  // Two shots of the Riveter into what is left of a shield, and the word of the first comes last.
  hit({ tick: 116, broke: true }); hit({ tick: 100, shield: true })
  assert.deepEqual([rim.is('broke'), rim.is('held'), fades.length, fades[0]!.over], [true, false, 1, false])
  hit({ tick: 132 }); hit({ tick: 116, broke: true })
  assert.deepEqual([rim.is('broke'), fades.length], [false, 2], 'red stays')
  hit({ tick: 125, cause: 'water', attacker: -1 })
  assert.deepEqual([rim.is('wet'), fades.length], [false, 2])
  tell({ type: 'spawn', tick: 400, yaw: 0 }); hit({ tick: 390 })
  assert.equal(fades.length, 2, 'a hit of the last life')
  tell({ type: 'pickup', tick: 420, item: 1, kind: 'plate' }); const text = root.all('taken')[0]!.textContent
  tell({ type: 'pickup', tick: 410, item: 0, kind: 'charges' })
  assert.ok(text); assert.equal(root.all('taken')[0]!.textContent, text)
  const praise = (tick: number, run: number) => { tell({ type: 'death', tick, slot: 1, attacker: 0, cause: 'riveter', vx: 0, vy: 0, vz: 0, feat: null, run }); return root.all('notice')[0]!.children.at(-1)?.textContent }
  const most = praise(500, 3)
  assert.ok(most); assert.equal(praise(490, 2), most)
})

test('the same hits end in the same edge in every order of their word, and a break wins over the hits around it', () => {
  const orders = <T>(all: T[]): T[][] => all.length < 2 ? [all] : all.flatMap((one, i) => orders([...all.slice(0, i), ...all.slice(i + 1)]).map(rest => [one, ...rest]))
  const piece = { attacker: 1, cause: 'breaker', amount: 18 }, other = { attacker: 2, cause: 'riveter', amount: 15 }
  for (const [news, look] of [
    [[{ ...piece, tick: 67, shield: true }, { ...piece, tick: 67, broke: true }, { ...piece, tick: 67 }, { ...piece, tick: 68 }], 'broke'],
    [[{ ...piece, tick: 67, broke: true }, { ...other, tick: 66, shield: true }, { ...other, tick: 70 }], 'broke'],
    [[{ ...piece, tick: 67, broke: true }, { ...piece, tick: 68 }, { ...other, tick: 84 }], 'red'],
    [[{ ...piece, tick: 67, shield: true }, { ...other, tick: 84, broke: true }, { ...piece, tick: 90, cause: 'water', attacker: -1 }], 'broke'],
  ] as const) for (const order of orders<object>([...news])) {
    const { rim, hit } = hits(true)
    for (const one of order) hit(one)
    assert.equal(['broke', 'held', 'wet'].find(name => rim.is(name)) ?? 'red', look, JSON.stringify(order))
  }
})

test('of two kills in one step the later one of the row is praised, whichever is told first', () => {
  const said = [[2, 3], [3, 2]].map(runs => {
    const { root, tell } = hits(true)
    for (const run of runs) tell({ type: 'death', tick: 500, slot: 1, attacker: 0, cause: 'charge', vx: 0, vy: 0, vz: 0, feat: null, run })
    return root.all('notice')[0]!.children.at(-1)?.textContent
  })
  assert.deepEqual(said, ['Triple', 'Triple'])
})

test('with reduced motion it keeps one tone while the hits of a Riveter go on, and the red one is as it was', () => {
  const { frames, time } = edge({ shield: true }, false), wait = 1000 * 0.1333
  assert.equal(typeof time, 'number')
  assert.equal(frames[0]!.opacity, frames[1]!.opacity)
  assert.ok(frames[1]!.offset! * Number(time) > wait * 2, 'one that is lost makes no gap')
  assert.equal(frames[2]!.opacity, 0)
  const red = edge({}, false)
  assert.deepEqual({ frames: red.frames, time: red.time }, { frames: edge({}).frames, time: edge({}).time })
})

test('only the last hit is at the edge, so no rest of a longer fade comes back in its colour', () => {
  for (const motion of [true, false]) for (const [first, then] of [[{ shield: true }, {}], [{}, { shield: true }], [{ cause: 'water' }, {}], [{ shield: true }, { cause: 'water' }], [{ shield: true }, { shield: true }]]) {
    const { rim, fades, hit } = hits(motion)
    hit(first!); hit({ tick: 2, ...then })
    assert.deepEqual(fades.map(one => one.over), [true, false], JSON.stringify([motion, first, then]))
    assert.equal(rim.is('held'), 'shield' in then!)
  }
})

// Colours. A picture is mixed in the values of the screen, as the browser does. Then it goes into linear light, through the eye, and into CIELAB, where a step of 2 or 3 is just seen.
type Three = [number, number, number]
const linear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
const through = (m: number[], [r, g, b]: Three) => [0, 3, 6].map(i => m[i]! * r + m[i + 1]! * g + m[i + 2]! * b) as Three
/** Machado, Oliveira and Fernandes 2009: eyes without the red cone, without the green one, and without the blue one. */
const eyes: Record<string, number[]> = {
  usual: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  'no red cone': [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  'no green cone': [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  'no blue cone': [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
}
function lab(color: Three, eye: number[]): Three {
  const seen = through(eye, color.map(linear) as Three).map(v => Math.max(0, Math.min(1, v))) as Three
  const [x, y, z] = through([0.4124, 0.3576, 0.1805, 0.2126, 0.7152, 0.0722, 0.0193, 0.1192, 0.9505], seen).map((v, i) => { const t = v / [0.9505, 1, 1.089][i]!; return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116 }) as Three
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
const apart = (a: Three, b: Three, eye: number[]) => { const p = lab(a, eye), q = lab(b, eye); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) }
const found = (rule: RegExp) => { const [, r, g, b, alpha] = rule.exec(style)!.map(Number); return { color: [r, g, b] as Three, alpha: alpha! } }
const red = found(/\.rim \{ --red: rgba\((\d+),(\d+),(\d+),([.\d]+)\);/), blue = found(/\.rim\.held \{ --red: rgba\((\d+),(\d+),(\d+),([.\d]+)\) \}/)
const grounds: Record<string, Three> = { 'pale floor in the sun': [215, 205, 185], 'wet concrete': [130, 126, 118], 'dark room': [20, 22, 24] }

test('the edge of the shield is seen as well as the red one, and no eye takes one for the other', t => {
  assert.equal(blue.alpha, red.alpha, 'the same strength, and only the colour differs, so it is as large')
  for (const [place, ground] of Object.entries(grounds)) for (const [name, eye] of Object.entries(eyes)) {
    // At the very edge, in the first picture after a hit of the Riveter.
    const shown = ({ color, alpha }: typeof red) => ground.map((v, i) => v + (color[i]! - v) * alpha * (0.2 + 16 / 110)) as Three
    const shield = apart(shown(blue), ground, eye), health = apart(shown(red), ground, eye), between = apart(shown(blue), shown(red), eye)
    t.diagnostic(`${place}, ${name}: shield ${shield.toFixed(1)}, health ${health.toFixed(1)}, between them ${between.toFixed(1)}`)
    // Whoever lacks the blue cone sees red as everybody does.
    assert.ok(between > 12, `${place}, ${name}: only ${between.toFixed(1)} between them`)
    if (name === 'usual') assert.ok(shield > health * 0.8 && shield > 10, `${place}: ${shield.toFixed(1)} for the shield, ${health.toFixed(1)} for the health`)
  }
})

test('The first picture shows a break once, for the browser to get ready and too faint for anybody to see', () => {
  const { rim, fades, root, draw, hit } = hits(true), shards = root.all('shard'), seen: number[] = []
  assert.equal(shards.length, 5)
  for (const node of shards) Object.assign(node, { animate: (frames: Fade['frames']) => { seen.push(...frames.map(one => one.opacity)) } })
  draw(); draw()
  assert.equal(fades.length, 1)
  assert.ok(rim.is('broke') && fades[0]!.frames.every(one => one.opacity <= 0.01))
  assert.equal(seen.length, 15)
  assert.ok(seen.every(opacity => opacity <= 0.01))
  hit({ broke: true })
  assert.equal(fades[1]!.frames[0]!.opacity, 1)
})

test('The edge of a break is softer in a calm picture', () => {
  const [calm, full] = [false, true].map(motion => edge({ broke: true }, motion).frames[0]!.opacity)
  assert.ok(calm! > 0.4 && calm! < 0.7 && full === 1)
})
