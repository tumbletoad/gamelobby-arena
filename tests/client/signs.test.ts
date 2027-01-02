import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beside, clear, createSigns, lowest, part, place, project, storey, under } from '../../src/hud/signs.ts'
import { style } from '../../src/hud/style.ts'
import { createRandom } from '../../src/sim/random.ts'
import { body } from '../../src/sim/tuning.ts'
import { stations } from '../../maps/heliostat/plan.ts'
import { lens } from './lens.ts'
import { Page, resized } from './page.ts'

const spot = () => ({ x: 0, y: 0, far: 0, out: false, side: 0 })
const view = (more = {}) => ({ x: 3, y: 1.6, z: -4, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1, ...more })

/** Any look, with the picture as far on its side as slides, kicks and breaks ever bring it, and a little further. */
const anyhow = (random: () => number) => view({ x: 20 * random() - 10, y: 8 * random(), z: 20 * random() - 10, yaw: 7 * random() - 3.5, pitch: 2.8 * random() - 1.4, roll: 0.16 * random() - 0.08, fov: 1.4 + 0.7 * random(), zoom: random() < 0.5 ? 1 : 1 + 3 * random() })

test('a sign lies where the camera draws its place, less than a pixel off, also while the picture leans', () => {
  const random = createRandom(7)
  for (const [width, height] of [[1920, 1080], [3440, 1440], [1000, 1400]] as const) {
    const camera = lens(width, height), pixel = 2 / height, count = { in: 0, out: 0, edge: 0 }
    for (let i = 0; i < 20000; i++) {
      const v = anyhow(random), at = { x: v.x + 60 * random() - 30, y: v.y + 16 * random() - 8, z: v.z + 60 * random() - 30 }
      // Most of them look about there.
      if (i % 4) { v.yaw = Math.atan2(v.x - at.x, v.z - at.z) + 1.6 * (random() - 0.5); v.pitch = Math.atan2(at.y - v.y, Math.hypot(at.x - v.x, at.z - v.z)) + 1.2 * (random() - 0.5) }
      const drawn = camera(v)(at.x, at.y, at.z), found = project(at, v, width / height, 1, spot())
      if (Math.abs(drawn.ahead - 0.1) < 1e-4) continue
      const beyond = Math.max(Math.abs(drawn.x) * height / width, Math.abs(drawn.y))
      assert.equal(found.out, drawn.ahead < 0.1 || beyond > 1, `${beyond} ${JSON.stringify(v)}`)
      if (found.out) count.out++
      else { count.in++; assert.ok(Math.hypot(found.x - drawn.x, found.y - drawn.y) < pixel / 100, JSON.stringify(v)) }
      // The lean alone decides here.
      if (found.out !== project(at, { ...v, roll: 0 }, width / height, 1, spot()).out) count.edge++
    }
    assert.ok(count.in > 1000 && count.out > 1000 && count.edge > 100, JSON.stringify(count))
  }
})

test('a tag at the edge waits where its place comes into the picture, however that leans', () => {
  for (const roll of [-0.06, 0, 0.06]) for (const side of [-1, 1]) {
    const v = view({ roll }), to = spot()
    // As high as the eyes, and one turns to it. Then straight ahead, and one looks up or down to it.
    const ways = [(n: number) => ({ at: { x: v.x + side * 20, y: v.y, z: v.z }, look: { ...v, yaw: -side * n * 1e-4 } }), (n: number) => ({ at: { x: v.x, y: v.y + side * 20, z: v.z - 5 }, look: { ...v, pitch: side * n * 1e-4 } })]
    for (const way of ways) {
      const stood: typeof to[] = []
      for (let n = 0; n < 20000 && (!n || to.out); n++) { const { at, look } = way(n); stood.push({ ...project(at, look, 1.5, 0.64, to) }) }
      const came = stood.pop()!
      assert.ok(!came.out && stood.length > 1000)
      for (const tag of stood) assert.ok(Math.hypot(tag.x - came.x, tag.y - came.y) < 0.001, `${roll} ${side}: ${JSON.stringify([tag, came])}`)
    }
  }
})

test('a place out of view stands at the edge to which one turns, at the height where it comes into view', () => {
  for (let i = 0; i < 200; i++) {
    const turn = 0.9 + (i % 20) * 0.11, side = i % 2 ? 1 : -1, v = view({ pitch: Math.sin(i) * 0.3 })
    const at = { x: v.x + side * Math.sin(turn) * 20, y: Math.sin(i * 0.7) * 5, z: v.z - Math.cos(turn) * 20 }
    const found = project(at, v, 1.4, 0.64, spot())
    assert.ok(found.out && found.side === side && found.x === side * 1.4)
    const turned = project(at, { ...v, yaw: -side * turn }, 1.4, 0.64, spot())
    if (!turned.out) assert.ok(Math.abs(turned.y - found.y) < 1e-6)
  }
})

test('a place straight behind does not jump from one edge to the other while one looks around', () => {
  const to = spot()
  for (let i = 0; i < 300; i++) assert.equal(project({ x: 3 + Math.sin(i) * 1.5, y: 1, z: 6 }, view({ yaw: 0.05 * Math.sin(i * 0.3) }), 1.5, 0.64, to).side, project({ x: 3, y: 1, z: 6 }, view(), 1.5, 0.64, { ...to }).side)
  assert.equal(project({ x: -20, y: 1, z: 6 }, view(), 1.5, 0.64, to).side, -1)
  assert.equal(project({ x: 3.4, y: 1, z: 6 }, view(), 1.5, 0.64, to).side, -1)
})

test('signs in one direction stand beside each other, and the first one stays', () => {
  for (const [dx, dy] of [[0, 0], [0.03, 0.02], [-0.04, 0.05], [0.01, -0.08]]) {
    const taken: { x: number; y: number }[] = [], first = { x: 0.3, y: 0.1 }, second = { x: 0.3 + dx, y: 0.1 + dy }
    part(taken, first, 0.031)
    part(taken, second, 0.031)
    assert.deepEqual(first, { x: 0.3, y: 0.1 })
    assert.ok(Math.hypot(second.x - first.x, second.y - first.y) > 0.0849 && second.y === 0.1 + dy)
  }
  const aside = { x: 0.4, y: 0 }
  part([{ x: 0, y: 0 }], aside, 0.031)
  assert.equal(aside.x, 0.4)
})

test('tags at one edge stand apart and above the gauges in the corners', () => {
  const floor = lowest([-0.55, -0.5]), taken: number[] = []
  assert.ok(floor > -0.45 && floor < -0.4)
  for (const y of [-0.64, -0.6, -0.3, -0.64]) assert.ok(place(taken, y, floor, 0.031) >= floor)
  taken.sort((a, b) => a - b)
  for (let i = 1; i < taken.length; i++) assert.ok(taken[i] - taken[i - 1] > 0.06)
  assert.equal(lowest([-0.9, -0.85]), -0.64)
})

test('a place behind the panel stands right below it, and any other stays', () => {
  const low = 0.42, side = 0.4
  for (const [x, y, to] of [[0, 0.6, low - 0.062], [0.44, 0.5, low - 0.062], [0.5, 0.6, 0.6], [0, 0.1, 0.1], [-0.3, 0.41, low - 0.062]] as const) {
    const at = { x, y }
    under(at, side, low)
    assert.deepEqual([at.x, +at.y.toFixed(3)], [x, +to.toFixed(3)])
  }
  // On a phone in landscape the panel ends just above the crosshair.
  for (const x of [-0.3, -0.05, 0, 0.1, 0.3]) {
    const at = { x, y: 0.5 }
    under(at, side, 0.039)
    assert.ok(Math.hypot(at.x, at.y) >= 0.12)
  }
})

test('near by a sign is gone, further off it is there, and at the border it does not blink', () => {
  let now = false
  const walk = (...way: number[]) => way.map(far => now = beside(far, now))
  assert.deepEqual(walk(12, 8.1, 7.6, 7, 6.9), [false, false, false, false, true])
  assert.deepEqual(walk(7.1, 7.9, 7.2, 7.9), [true, true, true, true], 'gone until 8 m')
  assert.deepEqual(walk(8, 7.1, 7.9, 7.1), [false, false, false, false], 'there until 7 m')
})

test('a sign on somebody stands with its name wholly above them, at every distance and from above and below', () => {
  const css = (rule: RegExp) => Number(rule.exec(style)![1]), tip = css(/\.sign i \{[^}]*width: ([\d.]+)em/) / Math.SQRT2, small = css(/\.sign span \{[^}]*font-size: ([\d.]+)em/)
  // The name is on top of the sign and does not reach down to its middle.
  assert.ok(css(/\.sign\.above span \{ top: auto; bottom: ([\d.]+)em/) * small > 0.9)
  for (const [width, height] of [[1280, 720], [1920, 1080]]) {
    const letters = Math.min(26, Math.max(12, 0.0155 * height)), em = letters / (height / 2)
    Object.assign(globalThis, { innerWidth: width, innerHeight: height, getComputedStyle: () => ({ color: '', fontSize: letters + 'px' }) })
    const root = new Page(), draw = createSigns(root as never, Object.assign(new Page(), { offsetTop: height * 0.09, offsetHeight: height * 0.05, offsetWidth: width * 0.18 }) as never, [])
    for (const measure of resized) measure()
    for (const far of [8, 15, 25, 50]) for (const up of [-8, -4, 0, 4, 8]) for (const eye of [body.eye, body.eyeLow]) for (const zoom of [1, 2.6]) for (const aside of [0, 0.35]) {
      const at = { x: 0, y: up, z: -far }, eyes = view({ x: 0, y: body.eye, z: 0, yaw: aside / zoom, pitch: Math.atan2(up, far) * 0.9, zoom })
      const sign = { x: 0, y: up + eye + 0.18, z: -far, color: '#fff', text: 'Dredge', full: true, close: true, above: true }
      draw([sign], eyes, 1, true)
      const node = root.all('sign').at(-1)!, [, x, y] = /translate\((.*)px,(.*)px\)/.exec(node.style.transform)!.map(Number), foot = 1 - (y + height / 2 + tip * letters) / (height / 2)
      const high = (dx: number, dy: number, dz: number) => project({ x: at.x + dx, y: sign.y + dy, z: at.z + dz }, eyes, 9, 9, spot()).y
      // The highest point on the picture of the helmet, a ball of 34 cm, and of the box that stops shots, which is wider.
      const helmet = Math.max(...Array.from({ length: 25 }, (_, i) => high(0, 0.17 * (Math.cos((i - 12) / 8) - 1), 0.17 * Math.sin((i - 12) / 8))))
      const box = Math.max(...[-body.half, body.half].flatMap(dx => [-body.half, body.half].map(dz => high(dx, 0, dz))))
      const place = `${far} m, ${up} m up, eyes at ${eye}, ${width}x${height}, zoom ${zoom}`
      assert.ok(node.is('above'), place)
      assert.ok(foot > helmet, `it covers the helmet, ${place}`)
      // From far above or below only the empty far corners of the box come near the sign.
      if (zoom === 1 && Math.abs(up) <= far / 4) assert.ok(foot > box, `it covers the box, ${place}`)
      // At the crosshair it rests above the dot.
      if (!up && zoom === 1 && aside) assert.ok(foot - helmet < 0.75 * em, `it hangs in the air, ${place}`)
      assert.ok(Math.abs(x / (height / 2) - project(sign, eyes, 9, 9, spot()).x) <= 1.01 / height * 2)
    }
  }
  Object.assign(globalThis, { innerWidth: 1920, innerHeight: 1080, getComputedStyle: () => ({ color: '' }) })
})

test('the sign of somebody out of view is the same tag at the edge as any other', () => {
  const root = new Page(), draw = createSigns(root as never, new Page() as never, []), sign = { x: 30, y: 1.8, z: 2, color: '#fff', text: 'Dredge', full: true }
  const tag = (above: boolean) => { draw([{ ...sign, above }], view(), 1, true); const node = root.all('sign').at(-1)!; return [node.style.transform, (node.dataset as { way?: string }).way, node.is('above')] }
  assert.deepEqual(tag(true), tag(false))
  assert.equal(tag(true)[1], 'right')
})

/** The sign of a station of Heliostat, as its panel makes it. */
const signOf = ({ at: [x, y, z] }: { at: readonly number[] }, text = 'Crown') => ({ x: x!, y: y! + 2.6, z: z!, ground: y!, color: '#fff1d2', full: true, text })
/** Draws one sign after another in the same place on the page, and says how it looks. */
function drawn(tall = 40) {
  Object.assign(globalThis, { innerWidth: 960, innerHeight: 640, getComputedStyle: () => ({ color: '', fontSize: '12px' }) })
  const root = new Page(), draw = createSigns(root as never, Object.assign(new Page(), { offsetTop: 58, offsetHeight: tall, offsetWidth: 254 }) as never, [])
  for (const measure of resized) measure()
  return (sign: object, eyes: ReturnType<typeof view>, feet = 0) => {
    draw([sign as never], eyes, 1, true, false, [], feet)
    const node = root.all('sign').at(-1)!, [, x, y] = /translate\((.*)px,(.*)px\)/.exec(node.style.transform)!.map(Number)
    return { x: x! + 480, y: y! + 320, arrow: node.is('higher') ? 'up' : node.is('lower') ? 'down' : '', way: (node.dataset as { way?: string }).way ?? '', light: Number(node.style.opacity) }
  }
}
test('a sign on the wall ahead says that its place is two floors up', () => {
  // Somebody shot at this wall and walked along it. They stood at the foot of the furnace tower, 36 m from the Crown, and its sign lay on the bricks before them.
  const at = drawn(), eyes = view({ x: -5.29, y: 1.62, z: -8.7, yaw: 3.745, pitch: 0.188, fov: 103 * Math.PI / 180 }), found = at(signOf(stations.crown), eyes)
  assert.ok(Math.hypot(found.x - 507, found.y - 280) < 5, `where the picture had it, not at ${found.x}, ${found.y}`)
  assert.deepEqual([found.arrow, found.way], ['up', ''])
  // The same place without its floor, or on somebody, is a plain sign. So is one out of view, which has the arrow of its tag.
  assert.equal(at({ ...signOf(stations.crown), ground: undefined }, eyes).arrow, '')
  assert.equal(at({ ...signOf(stations.crown), above: true }, eyes).arrow, '')
  assert.deepEqual([at(signOf(stations.crown), { ...eyes, yaw: 1.5 })].map(({ arrow, way }) => [arrow, way !== '']), [['', true]])
  // From the gallery of the Crown the Kiln is two floors down, from the yard it is level.
  const [kx, , kz] = stations.kiln.at, look = (y: number, x: number, z: number) => view({ x, y: y + 1.62, z, yaw: Math.atan2(x - kx, z - kz), pitch: Math.atan2(1 - y, Math.hypot(x - kx, z - kz)) })
  assert.equal(at(signOf(stations.kiln), look(9, 4.6, 9.8), 9).arrow, 'down')
  assert.equal(at(signOf(stations.kiln), look(0, 4.6, 9.8), 0).arrow, '')
  Object.assign(globalThis, { innerWidth: 1920, innerHeight: 1080, getComputedStyle: () => ({ color: '' }) })
})

test('right below a place its sign stays and points up, from above it goes as before', () => {
  const at = drawn(), up = signOf(stations.crown), below = (feet: number) => view({ x: up.x, y: feet + 1.62, z: up.z + 3, yaw: 0, pitch: 1 })
  assert.ok(Math.hypot(up.y - 4.5 - 1.62, 3) < 7, 'as near as a sign that is gone')
  const under = at(up, below(4.5), 4.5)
  assert.ok(under.light > 0 && under.arrow === 'up')
  assert.equal(at(up, { ...below(9), pitch: 0 }, 9).light, 0, 'on its own floor the light says enough')
  assert.equal(at(up, { ...below(12.5), pitch: -0.6 }, 12.5).light, 0, 'from above one looks down on it')
  Object.assign(globalThis, { innerWidth: 1920, innerHeight: 1080, getComputedStyle: () => ({ color: '' }) })
})

test('the arrow of another floor comes and goes once on a ramp, a stair and a border, and never on level ground', () => {
  const changes = (way: [up: number, across: number][]) => { let was = 0, count = 0; for (const [up, across] of way) { const now = storey(up, across, was); if (now !== was) count++; was = now } return [count, was] }
  // Up a ramp towards a place one floor up, and with small steps to and fro all the way.
  const ramp = Array.from({ length: 300 }, (_, i): [number, number] => { const t = i / 299; return [4.5 * (1 - t), 14 * (1 - t) + 2] })
  assert.deepEqual(changes(ramp), [2, 0], 'it is there, and ends once')
  assert.deepEqual(changes(ramp.map(([up, across], i) => [up + Math.sin(i * 0.9) * 0.35, across + Math.cos(i * 0.7)])), [2, 0])
  assert.deepEqual(changes([...ramp].reverse()), [1, 1])
  // Strafing where it begins, by height and by distance.
  assert.ok(changes(Array.from({ length: 200 }, (_, i) => [3 + Math.sin(i * 0.4) * 0.35, 10]))[0]! <= 1)
  assert.ok(changes(Array.from({ length: 200 }, (_, i) => [4.5, 22.5 + Math.sin(i * 0.4) * 4]))[0]! <= 1)
  for (const up of [-2, -1, 0, 1, 2, 2.9]) for (const across of [0, 1, 5, 30, 80]) assert.equal(storey(up, across, 0), 0)
  assert.deepEqual([[4.5, 20], [4.5, 25], [9, 44], [9, 50], [-4.5, 20], [-9, 50]].map(([up, across]) => storey(up!, across!, 0)), [1, 0, 1, 0, -1, 0])
  assert.equal(storey(9, 10, -1), 1, 'from down to up at once')
  assert.equal(storey(NaN, 5, 1), 0)
})

test('the arrow stands clear of the sign, its name and the panel, and no arrowhead of a friend lies on it', () => {
  const css = (rule: RegExp) => Number(rule.exec(style)![1]), tip = css(/\.sign i \{[^}]*width: ([\d.]+)em/) / Math.SQRT2, small = css(/\.sign span \{[^}]*font-size: ([\d.]+)em/)
  assert.ok(css(/\.sign\.lower span \{ top: ([\d.]+)em/) * small > tip + 0.6, 'the name lies below the arrow')
  const at = drawn(70), panel = 58 + 70
  // A place behind the panel, on the smallest screen: the tip of its arrow is below the panel.
  const sign = signOf(stations.crown), eyes = view({ x: 13, y: 1.62, z: 40, yaw: 0, pitch: Math.atan2(10, 18) - 0.39 }), { y, arrow } = at(sign, eyes)
  assert.equal(arrow, 'up')
  assert.ok(y - 1.86 * 12 >= panel - 1, `the tip at ${y - 1.86 * 12} below the panel, which ends at ${panel}`)
  const em = 0.031, on = (floor: number, up: number) => clear([{ x: 0, y: 0, name: 0, floor, covers: false }], 0, up * em, em)
  assert.deepEqual([on(0, 1.8), on(1, 1.8), on(-1, 1.8), on(-1, -2.4), on(1, -2.4)], [true, false, true, false, true])
  Object.assign(globalThis, { innerWidth: 1920, innerHeight: 1080, getComputedStyle: () => ({ color: '' }) })
})

/** Half the width of a sign at each tenth of a letter above and below its middle, in font sizes, as the page draws it: the square on its tip, and the arrow of another floor. */
function outline(arrow: number) {
  const css = (rule: RegExp) => Number(rule.exec(style)![1]), tip = css(/\.sign i \{[^}]*width: ([\d.]+)em/) / Math.SQRT2, said: string[] = [], own = Page.prototype.insertAdjacentHTML
  Page.prototype.insertAdjacentHTML = (...what: unknown[]) => { said.push(String(what[1])) }
  createSigns(new Page() as never, new Page() as never, [])
  Page.prototype.insertAdjacentHTML = own
  const [, wide, top, low, peak] = /class="floor" viewBox="-1 -1\.9 2 1\.7"><path d="M-([\d.]+) (-?[\d.]+)V(-?[\d.]+)L0 -([\d.]+)/.exec(said.join())!.map(Number) as [number, number, number, number, number]
  return (up: number) => Math.max(tip - Math.abs(up), arrow && up * arrow >= -top && up * arrow <= peak ? Math.min(wide, wide - low - up * arrow) : 0)
}
/** By how many pixels two signs lie on each other, at the height where it is worst. Below zero there is air between them. */
const over = (a: { x: number; y: number; arrow: number }, b: typeof a, letters: number, shapes: Record<number, (up: number) => number>) => {
  let worst = -Infinity
  for (let up = -20; up <= 20; up += 1) { const v = up / 10, one = shapes[a.arrow]!(v), two = shapes[b.arrow]!(v - (a.y - b.y) / letters); if (one > 0 && two > 0) worst = Math.max(worst, (one + two) * letters - Math.abs(a.x - b.x)) }
  return worst
}
const [, least, share, most] = /font: 500 clamp\((\d+)px, ([\d.]+)vh, (\d+)px\)/.exec(style)!.map(Number) as [number, number, number, number]
for (const height of [480, 720, 1080, 2160]) for (const count of [2, 3]) test(`${count} signs in one direction never lie on each other, with and without the arrow of another floor, at ${height} pixels`, () => {
  const letters = Math.min(most, Math.max(least, share * height / 100)), width = Math.round(height * 16 / 9), shapes = Object.fromEntries([-1, 0, 1].map(arrow => [arrow, outline(arrow)]))
  Object.assign(globalThis, { innerWidth: width, innerHeight: height, getComputedStyle: () => ({ color: '', fontSize: letters + 'px' }) })
  const root = new Page(), draw = createSigns(root as never, Object.assign(new Page(), { offsetTop: 0, offsetHeight: height * 0.1, offsetWidth: height * 0.3 }) as never, [])
  for (const measure of resized) measure()
  const eyes = view({ x: 0, y: 0, z: 0 }), size = Math.tan(eyes.fov / 2) * 9 / 16, random = createRandom(count * height)
  let bad = 0, worst = 0, where = ''
  const look = (wanted: { x: number; y: number; arrow: number }[]) => {
    draw(wanted.map(({ x, y, arrow }) => ({ x: x * 2 / height * 30 * size, y: -y * 2 / height * 30 * size, z: -30, ground: arrow * 9, color: '#fff', full: true, text: 'Crown' })), eyes, 1, true, false, [], 0)
    const found = root.all('sign').slice(-count).map((node, i) => { const [, x, y] = /translate\((.*)px,(.*)px\)/.exec(node.style.transform)!.map(Number); return { x: x!, y: y!, arrow: node.is('higher') ? 1 : node.is('lower') ? -1 : 0, wanted: wanted[i]! } })
    found.forEach((a, i) => {
      assert.equal(a.arrow, a.wanted.arrow)
      assert.ok(Math.abs(a.y - a.wanted.y) <= 0.51, 'a sign gives way to the side and never up or down')
      if (!i) assert.ok(Math.abs(a.x - a.wanted.x) <= 0.51, 'the first one stays')
      for (const b of found.slice(0, i)) { const by = over(a, b, letters, shapes); if (by > 0) { bad++; if (by > worst) { worst = by; where = JSON.stringify(wanted) } } }
    })
  }
  // The first one stands beside the crosshair, and the others all around it.
  const first = { x: 0.3 * height, y: 0.05 * height }, near = (arrow: number, dx: number, dy: number) => ({ x: first.x + dx * letters, y: first.y + dy * letters, arrow }), arrows = [-1, 0, 1]
  if (count === 2) { for (const one of arrows) for (const two of arrows) for (let dx = -3.2; dx <= 3.2; dx += 0.4) for (let dy = -4.2; dy <= 4.2; dy += 0.3) look([{ ...first, arrow: one }, near(two, dx, dy)]) }
  else for (let i = 0; i < 1500; i++) { const any = () => near(arrows[Math.floor(random() * 3)]!, random() * 6 - 3, random() * 6 - 3); look([{ ...first, arrow: any().arrow }, any(), any()]) }
  Object.assign(globalThis, { innerWidth: 1920, innerHeight: 1080, getComputedStyle: () => ({ color: '' }) })
  assert.equal(bad, 0, `${bad} pairs, the worst by ${worst.toFixed(1)} pixels: ${where}`)
})

/** A window of a height with signs in it. `see` takes where they are wanted in pixels from the middle, and says where they are, how they look, and the box of a name that shows. */
function pane(height: number) {
  const letters = Math.min(most, Math.max(least, share * height / 100)), root = new Page()
  Object.assign(globalThis, { innerWidth: Math.round(height * 16 / 9), innerHeight: height, getComputedStyle: () => ({ color: '', fontSize: letters + 'px' }) })
  resized.length = 0
  const draw = createSigns(root as never, Object.assign(new Page(), { offsetTop: 0, offsetHeight: height * 0.1, offsetWidth: height * 0.3 }) as never, []), eyes = view({ x: 0, y: 0, z: 0 }), size = Math.tan(eyes.fov / 2) * 9 / 16 * 2 / height
  for (const measure of resized) measure()
  const css = (rule: RegExp) => Number(rule.exec(style)![1]), small = css(/\.sign span \{[^}]*font-size: ([\d.]+)em/), tall = (1.15 + 0.15) * small
  const tops = { plain: css(/\.sign span \{[^}]*top: ([\d.]+)em/) * small, lower: css(/\.sign\.lower span \{ top: ([\d.]+)em/) * small, above: -css(/\.sign\.above span \{[^}]*bottom: ([\d.]+)em/) * small - tall }
  const see = (wanted: { x: number; y: number; far: number; arrow?: number; above?: boolean; text?: string }[]) => {
    draw(wanted.map(({ x, y, far, arrow = 0, above = false, text = 'Crown' }) => ({ x: x * far * size, y: -y * far * size, z: -far, ground: arrow * 9, color: '#fff', full: true, text, above })), eyes, 1, true, false, [], 0)
    return root.all('sign').slice(-wanted.length).map((node, i) => {
      const [, x, y] = /translate\((.*)px,(.*)px\)/.exec(node.style.transform)!.map(Number) as [number, number, number], arrow = node.is('higher') ? 1 : node.is('lower') ? -1 : 0
      const top = y + letters * (node.is('above') ? tops.above : arrow < 0 ? tops.lower : tops.plain), half = letters * (0.24 * (wanted[i]!.text ?? 'Crown').length + 0.4)
      return { x, y, arrow, far: wanted[i]!.far * Math.hypot(1, wanted[i]!.x * size, wanted[i]!.y * size), named: node.is('named'), name: { left: x - half, right: x + half, top, low: top + tall * letters } }
    })
  }
  return { letters, see }
}
type Seen = ReturnType<ReturnType<typeof pane>['see']>[number]
/** Whether the name of one sign lies on another sign, on its arrow, or on its name if that shows. `more` makes the name that many pixels larger, because signs go to whole pixels. */
const lies = (one: Seen, on: Seen, letters: number, shapes: Record<number, (up: number) => number>, more: number, names = true) => {
  const name = { left: one.name.left - more, right: one.name.right + more, top: one.name.top - more, low: one.name.low + more }
  for (let v = name.top; v <= name.low; v += letters / 12) { const half = shapes[on.arrow]!((on.y - v) / letters) * letters; if (half > 0 && on.x + half > name.left && on.x - half < name.right) return true }
  return names && on.named && name.left < on.name.right && name.right > on.name.left && name.top < on.name.low && name.low > on.name.top
}
const outlines = () => Object.fromEntries([-1, 0, 1].map(arrow => [arrow, outline(arrow)]))

test('no name lies on another sign, its arrow or another name, and only names with no room are away', () => {
  const shapes = outlines(), random = createRandom(4)
  for (const height of [480, 720, 1080, 2160]) for (const count of [1, 2, 3]) {
    let shown = 0, away = 0
    for (let i = 0; i < 500; i++) {
      const { letters, see } = pane(height), x = (random() - 0.5) * height * 0.4, y = (random() - 0.5) * height * 0.3
      const found = see(Array.from({ length: count }, (_, k) => ({ x: x + (k && (random() - 0.5) * 9 * letters), y: y + (k && (random() - 0.5) * 9 * letters), far: 10 + random() * 40, arrow: Math.floor(random() * 3) - 1, above: random() < 0.2, text: ['Kiln', 'Crown', 'Throat', 'Drawbridge'][Math.floor(random() * 4)]! })))
      for (const one of found) {
        const others = found.filter(two => two !== one), middle = Math.hypot(one.x, one.y) / height
        if (middle < 0.098) assert.ok(!one.named, `a name at the crosshair, at ${height}: ${JSON.stringify(found)}`)
        if (one.named) { shown++; assert.ok(!others.some(two => lies(one, two, letters, shapes, -1)), `a name lies on something, at ${height}: ${JSON.stringify(found)}`) }
        // Whoever is away lies on a sign or on the name of a nearer place. Far from the middle no sign has a name.
        else if (middle > 0.103 && middle < 0.27) { away++; assert.ok(others.some(two => lies(one, two, letters, shapes, 1, two.far < one.far)), `a name is away for nothing, at ${height}: ${JSON.stringify(found)}`) }
      }
      const middle = Math.hypot(found[0]!.x, found[0]!.y) / height
      if (count === 1 && middle > 0.103 && middle < 0.27) assert.ok(found[0]!.named)
    }
    assert.ok(count === 1 || (shown > 200 && away > 50), 'both happen')
  }
  Object.assign(globalThis, { innerWidth: 1920, innerHeight: 1080, getComputedStyle: () => ({ color: '' }) })
})

test('a name does not flicker while two signs drift past each other, and the nearest place keeps its own', () => {
  // Beside the crosshair, where names stand.
  for (const height of [1080, 2160]) for (const arrow of [-1, 0, 1]) for (const [along, across] of [[1, 0], [0, 1], [0.7, 0.7]]) for (const beside of [-1.2, 0, 2.5]) {
    const { letters, see } = pane(height), was = [true, true], changes = [0, 0], last = [-Infinity, -Infinity], start = [0.18 * height, 0]
    for (let i = 0; i <= 900; i++) {
      // Slowly from one side to the other, with the small steps to and fro of somebody who aims, and hardly any difference in distance.
      const by = (i / 900 * 9 - 4.5) * letters + Math.sin(i * 0.9) * 0.15 * letters
      const found = see([{ x: start[0]!, y: start[1]!, far: 20 + Math.sin(i * 0.7) * 0.4, arrow }, { x: start[0]! + by * along! + beside * letters * across!, y: start[1]! + by * across! + beside * letters * along!, far: 20, arrow: 0 }])
      // A name goes when it would lie on something and is back when there is room. The small steps go to and fro in 7 pictures, and they alone never change it.
      found.forEach(({ named }, k) => {
        if (named === was[k]) return
        assert.ok(i - last[k]! >= 20, `name ${k} changes again after ${i - last[k]!} pictures, in picture ${i}, at ${height}, arrow ${arrow}, way ${along} ${across}, ${beside} beside`)
        changes[k]!++; was[k] = named; last[k] = i
      })
    }
    // At most a name gives way twice on one drift: to the other sign, and once past it to the other name.
    assert.ok(Math.max(...changes) <= 4, `${changes} changes, at ${height}, arrow ${arrow}, way ${along} ${across}, ${beside} beside`)
  }
  // Nor does a name reach down onto the tag of a place out of view, which only small windows have no room for.
  for (const height of [480, 1080]) assert.equal(pane(height).see([{ x: 0, y: 0.265 * height, far: 20 }, { x: 0, y: 0.45 * height, far: 20 }])[0]!.named, height === 1080)
  // Side by side the names have no room for both.
  for (const [one, two] of [[15, 30], [30, 15]] as const) {
    const { letters, see } = pane(1080), found = see([{ x: 200, y: 0, far: one }, { x: 200 + letters * 3.2, y: 0, far: two }])
    assert.deepEqual(found.map(({ named }) => named), [one < two, two < one])
  }
  Object.assign(globalThis, { innerWidth: 1920, innerHeight: 1080, getComputedStyle: () => ({ color: '' }) })
})

test('tags at one edge do not lie on each other at any height of the window', () => {
  const tall = Number(/\.sign i \{[^}]*height: ([\d.]+)em/.exec(style)![1])
  for (const height of [480, 720, 1080, 2160]) {
    const letters = Math.min(most, Math.max(least, share * height / 100)), root = new Page()
    Object.assign(globalThis, { innerWidth: Math.round(height * 16 / 9), innerHeight: height, getComputedStyle: () => ({ color: '', fontSize: letters + 'px' }) })
    const draw = createSigns(root as never, Object.assign(new Page(), { offsetTop: 0, offsetHeight: height * 0.1, offsetWidth: height * 0.3 }) as never, [])
    for (const measure of resized) measure()
    draw([0, 0.2, 0.4].map(y => ({ x: 30, y, z: 4, color: '#fff', full: true, text: 'Crown' })), view({ x: 0, y: 0, z: 0 }), 1, true)
    const at = root.all('sign').slice(-3).map(node => Number(/translate\(.*px,(.*)px\)/.exec(node.style.transform)![1])).sort((a, b) => a - b)
    for (let i = 1; i < at.length; i++) assert.ok(at[i]! - at[i - 1]! >= tall * letters, `${(at[i]! - at[i - 1]!).toFixed(1)} pixels between tags of ${(tall * letters).toFixed(1)}, at ${height}`)
  }
  Object.assign(globalThis, { innerWidth: 1920, innerHeight: 1080, getComputedStyle: () => ({ color: '' }) })
})
