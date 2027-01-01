// The look of Heliostat: the baked world, the mirrors and shutters that turn, the head of the tower and the great mirror in the north.
import type { InstancedMesh, Material, Mesh, Object3D } from 'three/webgpu'
import type { Environment, LitMaterial, SurfaceLook } from '../../src/render/engine.ts'
import type { MapView, ViewKit } from '../../src/map/view.ts'
import { createAir } from './air.ts'
import place from './art/place.json' with { type: 'json' }
import { headOver, restOf, staying, type LightView } from './light.ts'
import { stationNames, stations, tower } from './plan.ts'
import { lightAt, type Light } from './sim.ts'

// Shader code is untyped, as in the effects of the core.
type N = any

export async function scenery(kit: ViewKit, light: LightView | null): Promise<MapView> {
  const { THREE, engine, level } = kit, { materials, assets } = engine
  engine.light.set(place.environment as unknown as Environment)
  const looks = place.looks as Record<string, SurfaceLook & { surface?: string }>

  const meshes = (root: Object3D) => { const found: Mesh[] = []; root.traverse(o => { if (o instanceof THREE.Mesh) found.push(o as Mesh) }); return found }
  const nameOf = (mesh: Mesh) => (mesh.material as Material).name
  const parts = async () => {
    const { scene } = await assets.model(await kit.file('moving.glb'))
    await materials.dress(scene, looks)
    return scene
  }
  const picture = async (name: string) => assets.texture(await kit.file(name), 'light')
  const [, moving, south, soft] = await Promise.all([engine.place(kit.file, looks), parts(), picture('south.ktx2'), picture('south_soft.ktx2')])
  const part = (name: string) => {
    const found = moving.getObjectByName(name)
    if (!found) throw new Error(`Heliostat has no part "${name}"`)
    return found
  }

  const pane = materials.lit({ name: 'pane', color: '#c3ced2', roughness: 0.05, metalness: 1 }), cast = await castPaint(kit), great = greatGlass(kit, south, soft, light)
  for (const mesh of meshes(moving)) {
    const name = nameOf(mesh)
    if (name === 'mirror') mesh.material = pane
    else if (name === 'wheel') mesh.material = cast
    else if (name === 'eye') mesh.material = glowing(kit)
  }

  // The great mirror and the petals of the head never move.
  for (const mesh of [...meshes(part('great_glass')), ...meshes(part('petal_glass'))]) mesh.castShadow = false
  for (const mesh of meshes(part('great_glass'))) mesh.material = great
  const bars = part('great_bars')
  for (const mesh of meshes(bars)) mesh.castShadow = false
  engine.still.add(part('great_glass'), part('petal_glass'), bars)
  const boom = part('boom'), eye = part('eye')
  // The arm on the neck of the tower. It points at the station of the light, or already at the next one.
  const hand = part('hand'), arm = part('sight'), sight = { high: 16.55, out: 8.85, steepest: 62 * Math.PI / 180, yaw: 0, dip: 0.8, set: false }
  for (const mesh of [...meshes(hand), ...meshes(arm)]) mesh.castShadow = false
  hand.add(arm)
  arm.position.set(sight.out, 0, 0)
  engine.scene.add(boom, eye, hand)

  // One draw call for each material of all mirrors, of all shutters and of all wheels.
  const matrix = new THREE.Matrix4()
  const copies = (name: string, count: number) => {
    const group = new THREE.Group()
    part(name).updateMatrixWorld(true)
    const made: InstancedMesh[] = meshes(part(name)).map(mesh => {
      const copy = new THREE.InstancedMesh(mesh.geometry, mesh.material, count)
      copy.name = name
      copy.castShadow = nameOf(mesh) !== 'brass_brushed'
      copy.frustumCulled = false
      group.add(copy)
      return copy
    })
    engine.scene.add(group)
    return { set(i: number, matrix: InstanceType<typeof THREE.Matrix4>) { for (const copy of made) { copy.setMatrixAt(i, matrix); copy.instanceMatrix.needsUpdate = true } } }
  }
  const kinds = { mirror: 0, shutter: 0, shutter_low: 0 }
  const kindOf = (id: string) => id.startsWith('mirror') ? 'mirror' : id.startsWith('shutter throat') ? 'shutter_low' : 'shutter'
  const slots = level.movers.map(({ id }) => { const kind = kindOf(id) as keyof typeof kinds; return { kind, index: kinds[kind]++, yaw: NaN } })
  const sets = { mirror: copies('mirror', kinds.mirror), shutter: copies('shutter', kinds.shutter), shutter_low: copies('shutter_low', kinds.shutter_low) }

  const wheels = stationNames.map((name, i) => ({ ...stations[name].wheel, index: i, turned: 0, speed: 0, shown: NaN })), wheel = copies('wheel', wheels.length)
  const spin = new THREE.Matrix4(), lean = new THREE.Matrix4().makeRotationX(0)

  // The fans of the Bellows, and one that lies in the mouth of the breath and looks up. They never stop.
  const blow = [
    ...place.fans.map(({ at: [x, y, z], yaw }) => new THREE.Matrix4().makeRotationY(yaw * Math.PI / 180).setPosition(x!, y!, z!)),
    new THREE.Matrix4().makeRotationX(Math.PI / 2).scale(new THREE.Vector3(1.44, 1.44, 1.44)).setPosition(place.breath[0]!, place.breath[1]! - 0.35, place.breath[2]!),
  ]
  const fans = copies('fan', blow.length), air = createAir(kit)

  // The gauges on the walls. Their hands turn from the right end to the left one while the light stays.
  const gauges = place.gauges.map(({ at: [x, y, z], yaw, size }) => new THREE.Matrix4().makeRotationY((yaw + 180) * Math.PI / 180).scale(new THREE.Vector3(size, size, 1)).setPosition(x!, y!, z!))
  const hands = copies('gauge_hand', gauges.length)
  let stay = 0, shown = 0

  const now: Light = { x: 0, y: 0, z: 0, above: 0, moving: false }
  return {
    update(frame) {
      const { machine, state, tick, dt, time } = frame
      air.update(frame)
      // The low level draws them in the glass, see greatGlass.
      bars.visible = engine.stats.quality !== 'low'
      blow.forEach((stand, i) => fans.set(i, matrix.copy(stand).multiply(spin.makeRotationZ((time * (2.1 + i * 0.13) + i) % (Math.PI * 2)))))
      slots.forEach((slot, i) => {
        const pose = machine.poses[i]
        if (Math.abs(pose.yaw - slot.yaw) < 1e-6) return
        slot.yaw = pose.yaw
        sets[slot.kind].set(slot.index, matrix.makeRotationY(pose.yaw).setPosition(pose.x, pose.y, pose.z))
      })
      for (const one of wheels) {
        // A wheel spins on for a moment after somebody called the light.
        one.speed *= Math.exp(-dt * 1.1)
        one.turned += one.speed * dt
        if (one.turned === one.shown) continue
        one.shown = one.turned
        const yaw = one.face * Math.PI / 180
        wheel.set(one.index, matrix.makeRotationY(yaw).multiply(spin.makeRotationZ(-one.turned)).multiply(lean).setPosition(one.at[0] - Math.sin(yaw) * 0.13, one.at[1], one.at[2] - Math.cos(yaw) * 0.13))
      }
      stay = staying(stay, state, tick, dt)
      shown += (stay - shown) * (1 - Math.exp(-dt * 9))
      gauges.forEach((stand, i) => hands.set(i, matrix.copy(stand).multiply(spin.makeRotationZ((176 - 172 * shown) * Math.PI / 180))))

      lightAt(state, tick, now)
      const rest = restOf(state, tick, now), over = headOver(rest.x, rest.z)
      boom.rotation.y = Math.atan2(-over.z, over.x)
      eye.position.set(tower.x + over.x, tower.head, tower.z + over.z)
      eye.rotation.set(0, boom.rotation.y, 0)

      const [gx, gy, gz] = stations[stationNames[state.next! >= 0 ? state.next! : state.to!]!].at, dx = gx - tower.x, dz = gz - tower.z, way = Math.hypot(dx, dz), ease = sight.set ? 1 - Math.exp(-dt * 2.4) : 1
      // The Throat lies below the tower itself, so the arm only leans down to it.
      if (way > 1) sight.yaw += Math.atan2(Math.sin(Math.atan2(-dz, dx) - sight.yaw), Math.cos(Math.atan2(-dz, dx) - sight.yaw)) * ease
      sight.dip += (Math.min(sight.steepest, Math.atan2(sight.high - gy, Math.max(0.1, way - sight.out))) - sight.dip) * ease
      sight.set = true
      hand.rotation.y = sight.yaw
      arm.rotation.z = -sight.dip
    },
    event(e) {
      if (e.type === 'map' && e.name === 'call') { const one = wheels[e.value]; if (one) one.speed = 9 }
    },
    dispose() { south.dispose(); soft.dispose(); air.dispose() },
  }
}

/** The mirror that throws the light is the brightest thing on the tower, and not brighter than the rim on the floor. */
function glowing({ engine, THREE, TSL }: ViewKit): Material {
  const { vec3 } = TSL as unknown as Record<string, N>
  const material = engine.materials.lit({ name: 'eye', color: '#ffdfae', roughness: 0.5 }) as N
  material.emissiveNode = vec3(...new THREE.Color('#ffdfae').toArray()).mul(4)
  return material
}

/**
 * The panes of the great mirror. They show one picture of everything in the south, which the recipe took from a point in front of them. Each look is bent to
 * where it would meet the tower, the floor or the edge of the terrace, so the tower stands in the panes where one expects it. The light is computed on top of it.
 * People are never in it, so nobody is betrayed by a pane or misled by one. Below the transom nobody washes the panes. Dust takes the light of the place as
 * stone does. It lies thin on the middle of a pane, thick along its rim and at the foot of the mirror, and where it is thick the picture behind it is out of
 * focus. So the lower half is a landscape behind dirty glass, and calm enough that a runner stands out before it.
 * On the low level the thin bars between the panes are drawn here as well. As parts of their own they would sparkle from afar, narrower than a pixel.
 */
function greatGlass({ TSL, engine }: ViewKit, picture: unknown, blurred: unknown, light: LightView | null): Material {
  const { attribute, cameraPosition, float, Fn, fwidth, If, max, min, mix, normalWorld, positionWorld, reflect, sin, texture, uniform, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>
  const { at, wide, tall } = place.mirror, dust = [0.60, 0.56, 0.50], south = texture(picture) as N, soft = texture(blurred) as N
  const material = engine.materials.lit({ name: 'great mirror', color: '#8d7a60', roughness: 0.75 }) as N
  const sun = uniform(engine.light.towardsSun), clean = attribute('color', 'vec4').r
  const dull = positionWorld.y.lessThan(place.mirror.beam).select(float(1), float(0))
  /** How much of a pane the dust covers. `rim` is in metres from its left or right side, from its foot and from its top. */
  const across_ = attribute('color', 'vec4').yz, [broad, high] = place.mirror.pane as [number, number]
  const uneven = sin(positionWorld.x.mul(5.1).add(positionWorld.y.mul(1.7))).mul(sin(positionWorld.y.mul(4.3).sub(positionWorld.x.mul(2.3)))).mul(0.3).add(1)
  const rim = min(across_.x, across_.x.oneMinus()).mul(broad).div(0.16).negate().exp().mul(0.26).add(across_.y.mul(high).div(0.22).negate().exp().mul(0.34)).add(across_.y.oneMinus().mul(high).div(0.08).negate().exp().mul(0.12)).mul(uneven)
  // Most of it lies behind the runners on the Sill, up to above their heads, so that they stand before something pale and calm.
  const film = positionWorld.y.smoothstep(place.mirror.beam, 4.7).mul(0.3).add(positionWorld.y.smoothstep(8.2, 5.2).mul(0.24)).add(0.1).add(rim).mul(clean.mul(-0.5).add(1.25)).min(0.82).mul(dull)
  /** How much of a pixel the bars around a pane cover, on the low level only. */
  const barred = (full: () => N, simple: (cover: N) => N): N => Fn((builder: N) => {
    if (!builder.context.simple) return full()
    const across = attribute('color', 'vec4').yz.toConst(), size = vec2(...place.mirror.pane), pixel = fwidth(across).mul(size).max(1e-4).toConst(), off = min(across, across.oneMinus()).mul(size).toConst()
    const part = min(off.add(pixel.mul(0.5)), 0.0225).sub(max(off.sub(pixel.mul(0.5)), -0.0225)).div(pixel).clamp(0, 1).toConst()
    return simple(part.x.oneMinus().mul(part.y.oneMinus()).oneMinus().toConst())
  })()
  /** What comes back from a pane, and in `w` how much more dust it takes so that a dark spot in it does not look like mould. */
  const thrown = Fn(() => {
    const p = positionWorld.toConst(), look = p.sub(cameraPosition).normalize().toConst()
    // No pane of this size is quite flat.
    const wave = vec3(sin(p.y.mul(2.1).add(p.x.mul(1.3))), sin(p.x.mul(1.9).sub(p.y.mul(1.1))), sin(p.z.mul(2.3).add(p.y))).mul(0.0011)
    const ray = reflect(look, normalWorld.add(wave).normalize()).toConst()
    // The tower is a cone, the floor a plane, and the terrace in the south ends the yard.
    const k = -0.095, base = p.y.mul(k).add(8.4).toConst(), o = p.xz.sub(vec2(tower.x, tower.z)).toConst(), lean = ray.y.mul(k).toConst()
    const a = ray.xz.dot(ray.xz).sub(lean.mul(lean)).max(1e-5).toConst(), b = o.dot(ray.xz).sub(base.mul(lean)).toConst(), c = o.dot(o).sub(base.mul(base)).toConst()
    const root = b.mul(b).sub(a.mul(c)).toConst(), far = float(500).toVar(), solid = float(0).toVar()
    const side = ray.x.greaterThan(0).select(float(21.5), float(-31.5)).sub(p.x).div(ray.x.abs().max(1e-4).mul(ray.x.sign()))
    const back = ray.z.greaterThan(1e-4).select(float(17).sub(p.z).div(ray.z.max(1e-4)), float(1e4))
    const wall = side.min(back).toConst(), high = p.y.add(ray.y.mul(wall)).toConst()
    far.assign(mix(float(1 / 500), wall.reciprocal(), high.smoothstep(15, 9)).reciprocal())
    If(ray.y.lessThan(-1e-4), () => {
      const down = p.y.negate().div(ray.y).toConst()
      If(down.lessThan(far), () => { far.assign(down); solid.assign(1) })
    })
    If(root.greaterThan(0), () => {
      const near = b.negate().sub(root.sqrt()).div(a).toConst(), y = p.y.add(ray.y.mul(near)).toConst()
      If(near.greaterThan(0).and(near.lessThan(far)).and(y.lessThan(41)), () => { far.assign(near); solid.assign(1) })
    })
    const to = p.add(ray.mul(far)).sub(vec3(...at)).normalize().toConst()
    const uv = vec2(to.x.negate().atan(to.z).mul(180 / Math.PI / wide).add(0.5), to.y.clamp(-1, 1).asin().mul(180 / Math.PI).sub(tall[0]).div(tall[1] - tall[0]))
    const spot = vec2(uv.x, uv.y.oneMinus()).toConst()
    const seen = mix(south.sample(spot).rgb, soft.sample(spot).rgb, film.smoothstep(0.08, 0.5)).toVar()
    // A dusty pane never looks darker than `least` of the dust itself. What is bright or blue stays as it is, and so does a pane with much dust.
    const least = 0.55, lit = normalWorld.dot(sun).max(0).mul(dust[0]! * place.environment.sun.power / Math.PI).add(0.2)
    const more = max(seen.r, seen.g, seen.b).mul(0.8).div(lit).mul(film.oneMinus()).add(film).negate().add(least).max(0).mul(dull).toConst()
    seen.mulAssign(film.oneMinus())
    // The sun itself is small in a pane and stays below the light on the floor.
    const glint = ray.sub(sun).length().toConst()
    seen.addAssign(vec3(1, 0.78, 0.5).mul(glint.smoothstep(0.016, 0.007).mul(2.2).add(glint.div(0.09).pow(2).negate().exp().mul(0.35))).mul(solid.oneMinus()))
    if (light) seen.addAssign(light.mirrored(p, ray, far))
    // Glass over silver is a little green, and dust takes some of it away.
    return vec4(seen.mul(vec3(0.80, 0.86, 0.85)).mul(clean.mul(0.16).add(0.9)), more)
  })().toVar()
  const glass = mix(vec3(0.30, 0.25, 0.18).mul(0.03).mul(clean.mul(-1.1).add(1.5)), vec3(...dust), film.add(thrown.w))
  material.colorNode = barred(() => glass, cover => mix(glass, vec3(0.05, 0.06, 0.052), cover))
  material.emissiveNode = barred(() => thrown.xyz, cover => thrown.xyz.mul(cover.oneMinus()))
  material.urgencyNode = float(0.3)
  return material
}

/**
 * Signal yellow on cast iron, chipped where fists and boots meet it. The marks of the recipe say where, the picture of the iron paint how.
 * When nobody can turn the wheels they wear the ash of all the iron around them instead.
 */
async function castPaint({ THREE, TSL, engine, still }: ViewKit): Promise<LitMaterial> {
  const { attribute, mix, vec3, vec4 } = TSL as unknown as Record<string, N>
  const material = await engine.materials.surface('iron_green', { map: 'uv', roughness: 0.8, relief: 1.3 })
  const paint = (hex: string, factor = 1) => vec3(...new THREE.Color(hex).multiplyScalar(factor).toArray())
  const marks = attribute('color', 'vec4').toConst(), picture = (material.colorNode as N).rgb.toConst()
  const grey = picture.dot(vec3(0.2126, 0.7152, 0.0722)).div(0.0499).toConst()
  const gone = marks.x.mul(1.7).sub(grey.sub(1).mul(2.6)).sub(0.2).toConst()
  const bare = gone.smoothstep(0.1, 0.2).toConst(), primer = gone.smoothstep(-0.02, 0.06).toConst()
  const coat = paint(still ? '#5d5953' : '#ffd02e').mul(grey.clamp(0.8, 1.15)).mul(mix(vec3(1), vec3(0.62, 0.5, 0.34), marks.y.clamp(0, 1)))
  material.name = 'wheel'
  material.colorNode = vec4(mix(mix(coat, paint('#8a3f1d'), primer.mul(0.85)), paint('#77706a'), bare), 1)
  material.roughnessNode = mix((material.roughnessNode as N).mul(0.85), 0.42, bare)
  material.metalnessNode = bare.mul(0.75)
  material.cornerNode = marks.w
  // The yellow stays the brightest colour of the yard in the shade as well.
  if (!still) material.emissiveNode = coat.mul(primer.max(bare).oneMinus()).mul(0.09)
  return material
}
