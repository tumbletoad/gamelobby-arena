// The answer of the place to a flood: the Storm Gate over the side that drowned lets go, falls into the sea and throws it up behind it.
// The moments come from gate.ts, so the sound falls with it.
import type { InstancedMesh, Material, Mesh, Object3D } from 'three/webgpu'
import type { LitMaterial } from '../../src/render/material/lit.ts'
import type { ViewFrame, ViewKit } from '../../src/map/view.ts'
import { veiled, whiteWater } from './coast.ts'
import { followGate, gate } from './gate.ts'
import { sea } from './plan.ts'

// Shader code is untyped, as in the effects of the core.
type N = any
const teams = ['ember', 'tide'] as const, colors = { ember: '#ff5a36', tide: '#2f9bff' }
/** Radius of the wheels, and the length of the chains while the leaf hangs. The recipe has the same numbers. */
const wheel = 3.5, chain = gate.winch - gate.rest - gate.height + 0.4
/** Pull on the spray, stronger than that of the earth, so that the sea is up while everybody still looks. */
const PULL = 21

export interface Storm {
  /** The side that won the flood that just ended, or -1. After the last flood of a match it stays. */
  readonly winner: number
  /** Seconds since the leaf stood on its sill, and below 0 from the horn until then. Only while there is a winner. */
  readonly landed: number
  horn(winner: number): void
  update(frame: ViewFrame): void
  dispose(): void
}

export function createStorm(kit: ViewKit, part: (name: string) => Object3D): Storm {
  const { THREE, TSL } = kit, { uniform } = TSL as unknown as Record<string, N>
  const follow = followGate(), spray = createSpray(kit)
  const gates = teams.map(team => {
    const leaf = part(team + '_leaf'), sign = part(team + '_leaf_sign'), chains = part(team + '_chains')
    // Of the side that won the sign on its own gate shines.
    const glow = uniform(0)
    sign.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      const paint = (o.material as Material).clone() as LitMaterial
      paint.name = (o.material as Material).name
      ;(paint as N).emissiveNode = (TSL as N).vec3(...new THREE.Color(colors[team]).toArray()).mul(glow)
      o.material = paint
    })
    return { glow, falls: [leaf, sign].map(object => ({ object, at: object.position.y })), chains, winches: ['a', 'b'].map(end => part(team + '_winch_' + end)) }
  })
  let winner = -1, since = 0
  const hung = [0, 0]

  return {
    get winner() { return winner },
    get landed() { return since - gate.hit },
    horn(value) { follow.horn(value); winner = value; since = 0 },
    update(frame) {
      follow.update(frame)
      since += frame.dt
      if (since >= gate.rise && frame.phase !== 'over') winner = -1
      const shine = winner < 0 || since < gate.hit ? 0 : 0.5 + 1.6 * Math.exp((gate.hit - since) * 2.2)
      gates.forEach(({ glow, falls, chains, winches }, team) => {
        const drop = follow.side === team ? follow.drop : 0
        glow.value = team === winner ? shine : 0
        if (drop === hung[team]) return
        for (const { object, at } of falls) object.position.y = at - drop
        chains.scale.y = (chain + drop) / chain
        winches.forEach((winch, i) => winch.rotateY((i ? 1 : -1) * (drop - hung[team]) / wheel))
        hung[team] = drop
      })
      spray.update(follow.side, follow.side < 0 ? -1 : follow.seconds - gate.hit)
    },
    dispose() { spray.dispose() },
  }
}

/** The sea that the leaf throws up: soft balls of spray on their own ways, and a white boil on the water around the sill. */
function createSpray(kit: ViewKit) {
  const { THREE, TSL, engine } = kit
  const { attribute, cameraPosition, float, Fn, mx_noise_float: noise, positionWorld, smoothstep, uniform, uv, vec2, vec3, vec4, varying } = TSL as unknown as Record<string, N>
  const light = engine.light as unknown as N, age = uniform(-1), side = uniform(1)
  const COUNT = 230, random = dice(5), quad = new THREE.PlaneGeometry(1, 1)
  const start = new Float32Array(COUNT * 4), way = new Float32Array(COUNT * 4)
  for (let i = 0; i < COUNT; i++) {
    // A wall of water behind the leaf, highest in the middle, a lower fringe before it, and jets where it meets the rails.
    const jet = i % 6 === 0, back = i % 4 !== 1, across = jet ? (random() < 0.5 ? -1 : 1) * (0.93 + random() * 0.06) : random() * 2 - 1
    const high = jet ? 41 + 8 * random() : (back ? 45 : 25) * (0.42 + 0.58 * random() ** 0.7) * (1 - 0.32 * across * across)
    start.set([back ? 2.2 + random() * 2.5 : -2 - random() * 1.5, across * gate.half, random() * (jet ? 0.15 : 0.4), random() * 100], i * 4)
    way.set([(back ? 1 : -1) * (1 + 4 * random()), across * (jet ? 1 : 3) + (random() - 0.5) * 3, high, (jet ? 3.2 : 5.5) + 4.5 * random()], i * 4)
  }
  quad.setAttribute('start', new THREE.InstancedBufferAttribute(start, 4))
  quad.setAttribute('way', new THREE.InstancedBufferAttribute(way, 4))

  const bright = whiteWater(kit)

  const spray = new THREE.NodeMaterial() as N
  spray.name = 'Storm spray'
  Object.assign(spray, veiled(THREE))
  {
    const from = attribute('start', 'vec4'), go = attribute('way', 'vec4')
    const t = age.sub(from.z).toConst(), up = go.z.mul(2 * PULL).sqrt()
    const height = up.mul(t).sub(t.mul(t).mul(PULL / 2)), size = go.w.mul(t.max(0).mul(0.55).add(0.35)).mul(t.greaterThan(0).select(float(1), float(0)))
    const middle = vec3(side.mul(from.x.add(gate.far).add(go.x.mul(t))), height.add(sea), side.mul(from.y.add(go.y.mul(t))))
    spray.positionNode = Fn(() => {
      const center = middle.toConst(), eye = cameraPosition.sub(center).normalize().toConst(), right = vec3(eye.z, 0, eye.x.negate()).normalize().toConst(), above = eye.cross(right).toConst()
      const corner = uv().sub(0.5).mul(size)
      return center.add(right.mul(corner.x)).add(above.mul(corner.y).mul(1.25))
    })()
    const life = varying(t), rise = varying(height), seed = varying(from.w)
    spray.fragmentNode = Fn(() => {
      const at = uv().sub(0.5).mul(2).toConst(), round = at.length().toConst()
      // Torn by a noise that runs down through it, so it reads as drops and not as smoke.
      const torn = noise(vec3(at.mul(vec2(1.7, 1.1)).add(vec2(0, life.mul(1.1))), seed)).mul(0.55).add(noise(vec3(at.mul(vec2(5.2, 3.1)).add(vec2(0, life.mul(2.2))), seed.add(7))).mul(0.4)).toConst()
      const cover = smoothstep(1, 0.25, round.add(torn.mul(0.62))).mul(life.smoothstep(3.6, 1.5)).mul(life.smoothstep(0, 0.08)).mul(rise.smoothstep(-1.5, 2)).mul(0.62).toConst()
      const shape = at.y.mul(0.22).add(torn.mul(0.35)).add(0.86)
      return vec4(light.air.apply(bright.mul(shape).mul(vec3(0.9, 0.97, 1)).mul(cover), positionWorld, cover), cover)
    })()
  }
  const cloud = new THREE.InstancedMesh(quad, spray, COUNT)

  const boil = new THREE.NodeMaterial() as N
  boil.name = 'Storm boil'
  Object.assign(boil, veiled(THREE))
  boil.fragmentNode = Fn(() => {
    // Rings of foam run out from the sill and thin out.
    const near = vec2(positionWorld.x.sub(side.mul(gate.far)).abs(), positionWorld.z.abs().sub(gate.half - 1).max(0)).length().toConst()
    const front = age.max(0).mul(11).toConst(), inside = near.smoothstep(front, front.mul(0.55)).toConst()
    const lace = noise(vec3(positionWorld.xz.mul(0.35), age.mul(0.8))).mul(0.6).add(noise(vec3(positionWorld.xz.mul(1.1), age)).mul(0.45)).add(0.55)
    const cover = lace.smoothstep(0.25, 0.8).mul(inside).mul(age.smoothstep(5.5, 0.8)).mul(near.smoothstep(34, 12)).mul(0.85).toConst()
    return vec4(light.air.apply(bright.mul(cover), positionWorld, cover), cover)
  })()
  const plane = new THREE.PlaneGeometry(76, 96).rotateX(-Math.PI / 2), foam = new THREE.Mesh(plane, boil)
  foam.position.y = sea + 0.12

  cloud.name = 'Storm spray'
  foam.name = 'Storm boil'
  for (const mesh of [foam, cloud] as (Mesh | InstancedMesh)[]) { mesh.frustumCulled = false; mesh.visible = false; mesh.castShadow = false }
  foam.renderOrder = 1
  cloud.renderOrder = 3
  engine.scene.add(foam, cloud)
  return {
    /** `seconds` counts from the blow on the water. */
    update(at: number, seconds: number) {
      const shown = at >= 0 && seconds > 0 && seconds < 5.5
      foam.visible = shown
      cloud.visible = shown && seconds < 3.6
      if (!shown) return
      age.value = seconds
      side.value = at ? 1 : -1
      foam.position.x = at ? gate.far : -gate.far
    },
    dispose() { quad.dispose(); plane.dispose(); spray.dispose(); boil.dispose() },
  }
}

/** The same row of numbers on every machine. */
const dice = (seed: number) => () => (seed = seed * 16807 % 2147483647) / 2147483647
