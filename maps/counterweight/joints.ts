// Joints and bevels of the shaft walls are cut into the mesh and are one to four centimetres wide. From 10 m on they are thinner than a pixel. On the low
// level whatever lies in a joint then takes on the light of the wall beside it. `giveWay` of the materials says why and how much.
import type { ViewKit } from '../../src/map/view.ts'
import type { LitMaterial } from '../../src/render/engine.ts'
import { ledge, shaft } from './plan.ts'

// Shader code is untyped, as in the effects of the core.
type N = any

/** What a joint shows of itself, in metres. */
const width = 0.016
/** How far the kerbs at the steps of the walls stand out, and by how much their tops lie over the step. */
const kerb = { out: 0.135, over: 0.014 }
/** Above the first step back the joints are filled with mortar: what lies further behind the wall than this, in metres. It is dirtier than the stone, which has this colour on average. */
const mortar = { from: 0.006, stone: [0.35, 0.345, 0.335] } as const

/** Gives the stone of the shaft walls joints that fade with the distance. */
export function fadeJoints(stone: LitMaterial, { TSL, engine }: Pick<ViewKit, 'TSL' | 'engine'>): void {
  const { If, normalWorldGeometry, positionWorld, vec3 } = TSL as unknown as Record<string, N>
  const { light } = engine as unknown as { light: N }, rise = (shaft.top - ledge.from) / ledge.count
  const own = stone.colorNode as N
  engine.materials.giveWay(stone, width, take => {
    const at = positionWorld, n = normalWorldGeometry
    // Every step of the shaft has its own three walls. How far this place lies behind the face of the nearest one.
    const step = at.y.sub(kerb.over + ledge.from).div(rise).floor().add(1).max(0).toConst(), back = step.mul(ledge.back).toConst()
    const u = at.x.abs().sub(back.add(shaft.end)).toConst(), s = at.z.abs().sub(back.add(shaft.side)).toConst(), atEnd = u.greaterThan(-kerb.out).toConst()
    const depth = atEnd.select(u, s).toConst(), face = atEnd.select(vec3(at.x.sign().negate(), 0, 0), vec3(0, 0, at.z.sign().negate())).toConst()
    // The kerb of the lowest step stands out 3 cm only, so the shade below it is a thin line like any other.
    const under = n.y.lessThan(-0.9).and(depth.lessThan(0)).and(step.greaterThan(0)), top = n.y.greaterThan(0.9).and(at.y.sub(ledge.from).div(rise).fract().lessThan(0.01))
    const filled = step.greaterThan(0).and(depth.greaterThan(mortar.from)).and(depth.lessThan(0.05)).and(n.dot(face).greaterThan(0.97)).toConst()
    const joint = depth.greaterThan(-kerb.out).and(at.y.lessThan(shaft.top - 0.9)).and(n.dot(face).lessThan(0.97).or(depth.greaterThan(0.05)).or(filled)).and(under.not()).and(top.not())
    If(joint, () => {
      const wall = at.add(face.mul(depth.add(0.05))).toConst()
      const sun = vec3(light.color).mul(vec3(light.direction).dot(face).max(0)).mul(light.shadow.visibility(wall, face, vec3(light.direction)))
      take(light.volume.sample(wall, face).irradiance(face).add(sun).div(Math.PI).mul(filled.select(vec3(...mortar.stone).div(own.rgb.max(0.01)), vec3(1))))
    })
  })
}
