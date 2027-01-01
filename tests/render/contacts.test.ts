import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, DepthTexture, Group, Mesh, Scene, Texture, Vector3 } from 'three/webgpu'
import { footing } from '../../src/render/footing.ts'
import { Contacts, type Boxes } from '../../src/render/frame/contacts.ts'
import { Lens } from '../../src/render/frame/lens.ts'
import { RunnerRig, type RunnerBody, type RunnerInput } from '../../src/render/runner/index.ts'
import { anatomyOf, load } from '../runner/load.ts'

const lens = new Lens(new DepthTexture(1, 1), new Texture(), new Texture())
interface Box { middle: Vector3; up: Vector3; side: Vector3; high: number; wide: number; deep: number; strength: number; low: number }
/** The boxes of one frame as the card gets them. */
function drawn(contacts: Contacts): Box[] {
  const mesh = contacts as unknown as { count: number; data: Float32Array }
  return Array.from({ length: mesh.count }, (_, i) => {
    const d = mesh.data.subarray(i * 16, i * 16 + 16), up = new Vector3(d[4], d[5], d[6]), side = new Vector3(d[8], d[9], d[10]), third = side.clone().cross(up)
    return { middle: new Vector3(d[0], d[1], d[2]), up, side, high: d[7]!, wide: d[11]!, deep: d[12]!, strength: d[3]!, low: d[1]! - Math.abs(up.y) * d[7]! - Math.abs(side.y) * d[11]! - Math.abs(third.y) * d[12]! }
  })
}
const straight = ({ up, side }: Box) => Math.abs(up.length() - 1) < 1e-5 && Math.abs(side.length() - 1) < 1e-5 && Math.abs(up.dot(side)) < 1e-5 && up.y >= 0
const eye = new Vector3(0, 1.6, 5)

test('a solid thing keeps its box while it turns, and has none while it is hidden or far away', () => {
  const scene = new Scene(), contacts = new Contacts(lens, new Group(), scene), holder = new Group(), thing = new Mesh(new BoxGeometry(2, 1, 4).translate(0, 0.5, 0))
  scene.add(holder.add(thing))
  const end = contacts.follow(thing), look = () => { scene.updateMatrixWorld(); contacts.update(eye); return drawn(contacts) }
  holder.position.set(0, 3, 0)
  assert.ok(Math.abs(look()[0]!.low - 3) < 1e-5)
  for (const [x, y, z] of [[0.3, 1, 0], [Math.PI / 2, 0, 0.2], [Math.PI, 0.4, 0], [0, 0, -1.4]] as const) {
    holder.rotation.set(x, y, z)
    const [box] = look() as [Box], sizes = [box.high, box.wide, box.deep].sort()
    assert.ok(straight(box))
    ;[0.5, 1, 2].forEach((size, i) => assert.ok(Math.abs(sizes[i]! - size) < 1e-5))
  }
  holder.visible = false
  assert.equal(look().length, 0)
  holder.visible = true
  holder.position.x = 300
  assert.equal(look().length, 0)
  holder.position.x = 0
  assert.equal(look().length, 1)
  end()
  assert.equal(look().length, 0)
})

test('the boxes of a runner lie under the soles, and under every limb of a fallen body', async () => {
  const anatomy = anatomyOf((await load('runner')).source), scene = new Scene(), contacts = new Contacts(lens, new Group(), scene), root = new Group(), rig = new RunnerRig(anatomy)
  scene.add(root)
  contacts.add(root, footing({ root, rig } as unknown as RunnerBody) as (boxes: Boxes) => void)
  const r: RunnerInput = { x: 1, y: 2, z: -3, vx: 0, vy: 0, vz: 0, yaw: 0.8, pitch: 0, eye: 1.62, grounded: true, sliding: false, water: 0, tool: 0, tether: false, tetherX: 0, tetherY: 0, tetherZ: 0, alive: true }
  const play = (frames: number) => { for (let i = 0; i < frames; i++) rig.update(r, 1 / 60); root.position.set(r.x, r.y, r.z); root.rotation.y = r.yaw; contacts.update(eye); return drawn(contacts) }
  const standing = play(60)
  assert.equal(standing.length, 3)
  assert.ok(standing.every(straight))
  for (const foot of standing.slice(0, 2)) {
    assert.ok(Math.abs(foot.low - 2) < 0.04, `a sole is ${(foot.low - 2).toFixed(3)} m above the floor`)
    assert.ok(Math.hypot(foot.middle.x - 1, foot.middle.z + 3) < 0.4)
  }
  assert.ok(standing[2]!.low > 2.2, 'light comes through between the legs')
  r.alive = false
  rig.ground = (_x, _y, _z, out) => { out.y = 2; out.nx = 0; out.ny = 1; out.nz = 0; return true }
  rig.die(1, 2, 3)
  const fallen = play(240)
  assert.ok(fallen.length >= 8 && fallen.every(straight))
  assert.ok(fallen.every(box => box.low > 1.85 && box.low < 2.45), fallen.map(box => (box.low - 2).toFixed(2)).join(' '))
})
