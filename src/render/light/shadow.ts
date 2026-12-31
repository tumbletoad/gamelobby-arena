// Shadows of the sun. One map covers the whole arena, so nothing crawls or pops when the camera moves.
// Still objects are drawn into it once. Moving objects have a second map in the same projection, drawn every frame.
// Light maps therefore hold no direct sunlight. The sun is always added here, once.
import {
  Box3, DepthTexture, DoubleSide, FloatType, GreaterEqualCompare, LessEqualCompare, LinearFilter, Matrix4, NodeMaterial, OrthographicCamera, RenderTarget,
  Vector3, WebGPUCoordinateSystem, type Mesh, type NodeBuilder, type Object3D, type Scene, type WebGPURenderer
} from 'three/webgpu'
import { float, Fn, If, screenCoordinate, texture, vec2, vec4 } from 'three/tsl'
import { stirred } from '../frame/motion.ts'
import { watch } from '../material/steady.ts'
import { either, shared, type Scalar, type Vec2, type Vec3 } from '../tsl.ts'

/** Draws the depth alone. */
class Depth extends NodeMaterial {
  override setupObserver(builder: NodeBuilder) { return watch(super.setupObserver(builder)) }
}

/** The layer of things that only throw a shadow. The cameras of the picture never see it. */
export const SHADE = 2

export class SunShadow {
  readonly camera = new OrthographicCamera()
  /** From world space to texture coordinates and depth. */
  readonly matrix = shared(new Matrix4())
  private readonly texel = shared(0.02)
  private readonly depthScale = shared(0.01)
  /** Softness of the sun, see `Environment`. */
  readonly softness = shared(1)
  /** Turns the samples of the soft edge, 0 to 1. Another value in every frame lets the smoothing over time fill them in. */
  readonly turn = shared(0)
  private readonly movingSize = shared(1024)
  private readonly stillSize = shared(1024)
  private readonly still = target('still')
  private readonly moving = target('moving')
  private readonly material = new Depth()
  /** For gratings. Every other point of the map stays open, which the soft edge turns into half a shadow. */
  private readonly thin = new Depth()
  /** Moving things with a smaller radius than this, in metres, throw no shadow. */
  least = 0
  private reversed = false
  private size = 2048

  constructor() {
    this.camera.layers.enable(SHADE)
    this.material.name = 'Shadow'
    this.thin.name = 'Thin shadow'
    // Models leave out faces that nobody sees, such as the back of an outer wall. The other side of what is left stops the sun as well.
    this.material.side = this.thin.side = DoubleSide
    this.material.colorNode = this.thin.colorNode = vec4(0, 0, 0, 1)
    this.thin.maskNode = grain().greaterThan(0.5) as any
  }

  /** Tells whether the maps have to be drawn again. */
  prepare(renderer: WebGPURenderer, size: number): boolean {
    const changed = this.still.width !== size
    this.reversed = renderer.reversedDepthBuffer
    this.size = size
    for (const map of [this.still, this.moving]) {
      map.setSize(size, size)
      // The outermost points stay empty. What lies beside the map reads them, and so stands in the sun.
      map.viewport.set(1, 1, size - 2, size - 2)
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
    const clip = renderer.coordinateSystem === WebGPUCoordinateSystem || renderer.reversedDepthBuffer, inner = this.size - 2, half = inner / this.size / 2
    this.matrix.value.set(half, 0, 0, 0.5, 0, -half, 0, 0.5, 0, 0, clip ? 1 : 0.5, clip ? 0 : 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse)
    this.texel.value = Math.max(camera.right - camera.left, camera.top - camera.bottom) / inner
    this.depthScale.value = (renderer.reversedDepthBuffer ? 1 : -1) / depth
  }

  /** `still` is a child of the scene. Everything beside it counts as moving. */
  draw(renderer: WebGPURenderer, scene: Scene, still: Object3D, which: 'still' | 'moving'): void {
    const previous = renderer.getRenderTarget(), hidden = scene.children.filter(child => child.visible && (child === still) !== (which === 'still'))
    for (const child of hidden) child.visible = false
    scene.overrideMaterial = this.material
    renderer.transparent = false
    const own = renderer.renderObject as (...args: unknown[]) => void
    renderer.setRenderObjectFunction((object, ...rest) => {
      if (!(object as Mesh).castShadow || (which === 'moving' && this.least && radius(object as Mesh) < this.least)) return
      scene.overrideMaterial = ((object as Mesh).material as { sheer?: boolean }).sheer ? this.thin : this.material
      own.call(renderer, object, ...rest)
    })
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
    return either(() => this.soft(position, normal, towardsSun), () => this.quick(position, normal, towardsSun))
  }
  private soft(position: Vec3, normal: Vec3, towardsSun: Vec3): Scalar {
    return Fn(() => {
      const facing = normal.dot(towardsSun).toConst()
      const lit = float(0).toVar()
      If(facing.greaterThan(0), () => {
        // A wide filter needs a larger step off the surface, most of all under grazing light.
        const slope = facing.mul(facing).oneMinus().max(0).sqrt()
        const radius = this.softness.mul(0.05).div(this.texel).max(1.5).toConst()
        const step = this.texel.mul(radius.add(0.8)).mul(slope.add(0.15))
        const at = this.matrix.mul(vec4(position.add(normal.mul(step)), 1)).xyz.toConst()
        const depth = this.offset(at.z)
        lit.assign(disc(this.still.depthTexture!, at.xy, depth, radius.div(this.stillSize), this.turn))
        If(lit.greaterThan(0), () => {
          const free = tent3(this.moving.depthTexture!, at.xy, depth, this.movingSize).toConst()
          lit.mulAssign(free)
          stirred.assign(free.lessThan(1).select(float(1), float(0)))
        })
      })
      return lit
    })()
  }

  /** Edges of one width from few lookups. They have no grain, which only the smoothing over time could hide. */
  private quick(position: Vec3, normal: Vec3, towardsSun: Vec3): Scalar {
    return Fn(() => {
      const facing = normal.dot(towardsSun).toConst(), lit = float(0).toVar()
      If(facing.greaterThan(0), () => {
        const at = this.matrix.mul(vec4(position.add(normal.mul(this.texel.mul(facing.oneMinus().mul(1.8).add(0.6)))), 1)).xyz.toConst()
        const depth = this.offset(at.z)
        // Both maps have one size, so they share their places.
        const read = tent(at.xy, this.stillSize)
        lit.assign(read(this.still.depthTexture!, depth))
        If(lit.greaterThan(0), () => { lit.mulAssign(read(this.moving.depthTexture!, depth)) })
      })
      return lit
    })()
  }

  /** The depth to compare, a little off the surface. Land outside the bounds lies past the ends of the map. It takes the end, where nothing throws a shadow. */
  private offset(depth: Scalar): Scalar { return depth.add(this.texel.mul(0.75).mul(this.depthScale)).clamp(0, 1).toConst() as unknown as Scalar }

  /** One hard lookup without a surface, for light in the air. */
  free(position: Vec3): Scalar {
    const at = this.matrix.mul(vec4(position, 1)).xyz.toConst()
    const depth = at.z.clamp(0, 1).toConst()
    return compare(this.still.depthTexture!, at.xy, depth).mul(compare(this.moving.depthTexture!, at.xy, depth))
  }

  dispose(): void {
    this.still.dispose()
    this.moving.dispose()
    this.material.dispose()
    this.thin.dispose()
  }
}

function radius({ geometry, matrixWorld }: Mesh): number {
  if (!geometry.boundingSphere) geometry.computeBoundingSphere()
  return geometry.boundingSphere!.radius * matrixWorld.getMaxScaleOnAxis()
}
function target(name: string): RenderTarget {
  const depth = new DepthTexture(1, 1, FloatType)
  depth.name = 'Shadow ' + name
  depth.minFilter = depth.magFilter = LinearFilter
  return new RenderTarget(1, 1, { count: 0, depthTexture: depth } as any)
}

/** A number from 0 to 1 for every pixel that differs evenly from its neighbours. After Jimenez, "Next Generation Post Processing in Call of Duty". */
export const grain = (): Scalar => screenCoordinate.x.mul(0.06711056).add(screenCoordinate.y.mul(0.00583715)).fract().mul(52.9829189).fract() as unknown as Scalar

const compare = (map: DepthTexture, at: Vec2, depth: Scalar): Scalar => texture(map, at).level(float(0)).compare(depth) as unknown as Scalar

// Twelve filtered lookups on a round spiral, turned differently at every pixel. A grid of lookups would show the steps of the map in long edges.
const TAPS = Array.from({ length: 12 }, (_, i) => { const far = Math.sqrt((i + 0.5) / 12), way = i * Math.PI * (3 - Math.sqrt(5)); return [Math.cos(way) * far, Math.sin(way) * far] as const })
function disc(map: DepthTexture, at: Vec2, depth: Scalar, radius: Scalar, turn: Scalar): Scalar {
  const way = grain().add(turn).mul(2 * Math.PI).toConst()
  const x = way.cos().mul(radius).toConst(), y = way.sin().mul(radius).toConst()
  const read = (taps: typeof TAPS): Scalar => taps.map(([a, b]) => compare(map, at.add(vec2(x.mul(a).sub(y.mul(b)), y.mul(a).add(x.mul(b)))) as Vec2, depth)).reduce((sum, one) => sum.add(one))
  // The outer four tell whether there is an edge at all.
  const rim = read(TAPS.slice(8)).toConst(), lit = rim.div(4).toVar()
  If(rim.greaterThan(0).and(rim.lessThan(4)), () => { lit.assign(rim.add(read(TAPS.slice(0, 8))).div(12)) })
  return lit
}
// A tent filter from few hardware lookups. It gives a smooth edge without noise, for things that move. After Ignacio Castaño, "Shadow Mapping Summary".
function tent3(map: DepthTexture, at: Vec2, depth: Scalar, size: Scalar): Scalar { return tent(at, size)(map, depth) }
function tent(at: Vec2, size: Scalar): (map: DepthTexture, depth: Scalar) => Scalar {
  const p = at.mul(size).toConst(), base = p.add(0.5).floor().toConst(), f = p.add(0.5).sub(base).toConst()
  const origin = base.sub(0.5).div(size).toConst()
  const weights = [f.mul(-2).add(3).toConst(), f.mul(2).add(1).toConst()]
  const offsets = [f.negate().add(2).div(weights[0]!).sub(1), f.div(weights[1]!).add(1)]
  const taps: { place: Vec2; weight: Scalar }[] = []
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) taps.push({
    place: origin.add(vec2(offsets[x]!.x, offsets[y]!.y).div(size)).toConst() as Vec2, weight: weights[x]!.x.mul(weights[y]!.y).div(16).toConst()
  })
  return (map, depth) => taps.map(({ place, weight }) => compare(map, place, depth).mul(weight) as Scalar).reduce((sum, one) => sum.add(one))
}
