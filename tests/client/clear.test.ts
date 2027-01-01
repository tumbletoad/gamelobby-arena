// Around the crosshair only the small core of a full sign is filled, over a rival in sight nothing is, and no word stands in either place. At the edges and at the start each thing has its room or its time.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPreferences } from '../../src/client/preferences.ts'
import { createHud } from '../../src/hud/index.ts'
import { air, createSigns, lift, place, project } from '../../src/hud/signs.ts'
import { style } from '../../src/hud/style.ts'
import { LevelBuilder } from '../../src/map/build.ts'
import type { Frame } from '../../src/net/client.ts'
import { createRunner } from '../../src/sim/runner.ts'
import type { Runner } from '../../src/sim/types.ts'
import { Space } from '../../src/sim/space.ts'
import { body } from '../../src/sim/tuning.ts'
import { Page, resized } from './page.ts'

const fov = 100 * Math.PI / 180, size = 1 / (Math.tan(fov / 2) * 9 / 16)
type At = { x: number; y: number; z: number }
/** Looks from the start so that a point lies so far beside the crosshair, in half screen heights, and at the height of the eyes. */
const look = ({ x, z }: At, aside: number) => ({ x: 0, y: body.eye, z: 0, yaw: Math.atan2(-x, -z) + Math.atan(aside / size), pitch: 0, roll: 0, fov, zoom: 1 })
const sign = { x: 0, y: body.eye, z: -30, color: '#fff', full: true, text: 'Crown' }
/** How the last sign of a page looks. */
const looks = (root: Page) => { const node = root.all('sign').at(-1)!; return { light: Number(node.style.opacity), thin: node.is('thin'), named: node.is('named') } }
/** Where a sign lies, in pixels from the middle, `y` downward. */
const lies = (node: Page) => { const [, x, y] = /translate\((.*)px,(.*)px\)/.exec(node.style.transform)!.map(Number) as [number, number, number]; return { x, y } }

/** Looks along -z. A wall stands to the left, and a pool begins at the right. */
const space = (() => {
  const b = new LevelBuilder()
  b.box([-60, -1, -60], [60, 0, 60])
  b.box([-30, 0, -6], [-2, 9, -5], { name: 'wall' })
  b.water('pool', [6, 0, -20], [20, 6, -4])
  const space = new Space(b.finish(-20))
  space.machine.water[0] = 3
  return space
})()
const open = { x: 0, y: 0, z: -12 }, behind = { x: -14, y: 0, z: -12 }

test('around the crosshair a sign is a faint outline without a word, and at the border it does not blink', () => {
  const root = new Page(), draw = createSigns(root as never, new Page() as never, [])
  let time = 0
  const at = (aside: number, close = false) => { draw([sign], look(sign, aside), time += 1 / 60, true, close); return looks(root) }
  for (const aside of [0, 0.1, -0.19]) assert.deepEqual(at(aside), { light: 0.5, thin: true, named: false }, `${aside} beside it`)
  for (const aside of [0.25, -0.4]) assert.deepEqual(at(aside), { light: 0.82, thin: false, named: true }, `${aside} beside it`)
  for (const from of [0, 0.3]) {
    const { thin } = at(from)
    for (let i = 0; i < 200; i++) assert.equal(at(0.215 + 0.012 * Math.sin(i * 0.9)).thin, thin)
  }
  // After a death nobody aims, and the sign says who did it.
  assert.deepEqual(at(0, true), { light: 0.82, thin: false, named: true })
})

/** A sign on a part of somebody, `up` in parts of the height of their eyes, a third of the picture beside the crosshair. */
function over(where: At, { up = 0.72, team = 1, own = 0, more = {}, above = false, close = false, on = 1, beside = 0, others = [] as object[] } = {}) {
  const self = Object.assign(createRunner(0, own), { alive: true }), other = Object.assign(createRunner(1, team), where, { alive: true }, more)
  const root = new Page(), draw = createSigns(root as never, new Page() as never, []), frame = { self, runners: [self, other, ...others.map((at, i) => Object.assign(createRunner(2 + i, team), { alive: true }, at))], time: 1, space }
  // On them, or twice as far away as they are, in the same direction.
  const mark = above ? { ...sign, x: where.x, y: where.y + other.eye + 0.18, z: where.z, above, close, on } : { ...sign, x: where.x * 2 + beside, y: body.eye + 2 * (where.y + other.eye * up - body.eye), z: where.z * 2, close }
  draw([mark], look(where, 0.35), 1, true, false, [], 0, frame)
  return looks(root)
}
const stays = { light: 0.82, thin: false, named: true }

test('over the head, the chest and the legs of a rival in sight a sign is gone', () => {
  for (const up of [1, 0.72, 0.36]) assert.equal(over(open, { up }).light, 0, `${up} of the height of the eyes`)
  assert.equal(over(open, { team: -1, own: -1 }).light, 0, 'where everybody is alone')
  assert.equal(over({ x: 10, y: 3, z: -12 }).light, 0, 'over the water')
  assert.deepEqual(over(open, { beside: -2 }), stays, 'a metre beside them')
})

test('a sign tells of nobody whom the own eyes do not see, and no friend and no fallen one changes it', () => {
  for (const up of [1, 0.72, 0.36]) {
    assert.deepEqual(over(behind, { up }), stays, 'behind a wall')
    assert.deepEqual(over({ x: 10, y: 0, z: -12 }, { up }), stays, 'under water')
  }
  assert.deepEqual(over(open, { team: 0 }), stays, 'a friend')
  assert.deepEqual(over(open, { more: { alive: false } }), stays, 'a fallen one')
})

test('the sign on somebody stays over them, and goes for another rival in sight behind it', () => {
  assert.deepEqual(over(open, { above: true }), stays, 'nobody else')
  // Their chest is right behind the middle of the sign, twice as far away.
  const y = body.eye + 2 * (0.18 + air) + lift * 0.031 * 24 / size - 0.72 * body.eye
  assert.equal(over(open, { above: true, others: [{ x: 0, y, z: -24 }] }).light, 0)
  assert.deepEqual(over(open, { above: true, others: [{ x: 5, y, z: -24 }] }), stays, 'five metres beside it')
  assert.deepEqual(over(open, { above: true, others: [{ x: 0, y, z: -24, alive: false }] }), stays, 'a fallen one')
})

test('the sign that tells one of several apart keeps its outline while another rival is behind it, and on its way to them it goes as any other', () => {
  // Their legs are right behind the middle of the sign, twice as far away.
  const y = body.eye + 2 * (0.18 + air) + lift * 0.031 * 24 / size - 0.36 * body.eye, others = [{ x: 0, y, z: -24 }]
  assert.deepEqual(over(open, { above: true, close: true }), stays, 'nobody else')
  assert.deepEqual(over(open, { above: true, close: true, others }), { light: 0.5, thin: true, named: false })
  assert.equal(over(open, { above: true, close: true, on: -1, others }).light, 0, 'it belongs to nobody yet')
  assert.equal(over(open, { close: true }).light, 0, 'the sign of a place')
})

test('of two in the light the outline on the one goes at once while the head of the other is inside it, and stays when they are a step apart', () => {
  // Their eyes are right behind the middle of the sign, twice as far away.
  const y = 2 * (0.18 + air) + lift * 0.031 * 24 / size, outline = { light: 0.5, thin: true, named: false }
  const beside = (x: number, more = {}) => over(open, { above: true, close: true, others: [{ x, y, z: -24, ...more }] })
  for (const x of [0, 0.3, -0.3]) assert.equal(beside(x).light, 0, `${x} m beside it`)
  for (const x of [0.8, -0.8]) assert.deepEqual(beside(x), outline, `${x} m beside it`)
  assert.deepEqual(beside(0, { alive: false }), stays, 'a fallen one')

  // While the other one sways at its edge it does not flicker, and it comes back once, a third of a second after them.
  const [self, holder, other] = [0, 1, 2].map(slot => Object.assign(createRunner(slot, +(slot > 0)), { alive: true })) as [Runner, Runner, Runner]
  Object.assign(holder, open); Object.assign(other, { y, z: -24 })
  const root = new Page(), draw = createSigns(root as never, new Page() as never, []), frame = { self, runners: [self, holder, other], time: 1, space }, lights: number[] = []
  for (let i = 0; i < 180; i++) {
    other.x = i < 120 ? 0.56 + 0.1 * Math.sin(i * 0.9) : 0.8; frame.time = 1 + i / 60
    draw([{ ...sign, ...open, y: holder.eye + 0.18, above: true, close: true, on: 1 }], look(open, 0.35), frame.time, true, false, [], 0, frame)
    lights.push(looks(root).light)
  }
  const first = lights.indexOf(0), back = lights.indexOf(0.5, first)
  assert.ok(first >= 0 && first < 8 && back > 128 && back < 141, `gone in picture ${first}, back in ${back}`)
  assert.ok(lights.every((light, i) => light === (i < first || i >= back ? 0.5 : 0)), lights.join(' '))
})

test('a sign that the map takes away goes at once, core and all, and one that comes back fades in', () => {
  const root = new Page(), draw = createSigns(root as never, new Page() as never, []), gone = () => root.all('sign').at(-1)!.is('gone')
  draw([sign], look(sign, 0.1), 1, true)
  assert.deepEqual([looks(root), gone()], [{ light: 0.5, thin: true, named: false }, false])
  draw([{ ...sign, hidden: true }], look(sign, 0.1), 1.1, true)
  assert.deepEqual([looks(root).light, gone()], [0, true])
  draw([sign], look(sign, 0.1), 1.2, true)
  assert.deepEqual([looks(root).light, gone()], [0.5, false])
})

test('of two who stand right above each other the sign overlooks only the one who wears it', () => {
  // The chest of the other one is right behind the middle of the sign.
  const high = 0.18 + air + lift * 0.031 * 12 / size + 0.28 * body.eye
  for (const [wearer, other] of [[1, 2], [2, 1]] as const) for (const alive of [true, false]) {
    const runners = [0, 1, 2].map(slot => Object.assign(createRunner(slot, +(slot > 0)), { alive: true })), root = new Page(), draw = createSigns(root as never, new Page() as never, [])
    Object.assign(runners[wearer]!, open); Object.assign(runners[other]!, open, { y: high, alive })
    draw([{ ...sign, ...open, y: body.eye + 0.18, above: true, on: wearer }], look(open, 0.35), 1, true, false, [], 0, { self: runners[0]!, runners, time: 1, space })
    assert.equal(looks(root).light, alive ? 0 : 0.82, `slot ${wearer} wears it`)
  }
})

test('a handoff straight up shows no sign across the one who gets it', () => {
  const [self, lower, upper] = [0, 1, 2].map(slot => Object.assign(createRunner(slot, +(slot > 0)), { alive: true })) as [Runner, Runner, Runner]
  Object.assign(lower, open); Object.assign(upper, open, { y: 3 })
  const root = new Page(), draw = createSigns(root as never, new Page() as never, []), view = look(open, 0.35), top = (r: Runner) => r.y + r.eye + 0.18
  let across = 0
  for (let i = 0; i < 80; i++) {
    // Two floors in 0.15 s, as the map moves it.
    const part = Math.min(1, Math.max(0, (i - 20) / 9)), on = i < 20 ? 1 : part < 1 ? -1 : 2, time = 1 + i / 60
    draw([{ ...sign, ...open, y: top(upper) + (top(lower) - top(upper)) * (1 - part) ** 2, above: true, on }], view, time, true, false, [], 0, { self, runners: [self, lower, upper], time, space })
    const { light } = looks(root), up = -lies(root.all('sign').at(-1)!).y / 540
    if (i < 20 || i > 49) assert.equal(light, 0.82, `picture ${i}`)
    else if (on < 0 && [1, 0.72, 0.36].some(part => Math.abs(up - project({ x: open.x, y: upper.y + upper.eye * part, z: open.z }, view, 9, 9, { x: 0, y: 0, far: 0, out: false, side: 0 }).y) < 1.1 * 0.031)) { across++; assert.equal(light, 0, `picture ${i}`) }
  }
  assert.ok(across > 0)
})

test('a sign goes in the very picture in which a rival comes behind it, and is back a third of a second after them', () => {
  const spot = { x: 0, y: 0, far: 0, out: false, side: 0 }, em = 0.031
  // The looks at walls and the pictures meet at every moment.
  for (const fps of [30, 60, 144]) for (const start of [0, 0.011, 0.022, 0.033, 0.044]) {
    const self = Object.assign(createRunner(0, 0), { alive: true }), rival = Object.assign(createRunner(1, 1), { alive: true, z: -12 })
    const root = new Page(), draw = createSigns(root as never, new Page() as never, []), view = look(open, 0.35), frame = { self, runners: [self, rival], time: 1 + start, space }
    const mark = { ...sign, z: -24 }, at = { ...project(mark, view, 9, 9, spot) }
    let behind = 0, near = -Infinity, back = 0
    for (let i = 0; i < fps * 1.1; i++) {
      const t = i / fps
      rival.x = 9 * t - 5; frame.time = 1 + start + t
      draw([mark], view, frame.time, true, false, [], 0, frame)
      const node = root.all('sign').at(-1)!, { light } = looks(root), helmet = project({ x: rival.x, y: rival.eye, z: rival.z }, view, 9, 9, spot), away = Math.abs(helmet.x - at.x), place = `${fps} pictures a second from ${start}, picture ${i}`
      assert.equal(node.is('gone'), light === 0, place)
      if (away < 1.1 * em) { behind++; assert.equal(light, 0, place) }
      // Half the name and half of them, and a little.
      if (away < 0.1) near = t
      else if (t - near > 0.3 + 1 / fps) { assert.ok(light > 0, place); if (near > 0) back++ }
    }
    assert.ok(behind > 0 && back > 0)
  }
})

test('a sign does not flicker while a rival runs past gaps, and is back a third of a second after them', () => {
  for (const fps of [30, 60, 144]) {
    const self = Object.assign(createRunner(0, 0), { alive: true }), rival = Object.assign(createRunner(1, 1), { alive: true })
    const root = new Page(), draw = createSigns(root as never, new Page() as never, []), view = look(open, 0.35), frame = { self, runners: [self, rival], time: 1, space }
    let back = 0
    for (let i = 0; i < fps * 2 && !back; i++) {
      const t = i / fps
      Object.assign(rival, t < 1 && t % 0.2 < 0.1 ? open : behind)
      draw([{ ...sign, z: -24, y: body.eye - 0.9 }], view, frame.time = 1 + t, true, false, [], 0, frame)
      if (looks(root).light) back = t
    }
    // They were last there 0.9 s after the start.
    assert.ok(back > 0.9 + 0.2 && back <= 0.9 + 0.3 + 0.051 + 1 / fps, `${fps} pictures a second: back after ${back.toFixed(3)} s`)
  }
})

const css = (rule: RegExp) => Number(rule.exec(style)![1])
/** The list of defeats: its upper edge and what its width leaves of half the screen, in a wide and in a narrow window, and its height, in font sizes. */
const list = {
  wide: [css(/\.hud \.feed \{[^}]*top: ([\d.]+)em/), css(/\.hud \.feed \{[^}]* width: calc\(50% - ([\d.]+)em/)], narrow: [css(/5\/4\) \{ \.hud \.feed \{ top: ([\d.]+)em/), css(/5\/4\) \{ \.hud \.feed \{[^}]* width: calc\(50% - ([\d.]+)em/)],
  height: css(/\.hud \.feed \{[^}]*height: ([\d.]+)em/), right: css(/\.hud \.feed \{ right: ([\d.]+)em/),
}

test('no mark stands under the list of defeats, whatever it has on top, in every window and also while the list is empty, and the left edge is free', () => {
  const tall = css(/\.sign i \{[^}]*height: ([\d.]+)em/)
  for (const [width, height] of [[640, 720], [960, 1080], [1280, 720], [1920, 1080], [3840, 2160], [960, 540]] as const) {
    const letters = Math.min(26, Math.max(12, 0.0155 * height)), [from, rest] = width <= 1100 || width / height <= 5 / 4 ? list.narrow : list.wide
    const offsetTop = letters * from!, offsetHeight = letters * list.height, offsetWidth = Math.min(width, 1.9 * height), beside = (rest! - list.right) * letters, bottom = offsetTop + offsetHeight
    Object.assign(globalThis, { innerWidth: width, innerHeight: height, getComputedStyle: () => ({ color: '', fontSize: letters + 'px' }) })
    resized.length = 0
    const root = Object.assign(new Page(), { offsetWidth }), draw = createSigns(root as never, new Page() as never, [], 0, Object.assign(new Page(), { offsetTop, offsetHeight, offsetLeft: offsetWidth / 2 + beside }) as never)
    for (const measure of resized) measure()
    // Three places high up on each side, out of view.
    let time = 1
    draw([20, 21, 22, 20, 21, 22].map((y, i) => ({ ...sign, x: i < 3 ? 30 : -30, y, z: 4 })), look({ x: 0, y: 0, z: -1 }, 0), 1, true)
    const tags = root.all('sign').slice(-6)
    assert.ok(Math.abs(Math.min(...tags.slice(3).map(node => lies(node).y)) + 0.32 * height) < 0.51, `${width}x${height}: the left edge`)
    for (const node of tags.slice(0, 3)) {
      const top = height / 2 + lies(node).y - letters * tall / 2
      assert.ok(top >= bottom, `${width}x${height}: a tag at ${top.toFixed(1)}, and the list ends at ${bottom.toFixed(1)}`)
    }
    // Places in view and above the view, from before the list to the right edge. Two in one direction, so one of them gives way.
    for (let i = 0; i <= 40; i++) for (const y of [0.2, 0.4, 0.5, 0.6, 0.63, 0.7, 1]) for (const more of [{}, { ground: 9 }, { above: true }]) {
      const x = (0.2 + i / 50) * width / height, one = { ...sign, ...more, x: x * 30 / size, y: body.eye + y * 30 / size }
      draw([one, { ...one }], look({ x: 0, y: 0, z: -1 }, 0), time++, true, false, [], 0)
      for (const node of root.all('sign').slice(-6, -4)) {
        const { x: right, y: down } = lies(node), way = (node.dataset as { way?: string }).way
        const top = height / 2 + down - letters * (way === 'up' ? 1.6 : node.is('higher') ? 1.86 : node.is('above') && node.is('named') ? 2.26 : 1.1)
        // One on somebody goes instead of giving way.
        assert.ok(way === 'right' || node.is('above') && Number(node.style.opacity) === 0 || right + 1.1 * letters <= beside || top >= bottom - 1, `${width}x${height}: ${JSON.stringify(more)} wanted at ${x.toFixed(2)}, ${y} lies at ${right}, ${down}`)
      }
    }
  }
  Object.assign(globalThis, { innerWidth: 1920, innerHeight: 1080, getComputedStyle: () => ({ color: '' }) })
  assert.deepEqual([place([], 0.6, -0.4, 0.031), place([], 0.6, -0.4, 0.031, 0.5), place([], 0.2, -0.4, 0.031, 0.5)], [0.6, 0.5, 0.2])
})

/** A page that says where marks lie, all in font sizes from the dot of the crosshair, `y` upward. */
function around() {
  const root = new Page(), draw = createSigns(root as never, new Page() as never, []), letters = 0.031 * innerHeight / 2, far = 30 * 0.031 / size
  return (...wanted: { x: number; y: number; arrow?: number; above?: boolean }[]) => {
    draw(wanted.map(({ x, y, arrow = 0, above = false }) => ({ ...sign, x: x * far, y: body.eye + y * far, above, ground: arrow * 9 })), look({ x: 0, y: 0, z: -1 }, 0), 1, true, false, [], 0)
    return root.all('sign').slice(-wanted.length).map(node => { const { x, y } = lies(node); return { x: x / letters, y: -y / letters, light: Number(node.style.opacity), arrow: node.is('higher') ? 1 : node.is('lower') ? -1 : 0 } })
  }
}

test('a small circle around the dot of the crosshair stays free of every mark and its arrow', () => {
  const see = around()
  for (const arrow of [-1, 0, 1]) for (const above of arrow ? [false] : [false, true]) for (let x = -3; x <= 3; x += 0.25) for (let y = -3; y <= 3; y += 0.25) {
    const found = see({ x, y, arrow, above }, { x: x + 0.5, y, arrow: -arrow })
    for (const one of found) {
      const ends = [one.y, one.y + one.arrow * 0.76]
      // Half a pixel each way is lost when marks go to whole ones.
      assert.ok(Math.abs(one.x) + Math.max(0, Math.min(...ends), -Math.max(...ends)) > 1.6 - 0.07, `${JSON.stringify({ x, y, arrow, above })} lies at ${JSON.stringify(found)}`)
    }
    if (above) assert.ok(found[0]!.y > y + 1.35 - 0.05, 'one on somebody never goes down onto them')
  }
})

test('a mark goes round the dot without a jump, and changes the side only when somebody has clearly aimed past it', () => {
  for (const arrow of [-1, 0, 1]) {
    const see = around(), sides = new Set(Array.from({ length: 200 }, (_, i) => Math.sign(see({ x: 0.4 * Math.sin(i * 0.7), y: 0.4 * Math.cos(i * 0.9) - arrow * 0.38, arrow })[0]!.y)))
    assert.equal(sides.size, 1, `with the arrow ${arrow}`)
  }
  for (const y of [-1, -0.3, 0.3, 1]) {
    const see = around(), way = Array.from({ length: 61 }, (_, i) => see({ x: i / 10 - 3, y })[0]!)
    for (let i = 1; i < way.length; i++) assert.ok(Math.abs(way[i]!.y - way[i - 1]!.y) < 0.2 && Math.abs(way[i]!.x - way[i - 1]!.x) < 0.2, `${y} beside the dot, step ${i}`)
  }
})

test('a slow aim up or down through a mark never shows it jump: it changes the side unseen, for one picture', () => {
  for (const { count = 1, ...one } of [{}, { arrow: 1 }, { arrow: -1 }, { above: true }, { count: 2 }, { count: 2, arrow: 1 }, { count: 2, arrow: -1 }]) for (const x of [0, 0.5, 1, 1.3]) {
    const see = around(), hidden = Array.from({ length: count }, () => 0), place = JSON.stringify({ count, ...one, x })
    let was: ReturnType<typeof see> = [], last = 0
    // Down and up again, a twentieth of a letter in each picture.
    for (let i = 0; i <= 280; i++) {
      const y = Math.abs(140 - i) / 20 - 3.5, now = see(...hidden.map(() => ({ x, y, ...one })))
      was.forEach((before, k) => {
        const { x: right, y: up, light } = now[k]!
        if (light === 0) { hidden[k]!++; assert.ok(before.light > 0, `longer than one picture: ${place} at ${y}`) }
        else assert.ok(Math.hypot(right - before.x, up - before.y - (y - last)) < 0.3, `a jump in sight: ${place} at ${y}`)
      })
      was = now; last = y
    }
    assert.deepEqual(hidden, hidden.map(() => 2), place)
  }
})

test('two goals in one line with opposite arrows keep their order during a slow aim, and neither blinks again and again', () => {
  for (const arrow of [1, -1]) for (const x of [0, 0.5, 1, 1.3]) {
    const see = around(), hidden: number[][] = [[], []]
    let was: ReturnType<typeof see> = [], last = 0
    for (let i = 0; i <= 280; i++) {
      const y = Math.abs(140 - i) / 20 - 3.5, now = see({ x, y, arrow }, { x, y, arrow: -arrow }), place = `${arrow}, ${x} beside the dot at ${y}`
      assert.ok(now[1]!.x > now[0]!.x - 0.1, `another order: ${place}`)
      was.forEach((before, k) => {
        const { x: right, y: up, light } = now[k]!
        if (light === 0) hidden[k]!.push(i)
        else assert.ok(Math.hypot(right - before.x, up - before.y - (y - last)) < 0.45, `a jump in sight: ${place}`)
      })
      was = now; last = y
    }
    // Each one when it changes the side itself. The second one at most once more on each way, when the first one does.
    assert.ok(hidden[0]!.length === 2 && hidden[1]!.length >= 2 && hidden[1]!.length <= 4, `${arrow}, ${x}: ${JSON.stringify(hidden)}`)
    for (const at of hidden) for (let n = 1; n < at.length; n++) assert.ok(at[n]! - at[n - 1]! > 10, `blinks: ${arrow}, ${x}: ${JSON.stringify(hidden)}`)
  }
})

test('a tag at the edge goes for a rival in the picture, and not for one who still stands outside of it', () => {
  for (const [aside, gone] of [[1.75, true], [1.8, false]] as const) {
    const self = Object.assign(createRunner(0, 0), { alive: true }), rival = Object.assign(createRunner(1, 1), { x: aside / size, y: 0, z: -1, alive: true })
    const root = new Page(), draw = createSigns(root as never, new Page() as never, [])
    draw([{ ...sign, x: 30, z: 4 }], look({ x: 0, y: 0, z: -1 }, 0), 1, true, false, [], 0, { self, runners: [self, rival], time: 1, space })
    assert.equal(looks(root).light === 0, gone, `${aside} from the middle, and the picture ends at ${(16 / 9).toFixed(2)}`)
  }
})

test('around the crosshair a full sign has a core and an empty one has none, and neither has one over somebody', t => {
  const said: string[] = [], own = Page.prototype.insertAdjacentHTML
  t.after(() => { Page.prototype.insertAdjacentHTML = own })
  Page.prototype.insertAdjacentHTML = ((_: string, html: string) => { said.push(html) }) as never
  createSigns(new Page() as never, new Page() as never, [])
  const groups = /class="ring".*?<\/svg>/.exec(said.join())![0].split('<g>').slice(1)
  assert.deepEqual(groups.map(group => group.split('<path').length - 1), [5, 5])
  assert.match(style, /\.hud \.ring path:nth-child\(4\) \{ fill: rgba\(8,12,14,\.6\) \}/)
  assert.match(style, /\.hud \.sign:not\(\.full\) \.ring path:nth-child\(n \+ 3\), \.hud \.sign\.above \.ring path:nth-child\(n \+ 4\) \{ display: none \}/)
})

test('a word, the filling of a mark and the list go at once, and only what comes fades', () => {
  assert.doesNotMatch(/\.hud \.sign span \{[^}]*\}/.exec(style)![0], /transition/)
  assert.match(style, /\.sign\.named span \{[^}]*transition: color \.15s/)
  assert.match(style, /\.sign\.thin \.solid \{ opacity: 0; transition: none \}/)
  assert.match(style, /\.hud \.sign\.gone \{ transition: none \}/)
  assert.match(style, /\.panel \.plate\.them\) \.feed \{ opacity: 0; transition: none \}/)
})

const slots = ['Me', 'Rival'].map((name, i) => ({ id: name, name, team: i, bot: i > 0 }))
const display = (root: Page) => createHud(root as never, { slots: slots as never, self: 0, colors: ['#888', '#c33'], teamNames: ['Ember', 'Tide'], preferences: readPreferences({}), sound: true })

test('the list has room for all its lines, and ends beside the news about the others', () => {
  const root = new Page(), hud = display(root), frame = { self: createRunner(0, 0), time: 1, overAt: 0 } as unknown as Frame
  for (let i = 0; i < 6; i++) hud.event({ type: 'death', tick: 1, slot: 1, attacker: 0, cause: 'charge', vx: 0, vy: 0, vz: 0, feat: null, run: 1 } as never, frame)
  const lines = root.all('feed')[0]!.children.length, line = css(/font: 500 clamp\([^)]*\)\/([\d.]+)/) + 2 * css(/\.hud \.feed div \{ padding: ([\d.]+)em/)
  assert.equal(lines, 3)
  assert.ok(lines * line + (lines - 1) * css(/\.hud \.feed \{[^}]*gap: ([\d.]+)em/) <= list.height)
})

test('the mark on somebody never comes down onto them: without room first its name goes, then all of it, with an empty list and a full one, and on a short screen the list takes no room', () => {
  assert.match(style, /@media \(max-width: 400px\), \(max-height: 480px\) \{ \.hud \.feed \{ display: none \} \}/)
  // A small window, and a phone in landscape without the list. The panel reaches down to where one looks.
  const sweep = (width: number, height: number, lines: number, gone = false) => {
    const half = height / 2, letters = 12, em = letters / half, [from, rest] = list.narrow as [number, number], far = 20, hudWidth = Math.min(width, 1.9 * height), beside = (rest - list.right) * letters
    // What is not displayed has no size and no place.
    const at0 = gone ? { offsetTop: 0, offsetHeight: 0, offsetLeft: 0 } : { offsetTop: letters * from, offsetHeight: letters * list.height, offsetLeft: hudWidth / 2 + beside }
    /** The half width of the panel, the left end of the list with a little air, and the lower edge of each, in half screen heights from the middle. */
    const side = 78 / half, low = 1 - 136 / half, edge = gone ? Infinity : beside / half - 0.2 * em, roof = 1 - (at0.offsetTop + at0.offsetHeight) / half
    Object.assign(globalThis, { innerWidth: width, innerHeight: height, getComputedStyle: () => ({ color: '', fontSize: letters + 'px' }) })
    resized.length = 0
    const root = new Page(), hud = display(root), feed = root.all('feed')[0]!, self = Object.assign(createRunner(0, 0), { alive: true }), holder = Object.assign(createRunner(1, 1), { alive: true, z: -far })
    Object.assign(root.all('hud')[0]!, { offsetWidth: hudWidth }); Object.assign(feed, at0); Object.assign(root.all('panel')[0]!, { offsetTop: 60, offsetHeight: 76, offsetWidth: 156 })
    for (const measure of resized) measure()
    for (let i = 0; i < lines; i++) hud.event({ type: 'death', tick: 1, slot: 1, attacker: 0, cause: 'charge', vx: 0, vy: 0, vz: 0, feat: null, run: 1 } as never, { self, time: 1, overAt: 0 } as unknown as Frame)
    assert.equal(feed.children.length, lines)
    let time = 1
    /** The upper end of their helmet lies there on the picture. */
    const at = (x: number, y: number) => {
      Object.assign(holder, { x: x * far / size, y: body.eye + y * far / size - 0.18 - holder.eye }); time++
      hud.signs([{ ...sign, text: 'Rival', x: holder.x, y: holder.y + holder.eye + 0.18, z: holder.z, above: true, on: 1 }], look({ x: 0, y: 0, z: -1 }, 0), { self, runners: [self, holder], time, tick: 600, liveFrom: 480, phase: 'live', space: { sees: () => true, water: () => -Infinity } } as unknown as Frame, false)
      const node = root.all('sign').at(-1)!, { x: right, y: down } = lies(node)
      return { ...looks(root), right: right / half, up: -down / half }
    }
    const all: ReturnType<typeof at>[] = []
    for (let x = 0.28; x < 1.5; x += 0.05) for (let y = -0.2; y < 0.6; y += 0.02) {
      const now = at(x, y), place = `${width}x${height}, ${lines} lines, the helmet at ${x.toFixed(2)}, ${y.toFixed(2)}: ${JSON.stringify(now)}`
      assert.ok(now.up - 1.1 * em > y, 'on the helmet, ' + place)
      const limit = (wide: number) => now.right - wide * em < side ? low : now.right + wide * em > edge ? roof : Infinity, top = (tall: number) => now.up + tall * em
      // Half a pixel is lost when a mark goes to whole ones.
      if (now.light) assert.ok(top(1.1) < limit(1.1) + 0.006 && (!now.named || top(2.26) < limit(1.6) + 0.006), 'on the panel or the list, ' + place)
      else assert.ok(top(1.6) > limit(1.1) - 0.006, 'gone for nothing, ' + place)
      all.push(now)
    }
    assert.ok(all.some(one => one.light && one.named) && all.some(one => one.light && !one.named && Math.hypot(one.right, one.up) < 0.54) && all.some(one => !one.light), 'all three happen')
    // A helmet beside the end of the list, and one below it. The first is where the review found one covered at 844x390: 200 pixels right of the crosshair and 40 above it.
    assert.deepEqual([(gone ? at(200 / half, 40 / half) : at(0.9, 0.45)).light, at(0.9, 0.05).light], [gone ? 0.82 : 0, 0.82])
    return all
  }
  assert.deepEqual(sweep(960, 540, 0), sweep(960, 540, 3))
  sweep(844, 390, 3, true)
  Object.assign(globalThis, { innerWidth: 1920, innerHeight: 1080, getComputedStyle: () => ({ color: '' }) })
})

test('while the sentence at the start stands no place has a sign, and all of them come when it goes', () => {
  const root = new Page(), hud = display(root), self = Object.assign(createRunner(0, 0), { alive: true })
  const signs = (tick: number) => { hud.signs([sign, { ...sign, x: 9 }], look(sign, 0.3), { self, runners: [self], time: 1 + tick / 120, tick, liveFrom: 480, phase: tick > 480 ? 'live' : 'countdown', space } as unknown as Frame, false); return root.all('sign').filter(node => Number(node.style.opacity) > 0.1).length }
  assert.equal(signs(100), 2, 'a round without a sentence')
  hud.goal = 'Flood their chamber'
  assert.deepEqual([200, 479, 480, 481].map(signs), [0, 0, 2, 2])
})
