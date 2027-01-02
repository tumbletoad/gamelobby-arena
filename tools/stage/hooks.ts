// One example of everything the frame can draw apart from solid surfaces: glass, decals, marks, late light, baked light, runners and a tool in the hands.
import {
  AdditiveBlending, BoxGeometry, CapsuleGeometry, Color, CylinderGeometry, DataTexture, DataUtils, Group, HalfFloatType, LinearFilter, Mesh, NoBlending, NodeMaterial, RGBAFormat, PlaneGeometry, SphereGeometry, Vector3
} from 'three/webgpu'
import { float, positionLocal, positionView, screenUV, uniform, uv, vec2, vec3, vec4 } from 'three/tsl'
import { runnerState, type Engine } from '../../src/render/engine.ts'
import { strike } from '../../src/render/material/runner.ts'
import { greybox } from './greybox.ts'
import type { StageScene } from './scenes.ts'

export async function hooks(engine: Engine): Promise<StageScene> {
  const base = await greybox(engine), { materials, frame } = engine

  const pane = new Mesh(new BoxGeometry(3, 2, 0.03), materials.glass())
  pane.position.set(1.5, 1.2, 1)
  engine.scene.add(pane)

  // Water like that of a level without art, half under the floor of a pit it does not have.
  const water = materials.lit({ color: '#2b5a5e', roughness: 0.08, name: 'water' })
  Object.assign(water, { transparent: true, opacity: 0.72 })
  const pool = new Mesh(new PlaneGeometry(7, 4).rotateX(-Math.PI / 2), water)
  pool.position.set(5.5, 0.25, 2)
  engine.scene.add(pool)

  // Water that bends the lit world below it, in front of the pane. It writes whole pixels, and its alpha tells the smoothing to trust the past less.
  const clearWater = Object.assign(new NodeMaterial(), { name: 'clear water', transparent: true, blending: NoBlending, looksThrough: true })
  const ripple = vec2(positionLocal.x.mul(9).sin(), positionLocal.z.mul(11).sin()).mul(0.012), there = (screenUV as any).add(ripple)
  const depth = frame.distance(there).add(positionView.z).max(0)
  const seen = frame.through(there).mul(vec3(-0.9, -0.25, -0.18).mul(depth).exp())
  clearWater.fragmentNode = vec4(frame.clear.greaterThan(0).select(seen, vec3(0.05, 0.16, 0.18)).add(vec3(0.02, 0.03, 0.035)), 0.6)
  const basin = new Mesh(new PlaneGeometry(2.6, 2).rotateX(-Math.PI / 2), clearWater)
  basin.position.set(-3.6, 0.3, 2.6)
  engine.scene.add(basin)

  const sign = materials.decal(materials.lit({ color: '#ffd02e', roughness: 0.6, name: 'decal sign' }))
  sign.opacityNode = uv().sub(0.5).length().smoothstep(0.38, 0.4).oneMinus() as any
  const sheet = new Mesh(new PlaneGeometry(1.4, 1.4).rotateX(-Math.PI / 2), sign)
  sheet.position.set(-1, 0.001, 3)
  sheet.receiveShadow = true
  materials.lay(sheet)
  engine.still.add(sheet)

  // A mark reads the solid world inside its box, so it follows edges.
  const at = uniform(new Vector3(-2.5, 1.5, -1.9)), away = frame.position().sub(at).length()
  const soot = away.smoothstep(0.1, 0.6).oneMinus().mul(0.9)
  const burn = materials.mark(new NodeMaterial())
  burn.outputNode = vec4(0, 0, 0, soot)
  const volume = new Mesh(new SphereGeometry(0.7, 16, 12), burn)
  volume.position.copy(at.value)
  engine.marks.add(volume)

  const glow = new NodeMaterial()
  Object.assign(glow, { transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending })
  const thickness = frame.distance(screenUV as any).add(positionView.z).div(0.5).clamp(0, 1)
  glow.fragmentNode = vec4(vec3(1, 0.45, 0.12).mul(8).mul(float(1).sub(uv().sub(0.5).length().mul(2)).max(0).pow(2)).mul(thickness), 1)
  const spark = new Mesh(new PlaneGeometry(2.4, 2.4), glow)
  spark.position.set(3.2, 0.4, 0)
  engine.late.add(spark)
  const bend = new NodeMaterial()
  Object.assign(bend, { transparent: true, depthWrite: false, depthTest: false })
  bend.fragmentNode = vec4(frame.behind((screenUV as any).add(vec2(positionLocal.y, positionLocal.x).mul(0.06))), 1)
  const lens = new Mesh(new SphereGeometry(0.5, 32, 24), bend)
  lens.position.set(-0.8, 1.6, 3)
  engine.late.add(lens)

  // Baked light on a wall, as it comes from a light map: light of a white surface, without the sun.
  const wide = 64, high = 32, warm = new Uint16Array(wide * high * 4)
  for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) {
    const glow = Math.exp(-(((x - 20) / 12) ** 2) - ((y - 18) / 9) ** 2)
    warm.set([0.15 + glow * 1.6, 0.16 + glow * 0.9, 0.18 + glow * 0.35, 1].map(DataUtils.toHalfFloat), (y * wide + x) * 4)
  }
  const map = new DataTexture(warm, wide, high, RGBAFormat, HalfFloatType)
  map.minFilter = map.magFilter = LinearFilter
  map.needsUpdate = true
  const wall = new Mesh(new BoxGeometry(5, 2.5, 0.2), materials.lit({ color: '#c9c6bd', roughness: 0.7, name: 'baked' }))
  wall.geometry.setAttribute('uv1', wall.geometry.getAttribute('uv'))
  wall.position.set(-6.2, 1.25, -2)
  wall.rotation.y = 0.7
  wall.castShadow = true
  engine.still.add(wall)
  engine.light.map(wall, map)

  // Three stand-ins for runners: calm, just hit, and in the other colour.
  const skin = materials.runner(), states = ['#FF5A36', '#FF5A36', '#2F9BFF'].map(color => runnerState(new Color(color)))
  const figures = states.map((state, i) => {
    const figure = new Group()
    const trunk = new Mesh(new CapsuleGeometry(0.28, 0.85, 12, 32), skin), head = new Mesh(new SphereGeometry(0.16, 32, 24), skin)
    trunk.position.y = 0.72
    head.position.y = 1.62
    for (const mesh of [trunk, head]) { mesh.castShadow = true; figure.add(mesh) }
    figure.position.set([-2.6, -3.9, 4.6][i]!, 0, [1.4, 0.2, -6][i]!)
    figure.userData.runner = state
    engine.scene.add(figure)
    return figure
  })
  states[1]!.shield = 0.4
  strike(states[1]!, new Vector3(0.15, 0.48, 0.26), 60)

  const tool = new Group(), steel = materials.lit({ color: '#6d7478', roughness: 0.35, metalness: 1 }), grip = materials.lit({ color: '#2b2f31', roughness: 0.7 })
  const barrel = new Mesh(new CylinderGeometry(0.028, 0.032, 0.5, 24).rotateX(Math.PI / 2), steel), body = new Mesh(new BoxGeometry(0.07, 0.1, 0.3), grip)
  barrel.position.z = -0.35
  tool.add(barrel, body)
  tool.position.set(0.2, -0.18, -0.45)
  engine.first.add(tool)
  return { cameras: { ...base.cameras, runners: { x: -1.2, y: 1.6, z: 4.4, yaw: 0.5, pitch: -0.1, roll: 0, fov: 1.5, zoom: 1 }, water: { x: -3.2, y: 1.5, z: 5, yaw: 0.15, pitch: -0.42, roll: 0, fov: 1.4, zoom: 1 }, near: { x: 0.2, y: 1.6, z: 5.5, yaw: 0.05, pitch: -0.12, roll: 0, fov: 1.6, zoom: 1 } }, update(time) { base.update?.(time, 0); figures[2]!.position.x = 4.6 + Math.sin(time * 2) } }
}
