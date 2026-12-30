// The look of Sluice: the baked world, the moving machine, lamps that tell who holds a pump, sight glasses and water.
import type { Material, Mesh, Object3D } from 'three/webgpu'
import type { Environment, LitMaterial, SurfaceLook } from '../../src/render/engine.ts'
import type { MapView, ViewFrame, ViewKit } from '../../src/map/view.ts'
import place from './art/place.json' with { type: 'json' }
import { createCoast } from './coast.ts'
import { redLine, stair, water as depth } from './plan.ts'
import { createWater } from './water.ts'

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
  iron_green: { brightness: 2.4 },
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
  const [{ world }, moving, cast] = await Promise.all([engine.place(kit.file, looks), movers(), castPaint(kit)])
  for (const mesh of meshes(moving)) if (nameOf(mesh) === 'wheel') mesh.material = cast
  engine.scene.add(moving)
  // Shadows of things that move cost a draw call in every cascade, so only what is large or turns above a floor has one.
  for (const mesh of meshes(moving)) mesh.castShadow = /^(iron_red|steel_tread|tread_red|wheel)$/.test(nameOf(mesh))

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
  const machine = createMachine(kit, part)
  // The hull of a floating stair rests on a dry floor whose light was baked without it.
  const hull = new THREE.Box3(new THREE.Vector3(-7, -stair.hull, -2.5), new THREE.Vector3(7, 0, 2.5))
  for (const team of teams) engine.contacts.follow(part(team + '_raft'), { box: hull, reach: 1 })
  panes(kit)

  const poses = [['ember/stair', 'ember_raft'], ['tide/stair', 'tide_raft'], ['piston/west', 'piston_west'], ['piston/east', 'piston_east']]
    .map(([id, name]) => ({ index: level.movers.findIndex(m => m.id === id), object: part(name) }))

  return {
    update(frame) {
      for (const { index, object } of poses) object.position.y = frame.machine.poses[index].y
      machine.update(frame)
      water.update(frame)
    },
    event(e) {
      if (e.type === 'explode') water.strike(e.x, e.y, e.z, e.radius, 1)
      else if (e.type === 'map') {
        machine.event(e.name, e.value)
        // The chamber that has lost runs over.
        if (e.name === 'horn') water.strike(e.x, redLine, e.z, 7, 2)
      }
    },
    dispose() { water.dispose(); coast.dispose() },
  }
}

/** Signal yellow on cast iron, chipped where fists and boots meet it. The marks of the recipe say where, noise in its own metres how. */
async function castPaint({ THREE, TSL, engine }: ViewKit): Promise<LitMaterial> {
  const { attribute, fwidth, mix, mx_noise_float: noise, positionLocal, vec3, vec4 } = TSL as unknown as Record<string, N>
  const material = await engine.materials.surface('iron_green', { map: 'uv', roughness: 0.8, relief: 1.1 })
  const paint = (hex: string, factor = 1) => vec3(...new THREE.Color(hex).multiplyScalar(factor).toArray())
  const marks = attribute('color', 'vec4').toConst(), at = positionLocal.toConst()
  const grey = (material.colorNode as N).rgb.dot(vec3(0.2126, 0.7152, 0.0722)).div(0.0499).toConst()
  const chips = noise(at.mul(9)).mul(0.3).add(noise(at.mul(37)).mul(0.3)).add(noise(at.mul(140)).mul(0.13)).toConst()
  // Paint goes in flakes with a sharp edge. Under it the old red primer shows for a finger's breadth.
  const gone = marks.x.mul(1.25).add(chips).sub(0.5).toConst(), soft = fwidth(gone).add(0.012).toConst()
  const bare = gone.sub(0.055).smoothstep(soft.negate(), soft).toConst(), primer = gone.smoothstep(soft.negate(), soft).toConst()
  const yellow = paint('#ffd02e').mul(grey.clamp(0.86, 1.1)).mul(mix(vec3(1), vec3(0.62, 0.5, 0.34), marks.y.clamp(0, 1))).toConst()
  const iron = paint('#6d655f').mul(noise(at.mul(80)).mul(0.25).add(1))
  material.name = 'wheel'
  material.colorNode = vec4(mix(mix(yellow, paint('#8a3f1d'), primer.mul(0.9)), iron, bare), 1)
  material.roughnessNode = mix((material.roughnessNode as N).mul(0.85), 0.42, bare)
  material.metalnessNode = bare.mul(0.75)
  material.cornerNode = marks.w
  // It stays the brightest colour of the hall in the shade as well.
  material.emissiveNode = yellow.mul(primer.oneMinus()).mul(0.07)
  return material
}

/** Wheels, lamps, sight glasses and the gears in the gables. */
function createMachine({ THREE, TSL, engine, level }: ViewKit, part: (name: string) => Object3D) {
  const { abs, atan, cameraPosition, float, fract, mix, normalView, positionLocal, positionWorld, sin, uniform, vec3, vec4 } = TSL as unknown as Record<string, N>
  const pumps = [0, 1, 2].map(i => ({ holder: uniform(-1), glow: uniform(0), run: uniform(0), speed: 0, wheel: part('wheel_' + i), turn: 0, at: level.marks['pump/' + i].at }))
  const heights = teams.map(() => uniform(glass.foot)), alarm = teams.map(() => uniform(0))
  const paint = (hex: string) => vec3(...new THREE.Color(hex).toArray())
  const enamel = vec3(0.68, 0.68, 0.62), clock = uniform(0)

  /** Zigzags for Ember and waves for Tide run over the glass while a pump works. A closed one shows bare glass. */
  function lamp(pump: typeof pumps[number], flat: boolean) {
    const material = engine.materials.lit({ name: 'lamp', roughness: 0.22 }) as N
    const p = positionLocal
    const along = flat ? p.z.div(0.62) : atan(p.z, p.x).mul(16 / (2 * Math.PI)), up = p.y.div(flat ? 0.17 : 0.27)
    // Seen across the hall, and calm for whoever turns the wheel below it.
    const near = positionWorld.distance(cameraPosition).smoothstep(5, 12).mul(0.55).add(0.45)
    const v = fract(along).sub(0.5).toConst()
    const shape = mix(abs(v).mul(1.5), sin(along.mul(2 * Math.PI)).mul(0.24), pump.holder.clamp(0, 1))
    const band = abs(fract(up.add(shape).sub(pump.run)).sub(0.5)).smoothstep(0.17, 0.27).toConst()
    const color = mix(paint(colors.ember), paint(colors.tide), pump.holder.clamp(0, 1)).toConst()
    material.colorNode = vec4(mix(enamel.mul(0.5), color.mul(0.35), pump.glow), 1)
    material.emissiveNode = mix(color.mul(0.55), mix(color, vec3(1), 0.3).mul(3.4), band).mul(pump.glow).mul(near)
    return material
  }
  const wear = (name: string, material: Material, only?: string) => part(name).traverse(o => { if (o instanceof THREE.Mesh && (!only || (o.material as Material).name === only)) o.material = material })
  pumps.forEach((pump, i) => wear('lens_' + i, lamp(pump, false)))
  wear('lens_0_bridge', lamp(pumps[0], true))

  // Behind the glass stands a white column. The water covers it from below, so its edge reads from far away.
  teams.forEach((team, i) => {
    const material = engine.materials.lit({ name: 'gauge', roughness: 0.2 }) as N
    const over = positionWorld.y.sub(heights[i]).toConst(), wet = over.smoothstep(0.012, -0.012).toConst()
    // Light falls in from above and the white shines through where the water is thin, along the sides.
    const thin = normalView.z.abs().oneMinus().pow(1.6).toConst(), lit = over.mul(0.42).exp().toConst()
    const swirl = sin(positionWorld.y.mul(3.1).add(clock.mul(0.5)).add(sin(atan(positionLocal.z, positionLocal.x).mul(3).add(clock.mul(0.31))).mul(1.4))).mul(0.5).add(0.5)
    const sea = mix(vec3(0.012, 0.115, 0.098), vec3(0.055, 0.29, 0.235), lit.mul(0.6).add(thin.mul(0.5)).add(swirl.mul(0.07)).clamp(0, 1)).toConst()
    const line = abs(over.add(0.03)).smoothstep(0.055, 0.02)
    const color = mix(mix(enamel, sea, wet), vec3(0.72, 0.9, 0.86), line.mul(0.85)).toConst()
    material.colorNode = vec4(color, 1)
    material.emissiveNode = color.mul(mix(float(0.16), float(0.24), wet)).add(paint('#ff3a1e').mul(alarm[i]).mul(positionWorld.y.smoothstep(glass.head - 2.4, glass.head)))
    wear(team + '_level', material, 'gauge_' + team)
  })
  const floats = teams.map(team => part(team + '_float'))
  const gears = teams.flatMap(team => [['_gear_big', 1], ['_gear_a', -64 / 26], ['_gear_b', -64 / 26]].map(([name, ratio]) => ({ object: part(team + name), ratio: ratio as number })))
  const chambers = teams.map(team => level.water.findIndex(w => w.id === team + '/chamber'))
  // The two stacks of iron in a gable follow the water behind it, and the last part of their way they fall.
  const weights = teams.map(team => ({ object: part(team + '_weight'), sunk: 0, speed: 0, fallen: false }))
  // The hand of the tide clock turns around what was Z in the recipe and is Y here: the line that looks out of its wall.
  const hands = teams.map(team => { const object = part(team + '_hand'); return { object, rest: object.quaternion.clone() } }), axis = new THREE.Vector3(0, 1, 0), swing = new THREE.Quaternion()
  let works = 0, race = 0, winner = 0

  return {
    update({ dt, time, state, machine }: ViewFrame) {
      race *= Math.exp(-dt * 0.45)
      let open = 0
      clock.value = time % 1000
      pumps.forEach((pump, i) => {
        const holder = state['pump' + i]
        if (holder >= 0) { pump.holder.value = holder; open++ }
        pump.glow.value += ((holder >= 0 ? 1 : 0) - pump.glow.value) * Math.min(1, dt * 9)
        // Each side turns its wheels its own way.
        const wanted = (holder < 0 ? 0 : holder === 0 ? 1.15 : -1.15) + (winner === 0 ? 9 : -9) * race
        pump.speed += (wanted - pump.speed) * Math.min(1, dt * (wanted ? 1.8 : 4))
        pump.wheel.rotation.y += pump.speed * dt
        pump.run.value = (pump.run.value + Math.abs(pump.speed) * dt * 0.42) % 1
      })
      works += (open * 0.11 + race * 2.6 - works) * Math.min(1, dt * (race > 0.1 ? 5 : 1))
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
        // A flood is won. Both gables race, the weights over the drowned chamber fall, and the hall takes the colour of the winner for a moment.
        winner = value
        race = 1
        weights[1 - value].fallen = true
        for (const x of [-9, 0, 9]) engine.light.flash(new THREE.Vector3(x, 11, 0), { radius: 20, color: colors[teams[value]], power: 9, life: 1.4 })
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
