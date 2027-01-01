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

/**
 * A context that comes back after a loss is the same object, but it belongs to the next renderer. three.js goes on with the old one wherever it was, so
 * that has to run into nothing. Whoever calls what this returns gives every part of three.js a context that does nothing, where each wait fails and each
 * program is done. `backend.guarded` turns into that by itself, for those who keep the context while they wait.
 */
export function mortal(renderer: WebGPURenderer): () => void {
  const backend = renderer.backend as any, { gl, createRenderPipeline: create } = backend
  if (!gl) return () => {}
  let over = false
  const nothing: Record<string, () => unknown> = { isContextLost: () => true, getProgramParameter: () => true, clientWaitSync: () => gl.WAIT_FAILED }
  const guarded = backend.guarded = new Proxy({}, { get: (_, key: string) => typeof gl[key] !== 'function' ? gl[key] : over ? nothing[key] ?? (() => null) : gl[key].bind(gl) })
  // three.js waits for the card, and for programs where a browser can say whether they are done, with the context it had when it began.
  backend.utils.gl = guarded
  backend.createRenderPipeline = (...what: unknown[]) => {
    backend.gl = guarded
    try { create.apply(backend, what) } finally { if (!over) backend.gl = gl }
  }
  return () => {
    over = true
    for (const part of [backend, ...Object.values(backend)] as any[]) if (part?.gl === gl) part.gl = guarded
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
