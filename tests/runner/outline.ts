// Which vertices of the runner tell where the drawn figure ends, whatever its pose. `node tests/runner/outline.ts` chooses them again and writes them into
// src/render/runner/outline.ts. That is needed when outline.test.ts says that they no longer fit, after a new model or new ways to move.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Anatomy } from '../../src/render/runner/index.ts'
import { anatomyOf, bend, load, type Shape } from './load.ts'
import { moments } from './play.ts'

/** Ways to look for the end of the figure, evenly to all sides. */
export const ways = Array.from({ length: 250 }, (_, i) => { const y = 1 - (2 * i + 1) / 250, flat = Math.sqrt(1 - y * y), turn = i * 2.399963; return [flat * Math.cos(turn), y, flat * Math.sin(turn)] as const })

/** The bone that moves a vertex most. */
export function boneOf({ joints, weights }: Shape, vertex: number) {
  let most = vertex * 4
  for (let k = most; k < vertex * 4 + 4; k++) if (weights[k]! > weights[most]!) most = k
  return joints[most]!
}

/** How far some places go in each way, and which of them goes furthest. */
export function ends(places: ArrayLike<number>[]) {
  const far = new Float32Array(ways.length).fill(-Infinity), list = new Int8Array(ways.length), who = new Int32Array(ways.length)
  places.forEach((at, n) => {
    for (let i = 0; i < at.length; i += 3) for (let w = 0; w < ways.length; w++) {
      const way = ways[w]!, v = at[i]! * way[0] + at[i + 1]! * way[1] + at[i + 2]! * way[2]
      if (v > far[w]!) { far[w] = v; list[w] = n; who[w] = i / 3 }
    }
  })
  return { far, list, who }
}

/** Two looks at a right angle, each a way in which an edge lets armour out: what shows is past both edges, as in the corner of a window or between a lip and a post. */
export type Corner = readonly [readonly [number, number, number], readonly [number, number, number]]
/** Corners evenly to all sides, `turns` of them around each second way. */
export const corners = (turns: number, from = 0): Corner[] => ways.filter((_, i) => i % 2 === 0).flatMap((n, i) => Array.from({ length: turns }, (_, k) => {
  const flat = Math.hypot(n[0], n[2]), turn = (k + (i * 0.618034 + from) % 1) / turns * 2 * Math.PI, c = Math.cos(turn) / flat, s = Math.sin(turn) / flat
  return [n, [n[2] * c - n[0] * n[1] * s, flat * flat * s, -n[0] * c - n[2] * n[1] * s]] as const
}))

const FINE = 0.005, WIDE = 1200, most = new Float32Array(WIDE + 1)
/** How far some armour comes out past both edges of a corner that shows none of the places, at most, and which vertex that is. Right to about 5 mm. */
export function hidden(at: ArrayLike<number>, places: ArrayLike<number>, [n, m]: Corner) {
  const along = (list: ArrayLike<number>, i: number, way: Corner[0]) => (list[i]! - places[0]!) * way[0] + (list[i + 1]! - places[1]!) * way[1] + (list[i + 2]! - places[2]!) * way[2]
  // The furthest place past the second edge among all that are as far past the first.
  most.fill(-9)
  for (let i = 0; i < places.length; i += 3) { const b = Math.round(along(places, i, n) / FINE) + WIDE / 2; most[b] = Math.max(most[b]!, along(places, i, m)) }
  for (let b = WIDE - 1; b >= 0; b--) most[b] = Math.max(most[b]!, most[b + 1]!)
  let far = 0, who = -1
  for (let i = 0; i < at.length; i += 3) {
    const b = Math.round(along(at, i, n) / FINE) + WIDE / 2, up = along(at, i, m), before = far
    while (far < 200 && most[b - far - 1]! < up - (far + 1) * FINE) far++
    if (far > before) who = i / 3
  }
  return { far: far * FINE, who }
}

/** Some vertices of a shape. */
const pick = ({ at, joints, weights }: Shape, list: number[]) => {
  const take = (from: Float32Array | Uint16Array, size: number) => list.flatMap(v => [...from.subarray(v * size, v * size + size)])
  return { at: Float32Array.from(take(at, 3)), joints: Uint16Array.from(take(joints, 4)), weights: Float32Array.from(take(weights, 4)) } as Shape
}
const limbs = [/^ram/, /^fore\w+L$/, /^fore\w+R$/, /^(shin|knee)L$/, /^(shin|knee)R$/, /^(foot|toe)L$/, /^(foot|toe)R$/]
/** How much of the armour may come out in a corner before it shows a place. */
const CORNER = 0.05
/**
 * Takes the vertex that is missed most, over and over, until the helmet is right to 7 mm and all else to 12 mm in every moment. The parts that can stick out are right to
 * 2 cm on their own as well, so that a falling body which holds one out as in none of these moments does not miss more of it. Then it goes on until no corner shows more
 * than 5 cm of armour without one of them, because a shoulder lies further in than the head and the arm beside it.
 */
function choose(anatomy: Anatomy, shapes: Shape[]) {
  const chosen: number[][] = shapes.map(() => []), head = anatomy.head, still = new Float32Array(anatomy.bones.count * 16).map((_, i) => i % 16 % 5 ? 0 : 1), none = () => new Float32Array(ways.length).fill(-Infinity)
  const only = (s: Shape, take: (v: number) => boolean) => s.at.map((x, i) => take(Math.floor(i / 3)) ? x : NaN)
  const limb = (s: Shape, v: number) => limbs.findIndex(name => name.test(anatomy.bones.names[boneOf(s, v)]!))
  const poses = [...limbs.map((_, part) => ({ part, matrices: still, all: ends(shapes.map(s => only(s, v => limb(s, v) === part))), right: none().fill(0.02), have: none() })), ...[5, 6, 7, 8].flatMap(seed => [...moments(anatomy, 23, seed)]).map(([, matrices]) => {
    const all = ends(shapes.map(s => bend(s, matrices)))
    return { part: -1, matrices, all, right: all.far.map((_, w) => boneOf(shapes[all.list[w]!]!, all.who[w]!) === head ? 0.007 : 0.012), have: none() }
  })]
  for (;;) {
    let worst = 1, list = -1, vertex = 0
    for (const { all, right, have } of poses) for (let w = 0; w < ways.length; w++) {
      const miss = (all.far[w]! - have[w]!) / right[w]!
      if (miss > worst) { worst = miss; list = all.list[w]!; vertex = all.who[w]! }
    }
    if (list < 0) break
    chosen[list]!.push(vertex)
    const its = limb(shapes[list]!, vertex), one = pick(shapes[list]!, [vertex])
    for (const { part, matrices, have } of poses) if (part < 0 || part === its) ends([bend(one, matrices)]).far.forEach((v, w) => { if (v > have[w]!) have[w] = v })
  }
  const views = [...moments(anatomy, 100, 5)].map(([, matrices]) => ({ matrices, places: shapes.flatMap((s, list) => [...bend(pick(s, chosen[list]!), matrices)]) })), around = corners(6)
  shapes.forEach((shape, list) => {
    // One vertex for every 2 cm of a part is enough here.
    const cells = new Map<string, number>()
    for (let v = 0; v < shape.at.length / 3; v++) { const cell = [boneOf(shape, v), ...shape.at.slice(v * 3, v * 3 + 3)].map((x, k) => k ? Math.floor(x / 0.02) : x).join(); if (!cells.has(cell)) cells.set(cell, v) }
    const some = [...cells.values()], coarse = pick(shape, some), bent = views.map(({ matrices }) => bend(coarse, matrices))
    const open = views.flatMap(({ places }, p) => around.map(corner => ({ at: bent[p]!, places, corner, far: 9 })))
    // The large ones go first, in steps. Each new place only makes the others better.
    for (let size = 0.3; size > CORNER;) {
      size = Math.max(CORNER, size * 0.85)
      for (const o of open) while (o.far > size) {
        const { far, who } = hidden(o.at, o.places, o.corner)
        o.far = far
        if (far <= size) break
        const vertex = some[who]!, one = pick(shape, [vertex])
        chosen[list]!.push(vertex)
        for (const { matrices, places } of views) places.push(...bend(one, matrices))
      }
    }
  })
  return chosen
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { source, shapes } = await load('runner'), anatomy = anatomyOf(source)
  const levels = [0, 1, 2, 3].map(n => ['body_' + n, 'arms_' + n]), names = levels.flat()
  const chosen = levels.flatMap(parts => choose(anatomy, parts.map(name => shapes.find(s => s.name === name)!)))
  const file = new URL('../../src/render/runner/outline.ts', import.meta.url), rows = (list: number[]) => Array.from({ length: Math.ceil(list.length / 24) }, (_, i) => `    ${list.slice(i * 24, i * 24 + 24).join(', ')},\n`).join('')
  const code = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  const next = code.replace(/(const VERTICES = \{\n)[^}]*/, (_, start) => start + names.map((name, i) => `  ${name}: [\n${rows(chosen[i]!)}  ],\n`).join(''))
  if (!next.includes('arms_3: [')) throw new Error('Missing outline tables')
  writeFileSync(file, next)
  console.log(chosen.map((list, i) => `${list.length} of ${names[i]}`).join(', '))
}
