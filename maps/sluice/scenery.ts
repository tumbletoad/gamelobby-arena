// The look of Sluice: the baked world, the moving machine, lamps that tell who holds a pump, sight glasses and water.
import type { Material, Mesh, Object3D } from 'three/webgpu'
import type { Environment, LitMaterial, SurfaceLook } from '../../src/render/engine.ts'
import type { MapView, ViewFrame, ViewKit } from '../../src/map/view.ts'
import place from './art/place.json' with { type: 'json' }
import { createCoast } from './coast.ts'
import { deep, redLine, stair, water as depth, wheel } from './plan.ts'
import { createStorm, type Storm } from './storm.ts'
import { createWater } from './water.ts'
import { wheelPaint, type Wheel } from './wheels.ts'

// Shader code is untyped, as in the effects of the core.
type N = any

const colors = { ember: '#ff5a36', tide: '#2f9bff' }
const teams = ['ember', 'tide'] as const
/** The sight glass shows a chamber from empty to the red line between these heights. The recipe has the same numbers. */
const glass = { foot: 0.95, head: 11.05, u: 9.8, s: -1.2 }
const dry = depth.middle - depth.swing
/** The undersides of the counterweights at rest and on their buffers. The recipe has the same heights. */
const weight = { rest: 13.55, low: 11.2 }

/** How surfaces of the library look here, besides what the library says. works.py has the same factors for the bake. */
const looks: Record<string, SurfaceLook & { surface?: string }> = {
  // Below the drains it is dark, and the water has to cover them like the floor.
  grating: { closed: deep + 0.1 },
  iron_green: { brightness: 2.4 },
  iron_pale: { surface: 'iron_green', tint: '#ffe3e2', brightness: 7.1 },
  iron_red: { brightness: 1.4 },
  steel_tread: { brightness: 1.8 },
  steel_dark: { brightness: 1.3 },
  limewash: { surface: 'concrete_board_weathered', brightness: 2 },
  concrete_fair: { surface: 'concrete_board_weathered', brightness: 1.3 },
  tread_red: { surface: 'steel_tread', brightness: 1.8, dirt: { color: '#f0755c', stains: 0.5 } },
  warm_stone: { surface: 'concrete_precast', tint: '#fff2de', brightness: 1.03 },
  tile_green: { surface: 'tile_cream', tint: '#85a1aa' },
  decal_marks_ember: { surface: 'decal_marks', tint: colors.ember },
  decal_marks_tide: { surface: 'decal_marks', tint: colors.tide },
}
/** Surfaces around the water. They get wet where it stood. */
const basin = /^(concrete_(board_stained|cast|precast)|steel_dark|steel_tread|tread_red|iron_green|iron_red|enamel_white|enamel_black|red_line)$/

export async function scenery(kit: ViewKit): Promise<MapView> {
  const { THREE, engine, level } = kit, { materials, assets, light } = engine
  light.set(place.environment as unknown as Environment)

  const meshes = (root: Object3D) => { const found: Mesh[] = []; root.traverse(o => { if (o instanceof THREE.Mesh) found.push(o as Mesh) }); return found }
  const nameOf = (mesh: Mesh) => (mesh.material as Material).name
  const movers = async () => {
    const { scene } = await assets.model(await kit.file('moving.glb'))
    await materials.dress(scene, looks)
    return scene
  }
  // The recipe has the same arms and radii.
  const painted = [[6, 1.2], [8, 1.39], [8, 1.39]].map(([arms, reach]) => wheelPaint(kit, teams.map(team => colors[team]), arms, reach))
  const [{ world }, moving, ...wheels] = await Promise.all([engine.place(kit.file, looks), movers(), ...painted])
  engine.scene.add(moving)
  // Shadows of things that move cost a draw call in every cascade, so only what is large or turns above a floor has one.
  // The shadow of the Storm Gate never comes near the works.
  for (const mesh of meshes(moving)) mesh.castShadow = /^(iron_red|steel_tread|tread_red|wheel)$/.test(nameOf(mesh)) && !/_(leaf|winch)/.test(mesh.name + mesh.parent?.name)

  // The lighter enamel is the paint of the green iron. Its rust stays as dark as there.
  for (const mesh of meshes(world)) if (nameOf(mesh) === 'iron_pale') {
    const material = mesh.material as LitMaterial, color = material.colorNode as N, { mix, vec4 } = kit.TSL as unknown as Record<string, N>
    material.colorNode = vec4(mix(color.rgb, color.rgb.mul(0.3), color.r.sub(color.g).smoothstep(0, 0.12)), color.a)
    break
  }

  const water = createWater(kit), coast = createCoast(kit)
  const soaked = new Set<Material>()
  for (const root of [world, moving]) for (const mesh of meshes(root)) {
    if (!basin.test(nameOf(mesh)) || soaked.has(mesh.material as Material)) continue
    soaked.add(mesh.material as Material)
    water.soak(mesh.material as Material)
  }

  const part = (name: string) => {
    const found = moving.getObjectByName(name)
    if (!found) throw new Error(`Sluice has no part "${name}"`)
    return found
  }
  wheels.forEach(({ material }, i) => { for (const mesh of meshes(part('wheel_' + i))) if (nameOf(mesh) === 'wheel') mesh.material = material })
  const storm = createStorm(kit, part), machine = createMachine(kit, part, storm, wheels)
  // The hull of a floating stair rests on a dry floor whose light was baked without it.
  const hull = new THREE.Box3(new THREE.Vector3(-7, -stair.hull, -2.5), new THREE.Vector3(7, 0, 2.5))
  for (const team of teams) engine.contacts.follow(part(team + '_raft'), { box: hull, reach: 1 })
  panes(kit)

  const poses = [['ember/stair', 'ember_raft'], ['tide/stair', 'tide_raft'], ['piston/west', 'piston_west'], ['piston/east', 'piston_east']]
    .map(([id, name]) => ({ index: level.movers.findIndex(m => m.id === id), object: part(name) }))

  return {
    update(frame) {
      for (const { index, object } of poses) object.position.y = frame.machine.poses[index].y
      storm.update(frame)
      machine.update(frame)
      water.update(frame)
    },
    event(e) {
      if (e.type === 'explode') water.strike(e.x, e.y, e.z, e.radius, 1)
      else if (e.type === 'map') {
        machine.event(e.name, e.value)
        if (e.name !== 'horn') return
        storm.horn(e.value)
        // The chamber that has lost runs over.
        water.strike(e.x, redLine, e.z, 7, 2)
      }
    },
    dispose() { water.dispose(); coast.dispose(); storm.dispose() },
  }
}

/** Turn of a wheel in radians, this many seconds after two teams struck it at once. A fifth of a metre at its rim. */
const recoil = (since: number) => since < 1.2 ? 0.17 * Math.sin(since * 30) * Math.exp(-since * 6.5) : 0

/** Wheels, lamps, sight glasses and the gears in the gables. */
function createMachine({ THREE, TSL, engine, audio, level, still }: ViewKit, part: (name: string) => Object3D, storm: Storm, wheels: readonly Wheel[]) {
  const { abs, atan, cameraPosition, float, fract, fwidth, mix, mx_noise_float: noise, normalView, positionLocal, positionWorld, sin, uniform, vec3, vec4 } = TSL as unknown as Record<string, N>
  const pumps = [0, 1, 2].map(i => ({ holder: uniform(-1), glow: uniform(0), run: uniform(0), speed: 0, wheel: part('wheel_' + i), turn: 0, struck: Infinity, at: level.marks['pump/' + i].at }))
  const heights = teams.map(() => uniform(glass.foot)), alarm = teams.map(() => uniform(0))
  const paint = (hex: string) => vec3(...new THREE.Color(hex).toArray())
  const enamel = vec3(0.68, 0.68, 0.62), clock = uniform(0)

  /**
   * After the horn all lamps go out. When the Storm Gate lands, light in the colour of the winner runs out from the middle of the bridge
   * to both ends of the hall within half a second. On its way it takes the collars of the sight glasses and runs down their columns, past
   * the eyes of everybody. The lamps stay lit until the next flood is set up.
   */
  const held = uniform(0), won = uniform(0), landed = uniform(-1), PACE = 32
  const reached = landed.sub(positionWorld.xz.length().div(PACE)).toConst(), lit = reached.smoothstep(0, 0.06).toConst()
  const pulse = lit.mul(reached.max(0).mul(-2.6).exp()).toConst(), victor = mix(paint(colors.ember), paint(colors.tide), won).toConst()
  /**
   * Zigzags for Ember and waves for Tide run over a band of enamel while a pump works. A closed one shows bare enamel.
   * It is painted iron in the light of the hall, worn at its edges, with a little light of its own so that it reads in the shade too.
   */
  function lamp(pump: { holder: N; glow: N; run: N }, kind: 'ring' | 'strip', mesh: Mesh) {
    const material = engine.materials.lit({ name: 'lamp', roughness: 0.4 }) as N
    const p = positionLocal.toConst(), flat = kind === 'strip'
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    const { min, max } = mesh.geometry.boundingBox!
    const along = (flat ? p.z.div(0.62) : atan(p.z, p.x).mul(16 / (2 * Math.PI))).toConst(), up = p.y.div(flat ? 0.17 : 0.27)
    // Calm for whoever turns the wheel below it.
    const near = positionWorld.distance(cameraPosition).smoothstep(5, 12).mul(0.4).add(0.6)
    const v = fract(along).sub(0.5).toConst(), side = mix(pump.holder.clamp(0, 1), won, held).toConst(), glow = mix(pump.glow, lit, held).toConst()
    const shape = mix(abs(v).mul(1.5), sin(along.mul(2 * Math.PI)).mul(0.24), side)
    const band = abs(fract(up.add(shape).sub(pump.run)).sub(0.5)).smoothstep(0.19, 0.25).toConst()
    const team = mix(paint(colors.ember), paint(colors.tide), side).toConst()
    // How far a point is from the frame that holds the plate, in metres.
    const inside = p.y.sub(min.y).min(float(max.y).sub(p.y)).toConst()
    const spots = noise(p.mul(17)).mul(0.6).add(noise(p.mul(61)).mul(0.35)).toConst()
    const chipped = spots.add(inside.smoothstep(0.075, 0).mul(0.42)).toConst(), soft = fwidth(chipped).add(0.02).toConst()
    const bare = chipped.sub(0.47).smoothstep(soft.negate(), soft).max(inside.smoothstep(0.026, 0.016)).toConst()
    // Soot runs down from the upper edge.
    const soot = noise(vec3(along.mul(2.3), p.y.mul(1.4), 3)).mul(0.5).add(0.5).mul(p.y.smoothstep(min.y, max.y).mul(0.5).add(0.35)).toConst()
    const enameled = mix(enamel.mul(0.62), mix(team.mul(0.72), enamel, band), glow).mul(mix(vec3(1), vec3(0.6, 0.56, 0.5), soot)).toConst()
    material.colorNode = vec4(mix(enameled, vec3(0.022, 0.026, 0.024), bare), 1)
    material.roughnessNode = mix(float(0.34).add(soot.mul(0.35)), 0.72, bare)
    material.emissiveNode = mix(enameled, team, held.mul(pulse).clamp(0, 1).mul(0.85)).mul(bare.oneMinus()).mul(glow).mul(near.mul(0.4).add(held.mul(pulse.mul(5).add(0.5))))
    return material
  }
  /**
   * The hub of the low wheel is dark iron like its resting arms, with rays in the colour of the holder: teeth for Ember, waves for Tide. The disc turns
   * with the wheel, and its rays are swept back, so that a glance from above tells the way it turns. A shut one has no rays.
   */
  function hub(pump: { holder: N; glow: N }, mesh: Mesh) {
    const material = engine.materials.lit({ name: 'hub', roughness: 0.55 }) as N, p = positionLocal.toConst(), count = 8, foot = 0.27, tip = 0.9
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    const side = mix(pump.holder.clamp(0, 1), won, held).toConst(), glow = mix(pump.glow, lit, held).toConst()
    const out = p.xz.length().div(mesh.geometry.boundingBox!.max.x).toConst(), soft = fwidth(out).add(0.004).toConst()
    // How far a point lies behind the front of its ray, against the turn, in parts of the way to the next front. The two sides turn against each other.
    const swept = mix(out.mul(0.6), out.mul(out).mul(0.95), side), turn = atan(p.z, p.x).mul(mix(float(1), float(-1), side)).sub(swept).mul(count / (2 * Math.PI))
    const behind = fract(turn).toConst(), wide = mix(float(0.95), float(0.85), side).mul(out.sub(foot).div(tip - foot).oneMinus().clamp(0, 1)).mul(float(foot).div(out.max(foot)).pow(mix(float(0.6), float(0.45), side))).toConst()
    // An edge stays one point of the picture wide. It is measured along the circle, for `behind` jumps where a ray begins.
    const edge = soft.mul(count / (2 * Math.PI)).div(out.max(0.1)).min(0.2).toConst()
    const ray = behind.smoothstep(0, edge).mul(behind.smoothstep(wide.add(edge), wide)).mul(out.smoothstep(foot, soft.add(foot))).mul(out.smoothstep(tip, soft.negate().add(tip))).toConst()
    const team = mix(paint(colors.ember), paint(colors.tide), side).toConst(), spots = noise(p.mul(37)).mul(0.5).add(noise(p.mul(140)).mul(0.3)).toConst()
    // Boots and fists took the paint off the middle and the edge.
    const chipped = spots.add(out.smoothstep(0.9, 1).mul(0.45)).add(out.smoothstep(0.24, 0.17)).toConst(), chip = fwidth(chipped).add(0.02).toConst(), bare = chipped.sub(0.45).smoothstep(chip.negate(), chip).toConst()
    const coat = mix(paint('#3f4d44'), team.mul(0.72), ray.mul(glow)).mul(noise(p.mul(80)).mul(0.12).add(1)).toConst()
    material.colorNode = vec4(mix(coat, paint('#6d655f').mul(noise(p.mul(90)).mul(0.25).add(1)), bare), 1)
    material.roughnessNode = mix(float(0.6), 0.42, bare)
    material.metalnessNode = bare.mul(0.75)
    // As little light of its own as the paint of the wheel. Only the light of a winner lies over it.
    material.emissiveNode = mix(coat, team, held.mul(pulse).clamp(0, 1).mul(0.85)).mul(bare.oneMinus()).mul(held.mul(glow).mul(pulse.mul(5).add(0.5)).add(0.07))
    return material
  }
  const wear = (name: string, make: (mesh: Mesh) => Material, only?: string) => part(name).traverse(o => { if (o instanceof THREE.Mesh && (!only || (o.material as Material).name === only)) o.material = make(o as Mesh) })
  pumps.forEach((pump, i) => wear('lens_' + i, mesh => i ? lamp(pump, 'ring', mesh) : hub(pump, mesh)))
  wear('lens_0_bridge', mesh => lamp(pumps[0], 'strip', mesh))
  // The collars wear the paint of their side. Only the light of a winner lies over it.
  const collars = teams.map((team, i) => {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.082, 1.082, 0.38, 48, 1, true))
    ring.name = team + ' collar'
    ring.position.set((i ? 1 : -1) * glass.u, 11.345, (i ? 1 : -1) * glass.s)
    ring.material = lamp({ holder: uniform(0), glow: uniform(0), run: pumps[0].run }, 'ring', ring as Mesh)
    ring.castShadow = false
    ring.visible = false
    engine.scene.add(ring)
    return ring
  })

  // Behind the glass stands a white column. The water covers it from below, so its edge reads from far away.
  teams.forEach((team, i) => {
    const material = engine.materials.lit({ name: 'gauge', roughness: 0.2 }) as N
    const over = positionWorld.y.sub(heights[i]).toConst(), wet = over.smoothstep(0.012, -0.012).toConst()
    // Light falls in from above and the white shines through where the water is thin, along the sides.
    const thin = normalView.z.abs().oneMinus().pow(1.6).toConst(), shallow = over.mul(0.42).exp().toConst()
    const swirl = sin(positionWorld.y.mul(3.1).add(clock.mul(0.5)).add(sin(atan(positionLocal.z, positionLocal.x).mul(3).add(clock.mul(0.31))).mul(1.4))).mul(0.5).add(0.5)
    const sea = mix(vec3(0.012, 0.115, 0.098), vec3(0.055, 0.29, 0.235), shallow.mul(0.6).add(thin.mul(0.5)).add(swirl.mul(0.07)).clamp(0, 1)).toConst()
    const line = abs(over.add(0.03)).smoothstep(0.055, 0.02)
    // Twenty-four parts, every fourth mark is a strong one.
    const step = (glass.head - glass.foot) / 24, count = positionWorld.y.sub(glass.foot).div(step).toConst(), mark = count.round().toConst(), soft = fwidth(positionWorld.y).mul(0.7).toConst()
    const half = mark.mod(4).lessThan(0.5).select(float(0.045), float(0.014)).toConst()
    const ink = abs(count.sub(mark)).mul(step).smoothstep(half.add(soft), half.sub(soft)).mul(half.div(soft).clamp(0, 1)).mul(mark.greaterThan(0.5).and(mark.lessThan(23.5)).select(float(1), float(0)))
    // The paint of a winner runs down the column with a bright edge, stays for half a second and drains away the same way.
    const since = reached.max(0).toConst(), front = positionWorld.y.sub(glass.head).add(since.mul(30)).toConst()
    const painted = front.smoothstep(0, 0.2).mul(positionWorld.y.sub(glass.head).add(since.sub(0.85).max(0).mul(30)).smoothstep(0.2, 0)).mul(held).mul(lit).toConst()
    const water = mix(mix(enamel, sea, wet), vec3(0.72, 0.9, 0.86), line.mul(0.85)).toConst()
    const color = mix(mix(water, victor.mul(0.62), painted.mul(0.92)), paint('#23292b'), ink).toConst()
    material.colorNode = vec4(color, 1)
    const beat = victor.mul(painted).mul(front.max(0).mul(-0.7).exp().mul(2.6).add(0.55)).mul(ink.mul(-0.8).add(1))
    material.emissiveNode = color.mul(mix(float(0.16), float(0.24), wet)).add(beat).add(paint('#ff3a1e').mul(alarm[i]).mul(positionWorld.y.smoothstep(glass.head - 2.4, glass.head)))
    wear(team + '_level', () => material, 'gauge_' + team)
  })
  const disc = part('lens_0'), floats = teams.map(team => part(team + '_float'))
  const gears = teams.flatMap(team => [['_gear_big', 1], ['_gear_a', -64 / 26], ['_gear_b', -64 / 26]].map(([name, ratio]) => ({ object: part(team + name), ratio: ratio as number })))
  const chambers = teams.map(team => level.water.findIndex(w => w.id === team + '/chamber'))
  // The two stacks of iron in a gable follow the water behind it, and the last part of their way they fall.
  const weights = teams.map(team => ({ object: part(team + '_weight'), sunk: 0, speed: 0, fallen: false }))
  // The hand of the tide clock turns around what was Z in the recipe and is Y here: the line that looks out of its wall.
  const hands = teams.map(team => { const object = part(team + '_hand'); return { object, rest: object.quaternion.clone() } }), axis = new THREE.Vector3(0, 1, 0), swing = new THREE.Quaternion()
  let works = 0, race = 0, winner = 0
  // Where only kills count nobody turns a wheel. The gears in the gables go on slowly all the same, so the hall is not dead.
  if (still) for (const wheel of wheels) wheel.rest()
  /** Seconds that a stack of iron needs for the rest of its way. It lands together with the gate, as one blow. */
  const plunge = 0.46

  return {
    update({ dt, time, state, machine }: ViewFrame) {
      race *= Math.exp(-dt * 0.45)
      let open = 0
      clock.value = time % 1000
      held.value = storm.winner < 0 ? 0 : 1
      if (storm.winner >= 0) {
        won.value = storm.winner
        landed.value = storm.landed
        if (storm.landed > -plunge) weights[1 - storm.winner].fallen = true
      }
      for (const ring of collars) ring.visible = storm.winner >= 0 && storm.landed * PACE > glass.u - 1.2
      pumps.forEach((pump, i) => {
        const holder = state['pump' + i]
        if (!still) wheels[i].show(holder)
        if (holder >= 0) { pump.holder.value = holder; open++ }
        pump.glow.value += ((holder >= 0 ? 1 : 0) - pump.glow.value) * Math.min(1, dt * 9)
        // Each side turns its wheels its own way.
        const wanted = (holder < 0 ? 0 : holder === 0 ? 1.15 : -1.15) + (winner === 0 ? 9 : -9) * race
        pump.speed += (wanted - pump.speed) * Math.min(1, dt * (wanted ? 1.8 : 4))
        // Struck from both sides it jerks, swings back and stands as it stood.
        const before = recoil(pump.struck)
        pump.struck += dt
        pump.wheel.rotation.y += pump.speed * dt + recoil(pump.struck) - before
        pump.run.value = (pump.run.value + Math.abs(pump.speed) * dt * 0.42) % 1
      })
      disc.rotation.y = pumps[0].wheel.rotation.y
      works += ((still ? 0.05 : open * 0.11) + race * 2.6 - works) * Math.min(1, dt * (race > 0.1 ? 5 : 1))
      for (const { object, ratio } of gears) object.rotateX(works * ratio * dt)
      chambers.forEach((index, i) => {
        const part = Math.min(1, Math.max(0, (machine.water[index] - dry) / (redLine - dry)))
        const height = heights[i].value = glass.foot + (glass.head - glass.foot) * part
        floats[i].position.y = Math.min(height, glass.head - 0.1)
        alarm[i].value = part < 0.75 ? 0 : (0.5 + 0.5 * Math.sin(time * 7)) * (part - 0.6) * 2
        hands[i].object.quaternion.copy(hands[i].rest).multiply(swing.setFromAxisAngle(axis, (225 - 270 * part) * Math.PI / 180))
        const stack = weights[i]
        if (part < 0.5) stack.fallen = false
        if (stack.fallen) {
          stack.speed += dt * 4.2
          stack.sunk += stack.speed * dt
          if (stack.sunk > 1) { stack.sunk = 1; stack.speed *= stack.speed > 0.3 ? -0.34 : 0 }
        } else {
          stack.speed = 0
          stack.sunk += (part * 0.55 - stack.sunk) * Math.min(1, dt * 1.6)
        }
        stack.object.position.y = weight.rest + (weight.low - weight.rest) * stack.sunk
      })
    },
    event(name: string, value: number) {
      if (name === 'horn') {
        // A flood is won and both gables race. What follows falls with the gate.
        winner = value
        race = 1
        return
      }
      const tie = /^tie\.(\d)$/.exec(name)
      if (tie) {
        const pump = pumps[Number(tie[1])], [x, y, z] = pump.at
        pump.struck = 0
        engine.light.flash(new THREE.Vector3(x, y + wheel.height + 0.6, z), { radius: 5, color: '#ffe3b0', power: 4, life: 0.16 })
        // Only a dull blow. Nobody was told of the opening, so there is no pump to hear.
        audio.play('ram.surface', { position: { x, y: y + wheel.height, z }, pitch: 0.62, gain: 1.5 })
        return
      }
      // A lamp that comes on throws its colour over the hall for a moment.
      const match = /^valve\.(\d)\.(ember|tide)$/.exec(name)
      if (!match) return
      const [x, y, z] = pumps[Number(match[1])].at
      engine.light.flash(new THREE.Vector3(x, y + 3, z), { radius: 9, color: colors[match[2] as typeof teams[number]], power: 5, life: 0.5 })
    },
  }
}

/** Glass in the great windows and around the sight glasses. The roof stays open for the eye: its panes are clean. */
function panes({ THREE, engine }: ViewKit) {
  const clear = engine.materials.glass({ tint: '#a9c4bd', density: 0.1, roughness: 0.05 }), tube = engine.materials.glass({ tint: '#c4dad4', density: 0.05, roughness: 0.04 })
  // x, z, y of the middle, width, height, turn. In the axes of Tide's half, the other half is the same after half a turn.
  const set = (name: string, geometry: Mesh['geometry'], material: Material, places: number[][]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, places.length * 2), dummy = new THREE.Object3D()
    places.flatMap(place => [1, -1].map(side => ({ place, side }))).forEach(({ place: [x, z, y, w, h, turn], side }, i) => {
      dummy.position.set(x * side, y, z * side)
      dummy.rotation.y = turn
      dummy.scale.set(w, h, turn ? 1 : w)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.name = name
    mesh.computeBoundingSphere()
    engine.scene.add(mesh)
  }
  const side = Math.PI / 2
  set('Panes', new THREE.PlaneGeometry(1, 1), clear, [[14.5, 6, 8.25, 9, 5.5, side], [11, 18.9, 7.1, 4, 3.2, 0], [7, -18.9, 7.1, 12, 3.2, 0]])
  set('Roses', new THREE.CircleGeometry(1, 48), clear, [[14.88, 0, 14.2, 2.88, 2.88, side]])
  set('Sight glasses', new THREE.CylinderGeometry(1, 1, 1, 40, 1, true), tube, [[glass.u, glass.s, (glass.foot + glass.head) / 2, 1, glass.head - glass.foot, 0]])
  ;(clear as LitMaterial).side = THREE.DoubleSide
}
