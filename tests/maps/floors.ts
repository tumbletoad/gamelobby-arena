import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import type { Level } from '../../src/map/contract.ts'
import type { Space } from '../../src/sim/space.ts'
import { Blocks, createTrace } from '../../src/sim/solids.ts'

// Compares the floors of the rules with those of the models. A floor that is missing in the picture is easy to overlook, since one can still walk on it.

const CELL = 0.5
const cell = (x: number, z: number) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)

/** Every triangle that looks up, by the square of ground it lies on. */
async function treads(files: string[]): Promise<Map<number, number[][]>> {
  await MeshoptDecoder.ready
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
  const found = new Map<number, number[][]>(), at: number[] = []
  for (const file of files) for (const node of (await io.read(file)).getRoot().listNodes()) {
    const m = node.getWorldMatrix()
    for (const part of node.getMesh()?.listPrimitives() ?? []) {
      if (part.getMaterial()?.getName().startsWith('decal')) continue
      const place = part.getAttribute('POSITION')!, index = part.getIndices()!.getArray()!, points: number[][] = []
      for (let i = 0; i < place.getCount(); i++) {
        const [x, y, z] = place.getElement(i, at)
        points.push([0, 1, 2].map(k => m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]))
      }
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = [points[index[i]], points[index[i + 1]], points[index[i + 2]]]
        const u = b.map((v, k) => v - a[k]), v = c.map((w, k) => w - a[k]), up = u[2] * v[0] - u[0] * v[2]
        if (up < 0.5 * Math.hypot(u[1] * v[2] - u[2] * v[1], up, u[0] * v[1] - u[1] * v[0])) continue
        const triangle = [...a, ...b, ...c], xs = [a[0], b[0], c[0]], zs = [a[2], b[2], c[2]]
        for (let x = Math.floor(Math.min(...xs) / CELL); x <= Math.floor(Math.max(...xs) / CELL); x++) for (let z = Math.floor(Math.min(...zs) / CELL); z <= Math.floor(Math.max(...zs) / CELL); z++) {
          const key = cell(x * CELL + 0.01, z * CELL + 0.01), list = found.get(key)
          if (list) list.push(triangle); else found.set(key, [triangle])
        }
      }
    }
  }
  return found
}

/** Height of a triangle at x, z, or null beside it. */
function height([ax, ay, az, bx, by, bz, cx, cy, cz]: number[], x: number, z: number): number | null {
  const d = (bx - ax) * (cz - az) - (cx - ax) * (bz - az), s = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / d, t = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / d
  return s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6 ? ay + s * (by - ay) + t * (cy - ay) : null
}

/** Places on the floors of the rules, up to the height `below`, where the models show none within 40 cm. Gratings and glass are not looked at, since they come as sheets of their own. */
export async function bareFloors(level: Level, space: Space, files: string[], below: number, step = 0.5): Promise<string[]> {
  const shown = await treads(files), trace = createTrace(), bare: string[] = []
  const bottom = Math.max(level.floor, level.min[1])
  for (let x = level.min[0] + 0.13; x < level.max[0]; x += step) for (let z = level.min[2] + 0.13; z < level.max[2]; z += step) {
    // A joint between two slabs is not a hole.
    const spots = [[x, z], [x + 0.03, z + 0.04], [x - 0.04, z - 0.03]]
    for (let y = below; y > bottom; y -= 0.1) {
      space.ray(trace, x, y, z, x, bottom, z, Blocks.runners)
      if (trace.inside) continue
      if (trace.t === 1) break
      y += (bottom - y) * trace.t
      if (trace.mover >= 0 || trace.ny < 0.6 || ['grate', 'glass'].includes(trace.solid!.surface)) continue
      if (!spots.some(([a, b]) => shown.get(cell(a, b))?.some(t => Math.abs((height(t, a, b) ?? 99) - y) < 0.4))) bare.push(`${trace.solid!.name} at ${[x, y, z].map(v => v.toFixed(1)).join(' ')}`)
    }
  }
  return bare
}
