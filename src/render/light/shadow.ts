// Shadows of the sun. One map covers the whole arena, so nothing crawls or pops when the camera moves.
// Still objects are drawn into it once. Moving objects have a second map in the same projection, drawn every frame.
// Light maps therefore hold no direct sunlight. The sun is always added here, once.
import {
  Box3, DepthTexture, FloatType, GreaterEqualCompare, LessEqualCompare, LinearFilter, Matrix4, NodeMaterial, OrthographicCamera, RenderTarget,
  Vector3, WebGPUCoordinateSystem, type Mesh, type Object3D, type Scene, type WebGPURenderer
} from 'three/webgpu'
import { float, Fn, If, texture, vec2, vec4 } from 'three/tsl'
import { shared, type Scalar, type Vec2, type Vec3 } from '../tsl.ts'

export class SunShadow {
  readonly camera = new OrthographicCamera()
  /** From world space to texture coordinates and depth. */
  readonly matrix = shared(new Matrix4())
  private readonly texel = shared(0.02)
  private readonly depthScale = shared(0.01)
  /** Width of the soft edge in texels of the still map. */
  readonly softness = shared(1)
  private readonly movingSize = shared(1024)
  private readonly stillSize = shared(1024)
  private readonly still = target('still')
  private readonly moving = target('moving')
  private readonly material = new NodeMaterial()
  private reversed = false
  private size = 2048

  constructor() {
    this.material.name = 'Shadow'
    this.material.colorNode = vec4(0, 0, 0, 1)
  }

  /** Tells whether the maps have to be drawn again. */
  prepare(renderer: WebGPURenderer, size: number): boolean {
    const changed = this.still.width !== size
    this.reversed = renderer.reversedDepthBuffer
    this.size = size
    for (const map of [this.still, this.moving]) {
      map.setSize(size, size)
      map.depthTexture!.compareFunction = this.reversed ? GreaterEqualCompare : LessEqualCompare
    }
    this.stillSize.value = this.movingSize.value = size
    return changed
  }

  /** Fits the maps around `bounds`, as seen from the sun. */
  fit(renderer: WebGPURenderer, bounds: Box3, towardsSun: Vector3): void {
    const { camera } = this
    camera.coordinateSystem = renderer.coordinateSystem as typeof camera.coordinateSystem
    ;(camera as any)._reversedDepth = renderer.reversedDepthBuffer
    const centre = bounds.getCenter(new Vector3())
    camera.position.copy(centre).add(towardsSun)
    camera.up.set(0, Math.abs(towardsSun.y) > 0.99 ? 0 : 1, Math.abs(towardsSun.y) > 0.99 ? 1 : 0)
    camera.lookAt(centre)
    camera.updateMatrixWorld(true)
    const box = bounds.clone().applyMatrix4(camera.matrixWorldInverse)
    const margin = 0.5, depth = box.max.z - box.min.z + 2 * margin
    Object.assign(camera, { left: box.min.x - margin, right: box.max.x + margin, bottom: box.min.y - margin, top: box.max.y + margin, near: -box.max.z - margin, far: -box.min.z + margin })
    camera.updateProjectionMatrix()
    const clip = renderer.coordinateSystem === WebGPUCoordinateSystem || renderer.reversedDepthBuffer
    this.matrix.value.set(0.5, 0, 0, 0.5, 0, -0.5, 0, 0.5, 0, 0, clip ? 1 : 0.5, clip ? 0 : 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse)
    this.texel.value = Math.max(camera.right - camera.left, camera.top - camera.bottom) / this.size
    this.depthScale.value = (renderer.reversedDepthBuffer ? 1 : -1) / depth
  }

  /** `still` is a child of the scene. Everything beside it counts as moving. */
  draw(renderer: WebGPURenderer, scene: Scene, still: Object3D, which: 'still' | 'moving'): void {
    const previous = renderer.getRenderTarget(), hidden = scene.children.filter(child => child.visible && (child === still) !== (which === 'still'))
    for (const child of hidden) child.visible = false
    scene.overrideMaterial = this.material
    renderer.transparent = false
    const own = renderer.renderObject as (...args: unknown[]) => void
    renderer.setRenderObjectFunction((object, ...rest) => { if ((object as Mesh).castShadow) own.call(renderer, object, ...rest) })
    renderer.setRenderTarget(this[which])
    renderer.render(scene, this.camera)
    renderer.setRenderTarget(previous)
    renderer.setRenderObjectFunction(null as any)
    renderer.transparent = true
    scene.overrideMaterial = null
    for (const child of hidden) child.visible = true
  }

  /** How much of the sun reaches a surface, 0 to 1. `normal` is the normal of the triangle, without a normal map. */
  visibility(position: Vec3, normal: Vec3, towardsSun: Vec3): Scalar {
    return Fn(() => {
      const facing = normal.dot(towardsSun).toConst()
      const lit = float(0).toVar()
      If(facing.greaterThan(0), () => {
        // A wide filter needs a larger step off the surface, most of all under grazing light.
        const slope = facing.mul(facing).oneMinus().max(0).sqrt()
        const step = this.texel.mul(this.softness.mul(1.5).add(1)).mul(slope.add(0.15))
        const at = this.matrix.mul(vec4(position.add(normal.mul(step)), 1)).xyz.toConst()
        const depth = at.z.add(this.texel.mul(0.75).mul(this.depthScale)).toConst()
        lit.assign(tent5(this.still.depthTexture!, at.xy, depth, this.stillSize, this.softness))
        If(lit.greaterThan(0), () => { lit.mulAssign(tent3(this.moving.depthTexture!, at.xy, depth, this.movingSize)) })
      })
      return lit
    })()
  }

  /** One hard lookup without a surface, for light in the air. */
  free(position: Vec3): Scalar {
    const at = this.matrix.mul(vec4(position, 1)).xyz.toConst()
    return compare(this.still.depthTexture!, at.xy, at.z).mul(compare(this.moving.depthTexture!, at.xy, at.z))
  }

  dispose(): void {
    this.still.dispose()
    this.moving.dispose()
    this.material.dispose()
  }
}

function target(name: string): RenderTarget {
  const depth = new DepthTexture(1, 1, FloatType)
  depth.name = 'Shadow ' + name
  depth.minFilter = depth.magFilter = LinearFilter
  return new RenderTarget(1, 1, { count: 0, depthTexture: depth } as any)
}

const compare = (map: DepthTexture, at: Vec2, depth: Scalar): Scalar => texture(map, at).level(float(0)).compare(depth) as unknown as Scalar

// Tent filters from few hardware lookups. They give a smooth edge without noise. After Ignacio Castaño, "Shadow Mapping Summary".
function tent5(map: DepthTexture, at: Vec2, depth: Scalar, size: Scalar, spread: Scalar): Scalar {
  const p = at.mul(size).toConst(), base = p.add(0.5).floor().toConst(), f = p.add(0.5).sub(base).toConst()
  const origin = base.sub(0.5).div(size).toConst()
  const weights = [f.mul(-3).add(4), vec2(7), f.mul(3).add(1)]
  const offsets = [f.mul(-2).add(3).div(weights[0]!).sub(2), f.add(3).div(7), f.div(weights[2]!).add(2)]
  let sum: Scalar = float(0)
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
    const offset = vec2(offsets[x]!.x, offsets[y]!.y).mul(spread).div(size)
    sum = sum.add(compare(map, origin.add(offset), depth).mul(weights[x]!.x).mul(weights[y]!.y))
  }
  return sum.div(144)
}
function tent3(map: DepthTexture, at: Vec2, depth: Scalar, size: Scalar): Scalar {
  const p = at.mul(size).toConst(), base = p.add(0.5).floor().toConst(), f = p.add(0.5).sub(base).toConst()
  const origin = base.sub(0.5).div(size).toConst()
  const weights = [f.mul(-2).add(3), f.mul(2).add(1)]
  const offsets = [f.negate().add(2).div(weights[0]!).sub(1), f.div(weights[1]!).add(1)]
  let sum: Scalar = float(0)
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    sum = sum.add(compare(map, origin.add(vec2(offsets[x]!.x, offsets[y]!.y).div(size)), depth).mul(weights[x]!.x).mul(weights[y]!.y))
  }
  return sum.div(16)
}
