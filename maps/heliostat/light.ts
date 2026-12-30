// The light everybody fights for. What is drawn on the floor is the rule itself: `lightAt` and `light` of plan.ts, for every pixel,
// so the edge one sees is the edge that counts, on bowls, steps, tables and upper floors, at rest and on its way.
//
// Three parts share one place:
// - the pool, a mark on the solid world: brighter floor inside, a crisp rim, a thin dark line outside,
// - the curtain, hot air that rises from the rim, which shows the side of the light at eye height,
// - the beam that comes down from the head of the tower, seen from the whole map.
import type { MapView, ViewFrame, ViewKit } from '../../src/map/view.ts'
import { TICK } from '../../src/sim/tuning.ts'
import { light as shape, tower, track, upper } from './plan.ts'
import { CONTESTED, courses, landing, lightAt, lit, type Light } from './sim.ts'

// Shader code is untyped, as in the effects of the core.
type N = any

/** Light on the floor in the units of the sun. The floor has to stay darker than a white crosshair. */
const look = {
  /** What the light adds to a floor that faces up, and how much it lifts the light that is already there. */
  wash: 0.62, lift: 0.32,
  /** The rim lies inside the edge, `rim` metres wide. The dark line lies outside. */
  rim: 0.075, glow: 2.6, dark: 0.45, reach: 0.4,
  /** The curtain on the edge and its height in metres. */
  curtain: 0.1, tall: 2.8,
  /** The beam is mostly its two sides. Little dust hangs between them, so that people behind it keep their colours. */
  beam: 0.9, dust: 0.07,
  /** How strong the sides are at the floor and high up, and how much of the soft form they get there. */
  edge: 0.5, fade: 0.55, soft: 0.55,
  /** At the beginning of a round it pours down as one full shaft, brightest at its foot. When it lands it flares for a moment. */
  pour: 0.8, foot: 3.2, full: 0.3, hot: [0.45, 1.4], flare: 0.7, gold: 0.8, cover: 0.55,
  /** A thin frame of light around the picture of whoever stands inside, and its width in heights of the picture. */
  border: 0.24, frame: 0.07,
  /** For every point its viewer earns by holding, the frame beats once: how much brighter, and seconds until it is quiet again. The sun in panel.ts beats as long. */
  pulse: 0.6, beat: 0.45,
  /** Whatever moves only gets brighter in the light. Nothing pale is laid over its colour. In the Throat the floor and the walls behind people are lit as well, so there they keep their own shade. */
  runner: 0.8, indoors: 0,
}
/** The mirror that throws the light stands this far from the middle of the tower, so that the beam clears its neck. */
const arm = 3.4, narrow = 1.3
/** Where the mirror on the head hangs for a light at (x, z), as steps from the middle of the tower. Under the tower it throws straight down. */
export function headOver(x: number, z: number): { x: number; z: number } {
  const dx = x - tower.x, dz = z - tower.z, far = Math.hypot(dx, dz), out = far > 0.01 ? Math.min(arm / far, 0.4) : 0
  return { x: dx * out, z: dz * out }
}
/** Where the light belongs. While the first light of a round still falls, this is the place where it will land. */
export function restOf(state: ViewFrame['state'], tick: number, now: Light): { x: number; y: number; z: number } {
  if (!landing(state, tick)) return now
  const [x, y, z] = courses[state.to][state.to].points[1]
  return { x, y, z }
}
const sun = '#ffdfae', cool = '#c4d2da'

export interface LightView extends Pick<MapView, 'update' | 'dispose'> {
  /** The light as a mirror shows it: what a look from `origin` along `direction` meets of the beam and of the lit floor within `far` metres. A node. */
  mirrored(origin: unknown, direction: unknown, far: unknown): unknown
}

export function createLight(kit: ViewKit): LightView {
  const { THREE, TSL, engine, level, colors } = kit
  const {
    cameraPosition, cameraProjectionMatrix, cross, dFdx, dFdy, float, Fn, fract, If, int, mix, positionWorld, property, screenSize, screenUV, sign, smoothstep, sqrt, texture,
    uniform, vec2, vec3, vec4,
  } = TSL as unknown as Record<string, N>
  const color = (value: string): N => uniform(new THREE.Color(value))
  const centre: N = uniform(new THREE.Vector4()), head: N = uniform(new THREE.Vector3())
  const held: N = uniform(0), fight: N = uniform(0), inside: N = uniform(0), swift: N = uniform(0), way: N = uniform(0), time: N = uniform(0), pulse: N = uniform(1)
  /** How much of the light is still the shaft of the beginning, how high its foot hangs above the floor, whether the floor is lit, and the flare of the landing. */
  const falling: N = uniform(0), foot: N = uniform(0), landed: N = uniform(1), flare: N = uniform(0), flow: N = uniform(0)
  const accent: N = color('#ffffff'), warm: N = color(sun), pale: N = color(cool), rich: N = color('#ffb45e')
  /** Colour of the light now. Two or more runners in it make it cool and restless. */
  const tone: N = mix(warm, pale, fight)
  const grain = texture(noise(THREE)) as N, ground = heights(THREE, level.solids), still = texture(ground.map) as N
  const radius = shape.radius
  const reaches = (xz: N): N => still.sample(xz.sub(vec2(ground.x, ground.z)).div(vec2(ground.wide, ground.deep))).level(float(0))
  /** How high the floor of the storey that the light rests on reaches at a place. Below it there is another room, where nothing of the light may show. */
  const roof = (xz: N): N => { const tops = reaches(xz).toConst(); return centre.y.lessThan(storeys[0]).select(tops.r, centre.y.lessThan(storeys[1]).select(tops.g, tops.b)) }

  // The pool.

  const pool = engine.materials.mark(new THREE.NodeMaterial()) as N
  pool.name = 'Light pool'
  pool.side = THREE.BackSide
  pool.fog = false
  pool.outputNode = Fn(() => {
    // Marks may not touch the ambient target with anything of their own.
    property('vec3', 'ambientPart').assign(vec3(0))
    const at: N = engine.frame.position().toVar(), eye: N = cameraPosition
    const raw = cross(dFdx(at), dFdy(at)).toVar(), towards = eye.sub(at).toConst()
    // Between the bars of a grating the slope of two pixels says nothing. Whatever lies on the top of a storey is floor.
    const tops = reaches(at.xz).toConst(), low = at.y.lessThan(storeys[0]).toConst(), top = low.select(tops.r, at.y.lessThan(storeys[1]).select(tops.g, tops.b)).toConst()
    const up = at.y.sub(top).abs().lessThan(0.02).select(float(1), raw.y.mul(sign(raw.dot(towards))).div(raw.length().max(1e-9))).toConst()
    const off = at.xz.sub(centre.xz).toConst(), far = off.length().max(1e-3).toConst(), depth = float(radius).sub(far).toConst()

    const above = at.y.sub(centre.y).toConst()
    // A floor counts up to the last centimetre of the rule.
    const counts = above.greaterThan(-shape.below - 0.02).and(above.lessThan(centre.w.add(0.02))).and(far.lessThan(radius + look.reach))
      .and(above.greaterThan(-0.06).or(roof(at.xz).lessThan(at.y.add(0.3)))), result = vec4(0).toVar()
    If(counts, () => {
      // How many metres of floor one pixel covers, along the way to the middle. The edge stays as sharp as the screen allows.
      const away = towards.length().toConst(), pixel = away.mul(2).div(cameraProjectionMatrix.element(int(1)).y.mul(screenSize.y)).toConst()
      const lean = off.dot(towards.xz).div(far).div(towards.y.abs().max(0.05)).toConst()
      const foot = pixel.mul(sqrt(lean.mul(lean).add(1))).toConst()
      const covers = (from: N): N => depth.sub(from).div(foot).add(0.5).clamp(0, 1)

      const floor = up.smoothstep(0.35, 0.75).toConst()
      // The light comes from above: floors get all of it, walls a part, ceilings nothing.
      const facing = up.mul(0.5).add(0.5).clamp(0, 1).pow(1.6).toConst()

      // Whatever lies above the ground and below the next part of the map is something that moves: people, the fallen, pieces and pickups.
      // So is the tool in the own hands.
      const free = at.y.sub(top).smoothstep(0.018, 0.04).mul(low.and(at.y.greaterThan(tops.a.sub(0.05))).select(float(0), float(1)))
      const body = away.lessThan(0.85).select(float(1), free).toConst()

      const lit = covers(0).toConst()
      // The rim is always about a pixel wide or more, so it never breaks up in the distance.
      const wide = foot.min(1.2).max(look.rim).toConst()
      const turn = off.x.atan(off.y).div(2 * Math.PI).add(0.5).toConst()
      const dash = fract(turn.mul(36).add(time.mul(0.9))).sub(0.5).abs().smoothstep(0.13, 0.17)
      const rim = lit.sub(covers(wide)).max(0).mul(floor.mul(0.75).add(0.25)).mul(mix(float(1), dash, fight)).toConst()
      // The ring of the holder lies along the inside of the rim and fills up on the way to the next point.
      const ring = covers(wide.add(0.02)).sub(covers(wide.add(0.02).add(wide.max(0.09)))).mul(floor).mul(held)
        .mul(turn.lessThan(way).select(float(1), float(0.3))).toConst()
      const outside = depth.div(look.reach).add(1).clamp(0, 1).mul(lit.oneMinus()).mul(floor).toConst()

      // Heat makes the light tremble a little.
      const drift = at.xz.mul(0.11).toConst(), heat = grain.sample(drift.add(vec2(time.mul(0.021), time.mul(0.013)))).level(float(0)).r
        .add(grain.sample(drift.yx.mul(1.37).sub(vec2(time.mul(0.017), time.mul(0.024)))).level(float(0)).r).sub(1).abs().toConst()
      const strength = facing.mul(lit).mul(heat.mul(-0.26).add(1.04)).mul(far.div(radius).pow(2).mul(0.22).add(0.86)).mul(held.mul(0.12).add(1)).mul(flare.mul(look.flare).add(1)).toConst()
      const add = mix(tone, vec3(tone.dot(vec3(0.2126, 0.7152, 0.0722))), 0.35).mul(look.wash).mul(strength).add(tone.mul(look.glow).mul(rim)).toConst()
      const gain = strength.mul(look.lift).sub(outside.mul(outside).mul(look.dark)).add(1).toConst()
      const bare = body.oneMinus().toConst()
      // The cover below zero makes the picture brighter instead of hiding it: what lies below keeps its own pattern and colour.
      const lift = centre.w.greaterThan(shape.above + 0.1).select(float(look.indoors), float(1)).toConst()
      const cover = mix(lit.mul(lift).mul(look.runner).add(1), gain, bare).oneMinus()
      result.assign(mix(vec4(add.mul(bare).add(tone.mul(body.mul(lit).mul(lift).mul(0.05))), cover), vec4(accent.mul(0.62), 1), ring.mul(bare)))
    })
    return result
  })()

  // The curtain.

  /** Where the look of a pixel ends on the solid world, in metres from the eye. */
  const reach = (): N => engine.frame.position().sub(cameraPosition).length()
  /** Whoever stands in the light has to see at least as well as everybody else. Nothing hangs before an eye that is inside. */
  const leaves = (outside: N): N => outside.smoothstep(-0.15, 0.15)
  const eye: N = cameraPosition.sub(centre.xyz), clear: N = leaves(eye.xz.length().sub(radius))
  const curtain = additive('Light curtain')
  // The alpha of the picture tells the smoothing over time to forget quickly. Without it a rim on its way leaves rings behind.
  Object.assign(curtain, { blendEquationAlpha: THREE.MaxEquation, blendSrcAlpha: THREE.OneFactor })
  curtain.fragmentNode = Fn(() => {
    const d = positionWorld.sub(cameraPosition).normalize().toConst(), o = cameraPosition.sub(centre.xyz).toConst(), end = reach().toConst()
    const a = d.xz.dot(d.xz).max(1e-6).toConst(), b = o.xz.dot(d.xz).toConst(), c = o.xz.dot(o.xz).sub(radius * radius).toConst()
    const root = b.mul(b).sub(a.mul(c)).toConst(), sum = float(0).toVar()
    If(root.greaterThan(0), () => {
      const half = root.sqrt().toConst(), near = b.negate().sub(half).div(a).toConst(), back = b.negate().add(half).div(a).toConst()
      const wall = (t: N): N => {
        const p = o.add(d.mul(t)).toConst()
        // In the tower the light also rests on the upper floor, and the curtain stands there once more.
        const y = p.y.sub(centre.w.greaterThan(shape.above + 0.1).and(p.y.greaterThan(upper - 0.05)).select(float(upper), float(0))).toConst()
        const edge = d.xz.dot(p.xz).abs().div(radius).max(0.09)
        // Fine threads rise along the edge.
        const thread = grain.sample(vec2(p.x.atan(p.z).mul(1.2732), y.mul(0.045).sub(time.mul(0.05)))).level(float(0)).r
        // It stands on the floor, which lies lower than the middle only on a slope.
        const floor = roof(p.xz.add(centre.xz)).sub(centre.y).clamp(-shape.below, 0).toConst()
        const fade = y.div(look.tall).oneMinus().clamp(0, 1).pow(3).mul(smoothstep(floor.sub(0.05), floor.add(0.05), y))
        return t.greaterThan(0).and(t.lessThan(end.add(0.02))).select(fade.mul(thread.mul(1.1).add(0.35)).div(edge.mul(2.4).add(0.12)).mul(t.smoothstep(0.05, 0.9)), float(0))
      }
      sum.assign(wall(near).add(wall(back)).mul(look.curtain).mul(clear).mul(landed).mul(flare.mul(3).add(1)))
    })
    const side = screenUV.sub(0.5).abs().oneMinus().sub(0.5).mul(vec2(screenSize.x.div(screenSize.y), 1)).toConst()
    const border = side.x.min(side.y).div(look.frame).oneMinus().clamp(0, 1).pow(2).mul(inside).mul(pulse).mul(look.border)
    const beside = o.xz.add(d.xz.mul(end)).length().lessThan(radius + look.reach).select(float(1), float(0))
    return vec4(tone.mul(sum.add(border)), beside.mul(swift.max(fight)))
  })()

  // The beam. It is a slanted cone: a circle at every height, straight above the lit one at the floor.

  /** What a look along `d` from `o`, counted from the middle of the light, gathers in the beam before it ends. Call it inside a function of shader code. */
  const gathered = (o: N, d: N, end: N, before: (outside: N) => N): N => {
    const axis = head.sub(centre.xyz).toConst(), s = o.y.div(axis.y).toConst(), ds = d.y.div(axis.y).toConst()
    const p = o.xz.sub(axis.xz.mul(s)).toConst(), v = d.xz.sub(axis.xz.mul(ds)).toConst(), k = narrow - radius
    const r = s.mul(k).add(radius).toConst()
    const a = v.dot(v).sub(ds.mul(ds).mul(k * k)).max(1e-6).toConst(), b = p.dot(v).sub(ds.mul(r).mul(k)).toConst(), c = p.dot(p).sub(r.mul(r)).toConst()
    const root = b.mul(b).sub(a.mul(c)).toConst(), sum = float(0).toVar()
    If(root.greaterThan(0), () => {
      const half = root.sqrt().toConst()
      // Between the floor and the mirror.
      const low = s.negate().div(ds), high = s.oneMinus().div(ds)
      const from = b.negate().sub(half).div(a).max(low.min(high)).max(0).toConst(), whole = b.negate().add(half).div(a).min(low.max(high)).sub(from).max(1e-3).toConst()
      const long = end.sub(from).clamp(0, whole).toConst(), t = from.add(long.mul(0.5)).toConst(), at = s.add(ds.mul(t)).clamp(0, 1).toConst()
      const wide = at.mul(k).add(radius).toConst()
      const y = at.mul(axis.y).toConst(), q = p.add(v.mul(t)).toConst()
      const mote = grain.sample(vec2(q.x.add(q.y).mul(0.035), y.mul(0.018).add(flow))).level(float(0)).r
      const above = y.sub(foot).toConst(), pours = above.smoothstep(-2.8, 3.2).mul(above.max(0).div(-6).exp().mul(look.foot).add(look.pour)).toConst()
      // The sides are where the way through the whole beam is short, not where somebody inside it ends the look.
      const share = long.div(wide.mul(2)).clamp(0, 1.6).toConst(), across = whole.div(wide.mul(2)).toConst()
      // Near the floor they are the edge of the rule and sharp. From six metres up they grow wide and soft, as light does, and fade towards the head.
      const up = y.smoothstep(4.5, 17).toConst(), inner = across.oneMinus().clamp(0, 1).toConst()
      const side = mix(across.smoothstep(0, 0.12).mul(inner.pow(4)), across.smoothstep(0, 0.65).mul(inner.pow(1.3)).mul(look.soft), up).mul(long.div(whole)).toConst()
      const haze = share.mul(falling.mul(look.full).add(look.dust)).mul(mix(y.smoothstep(0, 9).mul(0.85).add(0.15), pours, falling))
      const edge = side.mul(mix(up.mul(look.fade - look.edge).add(look.edge), pours, falling))
      sum.assign(haze.add(edge).mul(wide.reciprocal().mul(radius).pow(0.8).min(2.2)).mul(mote.mul(0.6).add(0.7)))
    })
    return sum.mul(look.beam).mul(before(p.length().sub(r)))
  }
  const beam = additive('Light beam')
  // Gold on a blue sky would become pink, so the shaft of the beginning covers a part of the sky behind it. Buildings only become brighter, and at rest it covers nothing.
  beam.blendDst = THREE.OneMinusSrcAlphaFactor
  beam.fragmentNode = Fn(() => {
    const ahead = positionWorld.sub(cameraPosition).normalize().toConst()
    const sum = gathered(cameraPosition.sub(centre.xyz).toConst(), ahead, reach().toConst(), outside => clear.mul(leaves(outside))).toConst()
    // Where most of it gathers it is almost white with heat.
    const hot = mix(rich, tone, sum.smoothstep(look.hot[0]!, look.hot[1]!)).toConst()
    return vec4(mix(tone, hot, falling.mul(look.gold)).mul(sum), sum.mul(falling).mul(look.cover).min(0.8).mul(ahead.y.smoothstep(0.04, 0.3)))
  })()

  const mirrored = (origin: N, direction: N, far: N): N => {
    const o = origin.sub(centre.xyz).toConst(), t = o.y.negate().div(direction.y).toConst()
    const meets = direction.y.lessThan(-1e-4).and(t.lessThan(far.add(2))), away = o.xz.add(direction.xz.mul(t)).length().toConst()
    const floor = meets.select(away.smoothstep(radius + 0.06, radius - 0.06), float(0)), rim = away.sub(radius).abs().smoothstep(0.16, 0.05)
    return tone.mul(gathered(o, direction, far, () => float(1)).add(floor.mul(landed).mul(rim.mul(1.2).add(look.wash + 0.25))))
  }

  function additive(name: string): N {
    const material = new THREE.NodeMaterial() as N
    Object.assign(material, {
      name, transparent: true, depthWrite: false, depthTest: false, side: THREE.BackSide, fog: false, lights: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    })
    return material
  }
  /** A shape that covers the pixels of one part. The form itself is computed for each pixel. */
  const add = (material: N, parent: { add(object: any): void }, top = 1, bottom = 1) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, 1, 32).translate(0, 0.5, 0), material)
    mesh.name = material.name
    mesh.castShadow = false
    mesh.matrixAutoUpdate = false
    parent.add(mesh)
    return mesh
  }
  // Thirty-two sides around a circle.
  const round = 1 / Math.cos(Math.PI / 32)
  const meshes = [
    add(pool, engine.marks), add(curtain, engine.scene), add(beam, engine.scene, narrow * round, radius * round),
  ]
  const now: Light = { x: 0, y: 0, z: 0, above: 0, moving: false }, at = new THREE.Vector3()
  const lamp = engine.light.flash(at, { radius: 11, color: sun, power: 9, life: Infinity })
  let own = 0, left = 0
  /** Grows quickly towards a goal, the same at every frame rate. */
  const ease = (value: N, goal: number, dt: number, speed: number) => { value.value += (goal - value.value) * (1 - Math.exp(-dt * speed)) }

  return {
    mirrored: mirrored as LightView['mirrored'],
    update({ state, tick, time: seconds, dt, self, points }: ViewFrame) {
      lightAt(state, tick, now)
      const { above, moving } = now, { x, y, z } = restOf(state, tick, now), air = landing(state, tick) > 0
      centre.value.set(x, y, z, above)
      time.value = seconds % 1000
      if (air) falling.value = 1
      else ease(falling, 0, dt, 3)
      if (!air && landed.value === 0) flare.value = 1
      else ease(flare, 0, dt, 3.5)
      landed.value = air ? 0 : 1
      foot.value = air ? now.y - y : 0
      // Its dust streams down with it and stands almost still later.
      flow.value = (flow.value + dt * (0.012 + falling.value * 0.16)) % 1
      const over = headOver(x, z)
      head.value.set(tower.x + over.x, tower.head, tower.z + over.z)

      const holder = state.holder
      ease(held, holder >= 0 ? 1 : 0, dt, 10)
      ease(fight, holder === CONTESTED ? 1 : 0, dt, 10)
      ease(inside, self.alive && lit(now, self) ? 1 : 0, dt, 14)
      ease(swift, moving ? 1 : 0, dt, moving ? 60 : 6)
      way.value = holder >= 0 ? state.beat / TICK : 0
      left = holder === kit.slot && points[kit.slot] > own ? 1 : Math.max(0, left - dt / look.beat)
      own = points[kit.slot] ?? 0
      pulse.value = 1 + look.pulse * left * left
      if (holder >= 0) accent.value.set(colors[holder])

      const [marks, wall, shaft] = meshes, low = y - shape.below - 0.1, high = above + shape.below + 0.2, wide = (radius + look.reach) * round
      marks.matrix.makeScale(wide, high, wide).setPosition(x, low, z)
      wall.matrix.makeScale(wide, look.tall + shape.below + 0.1 + (above > shape.above ? upper : 0), wide).setPosition(x, low, z)
      shaft.matrix.set(1, head.value.x - x, 0, x, 0, tower.head - y, 0, y, 0, head.value.z - z, 1, z, 0, 0, 0, 1)
      for (const mesh of meshes) { mesh.matrixWorldNeedsUpdate = true; mesh.frustumCulled = false }
      lamp.move(at.set(now.x, now.y + 3.2, now.z))
    },
    dispose() {
      lamp.end()
      ground.map.dispose()
      for (const mesh of meshes) { mesh.removeFromParent(); mesh.geometry.dispose(); (mesh.material as { dispose(): void }).dispose() }
    },
  }
}

/** A pixel below the first height belongs to the yard, one below the second to the upper round, all others to the gallery and the Crown. */
const storeys = [upper - 0.55, 8.45] as const

/**
 * Everything that stands still, seen from above. Red, green and blue say how far it reaches up in each storey from the floor on,
 * alpha where the next part begins above the yard. A step belongs to its higher side, so walls count as still as well.
 */
function heights(THREE: ViewKit['THREE'], solids: ViewKit['level']['solids']) {
  const cell = 0.125, margin = shape.radius + look.reach + 0.5, places = Object.values(track.places), none = 60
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

/** Soft random values that repeat after 64 steps, for threads of dust. */
function noise(THREE: ViewKit['THREE']) {
  const size = 64, raw = new Float32Array(size * size), data = new Uint8Array(size * size * 4)
  let seed = 7
  for (let i = 0; i < raw.length; i++) raw[i] = (seed = seed * 16807 % 2147483647) / 2147483647
  const read = (x: number, y: number) => raw[(y & size - 1) * size + (x & size - 1)]
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // Two sizes of grain. The coarse one also repeats.
    const u = x / 4, v = y / 4, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, part = size / 4
    const at = (a: number, b: number) => read((i + a) % part * 3 + 1, (j + b) % part * 3 + 2)
    const coarse = (at(0, 0) * (1 - f) + at(1, 0) * f) * (1 - g) + (at(0, 1) * (1 - f) + at(1, 1) * f) * g
    data.fill(Math.round(255 * (coarse * 0.65 + read(x, y) * 0.35)), (y * size + x) * 4, (y * size + x) * 4 + 4)
  }
  const map = new THREE.DataTexture(data, size, size)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.magFilter = map.minFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}
