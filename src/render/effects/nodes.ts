// The shader functions the effects use. The exact node types of three.js make long expressions slow to check and full of casts, so shader code here is untyped.
import * as TSL from 'three/tsl'
import { AddEquation, CustomBlending, NodeMaterial, OneFactor, OneMinusSrcAlphaFactor, ZeroFactor, type Side } from 'three/webgpu'

export type N = any
export const {
  abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cameraWorldMatrix, cos, cross, Discard, exp, float, floor, Fn, fract, fwidth, If, int, length, Loop, max, min, mix, normalize,
  positionGeometry, screenSize, screenUV, select, sin, smoothstep, texture, uv, varyingProperty, vec2, vec3, vec4,
}: Record<string, any> = TSL

/** A material that writes light with its own cover. Cover 0 adds light, cover 1 hides what is behind. */
export function glass(name: string, side?: Side): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'Effects ' + name
  material.transparent = true
  material.depthWrite = false
  material.blending = CustomBlending
  material.blendEquation = AddEquation
  material.blendSrc = OneFactor
  material.blendDst = OneMinusSrcAlphaFactor
  // The alpha of the picture belongs to the frame.
  material.blendSrcAlpha = ZeroFactor
  material.blendDstAlpha = OneFactor
  material.fog = false
  material.lights = false
  if (side !== undefined) material.side = side
  return material
}
