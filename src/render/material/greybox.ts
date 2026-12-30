// Shows level brushes before their art exists. One mesh with a measured grid: a strong line per metre, a fine one per quarter.
import { BufferAttribute, BufferGeometry, Color, Mesh } from 'three/webgpu'
import { attribute, float, Fn, mix, normalWorldGeometry, positionWorld, vec2 } from 'three/tsl'
import type { Solid } from '../../sim/solids.ts'
import type { Light } from '../light/rig.ts'
import { noise, type Scalar, type Vec2, type Vec3 } from '../tsl.ts'
import { LitMaterial } from './lit.ts'

const tints: Record<Solid['surface'], string> = {
  concrete: '#8d918f', tile: '#9fb0ae', iron: '#5d656a', grate: '#74695c', stone: '#a89d8c', sand: '#b8a581', wood: '#8a6f52', glass: '#8fb4bb', rubber: '#4a4c50'
}

export function greyboxMaterial(rig: Light): LitMaterial {
  const material = new LitMaterial(rig)
  material.name = 'greybox'
  material.colorNode = Fn(() => {
    const n = normalWorldGeometry.abs()
    const at = n.y.greaterThan(0.7).select(positionWorld.xz, n.x.greaterThan(n.z).select(positionWorld.zy, positionWorld.xy)).toConst() as unknown as Vec2
    const lines = grid(at, 0.02).mul(0.5).max(grid(at.mul(4), 0.025).mul(0.18)).toConst()
    const cell = at.floor().toConst()
    const checker = cell.x.add(cell.y).mod(2).abs().mul(0.05).add(0.975)
    const worn = noise((positionWorld as unknown as Vec3).mul(0.6)).mul(0.1).add(0.95)
    const tint = (attribute('color', 'vec3') as unknown as Vec3).mul(checker).mul(worn)
    return mix(tint, tint.mul(0.35), lines)
  })() as any
  material.roughnessNode = float(0.78)
  material.metalnessNode = float(0)
  return material
}

// Lines that keep their width on the screen and fade out before they flicker. After Ben Golus, "The Best Darn Grid Shader (Yet)".
function grid(at: Vec2, width: number): Scalar {
  const change = vec2(at.x.dFdx().length().max(at.x.dFdy().abs()).max(at.x.dFdx().abs()), at.y.dFdy().abs().max(at.y.dFdx().abs())).max(1e-6).toConst()
  const drawn = change.max(width).clamp(0, 0.5).toConst()
  const soft = change.mul(1.5)
  const distance = at.fract().mul(2).sub(1).abs().oneMinus().toConst()
  const line = distance.smoothstep(drawn.add(soft), drawn.sub(soft)).mul(vec2(width).div(drawn).clamp(0, 1)).toConst()
  const calm = mix(line, vec2(width), change.mul(2).sub(1).clamp(0, 1)).toConst()
  return mix(calm.x, float(1), calm.y)
}

export function greyboxMesh(solids: readonly Solid[], material: LitMaterial): Mesh {
  const positions: number[] = [], normals: number[] = [], colors: number[] = []
  const color = new Color()
  for (const solid of solids) {
    color.set(tints[solid.surface])
    for (const { normal, points } of facesOf(solid)) {
      for (let i = 2; i < points.length; i++) for (const p of [points[0]!, points[i - 1]!, points[i]!]) {
        positions.push(...p)
        normals.push(...normal)
        colors.push(color.r, color.g, color.b)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  const mesh = new Mesh(geometry, material)
  mesh.name = 'Greybox'
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

type Point = [number, number, number]
/** The visible polygons of a solid, counter-clockwise seen from outside. */
export function facesOf(solid: Solid): { normal: Point; points: Point[] }[] {
  const { planes } = solid, faces: { normal: Point; points: Point[] }[] = []
  const size = 2 * Math.max(...[0, 1, 2].map(i => Math.max(Math.abs(solid.min[i]!), Math.abs(solid.max[i]!)))) + 10
  for (let f = 0; f < solid.faces; f++) {
    const n: Point = [planes[f * 4]!, planes[f * 4 + 1]!, planes[f * 4 + 2]!], d = planes[f * 4 + 3]!
    // Starts with a square larger than the solid and cuts it with every other plane.
    const u = unit(cross(Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], n)), v = cross(n, u)
    let points: Point[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [0, 1, 2].map(i => n[i]! * d + (u[i]! * a! + v[i]! * b!) * size) as Point)
    for (let p = 0; p < planes.length && points.length; p += 4) {
      if (p === f * 4) continue
      const side = (q: Point) => planes[p]! * q[0] + planes[p + 1]! * q[1] + planes[p + 2]! * q[2] - planes[p + 3]!
      const next: Point[] = []
      points.forEach((a, i) => {
        const b = points[(i + 1) % points.length]!, sa = side(a), sb = side(b)
        if (sa <= 1e-6) next.push(a)
        if (sa > 1e-6 !== sb > 1e-6 && Math.abs(sa - sb) > 1e-9) next.push([0, 1, 2].map(k => a[k]! + (b[k]! - a[k]!) * sa / (sa - sb)) as Point)
      })
      points = next
    }
    if (points.length > 2) faces.push({ normal: n, points })
  }
  return faces
}
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: Point): Point => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l] }
