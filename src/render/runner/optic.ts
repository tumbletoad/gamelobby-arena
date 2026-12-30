// The sight in the face of a runner: thick, dark glass in a deep barrel.
import type { Material } from 'three/webgpu'
import { normalView, parallaxDirection, positionViewDirection, reflectVector, uv, vec2, vec3 } from 'three/tsl'
import type { Materials } from '../material/index.ts'

/** Height of the glass as a share of its width. */
const TALL = 0.30
/** Strength of the line inside. It marks the front of a head at 12 m in the shade and stays far below a lamp. */
const LINE = 0.36

/**
 * Coordinates run from 0 to 1 across the glass, and upward by the same measure. What lies deeper in the barrel moves against the rim as the eye
 * moves, which is what makes it a hole and not a sticker. The light inside is weak and has no runner's colour: dark first, sight second.
 */
export function optic(materials: Materials): Material {
  const material = materials.lit({ color: '#050607', roughness: 0.13, metalness: 0, name: 'optic' })
  const at = uv().sub(0.5).mul(2).toConst()
  // From the eye into the glass, in widths of the sight for every width of depth.
  const way = (parallaxDirection as any).toConst(), slant = way.xy.div(way.z.max(0.35)).toConst()
  const deep = (depth: number) => at.sub(slant.mul(depth)).div(vec2(1, TALL)).toConst() as any
  // One long, dim line lies at the bottom of the barrel. The step in front of it catches a little of its light along the lower edge.
  const end = deep(0.45), step = deep(0.20), side = end.x.abs().smoothstep(0.50, 1).oneMinus()
  const line = end.y.sub(0.02).div(0.13).pow2().negate().exp().mul(side)
  const lip = step.y.sub(0.66).div(0.12).pow2().negate().exp().mul(step.x.abs().smoothstep(0.35, 0.85).oneMinus())
  material.emissiveNode = vec3(0.66, 0.78, 0.80).mul(line.add(lip.mul(0.18)).add(side.mul(0.04))).mul(LINE) as any
  // One long reflection: the sky lies over the upper half and ends on the horizon, the floor below it stays dark. It slides as the head turns.
  const up = (reflectVector as any).y, sky = up.smoothstep(-0.06, 0.10).mul(up.smoothstep(0.30, 0.85).oneMinus())
  const flat = normalView.dot(positionViewDirection).clamp(0, 1).oneMinus().pow(3)
  material.cornerNode = sky.mul(0.85).add(0.06).add(flat.mul(0.2)) as any
  return material
}
