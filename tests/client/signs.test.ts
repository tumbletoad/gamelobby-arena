import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { beside, createSigns, lowest, part, place, project, under } from '../../src/hud/signs.ts'
import { style } from '../../src/hud/style.ts'
import { body } from '../../src/sim/tuning.ts'
import { Page, resized } from './page.ts'

const spot = () => ({ x: 0, y: 0, far: 0, out: false, side: 0 })
const view = (more = {}) => ({ x: 3, y: 1.6, z: -4, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1, ...more })

test('a sign lies where the camera draws its place', () => {
  const camera = new PerspectiveCamera()
  camera.rotation.order = 'YXZ'
  for (let i = 0; i < 400; i++) {
    const v = view({ yaw: i * 0.37, pitch: Math.sin(i) * 1.2, zoom: i % 3 ? 1 : 2.6 })
    camera.fov = Math.atan(Math.tan(v.fov / 2) * 9 / 16 / v.zoom) * 360 / Math.PI
    camera.aspect = 1
    camera.position.set(v.x, v.y, v.z)
    camera.rotation.set(v.pitch, v.yaw, 0)
    camera.updateProjectionMatrix(); camera.updateMatrixWorld()
    const at = new Vector3(Math.sin(i * 1.7) * 30, Math.cos(i * 0.9) * 8, Math.cos(i * 2.3) * 30)
    const drawn = at.clone().project(camera), ahead = camera.worldToLocal(at.clone()).z < -0.1
    const found = project(at, v, 1.5, 0.64, spot())
    if (found.out) {
      assert.ok(!ahead || Math.abs(drawn.x) > 1.5 || Math.abs(drawn.y) > 0.64)
      assert.ok(Math.abs(found.y) <= 0.64 && (found.side ? found.x === 1.5 * found.side : Math.abs(found.y) === 0.64), 'on the edge')
    } else assert.ok(Math.hypot(found.x - drawn.x, found.y - drawn.y) < 1e-6)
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

test('signs in one direction stand beside each other, and only the first keeps its name', () => {
  for (const [dx, dy] of [[0, 0], [0.03, 0.02], [-0.04, 0.05], [0.01, -0.08]]) {
    const taken: { x: number; y: number }[] = [], first = { x: 0.3, y: 0.1 }, second = { x: 0.3 + dx, y: 0.1 + dy }
    assert.ok(part(taken, first))
    assert.ok(!part(taken, second))
    assert.deepEqual(first, { x: 0.3, y: 0.1 })
    assert.ok(Math.hypot(second.x - first.x, second.y - first.y) > 0.0849 && second.y === 0.1 + dy)
  }
  assert.ok(part([{ x: 0, y: 0 }], { x: 0.4, y: 0 }))
})

test('tags at one edge stand apart and above the gauges in the corners', () => {
  const floor = lowest([-0.55, -0.5]), taken: number[] = []
  assert.ok(floor > -0.45 && floor < -0.4)
  for (const y of [-0.64, -0.6, -0.3, -0.64]) assert.ok(place(taken, y, floor) >= floor)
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
      if (!up && zoom === 1) assert.ok(foot - helmet < 0.75 * em, `it hangs in the air, ${place}`)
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
