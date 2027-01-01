// Things that are narrower than a pixel from afar, such as joints and cover strips. Only some of the pixels on their way show them, so from there a line
// is a row of dashes that crawls when somebody turns. The other levels smooth that over time, the low one does not. There a thin thing takes on what lies
// beside it, the more so the less of a pixel it fills. Close by nothing changes, and nothing gets wider.
// The low level has shaders of its own, so those of the other levels stay as they are.
import { cameraPosition, cameraProjectionMatrix, float, Fn, mix, positionWorld, screenSize, vec4 } from 'three/tsl'
import { either, simply, type Scalar, type Vec3, type Vec4 } from '../tsl.ts'
import type { LitMaterial } from './lit.ts'
import { gatherNumbers } from './steady.ts'

/** The part of a thing `width` metres wide that gives way at this distance. */
const given = (width: number): Scalar => {
  const pixel = (positionWorld as any).distance(cameraPosition).mul(2).div((cameraProjectionMatrix as any).element(1).y.abs().mul(screenSize.y))
  return float(width).div(pixel).min(1).pow(1.5).oneMinus() as unknown as Scalar
}

/**
 * Lets a material of things `width` metres wide give way to what lies beside them.
 * `beside` is the colour there, for things that lie in the same light. For the depth of a joint it is a function instead, which hands on the light that
 * falls on the face beside it as irradiance / pi, and does so only where there is a joint. The colour stays that of the joint then.
 */
export function giveWay(material: LitMaterial, width: number, beside: Vec3 | ((take: (light: Vec3) => void) => void)): void {
  const own = vec4(material.colorNode as any) as unknown as Vec4 & { rgb: Vec3; a: Scalar }
  if (typeof beside !== 'function') {
    // A choice between two ways hides what is in them.
    gatherNumbers({ own, beside })
    material.colorNode = either(() => own, () => vec4(mix(own.rgb, beside, given(width)), own.a) as unknown as typeof own) as any
    return
  }
  const light = ((Fn as any)((builder: any) => {
    const out = vec4(0).toVar() as any
    if (simply(builder)) beside(value => out.assign(vec4(value, given(width))))
    return out
  })() as any).toVar()
  material.colorNode = vec4(own.rgb.mul(light.w.oneMinus()), own.a) as any
  material.emissiveNode = own.rgb.mul(light.xyz).mul(light.w) as any
}
