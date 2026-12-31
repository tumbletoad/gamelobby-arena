// The brass that leads to the light. A row of needles lies in every line of the track, each like the needle of a compass, and its half towards the light
// catches the sun. Now and then a gleam runs over them, as fast as the light itself travels, always along the shortest way. From the moment the next
// station is known it leads there. It is a mark on the solid world, so it lies on slopes and steps, and never on people.
import type { Point } from '../../src/map/contract.ts'
import type { ViewKit } from '../../src/map/view.ts'
import { storeys, type Ground } from './ground.ts'
import { light as shape, links, stationNames, track, ways } from './plan.ts'

// Shader code is untyped, as in the effects of the core.
type N = any

/** Metres. The recipe lays its needles by the same numbers. They begin `clear` metres away from the brass sun of a station. `pitch` is for the course of the light. */
export const needle = { half: 0.34, wide: 0.055, pitch: 1.05, clear: 2.1 }
/** The arrow over each needle, in metres from its middle, towards the light. The half towards the light is its head, more than twice as wide as the brass, with a dark rim that
 * pale floors need. The other half becomes a dark shaft with a blunt end, because a needle has a point at both ends and nobody knows which one counts. */
const arrow = { tip: 0.36, base: -0.05, wide: 0.125, rim: 0.025, shaft: 0.03, end: -0.39 }
const look = {
  /** What the head adds to its metal, and how much it lifts the light that is there. Beside the metal it is weaker by `beside`. Rim and shaft lie in their own shade.
   * In shade it stays darker than the trail of a shot, also while a gleam passes. */
  add: 0.065, lift: 0.4, beside: 0.6, shade: 0.5,
  /** The gleam: metres from one to the next, metres of its tail and of its front, and how much brighter it is. */
  apart: 26, tail: 2.4, front: 0.5, gleam: 0.6,
  /** Metres from the eye at which it begins to fade and at which it is gone. */
  far: [38, 60],
  /** Seconds in which it goes out before it points to another station. */
  turn: 0.35,
}

/** The stations with the sun of the builders in their middle. */
const suns = ['dish', 'crown', 'kiln']

export interface Line {
  from: Point; to: Point; length: number; pitch: number
  /** Metres from each end to every station by the shortest way. */
  ways: [start: number, end: number][]
}
const between = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** Every line of brass with its ways to all stations. */
export function lines(): Line[] {
  const brass: { a: Point; b: Point; pitch: number; gaps: [number, number] }[] = [
    // Nothing can lie in the draught, the line there goes straight up.
    ...track.lines.map(([a, b]) => ({ a: track.places[a]!, b: track.places[b]!, pitch: needle.pitch, gaps: [a, b].map(name => suns.includes(name) ? needle.clear : 0) as [number, number] })),
    ...ways.flatMap(({ pitch, points }) => points.slice(1).map((b, i) => ({ a: points[i]!, b, pitch, gaps: [0, 0] as [number, number] }))),
  ]
  const steps = [...brass.flatMap(({ a, b }) => [[a, b], [b, a]]), ...links.flatMap(({ from, to, leap }) => leap ? [[from, to]] : [[from, to], [to, from]])] as [Point, Point][]
  const far = stationNames.map(goal => {
    const least = new Map(steps.flat().map(p => [p.join(), Infinity])), reach = (p: Point) => least.get(p.join())!
    least.set(track.places[goal]!.join(), 0)
    for (let more = true; more;) {
      more = false
      for (const [p, q] of steps) { const long = reach(q) + between(p, q); if (long < reach(p) - 1e-9) { least.set(p.join(), long); more = true } }
    }
    return reach
  })
  return brass.filter(({ a, b }) => Math.hypot(a[0] - b[0], a[2] - b[2]) > 0.5).map(({ a, b, pitch, gaps: [start, end] }) => {
    const long = between(a, b), at = (metres: number) => a.map((v, c) => v + (b[c]! - v) * metres / long) as Point
    return { from: at(start), to: at(long - end), length: long - start - end, pitch, ways: far.map(reach => [reach(a) + start, reach(b) + end]) }
  })
}

export function createGleam({ THREE, TSL, engine }: ViewKit, ground: Ground, light: N) {
  const { attribute, cameraPosition, cameraProjectionMatrix, float, Fn, fract, If, int, max, min, mix, property, screenSize, sqrt, uniform, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>
  const all = lines(), corners = 8, side = arrow.wide + 0.08, high = 0.3
  const position = new Float32Array(all.length * corners * 3), place = new Float32Array(all.length * corners * 4), course = new Float32Array(all.length * corners * 4), way = new Float32Array(all.length * corners * 2), index: number[] = []
  all.forEach(({ from, to, pitch }, i) => {
    const dx = to[0] - from[0], dz = to[2] - from[2], flat = Math.hypot(dx, dz), ux = dx / flat, uz = dz / flat
    for (let k = 0; k < corners; k++) {
      const end = k & 1 ? to : from, s = k & 2 ? side : -side, n = i * corners + k
      position.set([end[0] - uz * s, end[1] + (k & 4 ? high : -high), end[2] + ux * s], n * 3)
      place.set([...from, flat], n * 4)
      course.set([ux, uz, (to[1] - from[1]) / flat, flat / Math.max(1, Math.round(flat / pitch))], n * 4)
    }
    for (const q of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) index.push(...[q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!].map(k => i * corners + k))
  })
  const geometry = new THREE.BufferGeometry(), reach = new THREE.BufferAttribute(way, 2)
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('place', new THREE.BufferAttribute(place, 4))
  geometry.setAttribute('course', new THREE.BufferAttribute(course, 4))
  geometry.setAttribute('way', reach)
  geometry.setIndex(index)

  const time: N = uniform(0), shown: N = uniform(0), sun: N = uniform(new THREE.Color('#ffd596'))
  const material = engine.materials.mark(new THREE.NodeMaterial()) as N
  material.name = 'Gleam'
  material.side = THREE.DoubleSide
  material.fog = false
  material.outputNode = Fn(() => {
    property('vec3', 'ambientPart').assign(vec3(0))
    const at: N = engine.frame.position().toVar(), start = varying(attribute('place', 'vec4')).toConst(), run = varying(attribute('course', 'vec4')).toConst(), ends = varying(attribute('way', 'vec2')).toConst()
    const off = at.xz.sub(start.xz).toConst(), s = off.dot(run.xy).toConst(), v = off.x.mul(run.y).sub(off.y.mul(run.x)).abs().toConst(), result = vec4(0).toVar()
    const towards = cameraPosition.sub(at).toConst(), away = towards.length().toConst()
    If(s.greaterThan(0).and(s.lessThan(start.w)).and(v.lessThan(side)).and(at.y.sub(start.y.add(s.mul(run.z))).abs().lessThan(high)).and(away.lessThan(look.far[1]!)), () => {
      // Metres of floor below one pixel, along the line and across it.
      const pixel = away.mul(2).div(cameraProjectionMatrix.element(int(1)).y.mul(screenSize.y)).toConst(), lean = towards.xz.div(towards.y.abs().max(0.05)).toConst()
      const over = (d: N): N => pixel.mul(sqrt(lean.dot(d).pow(2).add(1))).toConst()
      const along = over(run.xy), across = over(vec2(run.y, run.x.negate()))

      // The shorter way to the light, and to which end it leads.
      const back = ends.x.add(s).toConst(), ahead = ends.y.add(start.w.sub(s)).toConst(), left = min(back, ahead).toConst()
      const u = fract(s.div(run.w)).sub(0.5).mul(run.w).mul(back.lessThan(ahead).select(float(-1), float(1))).toConst()
      // Far away a needle is never thinner than a pixel, but fainter.
      const half = max(needle.wide, across.mul(0.55)).toConst(), thin = float(needle.wide).div(half).pow(0.6).toConst()
      const inside = (wide: N): N => min(v.add(across.mul(0.5)), wide).sub(max(v.sub(across.mul(0.5)), wide.negate())).div(across).clamp(0, 1)
      const taper = half.mul(u.abs().div(needle.half).oneMinus().max(0)).toConst(), shape_ = inside(taper).toConst()
      const front = u.div(along).add(0.5).clamp(0, 1).toConst()
      // Where a pixel covers a whole arrow, head and shaft melt into one even line.
      const even = along.smoothstep(run.w.mul(0.35), run.w.mul(0.9)).toConst(), mean = inside(half.mul(0.5)).mul(needle.half).div(run.w).toConst()
      // From `edge` on towards the light, and how wide the head is there when it is larger by `more` on every side.
      const from = (edge: number): N => u.sub(edge).div(along).add(0.5).clamp(0, 1), slope = arrow.wide / (arrow.tip - arrow.base)
      const head = (more: number): N => inside(u.negate().add(arrow.tip + more * 2).mul(slope).add(more * 0.4).max(0).mul(half).div(needle.wide)).mul(from(arrow.base - more))
      const bright = head(0).toConst(), shaft = inside(half.mul(arrow.shaft / needle.wide)).mul(from(arrow.end)).mul(from(arrow.base).oneMinus())
      const lit = mix(bright.mul(mix(float(look.beside), float(1), shape_.mul(front))), mean, even).toConst()
      const dull = mix(max(head(arrow.rim).sub(bright), shaft), mean, even).toConst()

      const wave = fract(left.div(look.apart).add(time)).mul(look.apart).toConst()
      const gleam = wave.div(-look.tail).exp().add(wave.sub(look.apart).div(look.front).exp()).toConst()
      // The light on the floor needs no guide, and people are no floor.
      const { r, g, b } = ground.reaches(at.xz).toConst(), top = at.y.lessThan(storeys[0]).select(r, at.y.lessThan(storeys[1]).select(g, b))
      const floor = at.y.sub(top).smoothstep(0.06, 0.035).toConst(), out = at.sub(light.xyz).length().smoothstep(shape.radius - 0.2, shape.radius + 1.2).toConst()
      const there = thin.mul(floor).mul(out).mul(shown).mul(away.smoothstep(look.far[1]!, look.far[0]!)).toConst()
      const strength = lit.mul(gleam.mul(look.gleam).add(1)).mul(there).toConst()
      // A cover below zero makes what lies below brighter, so the metal keeps its own scratches.
      result.assign(vec4(sun.mul(strength).mul(look.add), dull.mul(there).mul(look.shade).sub(strength.mul(look.lift))))
    })
    return result
  })()
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = material.name
  mesh.castShadow = mesh.frustumCulled = false
  engine.marks.add(mesh)

  let goal = -1
  return {
    /** Leads to a station by its number. */
    update(to: number, seconds: number, dt: number) {
      // A whole number of gleams passes in the thousand seconds after which the clock begins again.
      time.value = seconds % 1000 * shape.speed / look.apart % 1
      if (to !== goal && shown.value === 0) {
        goal = to
        all.forEach(({ ways }, i) => { for (let k = 0; k < corners; k++) way.set(ways[to]!, (i * corners + k) * 2) })
        reach.needsUpdate = true
      }
      shown.value = Math.max(0, Math.min(1, shown.value + (to === goal ? dt : -dt) / look.turn))
    },
    dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose() },
  }
}
