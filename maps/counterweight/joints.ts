// Joints and bevels of the shaft walls are cut into the mesh and are a centimetre or two wide. From 10 m on they are thinner than a pixel. The other levels
// smooth that over time. The low one does not, and there a joint is a row of dashes that crawls when somebody turns. So on that level whatever lies in a
// joint takes on the light of the wall beside it, the more so the less of a pixel it fills. Close by nothing changes, and no joint gets wider.
// The low level has shaders of its own, so those of the other levels stay as they are.
import type { Material } from 'three/webgpu'
import type { ViewKit } from '../../src/map/view.ts'
import { ledge, shaft } from './plan.ts'

// Shader code is untyped, as in the effects of the core.
type N = any

/** What a joint shows of itself, in metres. Where a pixel covers more than this it begins to fade. */
const width = 0.016
/** How far the kerbs at the steps of the walls stand out, and by how much their tops lie over the step. */
const kerb = { out: 0.135, over: 0.014 }

/** Gives the stone of the shaft walls joints that fade with the distance. */
export function fadeJoints(stone: Material, { TSL, engine }: Pick<ViewKit, 'TSL' | 'engine'>): void {
  const { cameraPosition, cameraProjectionMatrix, float, Fn, If, normalWorldGeometry, positionWorld, screenSize, vec3, vec4 } = TSL as unknown as Record<string, N>
  const { light } = engine as unknown as { light: N }, rise = (shaft.top - ledge.from) / ledge.count

  /** The light on the wall beside a joint, and how much of it the joint takes on. */
  const beside = Fn((builder: N) => {
    const out = vec4(0).toVar()
    if (!builder.context.simple) return out
    const at = positionWorld, n = normalWorldGeometry
    // Every step of the shaft has its own three walls. How far this place lies behind the face of the nearest one.
    const step = at.y.sub(kerb.over + ledge.from).div(rise).floor().add(1).max(0).toConst(), back = step.mul(ledge.back).toConst()
    const u = at.x.abs().sub(back.add(shaft.end)).toConst(), s = at.z.abs().sub(back.add(shaft.side)).toConst(), atEnd = u.greaterThan(-kerb.out).toConst()
    const depth = atEnd.select(u, s).toConst(), face = atEnd.select(vec3(at.x.sign().negate(), 0, 0), vec3(0, 0, at.z.sign().negate())).toConst()
    const under = n.y.lessThan(-0.9).and(depth.lessThan(0)), top = n.y.greaterThan(0.9).and(at.y.sub(ledge.from).div(rise).fract().lessThan(0.01))
    const joint = depth.greaterThan(-kerb.out).and(at.y.lessThan(shaft.top - 0.9)).and(n.dot(face).lessThan(0.97).or(depth.greaterThan(0.05))).and(under.not()).and(top.not())
    If(joint, () => {
      const pixel = at.distance(cameraPosition).mul(2).div(cameraProjectionMatrix.element(1).y.abs().mul(screenSize.y))
      const wall = at.add(face.mul(depth.add(0.05))).toConst()
      const sun = vec3(light.color).mul(vec3(light.direction).dot(face).max(0)).mul(light.shadow.visibility(wall, face, vec3(light.direction)))
      out.assign(vec4(light.volume.sample(wall, face).irradiance(face).add(sun).div(Math.PI), float(width).div(pixel).min(1).pow(1.5).oneMinus()))
    })
    return out
  })().toVar()

  const m = stone as N, { colorNode: color } = m
  m.colorNode = vec4(color.rgb.mul(beside.w.oneMinus()), color.a)
  m.emissiveNode = color.rgb.mul(beside.xyz).mul(beside.w)
}
