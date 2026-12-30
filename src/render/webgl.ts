// Makes three.js start faster on WebGL 2.
import { PropertyNode, TextureNode, UnsignedIntType, type NodeBuilder, type WebGPURenderer } from 'three/webgpu'
import { EMPTY } from './frame/packed.ts'

const kept = (TextureNode.prototype as any).setupUV
/**
 * Pictures that were drawn stand upside down on WebGL. three.js asks a uniform about that at every single read of every texture, which made
 * a third of a lit shader. Here a texture node only ever holds one kind of picture, so the shader is built for that kind.
 */
export function settleFlips(): void {
  ;(TextureNode.prototype as any).setupUV = function (this: any, builder: NodeBuilder, at: any) {
    if (!(builder as any).isFlipY() || this.gatherNode) return kept.call(this, builder, at)
    const { value: picture } = this
    if (!(picture.isRenderTargetTexture || picture.isDepthTexture || picture.isFramebufferTexture || picture.image instanceof ImageBitmap && picture.flipY)) return at
    return kept.call({ __proto__: this, _getFlipYUniform: () => ({ select: (flipped: unknown) => flipped }) }, builder, at)
  }
}

/** Lets three.js draw into a target of whole numbers. */
export function allowWhole(renderer: WebGPURenderer): void {
  // It gives the colour of a material the type of the target, which would cut off its fraction before it is packed.
  const { getNodeType } = PropertyNode.prototype as any
  ;(PropertyNode.prototype as any).getNodeType = function (this: any, builder: NodeBuilder) {
    const type = getNodeType.call(this, builder)
    return type === 'uvec4' && this.name === 'Output' ? 'vec4' : type
  }
  // It empties every target with fractions, which WebGL refuses here.
  const backend = renderer.backend as any, { clear } = backend
  backend.clear = function (color: boolean, depth: boolean, stencil: boolean, target: any = null, ...rest: unknown[]) {
    if (color && target?.textures?.[0]?.type === UnsignedIntType) {
      this._setFramebuffer(target)
      this.state.setColorMask(true)
      this.gl.clearBufferuiv(this.gl.COLOR, 0, EMPTY)
      color = false
    }
    return clear.call(this, color, depth, stencil, target, ...rest)
  }
}
