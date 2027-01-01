import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { DataUtils } from 'three'
import { lines } from '../../tools/forge/dark.ts'
import { describe, hidden, judge, mended, repair } from '../../tools/forge/mend.ts'
import { Light, face, openBake, search, show, type Scene, type Shown, type Vec, type Wall } from '../../tools/forge/sight.ts'

// Upright faces that look along z, each with a patch of 16 x 16 texels of its own and one brightness.
const PATCH = 16, SIZE = 128, LIT = 0.5
function build(faces: { from: Vec; wide: number; high: number; light: number; mat?: string; back?: true; line?: true }[]): Scene {
  const px = new Uint16Array(SIZE * SIZE * 4), walls = faces.flatMap(({ from: [x, y, z], wide, high, light, mat = 'iron_green', back, line }, i) => {
    const left = i % (SIZE / PATCH) * PATCH, top = Math.floor(i / (SIZE / PATCH)) * PATCH, a = [left + 1.5, top + 1.5].map(v => v / SIZE), b = [left + PATCH - 1.5, top + (line ? 1.5 : PATCH - 1.5)].map(v => v / SIZE)
    for (let v = 0; v < PATCH; v++) for (let u = 0; u < PATCH; u++) for (let c = 0; c < 4; c++) px[((top + v) * SIZE + left + u) * 4 + c] = DataUtils.toHalfFloat(c < 3 ? light : 1)
    const q: Vec[] = [[x, y, z], [x + wide, y, z], [x + wide, y + high, z], [x, y + high, z]], uv = [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]
    return [[0, 1, 2], [0, 2, 3]].map(k => { const t = back ? [k[0], k[2], k[1]] : k; return face(t.map(j => q[j]), t.map(j => uv[j]), mat) })
  })
  return { walls, corners: walls.flatMap(w => w.q.flat()), low: [-20, -5, -20], high: [20, 10, 20], light: new Light([{ file: 'light_0.ktx2', width: SIZE, height: SIZE, start: 0 }], px), eyes: new Float32Array(0) }
}
/** The brightness of the patch of a face after the repair, with everything in the open and in sight, unless `hidden` names the face. */
function run(scene: Scene, clefts?: string[], hidden = -1) {
  const places = search(scene, clefts), seen = places.wall.map(w => w >> 1 === hidden ? 0 : 1), open = seen.map(() => 1), changes = repair(scene, places, seen, open), light = new Light(scene.light.pages, mended(scene, changes))
  return { places, seen, changes, light: (i: number) => { const { page, uv } = scene.walls[i * 2]; return light.value(light.at(page, (uv[0][0] + uv[2][0]) / 2, (uv[0][1] + uv[2][1]) / 2)) } }
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.002, `${a} is not ${b}`)
const wall = { from: [0, 0.02, 0] as Vec, wide: 6, high: 3, light: LIT }

test('A black line at the foot of a wall takes the light of the wall', () => {
  const scene = build([wall, { from: [0, 0, 0.003], wide: 6, high: 0.013, light: 0 }]), { changes, light } = run(scene)
  near(light(1), LIT); near(light(0), LIT)
  assert.ok(changes.length > 0 && changes.every(c => !c.twin && c.after > c.before))
  assert.match(describe(changes)[0], /black +iron_green/)
})

test('A face narrower than a texel lies on the map as a line and is repaired wherever somebody sees it', () => {
  const scene = build([wall, { from: [0, 0, 0.003], wide: 6, high: 0.013, light: 0, line: true }]), places = search(scene), changes = repair(scene, places, places.wall.map((_, i) => places.at[i * 6] > 3 ? 1 : 0), places.wall.map(() => 1))
  const light = new Light(scene.light.pages, mended(scene, changes)), { page, uv } = scene.walls[2], at = (x: number) => light.value(light.at(page, uv[0][0] + (uv[1][0] - uv[0][0]) * x / 6, uv[0][1]))
  for (const x of [3.5, 4, 5, 6]) near(at(x), LIT)
  for (const x of [0, 1, 2]) near(at(x), 0)
})

test('Narrow faces that share a line of the map only change where it is black', () => {
  for (const [light, wanted] of [[0.1, 0.1], [0, LIT]]) {
    const scene = build([wall, { from: [2, 1, 0], wide: 2, high: 0.01, light, line: true }, { from: [8, 1, 0], wide: 2, high: 0.01, light, line: true }])
    scene.walls[4].uv = scene.walls[2].uv; scene.walls[5].uv = scene.walls[3].uv
    near(run(scene).light(2), wanted)
  }
})

test('Of two faces in one plane the darker one takes the light of the brighter one', () => {
  const { changes, light } = run(build([wall, { from: [8, 0, 0], wide: 3.4, high: 0.4, light: 0.1 }, { from: [9, 0, 0.0005], wide: 1.2, high: 0.4, light: 0.3 }]))
  near(light(1), 0.3); near(light(2), 0.3)
  assert.ok(changes.length > 0 && changes.every(c => c.twin))
})

test('A face beside another one in the same plane does not lie on it, however large that one is', () => {
  const { changes, light } = run(build([wall, { from: [6.05, 0.02, 0], wide: 0.3, high: 0.3, light: 0.1 }]))
  near(light(1), 0.1)
  assert.equal(changes.length, 0)
})

test('The repair says where the brighter of two faces does not fit what lies around', () => {
  const { changes } = run(build([wall, { from: [8, 0, 0], wide: 4, high: 3, light: 0.1 }, { from: [9.5, 1, 0], wide: 0.5, high: 0.5, light: 0.5 }]))
  assert.ok(changes.some(c => Math.abs(c.odd - 0.1) < 0.002))
  assert.match(describe(changes).join('\n'), /around it 0\.1/)
})

test('What is dark on purpose, out of sight, turned away or far from light stays as it is', () => {
  const foot = { from: [0, 0, 0.003] as Vec, wide: 6, high: 0.013, light: 0 }
  near(run(build([wall, { ...foot, mat: 'rock_cut' }]), ['rock_cut']).light(1), 0)
  near(run(build([wall, foot]), [], 1).light(1), 0)
  near(run(build([wall, { ...foot, back: true }])).light(1), 0)
  near(run(build([wall, { ...foot, from: [0, -1, 0] }])).light(1), 0)
  near(run(build([wall, { ...foot, light: 0.1 }])).light(1), 0.1)
})

test('A black face with nothing beside it that looks the same way takes the light of what is lit around its edge', () => {
  // The flat side of a ring, 0.23 m wide, and the rim next to it. Its other neighbour looks the opposite way.
  const ring = (light: number, turned: number) => {
    const scene = build([{ from: [0, 0, 0], wide: 0.23, high: 1, light }, { from: [0.23, 0, 0], wide: 0.2, high: 1, light: LIT }]), a = turned * Math.PI / 180
    for (const w of scene.walls.slice(2)) { const turn = ([x, y, z]: Vec): Vec => [0.23 + (x - 0.23) * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - (x - 0.23) * Math.sin(a)]; w.n = [Math.sin(a), 0, Math.cos(a)]; w.q = w.q.map(turn) }
    return run(scene).light(0)
  }
  near(ring(0, 85), LIT)
  near(ring(0, 100), 0)
  near(ring(0.02, 85), 0.02)
})

test('A thin dark line is listed by its length, and gone after the repair', () => {
  const scene = build([wall, { from: [0, 0, 0.003], wide: 6, high: 0.013, light: 0 }]), { places, seen, changes } = run(scene), all = places.wall.map((_, i) => i), [line, ...more] = lines(places, all, seen, () => 'iron_green')
  assert.equal(more.length, 0)
  assert.ok(line.long > 5 && line.long <= 6, `${line.long} m`)
  near(line.wide, 0.013 * 6 / line.long)
  assert.ok(line.beside && !line.twin)
  assert.equal(search({ ...scene, light: new Light(scene.light.pages, mended(scene, changes)) }).wall.length, 0)
})

test('More than two texels in a hundred are no repair', () => {
  assert.ok(judge(200, 10_000).fine)
  assert.ok(!judge(201, 10_000).fine)
})

// A plate of 4 x 4 m on 32 x 32 texels of a page of its own size, with its middle at `at`. `up` is 1 when it looks up and -1 when it looks down.
const plate = ([x, y, z]: Vec, up: number, size = 2, mat = 'iron_green'): Wall[] => {
  const q: Vec[] = [[x - size, y, z + size], [x + size, y, z + size], [x + size, y, z - size], [x - size, y, z - size]], uv = [[0, 1], [1, 1], [1, 0], [0, 0]]
  return [[0, 1, 2], [0, 2, 3]].map(k => { const t = up > 0 ? k : [k[0], k[2], k[1]]; return face(t.map(i => q[i]), t.map(i => uv[i]), mat) })
}
const sides = ([x, y, z]: Vec, high: number, size: number): Wall[] => [[1, -1, -1, -1], [1, 1, 1, -1], [-1, 1, 1, 1], [-1, -1, -1, 1]].flatMap(([a, b, c, d]) => {
  const q: Vec[] = [[x + a * size, y, z + b * size], [x + c * size, y, z + d * size], [x + c * size, y + high, z + d * size], [x + a * size, y + high, z + b * size]]
  return [[0, 1, 2], [0, 2, 3]].map(k => face(k.map(i => q[i]), k.map(() => [0, 0]), 'iron_green'))
})
/** Asks who sees the texels of `plates` around column and row `spot`, from one walkable place at 5, 0, 0. Everything in `around` can hide them. */
async function ask(plates: Wall[], around: Wall[], spot: [number, number] = [16, 16], both = false) {
  const light = new Light([{ file: 'light_0.ktx2', width: 32, height: 32, start: 0 }], new Uint16Array(32 * 32 * 4)), texels = new Set([-1, 0, 1].flatMap(v => [-1, 0, 1].map(u => light.texel(0, spot[0] + u, spot[1] + v)))), shown: Shown = { at: [], texel: [] }
  for (const w of plates) show(shown, w, light, texels, both)
  const walls = [...plates, ...around], scene: Scene = { walls, corners: walls.flatMap(w => w.q.flat()), low: [-12, -5, -12], high: [17, 14, 12], light, eyes: Float32Array.of(5, 1.62, 0) }
  return { ...await hidden(scene, shown, texels.size), shown }
}

test('A place that lost its light counts where somebody can see it, and not inside a closed shelf', async () => {
  const floor = plate([0, 0, 0], 1), open = await ask(floor, []), shut = await ask(floor, [...sides([0, 0, 0], 1, 1), ...plate([0, 1, 0], 1, 1)])
  assert.equal(open.unseen.length, 0); assert.equal(open.astray, 0)
  assert.ok(open.seen.length > 0 && Math.hypot(...open.seen[0].p) < 0.4 && open.seen[0].eye[0] === 5)
  assert.equal(shut.seen.length, 0); assert.equal(shut.astray, 0)
  assert.ok(shut.unseen.length > 0)
  // Half of the texels stick out below the side of the shelf.
  assert.ok((await ask(floor, [...sides([0, 0, 0], 1, 1), ...plate([0, 1, 0], 1, 1)], [24, 16])).seen.length > 0)
})

test('A runner also looks from below and from a jump, but not through the ceiling', async () => {
  assert.ok((await ask(plate([0, 1, 0], -1), [])).seen.length > 0)
  assert.ok((await ask(plate([0, 2.4, 0], 1), [])).seen.length > 0)
  const roof = plate([0, 4, 0], 1, 10)
  assert.ok((await ask(roof, [])).unseen.length > 0)
  assert.ok((await ask(plate([0, 4, 0], 1), [])).seen.length > 0)
})

test('A plate hides a place only from the side that the game draws, but nobody has eyes above it either way', async () => {
  const floor = plate([0, 0, 0], 1), shelf = sides([0, 0, 0], 1, 1), lid = (up: 1 | -1) => plate([0, 1, 0], up, 1)
  assert.equal((await ask(floor, [...shelf, ...lid(1)])).seen.length, 0)
  assert.ok((await ask(floor, [...shelf, ...lid(-1)])).seen.length > 0)
  assert.equal((await ask(floor, [...shelf, ...lid(-1), ...lid(1)])).seen.length, 0)
  for (const up of [1, -1] as const) assert.equal((await ask(plate([0, 4, 0], 1), plate([0, 3.5, 0], up, 10))).seen.length, 0)
})

test('A joint between two plates of a shelf shows nothing, a wide gap does', async () => {
  // The eye looks at the middle of the dark place through the lid, 0.2 m above it and 0.62 m nearer to the eye. It looks down at 18 degrees, so a gap looks a third as wide.
  const lid = (gap: number) => [...sides([0, 0, 0], 0.2, 1), ...[-1, 1].flatMap(s => plate([0.617 + s * (1 + gap / 2), 0.2, 0], 1, 1))]
  for (const gap of [0.001, 0.03]) { const { seen, unseen } = await ask(plate([0, 0, 0], 1), lid(gap)); assert.equal(seen.length, 0, String(gap)); assert.ok(unseen.length > 0) }
  assert.ok((await ask(plate([0, 0, 0], 1), lid(0.1))).seen.length > 0)
})

test('A texel that two faces share counts when one of them is in sight, and a sheet of grating shows both sides', async () => {
  const box = [...sides([0, 0, 0], 1, 1), ...plate([0, 1, 0], 1, 1)], floor = plate([0, 0, 0], 1), [{ p }] = (await ask([...floor, ...plate([0, 0, 6], 1)], box)).seen
  assert.ok(Math.abs(p[2] - 6) < 0.4)
  assert.equal((await ask(plate([0, 1.2, 0], 1, 2, 'grating'), plate([0, 1.21, 0], 1))).seen.length, 0)
  assert.ok((await ask(plate([0, 1.2, 0], 1, 2, 'grating'), plate([0, 1.21, 0], 1), [16, 16], true)).seen.length > 0)
})

test('A face narrower than a texel shows the row that it lies in, and texels that no face shows are named', async () => {
  const thin = plate([0, 0, 0], 1), away = plate([0, 0, 0], 1)
  for (const w of thin) w.uv = w.uv.map(([u]) => [u, 16.5 / 32])
  for (const w of away) w.uv = w.uv.map(([u, v]) => [u * 0.1, v * 0.1])
  const row = await ask(thin, [])
  assert.ok(row.seen.length > 0); assert.equal(new Set(row.shown.texel).size, 3); assert.equal(row.astray, 6)
  const lost = await ask(away, [])
  assert.equal(lost.astray, 9); assert.equal(lost.seen.length + lost.unseen.length, 0)
})

/** A baked folder with one plate below all of Sluice that looks down, so that everybody sees it from behind. */
function bakeOf(material: object): string {
  const folder = mkdtempSync(join(tmpdir(), 'arena-bake-')), data = Buffer.from(Float32Array.of(-2, -30, 2, 2, -30, 2, 2, -30, -2, -2, -30, -2, 0, 1, 1, 1, 1, 0, 0, 0).buffer), order = Buffer.from(Uint32Array.of(0, 2, 1, 0, 3, 2).buffer)
  const json = JSON.stringify({
    asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ name: 'light_0', mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_1: 1 }, indices: 2, material: 0 }] }], materials: [material],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3' }, { bufferView: 0, byteOffset: 48, componentType: 5126, count: 4, type: 'VEC2' }, { bufferView: 1, componentType: 5125, count: 6, type: 'SCALAR' }],
    bufferViews: [{ byteOffset: 0, byteLength: 80 }, { byteOffset: 80, byteLength: 24 }],
  }), text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4)), word = (...v: number[]) => Buffer.from(Uint32Array.from(v).buffer)
  writeFileSync(join(folder, 'world.glb'), Buffer.concat([word(0x46546c67, 2, 28 + text.length + 104, text.length, 0x4e4f534a), text, word(104, 0x004e4942), data, order]))
  writeFileSync(join(folder, 'light.json'), JSON.stringify({ maps: [{ file: 'light_0.ktx2', node: 'light_0', size: [32, 32] }] }))
  writeFileSync(join(folder, 'light_0.half'), new Uint8Array(32 * 32 * 8))
  return folder
}

test('A wall that everybody sees from behind counts when the game draws its back, whether light passes through it or not', async () => {
  const lost = [-1, 0, 1].flatMap(v => [-1, 0, 1].map(u => [0, 16 + u, 16 + v]))
  for (const [material, wanted] of [
    [{ name: 'enamel_black', doubleSided: true }, true], [{ name: 'enamel_black' }, false],
    // The game gives a surface of the library a material of its own, whatever the model says. Only grating has two sides there.
    [{ name: 'iron_green', doubleSided: true }, false], [{ name: 'limewash', doubleSided: true, extras: { surface: 'limestone' } }, false],
    [{ name: 'decal_leak', doubleSided: true, alphaMode: 'BLEND' }, false], [{ name: 'grating', alphaMode: 'BLEND' }, true],
  ] as const) {
    const folder = bakeOf(material)
    try {
      const scene = await openBake('sluice', folder, folder, lost), { seen, unseen, astray } = await hidden(scene, scene.shown, lost.length), what = JSON.stringify(material)
      assert.equal(astray, 0, what); assert.equal(seen.length > 0, wanted, what); assert.equal(unseen.length > 0, !wanted, what)
    } finally { rmSync(folder, { recursive: true }) }
  }
})
