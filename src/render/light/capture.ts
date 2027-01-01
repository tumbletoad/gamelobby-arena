// Pictures of the surroundings in six directions. Solid things go through the same steps as in the main picture, so reflections need no shaders of their own.
import {
  AlwaysDepth, CubeCamera, CubeRenderTarget, DepthTexture, FloatType, HalfFloatType, LinearMipmapLinearFilter, Matrix4, NearestFilter, RenderTarget, Vector2,
  type MRTNode, type PerspectiveCamera, type Scene, type WebGPURenderer
} from 'three/webgpu'
import { Fn, If, ivec2, screenCoordinate, texture, uniform, vec2, vec3, vec4 } from 'three/tsl'
import { openLight, wholeTarget } from '../frame/packed.ts'
import { Pass } from '../frame/pass.ts'
import type { Vec3, Vec4 } from '../tsl.ts'
import type { Air } from './air.ts'

const NEAR = 0.05, FAR = 1000

/** How the main picture draws solid things. `packed` puts all of it into one target of whole numbers. */
export interface Solid { layers: MRTNode; packed: boolean }

export class Capture {
  readonly cube: CubeRenderTarget
  private readonly camera: CubeCamera
  private readonly layers: MRTNode
  private readonly solid: RenderTarget
  private readonly together: Pass
  private readonly toWorld = uniform(new Matrix4())
  private readonly linear = uniform(new Vector2())

  constructor(size: number, { layers, packed }: Solid, air: Air) {
    this.cube = new CubeRenderTarget(size, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter })
    this.camera = new CubeCamera(NEAR, FAR, this.cube)
    this.layers = layers
    const depthTexture = new DepthTexture(size, size, FloatType)
    this.solid = packed ? wholeTarget(depthTexture) : new RenderTarget(size, size, { count: 3, type: HalfFloatType, depthTexture, minFilter: NearestFilter, magFilter: NearestFilter })
    this.solid.setSize(size, size)
    if (!packed) for (const [i, name] of ['output', 'ambient', 'velocity'].entries()) this.solid.textures[i]!.name = name

    const texel = ivec2(screenCoordinate.xy) as any, read = (map: any) => (texture(map) as any).load(texel), depth = read(depthTexture).r
    this.together = new Pass('Reflection light', this.light(size, packed ? openLight(read(this.solid.texture)) : read(this.solid.textures[0]).rgb.add(read(this.solid.textures[1]).rgb), depth, air))
    // Glass comes after it, and is hidden behind what is solid.
    Object.assign(this.together.material, { depthNode: depth, depthTest: true, depthWrite: true, depthFunc: AlwaysDepth })
  }

  /** Draws the scene around `at` into the cube. The simple way draws everything into one target, as in the main picture. One side is enough to learn which pipelines that takes. */
  take(renderer: WebGPURenderer, scene: Scene, at: readonly [number, number, number], simple: boolean, sides = 6): void {
    const { camera, cube } = this
    if (camera.coordinateSystem !== renderer.coordinateSystem) {
      camera.coordinateSystem = renderer.coordinateSystem as typeof camera.coordinateSystem
      camera.updateCoordinateSystem()
    }
    camera.position.set(...at)
    camera.updateMatrixWorld()
    for (const [side, eye] of (camera.children as PerspectiveCamera[]).slice(0, sides).entries()) {
      if (!simple) this.draw(renderer, scene, eye, side)
      // The smaller levels are made after the last picture.
      cube.texture.mipmapsAutoUpdate = side === 5
      renderer.setRenderTarget(cube, side)
      renderer.opaque = renderer.autoClear = simple
      renderer.render(scene, eye)
      renderer.opaque = renderer.autoClear = true
    }
    renderer.setRenderTarget(null)
  }

  /** Everything solid on one side. */
  private draw(renderer: WebGPURenderer, scene: Scene, eye: PerspectiveCamera, side: number): void {
    const { reversedDepthBuffer: reversed } = renderer
    renderer.setRenderTarget(this.solid)
    renderer.setMRT(this.layers)
    renderer.transparent = false
    renderer.render(scene, eye)
    renderer.transparent = true
    renderer.setMRT(null)
    this.toWorld.value.copy(eye.matrixWorld)
    this.linear.value.set((reversed ? 1 : -1) * (FAR - NEAR) / (NEAR * FAR), reversed ? 1 / FAR : 1 / NEAR)
    this.cube.texture.mipmapsAutoUpdate = false
    this.together.draw(renderer, this.cube, side)
  }

  /** The light of what is solid, behind the haze. The sky has its own. */
  private light(size: number, light: Vec3, depth: any, air: Air): Vec4 {
    return Fn(() => {
      const color = vec3(light).toVar(), distance = depth.mul(this.linear.x).add(this.linear.y).reciprocal().toConst()
      If(distance.lessThan(FAR * 0.5), () => {
        // The cameras of a cube see a right angle, mirrored both ways.
        const across = screenCoordinate.xy.div(size).mul(2).sub(1).mul(vec2(-1, 1))
        color.assign(air.apply(color, this.toWorld.mul(vec4(vec3(across, -1).mul(distance), 1)).xyz.toConst()))
      })
      return vec4(color, 1)
    })() as unknown as Vec4
  }

  dispose(): void { for (const part of [this.cube, this.solid, this.together]) part.dispose() }
}
