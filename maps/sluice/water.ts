// The water of Sluice: two chambers that rise and fall, and the sea around the works.
// One surface material looks through the water at the solid world behind it, so depth colour, soft edges and foam follow from what really stands there.
import type { Material } from 'three/webgpu'
import type { ViewFrame, ViewKit } from '../../src/map/view.ts'
import { distance } from './coast.ts'
import { CELL, field, mouthFloor, mouthHeight, mouths, Ripples } from './ripples.ts'
import { deep, sea } from './plan.ts'

// The exact node types of three.js make long expressions slow to check and full of casts, so shader code here is untyped.
type N = any

export interface Water {
  update(frame: ViewFrame): void
  /** Something hit the surface or went off near it. */
  strike(x: number, y: number, z: number, radius: number, power: number): void
  /** Lets a solid material get wet below the highest water of its chamber, and shows moving light on it under water. */
  soak(material: Material): void
  dispose(): void
}

/** Part of the light that one metre of water takes, for somebody who looks in from above and for a diver. */
const murk = [2.5, 1.55, 1.7], clear = [0.24, 0.1, 0.105]
/** What the water sends back of the light that falls in. */
const body = [0.026, 0.092, 0.086]

export function createWater({ THREE, TSL, engine, level }: Pick<ViewKit, 'THREE' | 'TSL' | 'engine' | 'level'>): Water {
  const {
    abs, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cos, float, Fn, fract, If, int, Loop, Break, mix, positionGeometry, positionView, positionWorld,
    screenCoordinate, screenUV, sin, texture, uniform, uniformArray, attribute, uv, vec2, vec3, vec4,
  } = TSL as unknown as Record<string, N>
  const { frame, light } = engine as unknown as { frame: N; light: N }
  const up = vec3(0, 1, 0)

  const time = uniform(0)
  /** Surface and highest wet line of both chambers. */
  const heights = uniformArray([deep, deep], 'float'), marks = uniformArray([deep, deep], 'float')
  /** 0 on the low level, which leaves the march for reflections out. */
  const steps = uniform(0, 'int')
  const flows = new Float32Array(6), flowing = uniformArray(Array.from(flows), 'float')
  /** How far the floor below each mouth is wet, in metres. */
  const puddles = new Float32Array(6), spreading = uniformArray(Array.from(puddles), 'float')

  const picture = new THREE.DataTexture(waves(), GRID, GRID)
  picture.wrapS = picture.wrapT = THREE.RepeatWrapping
  picture.minFilter = THREE.LinearMipmapLinearFilter
  picture.magFilter = THREE.LinearFilter
  picture.generateMipmaps = true
  picture.anisotropy = engine.assets.anisotropy
  picture.needsUpdate = true

  const ripples = new Ripples()
  const tank = new THREE.DataTexture(ripples.pixels, field.width, field.depth * 2)
  tank.minFilter = tank.magFilter = THREE.LinearFilter
  tank.needsUpdate = true

  /** Slope along x and z, height and foam pattern of one layer of small waves. */
  const layer = (at: N, size: number, angle: number, speed: number) => {
    const c = Math.cos(angle), s = Math.sin(angle)
    const turned = vec2(at.x.mul(c).add(at.y.mul(s)), at.y.mul(c).sub(at.x.mul(s))).div(size)
    const read = texture(picture, turned.add(vec2(fract(time.mul(speed / size)), 0))).toConst()
    const lean = read.xy.mul(2).sub(1).toConst()
    return { slope: vec2(lean.x.mul(c).sub(lean.y.mul(s)), lean.x.mul(s).add(lean.y.mul(c))), height: read.z, foam: read.w }
  }
  /** Slope and foam of the wave tank at a place in the world. */
  const stirred = (at: N) => {
    const side = at.x.lessThan(0).select(float(-1), float(1)).toConst(), own = at.mul(side).toConst()
    const cell = own.sub(vec2(field.u, field.s)).div(CELL)
    const place = vec2(cell.x.clamp(0.5, field.width - 0.5).div(field.width), cell.y.clamp(0.5, field.depth - 0.5).div(field.depth * 2).add(side.mul(0.25).add(0.25)))
    const read = texture(tank, place).level(float(0)).toConst()
    return { slope: read.xy.mul(255).sub(128).div(127).mul(side), foam: read.z }
  }
  const sunlight = vec3(light.color), towards = vec3(light.direction)
  const loss = (metres: N, part: number[]) => vec3(...part).mul(metres.negate()).exp()
  /** Light on a flat white thing at this place, as brightness. */
  const falling = (at: N, sun: N) => light.volume.sample(at, up).irradiance(up).add(sunlight.mul(towards.y.max(0)).mul(sun)).div(Math.PI)

  function surface(open: boolean): Material {
    const material = new THREE.NodeMaterial()
    material.name = open ? 'Sea' : 'Chamber water'
    Object.assign(material, glass(THREE), { side: THREE.DoubleSide, looksThrough: true })
    material.fragmentNode = Fn(() => {
      const at = positionWorld.xz.toConst(), way = cameraPosition.sub(positionWorld).toConst(), far = way.length().toConst(), view = way.div(far).toConst()
      const own = positionView.z.negate().toConst()

      // Waves. Texture levels calm them with the distance, and what gets lost makes the reflection wider.
      const small = open ? [layer(at, 47, 0.5, 2.6), layer(at, 17, -0.35, 1.9), layer(at, 5.3, 1.2, 1.1), layer(at, 1.7, 2.6, 0.7)] : [layer(at, 5.1, 0.4, 0.16), layer(at, 2.3, 2.5, 0.13), layer(at, 0.95, 4.4, 0.1)]
      const weights = open ? [0.42, 0.34, 0.26, 0.2] : [0.10, 0.10, 0.07]
      const stir = open ? { slope: vec2(0), foam: float(0) } : stirred(at)
      const rough = stir.foam.mul(2.2).add(1).toConst()
      let lean = stir.slope
      small.forEach(({ slope }, i) => { lean = lean.add(slope.mul(weights[i]).mul(rough)) })
      const slope = lean.toConst()
      const spread = far.smoothstep(open ? 15 : 6, open ? 400 : 60).mul(open ? 0.24 : 0.12).add(0.045).toConst()

      const above = view.y.greaterThan(0).toConst()
      const color = vec3(0).toVar(), cover = float(1).toVar()
      const bend = cameraViewMatrix.mul(vec4(slope.x.negate(), 0, slope.y.negate(), 0)).xy.toConst()
      const solid = frame.distance(screenUV).toConst()

      If(above, () => {
        const n = vec3(slope.x.negate(), 1, slope.y.negate()).normalize().toConst()
        const path = solid.sub(own).max(0).mul(far).div(own).toConst(), deepness = path.mul(view.y).toConst()
        const through = loss(path, murk).toConst(), sun = light.shadow.visibility(positionWorld, up, light.direction).toConst()
        const lit = falling(positionWorld, sun).toConst()

        // Reflection: the nearest room or the sky, and what stands on the screen in front of it.
        const facing = n.dot(view).clamp(0.02, 1).toConst()
        const mirrored = view.negate().reflect(n).toConst()
        const ray = vec3(mirrored.x, mirrored.y.abs().max(0.02), mirrored.z).normalize().toConst()
        const turned = spread.oneMinus().max(0.02).sub(0.02).mul(facing.oneMinus().pow(5)).add(0.02).toConst()
        const dim = light.volume.sample(positionWorld, vec3(0)).mean.dot(vec3(0.2126, 0.7152, 0.0722)).max(1e-4)
        // The open sea is never calm enough for a clear picture of the clouds. Seen sharply, their edges run over the waves like oil.
        const image = light.reflections.sample(positionWorld, ray, open ? spread.max(0.42) : spread, dim).toVar()
        if (!open) image.assign(march(ray, image))

        // The sun itself.
        const h = view.add(towards).normalize().toConst(), a2 = spread.pow(4).toConst(), nh = n.dot(h).clamp(0, 1).toConst()
        const d = nh.mul(nh).mul(a2.sub(1)).add(1), lh = towards.dot(h).clamp(0.1, 1)
        const glint = a2.div(d.mul(d).mul(Math.PI)).mul(0.25).div(lh.mul(lh).mul(spread.add(0.5))).mul(turned.max(0.02)).mul(n.dot(towards).max(0)).min(40)

        // Foam where water is stirred, and a thin line where it touches something.
        const crowd = open ? small[1].height.smoothstep(0.66, 0.9).mul(0.42).mul(far.smoothstep(500, 60)) : stir.foam
        const touch = deepness.smoothstep(open ? 0.9 : 0.16, 0).mul(open ? sin(time.mul(0.7).add(small[1].height.mul(9))).mul(0.25).add(0.6) : float(0.42))
        const lace = small[open ? 2 : 1].foam.mul(0.65).add(small[open ? 1 : 2].foam.mul(0.35)).toConst()
        const amount = crowd.max(touch).clamp(0, 1).toConst()
        const foam = lace.smoothstep(amount.oneMinus(), amount.mul(-0.55).add(1.12)).mul(amount.smoothstep(0, 0.12)).mul(0.88).toConst()

        const top = mix(image, vec3(0.72, 0.76, 0.75).mul(lit), foam).toConst(), share = foam.max(turned).toConst()
        const shine = sunlight.mul(sun).mul(glint).mul(foam.oneMinus()).toConst()
        const edge = path.smoothstep(0, 0.05).toConst()
        /** The water itself, for light that comes back through `left` of it. */
        const water = (left: N, seen: N) => {
          const near = light.air.apply(mix(vec3(...body).mul(lit).mul(left.oneMinus()), top, share).add(shine), positionWorld, seen)
          // Far out the sea fades into the same mist as the foot of the coast.
          return open ? mix(near, distance({ TSL, engine })(float(0.85)).mul(seen), far.smoothstep(170, 1100).mul(0.62)) : near
        }
        If(frame.clear.greaterThan(0.5), () => {
          // The floor bends under the waves. A pixel that would show something in front of the water stays where it is.
          const moved = screenUV.add(bend.mul(vec2(-1, 1)).mul(deepness.clamp(0, 1.4)).mul(0.42).div(own.max(0.6))).toConst()
          const there = frame.distance(moved).toConst(), fits = there.greaterThan(own.add(0.02)).toConst()
          const passed = loss(fits.select(there, solid).sub(own).max(0).mul(far).div(own), murk).toConst()
          const whole = frame.through(fits.select(moved, screenUV)).mul(passed).mul(share.oneMinus()).add(water(passed, passed.y.mul(share.oneMinus()).oneMinus()))
          color.assign(mix(frame.through(screenUV), whole, edge))
        }).Else(() => {
          // The low level has no picture to bend. It lays the water over what is there.
          cover.assign(through.y.mul(share.oneMinus()).oneMinus().mul(edge))
          color.assign(water(through, cover).mul(edge))
        })
      }).Else(() => {
        // From below: a bright window overhead, and at a flat angle the green of the water itself. It closes with the distance of what stands behind it,
        // so two who swim in one basin see each other whole. The bend ends where a body goes through the surface, and stays smaller than a head.
        const n = vec3(slope.x, -1, slope.y).normalize().toConst()
        const closed = n.dot(view).smoothstep(0.62, 0.22).toConst()
        const lit = falling(positionWorld.add(vec3(0, 0.3, 0)), float(0.5)).toConst()
        const sheen = vec3(...body).mul(2.1).mul(lit).mul(small[1].height.mul(0.5).add(0.75))
        const moved = screenUV.add(bend.clamp(-0.12, 0.12).mul(vec2(-1, 1)).mul(solid.sub(own).div(solid.max(0.1)).clamp(0, 1)).mul(0.1).div(own.max(1))).toConst()
        const there = frame.distance(moved).toConst(), clear = frame.clear.greaterThan(0.5).toConst(), fits = clear.and(there.greaterThan(own.add(0.02))).toConst()
        const reach = fits.select(there, solid).mul(far).div(own).toConst(), hides = closed.mul(0.92).mul(mix(float(0.34), float(1), reach.smoothstep(16, 36))).toConst()
        cover.assign(clear.select(float(1), hides.max(0.12)))
        color.assign(mix(frame.through(fits.select(moved, screenUV)).mul(vec3(0.82, 0.95, 0.93)), sheen, clear.select(hides, cover)))
      })
      return vec4(color, cover)
    })()
    return material
  }

  /** Follows a mirrored ray through the picture. It finds runners, walls and the raft above the water. */
  const march = (ray: N, other: N): N => Fn(() => {
    const found = vec3(other).toVar()
    If(steps.greaterThan(0), () => {
      const clip = cameraProjectionMatrix.mul(cameraViewMatrix).toConst()
      const spot = (q: N) => { const c = clip.mul(vec4(q, 1)).toConst(); return vec3(c.xy.div(c.w).mul(vec2(0.5, -0.5)).add(0.5), c.w) }
      const grain = fract(fract(screenCoordinate.x.mul(0.06711056).add(screenCoordinate.y.mul(0.00583715))).mul(52.9829189).add(time.mul(37))).toConst()
      const hit = float(0).toVar(), last = float(0).toVar()
      Loop({ start: int(0), end: steps, type: 'int', condition: '<' }, ({ i }: N) => {
        const reach = float(i).add(grain).add(0.4).div(float(steps)).pow(1.7).mul(24).toConst()
        const p = spot(positionWorld.add(ray.mul(reach))).toConst()
        If(p.z.lessThan(0.05).or(p.x.lessThan(0)).or(p.y.lessThan(0)).or(p.x.greaterThan(1)).or(p.y.greaterThan(1)), () => { Break() })
        const behind = p.z.sub(frame.distance(p.xy)).toConst()
        If(behind.greaterThan(0.02).and(behind.lessThan(reach.sub(last).mul(1.6).add(0.25))), () => { hit.assign(reach); Break() })
        last.assign(reach)
      })
      If(hit.greaterThan(0), () => {
        const low = last.toVar(), high = hit.toVar()
        for (let k = 0; k < 4; k++) {
          const middle = low.add(high).mul(0.5).toConst(), p = spot(positionWorld.add(ray.mul(middle))).toConst()
          If(p.z.greaterThan(frame.distance(p.xy)), () => { high.assign(middle) }).Else(() => { low.assign(middle) })
        }
        const p = spot(positionWorld.add(ray.mul(high))).toConst(), edge = p.xy.min(p.xy.oneMinus()).toConst()
        const sure = edge.x.min(edge.y).div(0.07).clamp(0, 1).mul(high.div(24).mul(-3).add(3).clamp(0, 1))
        found.assign(mix(found, frame.through(p.xy).min(vec3(40)), sure))
      })
    })
    return found
  })()

  // What a diver sees: the whole picture behind the water between the eye and the first solid thing, up to the surface.
  const diving = uniform(0), above = uniform(0)
  const dive = new THREE.NodeMaterial()
  dive.name = 'Under water'
  Object.assign(dive, glass(THREE), { depthTest: false })
  dive.vertexNode = vec4(positionGeometry.xy.mul(cameraPosition.y.lessThan(above).select(diving, float(0))), 0.5, 1)
  dive.fragmentNode = Fn(() => {
    const there = frame.position(screenUV).toConst(), way = there.sub(cameraPosition).toConst(), far = way.length().max(1e-3).toConst()
    const part = there.y.greaterThan(above).select(above.sub(cameraPosition.y).div(way.y.max(1e-4)), float(1)).clamp(0, 1)
    const left = loss(far.min(400).mul(part), clear).toConst()
    const overhead = falling(vec3(cameraPosition.x, above.add(0.3), cameraPosition.z), float(0.6)).toConst()
    const glow = way.y.div(far).mul(0.35).add(0.75).mul(cameraPosition.y.sub(above).mul(0.16).exp())
    const cover = left.y.oneMinus().toConst()
    return vec4(vec3(...body).mul(1.35).mul(overhead).mul(glow).mul(left.oneMinus()), cover)
  })()
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), dive)
  veil.name = 'Under water'
  veil.frustumCulled = false
  veil.renderOrder = 5
  veil.visible = false

  // Water that a pump pours in, a bent tube per mouth that ends at the surface.
  const jets = new THREE.NodeMaterial()
  jets.name = 'Pouring water'
  Object.assign(jets, glass(THREE), { side: THREE.DoubleSide })
  const spout = attribute('spout', 'vec4'), side = spout.w.greaterThanEqual(3).select(int(1), int(0)), surfaceHere = heights.element(side).max(attribute('ground', 'float'))
  const fall = float(mouthHeight).add(0.1).sub(surfaceHere).max(0.02).toConst()
  // A mouth under water only stirs it.
  const flow = flowing.element(int(spout.w)).mul(fall.smoothstep(0.12, 0.7)).toConst()
  const down = uv().y.toConst(), out = attribute('way', 'float')
  jets.positionNode = Fn(() => {
    const drop = down.mul(down).mul(fall).toConst(), angle = uv().x.mul(2 * Math.PI).toConst()
    const thrown = drop.mul(2 / 9.8).sqrt().mul(1.5).mul(flow)
    const wide = mix(float(0.38), float(0.30), down.min(1)).mul(flow.mul(0.4).add(0.6)), thick = mix(float(0.36), float(0.13), down.pow(0.5)).mul(flow)
    const lean = down.pow(0.6).toConst()
    const bulge = sin(angle).mul(thick).toConst()
    return vec3(spout.x.add(cos(angle).mul(wide)), spout.y.sub(drop).add(bulge.mul(lean.oneMinus())), spout.z.add(out.mul(thrown.add(bulge.mul(lean)).add(0.02))))
  })()
  jets.fragmentNode = Fn(() => {
    const metres = down.mul(down).mul(fall), runs = vec2(uv().x.mul(1.5), metres.mul(0.55).sub(time.mul(1.35))).toConst()
    const strands = texture(picture, runs.mul(vec2(1, 0.45))).w.mul(0.55).add(texture(picture, runs.mul(vec2(2.3, 0.8))).z.mul(0.6)).toConst()
    const cover = strands.smoothstep(0.2, 0.85).mul(0.62).add(0.26).mul(flow.smoothstep(0, 0.2)).mul(positionView.z.negate().mul(-1).add(frame.distance(screenUV)).smoothstep(0, 0.12)).toConst()
    const sun = light.shadow.visibility(positionWorld, up, light.direction)
    const lit = falling(positionWorld, sun).mul(mix(vec3(0.32, 0.46, 0.45), vec3(0.86, 0.9, 0.9), strands))
    return vec4(light.air.apply(lit.mul(cover), positionWorld, cover), cover)
  })()
  const pouring = new THREE.Mesh(spouts(THREE), jets)
  pouring.name = 'Pouring water'
  pouring.frustumCulled = false
  pouring.renderOrder = 2

  // Where it comes down it stands up in a low crown and runs out over the floor as foam. Under water only the crown is left.
  const splashing = new THREE.NodeMaterial()
  splashing.name = 'Splash'
  Object.assign(splashing, glass(THREE), { side: THREE.DoubleSide })
  const crown = attribute('crown', 'float'), thrownAt = fall.mul(2 / 9.8).sqrt().mul(1.5).mul(flow).add(0.02).toConst()
  splashing.positionNode = Fn(() => {
    const far = uv().y.toConst(), angle = uv().x.mul(2 * Math.PI).toConst(), wild = sin(angle.mul(5).add(time.mul(13))).mul(sin(angle.mul(3).sub(time.mul(17)))).toConst()
    const reach = mix(far.mul(1.45).add(0.12), far.mul(0.42).add(wild.mul(0.05)).add(0.3), crown).mul(flow.mul(0.5).add(0.5))
    const up = mix(float(0.018), far.mul(0.42).mul(wild.mul(0.3).add(1)), crown)
    return vec3(spout.x.add(cos(angle).mul(reach).mul(1.15)), surfaceHere.add(up), spout.z.add(out.mul(thrownAt)).add(sin(angle).mul(reach)))
  })()
  splashing.fragmentNode = Fn(() => {
    const far = uv().y.toConst(), runs = vec2(uv().x.mul(mix(float(5), float(3), crown)), far.mul(mix(float(0.95), float(0.5), crown)).sub(time.mul(mix(float(0.8), float(1.5), crown)))).toConst()
    const strands = texture(picture, runs).w.mul(0.5).add(texture(picture, runs.mul(vec2(2, 1.7))).z.mul(0.35)).add(texture(picture, runs.mul(vec2(3, 2.9))).w.mul(0.25)).toConst()
    const dry = surfaceHere.sub(attribute('ground', 'float')).smoothstep(0.12, 0.02)
    const cover = strands.smoothstep(far.mul(0.4).add(0.14), far.mul(0.4).add(0.85)).mul(far.oneMinus().smoothstep(0, 0.55)).mul(mix(dry.mul(0.75), float(0.7), crown)).mul(flow.smoothstep(0.1, 0.5)).toConst()
    const lit = falling(positionWorld, light.shadow.visibility(positionWorld, up, light.direction)).mul(vec3(0.8, 0.87, 0.87))
    return vec4(light.air.apply(lit.mul(cover), positionWorld, cover), cover)
  })()
  const splashes = new THREE.Mesh(crowns(THREE), splashing)
  splashes.name = 'Splash'
  splashes.frustumCulled = false
  splashes.renderOrder = 2

  // Surfaces. A chamber and its slot lie at one height, so they are one mesh.
  const own = surface(false), wide = surface(true)
  const pools = ['ember', 'tide'].map(team => {
    const boxes = level.water.filter(w => w.id.startsWith(team) && !w.id.endsWith('sea'))
    const mesh = new THREE.Mesh(flat(THREE, boxes.map(({ min, max }) => [min[0], min[2], max[0], max[2]])), own)
    mesh.name = team + ' water'
    return mesh
  })
  const ocean = new THREE.Mesh(flat(THREE, coastline), wide)
  ocean.name = 'Sea'
  ocean.position.y = sea
  for (const mesh of [...pools, ocean]) mesh.renderOrder = -1
  engine.scene.add(...pools, ocean, pouring, splashes, veil)

  const chambers = ['ember', 'tide'].map(team => level.water.findIndex(w => w.id === team + '/chamber'))
  const wet = [deep, deep], before = [deep, deep], eye = light.air.eye.value as { x: number; y: number; z: number }
  let clock = 0, now: ViewFrame

  const stir = () => {
    for (const [i, { u, s, way }] of [...mouths, ...mouths].entries()) {
      const strength = flows[i]
      if (strength < 0.05) continue
      const sign = i < 3 ? -1 : 1, height = heights.array[i < 3 ? 0 : 1] as unknown as number
      const reach = 0.25 + 0.55 * Math.sqrt(Math.max(0, mouthHeight - height)), shake = Math.random() * 6.3
      ripples.push((u + Math.cos(shake) * 0.3) * sign, (s + way * reach + Math.sin(shake) * 0.25) * sign, 0.42, (Math.random() * 0.022 - 0.004) * strength, 0.075 * strength)
    }
    for (const r of now.runners) {
      const x = Math.abs(r.x), height = heights.array[r.x < 0 ? 0 : 1] as unknown as number
      if (!r.alive || x < 4.5 || x > 35 || Math.abs(r.z) > 8 || r.y > height || r.y + 1.9 < height) continue
      const speed = Math.hypot(r.vx, r.vz), fast = Math.min(speed / 7, 1.4)
      ripples.push(r.x + r.vx * 0.05, r.z + r.vz * 0.05, 0.42, 0.0035 * fast + Math.abs(r.vy) * 0.0012, 0.05 * fast)
      ripples.push(r.x - r.vx * 0.07, r.z - r.vz * 0.07, 0.42, -0.003 * fast, 0.035 * fast)
    }
  }

  /** The patches on a dry floor below the mouths, with an edge as uneven as the floor. */
  const spilt = (run: N): N => {
    const side = positionWorld.x.lessThan(0).select(float(-1), float(1)), at = positionWorld.xz.mul(side).toConst(), first = positionWorld.x.lessThan(0).select(int(0), int(3))
    const uneven = texture(picture, at.mul(0.17)).level(float(1)).z.sub(0.5).mul(1.5).add(run.sub(0.5).mul(0.2)).toConst()
    const patches = mouths.map(({ u, s, way }, i) => {
      const lands = 1.5 * Math.sqrt((mouthHeight + 0.1 - mouthFloor[i]) * 2 / 9.8), wet = spreading.element(first.add(i)).toConst()
      return at.sub(vec2(u, s + way * lands)).length().add(uneven.mul(wet.min(1))).smoothstep(wet, wet.mul(0.8).sub(0.15)).mul(wet.smoothstep(0.1, 0.6))
    })
    return patches.reduce((a, b) => a.max(b)).mul(positionWorld.y.smoothstep(deep + 0.75, deep + 0.45))
  }

  return {
    update(f) {
      now = f
      clock = (clock + f.dt) % 3600
      time.value = clock
      steps.value = { low: 0, medium: 0, high: 14, ultra: 22 }[engine.stats.quality]
      chambers.forEach((index, i) => {
        const height = f.machine.water[index]
        ;(heights.array as N)[i] = pools[i].position.y = height
        pools[i].visible = height > deep - 3
        // Walls dry slowly, so a falling surface leaves a dark band above it.
        wet[i] = Math.max(height, wet[i] - f.dt * 0.045)
        ;(marks.array as N)[i] = wet[i]
        for (let pump = 0; pump < 3; pump++) {
          const at = i * 3 + pump, open = f.state['pump' + pump] === 1 - i && height >= before[i] - 1e-4 ? 1 : 0
          flows[at] += (open - flows[at]) * Math.min(1, f.dt * (open ? 2.2 : 3.5))
          ;(flowing.array as N)[at] = flows[at]
          // The floor gets wet fast at first and dries slowly.
          puddles[at] = flows[at] > 0.3 ? puddles[at] + (3.4 - puddles[at]) * f.dt * 0.22 : Math.max(0, puddles[at] - f.dt * 0.07)
          ;(spreading.array as N)[at] = puddles[at]
        }
        before[i] = height
      })
      pouring.visible = splashes.visible = flows.some(v => v > 0.02)
      if (ripples.run(f.dt, stir)) tank.needsUpdate = true

      const x = Math.abs(eye.x), team = eye.x < 0 ? 0 : 1, z = team ? eye.z : -eye.z
      const pool = x > 4.5 && x < 35 && Math.abs(z) < 8, out = Math.abs(eye.z) > 21
      above.value = pool ? heights.array[team] as unknown as number : out ? sea : -100
      diving.value = 1
      veil.visible = eye.y < above.value + 0.4
    },
    strike(x, y, z, radius, power) {
      const height = heights.array[x < 0 ? 0 : 1] as unknown as number
      if (Math.abs(y - height) < radius) ripples.push(x, z, Math.min(1.4, radius * 0.5), 0.12 * power, 0.9 * power)
    },
    soak(material) {
      const m = material as N
      if (!m.colorNode || !m.roughnessNode) return
      const x = abs(positionWorld.x), team = positionWorld.x.lessThan(0).select(int(0), int(1))
      const inside = x.sub(4.4).min(float(35.1).sub(x)).min(float(8.1).sub(abs(positionWorld.z))).step(0).oneMinus()
      const run = texture(picture, vec2(positionWorld.x.add(positionWorld.z).mul(0.21), positionWorld.y.mul(0.03))).level(float(1)).z
      const y = positionWorld.y, top = marks.element(team).add(run.mul(0.34)).sub(0.08).toVar(), surfaceNow = heights.element(team)
      const damp = y.smoothstep(top.add(0.12), top.sub(0.1)).mul(inside).max(spilt(run)).toVar()
      const under = surfaceNow.sub(y).toVar(), sunk = under.smoothstep(0, 0.12).mul(inside).toVar()
      // Moving light: two layers of the same waves, laid along the way of the sun.
      const cast = positionWorld.xz.add(towards.xz.div(towards.y.max(0.3)).mul(under)).toVar()
      const net = (size: number, angle: number, speed: number) => layer(cast, size, angle, speed).foam
      const bright = net(3.1, 0.3, 0.22).mul(net(2.3, 2.4, 0.19)).mul(3.2).add(0.72).toVar()
      const tone = mix(float(1), bright, sunk.mul(under.mul(-0.22).exp()))
      const color = m.colorNode
      m.colorNode = vec4(color.rgb.mul(mix(vec3(1), color.rgb.pow(vec3(0.35)).mul(0.62), damp)).mul(tone).mul(mix(vec3(1), loss(under.max(0), [0.2, 0.06, 0.07]), sunk)), color.a)
      m.roughnessNode = mix(m.roughnessNode, m.roughnessNode.mul(0.32).add(0.04), damp)
    },
    dispose() {
      for (const part of [picture, tank, own, wide, dive, jets, splashing, ocean.geometry, pouring.geometry, splashes.geometry, veil.geometry, ...pools.map(p => p.geometry)]) part.dispose()
    },
  }
}

/** Everything around the works: four strips that leave the quays out, so the sea does not lie under the halls. */
const coastline: [number, number, number, number][] = [[-1500, -1500, 1500, -18], [-1500, 18, 1500, 1500], [-1500, -18, -46, 18], [46, -18, 1500, 18]]

/** Light with its own cover, as the effects of the core do it. The alpha of the picture belongs to the frame. */
const glass = (THREE: ViewKit['THREE']) => ({
  transparent: true, depthWrite: false, forceSinglePass: true, fog: false, lights: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
})

function flat(THREE: ViewKit['THREE'], areas: number[][]) {
  const places: number[] = []
  for (const [x0, z0, x1, z1] of areas) places.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x0, 0, z0, x1, 0, z1, x1, 0, z0)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(places), 3))
  return geometry
}

function spouts(THREE: ViewKit['THREE']) {
  const around = 14, along = 12, place: number[] = [], spot: number[] = [], coords: number[] = [], ways: number[] = [], grounds: number[] = [], index: number[] = []
  for (let i = 0; i < 6; i++) {
    const { u, s, way } = mouths[i % 3], sign = i < 3 ? -1 : 1, first = place.length / 3
    for (let k = 0; k <= along; k++) for (let j = 0; j <= around; j++) {
      place.push(u * sign, mouthHeight, s * sign)
      spot.push(u * sign, mouthHeight, s * sign, i)
      coords.push(j / around, k / along)
      ways.push(way * sign)
      grounds.push(mouthFloor[i % 3])
      if (k === along || j === around) continue
      const a = first + k * (around + 1) + j, b = a + around + 1
      index.push(a, b, a + 1, a + 1, b, b + 1)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(place), 3))
  geometry.setAttribute('spout', new THREE.BufferAttribute(new Float32Array(spot), 4))
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(coords), 2))
  geometry.setAttribute('way', new THREE.BufferAttribute(new Float32Array(ways), 1))
  geometry.setAttribute('ground', new THREE.BufferAttribute(new Float32Array(grounds), 1))
  geometry.setIndex(index)
  return geometry
}

/** A flat ring and a low crown around the foot of each of the six falls. `uv.x` runs around, `uv.y` from the middle outwards or up. */
function crowns(THREE: ViewKit['THREE']) {
  const around = 24, rings = 4, place: number[] = [], spot: number[] = [], coords: number[] = [], ways: number[] = [], kinds: number[] = [], grounds: number[] = [], index: number[] = []
  for (let i = 0; i < 6; i++) for (const kind of [0, 1]) {
    const { u, s, way } = mouths[i % 3], sign = i < 3 ? -1 : 1, first = place.length / 3
    for (let k = 0; k <= rings; k++) for (let j = 0; j <= around; j++) {
      place.push(u * sign, mouthHeight, s * sign)
      spot.push(u * sign, mouthHeight, s * sign, i)
      coords.push(j / around, k / rings)
      ways.push(way * sign)
      kinds.push(kind)
      grounds.push(mouthFloor[i % 3])
      if (k === rings || j === around) continue
      const a = first + k * (around + 1) + j, b = a + around + 1
      index.push(a, b, a + 1, a + 1, b, b + 1)
    }
  }
  const geometry = new THREE.BufferGeometry()
  for (const [name, values, size] of [['position', place, 3], ['spout', spot, 4], ['uv', coords, 2], ['way', ways, 1], ['crown', kinds, 1], ['ground', grounds, 1]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(values), size))
  geometry.setIndex(index)
  return geometry
}

const GRID = 128

/** A square of small waves that repeats: slope along both sides, height, and the lace of old foam. */
export function waves(): Uint8Array {
  const out = new Uint8Array(GRID * GRID * 4), random = dice(11)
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
