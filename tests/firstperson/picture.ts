// Draws the real first-person module on the processor, small and plain, so tests can measure what covers the picture.
import { existsSync, readFileSync } from 'node:fs'
import { Group, Matrix4, Mesh, MeshBasicMaterial, SkinnedMesh, Texture, Vector3, type Object3D } from 'three/webgpu'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { createFirstPerson } from '../../src/client/firstperson/index.ts'
import type { Grips } from '../../src/client/firstperson/models.ts'
import { feel } from '../../src/client/firstperson/tuning.ts'
import type { Frame } from '../../src/net/client.ts'
import type { Engine, View } from '../../src/render/engine.ts'
import { Flashes } from '../../src/render/light/flashes.ts'
import { createRunner, equip } from '../../src/sim/runner.ts'
import { toolNames } from '../../src/sim/types.ts'

const assets = new URL(process.env.PICTURE_ASSETS ? 'file:///' + process.env.PICTURE_ASSETS.replaceAll('\\', '/') + '/' : '../../assets/', import.meta.url)
const file = (path: string) => { const own = new URL(path, assets); return existsSync(own) ? own : new URL('../../assets/' + path, import.meta.url) }
/** Radius of the largest gauge with its ring, in metres. */
const BEZEL = 0.0136
export const hasArms = existsSync(file('runner/arms.glb'))

/** What a point of the picture shows. */
export const Part = { none: 0, tool: 1, right: 2, left: 3, ram: 4, gauge: 5, lamp: 6, charge: 7 } as const
export interface Picture { width: number; height: number; part: Uint8Array; shade: Uint8Array; /** Parts of the tool alone, as if there were no arms. */ alone: Uint8Array; depth: Float32Array }

export async function openHands() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  loader.register(() => ({ name: 'KHR_texture_basisu', loadTexture: () => Promise.resolve(new Texture()) }) as any)
  const load = async (path: string) => { const data = readFileSync(file(path)); return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer }
  const first = new Group(), clear = new MeshBasicMaterial({ transparent: true })
  const grips = JSON.parse(readFileSync(file('tools/grips.json'), 'utf8')) as Grips
  const engine = {
    first, firstFov: 1, light: { flashes: new Flashes() },
    assets: { data: async () => grips, model: (data: ArrayBuffer) => loader.parseAsync(data, ''), shared: async () => new Texture() },
    materials: { adopt() {}, glass: () => clear, runner: () => new MeshBasicMaterial() },
  } as unknown as Engine
  const person = await createFirstPerson(engine, { load, self: 0, color: '#c7cfd2' })
  const self = createRunner(0, -1)
  equip(self)
  const kinds = new Map<Object3D, Uint8Array | number>()
  // The gauge of the Ram on the thumb side of the forearm, in the frame of its bone. The fist may turn, the gauge stays there.
  const dial = new Vector3(0.0303, -0.0686, -0.0893)
  first.traverse(node => { if (node instanceof SkinnedMesh) dial.applyMatrix4(new Matrix4().copy(node.skeleton.boneInverses[node.skeleton.bones.findIndex(b => b.name === 'ram')]!).invert()) })

  /** The part of each vertex, from the bone that holds it most. */
  function kind(mesh: Mesh): Uint8Array | number {
    if (!(mesh instanceof SkinnedMesh)) {
      for (let at: Object3D | null = mesh; at; at = at.parent) if (at.name === 'dial') return Part.gauge
      const { name, map } = mesh.material as MeshBasicMaterial
      return !map && ['hot', 'arc', 'filament', 'level'].includes(name) ? Part.lamp : Part.tool
    }
    const bones = mesh.geometry.getAttribute('skinIndex')!, weights = mesh.geometry.getAttribute('skinWeight')!, list = new Uint8Array(bones.count), at = new Vector3()
    for (let i = 0; i < list.length; i++) {
      let best = 0
      for (let k = 1; k < 4; k++) if (weights.getComponent(i, k) > weights.getComponent(i, best)) best = k
      const { name } = mesh.skeleton.bones[bones.getComponent(i, best)]!
      list[i] = name === 'ram' && at.fromBufferAttribute(mesh.geometry.getAttribute('position') as any, i).distanceTo(dial) < 0.022 ? Part.charge : name.startsWith('ram') ? Part.ram : name.endsWith('L') ? Part.left : Part.right
    }
    return list
  }

  /** With `over`, only the arms are drawn again, on a picture that stays the same behind them. */
  function draw(width: number, height: number, over?: Picture): Picture {
    first.updateMatrixWorld(true)
    const size = width * height, part = new Uint8Array(size), shade = new Uint8Array(size), alone = new Uint8Array(size), depth = new Float32Array(size).fill(1e9), depthAlone = new Float32Array(size).fill(1e9)
    const tall = height / 2 / Math.tan(feel.view / 2), v = new Vector3(), into = new Matrix4()
    const put = (x: number, y: number, z: number, what: number, light: number) => {
      const i = y * width + x
      if (what !== Part.right && what !== Part.left && what !== Part.ram && what !== Part.charge && z < depthAlone[i]!) { depthAlone[i] = z; alone[i] = what }
      if (z < depth[i]!) { depth[i] = z; part[i] = what; shade[i] = light }
    }
    const triangle = (a: number[], b: number[], c: number[], what: number, light: number) => {
      const p = [a, b, c].map(q => [width / 2 + q[0]! / -q[2]! * tall, height / 2 - q[1]! / -q[2]! * tall, -1 / q[2]!]) as [number, number, number][]
      const [[x0, y0, w0], [x1, y1, w1], [x2, y2, w2]] = p as any, area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
      if (Math.abs(area) < 1e-9) return
      for (let y = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5)); y <= Math.min(height - 1, Math.max(y0, y1, y2) - 0.5); y++)
        for (let x = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5)); x <= Math.min(width - 1, Math.max(x0, x1, x2) - 0.5); x++) {
          const px = x + 0.5, py = y + 0.5, u = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area, t = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area, s = 1 - u - t
          if (u >= 0 && t >= 0 && s >= 0) put(x, y, 1 / (u * w0 + t * w1 + s * w2), what, light)
        }
    }
    const near = -0.03
    if (over) { alone.set(over.alone); part.set(over.part); shade.set(over.shade); depth.set(over.depth) }
    first.traverseVisible(node => {
      if (!(node instanceof Mesh) || (node.material as any) === clear || over && !(node instanceof SkinnedMesh)) return
      const place = node.geometry.getAttribute('position')!, index = node.geometry.index!, points: number[][] = []
      into.copy(first.matrixWorld).invert().multiply(node.matrixWorld)
      for (let i = 0; i < place.count; i++) {
        node.getVertexPosition(i, v)
        // The bones of a skinned mesh already lead to the world when it stands at the root.
        points.push(v.applyMatrix4(into).toArray())
      }
      if (!kinds.has(node)) kinds.set(node, kind(node))
      const what = kinds.get(node)!
      for (let i = 0; i < index.count; i += 3) {
        const at = index.getX(i), q = [points[at]!, points[index.getX(i + 1)]!, points[index.getX(i + 2)]!] as [number[], number[], number[]]
        const [a, b, c] = q, e = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], f = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!]
        const n = [e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!], long = Math.hypot(n[0]!, n[1]!, n[2]!) || 1
        const light = 60 + 190 * Math.abs((n[0]! * -0.35 + n[1]! * 0.8 + n[2]! * 0.48) / long), label = typeof what === 'number' ? what : what[at]!
        // Cut at the near plane.
        const cut: number[][] = []
        for (let k = 0; k < 3; k++) {
          const p = q[k]!, r = q[(k + 1) % 3]!
          if (p[2]! < near) cut.push(p)
          if (p[2]! < near !== r[2]! < near) { const t = (near - p[2]!) / (r[2]! - p[2]!); cut.push([p[0]! + (r[0]! - p[0]!) * t, p[1]! + (r[1]! - p[1]!) * t, near]) }
        }
        for (let k = 2; k < cut.length; k++) triangle(cut[0]!, cut[k - 1]!, cut[k]!, label, light)
      }
    })
    return { width, height, part, shade, alone, depth }
  }

  const base = { self, runners: [self], dt: 1 / 120, time: 0, phase: 'live' } as unknown as Frame
  const view: View = { x: 0, y: 1.7, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 }
  /** Runs the module for some seconds with these fields of the runner. */
  function run(seconds: number, fields: Record<string, unknown> = {}, seen: Partial<View> = {}) {
    Object.assign(self, fields)
    for (let t = 0; t < seconds; t += 1 / 120) { Object.assign(view, seen); person.update({ ...base, time: t }, view, { motion: true }) }
  }
  /** A new life with this tool, at rest. */
  function hold(tool: number, seen: Partial<View> = {}) {
    Object.assign(view, { yaw: 0, pitch: 0, roll: 0, fov: 1.75, zoom: 1 })
    run(0.02, { alive: false })
    run(1.2, { alive: true, tool, toolNext: tool, vx: 0, vy: 0, vz: 0, grounded: true, sliding: false, tether: false, held: 0, toolAltWait: 0, ammo: [0, 9, 110, 6, 5], charges: 2 }, seen)
  }
  /** The right end of the round gauge of the tool in the hands, with its brass ring, in a picture this large. */
  function gauge(width: number, height: number): number {
    first.updateMatrixWorld(true)
    let dial: Object3D | undefined
    first.traverseVisible(node => { if (node.name === 'dial') dial = node })
    const axis = new Vector3(...grips.tools[toolNames[self.tool]!]!.axes!.dial!).normalize(), across = new Vector3(1, 0, 0), up = new Vector3().crossVectors(axis, across).normalize(), into = first.matrixWorld.clone().invert(), at = new Vector3()
    let end = 0
    for (let i = 0; i < 48; i++) {
      const turn = i / 24 * Math.PI
      dial!.parent!.localToWorld(at.copy(dial!.position).addScaledVector(across, Math.cos(turn) * BEZEL).addScaledVector(up, Math.sin(turn) * BEZEL)).applyMatrix4(into)
      end = Math.max(end, width / 2 + at.x / -at.z * height / 2 / Math.tan(feel.view / 2))
    }
    return end
  }
  return { person, first, grips, self, view, run, hold, draw, gauge, event: (e: Record<string, unknown>) => person.event({ tick: 0, slot: 0, ...e } as any) }
}

/** Numbers of a picture, as parts of its width and height. */
export function measure({ width, height, part, alone }: Picture) {
  let left = width, top = height, count = 0, tool = 0, hidden = 0, marks = 0, covered = 0, closest = Infinity, ram = 0, charge = 0
  const reach = height * 0.5
  for (let i = 0; i < part.length; i++) {
    const x = i % width, y = Math.floor(i / width)
    if (alone[i]) { tool++; if (part[i]! >= Part.right && part[i] !== alone[i] && ![Part.gauge, Part.lamp].includes(part[i] as any)) hidden++ }
    if (alone[i] === Part.gauge || alone[i] === Part.lamp) { marks++; if (part[i] !== alone[i]) covered++ }
    if (!part[i]) continue
    count++
    if (part[i] === Part.ram) ram++
    if (part[i] === Part.charge) charge++
    if (x < left) left = x
    if (y < top) top = y
    closest = Math.min(closest, Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2) / reach)
  }
  /** `closest` is the way to the crosshair in parts of half the height. `hidden` and `covered` are the parts of the tool and of its lights and gauges that lie behind an arm. */
  return { left: left / width, top: top / height, area: count / part.length, hidden: hidden / tool, covered: marks ? covered / marks : 0, closest, ram: ram / part.length, charge: Math.sqrt(charge) / height }
}
