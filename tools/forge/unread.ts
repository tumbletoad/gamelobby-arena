// The light of a map is one picture with a patch for every face. Between the patches, and beside a slanted one, lies room that nobody ever sees, and its content costs bytes all the same.
// `thin` in pack.mjs empties that room. This file says where it is, and finds a mistake if there is one.
// A block of 4 x 4 texels is needed when a face of world.glb comes nearer to it on the page than two texels. Half a texel is how far the filter of a card reads beyond a block, one and a half are to spare.
// So the light stays as it was at every place that the faces cover, and 1.5 texels around. That is all it says. A card snaps corners to parts of a pixel, and one pixel of a face seen from the side can hold many texels, so no number of texels is a bound for what a card may ever read.
// Every other block becomes a copy of the one before it, which packs to almost nothing. A needed block keeps every bit.
// This holds for a light as the game reads it: one level, no anisotropy, no repeating. tests/forge/unread.test.ts watches that, and `thin` takes no picture with smaller levels.
import { readFileSync } from 'node:fs'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { triangles } from './sight.ts'

/** The side of a block, how far the filter reads beyond it, and what comes on top, all in texels. */
const SIDE = 4, REACH = 0.5
export const SPARE = 1.5
/** The check asks for this much less than the rule keeps, because both round in another way where a face ends exactly there. */
const HAIR = 1e-6
/** The bytes of a block. */
const BYTES = 16

/**
 * The parts of a model that wear a light, by the names that lib/light.py gives them. The game finds them by name in the one scene that it draws, see place.ts.
 * So each may stand there once and none inside another, or the game would light other faces than those that are read here.
 */
function parts(model: string): string[] {
  const bytes = readFileSync(model), { scene = 0, scenes, nodes } = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))), found: string[] = []
  if (scenes.length !== 1 || scene !== 0) throw new Error(`${model} needs exactly one scene`)
  const visit = (index: number, within = '') => {
    const { name = '', children = [] } = nodes[index], part = /^light_\d+$/.test(name) ? name : ''
    if (part && within) throw new Error(`${part} lies inside ${within} in ${model}`)
    if (part && found.includes(part)) throw new Error(`${part} is there twice in ${model}`)
    if (part) found.push(part)
    for (const child of children) visit(child, part || within)
  }
  for (const index of scenes[0].nodes) visit(index)
  return found
}

/** Refuses a light.json whose pages, `maps`, do not fit the model one to one: a file of its own for every page, a page for every part that wears a light, and a part for every page. */
export function bound(model: string, maps: { file: string; node?: string }[]): void {
  const there = parts(model).sort().join(), named = maps.map(m => m.node).sort().join()
  if (there !== named || new Set(maps.map(m => m.file)).size !== maps.length) throw new Error(`The pages in light.json are ${maps.map(m => `${m.file} for ${m.node}`).join(', ') || 'none'}, but the parts with light in ${model} are ${there || 'none'}`)
}

/** Where the faces of a model lie on the light map that its part `node` wears. Six numbers for each, u and v of its three corners as shares of the page. */
export async function places(model: string, node: string): Promise<Float64Array> {
  if (!parts(model).includes(node)) throw new Error(`${model} has no part ${node}`)
  await MeshoptDecoder.ready
  const all: number[] = []
  for (const { uv, page } of triangles(model, [node], -1)) if (uv && page === 0) for (const [u, v] of uv) {
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) throw new Error(`A face of ${node} lies beside its light map, at ${u} ${v}`)
    all.push(u, v)
  }
  if (!all.length) throw new Error(`No face in ${model} has light from ${node}`)
  return Float64Array.from(all)
}

/** One number for each block of a page, row by row, 1 when a face needs it. A face counts as closed, also one that is only a line or a point. */
export function needed(faces: Float64Array, width: number, height: number, spare = SPARE): Uint8Array {
  const wide = Math.ceil(width / SIDE), tall = Math.ceil(height / SIDE), need = new Uint8Array(wide * tall), beyond = REACH + spare, half = SIDE / 2 + beyond
  for (let i = 0; i < faces.length; i += 6) {
    const x = [0, 2, 4].map(k => faces[i + k] * width), y = [1, 3, 5].map(k => faces[i + k] * height)
    const [left, top] = [x, y].map(v => Math.max(0, Math.ceil((Math.min(...v) - beyond) / SIDE - 1))), right = Math.min(wide - 1, Math.floor((Math.max(...x) + beyond) / SIDE)), bottom = Math.min(tall - 1, Math.floor((Math.max(...y) + beyond) / SIDE))
    for (let row = top; row <= bottom; row++) for (let column = left; column <= right; column++) {
      // Two convex shapes are apart when a line fits between them. The upright and the level ones are the borders of these loops, the others run along a side of the face.
      const cx = column * SIDE + SIDE / 2, cy = row * SIDE + SIDE / 2
      let apart = false
      for (let a = 0; a < 3 && !apart; a++) {
        const b = (a + 1) % 3, c = (a + 2) % 3, nx = y[b] - y[a], ny = x[a] - x[b], side = nx * (x[a] - cx) + ny * (y[a] - cy), corner = nx * (x[c] - cx) + ny * (y[c] - cy), wideness = half * (Math.abs(nx) + Math.abs(ny))
        apart = Math.min(side, corner) > wideness || Math.max(side, corner) < -wideness
      }
      if (!apart) need[row * wide + column] = 1
    }
  }
  return need
}

/** Makes every block that nobody needs a copy of the one before it, and says how many there were. The very first block has none before it and stays. */
export function fill(blocks: Uint8Array, need: Uint8Array): number {
  if (blocks.length !== need.length * BYTES) throw new Error(`${blocks.length} bytes are not ${need.length} blocks`)
  let free = 0
  for (let i = 1; i < need.length; i++) if (!need[i]) { blocks.copyWithin(i * BYTES, (i - 1) * BYTES, i * BYTES); free++ }
  return free
}

/** Whether anything of a face is left after everything outside of a square was cut away. */
function meets(face: number[][], left: number, top: number, size: number): boolean {
  let shape = face
  for (const [axis, sign, border] of [[0, 1, left], [0, -1, -left - size], [1, 1, top], [1, -1, -top - size]]) {
    const next: number[][] = []
    shape.forEach((p, i) => {
      const q = shape[(i + 1) % shape.length], a = p[axis] * sign - border, b = q[axis] * sign - border
      if (a >= 0) next.push(p)
      if (a >= 0 !== b >= 0) next.push([0, 1].map(k => p[k] + (q[k] - p[k]) * a / (a - b)))
    })
    if (!next.length) return false
    shape = next
  }
  return true
}

/**
 * The texels that are not the same in two decoded pictures, four half floats per texel, and that the filter weighs at a place of a face or up to `room` texels beside it, across and down. It weighs a texel at every place nearer than one texel to its middle.
 * This goes from texel to texel and cuts the faces, so it does not share a line of thought with `needed`. A mistake in one of them shows here.
 */
export function wrong(before: Uint16Array, after: Uint16Array, faces: Float64Array, width: number, height: number, room = SPARE - HAIR): { x: number; y: number }[] {
  const size = width * height, other = new Uint8Array(size), found: { x: number; y: number }[] = [], far = 1 + room
  if (before.length !== size * 4 || after.length !== size * 4) throw new Error(`The pictures do not have ${width} x ${height} texels`)
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) other[i >> 2] = 1
  for (let i = 0; i < faces.length; i += 6) {
    const face = [0, 2, 4].map(k => [faces[i + k] * width, faces[i + k + 1] * height]), [x, y] = [0, 1].map(k => face.map(p => p[k]))
    for (let row = Math.max(0, Math.ceil(Math.min(...y) - far - 0.5)); row <= Math.min(height - 1, Math.floor(Math.max(...y) + far - 0.5)); row++) for (let column = Math.max(0, Math.ceil(Math.min(...x) - far - 0.5)); column <= Math.min(width - 1, Math.floor(Math.max(...x) + far - 0.5)); column++) {
      if (!other[row * width + column] || !meets(face, column + 0.5 - far, row + 0.5 - far, far * 2)) continue
      other[row * width + column] = 0
      found.push({ x: column, y: row })
    }
  }
  return found
}
