// Where the floors lie, for shader code that draws on them: the light, and the brass that leads to it.
import type { ViewKit } from '../../src/map/view.ts'
import { light as shape, track, upper, ways } from './plan.ts'

/** A pixel below the first height belongs to the yard, one below the second to the upper round, all others to the gallery and the Crown. */
export const storeys = [upper - 0.55, 8.45] as const

export interface Ground {
  /** Red, green and blue say how high the floor of each storey reaches at a place, alpha where the next part begins above the yard. A node. */
  reaches(xz: any): any
  dispose(): void
}
export function createGround({ THREE, TSL, level }: ViewKit): Ground {
  const { float, texture, vec2 } = TSL as unknown as Record<string, any>, { map, x, z, wide, deep } = heights(THREE, level.solids), still = texture(map)
  return { reaches: xz => still.sample(xz.sub(vec2(x, z)).div(vec2(wide, deep))).level(float(0)), dispose() { map.dispose() } }
}

/**
 * Everything that stands still, seen from above. Red, green and blue say how far it reaches up in each storey from the floor on,
 * alpha where the next part begins above the yard. A step belongs to its higher side, so walls count as still as well.
 */
function heights(THREE: ViewKit['THREE'], solids: ViewKit['level']['solids']) {
  const cell = 0.125, margin = shape.radius + 1, places = [...Object.values(track.places), ...ways.flatMap(way => way.points)], none = 60
  const x = Math.min(...places.map(p => p[0])) - margin, z = Math.min(...places.map(p => p[2])) - margin
  const nx = Math.ceil((Math.max(...places.map(p => p[0])) + margin - x) / cell), nz = Math.ceil((Math.max(...places.map(p => p[2])) + margin - z) / cell)
  const spans: number[][] = Array.from({ length: nx * nz }, () => [])
  for (const { planes, faces, min, max, name } of solids) {
    if (name?.startsWith('clip/')) continue
    const i1 = Math.min(nx, Math.ceil((max[0] - x) / cell)), j1 = Math.min(nz, Math.ceil((max[2] - z) / cell))
    for (let j = Math.max(0, Math.floor((min[2] - z) / cell)); j < j1; j++) for (let i = Math.max(0, Math.floor((min[0] - x) / cell)); i < i1; i++) {
      const px = x + (i + 0.5) * cell, pz = z + (j + 0.5) * cell
      let low = min[1], high = max[1]
      for (let k = 0; k < faces * 4 && low < high; k += 4) {
        const up = planes[k + 1], rest = planes[k + 3] - planes[k] * px - planes[k + 2] * pz
        if (Math.abs(up) < 1e-6) { if (rest < 0) high = -Infinity } else if (up > 0) high = Math.min(high, rest / up)
        else low = Math.max(low, rest / up)
      }
      if (low < high) spans[j * nx + i].push(low, high)
    }
  }
  const raw = new Float32Array(nx * nz * 4)
  for (const [n, list] of spans.entries()) {
    // Where the first free place above `from` begins, and where it ends. What starts at `limit` belongs to the next storey.
    const free = (from: number, limit: number): [number, number] => {
      let foot = Infinity
      for (let k = 0; k < list.length; k += 2) if (list[k + 1] > from && list[k] < limit) foot = Math.min(foot, list[k])
      let top = from
      if (foot < Infinity) { top = Math.max(top, foot); for (let more = true; more;) { more = false; for (let k = 0; k < list.length; k += 2) if (list[k] < top + 0.03 && list[k + 1] > top) { top = list[k + 1]; more = true } } }
      let next = none
      for (let k = 0; k < list.length; k += 2) if (list[k] >= top + 0.03) next = Math.min(next, list[k])
      return [top, next]
    }
    const [yard, above] = free(-6, storeys[0])
    raw.set([yard, free(storeys[0], storeys[1])[0], free(storeys[1], none)[0], above], n * 4)
  }
  const data = new Uint16Array(raw.length).fill(0)
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) for (let c = 0; c < 4; c++) {
    const own = raw[(j * nx + i) * 4 + c]
    let value = own
    for (let v = Math.max(0, j - 1); v < Math.min(nz, j + 2); v++) for (let u = Math.max(0, i - 1); u < Math.min(nx, i + 2); u++) {
      const other = raw[(v * nx + u) * 4 + c]
      if (c < 3 ? other > own + 0.3 && other > value : other < own - 0.3 && other < value) value = other
    }
    data[(j * nx + i) * 4 + c] = THREE.DataUtils.toHalfFloat(value)
  }
  const map = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType)
  map.magFilter = map.minFilter = THREE.LinearFilter
  map.needsUpdate = true
  return { map, x, z, wide: nx * cell, deep: nz * cell }
}
