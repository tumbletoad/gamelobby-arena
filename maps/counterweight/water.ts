// The water of Counterweight: groundwater that comes up when the great wheel has let go. It boils and is thick with stone dust while it
// rises. Over the head of the tower it lies calm and clear, so that the bridge and everybody on it can be read from any side.
// One surface looks through itself at the solid world behind it, so depth colour, soft edges and foam follow from what really stands there.
import type { Material } from 'three/webgpu'
import type { ViewFrame, ViewKit } from '../../src/map/view.ts'
import { head, water } from './plan.ts'
import { rise } from './sim.ts'

// The exact node types of three.js make long expressions slow to check and full of casts, so shader code here is untyped.
type N = any

export interface Water {
  update(frame: ViewFrame): void
  /** Lets a solid material get wet up to the highest water of this round, and shows moving light on it under water. */
  soak(material: Material): void
  dispose(): void
}

/** Part of the light that one metre of water takes: full of dust, once it has settled, and for a diver in either. People fight down there, so a diver looks
 * through thin and bright water: a runner stays dark before it as far as a tool reaches. Thick or dark water hides everybody after a few metres. */
const dusty = [1.9, 0.95, 0.98], settled = [1.05, 0.3, 0.32], stirred = [0.034, 0.014, 0.0147], diver = [0.036, 0.015, 0.0158]
/** What the water sends back of the light that falls in, dusty and settled. */
const milk = [0.075, 0.2, 0.19], still = [0.03, 0.125, 0.125]
const crew = 8
/** Metres per second at which the wet line goes down again. */
const drying = 3

export function createWater({ THREE, TSL, engine, level }: Pick<ViewKit, 'THREE' | 'TSL' | 'engine' | 'level'>): Water {
  const { cameraPosition, float, Fn, fract, If, int, Loop, mix, normalWorldGeometry, positionGeometry, positionView, positionWorld, screenUV, sin, texture, uniform, uniformArray, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>
  const { frame, light } = engine as unknown as { frame: N; light: N }
  const up = vec3(0, 1, 0), time = uniform(0), surface = uniform(water.dry)
  /** The highest wet line. It dries off when a round begins again. */
  const mark = uniform(water.dry)
  /** 0 while the shaft is dry. */
  const shown = uniform(0)
  /** 1 while the water comes up at full speed and 0 when it stands. `clear` is 1 over the head. */
  const boil = uniform(0), clear = uniform(0)
  /** Where somebody wades: place, speed, and 0 for nobody. */
  const waders = Array.from({ length: crew }, () => new THREE.Vector4()), wading = uniformArray(waders, 'vec4')

  const picture = new THREE.DataTexture(waves(), GRID, GRID)
  picture.wrapS = picture.wrapT = THREE.RepeatWrapping
  picture.minFilter = THREE.LinearMipmapLinearFilter
  picture.magFilter = THREE.LinearFilter
  picture.generateMipmaps = true
  picture.anisotropy = engine.assets.anisotropy
  picture.needsUpdate = true

  /** Slope along x and z, height and foam of one layer of small waves. */
  const layer = (at: N, size: number, angle: number, speed: number) => {
    const c = Math.cos(angle), s = Math.sin(angle)
    const turned = vec2(at.x.mul(c).add(at.y.mul(s)), at.y.mul(c).sub(at.x.mul(s))).div(size)
    const read = texture(picture, turned.add(vec2(fract(time.mul(speed / size)), 0))).toConst()
    const lean = read.xy.mul(2).sub(1).toConst()
    return { slope: vec2(lean.x.mul(c).sub(lean.y.mul(s)), lean.x.mul(s).add(lean.y.mul(c))), height: read.z, foam: read.w }
  }
  const sunlight = vec3(light.color), towards = vec3(light.direction)
  const loss = (metres: N, part: N) => part.mul(metres.negate()).exp()
  /** Light on a flat white thing at this place, as brightness. */
  const falling = (at: N, sun: N) => light.volume.sample(at, up).irradiance(up).add(sunlight.mul(towards.y.max(0)).mul(sun)).div(Math.PI)
  const murk = mix(vec3(...dusty), vec3(...settled), clear), body = mix(vec3(...milk), vec3(...still), clear)

  const material = new THREE.NodeMaterial()
  material.name = 'Flood'
  Object.assign(material, glass(THREE), { side: THREE.DoubleSide, looksThrough: true })
  material.fragmentNode = Fn(() => {
    const at = positionWorld.xz.toConst(), way = cameraPosition.sub(positionWorld).toConst(), far = way.length().toConst(), view = way.div(far).toConst()
    const own = positionView.z.negate().toConst()
    // Rings around everybody who wades, and foam behind the fast ones.
    const stir = vec3(0).toVar()
    Loop({ start: int(0), end: int(crew), type: 'int', condition: '<' }, ({ i }: N) => {
      const w = wading.element(i).toConst(), away = at.sub(w.xy).toConst(), reach = away.length().max(0.05).toConst()
      const near = reach.mul(-1.15).exp().mul(w.w).toConst()
      stir.addAssign(vec3(away.div(reach).mul(sin(reach.mul(9).sub(time.mul(11)))).mul(near).mul(w.z.mul(0.05).add(0.05)), near.mul(w.z.mul(0.16).add(0.1))))
    })
    const small = [layer(at, 6.1, 0.4, 0.2), layer(at, 2.4, 2.5, 0.16), layer(at, 1.05, 4.4, 0.12)]
    const weights = [0.09, 0.075, 0.05], rough = boil.mul(2.2).add(0.55).toConst()
    let lean = stir.xy
    small.forEach(({ slope }, i) => { lean = lean.add(slope.mul(weights[i]).mul(rough)) })
    const slope = lean.toConst(), spread = far.smoothstep(6, 60).mul(0.1).add(0.05).add(boil.mul(0.1)).toConst()

    const color = vec3(0).toVar(), cover = float(1).toVar()
    const solid = frame.distance(screenUV).toConst()

    If(view.y.greaterThan(0), () => {
      const n = vec3(slope.x.negate(), 1, slope.y.negate()).normalize().toConst()
      const path = solid.sub(own).max(0).mul(far).div(own).toConst(), deepness = path.mul(view.y).toConst()
      const through = loss(path, murk).toConst(), sun = light.shadow.visibility(positionWorld, up, light.direction).toConst()
      const lit = falling(positionWorld, sun).toConst()

      const mirrored = view.negate().reflect(n).toConst(), ray = vec3(mirrored.x, mirrored.y.abs().max(0.02), mirrored.z).normalize().toConst()
      const facing = n.dot(view).clamp(0.02, 1).toConst()
      // At a flat angle calm water would be a mirror and hide what lies in it. It never takes more than a part here.
      const turned = spread.oneMinus().sub(0.02).mul(facing.oneMinus().pow(5)).add(0.02).mul(mix(float(0.85), float(0.5), clear)).toConst()
      const dim = light.volume.sample(positionWorld, vec3(0)).mean.dot(vec3(0.2126, 0.7152, 0.0722)).max(1e-4)
      const image = light.reflections.sample(positionWorld, ray, spread, dim).toConst()

      const h = view.add(towards).normalize().toConst(), a2 = spread.pow(4).toConst(), nh = n.dot(h).clamp(0, 1).toConst()
      const d = nh.mul(nh).mul(a2.sub(1)).add(1), lh = towards.dot(h).clamp(0.1, 1)
      const glint = a2.div(d.mul(d).mul(Math.PI)).mul(0.25).div(lh.mul(lh).mul(spread.add(0.5))).mul(turned.max(0.02)).mul(n.dot(towards).max(0)).min(18)

      // Foam: patches that boil up, whoever wades, and a line where the water touches something. The last one draws the bridge.
      const patches = small[0].height.smoothstep(0.55, 0.85).mul(boil).mul(0.75)
      const touch = deepness.smoothstep(mix(float(0.3), float(0.2), clear), 0).mul(0.62)
      const lace = small[1].foam.mul(0.6).add(small[2].foam.mul(0.4)).toConst()
      const amount = patches.max(touch).max(stir.z).clamp(0, 1).toConst()
      const foam = lace.smoothstep(amount.oneMinus(), amount.mul(-0.55).add(1.12)).mul(amount.smoothstep(0, 0.12)).mul(0.85).toConst()

      const top = mix(image, vec3(0.72, 0.76, 0.74).mul(lit), foam).toConst(), share = foam.max(turned).toConst()
      const shine = sunlight.mul(sun).mul(glint).mul(foam.oneMinus()).toConst(), edge = path.smoothstep(0, 0.05).toConst()
      /** The water itself, for light that comes back through `left` of it. */
      const flood = (left: N, seen: N) => light.air.apply(mix(body.mul(lit).mul(left.oneMinus()), top, share).add(shine), positionWorld, seen)
      If(frame.clear.greaterThan(0.5), () => {
        // What lies in the water stays where it is. A picture that bends under the waves tears at every edge, and it costs somebody the shot.
        const behind = frame.through(screenUV).toConst()
        color.assign(mix(behind, behind.mul(through).mul(share.oneMinus()).add(flood(through, through.y.mul(share.oneMinus()).oneMinus())), edge))
      }).Else(() => {
        // The low level has no picture of what lies behind. It lays the water over it.
        cover.assign(through.y.mul(share.oneMinus()).oneMinus().mul(edge))
        color.assign(flood(through, cover).mul(edge))
      })
    }).Else(() => {
      // From below: a bright ceiling with light running over it, so a diver sees at once where the air is. Straight overhead one looks through it, and
      // at a flat angle it closes with the distance of what stands behind it, so two who meet at the surface see each other whole.
      // Eyes right below it look along it. A closed ceiling would cut every wall in two at their height and hide the green signs, so it only closes as they go down.
      const down = surface.sub(cameraPosition.y).smoothstep(0.1, 1.4).mul(0.78).add(0.22).toConst()
      const steep = vec3(slope.x, -1, slope.y).normalize().dot(view).toConst()
      const lit = falling(positionWorld.add(vec3(0, 0.3, 0)), float(0.6)).toConst()
      const cells = small[0].foam.mul(small[1].foam).mul(1.5).add(small[1].height.sub(0.5).mul(0.5)).toConst()
      const sheen = vec3(0.3, 0.62, 0.58).mul(lit).mul(cells.add(0.82)), reach = solid.mul(far).div(own)
      const share = mix(float(0.24), steep.smoothstep(0.85, 0.4).mul(0.42).add(0.5), reach.smoothstep(16, 36)).mul(down).toConst()
      const beyond = frame.clear.greaterThan(0.5)
      cover.assign(beyond.select(float(1), share))
      color.assign(sheen.mul(share).add(beyond.select(frame.through(screenUV).mul(vec3(1).sub(vec3(0.3, 0.05, 0.08).mul(down))), vec3(0)).mul(share.oneMinus())))
    })
    return vec4(color, cover)
  })()

  // The smoothing over time keeps thin lines of the past where nothing moves, and glass cannot tell it that waves do. Without this every crest leaves a row of
  // dots behind. It adds no colour, only the number with which solid things say that they move.
  const restless = new THREE.NodeMaterial()
  restless.name = 'Flood moves'
  Object.assign(restless, glass(THREE), { side: THREE.DoubleSide, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor })
  restless.fragmentNode = vec4(0, 0, 0, 0.1)

  // What a diver sees: the whole picture behind the water between the eye and the first solid thing, up to the surface.
  const dive = new THREE.NodeMaterial()
  dive.name = 'Under water'
  Object.assign(dive, glass(THREE), { depthTest: false })
  dive.vertexNode = vec4(positionGeometry.xy.mul(cameraPosition.y.lessThan(surface).select(float(1), float(0))), 0.5, 1)
  dive.fragmentNode = Fn(() => {
    const there = frame.position(screenUV).toConst(), way = there.sub(cameraPosition).toConst(), far = way.length().max(1e-3).toConst()
    const part = there.y.greaterThan(surface).select(surface.sub(cameraPosition.y).div(way.y.max(1e-4)), float(1)).clamp(0, 1)
    const left = loss(far.min(400).mul(part), mix(vec3(...stirred), vec3(...diver), clear)).toConst()
    const overhead = falling(vec3(cameraPosition.x, surface.add(0.3), cameraPosition.z), float(0.6)).toConst()
    // Lighter towards the air and darker towards the ground.
    const glow = way.y.div(far).smoothstep(-0.75, 0.6).mul(1.8).add(1).mul(cameraPosition.y.sub(surface).mul(0.03).exp())
    return vec4(body.mul(overhead).mul(glow).mul(left.oneMinus()), left.y.oneMinus())
  })()

  const { min, max } = level.water[0]!, margin = 0.1
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(max[0] - min[0] + 2 * margin, max[2] - min[2] + 2 * margin).rotateX(-Math.PI / 2), material as unknown as Material)
  mesh.name = 'Flood'
  mesh.renderOrder = -1
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), dive)
  veil.name = 'Under water'
  veil.frustumCulled = false
  veil.renderOrder = 5
  const moves = new THREE.Mesh(mesh.geometry, restless)
  moves.name = 'Flood moves'
  mesh.add(moves)
  engine.scene.add(mesh, veil)

  const eye = light.air.eye.value as { y: number }
  let clock = 0, before: number = water.dry
  return {
    update({ dt, machine, runners }) {
      const height = machine.water[0]!
      clock = (clock + dt) % 3600
      time.value = clock
      // It takes a moment to calm down.
      const speed = dt > 0 ? Math.max(0, Math.min(1, (height - before) / dt / rise.speed)) : 0
      boil.value += (speed - boil.value) * Math.min(1, dt * 1.4)
      before = surface.value = mesh.position.y = height
      mark.value = Math.max(height, mark.value - dt * drying)
      clear.value = Math.max(0, Math.min(1, (height - head + 0.8) / 1.1))
      mesh.visible = height > water.dry + 0.01
      shown.value = Number(mesh.visible)
      veil.visible = mesh.visible && eye.y < height + 0.4
      waders.forEach((w, i) => {
        const r = runners[i]
        if (r?.alive && r.y < height && r.y + 1.9 > height) w.set(r.x, r.z, Math.min(8, Math.hypot(r.vx, r.vz)), 1)
        else w.w = 0
      })
    },
    soak(solid) {
      const m = solid as N
      if (!m.colorNode || !m.roughnessNode) return
      const { y } = positionWorld, run = texture(picture, vec2(positionWorld.x.add(positionWorld.z).mul(0.21), y.mul(0.03))).level(float(1)).z
      const top = mark.add(run.mul(0.36)).sub(0.06).toVar(), damp = y.smoothstep(top.add(0.1), top.sub(0.08)).toVar()
      const under = surface.sub(y).toVar(), sunk = under.smoothstep(0, 0.12).toVar()
      // Stone under water is about as light as dry stone, so a runner stands out before a near wall as well.
      // Two layers of the same waves, laid along the way of the sun, so the light on the floor runs with the water over it.
      const cast = positionWorld.xz.add(towards.xz.div(towards.y.max(0.3)).mul(under)).toVar()
      const net = (size: number, angle: number, speed: number) => layer(cast, size, angle, speed).foam
      const bright = net(3.1, 0.3, 0.3).mul(net(2.3, 2.4, 0.26)).mul(4.6).add(1.2).toVar(), flat = normalWorldGeometry.y.smoothstep(0.2, 0.7).mul(0.2).add(0.8)
      const tone = mix(float(1), bright, sunk.mul(flat).mul(under.max(0).mul(-0.16).exp()))
      // The edge of the water, drawn on whatever stands in it, never thinner than a few pixels.
      const wide = positionWorld.distance(cameraPosition).mul(0.0022).add(0.022).toVar(), rim = under.sub(run.sub(0.5).mul(0.05)).abs().smoothstep(wide.mul(1.5), wide.mul(0.7)).mul(shown).toVar()
      const color = m.colorNode
      m.colorNode = vec4(mix(color.rgb.mul(mix(vec3(1), color.rgb.pow(vec3(0.35)).mul(0.9), damp)).mul(tone), vec3(0.8, 0.9, 0.88), rim.mul(0.85)), color.a)
      m.roughnessNode = mix(m.roughnessNode, m.roughnessNode.mul(0.32).add(0.04), damp)
    },
    dispose() { for (const part of [picture, material, restless, dive, mesh.geometry, veil.geometry]) part.dispose() },
  }
}

/** Light with its own cover, as the effects of the core do it. The alpha of the picture belongs to the frame. */
const glass = (THREE: ViewKit['THREE']) => ({
  transparent: true, depthWrite: false, forceSinglePass: true, fog: false, lights: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
})

const GRID = 128

/** A square of small waves that repeats: slope along both sides, height, and the lace of old foam. */
function waves(): Uint8Array {
  const out = new Uint8Array(GRID * GRID * 4), random = dice(23)
  const height = new Float32Array(GRID * GRID), across = new Float32Array(GRID * GRID), along = new Float32Array(GRID * GRID)
  const turn = 2 * Math.PI / GRID
  for (let n = 0; n < 36; n++) {
    const size = 1.6 * 13 ** (n / 35), angle = random() * 2 * Math.PI, kx = Math.round(size * Math.cos(angle)), ky = Math.round(size * Math.sin(angle)), k = Math.hypot(kx, ky)
    if (!k) continue
    const strength = k ** -1.55, phase = random() * 2 * Math.PI
    const cx = Array.from({ length: GRID }, (_, x) => Math.cos(kx * x * turn + phase)), sx = Array.from({ length: GRID }, (_, x) => Math.sin(kx * x * turn + phase))
    for (let y = 0; y < GRID; y++) {
      const cy = Math.cos(ky * y * turn), sy = Math.sin(ky * y * turn)
      for (let x = 0, at = y * GRID; x < GRID; x++, at++) {
        height[at] += (sx[x] * cy + cx[x] * sy) * strength
        const change = (cx[x] * cy - sx[x] * sy) * strength
        across[at] += change * kx
        along[at] += change * ky
      }
    }
  }
  const spread = (values: Float32Array) => Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length)
  const steep = 0.34 / spread(across), tall = 0.19 / spread(height), foam = lace(random)
  for (let i = 0; i < height.length; i++) {
    out[i * 4] = byte(0.5 + across[i] * steep / 2)
    out[i * 4 + 1] = byte(0.5 + along[i] * steep / 2)
    out[i * 4 + 2] = byte(0.5 + height[i] * tall)
    out[i * 4 + 3] = byte(foam[i])
  }
  return out
}
const byte = (value: number) => Math.max(0, Math.min(255, Math.round(value * 255)))

/** Bubbles that grew into each other: bright walls between round cells, in two sizes. */
function lace(random: () => number): Float32Array {
  const out = new Float32Array(GRID * GRID)
  for (const [cells, share] of [[6, 0.62], [13, 0.38]]) {
    const points = Float32Array.from({ length: cells * cells * 2 }, random), scale = cells / GRID
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
      const px = x * scale, py = y * scale, cx = Math.floor(px), cy = Math.floor(py)
      let first = 9, second = 9
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const at = ((cy + j + cells) % cells * cells + (cx + i + cells) % cells) * 2
        const dx = cx + i + points[at] - px, dy = cy + j + points[at + 1] - py, far = Math.sqrt(dx * dx + dy * dy)
        if (far < first) { second = first; first = far } else if (far < second) second = far
      }
      out[y * GRID + x] += Math.max(0, 1 - (second - first) * 2.1) * share
    }
  }
  return out
}

function dice(seed: number) {
  return () => {
    seed = seed + 0x6d2b79f5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
