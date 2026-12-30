// One step over the whole screen.
import { NodeMaterial, QuadMesh, type Node, type RenderTarget, type WebGPURenderer } from 'three/webgpu'

export class Pass {
  readonly material = new NodeMaterial()
  private readonly quad = new QuadMesh(this.material)

  constructor(name: string, picture: Node) {
    this.material.name = name
    this.material.fragmentNode = picture as any
    this.material.depthTest = this.material.depthWrite = false
  }
  draw(renderer: WebGPURenderer, target: RenderTarget | null, side = 0): void {
    renderer.setRenderTarget(target, side)
    this.quad.render(renderer as any)
  }
  dispose(): void { this.material.dispose() }
}
