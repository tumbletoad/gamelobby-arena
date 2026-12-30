// Makes the shaders of three.js cheaper on WebGL 2.
import { TextureNode, type NodeBuilder } from 'three/webgpu'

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
